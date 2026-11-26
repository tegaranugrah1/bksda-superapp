<?php

namespace Tests\Integration\DriveE2E;

use Aws\S3\S3Client;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

class Stage2InfraPreflightE2eTest extends TestCase
{
    #[Test]
    public function live_e2e_infrastructure_passes_all_22_safety_guard_checks(): void
    {
        $report = E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);

        $this->assertTrue($report['passed']);
        $this->assertSame(0, $report['failed_count']);
        $this->assertCount(22, $report['checks']);

        $outPath = IntegrityAndCleanupService::storageRoot() . DIRECTORY_SEPARATOR . 'runs' . DIRECTORY_SEPARATOR . 'stage2-sg-checklist.json';
        $tmpPath = $outPath . '.tmp';
        file_put_contents($tmpPath, json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        rename($tmpPath, $outPath);
    }

    #[Test]
    public function organization_discovery_validates_canonical_4_offices_14_resorts_8_rooms(): void
    {
        $topology = OrganizationDiscovery::discoverAndValidate();

        $this->assertSame(4, $topology['summary']['drive_units']);
        $this->assertSame(4, $topology['summary']['offices']);
        $this->assertSame(14, $topology['summary']['resorts']);
        $this->assertSame(8, $topology['summary']['rooms']);
        $this->assertSame(26, $topology['summary']['total_active_locations']);
        $this->assertSame(26, $topology['summary']['synced_org_folders']);
        $this->assertSame(0, $topology['summary']['orphan_org_folders']);
        $this->assertSame(4, $topology['summary']['skw_1_resorts']);
        $this->assertSame(5, $topology['summary']['skw_2_resorts']);
        $this->assertSame(5, $topology['summary']['skw_3_resorts']);
    }

