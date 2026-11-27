<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class Stage7DrGateHardeningTest extends TestCase
{
    use RefreshDatabase;

    private ?string $tempDir = null;

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('drive');
        DrRecoveryGate::clearForTests();

        foreach ([
            'APP_ENV',
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/stage7_dr_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);
        config()->set('filesystems.archive_ops_dir', $this->tempDir . '/archive-ops');
        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();

        foreach ($this->savedEnv as $k => $val) {
            if ($val === false) {
                putenv($k);
                unset($_ENV[$k], $_SERVER[$k]);
            } else {
                putenv("{$k}={$val}");
                $_ENV[$k] = $val;
                $_SERVER[$k] = $val;
            }
        }

        if ($this->tempDir && is_dir($this->tempDir)) {
            foreach (glob($this->tempDir . '/*') ?: [] as $f) {
                @unlink($f);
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

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function makeManifest(string $manifestKey, int $sequence = 1, array $overrides = []): array
    {
        $now = gmdate('c');
        $payload = array_merge([
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'dr-m-' . $sequence . '-' . Str::random(6),
            'sequence' => $sequence,
            'previous_sequence' => max(0, $sequence - 1),
            'source_env' => 'primary',
            'target_env' => (string) config('app.env'),
            'target_db_identity' => (string) config('database.connections.' . config('database.default') . '.database'),
            'generated_at' => $now,
            'expires_at' => gmdate('c', time() + 3600),
            'token_revocation_cutoff' => gmdate('c', time() - 5),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint((string) config('app.key')),
            'completeness_status' => 'COMPLETE',
            'authoritative_cutoff_id' => 'cutoff-hardening-' . $sequence,
            'authoritative_cutoff_seq' => max(1, $sequence),
            'revoke_all_tokens_before_cutoff' => false,
            'users' => [],
            'unit_members' => [],
            'unit_member_user_ids' => [],
            'unit_member_removals' => [],
            'employees' => [],
            'deleted_share_ids' => [],
            'restricted_folder_ids' => [],
            'deactivated_location_ids' => [],
            'handed_over_folders' => [],
            'handed_over_files' => [],
            'force_deleted_files' => [],
        ], $overrides);

        return DrRecoveryGate::signManifest($payload, $manifestKey);
    }

    public function test_three_key_hmac_separation_and_production_missing_or_tampered_state_fail_closed(): void
    {
        $appKey = (string) config('app.key');
        $manifestKey = 'stage7-manifest-secret-key-2026';

        // 1. State HMAC key kosong, sama dengan APP_KEY, atau sama dengan manifest key -> ditolak
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', '');
        $this->assertSame('state_hmac_key_missing', DrRecoveryGate::validateStateHmacKey(null, $manifestKey));
        $this->assertSame('state_hmac_key_equals_app_key', DrRecoveryGate::validateStateHmacKey($appKey, $manifestKey));
        $this->assertSame('state_hmac_key_equals_manifest_key', DrRecoveryGate::validateStateHmacKey($manifestKey, $manifestKey));
        $this->assertNull(DrRecoveryGate::validateStateHmacKey('stage7-distinct-state-hmac-key-2026', $manifestKey));

        // 2. Dalam APP_ENV=production: state file hilang -> gate fail-closed LOCKED (503)
        $this->setEnvVar('APP_ENV', 'production');
        config(['app.env' => 'production']);
        try {
            $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', 'stage7-distinct-state-hmac-key-2026');
            $this->assertTrue(DrRecoveryGate::isLocked());
            $this->getJson('/api/health')->assertStatus(503);

            // Init bootstrap -> LOCKED terlebih dahulu dan menghasilkan init marker; bootstrap ulang wajib ditolak
            $state = DrRecoveryGate::initBootstrap('fresh_install', 'prod.operator', 'production', ':memory:', null, $manifestKey);
            $this->assertSame('RECOVERY_LOCKED', $state['status']);
            $this->assertFileExists(DrRecoveryGate::initMarkerPath());

            $tamperedRaw = json_decode((string) file_get_contents(DrRecoveryGate::stateFilePath()), true);
            $tamperedRaw['status'] = 'OPEN'; // bypass tanpa recompute HMAC
            file_put_contents(DrRecoveryGate::stateFilePath(), json_encode($tamperedRaw));
            $this->assertTrue(DrRecoveryGate::isLocked(), 'State file yang dirusak wajib terkunci fail-closed.');

            $this->expectException(\RuntimeException::class);
            DrRecoveryGate::initBootstrap('fresh_install', 'prod.operator', 'production', ':memory:', null, $manifestKey);
        } finally {
            $this->setEnvVar('APP_ENV', 'testing');
            config(['app.env' => 'testing']);
        }
    }

    public function test_manifest_sequence_gap_multi_row_2fa_decryption_dual_control_and_empirical_token_check(): void
    {
        $manifestKey = 'stage7-manifest-secret-key-2026';
        $stateKey = 'stage7-distinct-state-hmac-key-2026';
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', $manifestKey);
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', $stateKey);

        config([
            'filesystems.disks.drive.driver' => 's3',
            'filesystems.disks.drive.endpoint' => 'https://storage.bksdakaltim.web.id',
            'filesystems.disks.drive.bucket' => 'bksda-drive',
        ]);

        // Seed 2 user dengan kolom 2FA terenkripsi; baris ke-2 sengaja dirusak ciphertext recovery codes-nya
        $u1 = User::create([
            'name' => 'TwoFA User 1',
            'username' => '199001012015011001',
            'email' => 'u1@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'is_active' => true,
        ]);
        $u2 = User::create([
            'name' => 'TwoFA User 2',
            'username' => '199001012015011002',
            'email' => 'u2@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'is_active' => true,
        ]);
        DB::table('users')->where('id', $u1->id)->update([
            'two_factor_secret' => Crypt::encryptString('JBSWY3DPEHPK3PXP'),
            'two_factor_recovery_codes' => Crypt::encryptString(json_encode(['AAAA-BBBB', 'CCCC-DDDD'])),
        ]);
        DB::table('users')->where('id', $u2->id)->update([
            'two_factor_secret' => Crypt::encryptString('JBSWY3DPEHPK3PXQ'),
            'two_factor_recovery_codes' => 'corrupted-ciphertext-row-2',
        ]);

        DrRecoveryGate::enterRecovery('dr.op', (string) config('app.env'), (string) config('database.connections.' . config('database.default') . '.database'));
        DrRecoveryGate::updateRecoveryState(['last_sequence' => 1], 'TEST_SEQ', 'dr.op');

        // 1. Sequence gap (1 -> 3 dengan previous_sequence = 2) ditolak
        $gapManifest = $this->makeManifest($manifestKey, 3, ['previous_sequence' => 2]);
        $gapCheck = DrRecoveryGate::verifySignedManifest($gapManifest, $manifestKey, [
            'target_env' => (string) config('app.env'),
            'target_db' => ':memory:',
            'min_sequence' => 1,
        ]);
        $this->assertFalse($gapCheck['valid']);
        $this->assertSame('manifest_sequence_gap', $gapCheck['reason_code']);

        // 2. Kerusakan dekripsi baris ke-2 terdeteksi fail-closed
        $seq2Manifest = $this->makeManifest($manifestKey, 2, ['previous_sequence' => 1]);
        $decryptFailCheck = DrRecoveryGate::verifySignedManifest($seq2Manifest, $manifestKey, [
            'target_env' => (string) config('app.env'),
            'target_db' => ':memory:',
            'min_sequence' => 1,
        ]);
        $this->assertFalse($decryptFailCheck['valid']);
        $this->assertSame('two_factor_recovery_decrypt_failed', $decryptFailCheck['reason_code']);

        // Perbaiki baris ke-2 -> verifikasi manifest lulus
        DB::table('users')->where('id', $u2->id)->update([
            'two_factor_recovery_codes' => Crypt::encryptString(json_encode(['EEEE-FFFF', 'GGGG-HHHH'])),
        ]);
        $validCheck = DrRecoveryGate::verifySignedManifest($seq2Manifest, $manifestKey, [
            'target_env' => (string) config('app.env'),
            'target_db' => ':memory:',
            'min_sequence' => 1,
        ]);
        $this->assertTrue($validCheck['valid'], json_encode($validCheck));

        // 3. Apply manifest dengan revoke_all_tokens_before_cutoff=true, lalu sisipkan stale token untuk uji empirical reopen guard
        $staleTokenUser = User::create([
            'name' => 'Inactive Stale User',
            'username' => '199101012016011003',
            'email' => 'u3@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'is_active' => false,
        ]);
        $manifestPath = $this->tempDir . '/seq2.json';
        $checkpointPath = $this->tempDir . '/dr.checkpoint.json';
        $applyManifest = $this->makeManifest($manifestKey, 2, [
            'previous_sequence' => 1,
            'token_revocation_cutoff' => gmdate('c', time() + 60),
            'revoke_all_tokens_before_cutoff' => true,
        ]);
        file_put_contents($manifestPath, json_encode($applyManifest));

        $applyExit = Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $manifestPath,
            '--target-env' => (string) config('app.env'),
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--operator' => 'dr.operator',
        ]);
        $this->assertSame(0, $applyExit, Artisan::output());

        // Tambah token aktif milik user nonaktif (bypass) -> --reopen wajib menolak secara empiris
        DB::table('personal_access_tokens')->insert([
            'tokenable_type' => User::class,
            'tokenable_id' => $staleTokenUser->id,
            'name' => 'stale-token',
            'token' => hash('sha256', 'stale-plain'),
            'abilities' => '["*"]',
            'created_at' => now()->subMinute(),
            'updated_at' => now()->subMinute(),
        ]);

        // --reopen tanpa dual-control reviewer berbeda ditolak
        $noReviewerExit = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'dr.operator',
            '--reviewer' => 'dr.operator',
            '--require-dual-control' => true,
            '--target-env' => (string) config('app.env'),
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertSame(1, $noReviewerExit);

        // --reopen dengan reviewer berbeda namun token stale masih ada -> ditolak fail-closed
        $staleTokenExit = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'dr.operator',
            '--reviewer' => 'dr.reviewer',
            '--require-dual-control' => true,
            '--target-env' => (string) config('app.env'),
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertSame(1, $staleTokenExit);

        // Hapus token stale -> --reopen berhasil dengan dual-control teraudit
        DB::table('personal_access_tokens')->delete();
        $okExit = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'dr.operator',
            '--reviewer' => 'dr.reviewer',
            '--require-dual-control' => true,
            '--target-env' => (string) config('app.env'),
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertSame(0, $okExit, Artisan::output());
        $this->assertFalse(DrRecoveryGate::isLocked());
        $finalState = DrRecoveryGate::readState();
        $this->assertSame('dr.reviewer', $finalState['reviewed_by']);
    }
}
