<?php

namespace Tests\Support\DriveE2E;

use Aws\S3\S3Client;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Psr\Http\Message\RequestInterface;

/**
 * Fail-closed runtime & pre-bootstrap safety guard untuk seluruh profil pengujian E2E Drive.
 */
class E2eSafetyGuard
{
    public const PROFILES = [
        'UNIT_SQLITE',
        'INTEGRATION_E2E',
        'BROWSER_E2E',
        'PERFORMANCE_E2E',
        'DISASTER_RECOVERY_E2E',
        'PRODUCTION_LIKE_E2E',
    ];

    private const BLOCKED_HOST_REGEX = '/(bksdakaltim\.(web\.id|net|ksdae\.kehutanan\.go\.id)|supabase\.co|resend\.com|brevo\.com)/i';

    /**
     * Evaluasi 22 validasi safety guard (SG-01..SG-22) terhadap profil terpilih.
     * Parameter $overrides memudahkan negative self-test tanpa menyentuh DB/storage nyata.
     *
     * @param  array<string, mixed>  $overrides
     * @return array{profile: string, passed: bool, failed_count: int, checks: list<array<string, mixed>>}
     */
    public static function evaluate(string $profile, array $overrides = [], bool $probeLive = true): array
    {
        if (! in_array($profile, self::PROFILES, true)) {
            throw new \InvalidArgumentException("Profil E2E tidak dikenal: {$profile}");
        }

        $ctx = self::collectRuntimeContext($profile, $overrides, $probeLive);
        $isUnit = $profile === 'UNIT_SQLITE';
        $isDr = $profile === 'DISASTER_RECOVERY_E2E';
        $isProdlike = $profile === 'PRODUCTION_LIKE_E2E';

        $expectedDb = match (true) {
            $isUnit => ':memory:',
            $isDr => 'bksda_superapp_e2e_dr',
            $isProdlike => 'bksda_superapp_prodlike',
            default => 'bksda_superapp_e2e',
        };
        $expectedDbPort = match (true) {
            $isUnit => null,
            $isDr => 5446,
            $isProdlike => 5447,
            default => 5445,
        };
        $expectedDbUser = match (true) {
            $isUnit => null,
            $isDr => 'bksda_e2e_dr',
            $isProdlike => 'bksda_prodlike',
            default => 'bksda_e2e',
        };
        $expectedDbId = match (true) {
            $isUnit => null,
            $isDr => 'bksda-drive-e2e-db-dr-v1',
            $isProdlike => 'bksda-drive-stage7-prodlike-db-v1',
            default => 'bksda-drive-e2e-db-v1',
        };
        $expectedBucket = match (true) {
            $isUnit => 'bksda-drive',
            $isDr => 'bksda-drive-e2e-dr',
            $isProdlike => 'bksda-drive-prodlike',
            default => 'bksda-drive-e2e',
        };
        $expectedLegacyBucket = match (true) {
            $isUnit => '',
            $isDr => 'bksda-e2e-legacy-dr',
            $isProdlike => 'bksda-prodlike-legacy',
            default => 'bksda-e2e-legacy',
        };
        $expectedS3Endpoint = $isUnit ? null : ($isDr ? 'http://127.0.0.1:9022' : ($isProdlike ? 'http://127.0.0.1:9032' : 'http://127.0.0.1:9012'));
        $expectedS3Key = $isDr ? 'bksda_e2e_dr_app_s3' : ($isProdlike ? 'bksda_prodlike_app_s3' : 'bksda_e2e_app_s3');
        $expectedAppUrl = $isDr ? 'http://127.0.0.1:8002' : ($isProdlike ? 'http://127.0.0.1:8088' : 'http://127.0.0.1:8001');
        $expectedFrontendUrl = $isProdlike ? 'http://127.0.0.1:3002' : 'http://127.0.0.1:3001';
        $expectedServiceId = $isDr ? 'bksda-drive-e2e-dr-v1' : ($isProdlike ? 'bksda-drive-stage7-prodlike-v1' : 'bksda-drive-e2e-v1');
        $expectedS3Identity = $isDr ? 'bksda-drive-e2e-dr-s3-v1' : ($isProdlike ? 'bksda-drive-stage7-prodlike-s3-v1' : 'bksda-drive-e2e-s3-v1');
        $expectedStorageSubstr = $isDr ? '/storage/e2e/dr' : ($isProdlike ? '/storage/prodlike' : '/storage/e2e');
        $expectedSessionCookie = $isDr ? 'bksda_e2e_dr_session' : ($isProdlike ? 'bksda_prodlike_session' : 'bksda_e2e_session');
        $expectedCachePrefix = $isDr ? 'bksda_e2e_dr' : ($isProdlike ? 'bksda_prodlike' : 'bksda_e2e');
        $ctx['expected_s3_key'] = $expectedS3Key;

        $checks = [];
        $add = function (string $id, string $desc, string $profiles, string $expected, string $actual, bool $ok, string $evidence) use (&$checks): void {
            $checks[] = [
                'check_id' => $id,
                'description' => $desc,
                'profiles' => $profiles,
                'expected' => $expected,
                'actual' => $actual,
                'status' => $ok ? 'PASS' : 'FAIL',
                'evidence' => $evidence,
            ];
        };

        $allowedEnvs = $isUnit ? ['testing'] : ($isProdlike ? ['production', 'e2e'] : ['e2e']);
        $add('SG-01', 'Runtime APP_ENV sesuai profil E2E/testing', 'ALL', implode('|', $allowedEnvs), (string) $ctx['app_env'], in_array($ctx['app_env'], $allowedEnvs, true), 'app.env runtime');

        $configCacheOk = $isProdlike ? true : ! $ctx['config_cached'];
        $add('SG-02', 'Tidak ada stale Laravel config cache (bootstrap/cache/config.php)', 'ALL', $isProdlike ? 'prodlike-managed' : 'not cached', $ctx['config_cached'] ? 'CACHED' : 'not cached', $configCacheOk, 'configurationIsCached & file check');

        $blockedUrls = self::findBlockedUrls($ctx, $isUnit, $isProdlike);
        $add('SG-03', 'Blocklist domain produksi & host non-loopback pada URL/endpoint', 'ALL', '0 blocked URLs', count($blockedUrls) . ' blocked', $blockedUrls === [], empty($blockedUrls) ? ($isUnit ? 'SQLite local mode; active app URLs local/safe' : 'All endpoints isolated') : 'Blocked: ' . implode(', ', $blockedUrls));

        $dbDriverOk = match (true) {
            $isUnit => ($ctx['db_driver'] === 'sqlite' && $ctx['db_database'] === ':memory:'),
            $isProdlike => ($ctx['db_driver'] === 'pgsql'
                && $ctx['db_database'] === $expectedDb
                && (($ctx['db_host'] === '127.0.0.1' && (int) $ctx['db_port'] === 5447)
                    || ($ctx['db_host'] === 'db-prodlike' && (int) $ctx['db_port'] === 5432))),
            default => ($ctx['db_driver'] === 'pgsql' && $ctx['db_host'] === '127.0.0.1' && (int) $ctx['db_port'] === $expectedDbPort && $ctx['db_database'] === $expectedDb),
        };
        $add('SG-04', 'Target koneksi DB sesuai allowlist profil (menolak bksda_superapp & port 5435)', 'ALL', $isUnit ? 'sqlite/:memory:' : ($isProdlike ? "pgsql@(127.0.0.1:5447|db-prodlike:5432)/{$expectedDb}" : "pgsql@127.0.0.1:{$expectedDbPort}/{$expectedDb}"), "{$ctx['db_driver']}@{$ctx['db_host']}:{$ctx['db_port']}/{$ctx['db_database']}", $dbDriverOk, 'config(database.*)');

        if ($isUnit || ! $probeLive) {
            $liveDbMatch = $isUnit
                ? ($ctx['db_driver'] === 'sqlite' && $ctx['db_database'] === ':memory:')
                : (($ctx['live_db_name'] ?? $ctx['db_database']) === $expectedDb && ($ctx['live_db_identity'] ?? $expectedDbId) === $expectedDbId);
            $add('SG-05', 'Verifikasi current_database() & database comment identity', 'ALL', $expectedDb . ($expectedDbId ? " ({$expectedDbId})" : ''), ($ctx['live_db_name'] ?? $ctx['db_database']) . ' (' . ($ctx['live_db_identity'] ?? '-') . ')', $liveDbMatch, $probeLive ? 'SQLite in-memory' : 'Simulated override check');
        } else {
            $dbOk = ($ctx['live_db_name'] === $expectedDb) && ($ctx['live_db_identity'] === $expectedDbId);
            $add('SG-05', 'Verifikasi current_database() & database comment identity aktual', 'INTEGRATION,BROWSER,PERF,DR', "{$expectedDb} ({$expectedDbId})", "{$ctx['live_db_name']} ({$ctx['live_db_identity']})", $dbOk, 'SELECT current_database(), shobj_description(...)');
        }

        if ($isUnit) {
            $add('SG-06', 'User DB non-superuser tanpa privilege berbahaya', 'ALL', 'N/A (SQLite)', 'sqlite', true, 'In-memory SQLite');
            $add('SG-07', 'Privilege schema PUBLIC & pembatasan lintas DB', 'ALL', 'N/A (SQLite)', 'sqlite', true, 'In-memory SQLite');
        } else {
            $roleOk = ($ctx['db_username'] === $expectedDbUser)
                && (($ctx['live_db_user'] ?? $ctx['db_username']) === $expectedDbUser)
                && ($ctx['pg_is_superuser'] === false)
                && ($ctx['pg_can_createdb'] === false)
                && ($ctx['pg_can_createrole'] === false)
                && ($ctx['pg_can_bypassrls'] === false);
            $add('SG-06', 'Role DB adalah user E2E non-superuser', 'INTEGRATION,BROWSER,PERF,DR', "{$expectedDbUser}, super=false, createdb=false, createrole=false, bypassrls=false", "{$ctx['live_db_user']}, super=" . ($ctx['pg_is_superuser'] ? 'true' : 'false') . ", createdb=" . ($ctx['pg_can_createdb'] ? 'true' : 'false'), $roleOk, 'pg_roles runtime inspection');

            $privOk = ($ctx['pg_schema_create'] === false)
                && ($ctx['pg_public_usage'] === false)
                && ($ctx['pg_public_create'] === false)
                && ($ctx['pg_conn_postgres'] === false);
            $add('SG-07', 'Privilege PUBLIC & DDL dibatasi (no CREATE public, no postgres connect)', 'INTEGRATION,BROWSER,PERF,DR', 'schema_create=false, public_usage=false, conn_postgres=false', 'schema_create=' . ($ctx['pg_schema_create'] ? 'true' : 'false') . ', public_usage=' . ($ctx['pg_public_usage'] ? 'true' : 'false') . ', conn_postgres=' . ($ctx['pg_conn_postgres'] ? 'true' : 'false'), $privOk, 'has_schema_privilege & has_database_privilege');
        }

        $matchesS3Endpoint = static function (?string $ep) use ($isProdlike, $expectedS3Endpoint): bool {
            if (self::sameOrigin($ep, $expectedS3Endpoint)) {
                return true;
            }

            return $isProdlike && self::sameOrigin($ep, 'http://rustfs-prodlike:9000');
        };

        $driveDiskOk = $isUnit
            ? true
            : ($ctx['drive_bucket'] === $expectedBucket && $matchesS3Endpoint($ctx['drive_endpoint']) && $ctx['drive_path_style'] === true);
        $add('SG-08', 'Konfigurasi disk `drive` mengarah ke bucket & endpoint E2E', 'ALL', $isUnit ? 'testing disk' : "{$expectedBucket} @ {$expectedS3Endpoint}", "{$ctx['drive_bucket']} @ {$ctx['drive_endpoint']}", $driveDiskOk, 'filesystems.disks.drive');

        $signerOk = $isUnit
            ? true
            : ($ctx['signer_bucket'] === $expectedBucket && self::sameOrigin($ctx['signer_endpoint'], $expectedS3Endpoint) && $ctx['signer_path_style'] === true);
        $add('SG-09', 'Konfigurasi disk `drive_signer` mengarah ke RustFS E2E (bukan URL produksi)', 'ALL', $isUnit ? 'testing signer' : "{$expectedBucket} @ {$expectedS3Endpoint}", "{$ctx['signer_bucket']} @ {$ctx['signer_endpoint']}", $signerOk, 'filesystems.disks.drive_signer');

        $legacyOk = $isUnit
            ? true
            : ($ctx['s3_bucket'] === $expectedLegacyBucket && $matchesS3Endpoint($ctx['s3_endpoint']));
        $add('SG-10', 'Legacy disk `s3` terisolasi dari bucket dev (`bksda`)', 'ALL', $isUnit ? 'not used dev' : "{$expectedLegacyBucket} @ {$expectedS3Endpoint}", "{$ctx['s3_bucket']} @ {$ctx['s3_endpoint']}", $legacyOk, 'filesystems.disks.s3');

        $localRootsOk = $isUnit
            ? true
            : (self::matchesE2eStoragePath($ctx['local_root'], $isDr, true, $isProdlike)
                && self::matchesE2eStoragePath($ctx['public_root'], $isDr, true, $isProdlike)
                && empty($ctx['supabase_endpoint']) && empty($ctx['supabase_bucket']) && empty($ctx['supabase_url']));
        $add('SG-11', 'Disk `supabase` nonaktif serta root `local`/`public` terisolasi di E2E', 'ALL', $isUnit ? 'local root allowed' : "supabase empty & root under {$expectedStorageSubstr}/", "supabase=" . ($ctx['supabase_endpoint'] ?: 'empty') . ", local=" . basename($ctx['local_root']), $localRootsOk, 'filesystems.disks.{supabase,local,public}');

        $credOk = $isUnit
            ? true
            : ($ctx['drive_key'] !== '' && $ctx['drive_key'] !== 'bksda_admin' && ! str_contains($ctx['drive_key'], '_boot') && $ctx['drive_key'] === $expectedS3Key);
        $add('SG-12', 'Kredensial storage E2E memakai scoped application key (bukan key dev/boot/profil lain)', 'ALL', $isUnit ? 'N/A' : "scoped key ({$expectedS3Key})", $ctx['drive_key'] !== '' ? 'key_id=' . $ctx['drive_key'] : 'EMPTY', $credOk, 'credential identifier check (secret redacted)');

        $storageRootOk = $isUnit
            ? true
            : self::matchesE2eStoragePath($ctx['storage_path'], $isDr, false, $isProdlike);
        $add('SG-13', 'Laravel storagePath() & direktori logs/uploads/backups terisolasi sesuai profil', 'ALL', $isUnit ? 'default testing' : "*{$expectedStorageSubstr}", str_replace('\\', '/', $ctx['storage_path']), $storageRootOk, 'app()->storagePath()');

        $mailOk = in_array($ctx['mail_mailer'], ['array', 'log'], true)
            && ($isUnit || (empty($ctx['resend_key']) && empty($ctx['brevo_key'])));
        $add('SG-14', 'Mail & provider email eksternal dinonaktifkan (array/log only)', 'ALL', $isUnit ? 'array|log' : 'array|log & no external keys', "{$ctx['mail_mailer']} (ext_keys=" . (($ctx['resend_key'] || $ctx['brevo_key']) ? 'PRESENT' : 'none') . ')', $mailOk, $isUnit ? 'UNIT_SQLITE array mailer active (external keys unused)' : 'config(mail.*)');

        $sessionOk = match (true) {
            $isUnit => ($ctx['session_driver'] === 'array'),
            $isProdlike => (in_array($ctx['session_driver'], ['file', 'database'], true)
                && ($ctx['session_driver'] !== 'file' || self::matchesE2eStoragePath($ctx['session_files'], $isDr, true, true))
                && $ctx['session_cookie'] === $expectedSessionCookie),
            default => ($ctx['session_driver'] === 'file'
                && self::matchesE2eStoragePath($ctx['session_files'], $isDr, true, false)
                && $ctx['session_cookie'] === $expectedSessionCookie),
        };
        $add('SG-15', 'Session driver & storage terisolasi', 'ALL', $isUnit ? 'array' : ($isProdlike ? "file|database ({$expectedSessionCookie})" : "file under {$expectedStorageSubstr} ({$expectedSessionCookie})"), "{$ctx['session_driver']} ({$ctx['session_cookie']})", $sessionOk, 'config(session.*)');

        $cachePrefixOk = match (true) {
            $isDr => str_starts_with($ctx['cache_prefix'], 'bksda_e2e_dr'),
            $isProdlike => str_starts_with($ctx['cache_prefix'], 'bksda_prodlike'),
            default => (str_starts_with($ctx['cache_prefix'], 'bksda_e2e') && ! str_starts_with($ctx['cache_prefix'], 'bksda_e2e_dr')),
        };
        $cacheOk = match (true) {
            $isUnit => ($ctx['cache_store'] === 'array'),
            $isProdlike => ($ctx['cache_store'] === 'database' && $cachePrefixOk),
            default => ($ctx['cache_store'] === 'file' && self::matchesE2eStoragePath($ctx['cache_path'], $isDr, true, false) && $cachePrefixOk),
        };
        $add('SG-16', 'Cache store, path & namespace prefix terisolasi', 'ALL', $isUnit ? 'array' : ($isProdlike ? "database (prefix {$expectedCachePrefix}*)" : "file under {$expectedStorageSubstr} (prefix {$expectedCachePrefix}*)"), "{$ctx['cache_store']} (prefix={$ctx['cache_prefix']})", $cacheOk, 'config(cache.*)');

        $expectedQueue = $isProdlike ? 'database' : 'sync';
        $queueOk = $ctx['queue_default'] === $expectedQueue;
        $add('SG-17', 'Queue & scheduler terisolasi (tanpa worker dev)', 'ALL', $expectedQueue, $ctx['queue_default'], $queueOk, 'config(queue.default)');

        $bcOk = match (true) {
            $isUnit => in_array($ctx['broadcast_default'], ['reverb', 'null', 'log'], true),
            $isProdlike => (in_array($ctx['broadcast_default'], ['reverb', 'null', 'log'], true)
                && ($ctx['broadcast_default'] !== 'reverb'
                    || ($ctx['reverb_key'] !== '' && $ctx['reverb_key'] !== 'bksda-superapp-reverb-key'))),
            default => ($ctx['broadcast_default'] === 'null' && empty($ctx['reverb_key'])),
        };
        $add('SG-18', 'Broadcasting/WebSocket terisolasi (tidak mengirim ke Reverb dev/prod)', 'ALL', $isUnit ? 'reverb|null' : ($isProdlike ? 'reverb(non-default-key)|null|log' : 'null & empty key'), "{$ctx['broadcast_default']} (key=" . ($ctx['reverb_key'] ? 'SET' : 'none') . ')', $bcOk, 'config(broadcasting.*)');

        $beUrlOk = $isUnit
            ? true
            : (self::sameOrigin($ctx['app_url'], $expectedAppUrl)
                && self::sameOrigin($ctx['public_app_url'], $expectedAppUrl)
                && self::sameOrigin($ctx['frontend_url'], $expectedFrontendUrl)
                && $ctx['cors_allow_private'] === false);
        $add('SG-19', 'URL backend/frontend & CORS E2E menunjuk port terisolasi sesuai profil', 'ALL', $isUnit ? 'testing' : "be={$expectedAppUrl}, fe={$expectedFrontendUrl}, priv_cors=false", "be={$ctx['app_url']}, fe={$ctx['frontend_url']}", $beUrlOk, 'config(app.*, cors.*)');

        $needFeCheck = in_array($profile, ['BROWSER_E2E', 'PERFORMANCE_E2E'], true)
            || ($isProdlike && (! empty($overrides['fe_backend_url']) || ! empty($overrides['fe_api_url']) || ! empty($ctx['fe_backend_url'])))
            || (! $isProdlike && (! empty($overrides['fe_backend_url']) || ! empty($overrides['fe_api_url'])));
        if (! $needFeCheck) {
            $add('SG-20', 'Konfigurasi Frontend E2E (mode, NEXT_DIST_DIR, backend/API/storage URL)', 'BROWSER,PERF', 'Checked in BROWSER_E2E/PERF profile', 'not_applicable_in_backend_profile', true, 'Deferred to BROWSER_E2E');
        } elseif ($isProdlike) {
            $feOk = (($ctx['fe_prodlike_build'] ?? '') === '1')
                && self::sameOrigin($ctx['fe_backend_url'], 'http://127.0.0.1:8088')
                && str_starts_with((string) $ctx['fe_api_url'], 'http://127.0.0.1:8088/api')
                && str_starts_with((string) $ctx['fe_storage_url'], 'http://127.0.0.1:9032');
            $add('SG-20', 'Konfigurasi Frontend E2E (mode, NEXT_DIST_DIR, backend/API/storage URL)', 'PRODLIKE', 'prodlike_build=1, be=127.0.0.1:8088, storage=127.0.0.1:9032', "prodlike_build=" . ($ctx['fe_prodlike_build'] ?? '') . ", be={$ctx['fe_backend_url']}", $feOk, 'frontend/.env.prodlike.e2e runtime values');
        } else {
            $feOk = ($ctx['fe_e2e_mode'] === 'true')
                && ($ctx['fe_dist_dir'] === '.next-e2e')
                && self::sameOrigin($ctx['fe_backend_url'], 'http://127.0.0.1:8001')
                && str_starts_with($ctx['fe_api_url'], 'http://127.0.0.1:8001/api')
                && str_starts_with($ctx['fe_storage_url'], 'http://127.0.0.1:9012');
            $add('SG-20', 'Konfigurasi Frontend E2E (mode, NEXT_DIST_DIR, backend/API/storage URL)', 'BROWSER,PERF', 'mode=true, dist=.next-e2e, be=127.0.0.1:8001, storage=127.0.0.1:9012', "mode={$ctx['fe_e2e_mode']}, dist={$ctx['fe_dist_dir']}, be={$ctx['fe_backend_url']}", $feOk, 'frontend/.env.e2e.local runtime values');
        }

        if ($isUnit) {
            $add('SG-21', 'Penanda identitas layanan E2E (env, DB, RustFS bucket marker)', 'INTEGRATION,BROWSER,PERF,DR', 'N/A (UNIT_SQLITE)', 'unit_sqlite', true, 'SQLite memory');
        } else {
            $s3MarkerOk = (! $probeLive && empty($overrides['live_s3_identity'])) ? true : (($ctx['live_s3_identity'] ?? null) === $expectedS3Identity);
            $markerOk = ($ctx['e2e_service_identity'] === $expectedServiceId) && $s3MarkerOk;
            $add('SG-21', 'Penanda identitas layanan E2E terverifikasi pada env & RustFS marker', 'INTEGRATION,BROWSER,PERF,DR', "{$expectedServiceId} + {$expectedS3Identity}", "{$ctx['e2e_service_identity']} | S3=" . ($ctx['live_s3_identity'] ?? 'unprobed'), $markerOk, '.e2e-service-identity.json & E2E_SERVICE_IDENTITY');
        }

        $keyHygieneOk = $isUnit
            ? true
            : ($ctx['app_debug'] === false && $ctx['app_key_set'] === true && $ctx['app_key_is_base64'] === true);
        $add('SG-22', 'APP_DEBUG=false, APP_KEY E2E valid, dan tanpa secret pada output', 'INTEGRATION,BROWSER,PERF,DR', 'debug=false, app_key_set=true, base64=true', 'debug=' . ($ctx['app_debug'] ? 'true' : 'false') . ', key_set=' . ($ctx['app_key_set'] ? 'true' : 'false'), $keyHygieneOk, 'APP_DEBUG & APP_KEY hash prefix only (zero secret stored)');

        $failedCount = count(array_filter($checks, static fn (array $c): bool => $c['status'] !== 'PASS'));

        return [
            'profile' => $profile,
            'passed' => $failedCount === 0,
            'failed_count' => $failedCount,
            'checks' => $checks,
        ];
    }

