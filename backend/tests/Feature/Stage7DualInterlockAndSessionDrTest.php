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
        config()->set('filesystems.archive_ops_dir', $this->tempDir . '/archive-ops');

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
            'authoritative_cutoff_id' => 'cutoff-interlock-' . $seq . '-' . Str::random(4),
            'authoritative_cutoff_seq' => max(1, $seq),
            'authoritative_cutoff_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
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

    public function test_r2_separate_process_concurrent_enter_recovery_and_reopen_never_leaves_stale_open(): void
    {
        $sharedDb = $this->tempDir . DIRECTORY_SEPARATOR . 'shared-interlock.sqlite';
        $pdo = new \PDO('sqlite:' . $sharedDb);
        $pdo->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
        $pdo->exec('CREATE TABLE IF NOT EXISTS dr_recovery_interlocks (
            id INTEGER PRIMARY KEY,
            status VARCHAR(64) NOT NULL,
            recovery_epoch INTEGER NOT NULL DEFAULT 0,
            session_cutoff_at DATETIME NULL,
            last_sequence INTEGER NOT NULL DEFAULT 0,
            last_manifest_id VARCHAR(128) NULL,
            last_manifest_checksum VARCHAR(128) NULL,
            state_hmac_sha256 VARCHAR(128) NULL,
            updated_by VARCHAR(128) NULL,
            created_at DATETIME NULL,
            updated_at DATETIME NULL
        )');
        $pdo = null;

        $statePath = $this->tempDir . DIRECTORY_SEPARATOR . 'race-gate.json';
        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $statePath);
        $origDefault = config('database.default');
        config()->set('database.connections.race_sqlite', [
            'driver' => 'sqlite',
            'database' => $sharedDb,
            'prefix' => '',
            'foreign_key_constraints' => true,
        ]);
        config()->set('database.default', 'race_sqlite');

        // Siapkan state reconciled sehingga worker `reopen` sah mencoba membuka gate saat worker `enter` berlomba mengunci.
        DrRecoveryGate::enterRecovery('pre_race', 'phpunit-setup');
        DrRecoveryGate::updateRecoveryState(['reconcile_status' => 'completed', 'last_manifest_sequence' => 1], 'DR_RECONCILE_APPLIED', 'phpunit-setup');

        $workerPath = $this->tempDir . DIRECTORY_SEPARATOR . 'dr_race_worker.php';
        $backendRoot = base_path();
        $workerCode = <<<'PHP'
<?php
declare(strict_types=1);
$backendRoot = $argv[1];
$action = $argv[2];
$dbPath = $argv[3];
$goFile = $argv[4];
require $backendRoot . '/vendor/autoload.php';
$app = require $backendRoot . '/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
config()->set('database.default', 'sqlite');
config()->set('database.connections.sqlite.database', $dbPath);
\Illuminate\Support\Facades\DB::purge('sqlite');

$deadline = microtime(true) + 5.0;
while (! is_file($goFile) && microtime(true) < $deadline) {
    usleep(5000);
}

