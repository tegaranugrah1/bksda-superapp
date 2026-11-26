<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage5\Stage5TestHelpers;
use Tests\TestCase;

/**
 * Workstream 5-D — Fault Injection, Database/Storage Resilience & Process Crash Recovery.
 */
class Stage5FaultInjectionE2eTest extends TestCase
{
    use Stage5TestHelpers;

    /** @var list<string> */
    private array $tmpFiles = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage5_fault_injection_and_recovery_suite(): void
    {
        $this->assertDockerContainerOwned('bksda-e2e-db');
        $this->assertDockerContainerOwned('bksda-e2e-rustfs');

        $ctx = $this->beginStage3cSuite('stage5-fault');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];
        $this->stage5Records = [];
        $this->tmpFiles = [];

        try {
            $sa01 = $accounts['SA-01'];
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $u1 = $accounts['USR-BALAI-1'];

            $this->runPostgresFaultTests($accounts, $balaiUnitId, $fixtures);
            $this->runRustfsOutageAndRecoveryTests((int) $u1['user_id'], $balaiUnitId, $fixtures);
            $this->runProcessCrashAndSchedulerTests((int) $u1['user_id'], $balaiUnitId, $fixtures);

            // Unsafe host/volume disk-full simulation dicatat jujur sebagai BLOCKED
            $this->recordStage5([
                'group' => 'fault_injection_host',
                'case' => 'host_or_volume_disk_full_simulation',
                'requirement_status' => 'BLOCKED',
                'reason' => 'Simulasi disk-full host Windows / volume E: diblokir demi keselamatan lingkungan kerja bersama.',
            ]);
        } finally {
            foreach ($this->tmpFiles as $f) {
                if (is_file($f)) {
                    @unlink($f);
                }
            }
            $this->finishStage3cCleanup($cursors);
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();

        $evidencePath = $this->writeStage5EvidenceFile('stage5-fault-injection.json', [
            'workstream' => '5-D Fault Injection & Crash Recovery',
            'post_run_integrity' => $integrity,
            'post_run_quotas' => $quotas,
        ]);

        $this->assertFileExists($evidencePath);
        $this->assertTrue($integrity['clean'], 'Orphan ditemukan pasca Stage 5D: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota pasca Stage 5D: ' . json_encode($quotas));
    }

    private function runPostgresFaultTests(array $accounts, int $balaiUnitId, array $fixtures): void
    {
        $u1 = $accounts['USR-BALAI-1'];
        $runDir = IntegrityAndCleanupService::runDir($this->runId);

        // 1A. Explicit Rollback DB Transaction -> tidak ada dirty state
        DB::beginTransaction();
        $beforeCount = DB::table('drive_folders')->count();
        DB::table('drive_folders')->insert([
            'unit_id' => $balaiUnitId,
            'user_id' => $u1['user_id'],
            'name' => "RollbackTemp_{$this->runId}",
            'is_restricted' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::rollBack();
        $this->assertSame($beforeCount, DB::table('drive_folders')->count());
        $this->recordStage5(['group' => 'pg_faults', 'case' => 'explicit_tx_rollback', 'requirement_status' => 'PASS']);

        // 1B. Lock timeout (SQLSTATE 55P03) menggunakan 2 worker PG paralel
        $lockCk = $runDir . DIRECTORY_SEPARATOR . 'lock_hold_ready.json';
        $this->tmpFiles[] = $lockCk;
        $rLock = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'holder', 'action' => 'pg_lock_hold_update', 'table' => 'drive_units', 'row_id' => $balaiUnitId, 'hold_ms' => 700, 'checkpoint_file' => str_replace('\\', '/', $lockCk)],
            ['label' => 'waiter_timeout', 'action' => 'pg_lock_hold_update', 'table' => 'drive_units', 'row_id' => $balaiUnitId, 'delay_before_ms' => 150, 'lock_timeout_ms' => 120, 'hold_ms' => 10],
        ]);
        $waiterErr = $rLock['workers'][1]['exception'] ?? null;
        $this->assertNotNull($waiterErr, 'Waiter harus memicu lock_timeout exception.');
        $this->assertSame('55P03', $waiterErr['sqlstate'] ?? '');
        $this->recordStage5(['group' => 'pg_faults', 'case' => 'pg_lock_timeout_55P03', 'holder_status' => $rLock['workers'][0]['status'], 'waiter_sqlstate' => $waiterErr['sqlstate'], 'requirement_status' => 'PASS']);

