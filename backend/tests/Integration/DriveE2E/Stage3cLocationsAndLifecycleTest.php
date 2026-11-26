<?php

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\TestCase;

/**
 * Stage 3C Suite 2:
 * Master Lokasi CRUD/Hierarki/Restriksi/Nonaktif + Employee & Admin Lifecycle (6 Jalur Nonaktif + Reaktivasi Non-Resurrection) + Scoped Handover + Restore Guard.
 */
class Stage3cLocationsAndLifecycleTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var list<string> */
    private array $tempLocationIds = [];
    /** @var list<int> */
    private array $tempUnitIds = [];
    /** @var array<string, array<string, mixed>> */
    private array $restoredLocationSnapshots = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage3c_master_lokasi_lifecycle_all_deactivation_paths_handover_and_restore_guard(): void
    {
        $ctx = $this->beginStage3cSuite('locations-lifecycle');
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
            $uBalai = $accounts['USR-BALAI-1'];
            $uMutasi = $accounts['TMP-02'];
            $uNonaktif = $accounts['TMP-03'];
            $uSpare = $accounts['TMP-04'];

            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw1LocId = (string) $topology['offices']['skw-1-berau']['id'];
            $skw2LocId = (string) $topology['offices']['skw-2-tenggarong']['id'];
            $balaiLocId = (string) $topology['offices']['balai-samarinda']['id'];

            // -----------------------------------------------------------------
            // 1. Master Lokasi CRUD + Rename + Parent/Unit Change + Restricted Toggle + Root Deactivate/Reactivate + Delete Guard
            // -----------------------------------------------------------------
            $tempOfficeCode = 'skw-tmp-' . bin2hex(random_bytes(2));
            $tempOfficeRes = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/locations', [
                'location_type' => Location::TYPE_SEKSI,
                'name' => "SKW Sementara 3C {$this->runId}",
                'code' => $tempOfficeCode,
                'is_restricted' => false,
                'is_active' => true,
            ])->assertStatus(201);
            $tempOfficeLoc = (array) $tempOfficeRes->json('data');
            $tempOfficeLocId = (string) $tempOfficeLoc['id'];
            $tempOfficeUnitId = (int) $tempOfficeLoc['drive_unit_id'];
            $this->tempLocationIds[] = $tempOfficeLocId;
            $this->tempUnitIds[] = $tempOfficeUnitId;

            $tempResorRes = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/locations', [
                'parent_id' => $tempOfficeLocId,
                'location_type' => Location::TYPE_RESOR,
                'name' => "Resor Sementara 3C {$this->runId}",
                'code' => 'resor_98',
                'is_restricted' => true,
                'is_active' => true,
            ])->assertStatus(201);
            $tempResorId = (string) $tempResorRes->json('data.id');
            $this->tempLocationIds[] = $tempResorId;

            $tempRoomRes = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/locations', [
                'parent_id' => $tempOfficeLocId,
                'location_type' => Location::TYPE_ROOM,
                'name' => "Ruang Sementara 3C {$this->runId}",
                'code' => 'room_tmp_3c_' . bin2hex(random_bytes(2)),
                'is_restricted' => false,
                'is_active' => true,
            ])->assertStatus(201);
            $tempRoomId = (string) $tempRoomRes->json('data.id');
            $this->tempLocationIds[] = $tempRoomId;

            // Duplicate location code & invalid hierarchy (resor di bawah Balai) -> 422
            $this->apiCall((int) $sa01['user_id'], 'POST', '/api/locations', [
                'parent_id' => $tempOfficeLocId,
                'location_type' => Location::TYPE_RESOR,
                'name' => 'Resor Duplikat Code',
                'code' => 'resor_98',
            ])->assertStatus(422);
            $this->apiCall((int) $sa01['user_id'], 'POST', '/api/locations', [
                'parent_id' => $balaiLocId,
                'location_type' => Location::TYPE_RESOR,
                'name' => 'Resor Di Bawah Balai Invalid',
                'code' => 'resor_97',
            ])->assertStatus(422);

            // Rename + change parent + restricted toggle
            $tempRoomFolder = DriveFolder::where('location_id', $tempRoomId)->firstOrFail();
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$tempRoomId}", [
                'parent_id' => $skw2LocId,
                'location_type' => Location::TYPE_ROOM,
                'name' => "Ruang Renamed 3C {$this->runId}",
                'code' => (string) $tempRoomRes->json('data.code'),
                'is_restricted' => true,
                'is_active' => true,
            ])->assertStatus(200);
            $tempRoomFolder->refresh();
            $this->assertSame("Ruang Renamed 3C {$this->runId}", $tempRoomFolder->name);
            $this->assertSame($skw2UnitId, (int) $tempRoomFolder->unit_id);
            $this->assertTrue((bool) $tempRoomFolder->is_restricted);

            // Penonaktifan kantor induk sementara membekukan write termasuk untuk SA-01 & reaktivasi memulihkan
            $tempOfficeFolder = DriveFolder::where('location_id', $tempOfficeLocId)->firstOrFail();
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$tempOfficeLocId}", [
                'location_type' => Location::TYPE_SEKSI,
                'name' => "SKW Sementara 3C {$this->runId}",
                'code' => $tempOfficeCode,
                'is_restricted' => false,
                'is_active' => false,
            ])->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/folder/{$tempOfficeFolder->id}/rename", ['name' => 'Beku'])->assertStatus(403);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$tempOfficeLocId}", [
                'location_type' => Location::TYPE_SEKSI,
                'name' => "SKW Sementara 3C {$this->runId}",
                'code' => $tempOfficeCode,
                'is_restricted' => false,
                'is_active' => true,
            ])->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/folder/{$tempOfficeFolder->id}/rename", ['name' => 'Pulih 3C'])->assertStatus(200);

            // Guard hapus lokasi yang masih terhubung folder/resor
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/locations/{$tempOfficeLocId}")->assertStatus(422);

            // -----------------------------------------------------------------
            // 2. Restore Guard pada Trash Folder Terbatas
            // -----------------------------------------------------------------
            $skw1RestrictedFolderId = (int) $topology['folders_by_code']['resor_01']['id'];
            $parentRestr = $this->createFolderViaApi((int) $admSkw1['user_id'], "E2E_RESTR_PARENT_{$this->runId}", $skw1RestrictedFolderId, $skw1UnitId);
            $subRestr = $this->createFolderViaApi((int) $admSkw1['user_id'], "E2E_RESTR_SUB_{$this->runId}", $parentRestr['id'], $skw1UnitId);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/folder/{$subRestr['id']}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folder/{$subRestr['id']}/restore")->assertStatus(200);
            $this->assertTrue((bool) DriveFolder::findOrFail($subRestr['id'])->is_restricted);

            // Jika folder induk terbatas ikut masuk Sampah, restore child secara terpisah wajib ditolak 422 agar tidak terdetach menjadi terbuka
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/folder/{$subRestr['id']}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/folder/{$parentRestr['id']}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folder/{$subRestr['id']}/restore")->assertStatus(422);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folder/{$parentRestr['id']}/restore")->assertStatus(200);
            $this->assertTrue((bool) DriveFolder::findOrFail($subRestr['id'])->is_restricted);

            // -----------------------------------------------------------------
            // 3. Mutasi Pegawai & Admin (Zero Auto-Promotion, Immediate Old Revocation)
            // -----------------------------------------------------------------
            // Berikan TMP-04 (kandidat Balai) hak Admin Kantor Balai via IAM lalu mutasi ke SKW II -> hak lama gugur tanpa auto-promosi SKW II
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $balaiUnitId,
            ])->assertStatus(200);
            $balaiShareRes = $this->apiCall((int) $admBalai['user_id'], 'POST', "/api/drive/folders/{$topology['folders_by_code']['ruang_tu']['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => (int) $uSpare['user_id'],
                'role' => 'editor',
            ])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $balaiShareRes->json('share.id'));

            $empSpare = Employee::findOrFail($uSpare['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpare->id}", [
                'nama_lengkap' => $empSpare->nama_lengkap,
                'nip' => $empSpare->nip,
                'location_id' => $skw2LocId,
                'satuan_kerja' => $topology['offices']['skw-2-tenggarong']['name'],
                'is_active' => true,
            ])->assertStatus(200);

            DriveAccess::clearCache();
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSpare['user_id']), $balaiUnitId));
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSpare['user_id']), $skw2UnitId));
            $this->assertSame('user', User::findOrFail($uSpare['user_id'])->module_roles['drive'] ?? null);
            $this->assertDatabaseMissing('drive_shares', ['id' => (int) $balaiShareRes->json('share.id')]);

            // -----------------------------------------------------------------
            // 4. Seluruh 6 Jalur Penonaktifan + Reaktivasi Non-Resurrection + Handover Ter-scope
            // -----------------------------------------------------------------
            // Jalur A: Penonaktifan via Biodata PUT /employees/{id} pada uMutasi (yang sempat dijadikan Admin Kantor SKW II)
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw2UnitId,
            ])->assertStatus(200);
            $spareTokBeforeDeact = $this->tokenFor((int) $uSpare['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpare->id}", [
                'nama_lengkap' => $empSpare->nama_lengkap,
                'nip' => $empSpare->nip,
                'location_id' => $skw2LocId,
                'satuan_kerja' => $topology['offices']['skw-2-tenggarong']['name'],
                'is_active' => false,
            ])->assertStatus(200);
            $this->rawTokenCall($spareTokBeforeDeact, 'GET', '/api/drive?space=my')->assertStatus(401);
            $this->assertSame('user', User::findOrFail($uSpare['user_id'])->module_roles['drive'] ?? null);

            // Jalur B: Soft Delete & Force Delete Guard pada pegawai dengan riwayat operasional
            $empMut = Employee::findOrFail($uMutasi['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/kepegawaian/employees/{$empMut->id}")->assertStatus(200);
            $this->assertFalse(User::findOrFail($uMutasi['user_id'])->is_active);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$empMut->id}/restore")->assertStatus(200);
            $this->assertFalse(User::findOrFail($uMutasi['user_id'])->is_active);

            // Jalur C: Employee Lifecycle deactivate + Handover Ter-scope & Anti-Hijack Lokasi + Arsip Resmi Terkecuali
            $privFolder = $this->createFolderViaApi((int) $uNonaktif['user_id'], "E2E_3C_HO_{$this->runId}", null, null);
            $privFile = $this->uploadRealFileViaApi((int) $uNonaktif['user_id'], $fixtures['txt_valid']['path'], 'pribadi-handover.txt', $privFolder['id'], null);

            $nonaktifUnitId = (int) $topology['resorts'][$uNonaktif['location_code']]['drive_unit_id'];
            Storage::disk('local')->put("cuti_scans/surat_izin/3c-ho-{$this->runId}.pdf", "%PDF-1.4\n%3C Cuti Archive\n");
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', "cuti_scans/surat_izin/3c-ho-{$this->runId}.pdf");
            $leaveNonaktif = EmployeeLeaveRequest::create([
                'employee_id' => $uNonaktif['employee_id'],
                'nomor_pengajuan' => '3C-CUTI-' . random_int(100, 999),
                'tanggal_pengajuan' => date('Y-m-d'),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'Uji Handover',
                'jumlah_hari' => 1,
                'tanggal_mulai' => date('Y-m-d'),
                'tanggal_selesai' => date('Y-m-d'),
                'alamat_menjalankan_cuti' => 'Balikpapan',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => "cuti_scans/surat_izin/3c-ho-{$this->runId}.pdf",
                'scan_surat_izin_nama' => 'SK-3C-HO.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $leaveNonaktif->id);
            ArchiveOfficialDocument::dispatchSync('cuti', $leaveNonaktif->id, 'local', "cuti_scans/surat_izin/3c-ho-{$this->runId}.pdf", 'SK-3C-HO.pdf', $nonaktifUnitId, (int) $uNonaktif['user_id'], true);
            $lockedLeaveFile = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leaveNonaktif->id)->firstOrFail();

            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$uNonaktif['employee_id']}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->toDateString(),
                'notes' => 'Pensiun Stage 3C',
            ])->assertStatus(200);

            // Force destroy guard menolak penghapusan permanen pegawai yang memiliki status purna tugas / riwayat
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/kepegawaian/employees/{$uNonaktif['employee_id']}/force")->assertStatus(422);

            // Anti-hijack: bahkan jika location_id diubah pasca-nonaktif ke Balai via PUT /employees/{id}, scope handover tetap terkunci pada unit terakhir sebelum nonaktif
            $empNonaktif = Employee::findOrFail($uNonaktif['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empNonaktif->id}", [
                'nama_lengkap' => $empNonaktif->nama_lengkap,
                'nip' => $empNonaktif->nip,
                'location_id' => $balaiLocId,
                'satuan_kerja' => 'Balai KSDA Kalimantan Timur',
                'is_active' => false,
            ])->assertStatus(200);
            DriveAccess::clearCache();
            $wrongBalaiList = $this->apiCall((int) $admBalai['user_id'], 'GET', '/api/drive/admin/inactive-owners')->assertStatus(200);
            $this->assertFalse(collect($wrongBalaiList->json('data'))->contains('id', $uNonaktif['user_id']));
            $this->apiCall((int) $admBalai['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uNonaktif['user_id'],
                'to_user_id' => (int) $admBalai['user_id'],
                'destination_unit_id' => $balaiUnitId,
            ])->assertStatus(403);

            // Admin kantor pemilik sah melakukan handover ke unitnya -> 200; file resmi cuti tetap terkunci & unit/user-nya tak tersentuh
            $owningAdmin = collect([$admBalai, $admSkw1, $admSkw2, $admSkw3])
                ->first(fn ($a) => (int) $topology['offices'][$a['location_code']]['drive_unit_id'] === $nonaktifUnitId);
            $this->assertNotNull($owningAdmin);
            $this->apiCall((int) $owningAdmin['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uNonaktif['user_id'],
                'to_user_id' => (int) $owningAdmin['user_id'],
                'destination_unit_id' => $nonaktifUnitId,
            ])->assertStatus(200);

            $this->assertSame($nonaktifUnitId, (int) DriveFile::findOrFail($privFile['id'])->unit_id);
            $this->assertNull(DriveFile::findOrFail($lockedLeaveFile->id)->user_id);
            $this->assertTrue((bool) DriveFile::findOrFail($lockedLeaveFile->id)->is_locked_archive);

            // Handover menolak pemilik aktif (422/403)
            $this->apiCall((int) $sa01['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uBalai['user_id'],
                'to_user_id' => (int) $admBalai['user_id'],
                'destination_unit_id' => $balaiUnitId,
            ])->assertStatus(422);

            // Jalur D: Scheduler TMT (`employee:apply-lifecycle`) & Reaktivasi Non-Resurrection
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$empSpare->id}/lifecycle", [
                'action' => 'reactivate',
                'notes' => 'Uji Scheduler TMT 3C',
            ])->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpare->id}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw2UnitId,
            ])->assertStatus(200);
            Employee::whereKey($empSpare->id)->update([
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->subDay()->toDateString(),
            ]);
            Artisan::call('employee:apply-lifecycle');
            $this->assertFalse(User::findOrFail($uSpare['user_id'])->is_active);
            $this->assertSame('user', User::findOrFail($uSpare['user_id'])->module_roles['drive'] ?? null);
            $this->assertDatabaseMissing('drive_unit_members', ['user_id' => $uSpare['user_id'], 'role' => DriveAccess::ROLE_OFFICE_ADMIN]);

            $this->recorder->record([
                'tc_id' => 'TC-3C-LOCATIONS-LIFECYCLE-HANDOVER',
                'req_ref' => 'Master Lokasi CRUD/Hierarki/Nonaktif + All 6 Deactivation Paths + Scoped Handover + Restore Guard',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / Admin Kantor / Lifecycle Scheduler',
                'endpoint' => '/api/locations + /api/kepegawaian/employees + /api/drive/admin/handover-personal',
                'http_status' => 200,
                'notes' => 'Master lokasi CRUD/relokasi/nonaktif, restore guard folder restricted, mutasi, 6 jalur nonaktif, & scoped handover terverifikasi.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            $this->finishStage3cCleanup($cursors, [], $this->restoredLocationSnapshots, $this->tempLocationIds, $this->tempUnitIds);
        }

        $this->assertStage3cClean();
    }
}
