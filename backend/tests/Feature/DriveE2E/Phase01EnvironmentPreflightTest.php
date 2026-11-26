<?php

namespace Tests\Feature\DriveE2E;

use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\TestCase;

class Phase01EnvironmentPreflightTest extends TestCase
{
    /**
     * @return array<string, mixed>
     */
    private function cleanIntegrationOverrides(): array
    {
        return [
            'app_env' => 'e2e',
            'config_cached' => false,
            'app_debug' => false,
            'app_key_set' => true,
            'app_key_is_base64' => true,
            'app_url' => 'http://127.0.0.1:8001',
            'public_app_url' => 'http://127.0.0.1:8001',
            'frontend_url' => 'http://127.0.0.1:3001',
            'cors_allow_private' => false,
            'db_driver' => 'pgsql',
            'db_host' => '127.0.0.1',
            'db_port' => 5445,
            'db_database' => 'bksda_superapp_e2e',
            'db_username' => 'bksda_e2e',
            'live_db_name' => 'bksda_superapp_e2e',
            'live_db_user' => 'bksda_e2e',
            'live_db_identity' => 'bksda-drive-e2e-db-v1',
            'pg_is_superuser' => false,
            'pg_can_createdb' => false,
            'pg_can_createrole' => false,
            'pg_can_bypassrls' => false,
            'pg_schema_create' => false,
            'pg_public_usage' => false,
            'pg_public_create' => false,
            'pg_conn_postgres' => false,
            'drive_bucket' => 'bksda-drive-e2e',
            'drive_endpoint' => 'http://127.0.0.1:9012',
            'drive_path_style' => true,
            'drive_key' => 'bksda_e2e_app_s3',
            'signer_bucket' => 'bksda-drive-e2e',
            'signer_endpoint' => 'http://127.0.0.1:9012',
            'signer_path_style' => true,
            's3_bucket' => 'bksda-e2e-legacy',
            's3_endpoint' => 'http://127.0.0.1:9012',
            's3_url' => 'http://127.0.0.1:9012/bksda-e2e-legacy',
            'supabase_endpoint' => '',
            'supabase_bucket' => '',
            'supabase_url' => '',
            'local_root' => '/workspace/backend/storage/e2e/app/private',
            'public_root' => '/workspace/backend/storage/e2e/app/public',
            'storage_path' => '/workspace/backend/storage/e2e',
            'mail_mailer' => 'array',
            'resend_key' => '',
            'brevo_key' => '',
            'session_driver' => 'file',
            'session_files' => '/workspace/backend/storage/e2e/framework/sessions',
            'session_cookie' => 'bksda_e2e_session',
            'cache_store' => 'file',
            'cache_path' => '/workspace/backend/storage/e2e/framework/cache/data',
            'cache_prefix' => 'bksda_e2e_cache_',
            'queue_default' => 'sync',
            'broadcast_default' => 'null',
            'reverb_key' => '',
            'e2e_service_identity' => 'bksda-drive-e2e-v1',
            'live_s3_identity' => 'bksda-drive-e2e-s3-v1',
            'fe_e2e_mode' => 'true',
            'fe_dist_dir' => '.next-e2e',
            'fe_backend_url' => 'http://127.0.0.1:8001',
            'fe_api_url' => 'http://127.0.0.1:8001/api',
            'fe_storage_url' => 'http://127.0.0.1:9012/bksda-e2e-legacy',
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function cleanDrOverrides(): array
    {
        return array_merge($this->cleanIntegrationOverrides(), [
            'app_url' => 'http://127.0.0.1:8002',
            'public_app_url' => 'http://127.0.0.1:8002',
            'db_port' => 5446,
            'db_database' => 'bksda_superapp_e2e_dr',
            'db_username' => 'bksda_e2e_dr',
            'live_db_name' => 'bksda_superapp_e2e_dr',
            'live_db_user' => 'bksda_e2e_dr',
            'live_db_identity' => 'bksda-drive-e2e-db-dr-v1',
            'drive_bucket' => 'bksda-drive-e2e-dr',
            'drive_endpoint' => 'http://127.0.0.1:9022',
            'drive_key' => 'bksda_e2e_dr_app_s3',
            'signer_bucket' => 'bksda-drive-e2e-dr',
            'signer_endpoint' => 'http://127.0.0.1:9022',
            's3_bucket' => 'bksda-e2e-legacy-dr',
            's3_endpoint' => 'http://127.0.0.1:9022',
            's3_url' => 'http://127.0.0.1:9022/bksda-e2e-legacy-dr',
            'local_root' => '/workspace/backend/storage/e2e/dr/app/private',
            'public_root' => '/workspace/backend/storage/e2e/dr/app/public',
            'storage_path' => '/workspace/backend/storage/e2e/dr',
            'session_files' => '/workspace/backend/storage/e2e/dr/framework/sessions',
            'session_cookie' => 'bksda_e2e_dr_session',
            'cache_path' => '/workspace/backend/storage/e2e/dr/framework/cache/data',
            'cache_prefix' => 'bksda_e2e_dr_cache_',
            'e2e_service_identity' => 'bksda-drive-e2e-dr-v1',
            'live_s3_identity' => 'bksda-drive-e2e-dr-s3-v1',
        ]);
    }

    /**
     * @param  array<string, mixed>  $badOverride
     */
    private function assertGuardBlocks(string $profile, array $badOverride, string $expectedFailedCheckId, bool $useDrBase = false): void
    {
        $base = $useDrBase ? $this->cleanDrOverrides() : $this->cleanIntegrationOverrides();
        $ctx = array_merge($base, $badOverride);
        $report = E2eSafetyGuard::evaluate($profile, $ctx, false);

        $this->assertFalse($report['passed'], "Guard seharusnya menolak skenario {$expectedFailedCheckId}");
        $failedIds = array_column(
            array_values(array_filter($report['checks'], static fn (array $c): bool => $c['status'] === 'FAIL')),
            'check_id'
        );
        $this->assertContains($expectedFailedCheckId, $failedIds);

        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage($expectedFailedCheckId);
        E2eSafetyGuard::enforceOrFail($profile, $ctx, false);
    }

    #[Test]
    public function unit_sqlite_profile_passes_all_22_safety_guard_checks(): void
    {
        $report = E2eSafetyGuard::enforceOrFail('UNIT_SQLITE', [], true);

        $this->assertTrue($report['passed']);
        $this->assertSame(0, $report['failed_count']);
        $this->assertCount(22, $report['checks']);
        foreach ($report['checks'] as $check) {
            $this->assertSame('PASS', $check['status'], "Check {$check['check_id']} gagal pada UNIT_SQLITE");
        }
    }

    #[Test]
    public function negative_guard_rejects_dev_database_and_port(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'db_database' => 'bksda_superapp',
            'db_port' => 5435,
            'live_db_name' => 'bksda_superapp',
        ], 'SG-04');
    }

