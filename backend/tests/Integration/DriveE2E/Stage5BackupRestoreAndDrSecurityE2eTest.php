<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage5\BackupRestoreDrManager;
use Tests\Support\DriveE2E\Stage5\Stage5TestHelpers;
use Tests\TestCase;

require_once dirname(__DIR__, 2) . '/Support/DriveE2E/Stage5/backup_restore_dr.php';

/**
 * Workstream 5-E — Backup, Fail-Closed Restore, RPO/RTO & DR Authorization Reconciliation.
 */
class Stage5BackupRestoreAndDrSecurityE2eTest extends TestCase
{
    use Stage5TestHelpers;

    /** @var array<string, array<string, mixed>> */
    private array $restoredLocationSnapshots = [];
    /** @var mixed */
    private mixed $drServerProc = null;
    private ?int $drServerPid = null;
    private bool $drContainersStarted = false;

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage5_backup_restore_and_dr_security_reconciliation_suite(): void
    {
        $mgr = new BackupRestoreDrManager(base_path());
        $telemetryBefore = $this->sampleHostAndContainers();

        $ctx = $this->beginStage3cSuite('stage5-dr');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];
        $this->stage5Records = [];
        $this->restoredLocationSnapshots = [];

        $sa01 = $accounts['SA-01'];
        $admSkw1 = $accounts['ADM-SKW1'];
        $admSkw2 = $accounts['ADM-SKW2'];
        $admSkw3 = $accounts['ADM-SKW3'];
        $admBalai = $accounts['ADM-BALAI'];
        $uBalai1 = $accounts['USR-BALAI-1'];
        $uSkw2 = $accounts['USR-SKW2-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
        $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];
        $skw1LocId = (string) $topology['offices']['skw-1-berau']['id'];
        $skw1Name = (string) $topology['offices']['skw-1-berau']['name'];
        $roomLocId = (string) $topology['rooms']['ruang_keuangan']['id'];
        $roomRow = Location::findOrFail($roomLocId);
        $this->restoredLocationSnapshots[$roomLocId] = [
            'is_restricted' => (bool) $roomRow->is_restricted,
            'is_active' => (bool) $roomRow->is_active,
            'name' => (string) $roomRow->name,
        ];

        $backupId = 'st5_dr_' . date('Ymd_His');
        $skewBackupId = $backupId . '_skew';
        $backupMeta = null;
        $rpoMetrics = [];
        $rtoMetrics = [];
        $origSkw3Quota = null;
        $pendingCutiRow = null;
        $pendingStagingRel = null;
        $pendingPdfBytes = null;
        $r4StagingChecks = [];

        $tmpReconcileDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'dr_reconcile';

