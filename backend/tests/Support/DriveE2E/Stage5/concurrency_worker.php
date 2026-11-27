<?php

declare(strict_types=1);

/**
 * Independent PHP subprocess worker for Stage 5 real concurrency & fault injection.
 * Boots real Laravel E2E runtime, opens an independent PostgreSQL connection,
 * synchronizes on a barrier file, and invokes actual HTTP Kernel / Artisan / Job classes.
 */

$backendRoot = str_replace('\\', '/', realpath(dirname(__DIR__, 4)) ?: '');
if ($backendRoot === '') {
    fwrite(STDERR, "Failed to resolve backendRoot\n");
    exit(2);
}

$inputJson = '';
$inputFile = getenv('E2E_WORKER_INPUT_FILE');
if (is_string($inputFile) && $inputFile !== '' && is_file($inputFile)) {
    $inputJson = (string) file_get_contents($inputFile);
} else {
    $inputJson = (string) stream_get_contents(STDIN);
}

$spec = json_decode($inputJson, true);
if (! is_array($spec)) {
    fwrite(STDERR, "Invalid worker JSON spec\n");
    exit(2);
}

$profile = (string) ($spec['profile'] ?? 'INTEGRATION_E2E');
require_once $backendRoot . '/tests/Support/DriveE2E/E2eSafetyGuard.php';
\Tests\Support\DriveE2E\E2eSafetyGuard::loadE2eEnvOrFail($backendRoot, $profile);

if (! empty($spec['env_overrides']) && is_array($spec['env_overrides'])) {
    $allowedOverrides = [
        'DRIVE_PUBLIC_SHARE',
        'TWO_FACTOR_ENFORCE',
        'DRIVE_DR_RECOVERY_MODE',
        'DRIVE_REQUIRE_RECOVERY_STATE_FILE',
        'DRIVE_DR_MANIFEST_HMAC_KEY',
        'DRIVE_DR_RECOVERY_STATE_PATH',
        'DRIVE_DR_JOURNAL_SIGNING_KEY',
        'DRIVE_DR_CUTOFF_SIGNING_KEY',
    ];
    foreach ($spec['env_overrides'] as $k => $v) {
        if (in_array($k, $allowedOverrides, true)) {
            $sv = (string) $v;
            putenv("{$k}={$sv}");
            $_ENV[$k] = $sv;
            $_SERVER[$k] = $sv;
        }
    }
}

require $backendRoot . '/vendor/autoload.php';
$app = require $backendRoot . '/bootstrap/app.php';
$consoleKernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$consoleKernel->bootstrap();

\Tests\Support\DriveE2E\E2eSafetyGuard::enforceOrFail($profile, [], true);
\Tests\Support\DriveE2E\E2eSafetyGuard::installOutboundAllowlistGuard($profile);
if (! isset($spec['env_overrides']['TWO_FACTOR_ENFORCE'])) {
    config(['auth.two_factor_enforce' => false]);
}

$db = \Illuminate\Support\Facades\DB::connection('pgsql');
$pgPid = (int) ($db->selectOne('SELECT pg_backend_pid() AS pid')->pid ?? 0);

$readyFile = isset($spec['ready_file']) ? (string) $spec['ready_file'] : '';
if ($readyFile !== '') {
    file_put_contents($readyFile, json_encode(['php_pid' => getmypid(), 'pg_pid' => $pgPid]), LOCK_EX);
}

$barrierFile = isset($spec['barrier_file']) ? (string) $spec['barrier_file'] : '';
if ($barrierFile !== '') {
    $deadline = microtime(true) + 25.0;
    clearstatcache(true, $barrierFile);
    while (! is_file($barrierFile)) {
        if (microtime(true) > $deadline) {
            fwrite(STDERR, "Barrier timeout waiting for {$barrierFile}\n");
            exit(3);
        }
        usleep(500);
        clearstatcache(true, $barrierFile);
    }
}

