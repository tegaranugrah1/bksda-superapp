<?php

declare(strict_types=1);

/**
 * Workstream 5-A Preflight:
 * 1. Revalidasi E2eSafetyGuard untuk INTEGRATION_E2E, PERFORMANCE_E2E, BROWSER_E2E, DISASTER_RECOVERY_E2E.
 * 2. Verifikasi endpoint /__e2e_identity pada DR router (:8002) & Primary router (:8001).
 * 3. Audit runtime concurrency empiris: `php -S` serial vs multi-subprocess PHP overlap PostgreSQL.
 * 4. Host resource baseline (RAM, CPU, Disk, Docker stats, PG limits).
 */

$backendRoot = str_replace('\\', '/', realpath(dirname(__DIR__, 4)) ?: '');
$repoRoot = str_replace('\\', '/', dirname($backendRoot));

require_once $backendRoot . '/tests/Support/DriveE2E/E2eSafetyGuard.php';
require $backendRoot . '/vendor/autoload.php';

$safeEnv = static function (): array {
    $keep = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT', 'COMSPEC'];
    $out = [];
    foreach ($keep as $k) {
        $v = getenv($k);
        if ($v !== false && $v !== '') {
            $out[$k] = $v;
        }
    }

    return $out;
};

$loadFeEnv = static function () use ($repoRoot): array {
    $feEnvFile = $repoRoot . '/frontend/.env.e2e.local';
    $out = [];
    foreach (file($feEnvFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
        $t = trim($line);
        if ($t === '' || str_starts_with($t, '#') || ! str_contains($t, '=')) {
            continue;
        }
        [$k, $v] = explode('=', $t, 2);
        $out[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
    }

    return $out;
};

$evalProfileInSubprocess = static function (string $profile, array $extraEnv = []) use ($backendRoot, $safeEnv): array {
    $code = <<<PHP
<?php
require '{$backendRoot}/tests/Support/DriveE2E/E2eSafetyGuard.php';
\\Tests\\Support\\DriveE2E\\E2eSafetyGuard::loadE2eEnvOrFail('{$backendRoot}', '{$profile}' === 'DISASTER_RECOVERY_E2E' ? 'DISASTER_RECOVERY_E2E' : 'INTEGRATION_E2E');
require '{$backendRoot}/vendor/autoload.php';
\$app = require '{$backendRoot}/bootstrap/app.php';
\$app->make(\\Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();
\$report = \\Tests\\Support\\DriveE2E\\E2eSafetyGuard::enforceOrFail('{$profile}', [], true);
echo json_encode(\$report);
PHP;
    $env = array_merge($safeEnv(), $extraEnv, ['E2E_PROFILE' => $profile]);
    $proc = proc_open([PHP_BINARY, '-d', 'variables_order=EGPCS'], [
        0 => ['pipe', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ], $pipes, $backendRoot, $env);
    fwrite($pipes[0], $code);
    fclose($pipes[0]);
    $stdout = stream_get_contents($pipes[1]);
    $stderr = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $exit = proc_close($proc);
    $decoded = json_decode(trim((string) $stdout), true);

    return [
        'profile' => $profile,
        'exit_code' => $exit,
        'passed' => is_array($decoded) ? (bool) ($decoded['passed'] ?? false) : false,
        'failed_count' => is_array($decoded) ? (int) ($decoded['failed_count'] ?? -1) : -1,
        'total_checks' => is_array($decoded) ? count($decoded['checks'] ?? []) : 0,
        'stderr' => trim((string) $stderr),
    ];
};

$feEnv = $loadFeEnv();
$guardResults = [
    'INTEGRATION_E2E' => $evalProfileInSubprocess('INTEGRATION_E2E'),
    'PERFORMANCE_E2E' => $evalProfileInSubprocess('PERFORMANCE_E2E', $feEnv),
    'BROWSER_E2E' => $evalProfileInSubprocess('BROWSER_E2E', $feEnv),
    'DISASTER_RECOVERY_E2E' => $evalProfileInSubprocess('DISASTER_RECOVERY_E2E'),
];

// Verify live DR router (:8002) identity
$drProc = proc_open(
    [PHP_BINARY, '-d', 'variables_order=EGPCS', '-S', '127.0.0.1:8002', '-t', 'public', 'tests/Support/DriveE2E/e2e-dr-server-router.php'],
    [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
    $drPipes,
    $backendRoot,
    $safeEnv()
);
fclose($drPipes[0]);
$http = new \GuzzleHttp\Client(['http_errors' => false, 'timeout' => 5]);
$drIdentity = null;
for ($i = 0; $i < 40; $i++) {
    try {
        $res = $http->get('http://127.0.0.1:8002/__e2e_identity');
        if ($res->getStatusCode() === 200) {
            $drIdentity = [
                'http_status' => $res->getStatusCode(),
                'service_header' => $res->getHeaderLine('X-Bksda-E2e-Service'),
                'body' => json_decode((string) $res->getBody(), true),
            ];
            break;
        }
    } catch (\Throwable) {
        usleep(150000);
    }
}
$drPid = proc_get_status($drProc)['pid'] ?? 0;
if ($drPid > 0 && DIRECTORY_SEPARATOR === '\\') {
    exec("taskkill /T /F /PID {$drPid} >NUL 2>&1");
}
@proc_close($drProc);

// Empirical runtime concurrency check on Primary (:8001) vs multi-subprocess PHP on PG (:5445)
$priProc = proc_open(
    [PHP_BINARY, '-d', 'variables_order=EGPCS', '-S', '127.0.0.1:8001', '-t', 'public', 'tests/Support/DriveE2E/e2e-server-router.php'],
    [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
    $priPipes,
    $backendRoot,
    $safeEnv()
);
fclose($priPipes[0]);

$priIdentity = null;
for ($i = 0; $i < 40; $i++) {
    try {
        $res = $http->get('http://127.0.0.1:8001/__e2e_identity');
        if ($res->getStatusCode() === 200) {
            $priIdentity = [
                'http_status' => $res->getStatusCode(),
                'service_header' => $res->getHeaderLine('X-Bksda-E2e-Service'),
                'body' => json_decode((string) $res->getBody(), true),
            ];
            break;
        }
    } catch (\Throwable) {
        usleep(150000);
    }
}

// Spawn 2 concurrent requests to /api/health on :8001 to measure php -S serial behavior
$multiClient = new \GuzzleHttp\Client(['http_errors' => false, 'timeout' => 10]);
$tStartHttp = microtime(true);
$promises = [
    'r1' => $multiClient->getAsync('http://127.0.0.1:8001/api/health'),
    'r2' => $multiClient->getAsync('http://127.0.0.1:8001/api/health'),
];
$httpResponses = \GuzzleHttp\Promise\Utils::unwrap($promises);
$httpElapsedMs = round((microtime(true) - $tStartHttp) * 1000, 2);

$priPid = proc_get_status($priProc)['pid'] ?? 0;
if ($priPid > 0 && DIRECTORY_SEPARATOR === '\\') {
    exec("taskkill /T /F /PID {$priPid} >NUL 2>&1");
}
@proc_close($priProc);

// Multi-subprocess PHP barrier test against PG :5445 (proving genuine overlapping DB sessions)
$barrierFile = $backendRoot . '/storage/e2e/locks/preflight_barrier_' . bin2hex(random_bytes(3)) . '.flag';
$workerCode = static function (int $idx) use ($backendRoot, $barrierFile): string {
    return <<<PHP
<?php
require '{$backendRoot}/tests/Support/DriveE2E/E2eSafetyGuard.php';
\\Tests\\Support\\DriveE2E\\E2eSafetyGuard::loadE2eEnvOrFail('{$backendRoot}', 'INTEGRATION_E2E');
require '{$backendRoot}/vendor/autoload.php';
\$app = require '{$backendRoot}/bootstrap/app.php';
\$app->make(\\Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();
while (!is_file('{$barrierFile}')) { usleep(5000); }
\$db = \\Illuminate\\Support\\Facades\\DB::connection('pgsql');
\$db->beginTransaction();
\$start = microtime(true);
\$meta = \$db->selectOne('SELECT pg_backend_pid() AS pg_pid, txid_current() AS txid');
\$db->select('SELECT pg_sleep(0.25)');
\$end = microtime(true);
\$db->commit();
echo json_encode([
    'worker' => {$idx},
    'php_pid' => getmypid(),
    'pg_pid' => (int) \$meta->pg_pid,
    'txid' => (string) \$meta->txid,
    'start_ts' => \$start,
    'end_ts' => \$end,
]);
PHP;
};

$subProcs = [];
$subPipes = [];
for ($w = 1; $w <= 2; $w++) {
    $subProcs[$w] = proc_open([PHP_BINARY, '-d', 'variables_order=EGPCS'], [
        0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w'],
    ], $subPipes[$w], $backendRoot, $safeEnv());
    fwrite($subPipes[$w][0], $workerCode($w));
    fclose($subPipes[$w][0]);
}
usleep(350000); // wait both booted before releasing barrier
$tOverlapStart = microtime(true);
file_put_contents($barrierFile, 'GO');
$subResults = [];
for ($w = 1; $w <= 2; $w++) {
    $out = stream_get_contents($subPipes[$w][1]);
    fclose($subPipes[$w][1]);
    fclose($subPipes[$w][2]);
    proc_close($subProcs[$w]);
    $subResults[$w] = json_decode(trim((string) $out), true);
}
$overlapWallMs = round((microtime(true) - $tOverlapStart) * 1000, 2);
@unlink($barrierFile);

$pgPidsDistinct = isset($subResults[1]['pg_pid'], $subResults[2]['pg_pid'])
    && $subResults[1]['pg_pid'] !== $subResults[2]['pg_pid'];
$txOverlap = isset($subResults[1]['start_ts'], $subResults[1]['end_ts'], $subResults[2]['start_ts'], $subResults[2]['end_ts'])
    && max($subResults[1]['start_ts'], $subResults[2]['start_ts']) < min($subResults[1]['end_ts'], $subResults[2]['end_ts']);

// Host & Docker & PG metrics
$osInfo = trim((string) shell_exec('powershell -NoProfile -Command "$os = Get-CimInstance Win32_OperatingSystem; $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum; $e = Get-PSDrive E; $c = Get-PSDrive C; [PSCustomObject]@{ram_total_gb=[math]::Round($os.TotalVisibleMemorySize/1MB,2); ram_free_gb=[math]::Round($os.FreePhysicalMemory/1MB,2); logical_cpus=$cpu; disk_e_free_gb=[math]::Round($e.Free/1GB,2); disk_c_free_gb=[math]::Round($c.Free/1GB,2)} | ConvertTo-Json -Compress"'));
$dockerStats = trim((string) shell_exec('docker stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}" bksda-e2e-db bksda-e2e-rustfs bksda-e2e-db-dr bksda-e2e-rustfs-dr'));
$pgLimits = trim((string) shell_exec('docker exec bksda-e2e-db psql -U bksda_e2e -d bksda_superapp_e2e -tAc "SELECT name || \'=\' || setting FROM pg_settings WHERE name IN (\'max_connections\',\'shared_buffers\',\'work_mem\');"'));
$pgWaitingLocks = (int) trim((string) shell_exec('docker exec bksda-e2e-db psql -U bksda_e2e -d bksda_superapp_e2e -tAc "SELECT COUNT(*) FROM pg_locks WHERE NOT granted;"'));
$gitSha = trim((string) shell_exec('git -C ' . escapeshellarg($repoRoot) . ' rev-parse HEAD 2>NUL'));
$gitDirty = trim((string) shell_exec('git -C ' . escapeshellarg($repoRoot) . ' status --porcelain 2>NUL')) !== '';
$phpExts = get_loaded_extensions();
sort($phpExts);

$report = [
    'captured_at' => gmdate('c'),
    'git_sha' => $gitSha !== '' ? $gitSha : null,
    'git_dirty' => $gitDirty,
    'php_modules' => $phpExts,
    'php_memory_peak_bytes' => memory_get_peak_usage(true),
    'pg_locks_waiting' => $pgWaitingLocks,
    'safety_guards' => $guardResults,
    'primary_identity' => $priIdentity,
    'dr_identity' => $drIdentity,
    'runtime_concurrency_audit' => [
        'http_runtime' => 'PHP ' . PHP_VERSION . ' Windows built-in server (single worker serial)',
        'http_2_async_health_ms' => $httpElapsedMs,
        'http_status_codes' => [$httpResponses['r1']->getStatusCode(), $httpResponses['r2']->getStatusCode()],
        'multi_subprocess_pg_overlap' => [
            'pg_pids_distinct' => $pgPidsDistinct,
            'transactions_actually_overlapped' => $txOverlap,
            'wall_ms_for_two_250ms_sleeps' => $overlapWallMs,
            'workers' => $subResults,
        ],
    ],
    'host_baseline' => json_decode($osInfo, true),
    'docker_stats' => array_values(array_filter(explode("\n", str_replace("\r", '', $dockerStats)))),
    'pg_settings' => array_values(array_filter(explode("\n", str_replace("\r", '', $pgLimits)))),
];

$envEvidenceDir = trim((string) (getenv('STAGE7_EVIDENCE_DIR') ?: ''));
$outDir = $envEvidenceDir !== ''
    ? rtrim(str_replace('\\', '/', $envEvidenceDir), '/') . '/stage5-evidence'
    : $backendRoot . '/storage/e2e/runs/stage5-evidence';
if (! is_dir($outDir)) {
    mkdir($outDir, 0775, true);
}
$outFile = $outDir . '/stage5-preflight.json';
file_put_contents($outFile . '.tmp', json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
rename($outFile . '.tmp', $outFile);

echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