    /**
     * Evaluasi guard dan gagalkan eksekusi seketika (fail-closed) jika ada check yang gagal.
     *
     * @param  array<string, mixed>  $overrides
     * @return array{profile: string, passed: bool, failed_count: int, checks: list<array<string, mixed>>}
     */
    public static function enforceOrFail(string $profile, array $overrides = [], bool $probeLive = true): array
    {
        $report = self::evaluate($profile, $overrides, $probeLive);
        if (! $report['passed']) {
            $failures = array_values(array_filter($report['checks'], static fn (array $c): bool => $c['status'] !== 'PASS'));
            $summary = implode('; ', array_map(
                static fn (array $c): string => "[{$c['check_id']}] {$c['description']} (expected: {$c['expected']}, actual: {$c['actual']})",
                $failures
            ));
            throw new \RuntimeException("E2eSafetyGuard BLOCKED [{$profile}]: {$summary}");
        }

        $isProdRuntimeGuard = function_exists('app')
            && app()->bound('env')
            && (app()->environment('e2e')
                || ($profile === 'PRODUCTION_LIKE_E2E' && (($_ENV['E2E_PROFILE'] ?? $_SERVER['E2E_PROFILE'] ?? getenv('E2E_PROFILE')) === 'PRODUCTION_LIKE_E2E')));
        if ($profile !== 'UNIT_SQLITE' && $isProdRuntimeGuard) {
            self::installOutboundAllowlistGuard($profile);
        }

        return $report;
    }

