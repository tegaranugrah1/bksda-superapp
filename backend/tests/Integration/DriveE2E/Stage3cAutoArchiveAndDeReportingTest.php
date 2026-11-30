<?php

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DriveAccess;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\Support\SyntheticPdf;
use Tests\TestCase;

/**
 * Stage 3C Suite 3:
 * Real AutoArchive (Cuti & Surat Tugas) + Locked-Archive Protections + Cuti Confidentiality Matrix
 * + Empirical Audit of deleteBestEffort() Retention + DeReporting Deep-Link & Folder Isolation.
 */
class Stage3cAutoArchiveAndDeReportingTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var list<string> */
    private array $localDirsToDelete = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage3c_autoarchive_retention_audit_and_dereporting_integration(): void
    {
        $ctx = $this->beginStage3cSuite('autoarchive-dereporting');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];

        try {
            $sa01 = $accounts['SA-01'];
            $admBalai = $accounts['ADM-BALAI'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $admSkw3 = $accounts['ADM-SKW3'];
            $uBalai1 = $accounts['USR-BALAI-1'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1B = $accounts['USR-SKW1-2'];
            $uSkw2 = $accounts['USR-SKW2-1'];
            $uSkw3 = $accounts['USR-SKW3-1'];
            $uSpare = $accounts['TMP-04'];
            $uRotator = $accounts['TMP-06'];

            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            // ADM-SKW1 mendapat akses kepegawaian + surat_tugas + dereporting; Admin Kantor lain (Balai, SKW2, SKW3) hanya drive + dereporting via IAM
            foreach ([$admBalai, $admSkw1, $admSkw2, $admSkw3] as $adm) {
                $unitSlug = $adm['location_code'];
                $unitId = (int) $topology['units_by_slug'][$unitSlug]['id'];
                $mods = $adm['code'] === 'ADM-SKW1'
                    ? ['drive', 'kepegawaian', 'surat_tugas', 'dereporting']
                    : ['drive', 'dereporting'];
                $modRoles = $adm['code'] === 'ADM-SKW1'
                    ? ['drive' => 'admin', 'kepegawaian' => 'admin', 'surat_tugas' => 'admin', 'dereporting' => 'admin']
                    : ['drive' => 'admin', 'dereporting' => 'admin'];
                $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$adm['employee_id']}/access", [
                    'role' => 'admin',
                    'is_active' => true,
                    'access_modules' => $mods,
                    'module_roles' => $modRoles,
                    'drive_admin_unit_id' => $unitId,
                ])->assertStatus(200);
            }

            foreach ([$uSkw1, $uSkw2, $uSkw3, $uBalai1, $uSpare] as $usr) {
                $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$usr['employee_id']}/access", [
                    'role' => 'user',
                    'is_active' => true,
                    'access_modules' => ['drive', 'kepegawaian', 'surat_tugas', 'dereporting'],
                    'module_roles' => ['drive' => 'user', 'kepegawaian' => 'user', 'surat_tugas' => 'user', 'dereporting' => 'user'],
                ])->assertStatus(200);
            }

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];

            // -----------------------------------------------------------------
            // 1. AutoArchive CUTI via Kepegawaian API + Replacement + Idempotency + Quota + Confidentiality + Locked Protections
            // -----------------------------------------------------------------
            $pdfBytes1 = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $pdfBytes2 = SyntheticPdf::document('Stage 3C replacement '.$this->runId);
            $sha1 = hash('sha256', $pdfBytes1);
            $sha2 = hash('sha256', $pdfBytes2);

            $skw1QuotaBefore = (int) DriveUnit::findOrFail($skw1UnitId)->usedStorageBytes();

            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $cutiRes = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records",
                [
                    'nomor_pengajuan' => "3C-CUTI-{$this->runId}",
                    'tanggal_pengajuan' => now()->toDateString(),
                    'jenis_cuti' => 'Cuti Sakit',
                    'alasan_cuti' => 'Arsip Cuti Stage 3C',
                    'jumlah_hari' => 1,
                    'tanggal_mulai' => now()->toDateString(),
                    'tanggal_selesai' => now()->toDateString(),
                    'status' => 'DISETUJUI',
                    'file_scan_surat_izin' => UploadedFile::fake()->createWithContent('cuti-awal.pdf', $pdfBytes1),
                ],
                ['Accept' => 'application/json']
            );
            $cutiRes->assertStatus(201);
            $cutiId = (int) $cutiRes->json('data.id');
            $cutiModel = EmployeeLeaveRequest::findOrFail($cutiId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $cutiId);
            if ($cutiModel->scan_surat_izin_path) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', (string) $cutiModel->scan_surat_izin_path);
            }

            $cutiArchive = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $cutiId)->firstOrFail();
            $this->assertTrue((bool) $cutiArchive->is_locked_archive);
            $this->assertNull($cutiArchive->user_id);
            $this->assertSame($skw1UnitId, (int) $cutiArchive->unit_id);
            $this->assertSame($sha1, (string) $cutiArchive->content_sha256);
            $this->assertSame($sha1, hash('sha256', (string) Storage::disk('drive')->get($cutiArchive->s3_key)));
            $this->assertGreaterThan($skw1QuotaBefore, (int) DriveUnit::findOrFail($skw1UnitId)->usedStorageBytes());

            // Replacement scan (Stage 7 Official Archive Versioning Opsi 2) -> rev1 dipertahankan historis + objek S3 lama utuh, rev2 menjadi current archive
            $firstCutiId = (int) $cutiArchive->id;
            $firstCutiKey = (string) $cutiArchive->s3_key;
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $repRes = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                "/api/kepegawaian/leave-requests/{$cutiId}/upload-scan",
                ['file_scan_surat_izin' => UploadedFile::fake()->createWithContent('cuti-revisi.pdf', $pdfBytes2)],
                ['Accept' => 'application/json']
            );
            $repRes->assertStatus(200);
            $cutiModel->refresh();
            if ($cutiModel->scan_surat_izin_path) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', (string) $cutiModel->scan_surat_izin_path);
            }
            $this->assertSame(2, DriveFile::where('source_module', 'cuti')->where('source_id', (string) $cutiId)->count());
            $this->assertSame(1, DriveFile::currentArchives()->where('source_module', 'cuti')->where('source_id', (string) $cutiId)->count());
            $cutiArchiveRev1 = DriveFile::findOrFail($firstCutiId);
            $cutiArchive = DriveFile::currentArchives()->where('source_module', 'cuti')->where('source_id', (string) $cutiId)->firstOrFail();
            $this->assertFalse((bool) $cutiArchiveRev1->is_current_archive);
            $this->assertSame((int) $cutiArchive->id, (int) $cutiArchiveRev1->superseded_by_file_id);
            $this->assertTrue(Storage::disk('drive')->exists($firstCutiKey), 'Objek S3 arsip cuti rev1 harus dipertahankan.');
            $this->assertSame(2, (int) $cutiArchive->archive_revision);
            $this->assertSame($sha2, (string) $cutiArchive->content_sha256);
            $this->assertSame($sha2, hash('sha256', (string) Storage::disk('drive')->get($cutiArchive->s3_key)));

            // Idempotency dispatch kedua dengan konten sama -> tetap 2 revisi (tanpa rev3)
            ArchiveOfficialDocument::dispatchSync(
                'cuti',
                $cutiId,
                'local',
                (string) $cutiModel->scan_surat_izin_path,
                'cuti-revisi.pdf',
                $skw1UnitId,
                (int) $admSkw1['user_id'],
                true
            );
            $this->assertSame(2, DriveFile::where('source_module', 'cuti')->where('source_id', (string) $cutiId)->count());
            $this->assertSame(1, DriveFile::currentArchives()->where('source_module', 'cuti')->where('source_id', (string) $cutiId)->count());

            // Kerahasiaan Arsip Cuti & Locked-Archive Protections:
            // - Subjek cuti (uSkw1), Admin Kepegawaian berwenang (admSkw1), & SA-01 -> 200
            // - Rekan sekantor (uSkw1B), user lintas kantor (uSkw2), & Admin Kantor tanpa hak kepegawaian (admSkw2/admSkw3) -> 403
            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(403);
            $this->apiCall((int) $uSkw1B['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(403);
            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(403);
            $this->apiCall((int) $admSkw3['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$cutiArchive->id}/url")->assertStatus(200);

            foreach ([(int) $uSkw1['user_id'], (int) $admSkw1['user_id'], (int) $sa01['user_id']] as $actorId) {
                $this->apiCall($actorId, 'DELETE', "/api/drive/file/{$cutiArchive->id}")->assertStatus(403);
                $this->apiCall($actorId, 'PUT', "/api/drive/file/{$cutiArchive->id}/rename", ['name' => 'tamper.pdf'])->assertStatus(403);
                $this->apiCall($actorId, 'POST', "/api/drive/file/{$cutiArchive->id}/transfer-ownership", ['target_user_id' => $actorId])->assertStatus(403);
                $this->apiCall($actorId, 'POST', "/api/drive/files/{$cutiArchive->id}/shares", ['share_type' => 'public'])->assertStatus(403);
                $this->apiCall($actorId, 'POST', "/api/drive/files/{$cutiArchive->id}/shares", [
                    'share_type' => 'internal',
                    'target_type' => 'user',
                    'target_id' => (int) $uSkw2['user_id'],
                    'role' => 'editor',
                ])->assertStatus(403);
            }
            // Simulasi edge case jika row arsip terkunci sempat berstatus trashed -> /force dan /restore tetap ditolak/terkunci
            DriveFile::withTrashed()->whereKey($cutiArchive->id)->update(['deleted_at' => now()]);
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/drive/file/{$cutiArchive->id}/force")->assertStatus(403);
            DriveFile::withTrashed()->whereKey($cutiArchive->id)->update(['deleted_at' => null]);
            $personalTarget = $this->createFolderViaApi((int) $sa01['user_id'], "E2E_3C_MOVE_DEST_{$this->runId}", null, null);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/files/{$cutiArchive->id}/move", [
                'destination_folder_id' => $personalTarget['id'],
            ])->assertStatus(403);

            // -----------------------------------------------------------------
            // 2. AutoArchive SURAT TUGAS + Replacement + Ambiguous -> MANUAL_REVIEW_REQUIRED
            // -----------------------------------------------------------------
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $stRes = $this->withToken($this->tokenFor((int) $uSkw1['user_id']))->post('/api/surat-tugas', [
                'nomor_surat' => "3C-ST-{$this->runId}",
                'maksud_tujuan' => 'Patroli Kawasan SKW I Stage 3C',
                'tanggal_mulai' => now()->addDay()->toDateString(),
                'tanggal_selesai' => now()->addDays(2)->toDateString(),
                'sumber_dana' => 'DIPA',
                'status' => 'pending',
                'employees' => [['id' => (int) $uSkw1['employee_id']]],
                'file_surat' => UploadedFile::fake()->createWithContent('st-awal.pdf', $pdfBytes1),
            ], ['Accept' => 'application/json']);
            $stRes->assertStatus(201);
            $stId = (string) $stRes->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', $stId);
            $this->localDirsToDelete[] = "surat-tugas/{$stId}";
            $this->assertSame(0, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stId)->count());

            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $queue = config('queue.default');
            try {
                // Force a dispatch failure after the business transaction commits.
                config(['queue.default' => 'next_rc_unavailable_queue']);
                $this->withToken($this->tokenFor((int) $admSkw1['user_id']))
                    ->putJson("/api/surat-tugas/{$stId}/approve", ['status' => 'approved'])
                    ->assertStatus(200);
            } finally {
                config(['queue.default' => $queue]);
            }
            $this->assertSame('approved', AssignmentLetter::findOrFail($stId)->status);
            $pending = DriveArchivePending::where('source_module', 'surat_tugas')->where('source_id', $stId)->sole();
            $this->assertSame(DriveArchivePending::STATUS_PENDING_DELIVERY, $pending->status);
            $this->assertSame($sha1, ArchiveOfficialDocument::computeDiskFileSha256('local', $pending->staging_path));
            $this->assertSame($skw1UnitId, $pending->owning_office_unit_id);
            $this->assertSame(0, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stId)->count());
            $officeUnit = DriveUnit::findOrFail($skw1UnitId);
            $savedQuota = (int) $officeUnit->storage_quota_bytes;
            try {
                $officeUnit->update(['storage_quota_bytes' => (int) $officeUnit->usedStorageBytes()]);
                DriveAccess::clearCache();
                $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'st', '--limit' => 10]));
                $this->assertSame(DriveArchivePending::STATUS_PENDING_QUOTA, $pending->refresh()->status);
                $this->assertSame($sha1, ArchiveOfficialDocument::computeDiskFileSha256('local', $pending->staging_path));
                $this->assertSame(0, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stId)->count());
                $this->assertFalse(DB::table('drive_uploads')->where('unit_id', $skw1UnitId)
                    ->where('reservation_type', 'system_archive')->whereIn('status', ['initiated', 'completing'])->exists());
            } finally {
                $officeUnit->update(['storage_quota_bytes' => $savedQuota]);
                DriveAccess::clearCache();
            }

            $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'st', '--limit' => 10]));

            $stArchive = DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stId)->firstOrFail();
            $this->assertTrue((bool) $stArchive->is_locked_archive);
            $this->assertSame($skw1UnitId, (int) $stArchive->unit_id);
            $this->assertSame($sha1, (string) $stArchive->content_sha256);
            $this->assertNull($stArchive->user_id);
            $this->assertSame($sha1, hash('sha256', (string) Storage::disk('drive')->get($stArchive->s3_key)));
            $this->assertSame(DriveArchivePending::STATUS_RESOLVED, $pending->refresh()->status);

            // Replacement upload via PUT /api/surat-tugas/{id} (Stage 7 Official Archive Versioning) -> rev1 dipertahankan historis, rev2 menjadi current
            $firstStKey = (string) $stArchive->s3_key;
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $stUpdRes = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post("/api/surat-tugas/{$stId}", [
                '_method' => 'PUT',
                'nomor_surat' => "3C-ST-{$this->runId}",
                'maksud_tujuan' => 'Patroli Kawasan SKW I Stage 3C Revisi',
                'tanggal_mulai' => now()->addDay()->toDateString(),
                'tanggal_selesai' => now()->addDays(2)->toDateString(),
                'sumber_dana' => 'DIPA',
                'status' => 'approved',
                'employees' => [['id' => (int) $uSkw1['employee_id']]],
                'file_surat' => UploadedFile::fake()->createWithContent('st-rev.pdf', $pdfBytes2),
            ], ['Accept' => 'application/json']);
            $stUpdRes->assertStatus(200);
            $this->assertSame(2, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stId)->count());
            $this->assertSame(1, DriveFile::currentArchives()->where('source_module', 'surat_tugas')->where('source_id', $stId)->count());
            $stArchive->refresh();
            $this->assertFalse((bool) $stArchive->is_current_archive);
            $this->assertTrue(Storage::disk('drive')->exists($firstStKey));
            $stArchiveCurrent = DriveFile::currentArchives()->where('source_module', 'surat_tugas')->where('source_id', $stId)->firstOrFail();
            $this->assertSame(2, (int) $stArchiveCurrent->archive_revision);
            $this->assertSame($sha2, (string) $stArchiveCurrent->content_sha256);

            // Lintas kantor pegawai via public submit (/api/surat-tugas/submit, created_by=null) -> arsip resmi tertunda hingga disetujui (DEF-06), lalu unit_id null & MANUAL_REVIEW_REQUIRED
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $stAmbigRes = $this->withoutToken()->post('/api/surat-tugas/submit', [
                'nomor_surat' => "3C-ST-AMB-{$this->runId}",
                'maksud_tujuan' => 'Patroli Gabungan Lintas SKW Stage 3C',
                'tanggal_mulai' => now()->addDays(5)->toDateString(),
                'tanggal_selesai' => now()->addDays(6)->toDateString(),
                'sumber_dana' => 'DIPA',
                'employees' => [
                    ['id' => (int) $uSkw1['employee_id']],
                    ['id' => (int) $uSkw2['employee_id']],
                ],
                'file_surat' => UploadedFile::fake()->createWithContent('st-ambig.pdf', $pdfBytes1),
            ], ['Accept' => 'application/json']);
            $stAmbigRes->assertStatus(201);
            $stAmbigId = (string) $stAmbigRes->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', $stAmbigId);
            $this->localDirsToDelete[] = "surat-tugas/{$stAmbigId}";
            $this->assertSame(0, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stAmbigId)->count());

            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $this->withToken($this->tokenFor((int) $sa01['user_id']))
                ->putJson("/api/surat-tugas/{$stAmbigId}/status", ['status' => 'approved'])
                ->assertStatus(200);

            $stAmbigFile = DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stAmbigId)->firstOrFail();
            $this->assertNull($stAmbigFile->unit_id);
            $this->assertSame('MANUAL_REVIEW_REQUIRED', (string) $stAmbigFile->archive_review_status);

            // -----------------------------------------------------------------
            // 3. Audit Empiris `deleteBestEffort()` / `purgeSuratIzinArchive()` (Tanpa Ubah Logic Kepegawaian)
            //    Menguji 3 caller (destroyRecord, adminDeleteScan, adminDestroy) pada status PENGAJUAN vs DISETUJUI
            // -----------------------------------------------------------------
            $auditMatrix = [];
            $cases = [
                ['caller' => 'destroyRecord', 'status' => 'PENGAJUAN', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/employees/{$empId}/leave-records/{$id}", 'body' => []],
                ['caller' => 'destroyRecord', 'status' => 'DISETUJUI', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/employees/{$empId}/leave-records/{$id}", 'body' => []],
                ['caller' => 'adminDeleteScan', 'status' => 'PENGAJUAN', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/leave-requests/{$id}/scan", 'body' => ['type' => 'surat_izin']],
                ['caller' => 'adminDeleteScan', 'status' => 'DISETUJUI', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/leave-requests/{$id}/scan", 'body' => ['type' => 'surat_izin']],
                ['caller' => 'adminDestroy', 'status' => 'PENGAJUAN', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/leave-requests/{$id}", 'body' => []],
                ['caller' => 'adminDestroy', 'status' => 'DISETUJUI', 'method' => 'DELETE', 'uri' => fn (int $empId, int $id) => "/api/kepegawaian/leave-requests/{$id}", 'body' => []],
            ];

            foreach ($cases as $idx => $case) {
                $offset = 20 + ($idx * 2);
                $this->app['auth']->forgetGuards();
                DriveAccess::clearCache();
                $createLeave = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                    "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records",
                    [
                        'nomor_pengajuan' => "3C-AUDIT-{$idx}-{$this->runId}",
                        'tanggal_pengajuan' => now()->toDateString(),
                        'jenis_cuti' => 'Cuti Sakit',
                        'alasan_cuti' => "Audit {$case['caller']} {$case['status']}",
                        'jumlah_hari' => 1,
                        'tanggal_mulai' => now()->addDays($offset)->toDateString(),
                        'tanggal_selesai' => now()->addDays($offset)->toDateString(),
                        'status' => $case['status'],
                        'file_scan_surat_izin' => UploadedFile::fake()->createWithContent("audit-{$idx}.pdf", $pdfBytes1),
                    ],
                    ['Accept' => 'application/json']
                );
                $createLeave->assertStatus(201);
                $lid = (int) $createLeave->json('data.id');
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $lid);
                $lrObj = EmployeeLeaveRequest::findOrFail($lid);
                if ($lrObj->scan_surat_izin_path) {
                    IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', (string) $lrObj->scan_surat_izin_path);
                }

                $dfBefore = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $lid)->firstOrFail();
                $s3Before = Storage::disk('drive')->exists($dfBefore->s3_key);
                $this->assertTrue($s3Before);

                $delResp = $this->apiCall(
                    (int) $admSkw1['user_id'],
                    $case['method'],
                    ($case['uri'])((int) $uSkw1['employee_id'], $lid),
                    $case['body']
                );
                $delResp->assertStatus(200);

                $dbAfter = DriveFile::withTrashed()->find($dfBefore->id) !== null;
                $s3After = Storage::disk('drive')->exists($dfBefore->s3_key);
                $this->assertSame($dbAfter, $s3After, 'Status DB dan objek RustFS harus tetap konsisten pasca purge.');
                $auditMatrix[] = [
                    'caller' => $case['caller'],
                    'status' => $case['status'],
                    'archive_exists_before' => true,
                    'archive_db_after' => $dbAfter,
                    'archive_s3_after' => $s3After,
                    'retention_gap_detected' => ($case['status'] === 'DISETUJUI' && ! $dbAfter),
                ];
            }

            // -----------------------------------------------------------------
            // 4. DeReporting Integration (Balai, SKW I/II/III, Global, Rename, Attachment, Share, Mutasi/Deaktivasi, BMN non-bypass, Deep-Link Parity)
            // -----------------------------------------------------------------
            // Anti-spoofing non-SA
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Spoof Unit {$this->runId}",
                'owning_unit_id' => $skw2UnitId,
            ])->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Spoof Global {$this->runId}",
                'is_global_form' => true,
            ])->assertStatus(403);

            // Buat 5 form: Balai, SKW I, SKW II, SKW III, & Global
            $formDefs = [
                ['label' => 'Balai', 'actor' => $admBalai['user_id'], 'payload' => ['title' => "Form Balai 3C {$this->runId}"], 'expected_unit' => $balaiUnitId, 'global' => false],
                ['label' => 'SKW1', 'actor' => $admSkw1['user_id'], 'payload' => ['title' => "Form SKW1 3C {$this->runId}"], 'expected_unit' => $skw1UnitId, 'global' => false],
                ['label' => 'SKW2', 'actor' => $admSkw2['user_id'], 'payload' => ['title' => "Form SKW2 3C {$this->runId}"], 'expected_unit' => $skw2UnitId, 'global' => false],
                ['label' => 'SKW3', 'actor' => $admSkw3['user_id'], 'payload' => ['title' => "Form SKW3 3C {$this->runId}"], 'expected_unit' => $skw3UnitId, 'global' => false],
                ['label' => 'Global', 'actor' => $sa01['user_id'], 'payload' => ['title' => "Form Global 3C {$this->runId}", 'is_global_form' => true, 'owning_unit_id' => $balaiUnitId], 'expected_unit' => $balaiUnitId, 'global' => true],
            ];
            $createdForms = [];
            foreach ($formDefs as $def) {
                $res = $this->apiCall((int) $def['actor'], 'POST', '/api/dereporting/forms', array_merge($def['payload'], [
                    'fields' => [
                        ['id' => 'judul', 'label' => 'Judul', 'type' => 'text', 'required' => true],
                        ['id' => 'lampiran', 'label' => 'Lampiran', 'type' => 'file', 'required' => true],
                    ],
                    'is_active' => true,
                ]))->assertStatus(201);
                $fid = (string) $res->json('data.id');
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $fid);
                $createdForms[$def['label']] = $res->json('data');
                $this->assertSame($def['expected_unit'], (int) $res->json('data.owning_unit_id'));
                $this->assertSame($def['expected_unit'], (int) $res->json('data.drive_folder.unit_id'));
            }

            // Rename sync Form SKW II -> folder Drive ikut berubah
            $skw2FormId = (string) $createdForms['SKW2']['id'];
            $skw2FormSlug = (string) $createdForms['SKW2']['slug'];
            $this->apiCall((int) $admSkw2['user_id'], 'PUT', "/api/dereporting/forms/{$skw2FormId}", [
                'title' => "Form SKW2 Renamed {$this->runId}",
                'fields' => [
                    ['id' => 'judul', 'label' => 'Judul', 'type' => 'text', 'required' => true],
                    ['id' => 'lampiran', 'label' => 'Lampiran', 'type' => 'file', 'required' => true],
                ],
                'is_active' => true,
            ])->assertStatus(200);
            $skw2Folder = DriveFolder::findOrFail((int) $createdForms['SKW2']['drive_folder_id']);
            $this->assertStringContainsString("Form SKW2 Renamed {$this->runId}", $skw2Folder->name);

            // Submit public ke form SKW II -> upload lampiran -> cek summary, responses, downloadAttachment, & shareResponseFolder
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $pubSub = $this->withoutToken()->post("/api/dereporting/public-forms/{$skw2FormSlug}/submit", [
                'judul' => 'Laporan Patroli SKW II',
                'lampiran' => UploadedFile::fake()->createWithContent('patroli-skw2.pdf', $pdfBytes1),
            ], ['Accept' => 'application/json']);
            $pubSub->assertStatus(201);
            $respId = (string) $pubSub->json('id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_response_id', $respId);
            $respModel = DynamicFormResponse::findOrFail($respId);
            $respFolder = DriveFolder::findOrFail($respModel->drive_folder_id);
            $this->assertSame($skw2UnitId, (int) $respFolder->unit_id);

            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/dereporting/forms/{$skw2FormId}/summary")->assertStatus(200);
            $respList = $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/dereporting/forms/{$skw2FormId}/responses")->assertStatus(200);

            // Verifikasi deep-link API parity (tidak lagi hardcode space=1 untuk SKW I/II/III)
            $this->assertSame($skw2UnitId, (int) $respList->json('form.owning_unit_id'));
            $this->assertSame($skw2UnitId, (int) $respList->json('form.drive_folder.unit_id'));
            $this->assertSame($skw2UnitId, (int) $respList->json('responses.data.0.drive_folder.unit_id'));

            $formsIndex = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/dereporting/forms')->assertStatus(200);
            $byId = collect($formsIndex->json('data'))->keyBy('id');
            foreach (['Balai' => $balaiUnitId, 'SKW1' => $skw1UnitId, 'SKW2' => $skw2UnitId, 'SKW3' => $skw3UnitId, 'Global' => $balaiUnitId] as $lbl => $expUnit) {
                $row = $byId->get($createdForms[$lbl]['id']);
                $this->assertNotNull($row, "Form {$lbl} harus muncul pada GET /api/dereporting/forms.");
                $this->assertSame($expUnit, (int) $row['owning_unit_id']);
                $this->assertSame($expUnit, (int) $row['drive_folder']['unit_id']);
            }

            // Download attachment response
            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/dereporting/forms/responses/{$respId}/download/lampiran")->assertStatus(200);

            // Share response folder scoped
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => (int) $uSkw2['user_id'],
                'role' => 'viewer',
            ])->assertStatus(403);
            $okShare = $this->apiCall((int) $admSkw2['user_id'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => (int) $uSkw2['user_id'],
                'role' => 'viewer',
            ])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $okShare->json('share.id'));

            // Stabilitas saat creator dimutasi & dinonaktifkan: form SKW I tetap terkunci di SKW I
            $skw1CreatorForm = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Form Creator Nonaktif {$this->runId}",
                'fields' => [['id' => 'isi', 'label' => 'Isi', 'type' => 'text', 'required' => true]],
                'is_active' => true,
            ])->assertStatus(201);
            $creatorFormId = (string) $skw1CreatorForm->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $creatorFormId);

            // Berikan TMP-04 (Balai) hak BMN Admin namun bukan Drive Admin -> tidak boleh bypass isolasi kantor Drive
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => ['bmn' => 'admin', 'drive' => 'user'],
            ])->assertStatus(200);
            $this->apiCall((int) $uSpare['user_id'], 'GET', "/api/drive?space={$skw2UnitId}")->assertStatus(403);

            // Mutasi & deaktivasi creator tidak merusak kepemilikan unit form existing
            $empCreator = Employee::findOrFail($uSkw1['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empCreator->id}", [
                'nama_lengkap' => $empCreator->nama_lengkap,
                'nip' => $empCreator->nip,
                'location_id' => $topology['offices']['skw-3-balikpapan']['id'],
                'satuan_kerja' => $topology['offices']['skw-3-balikpapan']['name'],
                'is_active' => false,
            ])->assertStatus(200);
            $this->assertSame($skw1UnitId, (int) DynamicForm::findOrFail($creatorFormId)->owning_unit_id);

            $this->recorder->record([
                'tc_id' => 'TC-3C-AUTOARCHIVE-DEREPORTING',
                'req_ref' => 'AutoArchive Cuti & Surat Tugas + Locked Protection + deleteBestEffort Audit + DeReporting Deep-Link Parity',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / Admin Kantor / Public DeReporting',
                'endpoint' => '/api/kepegawaian/* + /api/surat-tugas + /api/dereporting/forms*',
                'http_status' => 200,
                'side_effects' => [
                    'deleteBestEffort_audit' => $auditMatrix,
                    'dereporting_forms_verified' => array_keys($createdForms),
                ],
                'notes' => 'AutoArchive Cuti/ST, proteksi arsip terkunci, deep-link API parity 5 varian form, dan audit empiris deleteBestEffort() selesai.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach (array_unique($this->localDirsToDelete) as $dir) {
                Storage::disk('local')->deleteDirectory($dir);
            }
            $this->finishStage3cCleanup($cursors);
        }

        $this->assertStage3cClean();
    }
}