    #[Test]
    public function negative_guard_rejects_postgres_superuser_role(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'db_username' => 'postgres',
            'live_db_user' => 'postgres',
            'pg_is_superuser' => true,
        ], 'SG-06');
    }

    #[Test]
    public function negative_guard_rejects_public_schema_grants_or_cross_db_connect(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'pg_public_create' => true,
            'pg_conn_postgres' => true,
        ], 'SG-07');
    }

    #[Test]
    public function negative_guard_rejects_dev_or_prod_bucket_names(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'drive_bucket' => 'bksda-drive',
        ], 'SG-08');
    }

    #[Test]
    public function negative_guard_rejects_legacy_dev_bucket(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            's3_bucket' => 'bksda',
        ], 'SG-10');
    }

    #[Test]
    public function negative_guard_rejects_production_storage_url_or_dev_endpoint(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'signer_endpoint' => 'https://storage.bksdakaltim.web.id',
        ], 'SG-03');
    }

    #[Test]
    public function negative_guard_rejects_stale_laravel_config_cache(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'config_cached' => true,
        ], 'SG-02');
    }

    #[Test]
    public function negative_guard_rejects_frontend_pointing_to_dev_backend_port_8000(): void
    {
        $this->assertGuardBlocks('BROWSER_E2E', [
            'fe_backend_url' => 'http://127.0.0.1:8000',
            'fe_api_url' => 'http://127.0.0.1:8000/api',
        ], 'SG-20');
    }

    #[Test]
    public function negative_guard_rejects_external_mail_and_reverb_and_supabase_leakage(): void
    {
        $reportMail = E2eSafetyGuard::evaluate('INTEGRATION_E2E', array_merge($this->cleanIntegrationOverrides(), [
            'mail_mailer' => 'smtp',
            'resend_key' => 're_blocked_probe',
        ]), false);
        $this->assertFalse($reportMail['passed']);

        $reportReverb = E2eSafetyGuard::evaluate('INTEGRATION_E2E', array_merge($this->cleanIntegrationOverrides(), [
            'broadcast_default' => 'reverb',
            'reverb_key' => 'rev_blocked_probe',
        ]), false);
        $this->assertFalse($reportReverb['passed']);

        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'supabase_endpoint' => 'https://example.supabase.co/storage/v1/s3',
        ], 'SG-11');
    }

    #[Test]
    public function negative_guard_rejects_wrong_service_identity_or_missing_s3_marker(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'e2e_service_identity' => 'bksda-dev-unknown',
            'live_s3_identity' => null,
        ], 'SG-21');
    }

    #[Test]
    public function negative_cli_subprocess_fails_closed_with_nonzero_exit_when_env_e2e_missing(): void
    {
        $tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'bksda_e2e_missing_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0775, true);

        $guardFile = base_path('tests/Support/DriveE2E/E2eSafetyGuard.php');
        $script = <<<PHP
<?php
require '{$guardFile}';
\\Tests\\Support\\DriveE2E\\E2eSafetyGuard::loadE2eEnvOrFail('{$tmpDir}');
PHP;

        $descriptors = [
            0 => ['pipe', 'r'],
            1 => ['pipe', 'w'],
            2 => ['pipe', 'w'],
        ];
        $proc = proc_open([PHP_BINARY], $descriptors, $pipes);
        $this->assertIsResource($proc);
        fwrite($pipes[0], $script);
        fclose($pipes[0]);
        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exitCode = proc_close($proc);
        @rmdir($tmpDir);

        $this->assertNotSame(0, $exitCode);
        $this->assertStringContainsString('FAIL-CLOSED', $stdout . $stderr);
    }

    #[Test]
    public function disaster_recovery_profile_passes_all_22_safety_guard_checks(): void
    {
        $report = E2eSafetyGuard::enforceOrFail('DISASTER_RECOVERY_E2E', $this->cleanDrOverrides(), false);

        $this->assertTrue($report['passed']);
        $this->assertSame(0, $report['failed_count']);
        $this->assertCount(22, $report['checks']);
    }

    #[Test]
    public function negative_guard_rejects_primary_using_dr_database_or_bucket(): void
    {
        $this->assertGuardBlocks('INTEGRATION_E2E', [
            'db_database' => 'bksda_superapp_e2e_dr',
            'db_port' => 5446,
            'live_db_name' => 'bksda_superapp_e2e_dr',
        ], 'SG-04');
    }

    #[Test]
    public function negative_guard_rejects_dr_using_primary_database(): void
    {
        $this->assertGuardBlocks('DISASTER_RECOVERY_E2E', [
            'db_database' => 'bksda_superapp_e2e',
            'db_port' => 5445,
            'live_db_name' => 'bksda_superapp_e2e',
        ], 'SG-04', true);
    }

    #[Test]
    public function negative_guard_rejects_dr_using_primary_bucket_or_endpoint(): void
    {
        $this->assertGuardBlocks('DISASTER_RECOVERY_E2E', [
            'drive_bucket' => 'bksda-drive-e2e',
            'drive_endpoint' => 'http://127.0.0.1:9012',
        ], 'SG-08', true);
    }

    #[Test]
    public function negative_guard_rejects_dr_using_primary_credential_key(): void
    {
        $this->assertGuardBlocks('DISASTER_RECOVERY_E2E', [
            'drive_key' => 'bksda_e2e_app_s3',
        ], 'SG-12', true);
    }

    #[Test]
    public function negative_guard_rejects_dr_using_primary_app_url_or_marker(): void
    {
        $this->assertGuardBlocks('DISASTER_RECOVERY_E2E', [
            'app_url' => 'http://127.0.0.1:8001',
        ], 'SG-19', true);
    }

    #[Test]
    public function negative_guard_rejects_dr_wrong_service_marker(): void
    {
        $this->assertGuardBlocks('DISASTER_RECOVERY_E2E', [
            'e2e_service_identity' => 'bksda-drive-e2e-v1',
            'live_s3_identity' => 'bksda-drive-e2e-s3-v1',
        ], 'SG-21', true);
    }

    #[Test]
    public function negative_guard_rejects_unknown_profile_and_missing_dr_env_file(): void
    {
        $tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'bksda_e2e_dr_missing_' . bin2hex(random_bytes(4));
        mkdir($tmpDir, 0775, true);
        try {
            $unknownBlocked = false;
            try {
                E2eSafetyGuard::evaluate('UNKNOWN_PROFILE_XYZ', [], false);
            } catch (\InvalidArgumentException) {
                $unknownBlocked = true;
            }
            $this->assertTrue($unknownBlocked);

            $missingDrBlocked = false;
            try {
                E2eSafetyGuard::loadE2eEnvOrFail($tmpDir, 'DISASTER_RECOVERY_E2E');
            } catch (\RuntimeException $e) {
                $missingDrBlocked = str_contains($e->getMessage(), '.env.e2e.dr');
            }
            $this->assertTrue($missingDrBlocked);
        } finally {
            @rmdir($tmpDir);
        }
    }
}
