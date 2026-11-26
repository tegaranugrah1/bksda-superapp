<?php

/**
 * Router HTTP khusus server Laravel E2E (127.0.0.1:8001).
 * Fail-closed: wajib memuat backend/.env.e2e dan LARAVEL_STORAGE_PATH terisolasi sebelum boot app.
 */

$backendRoot = dirname(__DIR__, 3);
$publicDir = $backendRoot . DIRECTORY_SEPARATOR . 'public';

require_once __DIR__ . DIRECTORY_SEPARATOR . 'E2eSafetyGuard.php';

// Capture allowlisted process-scoped E2E toggles before loadE2eEnvOrFail resets host env vars.
$capturedE2eOverrides = [];
foreach ([
    'E2E_OVERRIDE_TWO_FACTOR_ENFORCE' => 'TWO_FACTOR_ENFORCE',
    'E2E_OVERRIDE_DRIVE_PUBLIC_SHARE' => 'DRIVE_PUBLIC_SHARE',
] as $overrideEnv => $targetEnv) {
    $rawVal = $_ENV[$overrideEnv] ?? $_SERVER[$overrideEnv] ?? getenv($overrideEnv);
    if ($rawVal === 'true' || $rawVal === 'false') {
        $capturedE2eOverrides[$targetEnv] = $rawVal;
    }
}

try {
    \Tests\Support\DriveE2E\E2eSafetyGuard::loadE2eEnvOrFail($backendRoot, 'INTEGRATION_E2E');
} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => 'blocked',
        'error' => $e->getMessage(),
    ]);
    exit(1);
}

foreach ($capturedE2eOverrides as $targetEnv => $val) {
    putenv("{$targetEnv}={$val}");
    $_ENV[$targetEnv] = $val;
    $_SERVER[$targetEnv] = $val;
}

$env = static fn (string $k): string => (string) ($_ENV[$k] ?? $_SERVER[$k] ?? '');
$unsafe = ($_ENV['DB_DATABASE'] ?? '') !== 'bksda_superapp_e2e'
    || ($_ENV['DB_PORT'] ?? '') !== '5445'
    || ($_ENV['DB_USERNAME'] ?? '') !== 'bksda_e2e'
    || ($_ENV['DRIVE_BUCKET'] ?? '') !== 'bksda-drive-e2e'
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':5435')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':5446')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':9002')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':9022')
    || str_contains($env('APP_URL'), ':8002')
    || preg_match('/(bksdakaltim\.|supabase\.co)/i', $env('APP_URL') . '|' . $env('FRONTEND_URL') . '|' . $env('AWS_ENDPOINT')) === 1;

if ($unsafe) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => 'blocked',
        'error' => 'FAIL-CLOSED: Runtime router mendeteksi konfigurasi non-E2E.',
    ]);
    exit(1);
}

header_register_callback(static function (): void {
    header('X-Bksda-E2e-Service: bksda-drive-e2e-v1');
});

$uri = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));

if ($uri === '/__e2e_identity') {
    require_once $backendRoot . DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR . 'autoload.php';
    $app = require $backendRoot . DIRECTORY_SEPARATOR . 'bootstrap' . DIRECTORY_SEPARATOR . 'app.php';
    $kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
    $kernel->bootstrap();
    \Tests\Support\DriveE2E\E2eSafetyGuard::installOutboundAllowlistGuard();

    $report = \Tests\Support\DriveE2E\E2eSafetyGuard::evaluate('INTEGRATION_E2E', [], true);
    http_response_code($report['passed'] ? 200 : 500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => $report['passed'] ? 'ok' : 'blocked',
        'service_identity' => $env('E2E_SERVICE_IDENTITY'),
        'header' => 'X-Bksda-E2e-Service',
        'app_env' => app()->environment(),
        'db_database' => config('database.connections.pgsql.database'),
        'db_port' => (int) config('database.connections.pgsql.port'),
        'db_username' => config('database.connections.pgsql.username'),
        'drive_bucket' => config('filesystems.disks.drive.bucket'),
        'drive_endpoint' => config('filesystems.disks.drive.endpoint'),
        'signer_endpoint' => config('filesystems.disks.drive_signer.endpoint'),
        'storage_path' => app()->storagePath(),
        'two_factor_enforce' => (bool) config('auth.two_factor_enforce', false),
        'drive_public_share_enabled' => (bool) config('filesystems.drive_public_share_enabled', true),
        'guard_passed' => $report['passed'],
        'failed_count' => $report['failed_count'],
    ]);
    exit(0);
}

// Hindari public/storage symlink agar request /storage/* tidak membaca storage/app/public dev.
if ($uri !== '/' && ! str_starts_with($uri, '/storage/') && ! str_contains($uri, '..')) {
    $candidate = $publicDir . str_replace('/', DIRECTORY_SEPARATOR, $uri);
    $realPublic = realpath($publicDir);
    $realCandidate = realpath($candidate);
    if ($realPublic !== false && $realCandidate !== false && str_starts_with($realCandidate, $realPublic . DIRECTORY_SEPARATOR) && is_file($realCandidate)) {
        return false;
    }
}

require_once $backendRoot . DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR . 'autoload.php';
$app = require_once $backendRoot . DIRECTORY_SEPARATOR . 'bootstrap' . DIRECTORY_SEPARATOR . 'app.php';
$app->booted(static function (): void {
    \Tests\Support\DriveE2E\E2eSafetyGuard::installOutboundAllowlistGuard();
});
$app->handleRequest(\Illuminate\Http\Request::capture());
