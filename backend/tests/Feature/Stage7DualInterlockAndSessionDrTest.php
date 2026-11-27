<?php

namespace Tests\Feature;

use App\Events\AdminInboxChanged;
use App\Events\PortalNotificationCreated;
use App\Events\UserAccessChanged;
use App\Models\PortalNotification;
use App\Models\User;
use App\Providers\AppServiceProvider;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class Stage7DualInterlockAndSessionDrTest extends TestCase
{
    use RefreshDatabase;

    private string $tempDir = '';

    private string $sessionDir = '';

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    private const STATE_KEY = 'stage7-interlock-state-key-distinct-32ch';
    private const MANIFEST_KEY = 'stage7-interlock-manifest-key-distinct';

    protected function setUp(): void
    {
        parent::setUp();
        DrRecoveryGate::clearForTests();

        foreach ([
            'APP_ENV',
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
            'DRIVE_BUCKET',
            'AWS_DRIVE_BUCKET',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/stage7_interlock_' . Str::random(8));
        $this->sessionDir = $this->tempDir . '/sessions';
        mkdir($this->sessionDir, 0775, true);

        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', self::STATE_KEY);
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', self::MANIFEST_KEY);
        config()->set('session.files', $this->sessionDir);
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();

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

    private function buildSignedManifest(int $seq = 1): string
    {
        $payload = [
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'dr-interlock-' . $seq . '-' . Str::random(6),
            'sequence' => $seq,
            'previous_sequence' => max(0, $seq - 1),
            'generated_at' => gmdate('c'),
            'expires_at' => now()->addHours(4)->toIso8601String(),
            'source_env' => (string) config('app.env'),
            'target_env' => (string) config('app.env'),
            'target_db_identity' => DrRecoveryGate::currentDatabaseName(),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint(),
            'token_revocation_cutoff' => gmdate('c'),
            'completeness_status' => 'COMPLETE',
        ];
        $signed = DrRecoveryGate::signManifest($payload, self::MANIFEST_KEY);
        $path = $this->tempDir . "/manifest-{$seq}.json";
        file_put_contents($path, json_encode($signed, JSON_PRETTY_PRINT));

        return $path;
    }

    public function test_def02_drive_bucket_conflict_and_missing_in_production_fail_closed(): void
    {
        config()->set('filesystems.drive_bucket_sources', [
            'drive_bucket' => 'bksda-drive-a',
            'aws_drive_bucket' => 'bksda-drive-b',
        ]);
        config()->set('filesystems.disks.drive.bucket', 'bksda-drive-a');
        config()->set('filesystems.disks.drive_signer.bucket', 'bksda-drive-a');

        $provider = new AppServiceProvider($this->app);
        $ref = new \ReflectionMethod($provider, 'validateDriveBucketConfiguration');
        $ref->setAccessible(true);

        $conflictThrew = false;
        try {
            $ref->invoke($provider);
        } catch (\RuntimeException $e) {
            $conflictThrew = str_contains($e->getMessage(), 'Konflik konfigurasi DRIVE_BUCKET');
        }
        $this->assertTrue($conflictThrew);

        $prevEnv = $this->app['env'];
        $this->app['env'] = 'production';
        config()->set('filesystems.drive_bucket_sources', ['drive_bucket' => '', 'aws_drive_bucket' => '']);
        config()->set('filesystems.disks.drive.bucket', '');
        config()->set('filesystems.disks.drive_signer.bucket', '');

        $emptyProdThrew = false;
        try {
            $ref->invoke($provider);
        } catch (\RuntimeException $e) {
            $emptyProdThrew = str_contains($e->getMessage(), 'DRIVE_BUCKET wajib dikonfigurasi');
        } finally {
            $this->app['env'] = $prevEnv;
        }
        $this->assertTrue($emptyProdThrew);
    }

    public function test_def05_def07_dual_interlock_sync_stale_open_rejection_and_dry_run_no_mutation(): void
    {
        DrRecoveryGate::enterRecovery('dr_restore', 'unit_test_interlock');
        $this->assertTrue(DrRecoveryGate::isLocked());
        $this->assertSame('RECOVERY_LOCKED', DB::table('dr_recovery_interlocks')->where('id', 1)->value('status'));

        // DEF-07: --dry-run yang gagal (manifest korup) TIDAK boleh memanggil recordFailure() atau mengubah state/interlock
        $beforeFileRaw = (string) file_get_contents(DrRecoveryGate::stateFilePath());
        $beforeDbUpdated = (string) DB::table('dr_recovery_interlocks')->where('id', 1)->value('updated_at');

        $badManifest = $this->tempDir . '/bad-manifest.json';
        file_put_contents($badManifest, '{"invalid":true}');
        $dryCode = Artisan::call('drive:dr-reconcile', [
            '--dry-run' => true,
            '--manifest' => $badManifest,
        ]);
        $this->assertNotSame(0, $dryCode);
        $this->assertSame($beforeFileRaw, (string) file_get_contents(DrRecoveryGate::stateFilePath()));
        $this->assertSame($beforeDbUpdated, (string) DB::table('dr_recovery_interlocks')->where('id', 1)->value('updated_at'));

        // Reopen valid menaikkan epoch & menyinkronkan file + DB interlock
        $manifest1 = $this->buildSignedManifest(1);
        $cp1 = $this->tempDir . '/cp-1.json';
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', ['--manifest' => $manifest1, '--checkpoint' => $cp1, '--apply' => true]), Artisan::output());
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--checkpoint' => $cp1,
            '--operator' => 'op-1',
            '--reviewer' => 'rev-1',
            '--require-dual-control' => true,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]), Artisan::output());
        $this->assertFalse(DrRecoveryGate::isLocked());
        $this->assertSame('OPEN', DB::table('dr_recovery_interlocks')->where('id', 1)->value('status'));

        // Simulasi pg_restore menimpa DB menjadi LOCKED sementara file state host masih OPEN -> wajib fail-closed LOCKED
        DB::table('dr_recovery_interlocks')->where('id', 1)->update(['status' => 'LOCKED']);
        $this->assertTrue(DrRecoveryGate::isLocked());

        // Simulasi sebaliknya: DB OPEN sementara file interlock / state masih LOCKED -> wajib fail-closed LOCKED
        DB::table('dr_recovery_interlocks')->where('id', 1)->update(['status' => 'OPEN']);
        file_put_contents(DrRecoveryGate::interlockFilePath(), json_encode(['status' => 'LOCKED']));
        $this->assertTrue(DrRecoveryGate::isLocked());
    }

    public function test_def03_dr_reconcile_wipes_sessions_remember_token_and_revokes_stale_web_sessions(): void
    {
        $user = User::create([
            'name' => 'Pegawai Session DR',
            'username' => '199001012015011001',
            'email' => 'session-dr@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'remember_token' => 'old-remember-token-xyz',
        ]);

        // Pre-DR login menulis session file + DB row + remember_token
        DB::table('sessions')->insert([
            'id' => 'stale-db-sess-1',
            'user_id' => $user->id,
            'ip_address' => '127.0.0.1',
            'user_agent' => 'phpunit',
            'payload' => base64_encode('test'),
            'last_activity' => time(),
        ]);
        $staleSessionFile = $this->sessionDir . '/stale_sess_file_1';
        file_put_contents($staleSessionFile, 'serialized-session');

        DrRecoveryGate::enterRecovery('dr_restore', 'session_wipe_test');
        $manifest1 = $this->buildSignedManifest(1);
        $cp1 = $this->tempDir . '/cp-sess.json';

        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifest1,
            '--checkpoint' => $cp1,
            '--apply' => true,
        ]), Artisan::output());

        // --apply wajib menyapu tabel sessions, file sesi, dan remember_token
        $this->assertSame(0, DB::table('sessions')->count());
        $this->assertFileDoesNotExist($staleSessionFile);
        $this->assertNull($user->fresh()->remember_token);

        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--checkpoint' => $cp1,
            '--operator' => 'op-sess',
            '--reviewer' => 'rev-sess',
            '--require-dual-control' => true,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]), Artisan::output());

        // Session web stateful yang membawa epoch lama (sebelum reopen) wajib ditolak 401 reason=dr_session_revoked
        $this->withSession([
            'dr_recovery_epoch' => 0,
            'session_issued_at' => now()->subSeconds(10)->toIso8601String(),
        ])->actingAs($user->fresh(), 'web')
            ->withHeaders(['Referer' => 'http://localhost', 'Origin' => 'http://localhost'])
            ->getJson('/api/me')
            ->assertStatus(401)
            ->assertJsonPath('reason', 'dr_session_revoked');

        // Login baru pasca-reopen memperoleh stamp epoch terkini & berhasil mengakses /api/me
        $loginRes = $this->withHeaders(['Referer' => 'http://localhost', 'Origin' => 'http://localhost'])
            ->postJson('/api/login', [
                'username' => $user->username,
                'password' => 'Secret123!',
            ]);
        $loginRes->assertOk();
        $this->withHeaders(['Referer' => 'http://localhost', 'Origin' => 'http://localhost'])
            ->getJson('/api/me')
            ->assertOk();
    }

    public function test_def04_broadcast_events_and_channels_suppress_during_recovery_lock(): void
    {
        $user = User::create([
            'name' => 'Pegawai Broadcast DR',
            'username' => '199101012016011002',
            'email' => 'bc-dr@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive', 'kepegawaian'],
            'module_roles' => ['drive' => 'admin', 'kepegawaian' => 'admin'],
        ]);
        $user->createToken('ws-broadcast-test');
        $notif = PortalNotification::create([
            'user_id' => $user->id,
            'module' => 'kepegawaian',
            'title' => 'Test Notif',
            'message' => 'Body',
            'is_read' => false,
        ]);

        $evInbox = new AdminInboxChanged('kepegawaian', 'updated', '1');
        $evNotif = new PortalNotificationCreated($notif);
        $evAccess = new UserAccessChanged($user->id);

        $this->assertTrue($evInbox->broadcastWhen());
        $this->assertNotEmpty($evInbox->broadcastOn());
        $this->assertTrue($evNotif->broadcastWhen());
        $this->assertNotEmpty($evNotif->broadcastOn());
        $this->assertTrue($evAccess->broadcastWhen());
        $this->assertNotEmpty($evAccess->broadcastOn());

        DrRecoveryGate::enterRecovery('dr_restore', 'broadcast_guard_test');

        $this->assertFalse($evInbox->broadcastWhen());
        $this->assertSame([], $evInbox->broadcastOn());
        $this->assertFalse($evNotif->broadcastWhen());
        $this->assertSame([], $evNotif->broadcastOn());
        $this->assertFalse($evAccess->broadcastWhen());
        $this->assertSame([], $evAccess->broadcastOn());

        // Endpoint /broadcasting/auth wajib ditolak 503 oleh EnforceDrRecoveryGate saat recovery terkunci
        $this->actingAs($user, 'sanctum')
            ->postJson('/broadcasting/auth', [
                'channel_name' => "private-App.Models.User.{$user->id}",
                'socket_id' => '1234.5678',
            ])
            ->assertStatus(503);
    }
}
