<?php

namespace Tests\Feature;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class Stage7DrOutboxAndCompletenessTest extends TestCase
{
    use RefreshDatabase;

    private string $tempDir = '';

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    private const STATE_KEY = 'stage7-test-state-hmac-key-distinct-32ch';
    private const JOURNAL_KEY_V1 = 'stage7-test-journal-hmac-key-v1-32chars';
    private const JOURNAL_KEY_V2 = 'stage7-test-journal-hmac-key-v2-32chars';
    private const MANIFEST_KEY = 'stage7-test-manifest-hmac-key-distinct32';
    private const CUTOFF_KEY = 'stage7-test-cutoff-hmac-key-distinct32ch';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('drive');
        Storage::fake('dr_journal');
        DrRecoveryGate::clearForTests();
        DrSecurityOutboxService::clearCache();

        foreach ([
            'APP_ENV',
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_JOURNAL_SIGNING_KEY',
            'DRIVE_DR_JOURNAL_KEY_ID',
            'DRIVE_DR_JOURNAL_PREVIOUS_KEYS',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
            'DRIVE_DR_CUTOFF_SIGNING_KEY',
            'DRIVE_DR_CUTOFF_KEY_ID',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/stage7_outbox_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);
        config()->set('filesystems.archive_ops_dir', $this->tempDir . '/archive-ops');

        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', self::STATE_KEY);
        $this->setEnvVar('DRIVE_DR_JOURNAL_SIGNING_KEY', self::JOURNAL_KEY_V1);
        $this->setEnvVar('DRIVE_DR_JOURNAL_KEY_ID', 'journal-key-v1');
        $this->setEnvVar('DRIVE_DR_JOURNAL_PREVIOUS_KEYS', '');
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', self::MANIFEST_KEY);
        // Trust boundary: normal runtime & delivery worker do NOT carry DRIVE_DR_CUTOFF_SIGNING_KEY.
        $this->setEnvVar('DRIVE_DR_CUTOFF_SIGNING_KEY', null);
        $this->setEnvVar('DRIVE_DR_CUTOFF_KEY_ID', null);
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();
        DrSecurityOutboxService::clearCache();

        foreach ($this->savedEnv as $k => $v) {
            $this->setEnvVar($k, $v === false ? null : $v);
        }

        if ($this->tempDir !== '' && is_dir($this->tempDir)) {
            $it = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($this->tempDir, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($it as $entry) {
                $entry->isDir() ? @rmdir($entry->getPathname()) : @unlink($entry->getPathname());
            }
            @rmdir($this->tempDir);
        }

        parent::tearDown();
    }

    private function setEnvVar(string $key, ?string $value): void
    {
        if ($value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);

            return;
        }

        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    private function seedSecurityEvents(int $count = 3): void
    {
        for ($i = 1; $i <= $count; $i++) {
            DrSecurityOutboxService::record('test.security_event', 'test', (string) $i, ['seq_marker' => $i]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function runDeliver(array $args = []): array
    {
        $code = Artisan::call('drive:dr-deliver-journal', array_merge(['--once' => true], $args));
        $out = trim(Artisan::output());
        $lastLine = collect(explode("\n", $out))->filter()->last() ?? '{}';
        $decoded = json_decode((string) $lastLine, true);

        return ['exit' => $code, 'output' => $out, 'json' => is_array($decoded) ? $decoded : []];
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array{cutoff_file: string, key_file: string, artifact: array<string, mixed>}
     */
    private function issueAuthoritativeCutoff(
        ?int $seqOverride = null,
        ?string $outPath = null,
        array $overrides = [],
        string $signingKey = self::CUTOFF_KEY,
        string $keyId = 'cutoff-key-v1'
    ): array {
        $lastDelivered = DB::table('dr_security_outbox')
            ->where('status', 'delivered')
            ->orderByDesc('journal_seq')
            ->first();
        $lastCommitted = DB::table('dr_security_outbox')
            ->orderByDesc('id')
            ->first();

        $cutoffSeq = $seqOverride ?? ($lastDelivered ? (int) $lastDelivered->journal_seq : 0);
        $outboxId = $lastCommitted ? (int) $lastCommitted->id : ($lastDelivered ? (int) $lastDelivered->id : $cutoffSeq);
        $eventUuid = $lastCommitted ? (string) $lastCommitted->event_uuid : ($cutoffSeq > 0 ? (string) Str::uuid() : '');
        $eventHash = $lastDelivered ? (string) $lastDelivered->event_hash : str_repeat('0', 64);

        $payload = array_merge([
            'artifact_type' => 'authoritative_incident_cutoff',
            'source_env' => (string) config('app.env'),
            'source_db_identity' => DrRecoveryGate::currentDatabaseName(),
            'recovery_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
            'cutoff_seq' => $cutoffSeq,
            'last_committed_outbox_id' => $outboxId,
            'last_committed_event_uuid' => $eventUuid,
            'last_event_hash' => $eventHash,
            'issued_at' => now()->toIso8601String(),
            'expires_at' => now()->addHour()->toIso8601String(),
            'cutoff_id' => 'cutoff-' . Str::random(10),
            'key_id' => $keyId,
        ], $overrides);

        $signed = DrSecurityOutboxService::signAuthoritativeCutoff($payload, $signingKey, $keyId);
        $cutoffPath = $outPath ?? ($this->tempDir . '/auth-cutoff-' . Str::random(6) . '.json');
        file_put_contents($cutoffPath, json_encode($signed, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        $keyPath = $this->tempDir . '/cutoff-' . Str::random(6) . '.key';
        file_put_contents($keyPath, $signingKey);

        return [
            'cutoff_file' => $cutoffPath,
            'key_file' => $keyPath,
            'artifact' => $signed,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function runGenerateManifest(array $args = []): array
    {
        if (! empty($args['--sign']) && ! isset($args['--completeness-file'])) {
            $review = $this->tempDir.'/review-projection.json';
            $reviewArgs = ['--sign' => false, '--out' => $review] + $args;
            if (Artisan::call('drive:dr-generate-manifest', $reviewArgs) === 0 && is_file($review)) {
                $projection = json_decode(file_get_contents($review), true, flags: JSON_THROW_ON_ERROR);
                if (($projection['completeness_status'] ?? '') === 'COMPLETE') {
                    $fixture = new \Tests\Support\CorrectiveAuthorizationFixture($this->tempDir,
                        $projection['source_env'], $projection['source_db_identity']);
                    $fixture->publish();
                    $this->app->instance(\App\Support\Security\CorrectiveTrustRegistry::class,
                        new \App\Support\Security\CorrectiveTrustRegistry($this->tempDir));
                    $certificate = $this->tempDir.'/independent-completeness.json';
                    file_put_contents($certificate, json_encode($fixture->certificate($projection), JSON_THROW_ON_ERROR));
                    $args['--completeness-file'] = $certificate;
                }
                unlink($review);
            }
        }
        $code = Artisan::call('drive:dr-generate-manifest', $args);
        $out = trim(Artisan::output());
        $lastLine = collect(explode("\n", $out))->filter()->last() ?? '{}';
        $decoded = json_decode((string) $lastLine, true);

        return ['exit' => $code, 'output' => $out, 'json' => is_array($decoded) ? $decoded : []];
    }

    public function test_repeated_seal_reuses_verified_checkpoint(): void
    {
        $this->seedSecurityEvents(1);
        $first = $this->runDeliver(['--seal-checkpoint' => true]);
        $second = $this->runDeliver(['--seal-checkpoint' => true]);

        $this->assertSame(0, $first['exit'], $first['output']);
        $this->assertSame(0, $second['exit'], $second['output']);
        $this->assertSame($first['json']['sealed_checkpoint'], $second['json']['sealed_checkpoint']);
        $this->assertCount(1, Storage::disk('dr_journal')->files('checkpoints'));
    }

    public function test_01_contiguous_complete_journal_with_sealed_checkpoint_signs_and_reconciles_end_to_end(): void
    {
        $admin = User::create([
            'name' => 'Admin DR',
            'username' => 'admin-dr',
            'email' => 'admin-dr@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'super_admin'],
        ]);
        $exUser = User::create([
            'name' => 'Pegawai Pensiun',
            'username' => 'pensiun',
            'email' => 'pensiun@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'user',
            'is_active' => false,
            'access_modules' => ['drive'],
            'module_roles' => [],
        ]);
        $emp = Employee::create([
            'nama_lengkap' => 'Pegawai Pensiun',
            'nip' => '198505052010011009',
            'satuan_kerja' => 'Balai KSDA',
            'is_active' => false,
            'inactive_reason' => 'pensiun',
        ]);
        $exUser->update(['employee_id' => $emp->id]);
        $folder = DriveFolder::create([
            'user_id' => $exUser->id,
            'name' => 'Restricted Handover',
            'is_restricted' => true,
        ]);
        $file = DriveFile::create([
            'user_id' => $exUser->id,
            'folder_id' => $folder->id,
            'name' => 'rahasia.pdf',
            's3_key' => 'drive/rahasia.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 1024,
        ]);
        $share = DriveShare::create([
            'file_id' => $file->id,
            'created_by' => $exUser->id,
            'share_type' => 'public',
            'token' => 'tok-' . Str::random(12),
        ]);
        $share->delete();
        DrSecurityOutboxService::record('drive.handover_personal', 'user', (int) $exUser->id, [
            'from_user_id' => (int) $exUser->id,
            'to_user_id' => (int) $admin->id,
            'unit_id' => null,
            'handed_over_folders' => [[
                'id' => $folder->id,
                'unit_id' => null,
                'user_id' => $admin->id,
                'parent_id' => null,
                'name' => 'Restricted Handover',
                'origin_created_at' => \App\Support\Security\DrTimestamp::toUtcIso8601($folder->created_at, withMicroseconds: true),
                'is_restricted' => true,
                'is_system_managed' => false,
                'folder_scope' => 'general',
            ]],
            'handed_over_files' => [[
                'id' => $file->id,
                'user_id' => $admin->id,
                'unit_id' => null,
                'folder_id' => $folder->id,
                'storage_key_sha256' => hash('sha256', $file->s3_key),
            ]],
        ]);

        $deliver = $this->runDeliver(['--seal-checkpoint' => true]);
        $this->assertSame(0, $deliver['exit'], $deliver['output']);
        $this->assertNotNull($deliver['json']['sealed_checkpoint']);

        // Masuk mode recovery terlebih dahulu agar authoritative cutoff terikat pada recovery_epoch aktif.
        DrRecoveryGate::enterRecovery('test_restore', 'dr_reconcile_unit_test');
        $cutoff = $this->issueAuthoritativeCutoff();

        $manifestPath = $this->tempDir . '/manifest-signed.json';
        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--out' => $manifestPath,
            '--authoritative-cutoff-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertSame(0, $gen['exit'], $gen['output']);
        $this->assertSame('COMPLETE', $gen['json']['completeness_status']);
        $this->assertTrue($gen['json']['signed']);

        $manifest = json_decode((string) file_get_contents($manifestPath), true);
        $this->assertIsArray($manifest);
        $this->assertSame((string) config('app.env'), $manifest['source_env']);
        $this->assertContains($emp->id, $manifest['deactivated_employee_ids']);
        $this->assertContains($folder->id, $manifest['restricted_folder_ids']);
        $this->assertContains($share->id, $manifest['deleted_share_ids']);
        $this->assertCount(1, $manifest['handed_over_files']);

        // Simulasi DB snapshot stale sebelum mutasi terakhir, lalu reconcile dengan manifest signed
        DB::table('drive_files')->where('id', $file->id)->update(['user_id' => $exUser->id]);
        DB::table('kpg_employees')->where('id', $emp->id)->update(['is_active' => true]);

        $outboxBeforeReconcile = DB::table('dr_security_outbox')->count();
        $checkpointPath = $this->tempDir . '/reconcile-checkpoint.json';
        $recExit = Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifestPath,
            '--checkpoint' => $checkpointPath,
            '--apply' => true,
        ]);
        $this->assertSame(0, $recExit, Artisan::output());
        // Fail-closed: --apply tidak pernah auto-reopen sebelum verifikasi manual --reopen
        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->assertSame($admin->id, (int) DB::table('drive_files')->where('id', $file->id)->value('user_id'));
        $this->assertFalse((bool) DB::table('kpg_employees')->where('id', $emp->id)->value('is_active'));
        // Replay DR wajib memakai withoutRecording() agar tidak menghasilkan outbox storm
        $this->assertSame($outboxBeforeReconcile, DB::table('dr_security_outbox')->count());

        $reopenExit = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--checkpoint' => $checkpointPath,
            '--operator' => 'operator-dr',
            '--reviewer' => 'reviewer-dr',
            '--require-dual-control' => true,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertSame(0, $reopenExit, Artisan::output());
        $this->assertFalse(DrRecoveryGate::isLocked());
    }

    public function test_02_middle_sequence_gap_fails_closed_incomplete(): void
    {
        $this->seedSecurityEvents(4);
        $this->runDeliver(['--limit' => 1, '--seal-checkpoint' => true]);

        $batches = collect(Storage::disk('dr_journal')->files('batches'))->sort()->values();
        $this->assertCount(4, $batches);
        Storage::disk('dr_journal')->delete($batches[1]); // Hapus seq 2

        $manifestPath = $this->tempDir . '/gap-manifest.json';
        $gen = $this->runGenerateManifest(['--sign' => true, '--out' => $manifestPath]);
        $this->assertNotSame(0, $gen['exit']);
        $this->assertSame('INCOMPLETE', $gen['json']['completeness_status']);
        $this->assertStringContainsString('sequence_gap_expected_2_got_3', (string) $gen['json']['completeness_reason']);
        $this->assertFileDoesNotExist($manifestPath);
    }

    public function test_03_missing_tail_events_101_to_105_detected_against_authoritative_watermark(): void
    {
        $this->seedSecurityEvents(100);
        $deliver = $this->runDeliver(['--limit' => 50, '--seal-checkpoint' => true]);
        $this->assertSame(0, $deliver['exit']);

        // Event 101-105 committed di DB primer tetapi hilang sebelum delivery/crash DB
        $this->seedSecurityEvents(5);
        $cutoff = $this->issueAuthoritativeCutoff(105);

        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-watermark-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertNotSame(0, $gen['exit']);
        $this->assertSame('INCOMPLETE', $gen['json']['completeness_status']);
        $this->assertStringContainsString('missing_tail_events', (string) $gen['json']['completeness_reason']);

        // Gate tetap LOCKED tanpa automatic reopen
        DrRecoveryGate::enterRecovery('tail_loss_test', 'stage7_test');
        $this->assertTrue(DrRecoveryGate::isLocked());
    }

    public function test_04_missing_authoritative_watermark_yields_unknown_fail_closed(): void
    {
        $this->seedSecurityEvents(3);
        $this->runDeliver(); // Tanpa --seal-checkpoint
        Storage::disk('dr_journal')->delete(Storage::disk('dr_journal')->files('checkpoints'));

        $gen = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $gen['exit']);
        $this->assertSame('UNKNOWN', $gen['json']['completeness_status']);
        $this->assertSame('missing_authoritative_incident_cutoff', $gen['json']['completeness_reason']);
    }

    public function test_05_stale_sealed_checkpoint_fails_closed_incomplete(): void
    {
        $this->seedSecurityEvents(2);
        $this->runDeliver(['--seal-checkpoint' => true]);

        // Kirim batch 3..4 tanpa menyegel checkpoint baru -> checkpoint stale di seq 2
        $this->seedSecurityEvents(2);
        $this->runDeliver();

        // 1. Tanpa authoritative cutoff -> UNKNOWN (online_checkpoint tidak dapat mempromosikan COMPLETE)
        $genNoCutoff = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $genNoCutoff['exit']);
        $this->assertSame('UNKNOWN', $genNoCutoff['json']['completeness_status']);
        $this->assertSame('missing_authoritative_incident_cutoff', $genNoCutoff['json']['completeness_reason']);

        // 2. Dengan authoritative cutoff stale (seq=2 saat journal sudah seq=4) -> INCOMPLETE stale_cutoff_unverified_post_cutoff_events
        $staleCutoff = $this->issueAuthoritativeCutoff(2, null, [
            'cutoff_seq' => 2,
            'last_committed_outbox_id' => 2,
            'last_committed_event_uuid' => (string) DB::table('dr_security_outbox')->where('journal_seq', 2)->value('event_uuid'),
            'last_event_hash' => (string) DB::table('dr_security_outbox')->where('journal_seq', 2)->value('event_hash'),
        ]);
        $genStale = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $staleCutoff['cutoff_file'],
            '--cutoff-key-file' => $staleCutoff['key_file'],
        ]);
        $this->assertNotSame(0, $genStale['exit']);
        $this->assertSame('INCOMPLETE', $genStale['json']['completeness_status']);
        $this->assertStringContainsString('stale_cutoff_unverified_post_cutoff_events', (string) $genStale['json']['completeness_reason']);
    }

    public function test_06_concurrent_transaction_ordering_is_monotonic_and_hash_chained(): void
    {
        DB::transaction(function (): void {
            DrSecurityOutboxService::record('tx.a1', 'user', '1', ['step' => 1]);
            DB::transaction(function (): void {
                DrSecurityOutboxService::record('tx.nested', 'user', '2', ['step' => 2]);
            });
            DrSecurityOutboxService::record('tx.a2', 'user', '3', ['step' => 3]);
        });
        DrSecurityOutboxService::record('tx.b1', 'user', '4', ['step' => 4]);

        $deliver = $this->runDeliver(['--limit' => 2, '--seal-checkpoint' => true]);
        $this->assertSame(0, $deliver['exit']);
        $this->assertSame(2, $deliver['json']['batches_written']);

        $seqs = DB::table('dr_security_outbox')->orderBy('id')->pluck('journal_seq')->all();
        $this->assertSame([1, 2, 3, 4], array_map('intval', $seqs));

        $cutoff = $this->issueAuthoritativeCutoff();
        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertSame(0, $gen['exit'], $gen['output']);
        $this->assertSame('COMPLETE', $gen['json']['completeness_status']);
    }

    public function test_07_transaction_rollback_drops_outbox_row_atomically(): void
    {
        try {
            DB::transaction(function (): void {
                User::create([
                    'name' => 'Rollback User',
                    'username' => 'rollback-user',
                    'email' => 'rollback@bksda.test',
                    'password' => Hash::make('Secret123!'),
                    'role' => 'user',
                    'is_active' => true,
                ]);
                throw new \RuntimeException('simulated_abort');
            });
        } catch (\RuntimeException) {
        }

        $this->assertSame(0, DB::table('dr_security_outbox')->count());
        $this->assertNull(User::where('email', 'rollback@bksda.test')->first());
    }

    public function test_08_out_of_order_and_duplicate_delivery_handling(): void
    {
        $this->seedSecurityEvents(3);
        $this->runDeliver(['--seal-checkpoint' => true]);

        $batches = collect(Storage::disk('dr_journal')->files('batches'))->sort()->values();
        $origRaw = Storage::disk('dr_journal')->get($batches[0]);

        // Duplicate delivery identik wajib dide-duplikasi bersih -> tetap COMPLETE saat cutoff valid
        $cutoff = $this->issueAuthoritativeCutoff();
        Storage::disk('dr_journal')->put('batches/duplicate-copy.json', $origRaw);
        $genDup = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertSame(0, $genDup['exit'], $genDup['output']);
        $this->assertSame('COMPLETE', $genDup['json']['completeness_status']);

        // Conflicting duplicate dengan payload berbeda namun seq sama -> ditolak INCOMPLETE
        $tampered = json_decode((string) $origRaw, true);
        $tampered['events'][0]['event_hash'] = str_repeat('a', 64);
        unset($tampered['batch_sha256'], $tampered['signature_hmac_sha256']);
        $tampered['batch_sha256'] = hash('sha256', DrSecurityOutboxService::canonicalJson($tampered));
        $tampered['signature_hmac_sha256'] = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($tampered), self::JOURNAL_KEY_V1);
        Storage::disk('dr_journal')->put('batches/duplicate-copy.json', json_encode($tampered));

        $genConflict = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $genConflict['exit']);
        $this->assertSame('INCOMPLETE', $genConflict['json']['completeness_status']);
        $this->assertStringContainsString('conflicting_duplicate_seq', (string) $genConflict['json']['completeness_reason']);
    }

    public function test_09_external_write_ok_but_local_ack_fail_recovers_cleanly(): void
    {
        $this->seedSecurityEvents(2);
        $this->runDeliver(); // Menulis batch + ack ke delivered

        // Simulasikan kondisi crash setelah S3 put namun sebelum local DB ack (status masih delivering, watermarks/latest.json hilang)
        $rows = DB::table('dr_security_outbox')->orderBy('journal_seq')->get();
        DB::table('dr_security_outbox')->update(['status' => 'delivering', 'delivered_at' => null]);
        Storage::disk('dr_journal')->delete('watermarks/latest.json');

        $recover = $this->runDeliver(['--seal-checkpoint' => true]);
        $this->assertSame(0, $recover['exit'], $recover['output']);
        $this->assertSame(2, $recover['json']['recovered_events']);
        $this->assertSame(0, $recover['json']['delivered_events']);
        $this->assertSame(0, DB::table('dr_security_outbox')->where('status', '!=', 'delivered')->count());
        $this->assertTrue(Storage::disk('dr_journal')->exists('watermarks/latest.json'));

        $cutoff = $this->issueAuthoritativeCutoff();
        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertSame(0, $gen['exit'], $gen['output']);
        $this->assertSame((int) $rows->last()->journal_seq, (int) $gen['json']['journal_to_seq']);
    }

    public function test_10_db_commit_ok_but_external_delivery_fail_preserves_pending_and_blocks_seal(): void
    {
        $this->seedSecurityEvents(2);
        config()->set('filesystems.disks.dr_journal', [
            'driver' => 's3',
            'bucket' => 'fake-dr-journal',
            'endpoint' => 'http://127.0.0.1:9999',
        ]);

        $failingDisk = $this->createMock(FilesystemAdapter::class);
        $failingDisk->expects($this->once())->method('put')->willReturn(false);
        Storage::shouldReceive('disk')->with('dr_journal')->andReturn($failingDisk);

        $deliver = $this->runDeliver(['--seal-checkpoint' => true]);
        $this->assertNotSame(0, $deliver['exit']);
        $this->assertStringContainsString('journal_delivery_failed', $deliver['output']);
        $this->assertSame(2, DB::table('dr_security_outbox')->where('status', '!=', 'delivered')->count());
    }

    public function test_11_primary_db_lost_before_outbox_delivery_detected_by_watermark_cutoff(): void
    {
        $this->seedSecurityEvents(3);
        $this->runDeliver(['--seal-checkpoint' => true]);

        // Commit 2 event baru (4..5) yang masih pending di DB primer sebelum DB primer hilang
        $this->seedSecurityEvents(2);
        $cutoff = $this->issueAuthoritativeCutoff(5);

        // Simulasikan DB outbox kosong pasca restore snapshot lama
        DB::table('dr_security_outbox')->truncate();

        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-watermark-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertNotSame(0, $gen['exit']);
        $this->assertSame('INCOMPLETE', $gen['json']['completeness_status']);
        $this->assertStringContainsString('missing_tail_events', (string) $gen['json']['completeness_reason']);
    }

    public function test_12_journal_storage_unavailable_fails_closed(): void
    {
        Storage::forgetDisk('dr_journal');
        config()->set('filesystems.disks.dr_journal', [
            'driver' => 's3',
            'bucket' => '',
            'endpoint' => '',
        ]);

        $deliver = $this->runDeliver();
        $this->assertNotSame(0, $deliver['exit']);

        $gen = $this->runGenerateManifest();
        $this->assertNotSame(0, $gen['exit']);
        $this->assertStringContainsString('journal_storage_unavailable', $gen['output']);
    }

    public function test_13_invalid_hmac_signature_or_tampered_payload_or_checkpoint_fails_closed(): void
    {
        $this->seedSecurityEvents(2);
        $this->runDeliver(['--seal-checkpoint' => true]);

        // 13a. Tamper checkpoint signature
        $cpFile = Storage::disk('dr_journal')->files('checkpoints')[0];
        $origCpRaw = (string) Storage::disk('dr_journal')->get($cpFile);
        $cp = json_decode($origCpRaw, true);
        $cp['sealed_through_seq'] = 999;
        Storage::disk('dr_journal')->put($cpFile, json_encode($cp));

        $genCp = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $genCp['exit']);
        $this->assertSame('INCOMPLETE', $genCp['json']['completeness_status']);
        $this->assertSame('invalid_checkpoint_signature', $genCp['json']['completeness_reason']);

        // 13b. Tamper batch payload (dengan checkpoint asli dipulihkan)
        Storage::disk('dr_journal')->put($cpFile, $origCpRaw);
        $batchFile = Storage::disk('dr_journal')->files('batches')[0];
        $batch = json_decode((string) Storage::disk('dr_journal')->get($batchFile), true);
        $batch['events'][0]['event_type'] = 'tampered.event';
        Storage::disk('dr_journal')->put($batchFile, json_encode($batch));

        $genBatch = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $genBatch['exit']);
        $this->assertSame('INCOMPLETE', $genBatch['json']['completeness_status']);
        $this->assertStringContainsString('invalid_batch_signature_or_checksum', (string) $genBatch['json']['completeness_reason']);
    }

    public function test_14_key_rotation_verifies_historical_batches_with_previous_keys(): void
    {
        $this->seedSecurityEvents(2);
        $this->runDeliver();

        // Rotasi kunci online journal ke v2
        $this->setEnvVar('DRIVE_DR_JOURNAL_SIGNING_KEY', self::JOURNAL_KEY_V2);
        $this->setEnvVar('DRIVE_DR_JOURNAL_KEY_ID', 'journal-key-v2');
        $this->seedSecurityEvents(2);
        $deliverV2 = $this->runDeliver(['--seal-checkpoint' => true]);
        $this->assertSame(0, $deliverV2['exit']);
        $this->assertSame('journal-key-v2', $deliverV2['json']['key_id']);

        // Tanpa historical key v1 -> verifikasi wajib fail-closed
        $genWithoutV1 = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $genWithoutV1['exit']);
        $this->assertSame('INCOMPLETE', $genWithoutV1['json']['completeness_status']);

        // Dengan DRIVE_DR_JOURNAL_PREVIOUS_KEYS + cutoff otoritatif -> verifikasi lintas rotasi COMPLETE
        $this->setEnvVar('DRIVE_DR_JOURNAL_PREVIOUS_KEYS', json_encode(['journal-key-v1' => self::JOURNAL_KEY_V1]));
        $cutoff = $this->issueAuthoritativeCutoff();
        $genWithV1 = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $cutoff['cutoff_file'],
            '--cutoff-key-file' => $cutoff['key_file'],
        ]);
        $this->assertSame(0, $genWithV1['exit'], $genWithV1['output']);
        $this->assertSame('COMPLETE', $genWithV1['json']['completeness_status']);
        $this->assertSame(4, (int) $genWithV1['json']['journal_to_seq']);
    }

    public function test_15_invalid_manifest_cutoff_and_incomplete_journal_rejected_plus_secret_scrubbing(): void
    {
        DrSecurityOutboxService::record('user.iam_changed', 'user', '99', [
            'id' => 99,
            'password' => 'plaintext-should-be-scrubbed',
            'two_factor_secret' => 'totp-secret',
            'remember_token' => 'rem-tok',
            'api_signing_key' => 'key-secret',
            'must_change_password' => true,
            'is_active' => true,
        ]);

        $row = DB::table('dr_security_outbox')->first();
        $payload = json_decode((string) $row->payload_json, true);
        $this->assertArrayNotHasKey('password', $payload);
        $this->assertArrayNotHasKey('two_factor_secret', $payload);
        $this->assertArrayNotHasKey('remember_token', $payload);
        $this->assertArrayNotHasKey('api_signing_key', $payload);
        $this->assertTrue($payload['must_change_password']);

        $baseManifest = [
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'dr-cutoff-test-1',
            'sequence' => 1,
            'previous_sequence' => 0,
            'generated_at' => gmdate('c'),
            'expires_at' => now()->addHours(2)->toIso8601String(),
            'source_env' => (string) config('app.env'),
            'target_env' => (string) config('app.env'),
            'target_db_identity' => DrRecoveryGate::currentDatabaseName(),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint(),
            'token_revocation_cutoff' => now()->addHours(2)->toIso8601String(),
            'completeness_status' => 'COMPLETE',
            'authoritative_cutoff_id' => 'cutoff-test-15',
            'authoritative_cutoff_seq' => 1,
        ];

        $expected = [
            'target_env' => (string) config('app.env'),
            'target_db' => DrRecoveryGate::currentDatabaseName(),
            'min_sequence' => 0,
        ];

        $signedFutureCutoff = DrRecoveryGate::signManifest($baseManifest, self::MANIFEST_KEY);
        $resCutoff = DrRecoveryGate::verifySignedManifest($signedFutureCutoff, self::MANIFEST_KEY, $expected);
        $this->assertFalse($resCutoff['valid']);
        $this->assertSame('invalid_manifest_cutoff', $resCutoff['reason_code']);

        $signedIncomplete = DrRecoveryGate::signManifest(array_merge($baseManifest, [
            'token_revocation_cutoff' => gmdate('c'),
            'completeness_status' => 'INCOMPLETE',
        ]), self::MANIFEST_KEY);
        $resIncomplete = DrRecoveryGate::verifySignedManifest($signedIncomplete, self::MANIFEST_KEY, $expected);
        $this->assertFalse($resIncomplete['valid']);
        $this->assertSame('manifest_incomplete_journal', $resIncomplete['reason_code']);
    }

    public function test_16_r1_stale_sealed_checkpoint_without_authoritative_cutoff_returns_unknown_and_keeps_gate_locked(): void
    {
        // Skenario eksak REV-05: seal online checkpoint di 100 -> commit 101..105 -> DB primer musnah -> tanpa cutoff -> UNKNOWN
        $this->seedSecurityEvents(100);
        $deliver = $this->runDeliver(['--limit' => 50, '--seal-checkpoint' => true]);
        $this->assertSame(0, $deliver['exit'], $deliver['output']);
        $this->assertNull(getenv('DRIVE_DR_CUTOFF_SIGNING_KEY') ?: null);

        $this->seedSecurityEvents(5);
        $cutoff105 = $this->issueAuthoritativeCutoff(105);

        // Simulasikan DB primer hilang & gate LOCKED (epoch = 1)
        DB::table('dr_security_outbox')->truncate();
        DrRecoveryGate::enterRecovery('primary_db_lost', 'rev05_exact_test');
        $cutoff105Epoch1 = $this->issueAuthoritativeCutoff(
            105,
            null,
            [
                'last_committed_outbox_id' => $cutoff105['artifact']['last_committed_outbox_id'],
                'last_committed_event_uuid' => $cutoff105['artifact']['last_committed_event_uuid'],
                'last_event_hash' => $cutoff105['artifact']['last_event_hash'],
                'recovery_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
            ]
        );

        $manifestOut = $this->tempDir . '/rev05-manifest.json';

        // 1. Tanpa authoritative cutoff (hanya ada sealed_checkpoint=100 & delivery watermark=100) -> WAJIB UNKNOWN, tolak --sign!
        $genNoCutoff = $this->runGenerateManifest(['--sign' => true, '--out' => $manifestOut]);
        $this->assertNotSame(0, $genNoCutoff['exit']);
        $this->assertSame('UNKNOWN', $genNoCutoff['json']['completeness_status']);
        $this->assertSame('missing_authoritative_incident_cutoff', $genNoCutoff['json']['completeness_reason']);
        $this->assertFalse($genNoCutoff['json']['signed']);
        $this->assertFileDoesNotExist($manifestOut);
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 2. Dengan authoritative cutoff 105 saat external journal baru 100 -> WAJIB INCOMPLETE missing_tail_events, tolak --sign!
        $genIncomplete = $this->runGenerateManifest([
            '--sign' => true,
            '--out' => $manifestOut,
            '--authoritative-cutoff-file' => $cutoff105Epoch1['cutoff_file'],
            '--cutoff-key-file' => $cutoff105Epoch1['key_file'],
        ]);
        $this->assertNotSame(0, $genIncomplete['exit']);
        $this->assertSame('INCOMPLETE', $genIncomplete['json']['completeness_status']);
        $this->assertStringContainsString('missing_tail_events', (string) $genIncomplete['json']['completeness_reason']);
        $this->assertFalse($genIncomplete['json']['signed']);
        $this->assertFileDoesNotExist($manifestOut);
        $this->assertTrue(DrRecoveryGate::isLocked());
    }

    public function test_17_r1_five_key_separation_and_cutoff_tamper_forgery_expiry_replay_anti_rollback_rejected(): void
    {
        $this->seedSecurityEvents(3);
        $this->runDeliver(['--seal-checkpoint' => true]);
        DrRecoveryGate::enterRecovery('incident_cutoff_hardening', 'r1_cutoff_checks');

        $valid = $this->issueAuthoritativeCutoff();
        $manifestOut = $this->tempDir . '/r1-manifest.json';

        // 1. Key separation: cutoff key == manifest key, journal key, state key, atau APP_KEY wajib ditolak
        foreach ([
            ['key' => self::MANIFEST_KEY, 'code' => 'key_separation_violation'],
            ['key' => self::JOURNAL_KEY_V1, 'code' => 'cutoff_key_equals_journal_key'],
            ['key' => self::STATE_KEY, 'code' => 'cutoff_key_equals_state_key'],
            ['key' => (string) config('app.key'), 'code' => 'cutoff_key_equals_app_key'],
        ] as $idx => $badPeer) {
            $badArtifact = $this->issueAuthoritativeCutoff(null, null, [], $badPeer['key'], 'cutoff-bad-' . $idx);
            $resBadKey = $this->runGenerateManifest([
                '--sign' => true,
                '--out' => $manifestOut,
                '--authoritative-cutoff-file' => $badArtifact['cutoff_file'],
                '--cutoff-key-file' => $badArtifact['key_file'],
            ]);
            $this->assertNotSame(0, $resBadKey['exit'], "Key collision {$badPeer['code']} must fail");
        }

        // 2. Tolak unsigned artifact, wrong-key signature, sealed_checkpoint, delivery_watermark, wrong env/db/epoch, expired, future
        $unsignedPath = $this->tempDir . '/unsigned-cutoff.json';
        $unsigned = $valid['artifact'];
        unset($unsigned['signature_hmac_sha256']);
        file_put_contents($unsignedPath, json_encode($unsigned));
        $rUnsigned = $this->runGenerateManifest(['--sign' => true, '--authoritative-cutoff-file' => $unsignedPath, '--cutoff-key-file' => $valid['key_file']]);
        $this->assertNotSame(0, $rUnsigned['exit']);
        $this->assertSame('authoritative_cutoff_missing_field', $rUnsigned['json']['completeness_reason']);

        $journalSigned = $this->issueAuthoritativeCutoff(null, null, [], self::JOURNAL_KEY_V1, 'cutoff-key-v1');
        $rJournalSigned = $this->runGenerateManifest(['--sign' => true, '--authoritative-cutoff-file' => $journalSigned['cutoff_file'], '--cutoff-key-file' => $valid['key_file']]);
        $this->assertNotSame(0, $rJournalSigned['exit']);
        $this->assertSame('authoritative_cutoff_signature_invalid', $rJournalSigned['json']['completeness_reason']);

        $sealedCheckpointRel = Storage::disk('dr_journal')->files('checkpoints')[0];
        $sealedCheckpointAbs = $this->tempDir . '/sealed-cp.json';
        file_put_contents($sealedCheckpointAbs, (string) Storage::disk('dr_journal')->get($sealedCheckpointRel));
        $rSealedFed = $this->runGenerateManifest(['--sign' => true, '--authoritative-watermark-file' => $sealedCheckpointAbs, '--cutoff-key-file' => $valid['key_file']]);
        $this->assertNotSame(0, $rSealedFed['exit']);
        $this->assertSame('authoritative_cutoff_invalid_type', $rSealedFed['json']['completeness_reason']);

        foreach ([
            ['override' => ['source_env' => 'production'], 'reason' => 'authoritative_cutoff_source_env_mismatch'],
            ['override' => ['source_db_identity' => 'wrong_db'], 'reason' => 'authoritative_cutoff_source_db_mismatch'],
            ['override' => ['recovery_epoch' => 999], 'reason' => 'authoritative_cutoff_epoch_mismatch'],
            ['override' => ['expires_at' => now()->subMinute()->toIso8601String()], 'reason' => 'authoritative_cutoff_expired'],
            ['override' => ['issued_at' => now()->addMinutes(15)->toIso8601String(), 'expires_at' => now()->addHours(2)->toIso8601String()], 'reason' => 'authoritative_cutoff_future_issued'],
        ] as $case) {
            $bad = $this->issueAuthoritativeCutoff(null, null, $case['override']);
            $res = $this->runGenerateManifest([
                '--sign' => true,
                '--authoritative-watermark-file' => $bad['cutoff_file'],
                '--cutoff-key-file' => $bad['key_file'],
            ]);
            $this->assertNotSame(0, $res['exit']);
            $this->assertSame($case['reason'], $res['json']['completeness_reason']);
        }

        // 3. Valid cutoff matching delivered 3 events -> COMPLETE -> --apply -> simpan anti-rollback -> replay & stale ditolak!
        $resOk = $this->runGenerateManifest([
            '--sign' => true,
            '--out' => $manifestOut,
            '--authoritative-cutoff-file' => $valid['cutoff_file'],
            '--cutoff-key-file' => $valid['key_file'],
        ]);
        $this->assertSame(0, $resOk['exit'], $resOk['output']);
        $this->assertSame('COMPLETE', $resOk['json']['completeness_status']);
        $this->assertTrue($resOk['json']['signed']);

        $cpPath = $this->tempDir . '/r1-reconcile-cp.json';
        $recOk = Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifestOut,
            '--checkpoint' => $cpPath,
            '--apply' => true,
        ]);
        $this->assertSame(0, $recOk, Artisan::output());

        // Replay cutoff_id yang sudah dikonsumsi wajib ditolak pada generate-manifest maupun --apply kedua
        $resReplay = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $valid['cutoff_file'],
            '--cutoff-key-file' => $valid['key_file'],
        ]);
        $this->assertNotSame(0, $resReplay['exit']);
        $this->assertSame('replayed_authoritative_cutoff', $resReplay['json']['completeness_reason']);

        $staleCutoff = $this->issueAuthoritativeCutoff(2, null, ['cutoff_seq' => 2]);
        $resStale = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-cutoff-file' => $staleCutoff['cutoff_file'],
            '--cutoff-key-file' => $staleCutoff['key_file'],
        ]);
        $this->assertNotSame(0, $resStale['exit']);
        $this->assertSame('stale_authoritative_cutoff', $resStale['json']['completeness_reason']);
    }

    public function test_18_r1_complete_with_valid_authoritative_cutoff_105_after_delivery_catchup(): void
    {
        $this->seedSecurityEvents(100);
        $this->runDeliver(['--limit' => 50, '--seal-checkpoint' => true]);
        $this->seedSecurityEvents(5);

        // Semua 105 event berhasil di-deliver sebelum primary hilang -> cutoff 105 cocok 100% -> COMPLETE
        $deliver2 = $this->runDeliver(['--limit' => 50]);
        $this->assertSame(0, $deliver2['exit'], $deliver2['output']);

        DrRecoveryGate::enterRecovery('full_catchup_test', 'r1_complete_105');
        $cutoff105 = $this->issueAuthoritativeCutoff(105);
        $manifestOut = $this->tempDir . '/manifest-105.json';

        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--out' => $manifestOut,
            '--authoritative-cutoff-file' => $cutoff105['cutoff_file'],
            '--cutoff-key-file' => $cutoff105['key_file'],
        ]);
        $this->assertSame(0, $gen['exit'], $gen['output']);
        $this->assertSame('COMPLETE', $gen['json']['completeness_status']);
        $this->assertSame(105, (int) $gen['json']['journal_to_seq']);
        $this->assertTrue($gen['json']['signed']);
        $this->assertFileExists($manifestOut);
    }
}
