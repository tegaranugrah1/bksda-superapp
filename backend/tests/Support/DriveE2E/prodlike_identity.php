<?php

declare(strict_types=1);

$backendRoot = '/var/www';
require $backendRoot . '/vendor/autoload.php';
$app = require $backendRoot . '/bootstrap/app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

require_once $backendRoot . '/tests/Support/DriveE2E/E2eSafetyGuard.php';

try {
    $guard = \Tests\Support\DriveE2E\E2eSafetyGuard::evaluate('PRODUCTION_LIKE_E2E', [], true);
    $passed = (bool) ($guard['passed'] ?? false);
    http_response_code($passed ? 200 : 500);
    header('Content-Type: application/json');
    header('X-Bksda-E2e-Service: ' . (string) ($_ENV['E2E_SERVICE_IDENTITY'] ?? 'bksda-drive-stage7-prodlike-v1'));
    $exts = get_loaded_extensions();
    sort($exts);
    $opcacheStatus = function_exists('opcache_get_status') ? @opcache_get_status(false) : false;

    echo json_encode([
        'profile' => 'PRODUCTION_LIKE_E2E',
        'guard_passed' => $passed,
        'failed_count' => (int) ($guard['failed_count'] ?? -1),
        'app_env' => app()->environment(),
        'db_database' => config('database.connections.' . config('database.default') . '.database'),
        'db_port' => (int) config('database.connections.' . config('database.default') . '.port'),
        'drive_bucket' => config('filesystems.disks.drive.bucket'),
        'cache_store' => config('cache.default'),
        'session_driver' => config('session.driver'),
        'queue_default' => config('queue.default'),
        'broadcast_default' => config('broadcasting.default'),
        'php_version' => PHP_VERSION,
        'worker_pid' => getmypid(),
        'memory_limit' => ini_get('memory_limit'),
        'memory_usage_bytes' => memory_get_usage(true),
        'memory_peak_bytes' => memory_get_peak_usage(true),
        'opcache_enabled' => is_array($opcacheStatus) && ! empty($opcacheStatus['opcache_enabled']),
        'php_extensions' => $exts,
        'manifest_hmac_key_present_in_runtime' => getenv('DRIVE_DR_MANIFEST_HMAC_KEY') !== false && getenv('DRIVE_DR_MANIFEST_HMAC_KEY') !== '',
        'cutoff_key_present_in_runtime' => getenv('DRIVE_DR_CUTOFF_SIGNING_KEY') !== false && getenv('DRIVE_DR_CUTOFF_SIGNING_KEY') !== '',
        'failed_checks' => array_values(array_filter(
            (array) ($guard['checks'] ?? []),
            static fn (array $c): bool => ($c['status'] ?? '') !== 'PASS'
        )),
    ], JSON_UNESCAPED_SLASHES);
} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'profile' => 'PRODUCTION_LIKE_E2E',
        'guard_passed' => false,
        'error' => $e->getMessage(),
    ], JSON_UNESCAPED_SLASHES);
}
