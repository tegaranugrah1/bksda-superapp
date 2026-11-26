<?php

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DriveAccess;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\Stage3aEvidenceRecorder;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Stage 3A — Cross-Module Integration & AutoArchive Ownership/Quota Characterization
 * (IAM, Kepegawaian, Master Lokasi, DeReporting, AutoArchive Cuti & Surat Tugas, BMN legacy disk, Persuratan local disk).
 */
class Stage3aCrossModuleAndAutoArchiveTest extends TestCase
{
    private string $runId = '';
    private Stage3aEvidenceRecorder $recorder;
    /** @var array<int, string> */
    private array $tokens = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
    }

    #[Test]
    public function stage3a_verifies_autoarchive_ownership_quota_dereporting_bmn_and_storage_isolation(): void
    {
        $this->runId = 'stage3a_xmod_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('cross-module-autoarchive', $this->runId);
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        try {
            $topology = OrganizationDiscovery::discoverAndValidate();
            $prov = AccountRegistryBuilder::provision($this->runId, true);
            $this->assertCount(47, $prov['accounts']);
            foreach ($prov['credentials'] as $cred) {
                $this->recorder->registerSecrets([$cred['password']]);
            }

            IntegrityAndCleanupService::writeManifestAtomic($this->runId, [
                'status' => 'running',
                'pid' => getmypid(),
                'profile' => 'INTEGRATION_E2E',
                'resources' => [
                    'user_ids' => array_values(array_column($prov['accounts'], 'user_id')),
                    'employee_ids' => array_values(array_column($prov['accounts'], 'employee_id')),
                ],
            ]);

            $fixturesDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'fixtures';
            $fixtures = SyntheticFixtureFactory::createStandardSuite($this->runId, $fixturesDir);
            $accounts = $prov['accounts'];
            $sa01 = $accounts['SA-01'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admBalai = $accounts['ADM-BALAI'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw2 = $accounts['USR-SKW2-1'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];

            // =================================================================
            // 1. AutoArchive Cuti & Surat Tugas — Real PG + Real RustFS + Quota + Idempotency + Lifecycle
            // =================================================================
            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $pdfSha = hash('sha256', $pdfBytes);
            $cutiRel = "cuti_scans/surat_izin/e2e-cuti-{$this->runId}.pdf";
            $stRel = "surat_tugas/e2e-st-{$this->runId}.pdf";

            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $cutiRel);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $stRel);
            $this->assertTrue(Storage::disk('local')->put($cutiRel, $pdfBytes));
            $this->assertTrue(Storage::disk('local')->put($stRel, $pdfBytes));

            $localAbsCuti = str_replace('\\', '/', Storage::disk('local')->path($cutiRel));
            $e2eStorageNorm = str_replace('\\', '/', IntegrityAndCleanupService::storageRoot());
            $this->assertStringStartsWith($e2eStorageNorm . '/', $localAbsCuti);

            $leaveReq = EmployeeLeaveRequest::create([
                'employee_id' => $uSkw1['employee_id'],
                'nomor_pengajuan' => 'CUTI/E2E/' . substr($this->runId, -6),
                'tanggal_pengajuan' => now()->toDateString(),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'E2E AutoArchive Cuti Characterization',
                'jumlah_hari' => 1,
                'tanggal_mulai' => now()->toDateString(),
                'tanggal_selesai' => now()->toDateString(),
                'alamat_menjalankan_cuti' => 'Samarinda',
                'telepon' => '081200000001',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $cutiRel,
                'scan_surat_izin_nama' => 'sk-cuti-e2e.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $leaveReq->id);

            $stLetter = AssignmentLetter::create([
                'nomor_surat' => 'ST/E2E/' . substr($this->runId, -6),
                'maksud_tujuan' => 'E2E AutoArchive Surat Tugas Characterization',
                'tanggal_mulai' => now()->toDateString(),
                'tanggal_selesai' => now()->addDays(1)->toDateString(),
                'file_surat_path' => $stRel,
                'status' => 'approved',
                'created_by' => $uSkw1['user_id'],
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', (string) $stLetter->id);

            // Dispatch Cuti archive via EmployeeLeaveRequest method (runs terminating callback when APP_ENV=e2e & queue=sync) & Surat Tugas archive
            $leaveReq->archiveSuratIzin((int) $uSkw1['user_id']);
            $this->app->terminate();
            // Reboot fresh HTTP container so Container::$terminatingCallbacks does not re-fire on later PHPUnit HTTP requests
            $this->refreshApplication();
            E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
            ArchiveOfficialDocument::dispatchSync('surat_tugas', (string) $stLetter->id, 'local', $stRel, 'st-e2e.pdf', null, (int) $uSkw1['user_id'], true);

            $cutiDrive = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leaveReq->id)->firstOrFail();
            $stDrive = DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $stLetter->id)->firstOrFail();
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $cutiDrive->id);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $stDrive->id);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $cutiDrive->s3_key);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stDrive->s3_key);

            // Verify actual unit_id=null, folder_id=null, user_id=uSkw1, S3 key prefix system_archive/, exact RustFS SHA-256
            $this->assertNull($cutiDrive->unit_id);
            $this->assertNull($cutiDrive->folder_id);
            $this->assertSame((int) $uSkw1['user_id'], (int) $cutiDrive->user_id);
            $this->assertStringStartsWith('system_archive/' . date('Y') . '/cuti/', $cutiDrive->s3_key);
            $this->assertNull($stDrive->unit_id);
            $this->assertNull($stDrive->folder_id);
            $this->assertSame((int) $uSkw1['user_id'], (int) $stDrive->user_id);
            $this->assertStringStartsWith('system_archive/' . date('Y') . '/surat_tugas/', $stDrive->s3_key);
            $this->assertSame($pdfSha, hash('sha256', (string) Storage::disk('drive')->get($cutiDrive->s3_key)));
            $this->assertSame($pdfSha, hash('sha256', (string) Storage::disk('drive')->get($stDrive->s3_key)));

            // Quota consumption check: personal quota > 0, unit quota = 0
            $personalUsed = (int) DriveFile::withTrashed()->where('user_id', $uSkw1['user_id'])->whereNull('unit_id')->sum('size_bytes');
            $skw1UnitUsed = (int) DriveFile::withTrashed()->where('unit_id', $skw1UnitId)->sum('size_bytes');
            $this->assertSame((int) $cutiDrive->size_bytes + (int) $stDrive->size_bytes, $personalUsed);
            $this->assertSame(0, $skw1UnitUsed);

            // Idempotency check: replaceExisting=false keeps 1 row, replaceExisting=true replaces without duplicate
            ArchiveOfficialDocument::dispatchSync('cuti', (string) $leaveReq->id, 'local', $cutiRel, 'sk-cuti-dup.pdf', null, (int) $uSkw1['user_id'], false);
            $this->assertSame(1, DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $leaveReq->id)->count());
            ArchiveOfficialDocument::dispatchSync('surat_tugas', (string) $stLetter->id, 'local', $stRel, 'st-e2e-v2.pdf', null, (int) $uSkw1['user_id'], true);
            $stDriveAfterReplace = DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $stLetter->id)->firstOrFail();
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stDriveAfterReplace->s3_key);
            $this->assertSame(1, DriveFile::withTrashed()->where('source_module', 'surat_tugas')->where('source_id', (string) $stLetter->id)->count());
            $this->assertSame('st-e2e-v2.pdf', $stDriveAfterReplace->name);

            // Permission & lifecycle impact:
            // - ADM-SKW1 (unit manager) -> 403 on uSkw1's archived official doc; SA-01 -> 200; uSkw1 -> 200
            $this->assertSame(403, $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$cutiDrive->id}/url")->status());
            $this->assertSame(200, $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$cutiDrive->id}/url")->status());
            $this->assertSame(200, $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$cutiDrive->id}/url")->status());

            // - Cross-office mutation of uSkw1 SKW1 -> SKW2 keeps archived files in uSkw1's personal Drive Saya (unit_id stays null!)
            $empSkw1 = Employee::findOrFail($uSkw1['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSkw1->id}", [
                'nip' => $empSkw1->nip,
                'nama_lengkap' => $empSkw1->nama_lengkap,
                'location_id' => $topology['locations_by_code']['skw-2-tenggarong']['id'],
            ])->assertStatus(200);
            $this->assertSame(200, $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$cutiDrive->id}/url")->status());
            $this->assertNull($cutiDrive->fresh()->unit_id);

            // - Employee owner CAN force-delete official Cuti archive permanently!
            $this->apiCall((int) $uSkw1['user_id'], 'DELETE', "/api/drive/file/{$cutiDrive->id}")->assertStatus(200);
            $this->apiCall((int) $uSkw1['user_id'], 'DELETE', "/api/drive/file/{$cutiDrive->id}/force")->assertStatus(200);
            $this->assertFalse(Storage::disk('drive')->exists($cutiDrive->s3_key));
            $this->assertNull(DriveFile::withTrashed()->find($cutiDrive->id));

            // - Deactivate employee & handover remaining official Surat Tugas archive to Balai unit
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$empSkw1->id}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            $rOwners = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/drive/admin/inactive-owners');
            $rOwners->assertStatus(200);
            $this->assertContains((int) $uSkw1['user_id'], array_column((array) $rOwners->json('data'), 'id'));

            $rHandoverSt = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => $uSkw1['user_id'],
                'to_user_id' => $admBalai['user_id'],
                'destination_unit_id' => $balaiUnitId,
            ]);
            $rHandoverSt->assertStatus(200);
            if ($afId = $rHandoverSt->json('archive_folder.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $afId);
            }
            $stFresh = $stDriveAfterReplace->fresh();
            $this->assertSame($balaiUnitId, (int) $stFresh->unit_id);
            $this->assertSame((int) $admBalai['user_id'], (int) $stFresh->user_id);

            $this->recorder->record([
                'tc_id' => 'TC-AUTOARCHIVE-CUTI-AND-SURAT-TUGAS',
                'req_ref' => 'Sec 8 AutoArchive Ownership, Quota & Lifecycle',
                'gap_ref' => 'GAP-01 / GAP-02',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => "{$uSkw1['code']} & {$admSkw1['code']} & {$sa01['code']}",
                'target' => 'ArchiveOfficialDocument (cuti & surat_tugas) on PG + RustFS',
                'method' => 'JOB/HTTP',
                'endpoint' => 'ArchiveOfficialDocument + /api/drive/*',
                'http_status' => 200,
                'response_excerpt' => [
                    'unit_id' => null,
                    'folder_id' => null,
                    'user_id' => (int) $uSkw1['user_id'],
                    'personal_quota_bytes_added' => $personalUsed,
                    'unit_quota_bytes_added' => $skw1UnitUsed,
                    'adm_skw1_access_status' => 403,
                    'sa01_access_status' => 200,
                    'owner_force_delete_official_doc' => 200,
                    'handover_after_deact_dest_unit' => (int) $stFresh->unit_id,
                    'cuti_s3_prefix' => 'system_archive/' . date('Y') . '/cuti/',
                    'st_s3_prefix' => 'system_archive/' . date('Y') . '/surat_tugas/',
                ],
                'expected_to_be' => 'Official Cuti & Surat Tugas should archive to organization unit/kepegawaian folder with organization quota, protected from unilateral user force-delete',
                'actual_as_is' => 'Both callers pass unit_id=null -> archived into personal Drive Saya consuming personal drive_quota_bytes, invisible to ADM-SKW1 (403), force-deletable by employee, and subject to personal handover on deactivation',
                'source_refs' => ['ArchiveOfficialDocument.php:185-235', 'EmployeeLeaveRequest.php:154', 'AssignmentLetter.php:90'],
                'severity' => 'High',
            ]);

            // =================================================================
            // 2. DeReporting Integration & shareResponseFolder Impact Analysis
            // =================================================================
            Cache::flush();
            $drActors = $this->provisionDeReportingActors($topology);
            $rFormCreate = $this->apiCall($drActors['DR-SKW1-USER'], 'POST', '/api/dereporting/forms', [
                'title' => 'E2E Form Insiden ' . substr($this->runId, -5),
                'description' => 'Stage 3A DeReporting integration probe',
                'fields' => [
                    ['id' => 'judul_laporan', 'type' => 'text', 'label' => 'Judul Laporan', 'required' => true],
                    ['id' => 'nama_pelapor', 'type' => 'text', 'label' => 'Nama Pelapor', 'required' => true],
                    ['id' => 'foto_bukti', 'type' => 'file', 'label' => 'Foto Dokumentasi', 'required' => false, 'max_files' => 2],
                ],
                'is_active' => true,
            ]);
            $rFormCreate->assertStatus(201);
            $formId = (string) $rFormCreate->json('data.id');
            $formSlug = (string) $rFormCreate->json('data.slug');
            $formFolderId = (int) $rFormCreate->json('data.drive_folder_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $formId);
            if ($formFolderId > 0) {
                $parentDeRepFolderId = (int) DriveFolder::whereKey($formFolderId)->value('parent_id');
                if ($parentDeRepFolderId > 0) {
                    IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $parentDeRepFolderId);
                }
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $formFolderId);
            }

            // Submit public form with valid PNG upload -> real RustFS drive bucket
            $pngUpload = UploadedFile::fake()->image('laporan-e2e.png', 120, 80);
            $rPublicSubmit = $this->post("/api/dereporting/public-forms/{$formSlug}/submit", [
                'judul_laporan' => 'Patroli Rutin Stage 3A',
                'nama_pelapor' => 'Petugas Sintetis',
                'foto_bukti' => [$pngUpload],
            ]);
            $rPublicSubmit->assertStatus(201);
            $respId = (string) $rPublicSubmit->json('id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_response_id', $respId);
            $drResponse = DynamicFormResponse::findOrFail($respId);
            if ($drResponse->drive_folder_id) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $drResponse->drive_folder_id);
            }
            $drDriveFiles = DriveFile::where('source_module', 'dereporting')
                ->where('source_id', 'like', "{$respId}%")
                ->get();
            foreach ($drDriveFiles as $df) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $df->id);
                IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $df->s3_key);
                $this->assertTrue(Storage::disk('drive')->exists($df->s3_key));
            }
            $this->assertGreaterThanOrEqual(2, $drDriveFiles->count());
            $this->assertSame($balaiUnitId, (int) DriveFolder::whereKey($formFolderId)->value('unit_id'));

            // Test shareResponseFolder authorization across Creator, SKW1 Manager, Balai Manager, & Global Admin
            $rShareByCreator = $this->apiCall($drActors['DR-SKW1-USER'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => $uSkw2['user_id'],
                'role' => 'viewer',
            ]);
            $rShareByCreator->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $rShareByCreator->json('share.id'));

            $rShareBySkw1Mgr = $this->apiCall($drActors['DR-SKW1-MGR'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'unit',
                'target_id' => $skw1UnitId,
                'role' => 'viewer',
            ]);
            $rShareBySkw1Mgr->assertStatus(403);

            $rShareByBalaiMgr = $this->apiCall($drActors['DR-BALAI-MGR'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'unit',
                'target_id' => $balaiUnitId,
                'role' => 'viewer',
            ]);
            $rShareByBalaiMgr->assertStatus(403);

            $rShareByGlobalAdmin = $this->apiCall($drActors['DR-GLOBAL-ADMIN'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => $accounts['USR-BALAI-1']['user_id'],
                'role' => 'viewer',
            ]);
            $rShareByGlobalAdmin->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $rShareByGlobalAdmin->json('share.id'));

            $this->recorder->record([
                'tc_id' => 'TC-DEREPORTING-DRIVE-SYNC-AND-SHARE',
                'req_ref' => 'Sec 8 DeReporting & GAP-01 Office Scope Impact',
                'gap_ref' => 'GAP-01',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => 'DR-SKW1-USER, DR-SKW1-MGR, DR-BALAI-MGR, DR-GLOBAL-ADMIN',
                'target' => "DynamicForm {$formId} & response {$respId}",
                'method' => 'POST',
                'endpoint' => '/api/dereporting/forms/responses/{id}/share',
                'http_status' => 201,
                'response_excerpt' => [
                    'form_folder_unit_id' => (int) DriveFolder::whereKey($formFolderId)->value('unit_id'),
                    'creator_share_status' => $rShareByCreator->status(),
                    'skw1_mgr_share_status' => $rShareBySkw1Mgr->status(),
                    'balai_mgr_share_status' => $rShareByBalaiMgr->status(),
                    'global_admin_cross_office_share_status' => $rShareByGlobalAdmin->status(),
                    'files_archived_to_rustfs' => $drDriveFiles->count(),
                ],
                'expected_to_be' => 'Balai Admin Kantor scoped to balai-samarinda (or form unit); Global Admin bypass removed',
                'actual_as_is' => 'Form folder hardcodes unit_id=balai-samarinda regardless of creator unit; Balai & SKW1 managers both get 403 while Global Drive Admin bypasses cross-office with 201',
                'source_refs' => ['FormBuilderController.php:53-80,912-966'],
                'severity' => 'Medium',
            ]);

            // =================================================================
            // 3. BMN / Master Lokasi Sync & Legacy Bucket (`s3`) vs Persuratan (`local`) Isolation
            // =================================================================
            $skw1ParentLoc = $topology['locations_by_code']['skw-1-berau'];
            $tempLoc = Location::create([
                'parent_id' => $skw1ParentLoc['id'],
                'location_type' => Location::TYPE_RESOR,
                'code' => 'resor_e2e_' . substr(md5($this->runId), 0, 6),
                'name' => 'Resor Sementara E2E',
                'unit_kerja' => $skw1ParentLoc['unit_kerja'],
                'drive_unit_id' => $skw1UnitId,
                'is_restricted' => true,
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'temp_location_id', (string) $tempLoc->id);
            $syncedFolder = $tempLoc->syncDriveFolder((int) $sa01['user_id']);
            $this->assertNotNull($syncedFolder);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $syncedFolder->id);
            $this->assertSame($skw1UnitId, (int) $syncedFolder->unit_id);
            $this->assertSame((string) $tempLoc->id, (string) $syncedFolder->location_id);

            $bmnLegacyKey = "e2e-bmn-probe/{$this->runId}/asset-doc.txt";
            $legacyBucket = (string) config('filesystems.disks.s3.bucket', 'bksda-e2e-legacy');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $bmnLegacyKey, ['bucket' => $legacyBucket]);
            $this->assertTrue(Storage::disk('s3')->put($bmnLegacyKey, 'bmn-legacy-e2e-probe'));
            $this->assertTrue(Storage::disk('s3')->exists($bmnLegacyKey));
            $this->assertFalse(Storage::disk('drive')->exists($bmnLegacyKey));

            $suratRel = "surat_masuk/e2e-surat-{$this->runId}.pdf";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $suratRel);
            $this->assertTrue(Storage::disk('local')->put($suratRel, $pdfBytes));
            $localAbsSurat = str_replace('\\', '/', Storage::disk('local')->path($suratRel));
            $this->assertStringStartsWith($e2eStorageNorm . '/', $localAbsSurat);

            $this->recorder->record([
                'tc_id' => 'TC-BMN-LOC-AND-STORAGE-ISOLATION',
                'req_ref' => 'Sec 8 BMN, Master Lokasi & Persuratan Storage Isolation',
                'as_is_status' => 'PASS',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / System',
                'target' => 'Location::syncDriveFolder + s3 (bksda-e2e-legacy) + local (storage/e2e)',
                'method' => 'INTERNAL',
                'endpoint' => 'Location::syncDriveFolder & Storage::disk(s3|drive|local)',
                'http_status' => 200,
                'storage_state' => [
                    'legacy_s3_bucket' => $legacyBucket,
                    'legacy_in_drive_bucket' => false,
                    'local_paths_inside_e2e' => true,
                ],
                'expected_to_be' => 'Location syncs to drive_folders; BMN legacy disk & Persuratan local disk isolated from Drive bucket & dev storage',
                'actual_as_is' => 'Observed PASS',
            ]);

            $evidencePath = $this->recorder->flush([
                'topology_summary' => $topology['summary'],
            ]);
            $this->assertFileExists($evidencePath);
        } finally {
            if ($this->runId !== '') {
                @IntegrityAndCleanupService::cleanupRun($this->runId, true);
                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $this->assertTrue($integrity['clean'], 'Scan integritas menemukan sisa orphan: ' . json_encode($integrity));
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($quotas['consistent'], 'Quota tidak konsisten: ' . json_encode($quotas));
    }

    /**
     * @param  array<string, mixed>  $topology
     * @return array<string, int>
     */
    private function provisionDeReportingActors(array $topology): array
    {
        $short = strtoupper(substr(hash('sha256', $this->runId . ':dr'), 0, 6));
        $skw1Loc = $topology['locations_by_code']['skw-1-berau'];
        $balaiLoc = $topology['locations_by_code']['balai-samarinda'];

        $specs = [
            'DR-SKW1-USER' => ['role' => 'pegawai', 'modules' => ['drive', 'dereporting'], 'mod_roles' => ['drive' => 'user', 'dereporting' => 'user'], 'loc' => $skw1Loc, 'mgr_unit' => null],
            'DR-SKW1-MGR' => ['role' => 'pegawai', 'modules' => ['drive', 'dereporting'], 'mod_roles' => ['drive' => 'user', 'dereporting' => 'user'], 'loc' => $skw1Loc, 'mgr_unit' => $skw1Loc['drive_unit_id']],
            'DR-BALAI-MGR' => ['role' => 'pegawai', 'modules' => ['drive', 'dereporting'], 'mod_roles' => ['drive' => 'user', 'dereporting' => 'user'], 'loc' => $balaiLoc, 'mgr_unit' => $balaiLoc['drive_unit_id']],
            'DR-GLOBAL-ADMIN' => ['role' => 'admin', 'modules' => ['drive', 'dereporting'], 'mod_roles' => ['drive' => 'admin', 'dereporting' => 'user'], 'loc' => $balaiLoc, 'mgr_unit' => null],
        ];

        $out = [];
        foreach ($specs as $code => $cfg) {
            $nip = "E2E_{$short}_{$code}";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_nip', $nip);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_username', $nip);

            $emp = Employee::create([
                'nip' => $nip,
                'nama_lengkap' => "Actor {$code}",
                'email' => strtolower("dr.{$code}.{$short}") . '@e2e.bksda.invalid',
                'satuan_kerja' => $cfg['loc']['unit_kerja'],
                'location_id' => $cfg['loc']['id'],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $emp->id);

            $pwd = bin2hex(random_bytes(8)) . '!Dr#9';
            $this->recorder->registerSecrets([$pwd]);
            $user = User::create([
                'name' => "Actor {$code}",
                'username' => $nip,
                'email' => strtolower("dr.{$code}.{$short}") . '@e2e.bksda.invalid',
                'password' => $pwd,
                'must_change_password' => false,
                'role' => $cfg['role'],
                'access_modules' => $cfg['modules'],
                'module_roles' => $cfg['mod_roles'],
                'permissions' => [],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_id', $user->id);

            if ($cfg['mgr_unit']) {
                $mid = DB::table('drive_unit_members')->insertGetId([
                    'drive_unit_id' => $cfg['mgr_unit'],
                    'user_id' => $user->id,
                    'role' => 'manager',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_unit_member_id', $mid);
            }
            $out[$code] = $user->id;
        }

        return $out;
    }

    private function tokenFor(int $userId): string
    {
        if (! isset($this->tokens[$userId])) {
            $user = User::findOrFail($userId);
            $tok = $user->createToken('e2e-stage3a-xmod')->plainTextToken;
            $this->tokens[$userId] = $tok;
            $this->recorder->registerSecrets([$tok]);
        }

        return $this->tokens[$userId];
    }

    private function apiCall(int $userId, string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($this->tokenFor($userId))->json($method, $uri, $data);
    }
}
