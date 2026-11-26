<?php

/**
 * Router HTTP khusus server Laravel E2E Disaster Recovery (127.0.0.1:8002).
 * Fail-closed: wajib memuat backend/.env.e2e.dr dan storage/e2e/dr terisolasi,
 * serta menolak keras setiap konfigurasi Primary (:5445/:9012/:8001), Dev, atau Prod.
 */

$backendRoot = dirname(__DIR__, 3);
$publicDir = $backendRoot . DIRECTORY_SEPARATOR . 'public';

require_once __DIR__ . DIRECTORY_SEPARATOR . 'E2eSafetyGuard.php';

try {
    \Tests\Support\DriveE2E\E2eSafetyGuard::loadE2eEnvOrFail($backendRoot, 'DISASTER_RECOVERY_E2E');
} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => 'blocked',
        'error' => $e->getMessage(),
    ]);
    exit(1);
}

$env = static fn (string $k): string => (string) ($_ENV[$k] ?? $_SERVER[$k] ?? '');
$unsafe = ($_ENV['DB_DATABASE'] ?? '') !== 'bksda_superapp_e2e_dr'
    || ($_ENV['DB_PORT'] ?? '') !== '5446'
    || ($_ENV['DB_USERNAME'] ?? '') !== 'bksda_e2e_dr'
    || ($_ENV['DRIVE_BUCKET'] ?? '') !== 'bksda-drive-e2e-dr'
    || ($_ENV['AWS_BUCKET'] ?? '') !== 'bksda-e2e-legacy-dr'
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':5435')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':5445')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':9002')
    || str_contains($env('APP_URL') . '|' . $env('AWS_ENDPOINT') . '|' . $env('STORAGE_PUBLIC_ENDPOINT'), ':9012')
    || str_contains($env('APP_URL'), ':8001')
    || preg_match('/(bksdakaltim\.|supabase\.co)/i', $env('APP_URL') . '|' . $env('FRONTEND_URL') . '|' . $env('AWS_ENDPOINT')) === 1;

if ($unsafe) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => 'blocked',
        'error' => 'FAIL-CLOSED: Runtime router DR mendeteksi konfigurasi non-DR atau kebocoran Primary/Dev.',
    ]);
    exit(1);
}

header_register_callback(static function (): void {
    header('X-Bksda-E2e-Service: bksda-drive-e2e-dr-v1');
});

$uri = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));

if ($uri === '/__e2e_identity') {
    require_once $backendRoot . DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR . 'autoload.php';
    $app = require $backendRoot . DIRECTORY_SEPARATOR . 'bootstrap' . DIRECTORY_SEPARATOR . 'app.php';
    $kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
    $kernel->bootstrap();
    \Tests\Support\DriveE2E\E2eSafetyGuard::installOutboundAllowlistGuard('DISASTER_RECOVERY_E2E');

    $report = \Tests\Support\DriveE2E\E2eSafetyGuard::evaluate('DISASTER_RECOVERY_E2E', [], true);
    http_response_code($report['passed'] ? 200 : 500);
    header('Content-Type: application/json');
    echo json_encode([
        'status' => $report['passed'] ? 'ok' : 'blocked',
        'profile' => 'DISASTER_RECOVERY_E2E',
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
        'guard_passed' => $report['passed'],
        'failed_count' => $report['failed_count'],
    ]);
    exit(0);
}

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
    \Tests\Support\DriveE2E\E2eSafetyGuard::installOutboundAllowlistGuard('DISASTER_RECOVERY_E2E');
});
$app->handleRequest(\Illuminate\Http\Request::capture());