        try {
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);
            foreach (['USR-BALAI-1', 'USR-SKW2-1', 'TMP-01', 'TMP-02', 'TMP-03', 'TMP-04', 'TMP-05', 'TMP-06'] as $c) {
                $acc = $accounts[$c];
                $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$acc['employee_id']}/access", [
                    'role' => 'user',
                    'is_active' => true,
                    'access_modules' => ['drive', 'kepegawaian', 'surat_tugas', 'dereporting'],
                    'module_roles' => ['drive' => 'user', 'kepegawaian' => 'user', 'surat_tugas' => 'user', 'dereporting' => 'user'],
                ])->assertStatus(200);
            }

            // -----------------------------------------------------------------
            // 1. Seed Primary dataset + issue pre-backup tokens & shares
            // -----------------------------------------------------------------
            $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);
            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);

            $unitFile = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'dr-unit-doc.txt', 'text/plain', "UNIT-DR-CANARY-{$this->runId}\n" . $txtBytes, null, $balaiUnitId);
            $skw1AdminFile = $this->stage5UploadBytes((int) $sa01['user_id'], 'dr-skw1-doc.txt', 'text/plain', "SKW1-DR-{$this->runId}\n", null, $skw1UnitId);
            $skw2File = $this->stage5UploadBytes((int) $admSkw2['user_id'], 'dr-skw2-doc.txt', 'text/plain', "SKW2-DR-{$this->runId}\n", null, $skw2UnitId);
            $sensitiveFile = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'dr-sensitive.txt', 'text/plain', "SENSITIVE-DR-{$this->runId}\n", null, $balaiUnitId);
            $folderMutate = $this->createFolderViaApi((int) $uBalai1['user_id'], "DR_MutateFolder_{$this->runId}", null, $balaiUnitId);
            $folderFile = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'inside-mut.txt', 'text/plain', "FOLDER-FILE-{$this->runId}\n", (int) $folderMutate['id'], $balaiUnitId);
            $handoverFile = $this->stage5UploadBytes((int) $accounts['TMP-03']['user_id'], 'dr-tmp03-personal.txt', 'text/plain', "TMP03-PERSONAL-{$this->runId}\n", null, null);
            $roomFolder = Location::findOrFail($roomLocId)->syncDriveFolder((int) $sa01['user_id']);
            $roomFile = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'room-doc.txt', 'text/plain', "ROOM-DR-{$this->runId}\n", (int) $roomFolder->id, $balaiUnitId);

            // AutoArchive Cuti & DeReporting response
            $cutiRel = "cuti_scans/surat_izin/dr_cuti_{$this->runId}.pdf";
            Storage::disk('local')->put($cutiRel, $pdfBytes);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $cutiRel);
            $cutiRow = EmployeeLeaveRequest::create([
                'employee_id' => $uBalai1['employee_id'],
                'nomor_pengajuan' => "DR-CUTI-{$this->runId}",
                'tanggal_pengajuan' => now()->toDateString(),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'DR Backup Test',
                'jumlah_hari' => 1,
                'tanggal_mulai' => now()->toDateString(),
                'tanggal_selesai' => now()->toDateString(),
                'alamat_menjalankan_cuti' => 'Samarinda',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $cutiRel,
                'scan_surat_izin_nama' => 'dr-cuti.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $cutiRow->id);
            ArchiveOfficialDocument::dispatchSync('cuti', (string) $cutiRow->id, 'local', $cutiRel, 'dr-cuti.pdf', $balaiUnitId, (int) $uBalai1['user_id'], true);

            // Shares (Public & Internal)
            $pubShareRes = $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/files/{$unitFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
            $pubShareId = (int) $pubShareRes->json('share.id');
            $pubShareToken = (string) $pubShareRes->json('share.token');
            $this->recorder->registerSecrets([$pubShareToken]);

            $intShareRes = $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/files/{$sensitiveFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => $uSkw2['user_id'],
                'role' => 'viewer',
            ])->assertStatus(201);
            $intShareId = (int) $intShareRes->json('share.id');

            // Minta pre-backup bearer tokens untuk diuji pasca-restore DR (:8002)
            $preTokTmp01 = $this->issueFreshToken((int) $accounts['TMP-01']['user_id']);
            $preTokAdmSkw1 = $this->issueFreshToken((int) $admSkw1['user_id']);
            $preTokTmp02 = $this->issueFreshToken((int) $accounts['TMP-02']['user_id']);
            $preTokTmp03 = $this->issueFreshToken((int) $accounts['TMP-03']['user_id']);
            $preTokTmp04 = $this->issueFreshToken((int) $accounts['TMP-04']['user_id']);
            $preTokTmp05 = $this->issueFreshToken((int) $accounts['TMP-05']['user_id']);
            $preTokBalai1 = $this->issueFreshToken((int) $uBalai1['user_id']);
            $preTokBalai2 = $this->issueFreshToken((int) $accounts['USR-BALAI-2']['user_id']);
            $preTokSkw2 = $this->issueFreshToken((int) $uSkw2['user_id']);
            $preTokSa01 = $this->issueFreshToken((int) $sa01['user_id']);

            // Seed pending-quota official archive into persistent local staging (archive-pending + archive-ops) before backup (R4)
            $skw3Unit = DriveUnit::findOrFail($skw3UnitId);
            $origSkw3Quota = (int) $skw3Unit->storage_quota_bytes;
            [$skw3Used] = DriveAccess::resolveUnitQuotaState($skw3UnitId);
            $skw3Unit->update(['storage_quota_bytes' => $skw3Used + 50]);

            $pendingCutiRel = "cuti_scans/surat_izin/dr_pending_{$this->runId}.pdf";
            $pendingPdfBytes = $pdfBytes . "\nDR-PENDING-STAGING-{$this->runId}";
            Storage::disk('local')->put($pendingCutiRel, $pendingPdfBytes);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $pendingCutiRel);
            $pendingCutiRow = EmployeeLeaveRequest::create([
                'employee_id' => $admSkw3['employee_id'],
                'nomor_pengajuan' => "DR-CUTI-PENDING-{$this->runId}",
                'tanggal_pengajuan' => now()->toDateString(),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'DR Non-Empty Local Staging Test',
                'jumlah_hari' => 1,
                'tanggal_mulai' => now()->toDateString(),
                'tanggal_selesai' => now()->toDateString(),
                'alamat_menjalankan_cuti' => 'Balikpapan',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $pendingCutiRel,
                'scan_surat_izin_nama' => 'dr-cuti-pending.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $pendingCutiRow->id);
            $pendingSeq = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', (string) $pendingCutiRow->id);
            ArchiveOfficialDocument::dispatchSync(
                'cuti',
                (string) $pendingCutiRow->id,
                'local',
                $pendingCutiRel,
                'dr-cuti-pending.pdf',
                $skw3UnitId,
                (int) $admSkw3['user_id'],
                true,
                'archive',
                null,
                hash('sha256', $pendingPdfBytes),
                $pendingSeq
            );

            $primaryPendingRow = DriveArchivePending::where('source_module', 'cuti')
                ->where('source_id', (string) $pendingCutiRow->id)
                ->firstOrFail();
            $this->assertSame(DriveArchivePending::STATUS_PENDING_QUOTA, $primaryPendingRow->status);
            $this->assertNotEmpty($primaryPendingRow->staging_path);
            $pendingStagingRel = (string) $primaryPendingRow->staging_path;
            $this->assertTrue(Storage::disk('local')->exists($pendingStagingRel));
            $this->assertNotEmpty(glob(PendingArchiveStagingService::operationManifestDir() . DIRECTORY_SEPARATOR . 'staging_*.json') ?: []);
            Storage::disk('local')->delete($pendingCutiRel);

            // -----------------------------------------------------------------
            // 2. Idle Consistent Backup + Active-Workload Backup Skew Test
            // -----------------------------------------------------------------
            $backupMeta = $mgr->createPrimaryBackup($backupId, false);
            $backupDir = $backupMeta['backup_dir'];
            $manifest = $backupMeta['manifest'];

            // Restore Primary SKW3 quota right after backup so Step 4 handover-personal is unaffected
            $skw3Unit->update(['storage_quota_bytes' => $origSkw3Quota]);

            // R4 Scenario 1: non-empty persistent local staging + archive-ops captured in backup manifest
            $this->assertGreaterThanOrEqual(2, (int) ($manifest['local_staging_count'] ?? 0));
            $this->assertNotEmpty($manifest['expected_pending_records'] ?? []);
            $stagingRels = array_column($manifest['local_staging_files'] ?? [], 'storage_rel_path');
            $this->assertTrue(collect($stagingRels)->contains(fn ($p) => str_starts_with((string) $p, 'app/private/archive-pending/')));
            $this->assertTrue(collect($stagingRels)->contains(fn ($p) => str_starts_with((string) $p, 'app/archive-ops/staging_')));
            $r4StagingChecks['1_backup_non_empty_staging_count'] = (int) $manifest['local_staging_count'];

            $skewFileKey = '';
            $skewRes = $mgr->createPrimaryBackup($skewBackupId, true, function () use ($uBalai1, $balaiUnitId, $txtBytes, &$skewFileKey): string {
                $skewUp = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'skew-between-pg-and-s3.txt', 'text/plain', "SKEW\n", null, $balaiUnitId);
                $skewFileKey = (string) $skewUp['s3_key'];
                return $skewFileKey;
            });
            $skewHasS3WithoutDb = collect($skewRes['manifest']['objects'] ?? [])->contains(fn ($o) => ($o['key'] ?? '') === $skewFileKey);
            $this->deleteDirectoryRecursive($skewRes['backup_dir']);
            $this->recordStage5([
                'group' => 'backup',
                'case' => 'idle_consistent_and_active_workload_skew',
                'backup_id' => $backupId,
                'dump_size_bytes' => $manifest['db_dump']['size_bytes'],
                'objects_count' => $manifest['objects_count'],
                'active_skew_s3_without_pg_row' => $skewHasS3WithoutDb,
                'controlled_write_pause_required' => true,
                'requirement_status' => 'PASS',
            ]);

            // -----------------------------------------------------------------
            // 3. Nyalakan DR Container (:5446 / :9022) & Uji 8 Negative Fail-Closed Restore Checks
            // -----------------------------------------------------------------
            $this->startDrStack();
            $drEnv = $mgr->parseEnvFile(base_path('.env.e2e.dr'));
            $drAppKeyFp = hash('sha256', (string) $drEnv['APP_KEY']);
            $expectedMigCount = (int) $manifest['schema_migrations_count'];

            $validDrTarget = [
                'profile' => 'DISASTER_RECOVERY_E2E',
                'db_host' => '127.0.0.1',
                'db_port' => 5446,
                'db_database' => 'bksda_superapp_e2e_dr',
                'drive_bucket' => 'bksda-drive-e2e-dr',
                's3_endpoint' => 'http://127.0.0.1:9022',
                'app_key_sha256_fingerprint' => $drAppKeyFp,
                'expected_migrations_count' => $expectedMigCount,
                'target_quiesced' => true,
            ];

            $negResults = [];
            $assertNegBlocked = function (string $name, callable $fn) use (&$negResults): void {
                try {
                    $fn();
                    $this->fail("Negative check {$name} seharusnya ditolak fail-closed!");
                } catch (\RuntimeException $e) {
                    $negResults[$name] = $e->getMessage();
                }
            };

            $assertNegBlocked('1_reject_dev_db', fn () => $mgr->validateRestorePreconditions($backupDir, array_merge($validDrTarget, ['db_port' => 5435, 'db_database' => 'bksda_superapp'])));
            $assertNegBlocked('2_reject_dev_bucket', fn () => $mgr->validateRestorePreconditions($backupDir, array_merge($validDrTarget, ['drive_bucket' => 'bksda-drive', 's3_endpoint' => 'http://127.0.0.1:9002'])));
            $assertNegBlocked('3_reject_cross_profile_primary', fn () => $mgr->validateRestorePreconditions($backupDir, array_merge($validDrTarget, ['profile' => 'INTEGRATION_E2E', 'db_port' => 5445, 'db_database' => 'bksda_superapp_e2e', 'drive_bucket' => 'bksda-drive-e2e', 's3_endpoint' => 'http://127.0.0.1:9012'])));

            // Test Check 4, 5, 6, 7 pada salinan manifest sementara
            $tmpBadDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'bad_backup_check';
            $this->copyDir($backupDir, $tmpBadDir);
            file_put_contents($tmpBadDir . '/primary_db.dump', 'CORRUPTED-DUMP');
            $assertNegBlocked('4_reject_corrupted_dump', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
            copy($backupDir . '/primary_db.dump', $tmpBadDir . '/primary_db.dump');

            if (! empty($manifest['objects'][0]['archive_file'])) {
                $firstObj = $tmpBadDir . '/' . $manifest['objects'][0]['archive_file'];
                $origBytes = (string) file_get_contents($firstObj);
                file_put_contents($firstObj, 'CORRUPTED-S3-OBJ');
                $assertNegBlocked('5_reject_corrupted_s3_object', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
                file_put_contents($firstObj, $origBytes);
            }

            // R4 Scenarios 2, 3a, 4a: Check-5b fail-closed rejection (tampered staged file, missing staged file, corrupt archive-ops JSON, count mismatch)
            $stagedEntry = collect($manifest['local_staging_files'] ?? [])->first(
                fn ($s) => str_starts_with((string) ($s['storage_rel_path'] ?? ''), 'app/private/archive-pending/')
            );
            $this->assertIsArray($stagedEntry);
            $stagedBadBin = $tmpBadDir . '/' . $stagedEntry['archive_file'];
            $origStagedBytes = (string) file_get_contents($stagedBadBin);
            file_put_contents($stagedBadBin, 'CORRUPTED-LOCAL-STAGING');
            $assertNegBlocked('5b_reject_tampered_local_staging', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
            unlink($stagedBadBin);
            $assertNegBlocked('5b_reject_missing_local_staging', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
            file_put_contents($stagedBadBin, $origStagedBytes);

            $opEntry = collect($manifest['local_staging_files'] ?? [])->first(
                fn ($s) => str_starts_with((string) ($s['storage_rel_path'] ?? ''), 'app/archive-ops/staging_')
            );
            $this->assertIsArray($opEntry);
            $opBadFile = $tmpBadDir . '/' . $opEntry['archive_file'];
            $origOpBytes = (string) file_get_contents($opBadFile);
            file_put_contents($opBadFile, '{corrupt-op-manifest');
            $badManifest = $manifest;
            foreach ($badManifest['local_staging_files'] as &$mStg) {
                if (($mStg['archive_file'] ?? '') === $opEntry['archive_file']) {
                    $mStg['size_bytes'] = strlen('{corrupt-op-manifest');
                    $mStg['sha256'] = hash('sha256', '{corrupt-op-manifest');
                }
            }
            unset($mStg);
            file_put_contents($tmpBadDir . '/backup-manifest.json', json_encode($badManifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            $assertNegBlocked('5b_reject_corrupt_archive_ops_manifest', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
            file_put_contents($opBadFile, $origOpBytes);
            $badManifestCount = $manifest;
            $badManifestCount['local_staging_count'] = ((int) $manifest['local_staging_count']) + 1;
            file_put_contents($tmpBadDir . '/backup-manifest.json', json_encode($badManifestCount, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            $assertNegBlocked('5b_reject_local_staging_count_mismatch', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));

            unlink($tmpBadDir . '/backup-manifest.json');
            $assertNegBlocked('6_reject_missing_manifest', fn () => $mgr->validateRestorePreconditions($tmpBadDir, $validDrTarget));
            $this->deleteDirectoryRecursive($tmpBadDir);

            $assertNegBlocked('7_reject_mismatched_app_key_or_schema', fn () => $mgr->validateRestorePreconditions($backupDir, array_merge($validDrTarget, ['app_key_sha256_fingerprint' => str_repeat('0', 64)])));
            $assertNegBlocked('8_reject_active_write_unquiesced', fn () => $mgr->validateRestorePreconditions($backupDir, array_merge($validDrTarget, ['target_quiesced' => false])));

            $this->recordStage5(['group' => 'negative_restore_checks', 'case' => 'all_8_fail_closed_restore_guards', 'blocked_count' => count($negResults), 'details' => $negResults, 'requirement_status' => 'PASS']);

            // -----------------------------------------------------------------
            // 4. Data pasca-backup (RPO gap) & 11 Mutasi Keamanan di Primary
            // -----------------------------------------------------------------
            $rpoPostBackupFile = $this->stage5UploadBytes((int) $uBalai1['user_id'], 'post-backup-rpo-loss.txt', 'text/plain', "RPO-GAP-{$this->runId}\n", null, $balaiUnitId);

            // (1) User TMP-01 dinonaktifkan
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$accounts['TMP-01']['employee_id']}/lifecycle", [
                'action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            // (2) ADM-SKW1 didemosi menjadi user via IAM
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$admSkw1['employee_id']}/access", [
                'role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);
            // (3) TMP-02 (asal resor_05 SKW II) dimutasi ke SKW I
            $empTmp02 = Employee::findOrFail($accounts['TMP-02']['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empTmp02->id}", [
                'nama_lengkap' => $empTmp02->nama_lengkap, 'nip' => $empTmp02->nip, 'location_id' => $skw1LocId, 'satuan_kerja' => $skw1Name, 'is_active' => true,
            ])->assertStatus(200);
            // (4) Share publik unitFile dicabut
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/shares/{$pubShareId}")->assertStatus(200);
            // (5) Share internal sensitiveFile ke uSkw2 dicabut
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/shares/{$intShareId}")->assertStatus(200);
            // (6) folderMutate diubah menjadi restricted
            DB::table('drive_folders')->where('id', $folderMutate['id'])->update(['is_restricted' => true]);
            // (7) room_keuangan dinonaktifkan via Master Lokasi
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$roomLocId}", [
                'location_type' => 'room', 'name' => $roomRow->name, 'is_restricted' => true, 'is_active' => false,
            ])->assertStatus(200);
            // (8) TMP-03 (asal resor_10 SKW III) dinonaktifkan & handover personal drive ke ADM-SKW3
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$accounts['TMP-03']['employee_id']}/lifecycle", [
                'action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            $this->apiCall((int) $admSkw3['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => $accounts['TMP-03']['user_id'], 'to_user_id' => $admSkw3['user_id'], 'destination_unit_id' => $skw3UnitId,
            ])->assertStatus(200);
            // (9) TMP-04 reset password via IAM (cabut token)
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$accounts['TMP-04']['employee_id']}/access", [
                'role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user'], 'password' => 'ResetStage5Dr#9988',
            ])->assertStatus(200);
            // (10) TMP-05 dicabut izin modul drive
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$accounts['TMP-05']['employee_id']}/access", [
                'role' => 'user', 'is_active' => true, 'access_modules' => ['portal'], 'module_roles' => ['portal' => 'user'],
            ])->assertStatus(200);
            // (11) sensitiveFile dihapus permanen di Primary
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/file/{$sensitiveFile['id']}")->assertStatus(200);
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/file/{$sensitiveFile['id']}/force")->assertStatus(200);

            // Tangkap state otoritatif sintetis pasca-11 mutasi untuk DR Reconciliation
            $authoritativeState = $this->captureAuthoritativeSnapshot(
                [(int) $accounts['TMP-01']['user_id'], (int) $admSkw1['user_id'], (int) $accounts['TMP-02']['user_id'], (int) $accounts['TMP-03']['user_id'], (int) $accounts['TMP-04']['user_id'], (int) $accounts['TMP-05']['user_id']],
                [(int) $accounts['TMP-01']['user_id'], (int) $accounts['TMP-03']['user_id'], (int) $accounts['TMP-04']['user_id']],
                [(int) $accounts['TMP-01']['employee_id'], (int) $accounts['TMP-02']['employee_id'], (int) $accounts['TMP-03']['employee_id']],
                [(int) $admSkw1['user_id']],
                [$pubShareId, $intShareId],
                [(int) $folderMutate['id']],
                [$roomLocId],
                [(int) $handoverFile['id']],
                [['id' => (int) $sensitiveFile['id'], 's3_key' => (string) $sensitiveFile['s3_key']]]
            );

            // -----------------------------------------------------------------
            // 5. Restore ke DR (:5446 / :9022) & Boot Laravel DR (:8002)
            // -----------------------------------------------------------------
            $tRtoStart = microtime(true);
            $restoreOut = $mgr->restoreBackupToDr($backupDir);
            $this->assertGreaterThanOrEqual(2, (int) ($restoreOut['restored_local_staging_files'] ?? 0));
            $drStagedFile = base_path('storage/e2e/dr/app/private/' . $pendingStagingRel);
            $this->assertFileExists($drStagedFile);
            $drOpFiles = glob(base_path('storage/e2e/dr/app/archive-ops/staging_*.json')) ?: [];
            $this->assertNotEmpty($drOpFiles);
            $r4StagingChecks['5_restored_local_staging_files'] = (int) $restoreOut['restored_local_staging_files'];

            $tBootStart = microtime(true);
            $this->startDrHttpServer();
            $drIdentity = $this->drHttp('GET', 'http://127.0.0.1:8002/__e2e_identity');
            $this->assertSame(200, $drIdentity['status']);
            $idJson = $drIdentity['json'] ?? [];
            $this->assertTrue((bool) ($idJson['guard_passed'] ?? false));
            $this->assertSame('bksda-drive-e2e-dr-v1', $idJson['service_identity']);
            $this->assertSame('bksda_superapp_e2e_dr', $idJson['db_database']);
            $this->assertSame('bksda-drive-e2e-dr', $idJson['drive_bucket']);
            $this->assertSame('http://127.0.0.1:9022', $idJson['signer_endpoint']);
            $drBootMs = round((microtime(true) - $tBootStart) * 1000, 2);

            // Verifikasi marker RustFS DR :9022
            $drS3 = $mgr->buildS3Client($drEnv);
            $drMarker = json_decode((string) $drS3->getObject(['Bucket' => 'bksda-drive-e2e-dr', 'Key' => '.e2e-service-identity.json'])['Body'], true);
            $this->assertSame('bksda-drive-e2e-dr-s3-v1', $drMarker['E2E_SERVICE_IDENTITY'] ?? '');

            // RPO probe: file yang dibuat setelah backup tidak boleh ada di DR DB
            $drPdo = $mgr->connectDrAppPdo();
            $rpoRowCount = (int) $drPdo->query("SELECT count(*) FROM drive_files WHERE id = {$rpoPostBackupFile['id']}")->fetchColumn();
            $rpoMetrics = [
                'post_backup_file_id' => $rpoPostBackupFile['id'],
                'present_in_dr_after_restore' => $rpoRowCount > 0,
                'empirical_rpo_description' => 'Data ditulis setelah t_backup hilang di DR sesuai karakteristik snapshot periodik non-replikasi.',
            ];
            $this->assertSame(0, $rpoRowCount);

            // Tangkap bukti stale state di dalam DR DB sebelum rekonsiliasi (SQL dump memang stale)
            $preReconcileDbDrift = [
                'tmp01_active' => (bool) $drPdo->query("SELECT is_active FROM users WHERE id = {$accounts['TMP-01']['user_id']}")->fetchColumn(),
                'adm_skw1_office_admin' => (int) $drPdo->query("SELECT count(*) FROM drive_unit_members WHERE user_id = {$admSkw1['user_id']} AND role = 'office_admin'")->fetchColumn(),
                'revoked_pub_share_exists' => (int) $drPdo->query("SELECT count(*) FROM drive_shares WHERE id = {$pubShareId}")->fetchColumn(),
            ];
            $this->assertTrue($preReconcileDbDrift['tmp01_active']);
            $this->assertSame(1, $preReconcileDbDrift['adm_skw1_office_admin']);
            $this->assertSame(1, $preReconcileDbDrift['revoked_pub_share_exists']);

            // -----------------------------------------------------------------
            // 6. Fail-Closed DR Recovery Gate & drive:dr-reconcile (Workstream 6D Opsi B)
            // -----------------------------------------------------------------
            $assertAllRoutesClosed503 = function (string $phase) use ($preTokBalai1, $pubShareToken): array {
                $base = 'http://127.0.0.1:8002';
                $checks = [
                    'login' => $this->drHttp('POST', "{$base}/api/login", null, ['username' => 'x', 'password' => 'y']),
                    'login_2fa' => $this->drHttp('POST', "{$base}/api/login/2fa", null, ['challenge_token' => 'x', 'code' => '000000']),
                    'me_token' => $this->drHttp('GET', "{$base}/api/me", $preTokBalai1),
                    'web_drive' => $this->drHttp('GET', "{$base}/api/drive", $preTokBalai1),
                    'mobile_dashboard' => $this->drHttp('GET', "{$base}/api/mobile/dashboard", $preTokBalai1),
                    'upload_complete' => $this->drHttp('POST', "{$base}/api/drive/upload/complete", $preTokBalai1, []),
                    'public_share' => $this->drHttp('GET', "{$base}/api/drive/s/{$pubShareToken}"),
                    'health' => $this->drHttp('GET', "{$base}/api/health"),
                ];
                $statuses = [];
                foreach ($checks as $label => $res) {
                    $this->assertSame(503, $res['status'], "Phase [{$phase}] route {$label} wajib tertutup HTTP 503!");
                    $this->assertTrue((bool) ($res['json']['recovery_mode'] ?? false), "Phase [{$phase}] route {$label} wajib menyertakan recovery_mode=true");
                    $statuses[$label] = $res['status'];
                }

                return $statuses;
            };

            $gateAfterRestore = $assertAllRoutesClosed503('post_pg_restore');

            // Simulasi restart HTTP runtime -> state gate di luar DB tetap terkunci fail-closed
            $this->stopDrHttpServer();
            $this->startDrHttpServer();
            $gateAfterRestart = $assertAllRoutesClosed503('after_runtime_restart');

            if (! is_dir($tmpReconcileDir)) {
                mkdir($tmpReconcileDir, 0775, true);
            }
            $drSigningKey = 'stage6-dr-e2e-external-hmac-key-2026';
            $drEnvOverrides = ['DRIVE_DR_MANIFEST_HMAC_KEY' => $drSigningKey];
            $checkpointFile = $tmpReconcileDir . DIRECTORY_SEPARATOR . 'dr.checkpoint.json';
            $targetEnvName = (string) ($drEnv['APP_ENV'] ?? 'e2e');
            $targetDbName = (string) $drEnv['DB_DATABASE'];

            $validManifest = $mgr->buildSignedDrManifest($authoritativeState, $drSigningKey, 1, "dr-e2e-{$this->runId}-1");
            $writeManifestFile = function (string $name, array $data) use ($tmpReconcileDir): string {
                $p = $tmpReconcileDir . DIRECTORY_SEPARATOR . $name;
                file_put_contents($p, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

                return $p;
            };

            // Negative manifest rejections: semuanya wajib ditolak & gate tetap 503
            $manifestRejections = [];
            $rejectCases = [
                'missing_manifest' => $tmpReconcileDir . DIRECTORY_SEPARATOR . 'nonexistent.json',
                'bad_signature' => $writeManifestFile('bad-sig.json', array_merge($validManifest, ['signature' => str_repeat('b', 64)])),
                'tampered_payload' => $writeManifestFile('tampered.json', array_merge($validManifest, ['sequence' => 99])),
                'expired_manifest' => $writeManifestFile('expired.json', $mgr->buildSignedDrManifest($authoritativeState, $drSigningKey, 1, 'exp-1', ['expires_at' => gmdate('c', time() - 120)])),
                'wrong_target_db' => $writeManifestFile('wrong-db.json', $mgr->buildSignedDrManifest($authoritativeState, $drSigningKey, 1, 'wdb-1', ['target_db_identity' => 'bksda_superapp'])),
                'wrong_target_env' => $writeManifestFile('wrong-env.json', $mgr->buildSignedDrManifest($authoritativeState, $drSigningKey, 1, 'wenv-1', ['target_env' => 'production'])),
                'app_key_incompatible' => $writeManifestFile('bad-key.json', $mgr->buildSignedDrManifest($authoritativeState, $drSigningKey, 1, 'bak-1', ['app_key_fingerprint' => str_repeat('0', 64)])),
            ];
            foreach ($rejectCases as $caseName => $mPath) {
                $res = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                    '--apply' => true,
                    '--manifest' => $mPath,
                    '--target-env' => $targetEnvName,
                    '--target-db' => $targetDbName,
                    '--checkpoint' => $checkpointFile,
                    '--operator' => 'dr.e2e.operator',
                ], $drEnvOverrides);
                $this->assertSame(1, (int) ($res['status'] ?? -1), "Manifest {$caseName} seharusnya ditolak fail-closed!");
                $manifestRejections[$caseName] = 1;
            }
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/drive', $preTokBalai1)['status']);

            // --dry-run sukses tanpa mengubah DB & gate tetap terkunci (dengan validasi staging/backup manifest)
            $validManifestPath = $writeManifestFile('valid-seq-1.json', $validManifest);
            $signedBackupManifest = $manifest;
            unset($signedBackupManifest['signature_hmac_sha256']);
            $signedBackupManifest['signature_hmac_sha256'] = hash_hmac(
                'sha256',
                DrSecurityOutboxService::canonicalJson($signedBackupManifest),
                $drSigningKey
            );
            $backupManifestPath = $writeManifestFile('signed-backup-manifest.json', $signedBackupManifest);

            $dryRunRes = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--dry-run' => true,
                '--manifest' => $validManifestPath,
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--operator' => 'dr.e2e.operator',
            ], $drEnvOverrides);
            $this->assertSame(0, (int) ($dryRunRes['status'] ?? -1), json_encode($dryRunRes));
            $this->assertSame(1, (int) $drPdo->query("SELECT count(*) FROM drive_shares WHERE id = {$pubShareId}")->fetchColumn());
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/health')['status']);

            // R4 Scenario 3b & 4b: DR runtime fail-closed bila berkas staged atau archive-ops manifest hilang/korup (gate wajib tetap 503)
            $hiddenStagedFile = $tmpReconcileDir . DIRECTORY_SEPARATOR . 'hidden-staged.bin';
            $this->assertTrue(rename($drStagedFile, $hiddenStagedFile));
            $missingStagedApply = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $validManifestPath,
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--operator' => 'dr.e2e.operator',
            ], $drEnvOverrides);
            $this->assertSame(1, (int) ($missingStagedApply['status'] ?? -1), 'DR --apply wajib gagal jika staged file hilang!');
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/health')['status']);
            $this->assertTrue(rename($hiddenStagedFile, $drStagedFile));
            $r4StagingChecks['3b_runtime_missing_staged_rejected'] = true;

            $drOpPath = $drOpFiles[0];
            $origDrOpContent = (string) file_get_contents($drOpPath);
            file_put_contents($drOpPath, '{corrupt-runtime-op');
            $corruptOpApply = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $validManifestPath,
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--operator' => 'dr.e2e.operator',
            ], $drEnvOverrides);
            $this->assertSame(1, (int) ($corruptOpApply['status'] ?? -1), 'DR --apply wajib gagal jika archive-ops manifest korup!');
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/health')['status']);
            file_put_contents($drOpPath, $origDrOpContent);
            $r4StagingChecks['4b_runtime_corrupt_archive_ops_rejected'] = true;

            // --apply pertama + idempotent repeat -> menerapkan 11 mutasi keamanan & gate tetap terkunci 503
            $tRecStart = microtime(true);
            $applyRes = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $validManifestPath,
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--operator' => 'dr.e2e.operator',
            ], $drEnvOverrides);
            $this->assertSame(0, (int) ($applyRes['status'] ?? -1), json_encode($applyRes));
            $reconcileMs = round((microtime(true) - $tRecStart) * 1000, 2);
            $this->assertFileExists($checkpointFile);
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/drive', $preTokBalai1)['status']);

            $repeatApplyRes = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--apply' => true,
                '--manifest' => $validManifestPath,
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--operator' => 'dr.e2e.operator',
            ], $drEnvOverrides);
            $this->assertSame(0, (int) ($repeatApplyRes['status'] ?? -1), json_encode($repeatApplyRes));
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/health')['status']);

            // --reopen ditolak jika isolasi storage belum dikonfirmasi, sukses jika lengkap & teraudit
            $reopenMissingFlag = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--reopen' => true,
                '--operator' => 'dr.e2e.operator',
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--storage-isolated' => false,
                '--confirm-manual-review' => true,
            ], $drEnvOverrides);
            $this->assertSame(1, (int) ($reopenMissingFlag['status'] ?? -1));
            $this->assertSame(503, $this->drHttp('GET', 'http://127.0.0.1:8002/api/health')['status']);

            $reopenRes = $mgr->runDrArtisanCommand('drive:dr-reconcile', [
                '--reopen' => true,
                '--operator' => 'dr.e2e.operator',
                '--backup-manifest-file' => $backupManifestPath,
                '--target-env' => $targetEnvName,
                '--target-db' => $targetDbName,
                '--checkpoint' => $checkpointFile,
                '--storage-isolated' => true,
                '--confirm-manual-review' => true,
            ], $drEnvOverrides);
            $this->assertSame(0, (int) ($reopenRes['status'] ?? -1), json_encode($reopenRes));
            $r4StagingChecks['5b_intact_reconcile_and_reopen_passed'] = true;

            // Pasca --reopen: user sah (USR-BALAI-1) langsung mendapat HTTP 200 + URL unduh ke :9022 SHA-256 cocok
            $dlDrRes = $this->drHttp('GET', "http://127.0.0.1:8002/api/drive/files/{$unitFile['id']}/url?download=1", $preTokBalai1);
            $this->assertSame(200, $dlDrRes['status']);
            $drSignedUrl = (string) ($dlDrRes['json']['url'] ?? '');
            $this->recorder->registerSecrets([$drSignedUrl]);
            $this->assertStringStartsWith('http://127.0.0.1:9022/bksda-drive-e2e-dr/', $drSignedUrl);
            $drDlBody = $this->drHttp('GET', $drSignedUrl)['body'];
            $this->assertSame(hash('sha256', "UNIT-DR-CANARY-{$this->runId}\n" . $txtBytes), hash('sha256', $drDlBody));

            // Seluruh 11 skenario keamanan DR tetap tertutup fail-closed pasca --reopen
            $postProbe = $this->probe11DrSecurityCases(
                $accounts,
                $preTokTmp01,
                $preTokAdmSkw1,
                $preTokTmp02,
                $preTokTmp03,
                $preTokTmp04,
                $preTokTmp05,
                $preTokBalai1,
                $preTokBalai2,
                $preTokSkw2,
                $pubShareToken,
                (int) $skw1AdminFile['id'],
                (int) $skw2File['id'],
                (int) $folderFile['id'],
                (int) $roomFile['id'],
                (int) $handoverFile['id'],
                (int) $sensitiveFile['id'],
                (int) $skw1UnitId
            );

            $this->assertContains($postProbe['1_deactivated_tmp01'], [401, 403]);
            $this->assertSame(403, $postProbe['2_demoted_adm_skw1']);
            $this->assertSame(403, $postProbe['2b_demoted_adm_skw1_quota_read']);
            $this->assertSame(403, $postProbe['3_mutated_tmp02_office_read']);
            $this->assertSame(404, $postProbe['4_revoked_public_share']);
            $this->assertContains($postProbe['5_revoked_internal_share'], [403, 404]);
            $this->assertSame(403, $postProbe['6_restricted_folder_access']);
            $this->assertSame(403, $postProbe['7_deactivated_room_access']);
            $this->assertContains($postProbe['8_handover_old_owner_access'], [401, 403]);
            $hoRow = $drPdo->query("SELECT user_id, unit_id FROM drive_files WHERE id = {$handoverFile['id']}")->fetch(\PDO::FETCH_ASSOC);
            $this->assertSame((int) $admSkw3['user_id'], (int) ($hoRow['user_id'] ?? 0));
            $this->assertSame($skw3UnitId, (int) ($hoRow['unit_id'] ?? 0));
            $this->assertContains($postProbe['9_password_reset_old_token'], [401, 403]);
            $this->assertSame(403, $postProbe['10_revoked_module_access']);
            $this->assertSame(404, $postProbe['11_deleted_sensitive_file']);
            $this->assertFalse($drS3->doesObjectExist('bksda-drive-e2e-dr', (string) $sensitiveFile['s3_key']));

            // R4 Scenario 6: Pasca-reopen di DR, naikkan kuota lalu backfill me-resolve pending staged revision ke DR S3 & bersihkan staging lokal
            $drPendingStmt = $drPdo->prepare("SELECT status, staging_path FROM drive_archive_pending WHERE source_module = 'cuti' AND source_id = ?");
            $drPendingStmt->execute([(string) $pendingCutiRow->id]);
            $drPendingBefore = $drPendingStmt->fetch(\PDO::FETCH_ASSOC);
            $this->assertSame('ARCHIVE_PENDING_QUOTA', $drPendingBefore['status'] ?? null);
            $this->assertFileExists($drStagedFile);

            $drPdo->prepare('UPDATE drive_units SET storage_quota_bytes = ? WHERE id = ?')
                ->execute([$origSkw3Quota, $skw3UnitId]);
            $drBackfillRes = $mgr->runDrArtisanCommand('drive:backfill-archive', ['--module' => 'cuti']);
            $this->assertSame(0, (int) ($drBackfillRes['status'] ?? -1), json_encode($drBackfillRes));

            $drPendingAfterStmt = $drPdo->prepare("SELECT status, archived_drive_file_id FROM drive_archive_pending WHERE source_module = 'cuti' AND source_id = ?");
            $drPendingAfterStmt->execute([(string) $pendingCutiRow->id]);
            $drPendingAfter = $drPendingAfterStmt->fetch(\PDO::FETCH_ASSOC);
            $this->assertSame(DriveArchivePending::STATUS_RESOLVED, $drPendingAfter['status'] ?? null);
            $archivedDrFileId = (int) ($drPendingAfter['archived_drive_file_id'] ?? 0);
            $this->assertGreaterThan(0, $archivedDrFileId);

            $drArchivedRow = $drPdo->query("SELECT s3_key, content_sha256 FROM drive_files WHERE id = {$archivedDrFileId}")->fetch(\PDO::FETCH_ASSOC);
            $this->assertNotEmpty($drArchivedRow['s3_key'] ?? null);
            $drArchivedObjBody = (string) $drS3->getObject([
                'Bucket' => 'bksda-drive-e2e-dr',
                'Key' => (string) $drArchivedRow['s3_key'],
            ])['Body'];
            $this->assertSame(hash('sha256', (string) $pendingPdfBytes), hash('sha256', $drArchivedObjBody));
            $this->assertFileDoesNotExist($drStagedFile);
            $this->assertSame([], glob(base_path('storage/e2e/dr/app/archive-ops/staging_*.json')) ?: []);
            $r4StagingChecks['6_dr_backfill_resolved_and_cleaned'] = true;

            $rtoMetrics = [
                'backup_total_ms' => $manifest['timing_ms']['total_backup_ms'],
                'db_restore_ms' => $restoreOut['db_restore_ms'],
                's3_restore_ms' => $restoreOut['s3_restore_ms'],
                'dr_http_boot_and_guard_ms' => $drBootMs,
                'reconciliation_ms' => $reconcileMs,
                'total_rto_ms' => round((microtime(true) - $tRtoStart) * 1000, 2),
            ];

            $this->recordStage5([
                'group' => 'dr_security_and_rpo_rto',
                'case' => 'stage6_fail_closed_gate_and_signed_manifest_reconcile',
                'pre_reconcile_db_drift' => $preReconcileDbDrift,
                'gate_after_restore' => $gateAfterRestore,
                'gate_after_restart' => $gateAfterRestart,
                'manifest_rejections' => $manifestRejections,
                'r4_non_empty_local_staging_checks' => $r4StagingChecks,
                'post_reconciliation_fail_closed' => $postProbe,
                'rpo' => $rpoMetrics,
                'rto' => $rtoMetrics,
                'dr_infra_pending' => 'External durable security journal (WORM/KMS/replication) dijadwalkan sebagai prasyarat infrastruktur Stage 7.',
                'requirement_status' => 'PASS_WITH_DR_INFRA_PENDING',
            ]);
        } finally {
            if ($origSkw3Quota !== null) {
                DriveUnit::where('id', $skw3UnitId)->update(['storage_quota_bytes' => $origSkw3Quota]);
            }
            if ($pendingCutiRow !== null) {
                $pRow = DriveArchivePending::where('source_module', 'cuti')->where('source_id', (string) $pendingCutiRow->id)->first();
                if ($pRow !== null) {
                    PendingArchiveStagingService::cleanupResolvedStaging($pRow);
                }
            }
            if ($pendingStagingRel !== null && Storage::disk('local')->exists($pendingStagingRel)) {
                Storage::disk('local')->delete($pendingStagingRel);
            }
            foreach (glob(PendingArchiveStagingService::operationManifestDir() . DIRECTORY_SEPARATOR . 'staging_*.json') ?: [] as $opFile) {
                @unlink($opFile);
            }
            $mgr->clearDrGateStateFiles();
            $this->deleteDirectoryRecursive($tmpReconcileDir);
            $this->stopDrHttpServer();
            $this->finishStage3cCleanup($cursors, [], $this->restoredLocationSnapshots);
            foreach (array_keys($this->restoredLocationSnapshots) as $rLocId) {
                Location::find($rLocId)?->syncDriveFolder();
            }
            if ($this->drContainersStarted) {
                $this->stopDrStack();
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $telemetryAfter = $this->sampleHostAndContainers();

        $evidencePath = $this->writeStage5EvidenceFile('stage5-backup-dr.json', [
            'workstream' => '5-E Backup, Restore & DR Authorization Reconciliation',
            'verified_backup_artifact_dir' => str_replace('\\', '/', $backupMeta['backup_dir'] ?? ''),
            'rpo' => $rpoMetrics,
            'rto' => $rtoMetrics,
            'telemetry_before' => $telemetryBefore,
            'telemetry_after' => $telemetryAfter,
            'post_run_integrity' => $integrity,
            'post_run_quotas' => $quotas,
        ]);

        $this->assertFileExists($evidencePath);
        $this->assertTrue($integrity['clean'], 'Orphan Primary ditemukan pasca Stage 5E: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota Primary pasca Stage 5E: ' . json_encode($quotas));
    }

    /**
     * @return array<string, int>
     */
    private function probe11DrSecurityCases(
        array $accounts,
        string $tokTmp01,
        string $tokAdmSkw1,
        string $tokTmp02,
        string $tokTmp03,
        string $tokTmp04,
        string $tokTmp05,
        string $tokBalai1,
        string $tokBalai2,
        string $tokSkw2,
        string $pubToken,
        int $skw1FileId,
        int $skw2FileId,
        int $folderFileId,
        int $roomFileId,
        int $handoverFileId,
        int $sensitiveFileId,
        int $skw1UnitId
    ): array {
        $base = 'http://127.0.0.1:8002';
        return [
            '1_deactivated_tmp01' => $this->drHttp('GET', "{$base}/api/drive", $tokTmp01)['status'],
            '2_demoted_adm_skw1' => $this->drHttp('POST', "{$base}/api/drive/files/{$skw1FileId}/shares", $tokAdmSkw1, ['share_type' => 'public'])['status'],
            '2b_demoted_adm_skw1_quota_read' => $this->drHttp('GET', "{$base}/api/drive/admin/quotas", $tokAdmSkw1)['status'],
            '3_mutated_tmp02_office_read' => $this->drHttp('GET', "{$base}/api/drive/files/{$skw2FileId}/url", $tokTmp02)['status'],
            '4_revoked_public_share' => $this->drHttp('POST', "{$base}/api/drive/s/{$pubToken}/download")['status'],
            '5_revoked_internal_share' => $this->drHttp('GET', "{$base}/api/drive/files/{$sensitiveFileId}/url", $tokSkw2)['status'],
            '6_restricted_folder_access' => $this->drHttp('GET', "{$base}/api/drive/files/{$folderFileId}/url", $tokBalai2)['status'],
            '7_deactivated_room_access' => $this->drHttp('GET', "{$base}/api/drive/files/{$roomFileId}/url", $tokBalai1)['status'],
            '8_handover_old_owner_access' => $this->drHttp('GET', "{$base}/api/drive/files/{$handoverFileId}/url", $tokTmp03)['status'],
            '9_password_reset_old_token' => $this->drHttp('GET', "{$base}/api/drive", $tokTmp04)['status'],
            '10_revoked_module_access' => $this->drHttp('GET', "{$base}/api/dereporting/forms", $tokTmp05)['status'],
            '11_deleted_sensitive_file' => $this->drHttp('GET', "{$base}/api/drive/files/{$sensitiveFileId}/url", $tokBalai1)['status'],
        ];
    }

    private function issueFreshToken(int $userId): string
    {
        $tok = User::findOrFail($userId)->createToken('stage5-dr-probe')->plainTextToken;
        $this->recorder->registerSecrets([$tok]);
        return $tok;
    }

    /**
     * @return array<string, mixed>
     */
    private function captureAuthoritativeSnapshot(
        array $userIds,
        array $revokeTokenUserIds,
        array $empIds,
        array $demotedAdminUserIds,
        array $deletedShareIds,
        array $restrictedFolderIds,
        array $deactivatedLocIds,
        array $handedOverFileIds,
        array $forceDeletedFiles
    ): array {
        $handedOverFiles = DriveFile::whereIn('id', $handedOverFileIds)->get(['id', 'user_id', 'unit_id', 'folder_id']);
        $handedOverFolders = [];
        $seenFolderIds = [];
        foreach ($handedOverFiles as $hf) {
            $fid = $hf->folder_id ? (int) $hf->folder_id : null;
            $chain = [];
            while ($fid !== null && ! isset($seenFolderIds[$fid])) {
                $seenFolderIds[$fid] = true;
                $folder = DriveFolder::withTrashed()->find($fid);
                if (! $folder) {
                    break;
                }
                $chain[] = [
                    'id' => (int) $folder->id,
                    'unit_id' => $folder->unit_id !== null ? (int) $folder->unit_id : null,
                    'user_id' => (int) $folder->user_id,
                    'parent_id' => $folder->parent_id !== null ? (int) $folder->parent_id : null,
                    'name' => (string) $folder->name,
                    'is_restricted' => (bool) $folder->is_restricted,
                    'is_system_managed' => (bool) $folder->is_system_managed,
                    'folder_scope' => $folder->folder_scope !== null ? (string) $folder->folder_scope : 'general',
                ];
                $fid = $folder->parent_id !== null ? (int) $folder->parent_id : null;
            }
            foreach (array_reverse($chain) as $node) {
                $handedOverFolders[] = $node;
            }
        }

        return [
            'captured_at' => gmdate('c'),
            'users' => User::whereIn('id', $userIds)->get()->map(static fn (User $u): array => [
                'id' => $u->id,
                'is_active' => (bool) $u->is_active,
                'role' => (string) $u->role,
                'access_modules' => $u->access_modules ?? [],
                'module_roles' => $u->module_roles,
                'password' => (string) $u->password,
                'revoke_tokens' => in_array($u->id, $revokeTokenUserIds, true),
            ])->all(),
            'unit_member_removals' => array_map(static fn (int $uid): array => ['user_id' => $uid, 'role' => 'office_admin'], $demotedAdminUserIds),
            'unit_member_user_ids' => array_values(array_unique(array_map('intval', $userIds))),
            'unit_members' => DB::table('drive_unit_members')
                ->whereIn('user_id', $userIds)
                ->get(['drive_unit_id', 'user_id', 'role'])
                ->map(static fn ($m): array => [
                    'drive_unit_id' => (int) $m->drive_unit_id,
                    'user_id' => (int) $m->user_id,
                    'role' => (string) $m->role,
                ])->all(),
            'employees' => Employee::withTrashed()->whereIn('id', $empIds)->get()->map(static fn (Employee $e): array => [
                'id' => $e->id,
                'location_id' => $e->location_id,
                'satuan_kerja' => $e->satuan_kerja,
                'resor' => $e->resor,
                'is_active' => (bool) $e->is_active,
                'inactive_reason' => $e->inactive_reason,
                'inactive_effective_date' => $e->inactive_effective_date?->toDateString(),
                'deleted_at' => $e->deleted_at?->toDateTimeString(),
            ])->all(),
            'deleted_share_ids' => $deletedShareIds,
            'restricted_folder_ids' => $restrictedFolderIds,
            'deactivated_location_ids' => $deactivatedLocIds,
            'handed_over_folders' => $handedOverFolders,
            'handed_over_files' => $handedOverFiles->map(static fn ($f) => $f->toArray())->all(),
            'force_deleted_files' => $forceDeletedFiles,
        ];
    }

    private function startDrStack(): void
    {
        $repo = dirname(base_path());
        $cmd = [
            'docker', 'compose', '-p', 'bksda-e2e',
            '--env-file', $repo . '/docker/e2e/.env.e2e.docker',
            '-f', $repo . '/docker-compose.e2e.yml',
            '--profile', 'dr',
            'up', '-d', 'e2e-db-dr', 'e2e-rustfs-dr', '--wait',
        ];
        $this->runSimpleCmd($cmd);
        $this->drContainersStarted = true;
    }

    private function stopDrStack(): void
    {
        $repo = dirname(base_path());
        $cmd = [
            'docker', 'compose', '-p', 'bksda-e2e',
            '--env-file', $repo . '/docker/e2e/.env.e2e.docker',
            '-f', $repo . '/docker-compose.e2e.yml',
            '--profile', 'dr',
            'stop', 'e2e-db-dr', 'e2e-rustfs-dr',
        ];
        try {
            $this->runSimpleCmd($cmd);
        } catch (\Throwable) {
        }
        $this->drContainersStarted = false;
    }

    private function startDrHttpServer(): void
    {
        $probe = $this->drHttp('GET', 'http://127.0.0.1:8002/__e2e_identity', timeout: 1);
        if ($probe['status'] > 0) {
            throw new \RuntimeException('FAIL-CLOSED: Port 8002 sudah terpakai sebelum server DR dinyalakan.');
        }

        $router = str_replace('\\', '/', dirname(__DIR__, 2) . '/Support/DriveE2E/e2e-dr-server-router.php');
        $this->drServerProc = proc_open(
            [PHP_BINARY, '-d', 'variables_order=EGPCS', '-S', '127.0.0.1:8002', $router],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            str_replace('\\', '/', base_path()),
            $this->buildMinimalWindowsEnv()
        );
        if (! is_resource($this->drServerProc)) {
            throw new \RuntimeException('Gagal menyalakan server HTTP DR :8002.');
        }
        fclose($pipes[0]);
        stream_set_blocking($pipes[1], false);
        stream_set_blocking($pipes[2], false);
        $st = proc_get_status($this->drServerProc);
        $this->drServerPid = (int) ($st['pid'] ?? 0);

        $deadline = microtime(true) + 20.0;
        while (microtime(true) < $deadline) {
            $r = $this->drHttp('GET', 'http://127.0.0.1:8002/__e2e_identity', timeout: 2);
            if ($r['status'] === 200) {
                return;
            }
            usleep(200000);
        }
        throw new \RuntimeException('Timeout menunggu Laravel DR :8002 siap.');
    }

    /**
     * Klien HTTP eksternal terisolasi khusus DR (:8002 & :9022) agar outbound guard Primary Laravel tetap fail-closed.
     *
     * @param  array<string, mixed>|null  $jsonBody
     * @return array{status: int, body: string, json: ?array<string, mixed>}
     */
    private function drHttp(string $method, string $url, ?string $bearer = null, ?array $jsonBody = null, int $timeout = 10): array
    {
        if (! str_starts_with($url, 'http://127.0.0.1:8002/') && ! str_starts_with($url, 'http://127.0.0.1:9022/')) {
            throw new \RuntimeException("FAIL-CLOSED DR TEST CLIENT: URL dilarang {$url}");
        }

        $ch = curl_init($url);
        $headers = ['Accept: application/json'];
        if ($bearer !== null && $bearer !== '') {
            $headers[] = 'Authorization: Bearer ' . $bearer;
        }
        $opts = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => min(2, $timeout),
            CURLOPT_HTTPHEADER => $headers,
        ];
        if ($jsonBody !== null) {
            $payload = json_encode($jsonBody, JSON_THROW_ON_ERROR);
            $headers[] = 'Content-Type: application/json';
            $opts[CURLOPT_HTTPHEADER] = $headers;
            $opts[CURLOPT_POSTFIELDS] = $payload;
        }
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        $body = is_string($raw) ? $raw : '';
        $decoded = json_decode($body, true);

        return [
            'status' => $status,
            'body' => $body,
            'json' => is_array($decoded) ? $decoded : null,
        ];
    }

    private function stopDrHttpServer(): void
    {
        if ($this->drServerPid) {
            @shell_exec("taskkill /T /F /PID {$this->drServerPid} >NUL 2>&1");
            $this->drServerPid = null;
        }
        if (is_resource($this->drServerProc)) {
            @proc_close($this->drServerProc);
            $this->drServerProc = null;
        }
    }

    /**
     * @param  list<string>  $cmd
     */
    private function runSimpleCmd(array $cmd): void
    {
        $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        fclose($pipes[0]);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $code = proc_close($proc);
        if ($code !== 0) {
            throw new \RuntimeException('Command failed (' . $code . '): ' . implode(' ', $cmd) . " | {$err} {$out}");
        }
    }

    private function copyDir(string $src, string $dst): void
    {
        mkdir($dst, 0775, true);
        foreach (scandir($src) ?: [] as $f) {
            if ($f === '.' || $f === '..') {
                continue;
            }
            $s = $src . '/' . $f;
            $d = $dst . '/' . $f;
            is_dir($s) ? $this->copyDir($s, $d) : copy($s, $d);
        }
    }

    private function deleteDirectoryRecursive(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }
        foreach (scandir($dir) ?: [] as $f) {
            if ($f === '.' || $f === '..') {
                continue;
            }
            $p = $dir . '/' . $f;
            is_dir($p) ? $this->deleteDirectoryRecursive($p) : @unlink($p);
        }
        @rmdir($dir);
    }
}
