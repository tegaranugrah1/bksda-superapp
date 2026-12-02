<?php

namespace Tests\Feature;

use App\Support\Security\DrRecoveryGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Mockery;
use RuntimeException;
use Tests\TestCase;

class P2RedisAndDrSessionWipeTest extends TestCase
{
    use RefreshDatabase;

    private const STATE_KEY = 'p2-redis-state-hmac-key-2026-next-rc';
    private const MANIFEST_KEY = 'p2-redis-manifest-hmac-key-2026-next-rc';

    private string $tempDir = '';

    /** @var array<string, string|false|null> */
    private array $savedEnv = [];

    protected function setUp(): void
    {
        parent::setUp();

        foreach ([
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
            'SESSION_DRIVER',
            'SESSION_CONNECTION',
            'REDIS_CLIENT',
            'REDIS_DB',
            'REDIS_CACHE_DB',
            'REDIS_SESSION_DB',
            'CACHE_REDIS_CONNECTION',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/p2_redis_dr_'.Str::random(8));
        mkdir($this->tempDir, 0775, true);
        mkdir($this->tempDir.'/sessions', 0775, true);

        config()->set('filesystems.archive_ops_dir', $this->tempDir.'/archive-ops');
        config()->set('session.files', $this->tempDir.'/sessions');
        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir.'/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', self::STATE_KEY);
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', self::MANIFEST_KEY);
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

        Mockery::close();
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
            'manifest_id' => 'dr-redis-'.$seq.'-'.Str::random(6),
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
            'authoritative_cutoff_id' => 'cutoff-redis-'.$seq.'-'.Str::random(4),
            'authoritative_cutoff_seq' => max(1, $seq),
            'authoritative_cutoff_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
        ];
        $signed = DrRecoveryGate::signManifest($payload, self::MANIFEST_KEY);
        $path = $this->tempDir."/manifest-{$seq}.json";
        file_put_contents($path, json_encode($signed, JSON_PRETTY_PRINT));

        return $path;
    }

    public function test_redis_configuration_isolates_default_cache_and_session_logical_dbs(): void
    {
        $this->setEnvVar('SESSION_DRIVER', 'redis');
        $this->setEnvVar('SESSION_CONNECTION', null);
        $this->setEnvVar('REDIS_CLIENT', 'phpredis');
        $this->setEnvVar('REDIS_DB', '0');
        $this->setEnvVar('REDIS_CACHE_DB', '1');
        $this->setEnvVar('REDIS_SESSION_DB', '2');

        $dbCfg = require config_path('database.php');
        $cacheCfg = require config_path('cache.php');
        $sessionCfg = require config_path('session.php');

        $this->assertSame('phpredis', $dbCfg['redis']['client']);
        $this->assertSame('0', (string) $dbCfg['redis']['default']['database']);
        $this->assertSame('1', (string) $dbCfg['redis']['cache']['database']);
        $this->assertSame('2', (string) $dbCfg['redis']['session']['database']);
        $this->assertSame('cache', $cacheCfg['stores']['redis']['connection']);
        $this->assertSame('default', $cacheCfg['stores']['redis']['lock_connection']);
        $this->assertSame('session', $sessionCfg['connection']);

        $this->setEnvVar('SESSION_DRIVER', 'database');
        $sessionDbDriverCfg = require config_path('session.php');
        $this->assertNull($sessionDbDriverCfg['connection']);
    }

    public function test_def03_redis_session_wipe_flushes_session_db_on_apply_and_verifies_zero_on_reopen(): void
    {
        config()->set('session.driver', 'redis');
        config()->set('session.connection', 'session');

        $mockConn = Mockery::mock();
        $mockConn->shouldReceive('command')->with('dbsize')->andReturn(4, 0, 0);
        $mockConn->shouldReceive('command')->with('flushdb')->once()->andReturn(true);
        Redis::shouldReceive('connection')->with('session')->andReturn($mockConn);

        DrRecoveryGate::enterRecovery('dr_restore', 'p2_redis_wipe_ok');
        $manifest1 = $this->buildSignedManifest(1);
        $cp1 = $this->tempDir.'/cp-redis-ok.json';

        $applyRc = Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifest1,
            '--checkpoint' => $cp1,
            '--apply' => true,
        ]);
        $applyOut = Artisan::output();
        $this->assertSame(0, $applyRc, $applyOut);
        $decodedApply = json_decode($applyOut, true);
        $this->assertIsArray($decodedApply);
        $this->assertSame(4, $decodedApply['counts']['redis_sessions_wiped'] ?? null);

        $reopenRc = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--checkpoint' => $cp1,
            '--operator' => 'op-redis',
            '--reviewer' => 'rev-redis',
            '--require-dual-control' => true,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertSame(0, $reopenRc, Artisan::output());
        $this->assertFalse(DrRecoveryGate::isLocked());
    }

    public function test_def03_redis_session_wipe_fails_closed_when_redis_unreachable_or_stale(): void
    {
        config()->set('session.driver', 'redis');
        config()->set('session.connection', 'session');

        // 1. --apply must fail closed if Redis session connection fails
        Redis::shouldReceive('connection')
            ->with('session')
            ->once()
            ->andThrow(new RuntimeException('Redis connection refused'));

        DrRecoveryGate::enterRecovery('dr_restore', 'p2_redis_apply_fail');
        $manifest1 = $this->buildSignedManifest(1);
        $cp1 = $this->tempDir.'/cp-redis-fail.json';

        $applyFailRc = Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifest1,
            '--checkpoint' => $cp1,
            '--apply' => true,
        ]);
        $this->assertNotSame(0, $applyFailRc);
        $this->assertTrue(DrRecoveryGate::isLocked());

        // 2. --reopen must fail closed if Redis still reports residual session keys after --apply
        Mockery::close();
        $connOkApplyThenStaleReopen = Mockery::mock();
        $connOkApplyThenStaleReopen->shouldReceive('command')->with('dbsize')->andReturn(1, 0, 0, 2);
        $connOkApplyThenStaleReopen->shouldReceive('command')->with('flushdb')->once()->andReturn(true);
        Redis::shouldReceive('connection')->with('session')->andReturn($connOkApplyThenStaleReopen);

        $manifest2 = $this->buildSignedManifest(1);
        $cp2 = $this->tempDir.'/cp-redis-stale.json';
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--manifest' => $manifest2,
            '--checkpoint' => $cp2,
            '--apply' => true,
        ]), Artisan::output());

        $reopenFailRc = Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--checkpoint' => $cp2,
            '--operator' => 'op-redis',
            '--reviewer' => 'rev-redis',
            '--require-dual-control' => true,
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
        ]);
        $this->assertNotSame(0, $reopenFailRc);
        $this->assertTrue(DrRecoveryGate::isLocked());
    }
}