    #[Test]
    public function fixtures_47_accounts_lock_presign_multipart_interrupted_recovery_and_cleanup_work_end_to_end(): void
    {
        $runId = 'stage2_int_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $deadRunId = 'sim_dead_manifest_' . bin2hex(random_bytes(3));
        $deadNoManifestRunId = 'sim_dead_pending_' . bin2hex(random_bytes(3));

        $s3Client = new S3Client([
            'version' => 'latest',
            'region' => (string) config('filesystems.disks.drive.region', 'us-east-1'),
            'endpoint' => (string) config('filesystems.disks.drive.endpoint'),
            'use_path_style_endpoint' => true,
            'http' => ['connect_timeout' => 5, 'timeout' => 15],
            'credentials' => [
                'key' => (string) config('filesystems.disks.drive.key'),
                'secret' => (string) config('filesystems.disks.drive.secret'),
            ],
        ]);
        $driveBucket = (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e');

        IntegrityAndCleanupService::acquireRunLock($runId, 'INTEGRATION_E2E');

        try {
            // 1. Run lock contention check
            $lockBlocked = false;
            try {
                IntegrityAndCleanupService::acquireRunLock($runId . '_concurrent');
            } catch (\RuntimeException) {
                $lockBlocked = true;
            }
            $this->assertTrue($lockBlocked, 'Run lock seharusnya menolak run paralel kedua.');

            // 2. Synthetic Fixture Factory
            $fixturesDir = IntegrityAndCleanupService::runDir($runId) . DIRECTORY_SEPARATOR . 'fixtures';
            $fixtures = SyntheticFixtureFactory::createStandardSuite($runId, $fixturesDir);
            $this->assertGreaterThanOrEqual(12, count($fixtures));
            foreach ($fixtures as $item) {
                $this->assertFileExists($item['path']);
                $this->assertSame(64, strlen($item['sha256']));
            }

            // 3. Account Registry Builder (41 baseline + 6 temporary = 47)
            $provisioned = AccountRegistryBuilder::provision($runId, true);
            $this->assertCount(47, $provisioned['accounts']);
            $this->assertCount(47, $provisioned['credentials']);

            $registryRaw = (string) file_get_contents($provisioned['registry_path']);
            $this->assertStringNotContainsString($provisioned['credentials']['SA-01']['password'], $registryRaw);
            $this->assertStringNotContainsString($provisioned['credentials']['ADM-BALAI']['password'], $registryRaw);

            // Tulis atomic manifest dalam status running + PID aktif proses ini
            IntegrityAndCleanupService::writeManifestAtomic($runId, [
                'status' => 'running',
                'pid' => getmypid(),
                'profile' => 'INTEGRATION_E2E',
                'resources' => [
                    'user_ids' => array_values(array_column($provisioned['accounts'], 'user_id')),
                ],
            ]);

            // 4. RustFS single-part presigned PUT, anon 403 check, & presigned GET checksum
            $singleKey = "e2e-smoke/{$runId}/single.txt";
            $singleBytes = (string) file_get_contents($fixtures['txt_valid']['path']);
            $singleSha = $fixtures['txt_valid']['sha256'];
            IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', $singleKey, ['bucket' => $driveBucket]);

            $putSigned = Storage::disk('drive_signer')->temporaryUploadUrl($singleKey, now()->addMinutes(15));
            $putUrl = is_array($putSigned) ? (string) ($putSigned['url'] ?? '') : (string) $putSigned;
            $this->assertStringStartsWith('http://127.0.0.1:9012/bksda-drive-e2e/', $putUrl);

            $putRes = Http::withBody($singleBytes, 'text/plain')->put($putUrl);
            $this->assertTrue($putRes->successful(), 'Presigned PUT ke RustFS E2E gagal: ' . $putRes->status());

            $anonRes = Http::get("http://127.0.0.1:9012/{$driveBucket}/{$singleKey}");
            $this->assertSame(403, $anonRes->status(), 'Akses anonim ke bucket private E2E wajib ditolak 403.');

            $getUrl = Storage::disk('drive_signer')->temporaryUrl($singleKey, now()->addMinutes(5));
            $getRes = Http::get($getUrl);
            $this->assertSame(200, $getRes->status());
            $this->assertSame($singleSha, hash('sha256', $getRes->body()));

            // 5. RustFS real 2-part multipart upload (5 MiB + 128 KiB) via presigned UploadPart URLs
            $multiKey = "e2e-smoke/{$runId}/multipart-2parts.bin";
            $part1Bytes = SyntheticFixtureFactory::makeDeterministicBuffer(5 * 1024 * 1024, $runId . ':p1');
            $part2Bytes = SyntheticFixtureFactory::makeDeterministicBuffer(128 * 1024, $runId . ':p2');
            $combinedSha = hash('sha256', $part1Bytes . $part2Bytes);
            IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', $multiKey, ['bucket' => $driveBucket]);

            $mpCreate = $s3Client->createMultipartUpload([
                'Bucket' => $driveBucket,
                'Key' => $multiKey,
                'ContentType' => 'application/octet-stream',
            ]);
            $s3UploadId = (string) $mpCreate['UploadId'];
            IntegrityAndCleanupService::appendPendingResource($runId, 's3_multipart', $s3UploadId, [
                'bucket' => $driveBucket,
                's3_key' => $multiKey,
            ]);

            $signerClient = Storage::disk('drive_signer')->getClient();
            $completedParts = [];
            foreach ([1 => $part1Bytes, 2 => $part2Bytes] as $partNumber => $chunk) {
                $cmd = $signerClient->getCommand('UploadPart', [
                    'Bucket' => $driveBucket,
                    'Key' => $multiKey,
                    'UploadId' => $s3UploadId,
                    'PartNumber' => $partNumber,
                ]);
                $partReq = $signerClient->createPresignedRequest($cmd, '+15 minutes');
                $partRes = Http::withBody($chunk, 'application/octet-stream')->put((string) $partReq->getUri());
                $this->assertTrue($partRes->successful(), "Multipart UploadPart #{$partNumber} gagal: " . $partRes->status());
                $etag = $partRes->header('ETag');
                $this->assertNotEmpty($etag);
                $completedParts[] = ['PartNumber' => $partNumber, 'ETag' => $etag];
            }

            $s3Client->completeMultipartUpload([
                'Bucket' => $driveBucket,
                'Key' => $multiKey,
                'UploadId' => $s3UploadId,
                'MultipartUpload' => ['Parts' => $completedParts],
            ]);

            $mpGetUrl = Storage::disk('drive_signer')->temporaryUrl($multiKey, now()->addMinutes(5));
            $mpGetRes = Http::get($mpGetUrl);
            $this->assertSame(200, $mpGetRes->status());
            $this->assertSame($combinedSha, hash('sha256', $mpGetRes->body()));

            // 6. Simulasi interrupted runs (1 dengan manifest PID mati, 1 tanpa manifest hanya pending NDJSON)
            //    dan verifikasi recoverInterruptedRuns membersihkan keduanya TANPA menyentuh active $runId.
            $deadUser1 = 'E2E_DEAD_' . bin2hex(random_bytes(3));
            $deadS3Key1 = "e2e-smoke/{$deadRunId}/orphan.txt";
            IntegrityAndCleanupService::appendPendingResource($deadRunId, 'user_username', $deadUser1);
            IntegrityAndCleanupService::appendPendingResource($deadRunId, 's3_key', $deadS3Key1, ['bucket' => $driveBucket]);
            DB::table('users')->insert([
                'name' => 'Dead Interrupted User 1',
                'username' => $deadUser1,
                'email' => strtolower($deadUser1) . '@e2e.bksda.invalid',
                'password' => '$2y$04$e2eDummyHashForDeadInterruptedProbe0000000000000000',
                'role' => 'pegawai',
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $s3Client->putObject(['Bucket' => $driveBucket, 'Key' => $deadS3Key1, 'Body' => 'orphan1']);
            IntegrityAndCleanupService::writeManifestAtomic($deadRunId, [
                'status' => 'interrupted',
                'pid' => 999999,
            ]);

            // Crash sebelum manifest sempat ditulis -> hanya pending-resources.ndjson
            $deadUser2 = 'E2E_CRASH_' . bin2hex(random_bytes(3));
            $deadS3Key2 = "e2e-smoke/{$deadNoManifestRunId}/crash.txt";
            IntegrityAndCleanupService::appendPendingResource($deadNoManifestRunId, 'user_username', $deadUser2);
            IntegrityAndCleanupService::appendPendingResource($deadNoManifestRunId, 's3_key', $deadS3Key2, ['bucket' => $driveBucket]);
            DB::table('users')->insert([
                'name' => 'Dead Crash Pending User 2',
                'username' => $deadUser2,
                'email' => strtolower($deadUser2) . '@e2e.bksda.invalid',
                'password' => '$2y$04$e2eDummyHashForDeadInterruptedProbe0000000000000000',
                'role' => 'pegawai',
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $s3Client->putObject(['Bucket' => $driveBucket, 'Key' => $deadS3Key2, 'Body' => 'orphan2']);

            $recReport = IntegrityAndCleanupService::recoverInterruptedRuns($runId);
            $recoveredRunIds = array_column($recReport['recovered'], 'run_id');
            $this->assertContains($deadRunId, $recoveredRunIds);
            $this->assertContains($deadNoManifestRunId, $recoveredRunIds);
            $this->assertContains($runId, $recReport['skipped_active']);

            $this->assertSame(0, DB::table('users')->whereIn('username', [$deadUser1, $deadUser2])->count());
            $this->assertFalse($s3Client->doesObjectExist($driveBucket, $deadS3Key1));
            $this->assertFalse($s3Client->doesObjectExist($driveBucket, $deadS3Key2));
            $this->assertSame(47, DB::table('users')->whereIn('id', array_column($provisioned['accounts'], 'user_id'))->count());

            // 7. Cleanup run utama & scan integritas orphan = 0
            $cleanupReceipt = IntegrityAndCleanupService::cleanupRun($runId, true);
            $this->assertSame(47, $cleanupReceipt['db_deleted']['users']);
            $this->assertSame(47, $cleanupReceipt['db_deleted']['kpg_employees']);
            $this->assertGreaterThanOrEqual(2, $cleanupReceipt['s3_deleted']);
        } finally {
            // Pastikan tidak ada residu jika ada assertion gagal di tengah.
            @IntegrityAndCleanupService::cleanupRun($deadRunId, false, 'recovered');
            @IntegrityAndCleanupService::cleanupRun($deadNoManifestRunId, false, 'recovered');
            if ((IntegrityAndCleanupService::readManifest($runId)['status'] ?? '') !== 'cleaned') {
                @IntegrityAndCleanupService::cleanupRun($runId, true);
            }
            IntegrityAndCleanupService::releaseRunLock($runId);
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $this->assertTrue($integrity['clean'], 'Scan integritas menemukan sisa orphan: ' . json_encode($integrity));
        $this->assertSame(0, $integrity['orphan_db_count']);
        $this->assertSame(0, $integrity['orphan_s3_count']);
        $this->assertSame(0, $integrity['incomplete_multipart_count']);
        $this->assertSame(0, $integrity['stale_lock_count']);
        $this->assertSame([], $integrity['stale_runs']);
    }

    #[Test]
    public function outbound_allowlist_guard_blocks_dev_and_production_hosts_fail_closed(): void
    {
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);

        foreach ([
            'http://127.0.0.1:9002/probe',
            'https://storage.bksdakaltim.web.id/probe',
            'https://api.resend.com/emails',
        ] as $forbiddenUrl) {
            $blocked = false;
            try {
                Http::timeout(2)->get($forbiddenUrl);
            } catch (\RuntimeException $e) {
                $blocked = str_contains($e->getMessage(), 'FAIL-CLOSED OUTBOUND BLOCKED');
            }
            $this->assertTrue($blocked, "Outbound guard gagal memblokir URL terlarang: {$forbiddenUrl}");
        }
    }

    #[Test]
    public function subprocess_boot_strips_leaked_dev_credentials_and_env_vars(): void
    {
        $backendRoot = base_path();
        $code = implode("\n", [
            '$backendRoot = ' . var_export($backendRoot, true) . ';',
            'require_once $backendRoot . "/tests/Support/DriveE2E/E2eSafetyGuard.php";',
            '\Tests\Support\DriveE2E\E2eSafetyGuard::loadE2eEnvOrFail($backendRoot);',
            'require $backendRoot . "/vendor/autoload.php";',
            '$app = require $backendRoot . "/bootstrap/app.php";',
            '$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();',
            'echo json_encode([',
            '  "app_env" => $app->environment(),',
            '  "db_database" => config("database.connections.pgsql.database"),',
            '  "db_port" => (int) config("database.connections.pgsql.port"),',
            '  "db_username" => config("database.connections.pgsql.username"),',
            '  "drive_endpoint" => config("filesystems.disks.drive.endpoint"),',
            '  "signer_endpoint" => config("filesystems.disks.drive_signer.endpoint"),',
            '  "resend_key" => (string) (getenv("RESEND_API_KEY") ?: ($_ENV["RESEND_API_KEY"] ?? "")),',
            ']);',
        ]);

        $proc = new \Symfony\Component\Process\Process([PHP_BINARY, '-r', $code], $backendRoot, [
            'APP_ENV' => 'production',
            'DB_DATABASE' => 'bksda_superapp',
            'DB_PORT' => '5435',
            'DB_USERNAME' => 'postgres',
            'DB_PASSWORD' => 'leaked_dev_password',
            'RESEND_API_KEY' => 're_leaked_dummy',
            'AWS_ENDPOINT' => 'http://127.0.0.1:9002',
            'STORAGE_PUBLIC_ENDPOINT' => 'https://storage.bksdakaltim.web.id',
        ]);
        $proc->mustRun();

        $decoded = json_decode(trim($proc->getOutput()), true);
        $this->assertIsArray($decoded);
        $this->assertSame('e2e', $decoded['app_env']);
        $this->assertSame('bksda_superapp_e2e', $decoded['db_database']);
        $this->assertSame(5445, $decoded['db_port']);
        $this->assertSame('bksda_e2e', $decoded['db_username']);
        $this->assertSame('http://127.0.0.1:9012', rtrim((string) $decoded['drive_endpoint'], '/'));
        $this->assertSame('http://127.0.0.1:9012', rtrim((string) $decoded['signer_endpoint'], '/'));
        $this->assertSame('', $decoded['resend_key']);
    }

    #[Test]
    public function deterministic_47_account_reprovision_and_cleanup_twice_leaves_zero_orphans_and_consistent_quotas(): void
    {
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);

        for ($cycle = 1; $cycle <= 2; $cycle++) {
            $runId = "stage3a_reprov_c{$cycle}_" . date('Ymd_His') . '_' . bin2hex(random_bytes(2));
            IntegrityAndCleanupService::acquireRunLock($runId, 'INTEGRATION_E2E');
            try {
                $prov = AccountRegistryBuilder::provision($runId, true);
                $this->assertCount(47, $prov['accounts']);
                $this->assertCount(47, $prov['credentials']);

                $registryRaw = (string) file_get_contents($prov['registry_path']);
                foreach ($prov['credentials'] as $cred) {
                    $this->assertStringNotContainsString($cred['password'], $registryRaw);
                }

                IntegrityAndCleanupService::writeManifestAtomic($runId, [
                    'status' => 'running',
                    'pid' => getmypid(),
                    'profile' => 'INTEGRATION_E2E',
                    'resources' => [
                        'user_ids' => array_values(array_column($prov['accounts'], 'user_id')),
                    ],
                ]);

                $receipt = IntegrityAndCleanupService::cleanupRun($runId, true);
                $this->assertSame(47, $receipt['db_deleted']['users']);
                $this->assertSame(47, $receipt['db_deleted']['kpg_employees']);
            } finally {
                if ((IntegrityAndCleanupService::readManifest($runId)['status'] ?? '') !== 'cleaned') {
                    @IntegrityAndCleanupService::cleanupRun($runId, true);
                }
                IntegrityAndCleanupService::releaseRunLock($runId);
            }

            $integrity = IntegrityAndCleanupService::scanIntegrity();
            $this->assertTrue($integrity['clean'], "Cycle {$cycle} scanIntegrity tidak bersih: " . json_encode($integrity));
            $this->assertSame(0, $integrity['orphan_db_count']);
            $this->assertSame(0, $integrity['orphan_s3_count']);
            $this->assertSame(0, $integrity['incomplete_multipart_count']);
            $this->assertSame(0, $integrity['stale_lock_count']);
            $this->assertSame([], $integrity['stale_runs']);

            $quotas = IntegrityAndCleanupService::reconcileQuotas();
            $this->assertTrue($quotas['consistent'], "Cycle {$cycle} reconcileQuotas tidak konsisten: " . json_encode($quotas));
        }
    }
}