if (! empty($spec['delay_before_ms'])) {
    usleep((int) $spec['delay_before_ms'] * 1000);
}

$action = (string) ($spec['action'] ?? 'http');
if (! empty($spec['dr_journal_local_root'])) {
    config([
        'filesystems.disks.dr_journal_e2e' => [
            'driver' => 'local',
            'root' => (string) $spec['dr_journal_local_root'],
            'throw' => false,
        ],
    ]);
}
$startTs = microtime(true);
$status = null;
$body = null;
$exception = null;
$extra = [];

try {
    if ($action === 'http') {
        $method = strtoupper((string) ($spec['method'] ?? 'GET'));
        $uri = (string) ($spec['uri'] ?? '/api/health');
        $payload = is_array($spec['payload'] ?? null) ? $spec['payload'] : [];
        $token = isset($spec['token']) ? (string) $spec['token'] : '';
        $ip = isset($spec['ip']) ? (string) $spec['ip'] : '127.0.0.1';

        $files = [];
        if (! empty($spec['files']) && is_array($spec['files'])) {
            foreach ($spec['files'] as $field => $fInfo) {
                if (is_array($fInfo) && ! empty($fInfo['path']) && is_file((string) $fInfo['path'])) {
                    $files[$field] = new \Illuminate\Http\UploadedFile(
                        (string) $fInfo['path'],
                        (string) ($fInfo['name'] ?? basename((string) $fInfo['path'])),
                        (string) ($fInfo['mime'] ?? 'application/octet-stream'),
                        null,
                        true
                    );
                }
            }
        }

        $server = [
            'REMOTE_ADDR' => $ip,
            'HTTP_ACCEPT' => 'application/json',
        ];
        if ($token !== '') {
            $server['HTTP_AUTHORIZATION'] = 'Bearer ' . $token;
        }

        $rawContent = null;
        $params = $payload;
        if ($files === [] && in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
            $server['CONTENT_TYPE'] = 'application/json';
            $rawContent = (string) json_encode($payload);
            $params = [];
        }

        $httpKernel = $app->make(\Illuminate\Contracts\Http\Kernel::class);
        $request = \Illuminate\Http\Request::create($uri, $method, $params, [], $files, $server, $rawContent);
        $response = $httpKernel->handle($request);
        $status = $response->getStatusCode();
        $rawResp = (string) $response->getContent();
        $decodedResp = json_decode($rawResp, true);
        $body = is_array($decodedResp) ? $decodedResp : mb_substr($rawResp, 0, 500);
        $httpKernel->terminate($request, $response);
    } elseif ($action === 'artisan') {
        $command = (string) ($spec['command'] ?? 'drive:cleanup-uploads');
        $args = is_array($spec['args'] ?? null) ? $spec['args'] : [];
        $status = \Illuminate\Support\Facades\Artisan::call($command, $args);
        $body = ['output' => trim(\Illuminate\Support\Facades\Artisan::output())];
    } elseif ($action === 'archive_job') {
        $jobArgs = (array) ($spec['job'] ?? []);
        $job = new \App\Jobs\ArchiveOfficialDocument(
            (string) ($jobArgs['source_module'] ?? 'cuti'),
            $jobArgs['source_id'] ?? '0',
            (string) ($jobArgs['source_disk'] ?? 'local'),
            (string) ($jobArgs['source_path'] ?? ''),
            $jobArgs['target_name'] ?? null,
            isset($jobArgs['unit_id']) ? (int) $jobArgs['unit_id'] : null,
            isset($jobArgs['user_id']) ? (int) $jobArgs['user_id'] : null,
            (bool) ($jobArgs['replace_existing'] ?? false),
            (string) ($jobArgs['action'] ?? 'archive')
        );
        $job->handle();
        $status = 0;
        $body = ['archived' => true];
    } elseif ($action === 'pg_lock_hold_update') {
        $table = (string) ($spec['table'] ?? 'drive_units');
        $id = (int) ($spec['row_id'] ?? 1);
        $holdMs = (int) ($spec['hold_ms'] ?? 400);
        $lockTimeoutMs = (int) ($spec['lock_timeout_ms'] ?? 0);
        $allowedTables = ['drive_units', 'drive_folders', 'drive_files', 'drive_uploads', 'users', 'kpg_employees'];
        if (! in_array($table, $allowedTables, true)) {
            throw new \InvalidArgumentException("Table not allowed: {$table}");
        }
        $db->beginTransaction();
        if ($lockTimeoutMs > 0) {
            $db->statement("SET LOCAL lock_timeout = '{$lockTimeoutMs}ms'");
        }
        $row = $db->table($table)->where('id', $id)->lockForUpdate()->first();
        if (! empty($spec['checkpoint_file'])) {
            file_put_contents((string) $spec['checkpoint_file'], json_encode(['locked' => true, 'pg_pid' => $pgPid]), LOCK_EX);
        }
        if ($holdMs > 0) {
            usleep($holdMs * 1000);
        }
        $db->commit();
        $status = 200;
        $body = ['locked_id' => $row->id ?? null];
    } elseif ($action === 'pg_inverse_deadlock') {
        $firstTable = (string) ($spec['first_table'] ?? 'drive_folders');
        $firstId = (int) ($spec['first_id'] ?? 0);
        $secondId = (int) ($spec['second_id'] ?? 0);
        $secondBarrier = (string) ($spec['second_barrier'] ?? '');
        $firstReady = (string) ($spec['first_ready'] ?? '');
        if (! in_array($firstTable, ['drive_folders', 'kpg_employees'], true)) {
            throw new \InvalidArgumentException("Table not allowed");
        }
        $db->beginTransaction();
        $db->table($firstTable)->where('id', $firstId)->lockForUpdate()->first();
        if ($firstReady !== '') {
            file_put_contents($firstReady, '1', LOCK_EX);
        }
        if ($secondBarrier !== '') {
            $d = microtime(true) + 15.0;
            while (! is_file($secondBarrier) && microtime(true) < $d) {
                usleep(2000);
            }
        }
        $db->table($firstTable)->where('id', $secondId)->lockForUpdate()->first();
        $db->commit();
        $status = 200;
        $body = ['deadlock_escaped' => true];
    } elseif ($action === 'crash_hold') {
        $stage = (string) ($spec['stage'] ?? 'upload_init');
        $checkpointFile = (string) ($spec['checkpoint_file'] ?? '');
        $httpKernel = $app->make(\Illuminate\Contracts\Http\Kernel::class);

        if ($stage === 'post_s3_pre_commit_tx') {
            // Simulate S3 object already written + holding DB transaction before commit when killed
            $s3Key = (string) ($spec['s3_key'] ?? '');
            $bucket = (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e');
            if ($s3Key !== '') {
                \Illuminate\Support\Facades\Storage::disk('drive')->put($s3Key, 'crash-test-payload-' . getmypid());
            }
            $db->beginTransaction();
            $db->table('drive_uploads')->where('id', (string) ($spec['upload_id'] ?? ''))->lockForUpdate()->first();
            $extra = ['bucket' => $bucket, 's3_key' => $s3Key];
        } elseif ($stage === 'post_lock_acquire') {
            \Tests\Support\DriveE2E\IntegrityAndCleanupService::acquireRunLock((string) ($spec['crash_run_id'] ?? ''), 'INTEGRATION_E2E');
        }

        if ($checkpointFile !== '') {
            file_put_contents($checkpointFile, json_encode([
                'php_pid' => getmypid(),
                'pg_pid' => $pgPid,
                'stage' => $stage,
                'extra' => $extra,
            ]), LOCK_EX);
        }

        // Hold cleanly for up to 30s waiting to be killed by parent fault injector
        $endWait = microtime(true) + 30.0;
        while (microtime(true) < $endWait) {
            usleep(50000);
        }
        if ($db->transactionLevel() > 0) {
            $db->rollBack();
        }
        $status = 200;
    } elseif ($action === 'outbox_tx') {
        $entityKeys = array_values(array_map('strval', (array) ($spec['entity_keys'] ?? [])));
        $holdMs = (int) ($spec['hold_ms'] ?? 0);
        $shouldRollback = ! empty($spec['rollback']);
        $mutation = is_array($spec['mutation'] ?? null) ? $spec['mutation'] : null;

        $result = \App\Support\Security\DrSecurityOutboxService::transactionalMutation(
            $entityKeys,
            function () use ($spec, $holdMs, $shouldRollback, $mutation): array {
                $outboxId = null;
                if ($mutation !== null && ! empty($mutation['user_id'])) {
                    $u = \App\Models\User::lockForUpdate()->findOrFail((int) $mutation['user_id']);
                    $updates = [];
                    if (array_key_exists('is_active', $mutation)) {
                        $updates['is_active'] = (bool) $mutation['is_active'];
                    }
                    if (array_key_exists('role', $mutation)) {
                        $updates['role'] = (string) $mutation['role'];
                    }
                    if (array_key_exists('module_roles', $mutation) && is_array($mutation['module_roles'])) {
                        $updates['module_roles'] = $mutation['module_roles'];
                    }
                    if ($updates !== []) {
                        \App\Support\Security\DrSecurityOutboxService::withoutRecording(function () use ($u, $updates): void {
                            $u->forceFill($updates)->save();
                        });
                    }
                    $ev = \App\Support\Security\DrSecurityOutboxService::recordUserSnapshot(
                        $u->fresh(),
                        (string) ($mutation['reason'] ?? 'r6_worker_mutation'),
                        $u->id
                    );
                    $outboxId = $ev?->id;
                } elseif (! empty($spec['event'])) {
                    $evCfg = (array) $spec['event'];
                    $ev = \App\Support\Security\DrSecurityOutboxService::record(
                        (string) ($evCfg['event_type'] ?? 'user.iam_changed'),
                        (string) ($evCfg['aggregate_type'] ?? 'user'),
                        (string) ($evCfg['aggregate_id'] ?? '0'),
                        (array) ($evCfg['payload'] ?? ['reason' => 'r6_test']),
                        isset($evCfg['actor_user_id']) ? (int) $evCfg['actor_user_id'] : null
                    );
                    $outboxId = $ev?->id;
                }

                if ($holdMs > 0) {
                    usleep($holdMs * 1000);
                }
                if ($shouldRollback) {
                    throw new \RuntimeException('r6_intentional_rollback');
                }

                return ['outbox_id' => $outboxId];
            }
        );

        $status = 200;
        $body = $result;
    } else {
        throw new \InvalidArgumentException("Unknown worker action: {$action}");
    }
} catch (\Throwable $e) {
    if ($db->transactionLevel() > 0) {
        try {
            $db->rollBack();
        } catch (\Throwable) {
        }
    }
    $sqlState = ($e instanceof \PDOException || $e instanceof \Illuminate\Database\QueryException)
        ? (string) $e->getCode()
        : null;
    $exception = [
        'class' => get_class($e),
        'sqlstate' => $sqlState,
        'message' => mb_substr($e->getMessage(), 0, 400),
    ];
}

$endTs = microtime(true);

echo json_encode([
    'label' => $spec['label'] ?? 'worker',
    'action' => $action,
    'php_pid' => getmypid(),
    'pg_pid' => $pgPid,
    'start_ts' => $startTs,
    'end_ts' => $endTs,
    'duration_ms' => round(($endTs - $startTs) * 1000, 2),
    'status' => $status,
    'body' => $body,
    'exception' => $exception,
], JSON_UNESCAPED_SLASHES) . "\n";
