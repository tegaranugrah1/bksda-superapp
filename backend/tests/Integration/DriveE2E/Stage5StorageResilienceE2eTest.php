<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Support\Security\DriveAccess;
use App\Support\Security\DriveFileValidator;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage5\Stage5TestHelpers;
use Tests\TestCase;
use ZipArchive;

/**
 * Workstream 5-C Part 2 — Storage Resilience, Large File Progression,
 * DriveFileValidator 47-Format & 50 MiB Boundary, Streaming Range, ZIP, & Presigned Revocation.
 */
class Stage5StorageResilienceE2eTest extends TestCase
{
    use Stage5TestHelpers;

    /** @var list<string> */
    private array $localTmpPaths = [];
    /** @var array<int, int> */
    private array $restoredQuotas = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage5_storage_resilience_large_files_validator_and_presign_suite(): void
    {
        $ctx = $this->beginStage3cSuite('stage5-storage');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];
        $this->stage5Records = [];
        $this->localTmpPaths = [];

        $sa01 = $accounts['SA-01'];
        $uBalai1 = $accounts['USR-BALAI-1'];
        $uBalai2 = $accounts['USR-BALAI-2'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];

        $origBalaiQuota = (int) DriveUnit::whereKey($balaiUnitId)->value('storage_quota_bytes');
        $this->restoredQuotas[$balaiUnitId] = $origBalaiQuota;

        $telemetryBefore = $this->sampleHostAndContainers();

        try {
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $largeProgression = $this->runLargeFileProgression((int) $uBalai1['user_id'], $balaiUnitId);
            $this->runStorageConcurrencyAndMediaTests($accounts, $balaiUnitId, $skw1UnitId, $fixtures);
            $this->runValidator47FormatBenchmarkAndBoundary((int) $uBalai1['user_id'], $balaiUnitId, $fixtures);
            $this->runPresignedTtlAndRevocationUnderLoad($accounts, $balaiUnitId, $fixtures);

            $this->recordStage5([
                'group' => 'summary',
                'case' => 'large_file_ceiling_and_refresh_status',
                'configured_max_bytes' => 5368709120,
                'empirically_verified_max_bytes' => $largeProgression['verified_max_bytes'],
                'stopped_reason' => $largeProgression['stopped_reason'],
                'presigned_upload_url_refresh' => 'NOT_IMPLEMENTED',
            ]);
        } finally {
            foreach ($this->localTmpPaths as $p) {
                if (is_file($p)) {
                    @unlink($p);
                }
            }
            $this->finishStage3cCleanup($cursors, $this->restoredQuotas);
        }

        $telemetryAfter = $this->sampleHostAndContainers();
        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();

        $evidencePath = $this->writeStage5EvidenceFile('stage5-storage-resilience.json', [
            'workstream' => '5-C Part 2 Storage Performance, Large Files, Validator Boundary & Presigned Security',
            'configured_max_upload_bytes' => 5368709120,
            'empirically_verified_max_bytes' => $largeProgression['verified_max_bytes'],
            'presigned_upload_url_refresh' => 'NOT_IMPLEMENTED',
            'telemetry_before' => $telemetryBefore,
            'telemetry_after' => $telemetryAfter,
            'post_run_integrity' => $integrity,
            'post_run_quotas' => $quotas,
        ]);