$results = ['ok' => 0, 'fail' => 0, 'locked_reads' => 0, 'errors' => []];
for ($i = 0; $i < 6; $i++) {
    try {
        if ($action === 'enter') {
            \App\Support\Security\DrRecoveryGate::enterRecovery('concurrent_race', 'proc-enter-' . $i);
            $results['ok']++;
        } elseif ($action === 'reopen') {
            \App\Support\Security\DrRecoveryGate::reopen('op-race', true, true, [], 'rev-race', true);
            $results['ok']++;
        } elseif ($action === 'read') {
            if (\App\Support\Security\DrRecoveryGate::isLocked()) {
                $results['locked_reads']++;
            }
            $results['ok']++;
        }
    } catch (\Throwable $e) {
        $results['fail']++;
        $results['errors'][] = $e->getMessage();
    }
    usleep(3000);
}
echo json_encode($results) . "\n";
PHP;
        file_put_contents($workerPath, $workerCode);

        $goFile = $this->tempDir . DIRECTORY_SEPARATOR . 'race.go';
        $env = array_merge($_ENV, [
            'APP_ENV' => 'testing',
            'APP_KEY' => (string) config('app.key'),
            'DB_CONNECTION' => 'sqlite',
            'DB_DATABASE' => $sharedDb,
            'DRIVE_DR_RECOVERY_STATE_PATH' => $statePath,
            'DRIVE_DR_STATE_HMAC_KEY' => self::STATE_KEY,
            'DRIVE_DR_MANIFEST_HMAC_KEY' => self::MANIFEST_KEY,
        ]);

        $procs = [];
        try {
            foreach (['enter', 'reopen', 'read'] as $role) {
                $cmd = [PHP_BINARY, $workerPath, $backendRoot, $role, $sharedDb, $goFile];
                $desc = [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
                $p = proc_open($cmd, $desc, $pipes, $backendRoot, $env);
                $this->assertIsResource($p, "Failed spawning worker {$role}");
                fclose($pipes[0]);
                $procs[$role] = ['proc' => $p, 'stdout' => $pipes[1], 'stderr' => $pipes[2]];
            }

            // Lepaskan ketiga proses secara serentak untuk menguji flock cross-process nyata.
            file_put_contents($goFile, '1');

            $outputs = [];
            foreach ($procs as $role => $entry) {
                $out = stream_get_contents($entry['stdout']);
                $err = stream_get_contents($entry['stderr']);
                fclose($entry['stdout']);
                fclose($entry['stderr']);
                $exit = proc_close($entry['proc']);
                $this->assertSame(0, $exit, "Worker {$role} exited {$exit}: {$err}");
                $decoded = json_decode(trim((string) $out), true);
                $this->assertIsArray($decoded, "Worker {$role} invalid JSON: {$out} / {$err}");
                $outputs[$role] = $decoded;
            }
            $procs = [];

            $this->assertSame(6, $outputs['enter']['ok']);
            $this->assertSame(6, $outputs['read']['ok']);

            // Setelah enterRecovery() berjalan dalam race, enterRecovery yang menyusul atau menolak reopen tidak boleh meninggalkan stale OPEN
            $this->assertTrue(DrRecoveryGate::isLocked(), 'Race must never leave stale OPEN after enterRecovery');
            $finalState = DrRecoveryGate::readState();
            $this->assertSame('RECOVERY_LOCKED', $finalState['status']);
            $this->assertSame('RECOVERY_LOCKED', DB::connection('race_sqlite')->table('dr_recovery_interlocks')->where('id', 1)->value('status'));
        } finally {
            foreach ($procs as $entry) {
                @fclose($entry['stdout']);
                @fclose($entry['stderr']);
                @proc_terminate($entry['proc']);
                @proc_close($entry['proc']);
            }
            config()->set('database.default', $origDefault);
            DB::disconnect('race_sqlite');
            DB::purge('race_sqlite');
        }
    }

    public function test_r2_fault_injection_lock_write_rename_db_down_crash_and_stale_pg_restore(): void
    {
        DrRecoveryGate::enterRecovery('fault_test', 'phpunit');
        DrRecoveryGate::updateRecoveryState(['reconcile_status' => 'completed', 'last_manifest_sequence' => 1], 'DR_RECONCILE_APPLIED', 'phpunit');

        try {
            // 1. Lock acquisition failure -> fail-closed LOCKED pada reader & mutator throw tanpa permissive fallback
            DrRecoveryGate::setTestFaultMode('lock_fail');
            $this->assertTrue(DrRecoveryGate::isLocked());
            $lockThrew = false;
            try {
                DrRecoveryGate::reopen('op-1', true, true, [], 'rev-1', true);
            } catch (\RuntimeException) {
                $lockThrew = true;
            }
            $this->assertTrue($lockThrew);

            // 2. Write failure pada state file saat reopen -> throw & tetap fail-closed LOCKED
            DrRecoveryGate::setTestFaultMode('write_fail', DrRecoveryGate::stateFilePath());
            $writeThrew = false;
            try {
                DrRecoveryGate::reopen('op-1', true, true, [], 'rev-1', true);
            } catch (\RuntimeException) {
                $writeThrew = true;
            } finally {
                DrRecoveryGate::setTestFaultMode(null);
            }
            $this->assertTrue($writeThrew);
            $this->assertTrue(DrRecoveryGate::isLocked());

            // 3. Rename failure pada state file saat reopen -> throw & rollback tetap LOCKED
            DrRecoveryGate::setTestFaultMode('rename_fail', DrRecoveryGate::stateFilePath());
            $renameThrew = false;
            try {
                DrRecoveryGate::reopen('op-1', true, true, [], 'rev-1', true);
            } catch (\RuntimeException) {
                $renameThrew = true;
            } finally {
                DrRecoveryGate::setTestFaultMode(null);
            }
            $this->assertTrue($renameThrew);
            $this->assertTrue(DrRecoveryGate::isLocked());
        } finally {
            DrRecoveryGate::setTestFaultMode(null);
        }

        // 4. Process crash simulation: leftover .tmp + truncated/corrupt state file -> fail-closed LOCKED
        file_put_contents(DrRecoveryGate::stateFilePath() . '.tmp', '{"status":"OPEN"');
        file_put_contents(DrRecoveryGate::stateFilePath(), '{"status":"OPEN",');
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 5. DB unavailable saat isLocked() & reopen() -> fail-closed; saat initBootstrap/enterRecovery -> tidak deadlock
        $origDefault = config('database.default');
        config()->set('database.connections.broken_pg', [
            'driver' => 'sqlite',
            'database' => $this->tempDir . '/missing_dir/no.sqlite',
        ]);
        try {
            DrRecoveryGate::enterRecovery('before_db_down', 'phpunit');
            DrRecoveryGate::updateRecoveryState(['reconcile_status' => 'completed', 'last_manifest_sequence' => 2], 'DR_RECONCILE_APPLIED', 'phpunit');

            config()->set('database.default', 'broken_pg');
            DB::purge('broken_pg');

            $this->assertTrue(DrRecoveryGate::isLocked());
            $reopenDownThrew = false;
            try {
                DrRecoveryGate::reopen('op-1', true, true, [], 'rev-1', true);
            } catch (\RuntimeException) {
                $reopenDownThrew = true;
            }
            $this->assertTrue($reopenDownThrew);

            // LOCKED-first bootstrap/enterRecovery tetap non-blocking saat DB tidak tersedia
            @unlink(DrRecoveryGate::initMarkerPath());
            $bootState = DrRecoveryGate::initBootstrap('fresh_install', 'bootstrap_db_down', 'testing', ':memory:');
            $this->assertSame('RECOVERY_LOCKED', $bootState['status']);
            $enterState = DrRecoveryGate::enterRecovery('db_down_enter', 'phpunit');
            $this->assertSame('RECOVERY_LOCKED', $enterState['status']);
        } finally {
            config()->set('database.default', $origDefault);
            DB::purge('broken_pg');
        }

        // 6. Simulasi pg_restore menghidupkan kembali dr_recovery_interlocks = OPEN saat state file hilang -> fail-closed LOCKED
        @unlink(DrRecoveryGate::stateFilePath());
        @unlink(DrRecoveryGate::interlockFilePath());
        DB::table('dr_recovery_interlocks')->updateOrInsert(['id' => 1], [
            'status' => 'OPEN',
            'recovery_epoch' => 99,
            'state_hmac_sha256' => str_repeat('a', 64),
            'updated_at' => now(),
        ]);
        $this->assertTrue(DrRecoveryGate::isLocked());
    }

    public function test_r4_runtime_verify_pending_archive_staging_completeness_enforced_on_apply_and_reopen(): void
    {
        $origStoragePath = $this->app->storagePath();
        $origLocalRoot = config('filesystems.disks.local.root');
        $tmpStorage = $this->tempDir . DIRECTORY_SEPARATOR . 'r4-storage';
        mkdir($tmpStorage . '/app/private', 0775, true);
        mkdir($tmpStorage . '/app/archive-ops', 0775, true);

        $this->app->useStoragePath($tmpStorage);
        config()->set('filesystems.disks.local.root', $tmpStorage . '/app/private');
        config()->set('filesystems.archive_ops_dir', $tmpStorage . '/app/archive-ops');
        \Illuminate\Support\Facades\Storage::forgetDisk('local');

        try {
            $unit = \App\Models\DriveUnit::create([
                'name' => 'SKW R4 Runtime',
                'slug' => 'skw-r4-' . Str::random(4),
                'storage_quota_bytes' => 100,
            ]);

            // A. Source-backed pending row (file sumber asli masih ada & SHA cocok, tanpa staging_path)
            $srcRel = 'cuti_scans/surat_izin/r4-source-backed.pdf';
            $srcBytes = '%PDF-1.4 SOURCE_BACKED_' . str_repeat('S', 64);
            \Illuminate\Support\Facades\Storage::disk('local')->put($srcRel, $srcBytes);
            $srcSha = hash('sha256', $srcBytes);
            DB::table('drive_archive_pending')->insert([
                'source_module' => 'cuti',
                'source_id' => '901',
                'source_revision_seq' => 1,
                'is_latest_source_revision' => true,
                'unit_id' => $unit->id,
                'owning_office_unit_id' => $unit->id,
                'source_disk' => 'local',
                'source_path' => $srcRel,
                'target_name' => 'r4-source-backed.pdf',
                'expected_source_sha256' => $srcSha,
                'required_bytes' => strlen($srcBytes),
                'status' => 'ARCHIVE_PENDING_QUOTA',
                'attempts' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            // B. Staging-reliant pending row (file sumber asli sudah hilang, mengandalkan archive-pending + archive-ops + reservation)
            $tmpSrcForStage = 'cuti_scans/surat_izin/r4-will-be-deleted.pdf';
            $stgBytes = '%PDF-1.4 STAGING_RELIANT_' . str_repeat('T', 96);
            \Illuminate\Support\Facades\Storage::disk('local')->put($tmpSrcForStage, $stgBytes);
            $seq2 = \App\Support\Archive\PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', '902');
            $staged = \App\Support\Archive\PendingArchiveStagingService::stagePendingRevision(
                'cuti',
                '902',
                $seq2,
                'local',
                $tmpSrcForStage,
                'r4-staged.pdf',
                $unit->id,
                true
            );
            \Illuminate\Support\Facades\Storage::disk('local')->delete($tmpSrcForStage);

            $stagingRel = (string) $staged->staging_path;
            $stagingAbs = $tmpStorage . '/app/private/' . str_replace('/', DIRECTORY_SEPARATOR, $stagingRel);
            $this->assertFileExists($stagingAbs);

            // Buat backup manifest HMAC valid berisi expected_pending_records & local_staging_files
            $bmPayload = [
                'expected_pending_records' => [
                    [
                        'source_module' => 'cuti',
                        'source_id' => '901',
                        'source_revision_seq' => 1,
                        'owning_office_unit_id' => $unit->id,
                        'expected_source_sha256' => $srcSha,
                        'staging_path' => '',
                    ],
                    [
                        'source_module' => 'cuti',
                        'source_id' => '902',
                        'source_revision_seq' => $seq2,
                        'owning_office_unit_id' => $unit->id,
                        'expected_source_sha256' => (string) $staged->expected_source_sha256,
                        'staging_path' => $stagingRel,
                    ],
                ],
                'local_staging_files' => [
                    [
                        'storage_rel_path' => 'app/private/' . $stagingRel,
                        'size_bytes' => (int) $staged->staging_size_bytes,
                        'sha256' => (string) $staged->staging_sha256,
                    ],
                ],
            ];
            $bmPayload['signature_hmac_sha256'] = hash_hmac(
                'sha256',
                \App\Support\Security\DrSecurityOutboxService::canonicalJson($bmPayload),
                self::MANIFEST_KEY
            );
            $bmPath = $this->tempDir . '/backup-manifest-valid.json';
            file_put_contents($bmPath, json_encode($bmPayload, JSON_PRETTY_PRINT));

            $unsignedBmPath = $this->tempDir . '/backup-manifest-unsigned.json';
            $bmUnsigned = $bmPayload;
            unset($bmUnsigned['signature_hmac_sha256']);
            file_put_contents($unsignedBmPath, json_encode($bmUnsigned, JSON_PRETTY_PRINT));

            DrRecoveryGate::enterRecovery('dr_r4_test', 'phpunit');
            $m1 = $this->buildSignedManifest(1);
            $cp = $this->tempDir . '/cp-r4.json';

            // 1. Unsigned backup manifest -> ditolak fail-closed, gate tetap LOCKED
            $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $m1,
                '--checkpoint' => $cp,
                '--backup-manifest-file' => $unsignedBmPath,
            ]));
            $this->assertTrue(DrRecoveryGate::isLocked());

            // 2. Staging korup -> ditolak fail-closed
            $origStgBytes = (string) file_get_contents($stagingAbs);
            file_put_contents($stagingAbs, $origStgBytes . 'CORRUPT');
            $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $m1,
                '--checkpoint' => $cp,
                '--backup-manifest-file' => $bmPath,
            ]));
            $this->assertTrue(DrRecoveryGate::isLocked());
            file_put_contents($stagingAbs, $origStgBytes);

            // 3. Staging complete + backup manifest valid -> --apply & --reopen SUKSES
            $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $m1,
                '--checkpoint' => $cp,
                '--backup-manifest-file' => $bmPath,
            ]), Artisan::output());
            $this->assertTrue(DrRecoveryGate::isLocked());

            $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
                '--reopen' => true,
                '--checkpoint' => $cp,
                '--operator' => 'op-r4',
                '--reviewer' => 'rev-r4',
                '--require-dual-control' => true,
                '--storage-isolated' => true,
                '--confirm-manual-review' => true,
            ]), Artisan::output());
            $this->assertFalse(DrRecoveryGate::isLocked());
            // Source-backed & staging files tidak boleh dihapus oleh reconcile sebelum backfill!
            $this->assertFileExists($stagingAbs);
            $this->assertTrue(\Illuminate\Support\Facades\Storage::disk('local')->exists($srcRel));
        } finally {
            $this->app->useStoragePath($origStoragePath);
            config()->set('filesystems.disks.local.root', $origLocalRoot);
            \Illuminate\Support\Facades\Storage::forgetDisk('local');
        }
    }
}
