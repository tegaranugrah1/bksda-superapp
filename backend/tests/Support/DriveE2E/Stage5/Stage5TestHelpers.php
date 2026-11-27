<?php

declare(strict_types=1);

namespace Tests\Support\DriveE2E\Stage5;

use App\Models\DriveUnit;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;

/**
 * Shared Stage 5 helper trait: multi-subprocess barrier orchestration,
 * PG lock sampling, host/container telemetry, and redacted JSON evidence output.
 */
trait Stage5TestHelpers
{
    use Stage3bTestHelpers;

    /** @var list<array<string, mixed>> */
    private array $stage5Records = [];

    protected function stage5EvidenceDir(): string
    {
        $envDir = trim((string) (getenv('STAGE7_EVIDENCE_DIR') ?: ''));
        $dir = $envDir !== ''
            ? rtrim(str_replace('\\', '/', $envDir), '/') . DIRECTORY_SEPARATOR . 'stage5-evidence'
            : IntegrityAndCleanupService::storageRoot() . DIRECTORY_SEPARATOR . 'runs' . DIRECTORY_SEPARATOR . 'stage5-evidence';
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }

        return $dir;
    }

    /**
     * Jalankan N subprocess PHP paralel menggunakan synchronization barrier dan kumpulkan PG lock stats.
     *
     * @param  list<array<string, mixed>>  $workerSpecs
     * @return array{
     *   workers: list<array<string, mixed>>,
     *   pg_pids_distinct: bool,
     *   overlapped: bool,
     *   wall_ms: float,
     *   pg_lock_samples: list<array<string, mixed>>
     * }
     */
    protected function runConcurrentWorkers(string $runId, array $workerSpecs, bool $samplePgLocks = true): array
    {
        $runDir = IntegrityAndCleanupService::runDir($runId);
        $tag = bin2hex(random_bytes(4));
        $barrierFile = $runDir . DIRECTORY_SEPARATOR . "barrier_{$tag}.go";
        $workerScript = str_replace('\\', '/', __DIR__ . DIRECTORY_SEPARATOR . 'concurrency_worker.php');
        $backendRoot = str_replace('\\', '/', base_path());

        $baseEnv = $this->buildMinimalWindowsEnv();
        $procs = [];
        $pipes = [];
        $specFiles = [];
        $readyFiles = [];

        foreach ($workerSpecs as $idx => $spec) {
            $readyFile = $runDir . DIRECTORY_SEPARATOR . "ready_{$tag}_{$idx}.json";
            $specFile = $runDir . DIRECTORY_SEPARATOR . "spec_{$tag}_{$idx}.json";
            $spec['barrier_file'] = str_replace('\\', '/', $barrierFile);
            $spec['ready_file'] = str_replace('\\', '/', $readyFile);
            if (! isset($spec['label'])) {
                $spec['label'] = "worker_{$idx}";
            }
            if (! isset($spec['profile'])) {
                $spec['profile'] = 'INTEGRATION_E2E';
            }

            file_put_contents($specFile, (string) json_encode($spec, JSON_UNESCAPED_SLASHES), LOCK_EX);
            $specFiles[] = $specFile;
            $readyFiles[] = $readyFile;

            $env = array_merge($baseEnv, ['E2E_WORKER_INPUT_FILE' => str_replace('\\', '/', $specFile)]);
            $procs[$idx] = proc_open(
                [PHP_BINARY, '-d', 'variables_order=EGPCS', $workerScript],
                [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
                $pipes[$idx],
                $backendRoot,
                $env
            );
            if (! is_resource($procs[$idx])) {
                throw new \RuntimeException("Gagal memulai worker #{$idx}");
            }
            fclose($pipes[$idx][0]);
            stream_set_blocking($pipes[$idx][1], false);
            stream_set_blocking($pipes[$idx][2], false);
        }

        // Tunggu seluruh worker boot dan buka koneksi PG mandiri sebelum barrier dilepas
        $bootDeadline = microtime(true) + 25.0;
        while (microtime(true) < $bootDeadline) {
            $allReady = true;
            foreach ($readyFiles as $rf) {
                if (! is_file($rf)) {
                    $allReady = false;
                    break;
                }
            }
            if ($allReady) {
                break;
            }
            usleep(5000);
        }

        $pgPids = [];
        foreach ($readyFiles as $rf) {
            if (is_file($rf)) {
                $meta = json_decode((string) file_get_contents($rf), true);
                if (is_array($meta) && ! empty($meta['pg_pid'])) {
                    $pgPids[] = (int) $meta['pg_pid'];
                }
            }
        }

        $wallStart = microtime(true);
        file_put_contents($barrierFile, 'GO');

        $stdoutBuf = array_fill(0, count($workerSpecs), '');
        $stderrBuf = array_fill(0, count($workerSpecs), '');
        $pgLockSamples = [];
        $execDeadline = microtime(true) + 35.0;

        while (microtime(true) < $execDeadline) {
            $running = false;
            foreach ($procs as $idx => $p) {
                $stdoutBuf[$idx] .= (string) stream_get_contents($pipes[$idx][1]);
                $stderrBuf[$idx] .= (string) stream_get_contents($pipes[$idx][2]);
                $st = proc_get_status($p);
                if ($st['running']) {
                    $running = true;
                }
            }

            if ($samplePgLocks && $running && count($pgLockSamples) < 15 && $pgPids !== []) {
                try {
                    $rows = DB::connection('pgsql')->select(
                        "SELECT a.pid, a.state, a.wait_event_type, a.wait_event, l.locktype, l.mode, l.granted
                         FROM pg_stat_activity a
                         LEFT JOIN pg_locks l ON l.pid = a.pid AND l.locktype IN ('relation','tuple','transactionid')
                         WHERE a.pid IN (" . implode(',', array_map('intval', $pgPids)) . ")"
                    );
                    if ($rows !== []) {
                        $pgLockSamples[] = [
                            'ts' => round((microtime(true) - $wallStart) * 1000, 2),
                            'rows' => array_map(static fn ($r): array => (array) $r, $rows),
                        ];
                    }
                } catch (\Throwable) {
                    // Best-effort telemetry
                }
            }

            if (! $running) {
                break;
            }
            usleep(10000);
        }

        $workers = [];
        foreach ($procs as $idx => $p) {
            $stdoutBuf[$idx] .= (string) stream_get_contents($pipes[$idx][1]);
            $stderrBuf[$idx] .= (string) stream_get_contents($pipes[$idx][2]);
            fclose($pipes[$idx][1]);
            fclose($pipes[$idx][2]);
            $exitCode = proc_close($p);

            $rawOut = trim($stdoutBuf[$idx]);
            $lines = $rawOut === '' ? [] : preg_split('/\r?\n/', $rawOut);
            $lastLine = $lines ? (string) end($lines) : '';
            $decoded = json_decode($lastLine, true);
            if (! is_array($decoded)) {
                $decoded = [
                    'label' => $workerSpecs[$idx]['label'] ?? "worker_{$idx}",
                    'php_pid' => null,
                    'pg_pid' => null,
                    'start_ts' => null,
                    'end_ts' => null,
                    'duration_ms' => null,
                    'status' => null,
                    'body' => null,
                    'exception' => ['class' => 'SubprocessParseError', 'message' => mb_substr($rawOut . ' | ' . trim($stderrBuf[$idx]), 0, 400)],
                ];
            }
            $decoded['exit_code'] = $exitCode;
            $workers[] = $this->recorder->redact($decoded);
        }

        $wallMs = round((microtime(true) - $wallStart) * 1000, 2);

        foreach (array_merge([$barrierFile], $specFiles, $readyFiles) as $tmpPath) {
            if (is_file($tmpPath)) {
                @unlink($tmpPath);
            }
        }

        $observedPgPids = array_values(array_filter(array_column($workers, 'pg_pid')));
        $pgPidsDistinct = count($observedPgPids) === count($workerSpecs)
            && count(array_unique($observedPgPids)) === count($workerSpecs);

        $overlapped = false;
        if (count($workers) >= 2) {
            $starts = array_values(array_filter(array_column($workers, 'start_ts'), 'is_numeric'));
            $ends = array_values(array_filter(array_column($workers, 'end_ts'), 'is_numeric'));
            if (count($starts) >= 2 && count($ends) >= 2) {
                $overlapped = max($starts) < min($ends);
            }
        }

        return [
            'workers' => $workers,
            'pg_pids_distinct' => $pgPidsDistinct,
            'overlapped' => $overlapped,
            'wall_ms' => $wallMs,
            'pg_lock_samples' => $pgLockSamples,
        ];
    }

    /**
     * @return array<string, string>
     */
    protected function buildMinimalWindowsEnv(): array
    {
        $keep = ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT', 'COMSPEC'];
        $env = [];
        foreach ($keep as $k) {
            $v = getenv($k);
            if ($v !== false && $v !== '') {
                $env[$k] = $v;
            }
        }

        return $env;
    }

    /**
     * Upload file valid via API dan daftarkan di pending-resources agar cleanup otomatis bersih.
     *
     * @return array<string, mixed>
     */
    protected function stage5UploadBytes(int $userId, string $filename, string $mime, string $bytes, ?int $folderId, ?int $unitId): array
    {
        $init = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
            'name' => $filename,
            'size' => strlen($bytes),
            'mime' => $mime,
            'folder_id' => $folderId,
            'unit_id' => $unitId,
        ]);
        $init->assertStatus(200);
        $uploadId = (string) $init->json('upload_id');
        $stagingKey = (string) ($init->json('staging_s3_key') ?: $init->json('s3_key'));
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);

        $put = \Illuminate\Support\Facades\Http::withBody($bytes, $mime)->put((string) $init->json('presigned_url'));
        if (! $put->successful()) {
            throw new \RuntimeException('Staging S3 PUT gagal: ' . $put->status());
        }

        $done = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', ['upload_id' => $uploadId]);
        $done->assertStatus(201);
        $file = (array) $done->json('file');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $file['id']);
        if (! empty($file['s3_key'])) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $file['s3_key']);
        }

        return $file;
    }

    /**
     * Inisiasi upload + PUT ke staging S3 tanpa memanggil completeUpload.
     *
     * @return array{upload_id: string, staging_s3_key: string, final_s3_key: string, presigned_url: string}
     */
    protected function stage5PrepareStagedUpload(int $userId, string $filename, string $mime, string $bytes, ?int $folderId, ?int $unitId): array
    {
        $init = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
            'name' => $filename,
            'size' => strlen($bytes),
            'mime' => $mime,
            'folder_id' => $folderId,
            'unit_id' => $unitId,
        ]);
        $init->assertStatus(200);
        $uploadId = (string) $init->json('upload_id');
        $stagingKey = (string) ($init->json('staging_s3_key') ?: $init->json('s3_key'));
        $finalKey = (string) $init->json('final_s3_key');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);
        if ($finalKey !== '') {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $finalKey);
        }

        $put = \Illuminate\Support\Facades\Http::withBody($bytes, $mime)->put((string) $init->json('presigned_url'));
        if (! $put->successful()) {
            throw new \RuntimeException('Staging PUT gagal: ' . $put->status());
        }

        return [
            'upload_id' => $uploadId,
            'staging_s3_key' => $stagingKey,
            'final_s3_key' => $finalKey,
            'presigned_url' => (string) $init->json('presigned_url'),
        ];
    }

    /**
     * @param  array<string, mixed>  $entry
     */
    protected function recordStage5(array $entry): void
    {
        $this->stage5Records[] = $this->recorder->redact(array_merge([
            'recorded_at' => gmdate('c'),
        ], $entry));
    }

    /**
     * @param  array<string, mixed>  $extraMeta
     */
    protected function writeStage5EvidenceFile(string $filename, array $extraMeta = []): string
    {
        $path = $this->stage5EvidenceDir() . DIRECTORY_SEPARATOR . $filename;
        $repoRoot = dirname(base_path());
        $gitSha = trim((string) @shell_exec('git -C ' . escapeshellarg($repoRoot) . ' rev-parse HEAD 2>NUL'));
        $gitDirty = trim((string) @shell_exec('git -C ' . escapeshellarg($repoRoot) . ' status --porcelain 2>NUL')) !== '';
        $exts = get_loaded_extensions();
        sort($exts);
        $payload = $this->recorder->redact(array_merge([
            'run_id' => $this->runId,
            'generated_at' => gmdate('c'),
            'git_sha' => $gitSha !== '' ? $gitSha : null,
            'git_dirty' => $gitDirty,
            'php_modules' => $exts,
            'php_memory_peak_bytes' => memory_get_peak_usage(true),
            'records_count' => count($this->stage5Records),
            'records' => $this->stage5Records,
        ], $extraMeta));

        $json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($json === false) {
            throw new \RuntimeException("Gagal serialisasi evidence {$filename}");
        }

        file_put_contents($path . '.tmp', $json, LOCK_EX);
        rename($path . '.tmp', $path);

        return $path;
    }

    /**
     * @return array<string, mixed>
     */
    protected function sampleHostAndContainers(): array
    {
        $osInfo = trim((string) shell_exec('powershell -NoProfile -Command "$os = Get-CimInstance Win32_OperatingSystem; $e = Get-PSDrive E; [PSCustomObject]@{ram_free_gb=[math]::Round($os.FreePhysicalMemory/1MB,2); ram_total_gb=[math]::Round($os.TotalVisibleMemorySize/1MB,2); disk_e_free_gb=[math]::Round($e.Free/1GB,2)} | ConvertTo-Json -Compress"'));
        $dockerStats = trim((string) shell_exec('docker stats --no-stream --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}" bksda-e2e-db bksda-e2e-rustfs 2>NUL'));

        return [
            'host' => json_decode($osInfo, true) ?: [],
            'docker' => array_values(array_filter(explode("\n", str_replace("\r", '', $dockerStats)))),
        ];
    }
}
