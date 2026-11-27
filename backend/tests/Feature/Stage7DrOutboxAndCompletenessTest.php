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
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/stage7_outbox_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);

        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', self::STATE_KEY);
        $this->setEnvVar('DRIVE_DR_JOURNAL_SIGNING_KEY', self::JOURNAL_KEY_V1);
        $this->setEnvVar('DRIVE_DR_JOURNAL_KEY_ID', 'journal-key-v1');
        $this->setEnvVar('DRIVE_DR_JOURNAL_PREVIOUS_KEYS', '');
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', self::MANIFEST_KEY);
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
     * @return array<string, mixed>
     */
    private function runGenerateManifest(array $args = []): array
    {
        $code = Artisan::call('drive:dr-generate-manifest', $args);
        $out = trim(Artisan::output());
        $lastLine = collect(explode("\n", $out))->filter()->last() ?? '{}';
        $decoded = json_decode((string) $lastLine, true);

        return ['exit' => $code, 'output' => $out, 'json' => is_array($decoded) ? $decoded : []];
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
                'is_restricted' => true,
                'is_system_managed' => false,
                'folder_scope' => 'general',
            ]],
            'handed_over_files' => [[
                'id' => $file->id,
                'user_id' => $admin->id,
                'unit_id' => null,
                'folder_id' => $folder->id,
            ]],
        ]);

        $deliver = $this->runDeliver(['--seal-checkpoint' => true]);
        $this->assertSame(0, $deliver['exit'], $deliver['output']);
        $this->assertNotNull($deliver['json']['sealed_checkpoint']);

        $manifestPath = $this->tempDir . '/manifest-signed.json';
        $gen = $this->runGenerateManifest(['--sign' => true, '--out' => $manifestPath]);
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
        DrRecoveryGate::enterRecovery('test_restore', 'dr_reconcile_unit_test');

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
        $authWatermark = $this->tempDir . '/auth-watermark.json';
        file_put_contents($authWatermark, json_encode(['last_journal_seq' => 105]));

        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-watermark-file' => $authWatermark,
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
        $this->assertSame('missing_authoritative_watermark', $gen['json']['completeness_reason']);
    }

    public function test_05_stale_sealed_checkpoint_fails_closed_incomplete(): void
    {
        $this->seedSecurityEvents(2);
        $this->runDeliver(['--seal-checkpoint' => true]);

        // Kirim batch 3..4 tanpa menyegel checkpoint baru -> checkpoint stale di seq 2
        $this->seedSecurityEvents(2);
        $this->runDeliver();

        $gen = $this->runGenerateManifest(['--sign' => true]);
        $this->assertNotSame(0, $gen['exit']);
        $this->assertSame('INCOMPLETE', $gen['json']['completeness_status']);
        $this->assertStringContainsString('stale_sealed_checkpoint', (string) $gen['json']['completeness_reason']);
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

        $gen = $this->runGenerateManifest(['--sign' => true]);
        $this->assertSame(0, $gen['exit']);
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

        // Duplicate delivery identik wajib dide-duplikasi bersih -> tetap COMPLETE
        Storage::disk('dr_journal')->put('batches/duplicate-copy.json', $origRaw);
        $genDup = $this->runGenerateManifest(['--sign' => true]);
        $this->assertSame(0, $genDup['exit']);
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

        $gen = $this->runGenerateManifest(['--sign' => true]);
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
        $failingDisk->method('put')->willReturn(false);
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
        $externalAuth = $this->tempDir . '/external-db-watermark.json';
        file_put_contents($externalAuth, json_encode(['last_journal_seq' => 5]));

        // Simulasikan DB outbox kosong pasca restore snapshot lama
        DB::table('dr_security_outbox')->truncate();

        $gen = $this->runGenerateManifest([
            '--sign' => true,
            '--authoritative-watermark-file' => $externalAuth,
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

        // Dengan DRIVE_DR_JOURNAL_PREVIOUS_KEYS -> verifikasi lintas rotasi COMPLETE
        $this->setEnvVar('DRIVE_DR_JOURNAL_PREVIOUS_KEYS', json_encode(['journal-key-v1' => self::JOURNAL_KEY_V1]));
        $genWithV1 = $this->runGenerateManifest(['--sign' => true]);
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
}
