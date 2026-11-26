<?php

/**
 * Pre-bootstrap launcher & PHPUnit Layer-2 E2E entrypoint.
 * Memuat backend/.env.e2e secara eksplisit (tanpa fallback ke .env dev), mengisolasi
 * storage ke backend/storage/e2e, lalu menjalankan E2eSafetyGuard sebelum test berjalan.
 */

$backendRoot = dirname(__DIR__, 3);

require_once __DIR__ . DIRECTORY_SEPARATOR . 'E2eSafetyGuard.php';
\Tests\Support\DriveE2E\E2eSafetyGuard::loadE2eEnvOrFail($backendRoot);

require $backendRoot . DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR . 'autoload.php';

$app = require $backendRoot . DIRECTORY_SEPARATOR . 'bootstrap' . DIRECTORY_SEPARATOR . 'app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

$profile = $_ENV['E2E_PROFILE'] ?? 'INTEGRATION_E2E';
\Tests\Support\DriveE2E\E2eSafetyGuard::enforceOrFail((string) $profile, [], true);

if (class_exists(\PHPUnit\TextUI\Application::class, false)) {
    \Illuminate\Foundation\Bootstrap\HandleExceptions::flushState();
    $app->flush();
    unset($kernel, $app);
}
