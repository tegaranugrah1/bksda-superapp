<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use Database\Seeders\BmnMasterDataSeeder;
use Database\Seeders\DriveHierarchicalFoldersSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DrRecoveryReconciliationTest extends TestCase
{
    use RefreshDatabase;

    private string $tempDir;
    private string $signingKey = 'dr-test-hmac-key-external-2026-secret';
    private string $stateHmacKey = 'dr-test-state-hmac-key-separated-2026-v1';

    protected function setUp(): void
    {
        parent::setUp();
        config(['auth.two_factor_enforce' => false, 'broadcasting.default' => 'null']);
        DriveAccess::clearCache();
        Storage::fake('drive');
        Storage::fake('drive_signer');
        Storage::fake('local');

        $this->tempDir = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'bksda-dr-test-' . bin2hex(random_bytes(4));
        mkdir($this->tempDir, 0775, true);
        config()->set('filesystems.archive_ops_dir', $this->tempDir . DIRECTORY_SEPARATOR . 'archive-ops');

        putenv('DRIVE_DR_RECOVERY_MODE');
        putenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE');
        putenv('DRIVE_DR_MANIFEST_HMAC_KEY');
        $_ENV['DRIVE_DR_STATE_HMAC_KEY'] = $this->stateHmacKey;
        $_SERVER['DRIVE_DR_STATE_HMAC_KEY'] = $this->stateHmacKey;
        putenv('DRIVE_DR_STATE_HMAC_KEY=' . $this->stateHmacKey);
        DrRecoveryGate::clearForTests();

        $this->seed(BmnMasterDataSeeder::class);
        User::factory()->create([
            'username' => '198001012005011099',
            'name' => 'Super Admin DR Test',
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['kepegawaian', 'bmn', 'drive', 'dereporting', 'surat_tugas'],
        ]);
        $this->seed(DriveHierarchicalFoldersSeeder::class);
    }

    protected function tearDown(): void
    {
        putenv('DRIVE_DR_RECOVERY_MODE');
        putenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE');
        putenv('DRIVE_DR_MANIFEST_HMAC_KEY');
        putenv('DRIVE_DR_STATE_HMAC_KEY');
        unset($_ENV['DRIVE_DR_RECOVERY_MODE'], $_SERVER['DRIVE_DR_RECOVERY_MODE'], $_ENV['DRIVE_DR_STATE_HMAC_KEY'], $_SERVER['DRIVE_DR_STATE_HMAC_KEY']);
        unset($_ENV['DRIVE_REQUIRE_RECOVERY_STATE_FILE'], $_SERVER['DRIVE_REQUIRE_RECOVERY_STATE_FILE']);
        unset($_ENV['DRIVE_DR_MANIFEST_HMAC_KEY'], $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY']);

        DrRecoveryGate::clearForTests();
        $this->deleteDir($this->tempDir);
        parent::tearDown();
    }

    public function test_recovery_gate_fails_closed_across_all_http_surfaces_and_corrupted_state(): void
    {
        [, $user] = $this->createEmployeeAndUser('199101012020011001', 'user', ['drive', 'portal'], ['drive' => 'user']);
        $token = $user->createToken('pre-backup')->plainTextToken;

        $code = Artisan::call('drive:dr-reconcile', [
            '--enter-recovery' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
        ]);
        $this->assertSame(0, $code, Artisan::output());
        $this->assertTrue(DrRecoveryGate::isLocked());

        // Seluruh rute HTTP wajib tertutup HTTP 503 saat gate aktif
        $this->postJson('/api/login', ['username' => $user->username, 'password' => 'SecretPass123!'])
            ->assertStatus(503)
            ->assertJsonPath('recovery_mode', true);
        $this->postJson('/api/login/2fa', ['challenge_token' => 'fake', 'code' => '123456'])
            ->assertStatus(503)
            ->assertJsonPath('recovery_mode', true);
        $this->withToken($token)->getJson('/api/me')->assertStatus(503);
        $this->withToken($token)->getJson('/api/drive')->assertStatus(503);
        $this->withToken($token)->getJson('/api/mobile/dashboard')->assertStatus(503);
        $this->withToken($token)->postJson('/api/drive/upload/complete', [])->assertStatus(503);
        $this->getJson('/api/drive/s/anypublictoken')->assertStatus(503);
        $this->postJson('/api/drive/s/anypublictoken/download')->assertStatus(503);
        $this->getJson('/api/health')
            ->assertStatus(503)
            ->assertJsonPath('status', 'recovery_mode');

        // Korupsi file state di disk (menguji ketahanan checksum + simulasi restart) -> tetap fail-closed
        $statePath = DrRecoveryGate::stateFilePath();
        file_put_contents($statePath, '{"status":"OPEN","state_sha256":"forged"}');
        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->getJson('/api/health')->assertStatus(503);

        // State file hilang saat DRIVE_REQUIRE_RECOVERY_STATE_FILE=true -> tetap fail-closed
        @unlink($statePath);
        putenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE=true');
        $_ENV['DRIVE_REQUIRE_RECOVERY_STATE_FILE'] = 'true';
        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->getJson('/api/health')->assertStatus(503);
    }

    public function test_mutating_commands_and_queue_block_fail_closed_when_gate_locked(): void
    {
        Artisan::call('drive:dr-reconcile', [
            '--enter-recovery' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
        ]);

        foreach (['drive:cleanup-uploads', 'drive:purge-trash', 'bmn:notify-deadlines', 'employee:apply-lifecycle'] as $cmd) {
            $exit = Artisan::call($cmd);
            $this->assertSame(1, $exit, "Perintah {$cmd} wajib menolak eksekusi saat DR Recovery Gate aktif.");
        }

        Storage::disk('local')->put('surat-tugas/blocked.pdf', '%PDF-1.4 blocked');
        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('FAIL-CLOSED');
        Queue::push(new ArchiveOfficialDocument('surat_tugas', 'ST-LOCKED', 'local', 'surat-tugas/blocked.pdf'));
    }

    public function test_manifest_verification_rejects_tampered_invalid_and_incompatible_inputs(): void
    {
        Artisan::call('drive:dr-reconcile', [
            '--enter-recovery' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
        ]);

        $checkpointPath = $this->tempDir . DIRECTORY_SEPARATOR . 'dr.checkpoint.json';

        // 1. Missing manifest file (also using --signing-key-file, never plaintext CLI secret)
        $sigFile = $this->tempDir . DIRECTORY_SEPARATOR . 'signing.key';
        file_put_contents($sigFile, $this->signingKey);
        $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $this->tempDir . DIRECTORY_SEPARATOR . 'missing.json',
            '--signing-key-file' => $sigFile,
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
        ]));

        // 2. Corrupt JSON
        $corruptPath = $this->tempDir . DIRECTORY_SEPARATOR . 'corrupt.json';
        file_put_contents($corruptPath, '{invalid-json');
        $this->assertSame(1, $this->runReconcile('--apply', $corruptPath, $checkpointPath));

        // 3. Bad signature & checksum mismatch
        $validPayload = $this->baseManifestPayload(1);
        $signed = DrRecoveryGate::signManifest($validPayload, $this->signingKey);

        $badSig = $signed;
        $badSig['signature'] = str_repeat('a', 64);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('bad-sig.json', $badSig), $checkpointPath));

        $tampered = $signed;
        $tampered['sequence'] = 999;
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('tampered.json', $tampered), $checkpointPath));

        // 4. Expired, wrong target_env, wrong target_db, incompatible APP_KEY
        $expired = DrRecoveryGate::signManifest(array_merge($validPayload, ['expires_at' => now()->subMinute()->toIso8601String()]), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('expired.json', $expired), $checkpointPath));

        $wrongEnv = DrRecoveryGate::signManifest(array_merge($validPayload, ['target_env' => 'production']), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('wrong-env.json', $wrongEnv), $checkpointPath));

        $wrongDb = DrRecoveryGate::signManifest(array_merge($validPayload, ['target_db_identity' => 'bksda_superapp']), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('wrong-db.json', $wrongDb), $checkpointPath));

        $badKey = DrRecoveryGate::signManifest(array_merge($validPayload, ['app_key_fingerprint' => str_repeat('0', 64)]), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('bad-app-key.json', $badKey), $checkpointPath));

        // 5. Corrupted two_factor_secret gagal didekripsi -> manifest ditolak fail-closed
        [, $twoFaUser] = $this->createEmployeeAndUser('199101012020011002', 'user', ['drive'], ['drive' => 'user']);
        DB::table('users')->where('id', $twoFaUser->id)->update(['two_factor_secret' => 'CORRUPTED-CIPHER-NOT-DECRYPTABLE']);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('valid-but-2fa-broken.json', $signed), $checkpointPath));

        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->assertFileDoesNotExist($checkpointPath);
    }

    public function test_dry_run_idempotent_apply_anti_rollback_and_audited_reopen(): void
    {
        $skw1Loc = Location::where('code', 'skw-1-berau')->firstOrFail();
        $skw1UnitId = (int) $skw1Loc->drive_unit_id;

        [$empInactive, $usrInactive] = $this->createEmployeeAndUser('199101012020011003', 'admin', ['drive', 'kepegawaian'], ['drive' => 'admin']);
        DB::table('drive_unit_members')->updateOrInsert(
            ['drive_unit_id' => $skw1UnitId, 'user_id' => $usrInactive->id],
            ['role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]
        );
        DB::table('users')->where('id', $usrInactive->id)->update(['two_factor_secret' => Crypt::encryptString('JBSWY3DPEHPK3PXP')]);
        $staleToken = $usrInactive->createToken('stale-admin-token')->plainTextToken;

        [$empActive, $usrActive] = $this->createEmployeeAndUser('199101012020011004', 'user', ['drive'], ['drive' => 'user']);
        $freshActiveToken = $usrActive->createToken('valid-active')->plainTextToken;

        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--enter-recovery' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
        ]));

        $checkpointPath = $this->tempDir . DIRECTORY_SEPARATOR . 'dr.checkpoint.json';
        $manifest = DrRecoveryGate::signManifest(array_merge($this->baseManifestPayload(1), [
            'manifest_id' => 'dr-manifest-seq-1',
            'deactivated_employee_ids' => [$empInactive->id],
            'demoted_admin_user_ids' => [$usrInactive->id],
            'revoke_all_tokens_before_cutoff' => false,
            'revoke_token_user_ids' => [$usrInactive->id],
        ]), $this->signingKey);
        $manifestPath = $this->writeJson('reconcile-seq-1.json', $manifest);

        // 1. --dry-run tidak mengubah DB & gate tetap terkunci
        $this->assertSame(0, $this->runReconcile('--dry-run', $manifestPath, $checkpointPath));
        $this->assertTrue((bool) $empInactive->fresh()->is_active);
        $this->assertFileDoesNotExist($checkpointPath);
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 2. --apply pertama -> menerapkan keamanan namun gate TETAP LOCKED
        $this->assertSame(0, $this->runReconcile('--apply', $manifestPath, $checkpointPath));
        $this->assertFalse((bool) $empInactive->fresh()->is_active);
        $this->assertFalse((bool) User::withTrashed()->findOrFail($usrInactive->id)->is_active);
        $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $usrInactive->id)->where('role', 'office_admin')->count());
        $this->assertSame(0, DB::table('personal_access_tokens')->where('tokenable_id', $usrInactive->id)->count());
        $this->assertFileExists($checkpointPath);
        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->getJson('/api/health')->assertStatus(503);

        // 3. Replay --apply dengan manifest identik -> idempoten SUCCESS & gate tetap locked
        $this->assertSame(0, $this->runReconcile('--apply', $manifestPath, $checkpointPath));
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 4. Tolak sequence conflict & rollback (status berubah failed sehingga --reopen tetap diblokir fail-closed)
        $sameSeqDiffManifest = DrRecoveryGate::signManifest(array_merge($this->baseManifestPayload(1), ['manifest_id' => 'dr-manifest-conflict']), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('conflict.json', $sameSeqDiffManifest), $checkpointPath));

        $rollbackManifest = DrRecoveryGate::signManifest(array_merge($this->baseManifestPayload(0), ['manifest_id' => 'dr-manifest-rollback']), $this->signingKey);
        $this->assertSame(1, $this->runReconcile('--apply', $this->writeJson('rollback.json', $rollbackManifest), $checkpointPath));

        // 5. --reopen ditolak saat status failed maupun ketika syarat operator/isolasi storage/manual review tidak terpenuhi
        $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]));
        $this->assertSame(0, $this->runReconcile('--apply', $manifestPath, $checkpointPath));
        $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => false,
        ]));
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 6. --reopen teraudit penuh -> layanan terbuka HTTP 200 & token hasil pencabutan ditolak 401
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'sre.operator',
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]), Artisan::output());

        $this->assertFalse(DrRecoveryGate::isLocked());
        $this->getJson('/api/health')->assertStatus(200)->assertJsonPath('status', 'ok');
        $this->withToken($freshActiveToken)->getJson('/api/drive')->assertStatus(200);
        $this->app['auth']->forgetGuards();
        $this->withToken($staleToken)->getJson('/api/drive')->assertStatus(401);
    }

    /**
     * @return array<string, mixed>
     */
    private function baseManifestPayload(int $sequence): array
    {
        return [
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'manifest-' . $sequence . '-' . bin2hex(random_bytes(3)),
            'sequence' => $sequence,
            'previous_sequence' => max(0, $sequence - 1),
            'source_env' => 'primary',
            'target_env' => 'testing',
            'target_db_identity' => ':memory:',
            'generated_at' => now()->toIso8601String(),
            'expires_at' => now()->addHour()->toIso8601String(),
            'token_revocation_cutoff' => now()->toIso8601String(),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint(),
            'completeness_status' => 'COMPLETE',
            'authoritative_cutoff_id' => 'cutoff-dr-test-' . $sequence,
            'authoritative_cutoff_seq' => max(1, $sequence),
        ];
    }

    private function runReconcile(string $flag, string $manifestPath, string $checkpointPath): int
    {
        $sigFile = $this->tempDir . DIRECTORY_SEPARATOR . 'signing.key';
        file_put_contents($sigFile, $this->signingKey);

        return Artisan::call('drive:dr-reconcile', [
            $flag => true,
            '--manifest' => $manifestPath,
            '--signing-key-file' => $sigFile,
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
            '--checkpoint' => $checkpointPath,
            '--operator' => 'sre.operator',
        ]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function writeJson(string $name, array $data): string
    {
        $path = $this->tempDir . DIRECTORY_SEPARATOR . $name;
        file_put_contents($path, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return $path;
    }

    /**
     * @param  list<string>  $modules
     * @param  array<string, string>|null  $moduleRoles
     * @return array{0: Employee, 1: User}
     */
    private function createEmployeeAndUser(string $nip, string $role, array $modules, ?array $moduleRoles): array
    {
        $balaiLoc = Location::where('code', 'balai-samarinda')->firstOrFail();

        $emp = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => "Tester {$nip}",
            'location_id' => $balaiLoc->id,
            'satuan_kerja' => $balaiLoc->effectiveUnitKerja(),
            'resor' => $balaiLoc->derivedResorCode(),
            'is_active' => true,
        ]);

        $usr = User::factory()->create([
            'username' => $nip,
            'name' => "Tester {$nip}",
            'email' => "{$nip}@e2e.bksda.invalid",
            'password' => Hash::make('SecretPass123!'),
            'role' => $role,
            'access_modules' => $modules,
            'module_roles' => $moduleRoles,
            'is_active' => true,
        ]);

        return [$emp, $usr];
    }

    private function deleteDir(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }
        foreach (scandir($dir) ?: [] as $item) {
            if ($item === '.' || $item === '..') {
                continue;
            }
            $p = $dir . DIRECTORY_SEPARATOR . $item;
            is_dir($p) ? $this->deleteDir($p) : @unlink($p);
        }
        @rmdir($dir);
    }
}