    /**
     * Pasang outbound HTTP fail-closed allowlist pada Laravel HTTP Client khusus runtime E2E.
     * Primary hanya boleh ke [3001, 8001, 9012]; DR hanya boleh ke [8002, 9022];
     * PRODUCTION_LIKE_E2E hanya boleh ke host/port prodlike terisolasi.
     */
    public static function installOutboundAllowlistGuard(?string $profile = null): void
    {
        if (! function_exists('app') || ! app()->bound('env') || app()->bound('e2e.outbound_guard_installed')) {
            return;
        }

        $activeProfile = $profile ?? (string) ($_ENV['E2E_PROFILE'] ?? $_SERVER['E2E_PROFILE'] ?? (getenv('E2E_PROFILE') !== false ? getenv('E2E_PROFILE') : 'INTEGRATION_E2E'));
        $isProdlike = $activeProfile === 'PRODUCTION_LIKE_E2E';
        $allowedHosts = $isProdlike
            ? ['127.0.0.1', 'localhost', 'rustfs-prodlike', 'nginx-backend-prodlike', 'reverb-prodlike', 'frontend-prodlike']
            : ['127.0.0.1', 'localhost'];
        $allowedPorts = match ($activeProfile) {
            'DISASTER_RECOVERY_E2E' => [8002, 9022],
            'PRODUCTION_LIKE_E2E' => [3002, 8088, 8089, 9032, 9000, 80],
            default => [3001, 8001, 9012],
        };

        app()->instance('e2e.outbound_guard_installed', $activeProfile);

        Http::globalRequestMiddleware(static function (RequestInterface $request) use ($allowedHosts, $allowedPorts, $activeProfile, $isProdlike): RequestInterface {
            $uri = $request->getUri();
            $uriStr = (string) $uri;
            $host = strtolower($uri->getHost());
            $scheme = strtolower($uri->getScheme());
            $port = $uri->getPort() ?? ($scheme === 'https' ? 443 : 80);

            $allowedHost = in_array($host, $allowedHosts, true);
            $allowedPort = in_array($port, $allowedPorts, true);
            $isContainerRustfs = $isProdlike && $host === 'rustfs-prodlike' && $port === 9000;
            $blockedPattern = $isContainerRustfs
                ? preg_match(self::BLOCKED_HOST_REGEX, $uriStr) === 1
                : (preg_match(self::BLOCKED_HOST_REGEX, $uriStr) === 1 || ($isProdlike && in_array($port, [3000, 3001, 5435, 5445, 5446, 8000, 8001, 8002, 8080, 8081, 9000, 9002, 9012, 9022], true)));

            if (! $allowedHost || ! $allowedPort || $blockedPattern) {
                throw new \RuntimeException("FAIL-CLOSED OUTBOUND BLOCKED [{$activeProfile}]: {$uriStr}");
            }

            return $request;
        });
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private static function collectRuntimeContext(string $profile, array $overrides, bool $probeLive): array
    {
        $hasApp = function_exists('app') && app()->bound('config');
        $cfg = static fn (string $key, mixed $default = null): mixed => $hasApp ? config($key, $default) : $default;
        $envVal = static fn (string $key, string $default = ''): string => (string) ($_ENV[$key] ?? $_SERVER[$key] ?? (getenv($key) !== false ? getenv($key) : $default));

        $defaultConn = (string) $cfg('database.default', $envVal('DB_CONNECTION'));
        $connCfg = (array) $cfg("database.connections.{$defaultConn}", []);
        $storagePath = $hasApp ? app()->storagePath() : ($envVal('LARAVEL_STORAGE_PATH') ?: '');

        $appKey = (string) $cfg('app.key', $envVal('APP_KEY'));

        $ctx = [
            'app_env' => (string) ($hasApp ? app()->environment() : $envVal('APP_ENV')),
            'config_cached' => ($hasApp && app()->configurationIsCached()) || ($hasApp && file_exists(app()->getCachedConfigPath())),
            'app_debug' => (bool) $cfg('app.debug', filter_var($envVal('APP_DEBUG', 'false'), FILTER_VALIDATE_BOOLEAN)),
            'app_key_set' => strlen($appKey) >= 32,
            'app_key_is_base64' => str_starts_with($appKey, 'base64:'),
            'app_url' => (string) $cfg('app.url', $envVal('APP_URL')),
            'public_app_url' => (string) $cfg('app.public_url', $envVal('PUBLIC_APP_URL')),
            'frontend_url' => (string) $cfg('app.frontend_url', $envVal('FRONTEND_URL')),
            'cors_allow_private' => (bool) filter_var($envVal('CORS_ALLOW_PRIVATE_NETWORK', 'false'), FILTER_VALIDATE_BOOLEAN),
            'db_driver' => (string) ($connCfg['driver'] ?? $defaultConn),
            'db_host' => (string) ($connCfg['host'] ?? $envVal('DB_HOST')),
            'db_port' => (int) ($connCfg['port'] ?? $envVal('DB_PORT', '0')),
            'db_database' => (string) ($connCfg['database'] ?? $envVal('DB_DATABASE')),
            'db_username' => (string) ($connCfg['username'] ?? $envVal('DB_USERNAME')),
            'drive_bucket' => (string) $cfg('filesystems.disks.drive.bucket', $envVal('DRIVE_BUCKET')),
            'drive_endpoint' => (string) $cfg('filesystems.disks.drive.endpoint', $envVal('AWS_ENDPOINT')),
            'drive_path_style' => (bool) $cfg('filesystems.disks.drive.use_path_style_endpoint', false),
            'drive_key' => (string) $cfg('filesystems.disks.drive.key', $envVal('AWS_ACCESS_KEY_ID')),
            'expected_s3_key' => 'bksda_e2e_app_s3',
            'signer_bucket' => (string) $cfg('filesystems.disks.drive_signer.bucket', $envVal('DRIVE_BUCKET')),
            'signer_endpoint' => (string) $cfg('filesystems.disks.drive_signer.endpoint', $envVal('STORAGE_PUBLIC_ENDPOINT')),
            'signer_path_style' => (bool) $cfg('filesystems.disks.drive_signer.use_path_style_endpoint', false),
            's3_bucket' => (string) $cfg('filesystems.disks.s3.bucket', $envVal('AWS_BUCKET')),
            's3_endpoint' => (string) $cfg('filesystems.disks.s3.endpoint', $envVal('AWS_ENDPOINT')),
            's3_url' => (string) $cfg('filesystems.disks.s3.url', $envVal('AWS_URL')),
            'supabase_endpoint' => (string) $cfg('filesystems.disks.supabase.endpoint', $envVal('SUPABASE_ENDPOINT')),
            'supabase_bucket' => (string) $cfg('filesystems.disks.supabase.bucket', $envVal('SUPABASE_BUCKET')),
            'supabase_url' => (string) $cfg('filesystems.disks.supabase.url', $envVal('SUPABASE_URL')),
            'local_root' => (string) $cfg('filesystems.disks.local.root', ''),
            'public_root' => (string) $cfg('filesystems.disks.public.root', ''),
            'storage_path' => (string) $storagePath,
            'mail_mailer' => (string) $cfg('mail.default', $envVal('MAIL_MAILER')),
            'resend_key' => $envVal('RESEND_API_KEY'),
            'brevo_key' => $envVal('BREVO_SMTP_KEY'),
            'session_driver' => (string) $cfg('session.driver', $envVal('SESSION_DRIVER')),
            'session_files' => (string) $cfg('session.files', ''),
            'session_cookie' => (string) $cfg('session.cookie', ''),
            'cache_store' => (string) $cfg('cache.default', $envVal('CACHE_STORE')),
            'cache_path' => (string) $cfg('cache.stores.file.path', ''),
            'cache_prefix' => (string) $cfg('cache.prefix', $envVal('CACHE_PREFIX')),
            'queue_default' => (string) $cfg('queue.default', $envVal('QUEUE_CONNECTION')),
            'broadcast_default' => (string) ($cfg('broadcasting.default') ?? ($envVal('BROADCAST_CONNECTION') ?: 'null')),
            'reverb_key' => (string) $cfg('broadcasting.connections.reverb.key', $envVal('REVERB_APP_KEY')),
            'e2e_service_identity' => $envVal('E2E_SERVICE_IDENTITY'),
            'fe_e2e_mode' => $envVal('NEXT_PUBLIC_E2E_MODE'),
            'fe_prodlike_build' => $envVal('BKSDA_PRODLIKE_E2E_BUILD'),
            'fe_dist_dir' => $envVal('NEXT_DIST_DIR'),
            'fe_backend_url' => $envVal('NEXT_PUBLIC_BACKEND_URL'),
            'fe_api_url' => $envVal('NEXT_PUBLIC_API_URL'),
            'fe_storage_url' => $envVal('NEXT_PUBLIC_STORAGE_URL'),
            'live_db_name' => null,
            'live_db_user' => null,
            'live_db_identity' => null,
            'pg_is_superuser' => null,
            'pg_can_createdb' => null,
            'pg_can_createrole' => null,
            'pg_can_bypassrls' => null,
            'pg_schema_create' => null,
            'pg_public_usage' => null,
            'pg_public_create' => null,
            'pg_conn_postgres' => null,
            'live_s3_identity' => null,
        ];

        $ctx = array_merge($ctx, $overrides);

        if ($probeLive && $profile !== 'UNIT_SQLITE' && $ctx['db_driver'] === 'pgsql') {
            self::populateLivePgFacts($ctx);
            self::populateLiveRustfsFacts($ctx, $hasApp ? $cfg : null);
        }

        return $ctx;
    }

    /**
     * @param  array<string, mixed>  $ctx
     */
    private static function populateLivePgFacts(array &$ctx): void
    {
        try {
            $row = DB::selectOne("SELECT current_database() AS db, current_user AS usr, shobj_description(d.oid, 'pg_database') AS id FROM pg_database d WHERE d.datname = current_database()");
            if ($row) {
                $ctx['live_db_name'] = (string) $row->db;
                $ctx['live_db_user'] = (string) $row->usr;
                $ctx['live_db_identity'] = (string) ($row->id ?? '');
            }

            $role = DB::selectOne('SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user');
            if ($role) {
                $ctx['pg_is_superuser'] = (bool) $role->rolsuper;
                $ctx['pg_can_createdb'] = (bool) $role->rolcreatedb;
                $ctx['pg_can_createrole'] = (bool) $role->rolcreaterole;
                $ctx['pg_can_bypassrls'] = (bool) $role->rolbypassrls;
            }

            $priv = DB::selectOne("
                SELECT
                    has_schema_privilege(current_user, 'public', 'CREATE') AS schema_create,
                    has_schema_privilege('public', 'public', 'USAGE') AS public_usage,
                    has_schema_privilege('public', 'public', 'CREATE') AS public_create,
                    has_database_privilege(current_user, 'postgres', 'CONNECT') AS conn_postgres
            ");
            if ($priv) {
                $ctx['pg_schema_create'] = (bool) $priv->schema_create;
                $ctx['pg_public_usage'] = (bool) $priv->public_usage;
                $ctx['pg_public_create'] = (bool) $priv->public_create;
                $ctx['pg_conn_postgres'] = (bool) $priv->conn_postgres;
            }
        } catch (\Throwable) {
            // Leave nulls so SG-05/06/07 fail closed.
        }
    }

    /**
     * @param  array<string, mixed>  $ctx
     */
    private static function populateLiveRustfsFacts(array &$ctx, ?callable $cfg): void
    {
        if (! $cfg) {
            return;
        }
        try {
            $secret = (string) $cfg('filesystems.disks.drive.secret', '');
            $client = new S3Client([
                'version' => 'latest',
                'region' => (string) $cfg('filesystems.disks.drive.region', 'us-east-1'),
                'endpoint' => (string) $ctx['drive_endpoint'],
                'use_path_style_endpoint' => true,
                'http' => ['connect_timeout' => 2, 'timeout' => 3],
                'credentials' => [
                    'key' => (string) $ctx['drive_key'],
                    'secret' => $secret,
                ],
            ]);
            $obj = $client->getObject([
                'Bucket' => (string) $ctx['drive_bucket'],
                'Key' => '.e2e-service-identity.json',
            ]);
            $decoded = json_decode((string) $obj['Body'], true);
            $ctx['live_s3_identity'] = is_array($decoded) ? ($decoded['E2E_SERVICE_IDENTITY'] ?? null) : null;
        } catch (\Throwable) {
            $ctx['live_s3_identity'] = null;
        }
    }

    /**
     * @param  array<string, mixed>  $ctx
     * @return list<string>
     */
    private static function findBlockedUrls(array $ctx, bool $isUnit, bool $isProdlike = false): array
    {
        $fields = $isUnit
            ? ['app_url', 'public_app_url', 'frontend_url']
            : [
                'app_url', 'public_app_url', 'frontend_url', 'drive_endpoint',
                'signer_endpoint', 's3_endpoint', 's3_url', 'supabase_endpoint', 'supabase_url',
                'fe_backend_url', 'fe_api_url', 'fe_storage_url',
            ];
        $allowedHosts = $isProdlike
            ? ['127.0.0.1', 'localhost', 'db-prodlike', 'rustfs-prodlike', 'nginx-backend-prodlike', 'reverb-prodlike', 'frontend-prodlike']
            : ['127.0.0.1', 'localhost'];
        $blocked = [];
        foreach ($fields as $key) {
            $val = trim((string) ($ctx[$key] ?? ''));
            if ($val === '') {
                continue;
            }
            if (preg_match(self::BLOCKED_HOST_REGEX, $val) === 1) {
                $blocked[] = "{$key}={$val}";
                continue;
            }
            if (! $isUnit) {
                $host = strtolower((string) parse_url($val, PHP_URL_HOST));
                $port = parse_url($val, PHP_URL_PORT);
                if ($host !== '' && ! in_array($host, $allowedHosts, true)) {
                    $blocked[] = "{$key} (non-allowlisted host={$host})";
                    continue;
                }
                if ($isProdlike && $port !== null && in_array((int) $port, [3000, 3001, 5435, 5445, 5446, 8000, 8001, 8002, 8080, 8081, 9002, 9012, 9022], true)) {
                    $blocked[] = "{$key} (forbidden prodlike port={$port})";
                }
            }
        }

        return $blocked;
    }

    private static function sameOrigin(?string $a, ?string $b): bool
    {
        if (! $a || ! $b) {
            return false;
        }

        return rtrim(strtolower(trim($a)), '/') === rtrim(strtolower(trim($b)), '/');
    }

    private static function matchesE2eStoragePath(string $path, bool $isDr, bool $requireSubpath, bool $isProdlike = false): bool
    {
        $norm = str_replace('\\', '/', $path);
        if ($isDr) {
            return str_contains($norm, $requireSubpath ? '/storage/e2e/dr/' : '/storage/e2e/dr');
        }
        if ($isProdlike) {
            return str_contains($norm, $requireSubpath ? '/storage/prodlike/' : '/storage/prodlike');
        }

        return str_contains($norm, $requireSubpath ? '/storage/e2e/' : '/storage/e2e')
            && ! str_contains($norm, '/storage/e2e/dr');
    }

    /**
     * Muat backend/.env.e2e (atau backend/.env.e2e.dr untuk DISASTER_RECOVERY_E2E) secara eksplisit (fail-closed)
     * dan isolasi LARAVEL_STORAGE_PATH per profil tanpa fallback ke .env development.
     *
     * @return array{env_file: string, storage_path: string, loaded_keys: int, profile: string}
     */
    public static function loadE2eEnvOrFail(string $backendRoot, ?string $profile = null): array
    {
        $resolvedProfile = $profile ?? (string) ($_ENV['E2E_PROFILE'] ?? $_SERVER['E2E_PROFILE'] ?? (getenv('E2E_PROFILE') !== false ? getenv('E2E_PROFILE') : 'INTEGRATION_E2E'));
        if (! in_array($resolvedProfile, self::PROFILES, true) || $resolvedProfile === 'UNIT_SQLITE') {
            throw new \RuntimeException("FAIL-CLOSED: Profil E2E tidak dikenal atau tidak valid untuk environment loader: {$resolvedProfile}");
        }

        $isDr = $resolvedProfile === 'DISASTER_RECOVERY_E2E';
        $isProdlike = $resolvedProfile === 'PRODUCTION_LIKE_E2E';
        $e2eEnvFile = $backendRoot . DIRECTORY_SEPARATOR . match (true) {
            $isDr => '.env.e2e.dr',
            $isProdlike => '.env.prodlike.e2e',
            default => '.env.e2e',
        };
        $e2eStoragePath = match (true) {
            $isDr => $backendRoot . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'e2e' . DIRECTORY_SEPARATOR . 'dr',
            $isProdlike => $backendRoot . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'prodlike',
            default => $backendRoot . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'e2e',
        };
        $cachedConfig = $backendRoot . DIRECTORY_SEPARATOR . 'bootstrap' . DIRECTORY_SEPARATOR . 'cache' . DIRECTORY_SEPARATOR . 'config.php';

        if (! is_file($e2eEnvFile)) {
            throw new \RuntimeException("FAIL-CLOSED: {$e2eEnvFile} tidak ditemukan. Dilarang fallback ke .env development.");
        }

        if (! $isProdlike && is_file($cachedConfig)) {
            throw new \RuntimeException('FAIL-CLOSED: Stale bootstrap/cache/config.php terdeteksi. Hentikan proses agar config dev tidak terbaca.');
        }

        foreach ([
            'APP_ENV', 'APP_KEY', 'APP_DEBUG', 'APP_URL', 'PUBLIC_APP_URL', 'FRONTEND_URL',
            'DB_CONNECTION', 'DB_HOST', 'DB_PORT', 'DB_DATABASE', 'DB_USERNAME', 'DB_PASSWORD',
            'DRIVE_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_BUCKET',
            'AWS_ENDPOINT', 'STORAGE_PUBLIC_ENDPOINT', 'AWS_URL', 'MAIL_MAILER',
            'RESEND_API_KEY', 'BREVO_SMTP_KEY', 'BROADCAST_CONNECTION', 'CACHE_STORE',
            'CACHE_PREFIX', 'SESSION_DRIVER', 'SESSION_COOKIE', 'QUEUE_CONNECTION', 'DB_QUEUE',
            'REVERB_APP_KEY', 'REVERB_APP_SECRET', 'REVERB_APP_ID',
            'SUPABASE_ENDPOINT', 'SUPABASE_BUCKET', 'SUPABASE_URL',
            'CORS_ALLOW_PRIVATE_NETWORK', 'E2E_SERVICE_IDENTITY', 'E2E_PROFILE', 'E2E_EXPECTED_DB_IDENTITY',
            'DRIVE_PUBLIC_SHARE', 'TWO_FACTOR_ENFORCE',
        ] as $clearKey) {
            putenv($clearKey);
            unset($_ENV[$clearKey], $_SERVER[$clearKey]);
        }

        $loaded = 0;
        $lines = file($e2eEnvFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
        foreach ($lines as $rawLine) {
            $line = trim($rawLine);
            if ($line === '' || str_starts_with($line, '#') || ! str_contains($line, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $line, 2);
            $key = trim($k);
            if ($key === '') {
                continue;
            }
            $val = trim($v, " \t\n\r\0\x0B\"'");
            putenv("{$key}={$val}");
            $_ENV[$key] = $val;
            $_SERVER[$key] = $val;
            $loaded++;
        }

        foreach ([
            '', 'app/private', 'app/public', 'framework/cache/data',
            'framework/sessions', 'framework/views', 'logs', 'locks', 'runs', 'backups', 'uploads',
        ] as $rel) {
            $dir = $rel === '' ? $e2eStoragePath : $e2eStoragePath . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
            if (! is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
        }

        putenv("LARAVEL_STORAGE_PATH={$e2eStoragePath}");
        $_ENV['LARAVEL_STORAGE_PATH'] = $e2eStoragePath;
        $_SERVER['LARAVEL_STORAGE_PATH'] = $e2eStoragePath;

        putenv("E2E_PROFILE={$resolvedProfile}");
        $_ENV['E2E_PROFILE'] = $resolvedProfile;
        $_SERVER['E2E_PROFILE'] = $resolvedProfile;

        $expectedServiceId = $isDr ? 'bksda-drive-e2e-dr-v1' : ($isProdlike ? 'bksda-drive-stage7-prodlike-v1' : 'bksda-drive-e2e-v1');
        $expectedDbPort = $isDr ? ['5446'] : ($isProdlike ? ['5447', '5432'] : ['5445']);
        $expectedDbName = $isDr ? 'bksda_superapp_e2e_dr' : ($isProdlike ? 'bksda_superapp_prodlike' : 'bksda_superapp_e2e');
        $expectedDbUser = $isDr ? 'bksda_e2e_dr' : ($isProdlike ? 'bksda_prodlike' : 'bksda_e2e');
        $expectedBucket = $isDr ? 'bksda-drive-e2e-dr' : ($isProdlike ? 'bksda-drive-prodlike' : 'bksda-drive-e2e');
        $expectedLegacyBucket = $isDr ? 'bksda-e2e-legacy-dr' : ($isProdlike ? 'bksda-prodlike-legacy' : 'bksda-e2e-legacy');
        $allowedEnvs = $isProdlike ? ['production', 'e2e'] : ['e2e'];

        if (
            ! in_array($_ENV['APP_ENV'] ?? '', $allowedEnvs, true)
            || ($_ENV['E2E_SERVICE_IDENTITY'] ?? '') !== $expectedServiceId
            || ! in_array((string) ($_ENV['DB_PORT'] ?? ''), $expectedDbPort, true)
            || ($_ENV['DB_DATABASE'] ?? '') !== $expectedDbName
            || ($_ENV['DB_USERNAME'] ?? '') !== $expectedDbUser
            || ($_ENV['DRIVE_BUCKET'] ?? '') !== $expectedBucket
            || ($_ENV['AWS_BUCKET'] ?? '') !== $expectedLegacyBucket
        ) {
            throw new \RuntimeException("FAIL-CLOSED: {$e2eEnvFile} tidak sesuai kontrak profil {$resolvedProfile}.");
        }

        return [
            'env_file' => $e2eEnvFile,
            'storage_path' => $e2eStoragePath,
            'loaded_keys' => $loaded,
            'profile' => $resolvedProfile,
        ];
    }
}
