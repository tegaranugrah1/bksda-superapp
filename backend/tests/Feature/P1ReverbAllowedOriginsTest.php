<?php

namespace Tests\Feature;

use App\Providers\AppServiceProvider;
use RuntimeException;
use Tests\TestCase;

class P1ReverbAllowedOriginsTest extends TestCase
{
    /** @var array<string, string|false|null> */
    private array $originalEnv = [];

    protected function tearDown(): void
    {
        foreach ($this->originalEnv as $key => $val) {
            $this->restoreEnvVar($key, $val);
        }
        $this->originalEnv = [];
        parent::tearDown();
    }

    private function setEnvVar(string $key, ?string $value): void
    {
        if (! array_key_exists($key, $this->originalEnv)) {
            $this->originalEnv[$key] = getenv($key);
        }

        if ($value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);
        } else {
            putenv("{$key}={$value}");
            $_ENV[$key] = $value;
            $_SERVER[$key] = $value;
        }
    }

    private function restoreEnvVar(string $key, string|false|null $value): void
    {
        if ($value === false || $value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);
        } else {
            putenv("{$key}={$value}");
            $_ENV[$key] = $value;
            $_SERVER[$key] = $value;
        }
    }

    public function test_reverb_config_normalizes_explicit_allowed_origins_without_wildcard(): void
    {
        $this->setEnvVar('REVERB_ALLOWED_ORIGINS', ' https://BksdaKaltim.web.id , api.bksdakaltim.web.id:443 , https://bksdakaltim.web.id/path ');
        $this->setEnvVar('CORS_ALLOWED_ORIGINS', 'https://ignored.example.com');

        $cfg = require config_path('reverb.php');
        $allowed = $cfg['apps']['apps'][0]['allowed_origins'] ?? [];

        $this->assertSame(['bksdakaltim.web.id', 'api.bksdakaltim.web.id'], $allowed);
        $this->assertNotContains('*', $allowed);
    }

    public function test_reverb_config_falls_back_to_cors_and_frontend_url_without_wildcard(): void
    {
        $this->setEnvVar('REVERB_ALLOWED_ORIGINS', '');
        $this->setEnvVar('CORS_ALLOWED_ORIGINS', 'https://portal.bksda.test, https://admin.bksda.test');
        $this->setEnvVar('FRONTEND_URL', 'https://portal.bksda.test');
        $this->setEnvVar('APP_URL', 'https://api.bksda.test');

        $cfg = require config_path('reverb.php');
        $allowed = $cfg['apps']['apps'][0]['allowed_origins'] ?? [];

        $this->assertSame(['portal.bksda.test', 'admin.bksda.test', 'api.bksda.test'], $allowed);
        $this->assertNotContains('*', $allowed);
    }

    public function test_production_reverb_guard_fails_closed_for_empty_or_wildcard_allowed_origins(): void
    {
        $prevEnv = $this->app['env'];
        $prevDefault = config('broadcasting.default');
        $prevConn = config('broadcasting.connections.reverb');
        $prevApps = config('reverb.apps.apps');

        $this->app->detectEnvironment(static fn (): string => 'production');
        config([
            'broadcasting.default' => 'reverb',
            'broadcasting.connections.reverb' => array_merge((array) $prevConn, [
                'key' => 'prod-key',
                'secret' => 'prod-secret',
                'app_id' => 'prod-app',
            ]),
        ]);

        try {
            foreach ([[], ['*'], ['*.bksdakaltim.web.id'], ['']] as $badOrigins) {
                $apps = $prevApps;
                $apps[0]['allowed_origins'] = $badOrigins;
                config(['reverb.apps.apps' => $apps]);

                $threw = false;
                try {
                    (new AppServiceProvider($this->app))->boot();
                } catch (RuntimeException $e) {
                    $threw = str_contains($e->getMessage(), 'FAIL-CLOSED') && str_contains($e->getMessage(), 'REVERB_ALLOWED_ORIGINS');
                }
                $this->assertTrue($threw, 'Expected FAIL-CLOSED exception for bad origins: '.json_encode($badOrigins));
            }

            $goodApps = $prevApps;
            $goodApps[0]['allowed_origins'] = ['bksdakaltim.web.id', 'api.bksdakaltim.web.id'];
            config(['reverb.apps.apps' => $goodApps]);

            (new AppServiceProvider($this->app))->boot();
            $this->assertTrue(true);
        } finally {
            $this->app->detectEnvironment(static fn (): string => (string) $prevEnv);
            config([
                'broadcasting.default' => $prevDefault,
                'broadcasting.connections.reverb' => $prevConn,
                'reverb.apps.apps' => $prevApps,
            ]);
        }
    }
}