        $this->assertFileExists($evidencePath);
        $this->assertTrue($integrity['clean'], 'Orphan ditemukan pasca Stage 5C Storage: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota pasca Stage 5C Storage: ' . json_encode($quotas));
    }

    /**
     * 1. Progresi aman 1 KiB -> 1 MiB -> ... -> 500 MiB -> (1 GiB hanya jika headroom aman).
     *
     * @return array{verified_max_bytes: int, stopped_reason: string}
     */
    private function runLargeFileProgression(int $userId, int $unitId): array
    {
        $steps = [
            ['label' => '1 KiB', 'bytes' => 1024],
            ['label' => '1 MiB', 'bytes' => 1024 * 1024],
            ['label' => '10 MiB', 'bytes' => 10 * 1024 * 1024],
            ['label' => '25 MiB', 'bytes' => 25 * 1024 * 1024],
            ['label' => '49 MiB', 'bytes' => 49 * 1024 * 1024],
            ['label' => '50 MiB', 'bytes' => 50 * 1024 * 1024],
            ['label' => '51 MiB', 'bytes' => 51 * 1024 * 1024],
            ['label' => '100 MiB', 'bytes' => 100 * 1024 * 1024],
            ['label' => '250 MiB', 'bytes' => 250 * 1024 * 1024],
            ['label' => '500 MiB', 'bytes' => 500 * 1024 * 1024],
            ['label' => '1 GiB', 'bytes' => 1024 * 1024 * 1024],
        ];

        $runDir = IntegrityAndCleanupService::runDir($this->runId);
        $verifiedMax = 0;
        $stoppedReason = 'completed_all_steps';
        $last500Sec = 999.0;

        foreach ($steps as $step) {
            $size = (int) $step['bytes'];
            if ($size >= 100 * 1024 * 1024) {
                $tel = $this->sampleHostAndContainers();
                $freeRam = (float) ($tel['host']['ram_free_gb'] ?? 0);
                $freeDisk = (float) ($tel['host']['disk_e_free_gb'] ?? 0);
                $minRam = $size >= 1024 * 1024 * 1024 ? 2.0 : 1.2;
                if ($freeRam < $minRam || $freeDisk < 5.0 || ($size >= 1024 * 1024 * 1024 && $last500Sec > 25.0)) {
                    $stoppedReason = "resource_headroom_stop_before_{$step['label']}_freeRam={$freeRam}GB_500MiBTime={$last500Sec}s";
                    $this->recordStage5([
                        'group' => 'large_file_progression',
                        'case' => "upload_{$step['label']}",
                        'size_bytes' => $size,
                        'requirement_status' => 'SKIPPED_SAFETY_CEILING',
                        'reason' => $stoppedReason,
                    ]);
                    break;
                }
            }

            $localFile = $runDir . DIRECTORY_SEPARATOR . "prog_{$size}.txt";
            $this->localTmpPaths[] = $localFile;
            $sha256 = $this->createStreamedTextFile($localFile, $size, "BKSDA-STAGE5-{$step['label']}");

            $t0 = microtime(true);
            $uploaded = $this->streamUploadLocalFile($userId, $unitId, null, "prog_{$size}.txt", 'text/plain', $localFile, $size);
            $totalSec = microtime(true) - $t0;

            if (! $uploaded['ok']) {
                $stoppedReason = "failed_at_{$step['label']}: " . ($uploaded['error'] ?? ('HTTP ' . ($uploaded['status'] ?? 0)));
                $this->recordStage5([
                    'group' => 'large_file_progression',
                    'case' => "upload_{$step['label']}",
                    'size_bytes' => $size,
                    'elapsed_ms' => round($totalSec * 1000, 2),
                    'requirement_status' => 'CEILING_HIT',
                    'error' => $stoppedReason,
                ]);
                @unlink($localFile);
                break;
            }

            $file = $uploaded['file'];
            $this->assertSame($size, (int) $file['size_bytes']);
            $this->assertSame($sha256, (string) $file['content_sha256']);

            // Verifikasi Range HTTP 206 (awal & akhir objek) tanpa menampung seluruh file ke memori
            $dlUrl = (string) $this->apiCall($userId, 'GET', "/api/drive/files/{$file['id']}/url?download=1")
                ->assertStatus(200)
                ->json('url');
            $this->recorder->registerSecrets([$dlUrl]);

            $rHead = $this->curlRangeGet($dlUrl, 0, min(4095, $size - 1));
            $rTailStart = max(0, $size - min(4096, $size));
            $rTail = $this->curlRangeGet($dlUrl, $rTailStart, $size - 1);
            $this->assertSame(206, $rHead['status']);
            $this->assertSame(206, $rTail['status']);

            // Bandingkan Range bytes dengan file lokal sumber
            $fh = fopen($localFile, 'rb');
            $expectedHead = fread($fh, strlen($rHead['body']));
            fseek($fh, $rTailStart);
            $expectedTail = fread($fh, strlen($rTail['body']));
            fclose($fh);
            $this->assertSame($expectedHead, $rHead['body']);
            $this->assertSame($expectedTail, $rTail['body']);

            $verifiedMax = $size;
            if ($size === 500 * 1024 * 1024) {
                $last500Sec = $totalSec;
            }

            // Hapus langsung setelah verifikasi agar disk/kuota bersih sebelum ukuran berikutnya
            $this->apiCall($userId, 'DELETE', "/api/drive/file/{$file['id']}")->assertStatus(200);
            $this->apiCall($userId, 'DELETE', "/api/drive/file/{$file['id']}/force")->assertStatus(200);
            @unlink($localFile);

            $this->recordStage5([
                'group' => 'large_file_progression',
                'case' => "upload_{$step['label']}",
                'size_bytes' => $size,
                'is_multipart' => $uploaded['is_multipart'],
                'parts_count' => $uploaded['parts_count'],
                'init_ms' => $uploaded['init_ms'],
                's3_put_ms' => $uploaded['put_ms'],
                'complete_ms' => $uploaded['complete_ms'],
                'stage_timings' => $uploaded['stage_timings'] ?? null,
                'total_ms' => round($totalSec * 1000, 2),
                'sha256_verified' => true,
                'range_206_head_tail_verified' => true,
                'requirement_status' => 'PASS',
            ]);
        }

        // Format valid non-temp 1 MiB tambahan (PDF, WAV, TIFF, MP4)
        $mediaHeaders = [
            ['ext' => 'pdf', 'mime' => 'application/pdf', 'hdr' => "%PDF-1.4\n%BKSDA Stream Test\n", 'tail' => "\n%%EOF\n"],
            ['ext' => 'wav', 'mime' => 'audio/wav', 'hdr' => "RIFF\x24\x00\x10\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x44\xAC\x00\x00\x88\x58\x01\x00\x02\x00\x10\x00data\x00\x00\x10\x00", 'tail' => ''],
            ['ext' => 'tiff', 'mime' => 'image/tiff', 'hdr' => "II*\x00\x08\x00\x00\x00", 'tail' => ''],
            ['ext' => 'mp4', 'mime' => 'video/mp4', 'hdr' => "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom\x00\x00\x01\x00mdat", 'tail' => ''],
        ];
        foreach ($mediaHeaders as $m) {
            $path = $runDir . DIRECTORY_SEPARATOR . "stream_1mib.{$m['ext']}";
            $this->localTmpPaths[] = $path;
            $bytes = $m['hdr'] . str_repeat("\x00", max(0, (1024 * 1024) - strlen($m['hdr']) - strlen($m['tail']))) . $m['tail'];
            file_put_contents($path, $bytes, LOCK_EX);
            $up = $this->streamUploadLocalFile($userId, $unitId, null, "stream_1mib.{$m['ext']}", $m['mime'], $path, strlen($bytes));
            $this->assertTrue($up['ok'], "Upload 1 MiB {$m['ext']} gagal: " . json_encode($up));
            $this->apiCall($userId, 'DELETE', "/api/drive/file/{$up['file']['id']}")->assertStatus(200);
            $this->apiCall($userId, 'DELETE', "/api/drive/file/{$up['file']['id']}/force")->assertStatus(200);
            @unlink($path);
            $this->recordStage5(['group' => 'large_file_progression', 'case' => "stream_format_1MiB_{$m['ext']}", 'requirement_status' => 'PASS']);
        }

        return ['verified_max_bytes' => $verifiedMax, 'stopped_reason' => $stoppedReason];
    }

    /**
     * 2. Storage concurrency + preview, range streaming, ZIP download, & multipart abort/retry.
     */
    private function runStorageConcurrencyAndMediaTests(array $accounts, int $balaiUnitId, int $skw1UnitId, array $fixtures): void
    {
        $u1 = $accounts['USR-BALAI-1'];
        $u2 = $accounts['USR-BALAI-2'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);
        $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
        $pngBytes = (string) file_get_contents($fixtures['png_valid']['path']);
        $wavBytes = (string) file_get_contents($fixtures['wav_valid']['path']);

        // Parallel uploads (same unit & diff unit) menggunakan prepared staging + barrier workers
        $sSame1 = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 's_same1.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $sSame2 = $this->stage5PrepareStagedUpload((int) $u2['user_id'], 's_same2.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $sDiff = $this->stage5PrepareStagedUpload((int) $uSkw1['user_id'], 's_diff.txt', 'text/plain', $txtBytes, null, $skw1UnitId);

        $rUp = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'balai_1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $sSame1['upload_id']]],
            ['label' => 'balai_2', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u2['user_id']), 'payload' => ['upload_id' => $sSame2['upload_id']]],
            ['label' => 'skw1_diff', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $uSkw1['user_id']), 'payload' => ['upload_id' => $sDiff['upload_id']]],
        ]);
        $this->assertSame([201, 201, 201], array_column($rUp['workers'], 'status'));
        $this->recordStage5(['group' => 'storage_operations', 'case' => 'concurrent_multi_user_upload_same_and_diff_unit', 'statuses' => array_column($rUp['workers'], 'status'), 'pg_pids_distinct' => $rUp['pg_pids_distinct'], 'requirement_status' => 'PASS']);

        // Folder + preview (PDF & PNG), WAV audio Range 206, MP4 video Range 206, ZIP folder download
        $zipFolder = $this->createFolderViaApi((int) $u1['user_id'], "ZipPack_{$this->runId}", null, $balaiUnitId);
        $pdfFile = $this->stage5UploadBytes((int) $u1['user_id'], 'preview.pdf', 'application/pdf', $pdfBytes, (int) $zipFolder['id'], $balaiUnitId);
        $pngFile = $this->stage5UploadBytes((int) $u1['user_id'], 'preview.png', 'image/png', $pngBytes, (int) $zipFolder['id'], $balaiUnitId);
        $wavFile = $this->stage5UploadBytes((int) $u1['user_id'], 'audio.wav', 'audio/wav', $wavBytes, (int) $zipFolder['id'], $balaiUnitId);
        $mp4Hdr = "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom\x00\x00\x04\x00mdat" . str_repeat("\x00", 1024);
        $mp4File = $this->stage5UploadBytes((int) $u1['user_id'], 'video.mp4', 'video/mp4', $mp4Hdr, (int) $zipFolder['id'], $balaiUnitId);

        // Mixed concurrent download url issuance + folder list
        $rMix = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'dl_pdf', 'action' => 'http', 'method' => 'GET', 'uri' => "/api/drive/files/{$pdfFile['id']}/url?download=1", 'token' => $this->tokenFor((int) $u1['user_id'])],
            ['label' => 'dl_png', 'action' => 'http', 'method' => 'GET', 'uri' => "/api/drive/files/{$pngFile['id']}/url?preview=1", 'token' => $this->tokenFor((int) $u2['user_id'])],
            ['label' => 'list_dir', 'action' => 'http', 'method' => 'GET', 'uri' => "/api/drive?unit_id={$balaiUnitId}&folder_id={$zipFolder['id']}", 'token' => $this->tokenFor((int) $u2['user_id'])],
        ]);
        $this->assertSame([200, 200, 200], array_column($rMix['workers'], 'status'));

        $pvPdf = $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$pdfFile['id']}/url?preview=1")->assertStatus(200);
        $this->assertTrue((bool) $pvPdf->json('is_inline'));
        $pvPng = $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$pngFile['id']}/url?preview=1")->assertStatus(200);
        $this->assertTrue((bool) $pvPng->json('is_inline'));

        $wavUrl = (string) $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$wavFile['id']}/url?preview=1")->assertStatus(200)->json('url');
        $mp4Url = (string) $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$mp4File['id']}/url?preview=1")->assertStatus(200)->json('url');
        $this->recorder->registerSecrets([$wavUrl, $mp4Url]);
        $this->assertSame(206, Http::withHeaders(['Range' => 'bytes=0-63'])->get($wavUrl)->status());
        $this->assertSame(206, Http::withHeaders(['Range' => 'bytes=0-63'])->get($mp4Url)->status());

        // Real ZIP folder download
        $zipTokRes = $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/folders/{$zipFolder['id']}/zip-token")->assertStatus(200);
        $zipUrl = (string) $zipTokRes->json('download_url');
        $zipPath = (string) parse_url($zipUrl, PHP_URL_PATH) . '?' . (string) parse_url($zipUrl, PHP_URL_QUERY);
        $this->app['auth']->forgetGuards();
        $zipDownloadResp = $this->withToken($this->tokenFor((int) $u1['user_id']))->get($zipPath);
        $zipDownloadResp->assertStatus(200);
        $zipRaw = (string) $zipDownloadResp->streamedContent();
        $this->assertGreaterThan(100, strlen($zipRaw));
        $this->assertTrue(str_starts_with($zipRaw, "PK\x03\x04"), 'Respon ZIP harus berheader PK valid, bukan 204.');

        // Multipart abort -> verify cleanup & re-init retry
        $mpAbortInit = $this->apiCall((int) $u1['user_id'], 'POST', '/api/drive/upload/init', [
            'name' => 'abort_retry.txt',
            'size' => 53477376,
            'mime' => 'text/plain',
            'unit_id' => $balaiUnitId,
            'is_multipart' => true,
        ])->assertStatus(200);
        $abortId = (string) $mpAbortInit->json('upload_id');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $abortId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_multipart', (string) $mpAbortInit->json('s3_upload_id'), ['s3_key' => (string) $mpAbortInit->json('staging_s3_key')]);
        $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/upload/{$abortId}/abort")->assertStatus(200);

        $retryInit = $this->apiCall((int) $u1['user_id'], 'POST', '/api/drive/upload/init', [
            'name' => 'abort_retry.txt',
            'size' => strlen($txtBytes),
            'mime' => 'text/plain',
            'unit_id' => $balaiUnitId,
        ])->assertStatus(200);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $retryInit->json('upload_id'));
        $this->apiCall((int) $u1['user_id'], 'POST', '/api/drive/upload/' . $retryInit->json('upload_id') . '/abort')->assertStatus(200);

        $this->recordStage5([
            'group' => 'storage_operations',
            'case' => 'preview_range206_zip_and_abort_retry',
            'zip_bytes' => strlen($zipRaw),
            'wav_range_206' => true,
            'mp4_range_206' => true,
            'requirement_status' => 'PASS',
        ]);
    }

    /**
     * 3. Benchmark 47 format validator + batas tepat 50 MiB TEMP_FILE_EXTS.
     */
    private function runValidator47FormatBenchmarkAndBoundary(int $userId, int $unitId, array $fixtures): void
    {
        $runDir = IntegrityAndCleanupService::runDir($this->runId);
        $exts = DriveFileValidator::supportedExtensions();
        $this->assertCount(47, $exts);

        // Benchmark DriveFileValidator::validate() across all 47 formats using valid signatures/samples
        $samples = $this->build47FormatSamples($runDir, $fixtures);
        $latencies = [];
        $validCount = 0;
        foreach ($exts as $ext) {
            $sample = $samples[$ext];
            $t0 = microtime(true);
            $res = DriveFileValidator::validate("sample.{$ext}", substr($sample['bytes'], 0, 65536), $sample['mime'], strlen($sample['bytes']), $sample['path']);
            $latencies[] = (microtime(true) - $t0) * 1000;
            if ($res['valid']) {
                $validCount++;
            } else {
                $this->fail("Format allowlist {$ext} ditolak benchmark validator: " . json_encode($res));
            }
        }
        $this->assertSame(47, $validCount);

        // Negative security probes via validator (PHP, SVG, HTML, EXE, ZIP bomb)
        foreach (DriveFileValidator::BLOCKED_EXTS as $bExt) {
            $bRes = DriveFileValidator::validate("evil.{$bExt}", 'plain', 'text/plain', 5);
            $this->assertFalse($bRes['valid'], "Blocked ext {$bExt} harus ditolak.");
        }

        $this->recordStage5([
            'group' => 'validator_47_and_50mb',
            'case' => 'all_47_allowed_formats_and_24_blocked_exts',
            'allowed_passed' => $validCount,
            'blocked_rejected' => count(DriveFileValidator::BLOCKED_EXTS),
            'max_ms' => round(max($latencies), 3),
            'mean_ms' => round(array_sum($latencies) / count($latencies), 3),
            'requirement_status' => 'PASS',
        ]);

        // Stage 6B 1: DBF null localTempPath (>50 MiB) tidak boleh melempar TypeError
        $dbfCheck = DriveFileValidator::validate('over50.dbf', $samples['dbf']['bytes'], 'application/x-dbf', 52428801, null);
        $this->assertFalse($dbfCheck['valid'], 'DBF >50 MiB tanpa temp file wajib ditolak secara terkontrol.');
        $this->assertSame('dbf_unverifiable_or_too_large', $dbfCheck['reason_code']);
        $this->recordStage5([
            'group' => 'validator_47_and_50mb',
            'case' => 'dbf_null_local_temp_controlled_rejection',
            'reason_code' => $dbfCheck['reason_code'],
            'requirement_status' => 'PASS',
        ]);

        // Helper ringkas subprocess HTTP -d memory_limit=128M untuk lengkap upload
        $runComplete128M = function (string $fname, string $mime, string $path, int $size) use ($runDir, $userId, $unitId): array {
            $init = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
                'name' => $fname,
                'size' => $size,
                'mime' => $mime,
                'unit_id' => $unitId,
            ])->assertStatus(200);
            $upId = (string) $init->json('upload_id');
            $stagingKey = (string) $init->json('staging_s3_key');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $upId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);

            if ((bool) $init->json('is_multipart')) {
                $partSize = (int) $init->json('part_size');
                $parts = (array) $init->json('parts');
                $completed = [];
                foreach ($parts as $p) {
                    $pn = (int) $p['part_number'];
                    $offset = ($pn - 1) * $partSize;
                    $len = min($partSize, $size - $offset);
                    $put = $this->curlStreamPutSlice((string) $p['url'], $path, $offset, $len);
                    $this->assertSame(200, $put['status']);
                    $completed[] = ['PartNumber' => $pn, 'ETag' => $put['etag']];
                }
                $completePayload = ['upload_id' => $upId, 'parts' => $completed];
            } else {
                $put = $this->curlStreamPutSlice((string) $init->json('presigned_url'), $path, 0, $size);
                $this->assertSame(200, $put['status']);
                $completePayload = ['upload_id' => $upId];
            }

            $specFile = $runDir . DIRECTORY_SEPARATOR . 'spec128_' . bin2hex(random_bytes(4)) . '.json';
            $outFile = $runDir . DIRECTORY_SEPARATOR . 'out128_' . bin2hex(random_bytes(4)) . '.log';
            $errFile = $runDir . DIRECTORY_SEPARATOR . 'err128_' . bin2hex(random_bytes(4)) . '.log';
            $this->localTmpPaths[] = $specFile;
            $this->localTmpPaths[] = $outFile;
            $this->localTmpPaths[] = $errFile;

            file_put_contents($specFile, json_encode([
                'label' => $fname,
                'action' => 'http',
                'method' => 'POST',
                'uri' => '/api/drive/upload/complete',
                'token' => $this->tokenFor($userId),
                'payload' => $completePayload,
            ], JSON_UNESCAPED_SLASHES), LOCK_EX);

            $workerScript = str_replace('\\', '/', dirname(__DIR__, 2) . '/Support/DriveE2E/Stage5/concurrency_worker.php');
            $proc = proc_open(
                [PHP_BINARY, '-d', 'memory_limit=128M', '-d', 'variables_order=EGPCS', $workerScript],
                [0 => ['pipe', 'r'], 1 => ['file', $outFile, 'w'], 2 => ['file', $errFile, 'w']],
                $pipes,
                str_replace('\\', '/', base_path()),
                array_merge($this->buildMinimalWindowsEnv(), ['E2E_WORKER_INPUT_FILE' => str_replace('\\', '/', $specFile)])
            );
            fclose($pipes[0]);
            $deadline = microtime(true) + 45.0;
            while (microtime(true) < $deadline) {
                $st = proc_get_status($proc);
                if (! $st['running']) {
                    break;
                }
                usleep(50000);
            }
            $stEnd = proc_get_status($proc);
            if ($stEnd['running']) {
                @shell_exec('taskkill /T /F /PID ' . (int) $stEnd['pid'] . ' >NUL 2>&1');
            }
            $exit = proc_close($proc);
            $stdout = is_file($outFile) ? trim((string) file_get_contents($outFile)) : '';
            $stderr = is_file($errFile) ? trim((string) file_get_contents($errFile)) : '';
            $decoded = json_decode($stdout, true);
            @unlink($specFile);
            @unlink($outFile);
            @unlink($errFile);

            $status = is_array($decoded) ? (int) ($decoded['status'] ?? 0) : 0;
            if ($status === 201 && ! empty($decoded['body']['file']['id'])) {
                $fid = (int) $decoded['body']['file']['id'];
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $fid);
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$fid}")->assertStatus(200);
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$fid}/force")->assertStatus(200);
            } elseif ($status !== 422) {
                $this->apiCall($userId, 'POST', "/api/drive/upload/{$upId}/abort");
            }

            return [
                'exit' => $exit,
                'status' => $status,
                'oom' => str_contains($stdout . $stderr, 'Allowed memory size'),
                'upload_id' => $upId,
                'staging_s3_key' => $stagingKey,
                'body' => $decoded['body'] ?? null,
            ];
        };

        // Stage 6B 2: GeoJSON 49 MiB & 50 MiB di bawah memory_limit=128M ditolak HTTP 422 terkontrol tanpa OOM
        $oom49Path = $runDir . DIRECTORY_SEPARATOR . 'oom_49mib.geojson';
        $this->localTmpPaths[] = $oom49Path;
        $oom49Size = $this->buildCompliantTempFileForBoundary($oom49Path, 'geojson', 49 * 1024 * 1024);
        $resGeo49 = $runComplete128M('oom_49mib.geojson', 'application/geo+json', $oom49Path, $oom49Size);
        @unlink($oom49Path);
        $this->assertSame(0, $resGeo49['exit']);
        $this->assertFalse($resGeo49['oom']);
        $this->assertSame(422, $resGeo49['status']);
        $up49Row = DriveUpload::find($resGeo49['upload_id']);
        $this->assertSame('aborted', $up49Row?->status);
        $this->assertFalse(Storage::disk('drive')->exists($resGeo49['staging_s3_key']));

        // Stage 6B 3: 10 MiB many-objects GeoJSON PASS di bawah memory_limit=128M via native json_validate(), 10 MiB + 1 B => 422
        $jsonManyPath = $runDir . DIRECTORY_SEPARATOR . 'many_9_5mib.geojson';
        $this->localTmpPaths[] = $jsonManyPath;
        $this->writeManyObjectsGeoJsonFile($jsonManyPath, 9 * 1024 * 1024);
        $resMany = $runComplete128M('many_9_5mib.geojson', 'application/geo+json', $jsonManyPath, (int) filesize($jsonManyPath));
        @unlink($jsonManyPath);
        $this->assertSame(0, $resMany['exit']);
        $this->assertFalse($resMany['oom']);
        $this->assertSame(201, $resMany['status']);

        // Stage 6B 4: KML 49 MiB PASS di bawah memory_limit=128M via streaming XMLReader
        $kml49Path = $runDir . DIRECTORY_SEPARATOR . 'stream_49mib.kml';
        $this->localTmpPaths[] = $kml49Path;
        $kml49Size = $this->buildCompliantTempFileForBoundary($kml49Path, 'kml', 49 * 1024 * 1024);
        $resKml49 = $runComplete128M('stream_49mib.kml', 'application/vnd.google-earth.kml+xml', $kml49Path, $kml49Size);
        @unlink($kml49Path);
        $this->assertSame(0, $resKml49['exit']);
        $this->assertFalse($resKml49['oom']);
        $this->assertSame(201, $resKml49['status']);

        // Stage 6B 5: Malformed JSON, deep nesting > 128, nested-only "type" invalid GeoJSON
        $deepPath = $runDir . DIRECTORY_SEPARATOR . 'deep_135.json';
        $this->localTmpPaths[] = $deepPath;
        file_put_contents($deepPath, str_repeat('[', 135) . '1' . str_repeat(']', 135));
        $deepVal = DriveFileValidator::validate('deep_135.json', substr((string) file_get_contents($deepPath), 0, 200), 'application/json', (int) filesize($deepPath), $deepPath);
        $this->assertFalse($deepVal['valid']);
        $this->assertSame('json_max_depth_exceeded', $deepVal['reason_code']);
        @unlink($deepPath);

        $badJsonVal = DriveFileValidator::validate('broken.json', '{"broken":', 'application/json', 10, null);
        $this->assertFalse($badJsonVal['valid']);
        $this->assertSame('json_invalid_syntax', $badJsonVal['reason_code']);

        $nestedOnlyType = '{"meta":{"type":"FeatureCollection"},"features":[]}';
        $nestedVal = DriveFileValidator::validate('fake.geojson', $nestedOnlyType, 'application/geo+json', strlen($nestedOnlyType), null);
        $this->assertFalse($nestedVal['valid']);
        $this->assertSame('geojson_invalid_structure', $nestedVal['reason_code']);

        // Stage 6B 6: Concurrent JSON validations (3 parallel HTTP -d memory_limit=128M)
        $concJsonPath = $runDir . DIRECTORY_SEPARATOR . 'conc_2mib.geojson';
        $this->localTmpPaths[] = $concJsonPath;
        $this->writeManyObjectsGeoJsonFile($concJsonPath, 2 * 1024 * 1024);
        $concJsonBytes = (int) filesize($concJsonPath);
        $concSpecs = [];
        $concUpIds = [];
        for ($ci = 0; $ci < 3; $ci++) {
            $initC = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
                'name' => "conc_{$ci}.geojson", 'size' => $concJsonBytes, 'mime' => 'application/geo+json', 'unit_id' => $unitId,
            ])->assertStatus(200);
            $cUpId = (string) $initC->json('upload_id');
            $concUpIds[] = $cUpId;
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $cUpId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $initC->json('staging_s3_key'));
            $this->assertSame(200, $this->curlStreamPutSlice((string) $initC->json('presigned_url'), $concJsonPath, 0, $concJsonBytes)['status']);
            $concSpecs[] = ['label' => "json_c_{$ci}", 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor($userId), 'payload' => ['upload_id' => $cUpId]];
        }
        $rConcJson = $this->runConcurrentWorkers($this->runId, $concSpecs);
        @unlink($concJsonPath);
        $this->assertSame([201, 201, 201], array_column($rConcJson['workers'], 'status'));
        foreach ($rConcJson['workers'] as $cw) {
            if (! empty($cw['body']['file']['id'])) {
                $fid = (int) $cw['body']['file']['id'];
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$fid}")->assertStatus(200);
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$fid}/force")->assertStatus(200);
            }
        }

        $this->recordStage5([
            'group' => 'validator_47_and_50mb',
            'case' => 'json_128m_validation_and_kml_streaming',
            'geojson_49mib_128m_status' => $resGeo49['status'],
            'geojson_9mib_many_objects_128m_status' => $resMany['status'],
            'kml_49mib_128m_status' => $resKml49['status'],
            'concurrent_json_statuses' => array_column($rConcJson['workers'], 'status'),
            'requirement_status' => 'PASS_WITH_LIMITATION',
            'operational_limitation' => 'JSON/GeoJSON melebihi 10 MiB (10.485.760 B) ditolak HTTP 422 terkontrol (json_inspect_limit_exceeded) demi menjaga PHP memory_limit=128M bebas OOM; KML/GML/GPX divalidasi streaming hingga 50 MiB.',
        ]);

        // Test batas inspeksi pada TEMP_FILE_EXTS end-to-end melalui DriveController:
        // GeoJSON batas aman 10 MiB (10.485.760 B), GIS XML & container lainnya 50 MiB (52.428.800 B), SHP header-only > 50 MiB PASS.
        $exact50 = 52428800; // 50 MiB
        $overBy1 = 52428801; // 50 MiB + 1 B
        $size49 = 49 * 1024 * 1024;
        $size51 = 51 * 1024 * 1024;
        $jsonBelow = DriveFileValidator::MAX_JSON_INSPECT_BYTES - 1024;
        $jsonExact = DriveFileValidator::MAX_JSON_INSPECT_BYTES;
        $jsonOver1 = DriveFileValidator::MAX_JSON_INSPECT_BYTES + 1;

        $exactBoundaryTargets = [
            ['ext' => 'geojson', 'mime' => 'application/geo+json', 'size' => $jsonBelow, 'expect' => 201],
            ['ext' => 'geojson', 'mime' => 'application/geo+json', 'size' => $jsonExact, 'expect' => 201],
            ['ext' => 'geojson', 'mime' => 'application/geo+json', 'size' => $jsonOver1, 'expect' => 422],
            ['ext' => 'geojson', 'mime' => 'application/geo+json', 'size' => $exact50, 'expect' => 422],
            ['ext' => 'kml', 'mime' => 'application/vnd.google-earth.kml+xml', 'size' => $exact50, 'expect' => 201],
            ['ext' => 'kml', 'mime' => 'application/vnd.google-earth.kml+xml', 'size' => $overBy1, 'expect' => 422],
            ['ext' => 'shp', 'mime' => 'application/octet-stream', 'size' => $exact50, 'expect' => 201],
            ['ext' => 'shp', 'mime' => 'application/octet-stream', 'size' => $size51, 'expect' => 201],
            ['ext' => 'zip', 'mime' => 'application/zip', 'size' => $size49, 'expect' => 201],
            ['ext' => 'zip', 'mime' => 'application/zip', 'size' => $size51, 'expect' => 422],
            ['ext' => 'docx', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'size' => $size49, 'expect' => 201],
            ['ext' => 'docx', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'size' => $size51, 'expect' => 422],
            ['ext' => 'xlsx', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'size' => $size49, 'expect' => 201],
            ['ext' => 'xlsx', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'size' => $size51, 'expect' => 422],
            ['ext' => 'kmz', 'mime' => 'application/vnd.google-earth.kmz', 'size' => $size49, 'expect' => 201],
            ['ext' => 'kmz', 'mime' => 'application/vnd.google-earth.kmz', 'size' => $size51, 'expect' => 422],
            ['ext' => 'gpkg', 'mime' => 'application/geopackage+sqlite3', 'size' => $size49, 'expect' => 201],
            ['ext' => 'gpkg', 'mime' => 'application/geopackage+sqlite3', 'size' => $size51, 'expect' => 422],
        ];

        $boundarySummary = [];
        foreach ($exactBoundaryTargets as $spec) {
            $tmp = $runDir . DIRECTORY_SEPARATOR . "bound_{$spec['size']}.{$spec['ext']}";
            $this->localTmpPaths[] = $tmp;
            $actualBytes = $this->buildCompliantTempFileForBoundary($tmp, $spec['ext'], (int) $spec['size']);

            $res = $this->streamUploadLocalFile($userId, $unitId, null, "bound_{$actualBytes}.{$spec['ext']}", $spec['mime'], $tmp, $actualBytes, $spec['expect'] === 422);
            $this->assertSame($spec['expect'], (int) $res['status'], "Boundary {$spec['ext']} size={$actualBytes} expected HTTP {$spec['expect']} got " . json_encode($res));

            if ($spec['expect'] === 422) {
                $upRow = DriveUpload::find($res['upload_id']);
                $this->assertNotNull($upRow);
                $this->assertSame('aborted', $upRow->status);
                $this->assertFalse(Storage::disk('drive')->exists($upRow->staging_s3_key), 'Staging S3 harus terhapus pasca penolakan batas inspeksi.');
            } else {
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$res['file']['id']}")->assertStatus(200);
                $this->apiCall($userId, 'DELETE', "/api/drive/file/{$res['file']['id']}/force")->assertStatus(200);
            }
            @unlink($tmp);
            $boundarySummary[] = "{$spec['ext']}@{$actualBytes}=>{$res['status']}";
        }

        $this->recordStage5([
            'group' => 'validator_47_and_50mb',
            'case' => 'temp_file_exts_50mib_boundary',
            'results' => $boundarySummary,
            'operational_limitation' => 'LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION: ZIP/DOCX/XLSX/KMZ/GPKG/KML > 50 MiB (52.428.800 B) dan JSON/GeoJSON > 10 MiB (10.485.760 B) ditolak HTTP 422 terkontrol sementara staging S3 & reservasi kuota dibersihkan (SHP tetap 201 via validasi header 100-byte).',
            'requirement_status' => 'PASS_WITH_LIMITATION',
        ]);
    }

    /**
     * 4. Audit TTL Presigned URL & Jendela Akses Residual pasca pencabutan.
     */
    private function runPresignedTtlAndRevocationUnderLoad(array $accounts, int $balaiUnitId, array $fixtures): void
    {
        $sa01 = $accounts['SA-01'];
        $u1 = $accounts['USR-BALAI-1'];
        $uTmp = $accounts['TMP-06'];
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);

        $file = $this->stage5UploadBytes((int) $u1['user_id'], 'presign-audit.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $dl = $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$file['id']}/url?download=1")->assertStatus(200);
        $pv = $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$file['id']}/url?preview=1")->assertStatus(200);
        $pubShare = $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/files/{$file['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
        $pubTok = (string) $pubShare->json('share.token');
        $pubDl = $this->anonApiCall('POST', "/api/drive/s/{$pubTok}/download")->assertStatus(200);

        $dlUrl = (string) $dl->json('url');
        $pvUrl = (string) $pv->json('url');
        $pubUrl = (string) $pubDl->json('url');
        $this->recorder->registerSecrets([$dlUrl, $pvUrl, $pubUrl, $pubTok]);

        $this->assertSame(180, $this->extractAmzExpires($dlUrl));
        $this->assertSame(300, $this->extractAmzExpires($pvUrl));
        $this->assertSame(120, $this->extractAmzExpires($pubUrl));

        // 4A. Pencabutan share publik -> endpoint publik langsung 404, URL RustFS pre-issued tetap hidup maks 120s
        $this->apiCall((int) $u1['user_id'], 'DELETE', "/api/drive/shares/{$pubShare->json('share.id')}")->assertStatus(200);
        $this->assertSame(404, $this->anonApiCall('POST', "/api/drive/s/{$pubTok}/download")->status());
        $residualShareStatus = Http::get($pubUrl)->status();

        // 4B. Penonaktifan pengguna (TMP-06) setelah mencetak URL download file pribadi -> API langsung 401/403
        $privFile = $this->stage5UploadBytes((int) $uTmp['user_id'], 'deact-residual.txt', 'text/plain', $txtBytes, null, null);
        $privUrl = (string) $this->apiCall((int) $uTmp['user_id'], 'GET', "/api/drive/files/{$privFile['id']}/url?download=1")->assertStatus(200)->json('url');
        $this->recorder->registerSecrets([$privUrl]);
        $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$uTmp['employee_id']}/lifecycle", [
            'action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString(),
        ])->assertStatus(200);
        $apiAfterDeact = $this->apiCall((int) $uTmp['user_id'], 'GET', "/api/drive/files/{$privFile['id']}/url?download=1")->status();
        $residualDeactStatus = Http::get($privUrl)->status();

        // 4C. Soft-delete vs Hard-purge objek RustFS
        $this->apiCall((int) $u1['user_id'], 'DELETE', "/api/drive/file/{$file['id']}")->assertStatus(200);
        $apiAfterTrash = $this->apiCall((int) $u1['user_id'], 'GET', "/api/drive/files/{$file['id']}/url?download=1")->status();
        $rustfsAfterTrash = Http::get($dlUrl)->status();
        $this->apiCall((int) $u1['user_id'], 'DELETE', "/api/drive/file/{$file['id']}/force")->assertStatus(200);
        $rustfsAfterForce = Http::get($dlUrl)->status();
        $this->assertSame(404, $rustfsAfterForce);

        $this->recordStage5([
            'group' => 'presign_and_revocation',
            'case' => 'ttls_and_residual_windows',
            'ttl_download_s' => 180,
            'ttl_preview_s' => 300,
            'ttl_public_s' => 120,
            'ttl_upload_s' => 900,
            'ttl_zip_s' => 900,
            'api_after_share_revoke' => 404,
            'residual_rustfs_after_share_revoke' => $residualShareStatus,
            'api_after_user_deactivate' => $apiAfterDeact,
            'residual_rustfs_after_user_deactivate' => $residualDeactStatus,
            'api_after_trash' => $apiAfterTrash,
            'residual_rustfs_after_trash' => $rustfsAfterTrash,
            'rustfs_after_force_purge' => $rustfsAfterForce,
            'requirement_status' => 'PASS',
        ]);
    }

    private function extractAmzExpires(string $url): int
    {
        $query = (string) parse_url($url, PHP_URL_QUERY);
        parse_str($query, $params);
        return (int) ($params['X-Amz-Expires'] ?? 0);
    }

    private function createStreamedTextFile(string $path, int $size, string $prefix): string
    {
        $block = str_repeat("{$prefix}-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ\n", 2048);
        $fh = fopen($path, 'wb');
        $ctx = hash_init('sha256');
        $written = 0;
        while ($written < $size) {
            $take = min(strlen($block), $size - $written);
            $slice = $take === strlen($block) ? $block : substr($block, 0, $take);
            fwrite($fh, $slice);
            hash_update($ctx, $slice);
            $written += $take;
        }
        fclose($fh);
        return hash_final($ctx);
    }

    /**
     * @return array{ok: bool, is_multipart?: bool, parts_count?: int, status?: int, error?: string, upload_id?: string, file?: array<string,mixed>, init_ms?: float, put_ms?: float, complete_ms?: float}
     */
    private function streamUploadLocalFile(
        int $userId,
        int $unitId,
        ?int $folderId,
        string $filename,
        string $mime,
        string $localPath,
        int $size,
        bool $expectValidationFail = false
    ): array {
        $tInit = microtime(true);
        $init = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
            'name' => $filename,
            'size' => $size,
            'mime' => $mime,
            'folder_id' => $folderId,
            'unit_id' => $unitId,
        ]);
        $initMs = round((microtime(true) - $tInit) * 1000, 2);
        if ($init->status() !== 200) {
            return ['ok' => false, 'status' => $init->status(), 'error' => (string) $init->json('message')];
        }

        $uploadId = (string) $init->json('upload_id');
        $stagingKey = (string) $init->json('staging_s3_key');
        $finalKey = (string) $init->json('final_s3_key');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);
        if ($finalKey !== '') {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $finalKey);
        }

        $isMultipart = (bool) $init->json('is_multipart');
        $tPut = microtime(true);
        $completePayload = ['upload_id' => $uploadId];

        if ($isMultipart) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_multipart', (string) $init->json('s3_upload_id'), ['s3_key' => $stagingKey]);
            $partSize = (int) $init->json('part_size', 25 * 1024 * 1024);
            $parts = (array) $init->json('parts');
            $etags = [];
            foreach ($parts as $p) {
                $pNum = (int) $p['part_number'];
                $offset = ($pNum - 1) * $partSize;
                $len = min($partSize, $size - $offset);
                $res = $this->curlStreamPutSlice((string) $p['url'], $localPath, $offset, $len);
                if ($res['status'] < 200 || $res['status'] >= 300 || $res['etag'] === '') {
                    return ['ok' => false, 'upload_id' => $uploadId, 'status' => $res['status'], 'error' => "Part {$pNum} PUT gagal: {$res['error']}"];
                }
                $etags[] = ['PartNumber' => $pNum, 'ETag' => $res['etag']];
            }
            $completePayload['parts'] = $etags;
            $partsCount = count($parts);
        } else {
            $res = $this->curlStreamPutSlice((string) $init->json('presigned_url'), $localPath, 0, $size);
            if ($res['status'] < 200 || $res['status'] >= 300) {
                return ['ok' => false, 'upload_id' => $uploadId, 'status' => $res['status'], 'error' => "Single PUT gagal: {$res['error']}"];
            }
            $partsCount = 1;
        }
        $putMs = round((microtime(true) - $tPut) * 1000, 2);

        $tComp = microtime(true);
        $comp = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', $completePayload);
        $compMs = round((microtime(true) - $tComp) * 1000, 2);
        $timingsRaw = (string) ($comp->headers->get('X-Drive-Complete-Timings') ?? '');
        $stageTimings = $timingsRaw !== '' ? json_decode($timingsRaw, true) : null;
        if ($expectValidationFail && $comp->status() === 422) {
            return ['ok' => true, 'upload_id' => $uploadId, 'status' => 422, 'is_multipart' => $isMultipart, 'parts_count' => $partsCount, 'init_ms' => $initMs, 'put_ms' => $putMs, 'complete_ms' => $compMs, 'stage_timings' => $stageTimings];
        }
        if ($comp->status() !== 201) {
            return ['ok' => false, 'upload_id' => $uploadId, 'status' => $comp->status(), 'error' => (string) $comp->json('message')];
        }
        $file = (array) $comp->json('file');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $file['id']);

        return [
            'ok' => true,
            'upload_id' => $uploadId,
            'status' => 201,
            'file' => $file,
            'is_multipart' => $isMultipart,
            'parts_count' => $partsCount,
            'init_ms' => $initMs,
            'put_ms' => $putMs,
            'complete_ms' => $compMs,
            'stage_timings' => $stageTimings,
        ];
    }

    /**
     * @return array{status: int, etag: string, error: string}
     */
    private function curlStreamPutSlice(string $url, string $localPath, int $offset, int $length): array
    {
        $fh = fopen($localPath, 'rb');
        fseek($fh, $offset);
        $remaining = $length;
        $respHeaders = '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_UPLOAD => true,
            CURLOPT_CUSTOMREQUEST => 'PUT',
            CURLOPT_INFILESIZE => $length,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 90,
            CURLOPT_HTTPHEADER => ['Expect:'],
            CURLOPT_READFUNCTION => static function ($ch, $fd, int $readMax) use ($fh, &$remaining): string {
                if ($remaining <= 0) {
                    return '';
                }
                $buf = fread($fh, min($readMax, $remaining));
                if ($buf === false) {
                    return '';
                }
                $remaining -= strlen($buf);
                return $buf;
            },
            CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$respHeaders): int {
                $respHeaders .= $line;
                return strlen($line);
            },
        ]);
        curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        fclose($fh);

        $etag = '';
        if (preg_match('/^ETag:\s*"?([^\r\n"]+)"?/im', $respHeaders, $m)) {
            $etag = trim($m[1]);
        }

        return ['status' => $status, 'etag' => $etag, 'error' => $err];
    }

    /**
     * @return array{status: int, body: string}
     */
    private function curlRangeGet(string $url, int $start, int $end): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => ["Range: bytes={$start}-{$end}"],
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 30,
        ]);
        $body = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ['status' => $status, 'body' => $body];
    }

    /**
     * @return array<string, array{bytes: string, mime: string, path: ?string}>
     */
    private function build47FormatSamples(string $runDir, array $fixtures): array
    {
        $zipBytes = (string) file_get_contents($fixtures['zip_valid']['path']);
        $docxBytes = (string) file_get_contents($fixtures['docx_valid']['path']);
        $xlsxBytes = (string) file_get_contents($fixtures['xlsx_valid']['path']);
        $kmzBytes = $this->makeSimpleZipBytes($runDir . DIRECTORY_SEPARATOR . 'b47_tmp.kmz', ['doc.kml' => '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>E2E</name></Document></kml>']);
        $pptxBytes = $this->makeSimpleZipBytes($runDir . DIRECTORY_SEPARATOR . 'b47_tmp.pptx', ['[Content_Types].xml' => '<Types/>', 'ppt/presentation.xml' => '<presentation/>']);
        $odtBytes = $this->makeSimpleOdfBytes($runDir . DIRECTORY_SEPARATOR . 'b47_tmp.odt', 'application/vnd.oasis.opendocument.text');
        $odsBytes = $this->makeSimpleOdfBytes($runDir . DIRECTORY_SEPARATOR . 'b47_tmp.ods', 'application/vnd.oasis.opendocument.spreadsheet');
        $odpBytes = $this->makeSimpleOdfBytes($runDir . DIRECTORY_SEPARATOR . 'b47_tmp.odp', 'application/vnd.oasis.opendocument.presentation');
        $oleWord = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" . str_repeat("\x00", 512) . mb_convert_encoding('WordDocument', 'UTF-16LE', 'UTF-8');
        $oleXls = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" . str_repeat("\x00", 512) . mb_convert_encoding('Workbook', 'UTF-16LE', 'UTF-8');
        $olePpt = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" . str_repeat("\x00", 512) . mb_convert_encoding('PowerPoint Document', 'UTF-16LE', 'UTF-8');
        $docPath = $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.doc';
        $xlsPath = $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.xls';
        $pptPath = $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.ppt';
        file_put_contents($docPath, $oleWord, LOCK_EX);
        file_put_contents($xlsPath, $oleXls, LOCK_EX);
        file_put_contents($pptPath, $olePpt, LOCK_EX);
        $this->localTmpPaths[] = $docPath;
        $this->localTmpPaths[] = $xlsPath;
        $this->localTmpPaths[] = $pptPath;
        $shpBytes = $this->makeShpBytes(128);
        $dbfBytes = $this->makeDbfBytes();
        $dbfPath = $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.dbf';
        file_put_contents($dbfPath, $dbfBytes, LOCK_EX);
        $this->localTmpPaths[] = $dbfPath;
        $gpkgPath = $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.gpkg';
        $this->localTmpPaths[] = $gpkgPath;
        $this->makeGpkgFile($gpkgPath, 4096);
        $gpkgBytes = (string) file_get_contents($gpkgPath);

        $map = [
            'pdf' => ['bytes' => (string) file_get_contents($fixtures['pdf_valid']['path']), 'mime' => 'application/pdf', 'path' => null],
            'doc' => ['bytes' => $oleWord, 'mime' => 'application/msword', 'path' => $docPath],
            'docx' => ['bytes' => $docxBytes, 'mime' => 'application/zip', 'path' => $fixtures['docx_valid']['path']],
            'odt' => ['bytes' => $odtBytes, 'mime' => 'application/zip', 'path' => $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.odt'],
            'txt' => ['bytes' => 'Plain E2E text sample', 'mime' => 'text/plain', 'path' => null],
            'rtf' => ['bytes' => '{\rtf1\ansi E2E RTF sample}', 'mime' => 'application/rtf', 'path' => null],
            'xls' => ['bytes' => $oleXls, 'mime' => 'application/vnd.ms-excel', 'path' => $xlsPath],
            'xlsx' => ['bytes' => $xlsxBytes, 'mime' => 'application/zip', 'path' => $fixtures['xlsx_valid']['path']],
            'ods' => ['bytes' => $odsBytes, 'mime' => 'application/zip', 'path' => $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.ods'],
            'csv' => ['bytes' => "id,nama\n1,Balai\n", 'mime' => 'text/csv', 'path' => null],
            'ppt' => ['bytes' => $olePpt, 'mime' => 'application/vnd.ms-powerpoint', 'path' => $pptPath],
            'pptx' => ['bytes' => $pptxBytes, 'mime' => 'application/zip', 'path' => $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.pptx'],
            'odp' => ['bytes' => $odpBytes, 'mime' => 'application/zip', 'path' => $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.odp'],
            'jpg' => ['bytes' => (string) file_get_contents($fixtures['jpg_valid']['path']), 'mime' => 'image/jpeg', 'path' => null],
            'jpeg' => ['bytes' => (string) file_get_contents($fixtures['jpg_valid']['path']), 'mime' => 'image/jpeg', 'path' => null],
            'png' => ['bytes' => (string) file_get_contents($fixtures['png_valid']['path']), 'mime' => 'image/png', 'path' => null],
            'webp' => ['bytes' => "RIFF\x18\x00\x00\x00WEBP" . str_repeat("\x00", 16), 'mime' => 'image/webp', 'path' => null],
            'gif' => ['bytes' => "GIF89a\x01\x00\x01\x00\x00\x00\x00;", 'mime' => 'image/gif', 'path' => null],
            'bmp' => ['bytes' => "BM\x3E\x00\x00\x00\x00\x00\x00\x00\x3E\x00\x00\x00\x28\x00\x00\x00" . str_repeat("\x00", 44), 'mime' => 'image/bmp', 'path' => null],
            'tif' => ['bytes' => "II*\x00\x08\x00\x00\x00" . str_repeat("\x00", 16), 'mime' => 'image/tiff', 'path' => null],
            'tiff' => ['bytes' => "II*\x00\x08\x00\x00\x00" . str_repeat("\x00", 16), 'mime' => 'image/tiff', 'path' => null],
            'mp3' => ['bytes' => "ID3\x03\x00\x00\x00\x00\x00\x00\xFF\xFB\x90\x00" . str_repeat("\x00", 32), 'mime' => 'audio/mpeg', 'path' => null],
            'wav' => ['bytes' => (string) file_get_contents($fixtures['wav_valid']['path']), 'mime' => 'audio/wav', 'path' => null],
            'm4a' => ['bytes' => "\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A isom", 'mime' => 'audio/mp4', 'path' => null],
            'aac' => ['bytes' => "\xFF\xF1\x50\x80\x02\x1F\xFC" . str_repeat("\x00", 16), 'mime' => 'audio/aac', 'path' => null],
            'ogg' => ['bytes' => "OggS\x00\x02" . str_repeat("\x00", 22) . "OpusHead", 'mime' => 'audio/ogg', 'path' => null],
            'flac' => ['bytes' => "fLaC\x00\x00\x00\x22" . str_repeat("\x00", 34), 'mime' => 'audio/flac', 'path' => null],
            'mp4' => ['bytes' => "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom", 'mime' => 'video/mp4', 'path' => null],
            'mov' => ['bytes' => "\x00\x00\x00\x14ftypqt  \x00\x00\x02\x00qt  ", 'mime' => 'video/quicktime', 'path' => null],
            'avi' => ['bytes' => "RIFF\x20\x00\x00\x00AVI " . str_repeat("\x00", 24), 'mime' => 'video/x-msvideo', 'path' => null],
            'mkv' => ['bytes' => "\x1A\x45\xDF\xA3\x93\x42\x82\x88matroska" . str_repeat("\x00", 16), 'mime' => 'video/x-matroska', 'path' => null],
            'webm' => ['bytes' => "\x1A\x45\xDF\xA3\x93\x42\x82\x84webm" . str_repeat("\x00", 16), 'mime' => 'video/webm', 'path' => null],
            'zip' => ['bytes' => $zipBytes, 'mime' => 'application/zip', 'path' => $fixtures['zip_valid']['path']],
            'rar' => ['bytes' => "Rar!\x1A\x07\x01\x00" . str_repeat("\x00", 16), 'mime' => 'application/vnd.rar', 'path' => null],
            '7z' => ['bytes' => "7z\xBC\xAF\x27\x1C\x00\x04" . str_repeat("\x00", 24), 'mime' => 'application/x-7z-compressed', 'path' => null],
            'kml' => ['bytes' => '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>KML</name></Document></kml>', 'mime' => 'application/xml', 'path' => null],
            'kmz' => ['bytes' => $kmzBytes, 'mime' => 'application/zip', 'path' => $runDir . DIRECTORY_SEPARATOR . 'b47_tmp.kmz'],
            'gpx' => ['bytes' => '<gpx version="1.1"><trk><name>Patroli</name></trk></gpx>', 'mime' => 'application/xml', 'path' => null],
            'geojson' => ['bytes' => '{"type":"FeatureCollection","features":[]}', 'mime' => 'application/json', 'path' => null],
            'shp' => ['bytes' => $shpBytes, 'mime' => 'application/octet-stream', 'path' => null],
            'shx' => ['bytes' => $shpBytes, 'mime' => 'application/octet-stream', 'path' => null],
            'dbf' => ['bytes' => $dbfBytes, 'mime' => 'application/x-dbf', 'path' => $dbfPath],
            'prj' => ['bytes' => 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]]]', 'mime' => 'text/plain', 'path' => null],
            'cpg' => ['bytes' => 'UTF-8', 'mime' => 'text/plain', 'path' => null],
            'gpkg' => ['bytes' => $gpkgBytes, 'mime' => 'application/x-sqlite3', 'path' => $gpkgPath],
            'gml' => ['bytes' => '<gml:FeatureCollection xmlns:gml="http://www.opengis.net/gml/3.2"></gml:FeatureCollection>', 'mime' => 'application/xml', 'path' => null],
            'json' => ['bytes' => '{"ok":true}', 'mime' => 'application/json', 'path' => null],
        ];

        foreach ($map as $item) {
            if ($item['path'] && str_contains(basename($item['path']), 'b47_tmp.')) {
                $this->localTmpPaths[] = $item['path'];
            }
        }

        return $map;
    }

    private function buildCompliantTempFileForBoundary(string $path, string $ext, int $targetSize): int
    {
        if ($ext === 'geojson') {
            $head = '{"type":"FeatureCollection","features":[],"pad":"';
            $tail = '"}';
            $padLen = max(0, $targetSize - strlen($head) - strlen($tail));
            $this->writeRepeatedStreamFile($path, $head, 'A', $padLen, $tail);
            return (int) filesize($path);
        }
        if ($ext === 'kml') {
            $head = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>';
            $tail = '</Document></kml>';
            $pmOpen = '<Placemark><description>';
            $pmClose = '</description></Placemark>';
            $fh = fopen($path, 'wb');
            fwrite($fh, $head);
            $rem = max(0, $targetSize - strlen($head) - strlen($tail));
            $maxBody = 8192;
            while ($rem > 0) {
                $overhead = strlen($pmOpen) + strlen($pmClose);
                if ($rem <= $overhead) {
                    fwrite($fh, str_repeat(' ', $rem));
                    break;
                }
                $bodyLen = min($maxBody, $rem - $overhead);
                fwrite($fh, $pmOpen . str_repeat('K', $bodyLen) . $pmClose);
                $rem -= ($overhead + $bodyLen);
            }
            fwrite($fh, $tail);
            fclose($fh);
            return (int) filesize($path);
        }
        if ($ext === 'shp') {
            $size = $targetSize % 2 === 0 ? $targetSize : $targetSize - 1;
            $fh = fopen($path, 'wb');
            fwrite($fh, $this->makeShpBytes($size, true));
            $rem = $size - 100;
            $chunk = str_repeat("\x00", 1024 * 1024);
            while ($rem > 0) {
                $take = min($rem, strlen($chunk));
                fwrite($fh, $take === strlen($chunk) ? $chunk : substr($chunk, 0, $take));
                $rem -= $take;
            }
            fclose($fh);
            return $size;
        }
        if ($ext === 'gpkg') {
            $this->makeGpkgFile($path, $targetSize);
            return (int) filesize($path);
        }

        // ZIP-family: gunakan ZipArchive CM_STORE agar rasio kompresi 1x (<< 100x) dan uncompressed < 256 MiB
        $payloadBlobPath = $path . '.blob.bin';
        $this->localTmpPaths[] = $payloadBlobPath;
        $fh = fopen($payloadBlobPath, 'wb');
        $rem = max(1024, $targetSize - 8192);
        $chunk = str_repeat('BKSDA_E2E_STORE_SEGMENT_0123456789ABCDEF_', 25000);
        while ($rem > 0) {
            $take = min($rem, strlen($chunk));
            fwrite($fh, $take === strlen($chunk) ? $chunk : substr($chunk, 0, $take));
            $rem -= $take;
        }
        fclose($fh);

        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        if ($ext === 'zip') {
            $zip->addFromString('README.txt', 'BKSDA Boundary Archive');
        } elseif ($ext === 'docx') {
            $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
            $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document/>');
        } elseif ($ext === 'xlsx') {
            $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
            $zip->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook/>');
        } elseif ($ext === 'kmz') {
            $zip->addFromString('doc.kml', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Boundary</name></Document></kml>');
        }
        $zip->addFile($payloadBlobPath, 'payload.bin');
        $zip->setCompressionName('payload.bin', ZipArchive::CM_STORE);
        $zip->close();
        @unlink($payloadBlobPath);

        return (int) filesize($path);
    }

    private function writeRepeatedStreamFile(string $path, string $head, string $fillChar, int $fillLen, string $tail): void
    {
        $fh = fopen($path, 'wb');
        fwrite($fh, $head);
        $chunk = str_repeat($fillChar, 1024 * 1024);
        $rem = $fillLen;
        while ($rem > 0) {
            $take = min($rem, strlen($chunk));
            fwrite($fh, $take === strlen($chunk) ? $chunk : substr($chunk, 0, $take));
            $rem -= $take;
        }
        fwrite($fh, $tail);
        fclose($fh);
    }

    private function writeManyObjectsGeoJsonFile(string $path, int $approxTargetSize): void
    {
        $head = '{"type":"FeatureCollection","features":[';
        $item = '{"type":"Feature","geometry":{"type":"Point","coordinates":[117.1,-0.5]},"properties":{"k":1}},';
        $last = '{"type":"Feature","geometry":{"type":"Point","coordinates":[117.1,-0.5]},"properties":{"k":1}}]}';
        $fh = fopen($path, 'wb');
        fwrite($fh, $head);
        $written = strlen($head);
        $iLen = strlen($item);
        while ($written + $iLen + strlen($last) < $approxTargetSize) {
            fwrite($fh, $item);
            $written += $iLen;
        }
        fwrite($fh, $last);
        fclose($fh);
    }

    private function makeSimpleZipBytes(string $path, array $entries): string
    {
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        foreach ($entries as $name => $content) {
            $zip->addFromString($name, $content);
        }
        $zip->close();
        return (string) file_get_contents($path);
    }

    private function makeSimpleOdfBytes(string $path, string $mimetype): string
    {
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString('mimetype', $mimetype);
        $zip->setCompressionName('mimetype', ZipArchive::CM_STORE);
        $zip->addFromString('content.xml', '<office:document-content/>');
        $zip->close();
        return (string) file_get_contents($path);
    }

    private function makeShpBytes(int $totalBytes, bool $headerOnly = false): string
    {
        $buf = str_repeat("\x00", 100);
        $buf = substr_replace($buf, pack('N', 9994), 0, 4);
        $buf = substr_replace($buf, pack('N', intdiv($totalBytes, 2)), 24, 4);
        $buf = substr_replace($buf, pack('V', 1000), 28, 4);
        $buf = substr_replace($buf, pack('V', 1), 32, 4);
        return $headerOnly ? $buf : ($buf . str_repeat("\x00", max(0, $totalBytes - 100)));
    }

    private function makeDbfBytes(): string
    {
        $hdr = "\x03\x26\x0B\x1A" . pack('V', 0) . pack('v', 34) . pack('v', 8) . str_repeat("\x00", 20);
        return $hdr . str_repeat("\x00", 1) . "\x0D";
    }

    private function makeGpkgFile(string $path, int $approxTargetSize): void
    {
        if (is_file($path)) {
            @unlink($path);
        }
        $pdo = new \PDO('sqlite:' . $path, null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
        $pdo->exec('CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT, srs_id INTEGER PRIMARY KEY)');
        $pdo->exec('CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT)');
        if ($approxTargetSize > 65536) {
            $pdo->exec('CREATE TABLE pad_data (id INTEGER PRIMARY KEY, chunk BLOB)');
            $stmt = $pdo->prepare('INSERT INTO pad_data (chunk) VALUES (?)');
            $blob = str_repeat('G', 1024 * 1024);
            $count = $approxTargetSize <= 52428800
                ? max(1, (int) floor(($approxTargetSize - 524288) / (1024 * 1024)))
                : (int) ceil($approxTargetSize / (1024 * 1024));
            $pdo->beginTransaction();
            for ($i = 0; $i < $count; $i++) {
                $stmt->execute([$blob]);
            }
            $pdo->commit();
        }
        unset($pdo);
    }
}