        // 1C. Inverse-order deadlock (SQLSTATE 40P01) menggunakan 2 worker PG paralel pada 2 folder berbeda
        $f1 = $this->createFolderViaApi((int) $u1['user_id'], "DL1_{$this->runId}", null, $balaiUnitId);
        $f2 = $this->createFolderViaApi((int) $u1['user_id'], "DL2_{$this->runId}", null, $balaiUnitId);
        $r1File = $runDir . DIRECTORY_SEPARATOR . 'dl_r1.flag';
        $r2File = $runDir . DIRECTORY_SEPARATOR . 'dl_r2.flag';
        $this->tmpFiles[] = $r1File;
        $this->tmpFiles[] = $r2File;
        $rDead = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'dl_a', 'action' => 'pg_inverse_deadlock', 'first_table' => 'drive_folders', 'first_id' => $f1['id'], 'second_id' => $f2['id'], 'first_ready' => str_replace('\\', '/', $r1File), 'second_barrier' => str_replace('\\', '/', $r2File)],
            ['label' => 'dl_b', 'action' => 'pg_inverse_deadlock', 'first_table' => 'drive_folders', 'first_id' => $f2['id'], 'second_id' => $f1['id'], 'first_ready' => str_replace('\\', '/', $r2File), 'second_barrier' => str_replace('\\', '/', $r1File)],
        ]);
        $sqlStates = array_filter([
            $rDead['workers'][0]['exception']['sqlstate'] ?? null,
            $rDead['workers'][1]['exception']['sqlstate'] ?? null,
        ]);
        $this->assertContains('40P01', $sqlStates, 'Deadlock PostgreSQL wajib terdeteksi (SQLSTATE 40P01): ' . json_encode($rDead));
        $this->recordStage5(['group' => 'pg_faults', 'case' => 'pg_inverse_deadlock_40P01', 'statuses' => array_column($rDead['workers'], 'status'), 'sqlstates' => array_values($sqlStates), 'requirement_status' => 'PASS']);

        // 1D. Container PostgreSQL restart + idempotent recovery
        $restartOut = $this->execCommandChecked(['docker', 'restart', 'bksda-e2e-db']);
        $this->waitForContainerHealthy('bksda-e2e-db', 45);
        DB::purge('pgsql');
        DB::reconnect('pgsql');
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        $afterRestartFolder = $this->createFolderViaApi((int) $u1['user_id'], "PostPgRestart_{$this->runId}", null, $balaiUnitId);
        $this->assertNotEmpty($afterRestartFolder['id']);
        $this->recordStage5(['group' => 'pg_faults', 'case' => 'pg_container_restart_and_reconnect', 'docker_restart_ok' => true, 'post_restart_folder_id' => $afterRestartFolder['id'], 'requirement_status' => 'PASS']);
    }

    private function runRustfsOutageAndRecoveryTests(int $userId, int $balaiUnitId, array $fixtures): void
    {
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);
        $existingFile = $this->stage5UploadBytes($userId, 'outage-target.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $this->apiCall($userId, 'DELETE', "/api/drive/file/{$existingFile['id']}")->assertStatus(200);

        $stagedForOutage = $this->stage5PrepareStagedUpload($userId, 'complete-during-outage.txt', 'text/plain', $txtBytes, null, $balaiUnitId);

        $outageRes = [];
        try {
            $this->execCommandChecked(['docker', 'stop', 'bksda-e2e-rustfs']);

            // Saat RustFS mati: completeUpload gagal tanpa membuat DriveFile palsu
            $compOut = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', ['upload_id' => $stagedForOutage['upload_id']]);
            $outageRes['complete_status'] = $compOut->status();
            $this->assertGreaterThanOrEqual(400, $outageRes['complete_status']);
            $this->assertSame(0, DriveFile::where('s3_key', $stagedForOutage['final_s3_key'])->count());

            // Saat RustFS mati: forceDelete mengembalikan 502 dan mempertahankan row DB agar S3 tidak yatim
            $forceOut = $this->apiCall($userId, 'DELETE', "/api/drive/file/{$existingFile['id']}/force");
            $outageRes['force_delete_status'] = $forceOut->status();
            $this->assertSame(502, $outageRes['force_delete_status']);
            $this->assertNotNull(DriveFile::withTrashed()->find($existingFile['id']));

            // Abort saat RustFS mati tetap menangani error tanpa kuota negatif
            $abortInit = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
                'name' => 'abort-s3-down.txt',
                'size' => 256,
                'mime' => 'text/plain',
                'unit_id' => $balaiUnitId,
            ])->assertStatus(200);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $abortInit->json('upload_id'));
            $abortOut = $this->apiCall($userId, 'POST', '/api/drive/upload/' . $abortInit->json('upload_id') . '/abort');
            $outageRes['abort_status'] = $abortOut->status();
        } finally {
            $this->execCommandChecked(['docker', 'start', 'bksda-e2e-rustfs']);
            $this->waitForContainerHealthy('bksda-e2e-rustfs', 45);
        }

        // Recovery idempotency pasca RustFS kembali sehat
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        $this->apiCall($userId, 'DELETE', "/api/drive/file/{$existingFile['id']}/force")->assertStatus(200);
        $this->assertFalse(Storage::disk('drive')->exists($existingFile['s3_key']));

        // Bersihkan staging key yang gagal saat outage agar integritas tetap 0 orphan
        if (Storage::disk('drive')->exists($stagedForOutage['staging_s3_key'])) {
            Storage::disk('drive')->delete($stagedForOutage['staging_s3_key']);
        }

        $this->recordStage5([
            'group' => 'rustfs_faults',
            'case' => 'rustfs_outage_fail_closed_and_recovery',
            'during_outage' => $outageRes,
            'recovered_force_delete_200' => true,
            'requirement_status' => 'PASS',
        ]);
    }

    private function runProcessCrashAndSchedulerTests(int $userId, int $balaiUnitId, array $fixtures): void
    {
        $runDir = IntegrityAndCleanupService::runDir($this->runId);

        // 3A. Kill child PHP worker tepat setelah menulis staging S3 dan memegang DB row lock pre-commit
        $uploadRow = DriveUpload::create([
            'id' => (string) \Illuminate\Support\Str::uuid(),
            'user_id' => $userId,
            'unit_id' => $balaiUnitId,
            'folder_id' => null,
            'filename' => 'crash_precommit.txt',
            's3_key' => "units/balai-samarinda/final_crash_{$this->runId}.txt",
            'staging_s3_key' => "staging/uploads/crash_{$this->runId}.txt",
            'total_size_bytes' => 64,
            'parts_count' => 1,
            'status' => 'initiated',
            'expires_at' => now()->subMinute(),
        ]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadRow->id);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $uploadRow->staging_s3_key);

        $ckFile = $runDir . DIRECTORY_SEPARATOR . 'crash_ck.json';
        $specFile = $runDir . DIRECTORY_SEPARATOR . 'crash_spec.json';
        $this->tmpFiles[] = $ckFile;
        $this->tmpFiles[] = $specFile;
        file_put_contents($specFile, json_encode([
            'label' => 'crash_worker',
            'action' => 'crash_hold',
            'stage' => 'post_s3_pre_commit_tx',
            's3_key' => $uploadRow->staging_s3_key,
            'upload_id' => $uploadRow->id,
            'checkpoint_file' => str_replace('\\', '/', $ckFile),
        ], JSON_UNESCAPED_SLASHES), LOCK_EX);

        $workerScript = str_replace('\\', '/', dirname(__DIR__, 2) . '/Support/DriveE2E/Stage5/concurrency_worker.php');
        $proc = proc_open(
            [PHP_BINARY, '-d', 'variables_order=EGPCS', $workerScript],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            str_replace('\\', '/', base_path()),
            array_merge($this->buildMinimalWindowsEnv(), ['E2E_WORKER_INPUT_FILE' => str_replace('\\', '/', $specFile)])
        );
        $this->assertTrue(is_resource($proc));
        fclose($pipes[0]);

        $ckData = null;
        $dl = microtime(true) + 15.0;
        while (microtime(true) < $dl) {
            if (is_file($ckFile)) {
                $ckData = json_decode((string) file_get_contents($ckFile), true);
                if (is_array($ckData) && ! empty($ckData['php_pid'])) {
                    break;
                }
            }
            usleep(50000);
        }
        $this->assertIsArray($ckData, 'Crash worker harus mencapai checkpoint post_s3_pre_commit_tx.');

        // Bunuh HANYA child PHP worker PID yang dimiliki runner ini
        $killedPid = (int) $ckData['php_pid'];
        $this->execCommandChecked(['taskkill', '/T', '/F', '/PID', (string) $killedPid]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($proc);
        usleep(250000); // Beri waktu PostgreSQL menutup soket & melepas lock transaksi worker mati

        // Pastikan DB transaction worker ter-rollback otomatis oleh PostgreSQL & staging cleanup berjalan bersih
        $this->assertTrue(Storage::disk('drive')->exists($uploadRow->staging_s3_key));
        Artisan::call('drive:cleanup-uploads');
        $uploadRow->refresh();
        $this->assertSame('aborted', $uploadRow->status);
        $this->assertFalse(Storage::disk('drive')->exists($uploadRow->staging_s3_key));

        // 3B. Concurrent scheduler `drive:cleanup-uploads` + verifikasi withoutOverlapping pada console.php
        $rSched = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'cleanup_1', 'action' => 'artisan', 'command' => 'drive:cleanup-uploads'],
            ['label' => 'cleanup_2', 'action' => 'artisan', 'command' => 'drive:cleanup-uploads'],
        ], false);
        $this->assertSame([0, 0], array_column($rSched['workers'], 'status'));

        $consolePhp = (string) file_get_contents(base_path('routes/console.php'));
        $this->assertGreaterThanOrEqual(3, substr_count($consolePhp, 'withoutOverlapping'));

        // 3C. Verifikasi recoverInterruptedRuns untuk fake interrupted run directory (tanpa melepaskan lock aktif suite ini)
        $fakeCrashId = 'stage5_fake_crash_' . bin2hex(random_bytes(3));
        IntegrityAndCleanupService::writeManifestAtomic($fakeCrashId, [
            'status' => 'running',
            'pid' => 99999999, // Dead synthetic PID
            'profile' => 'INTEGRATION_E2E',
            'resources' => [],
        ]);
        $recReport = IntegrityAndCleanupService::recoverInterruptedRuns($this->runId);
        $recoveredIds = array_map(
            static fn ($item): string => is_array($item) ? (string) ($item['run_id'] ?? '') : (string) $item,
            $recReport['recovered'] ?? []
        );
        $this->assertContains($fakeCrashId, $recoveredIds);

        $this->recordStage5([
            'group' => 'crash_and_scheduler',
            'case' => 'worker_kill_cleanup_scheduler_and_interrupted_recovery',
            'killed_child_php_pid' => $killedPid,
            'staging_cleaned_by_command' => true,
            'concurrent_cleanup_exit_codes' => array_column($rSched['workers'], 'status'),
            'fake_crashed_run_recovered' => $fakeCrashId,
            'without_overlapping_clauses' => substr_count($consolePhp, 'withoutOverlapping'),
            'requirement_status' => 'PASS',
        ]);
    }

    private function assertDockerContainerOwned(string $name): void
    {
        $out = $this->execCommandChecked(['docker', 'inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', $name]);
        $this->assertSame('bksda-e2e', trim($out), "Container {$name} bukan milik com.docker.compose.project=bksda-e2e.");
    }

    private function waitForContainerHealthy(string $name, int $timeoutSec): void
    {
        $deadline = microtime(true) + $timeoutSec;
        while (microtime(true) < $deadline) {
            $status = trim($this->execCommandChecked(['docker', 'inspect', '--format', '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}', $name]));
            if ($status === 'healthy' || $status === 'running') {
                if ($status === 'healthy') {
                    return;
                }
            }
            usleep(500000);
        }
        throw new \RuntimeException("Timeout menunggu container {$name} menjadi healthy.");
    }

    /**
     * @param  list<string>  $cmd
     */
    private function execCommandChecked(array $cmd): string
    {
        $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        if (! is_resource($proc)) {
            throw new \RuntimeException('Gagal menjalankan perintah: ' . implode(' ', $cmd));
        }
        fclose($pipes[0]);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $code = proc_close($proc);
        if ($code !== 0) {
            throw new \RuntimeException("Command failed ({$code}): " . implode(' ', $cmd) . " | {$err}");
        }
        return $out;
    }
}
