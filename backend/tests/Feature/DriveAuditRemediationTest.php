<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
use Database\Seeders\BmnMasterDataSeeder;
use Database\Seeders\DriveHierarchicalFoldersSeeder;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DriveAuditRemediationTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        DriveAccess::clearCache();
        Storage::fake('drive');
        Storage::fake('drive_signer');
        Storage::fake('local');

        $this->superAdmin = User::factory()->create([
            'username' => '198001012005011001',
            'name' => 'Super Admin Audit Drive',
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['bmn', 'kepegawaian', 'drive', 'dereporting', 'surat'],
        ]);

        $this->seed(BmnMasterDataSeeder::class);
        $this->seed(DriveHierarchicalFoldersSeeder::class);
    }

    private function makeEmployeeUser(
        string $nip,
        string $name,
        Location $location,
        string $role = 'user',
        array $accessModules = ['portal']
    ): array {
        $unitKerja = $location->effectiveUnitKerja();
        $employee = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => $name,
            'location_id' => $location->id,
            'satuan_kerja' => $unitKerja,
            'resor' => $location->derivedResorCode(),
            'is_active' => true,
        ]);

        $user = User::factory()->create([
            'username' => $nip,
            'name' => $name,
            'email' => "{$nip}@bksda.go.id",
            'password' => Hash::make('SecretPass123!'),
            'role' => $role,
            'access_modules' => $accessModules,
            'is_active' => true,
            'drive_quota_bytes' => 10 * 1024 * 1024,
        ]);

        return [$employee, $user];
    }

    public function test_drv01_drv02_employee_mutation_revokes_public_shares_and_transfers_org_file_ownership(): void
    {
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $resor01 = Location::where('code', 'resor_01')->firstOrFail();
        $resor02 = Location::where('code', 'resor_02')->firstOrFail();
        $skw2 = Location::where('code', 'skw-2-tenggarong')->firstOrFail();

        [$emp, $user] = $this->makeEmployeeUser('199101012020011101', 'Petugas Mutasi Drive', $resor01);
        $folderResor01 = DriveFolder::where('location_id', $resor01->id)->firstOrFail();

        $subFolder = DriveFolder::create([
            'unit_id' => $skw1->drive_unit_id,
            'location_id' => $resor01->id,
            'parent_id' => $folderResor01->id,
            'user_id' => $user->id,
            'name' => 'Patroli Resor 01',
            'is_restricted' => true,
            'folder_scope' => 'resor',
            'resor_code' => 'resor_01',
        ]);

        $orgFile = DriveFile::create([
            'unit_id' => $skw1->drive_unit_id,
            'folder_id' => $subFolder->id,
            'user_id' => $user->id,
            'name' => 'Rahasia_Resor_01.pdf',
            's3_key' => 'units/skw-1-berau/rahasia_resor01.pdf',
            'size_bytes' => 512,
            'mime_type' => 'application/pdf',
        ]);
        Storage::disk('drive')->put($orgFile->s3_key, '%PDF-1.4 rahasia');

        $publicShare = DriveShare::create([
            'file_id' => $orgFile->id,
            'share_type' => 'public',
            'role' => 'viewer',
            'token' => bin2hex(random_bytes(16)),
            'created_by' => $user->id,
        ]);

        // Mutasi dari Resor 01 (SKW I) ke Resor 02 (tetap di SKW I) menguji skenario lokasi berubah tanpa pindah unit
        Sanctum::actingAs($this->superAdmin);
        $this->putJson("/api/kepegawaian/employees/{$emp->id}", [
            'jenis_pegawai' => 'PNS',
            'nip' => $emp->nip,
            'nama_lengkap' => $emp->nama_lengkap,
            'location_id' => $resor02->id,
            'satuan_kerja' => $skw1->name,
            'resor' => 'resor_02',
            'is_active' => true,
        ])->assertOk();

        // DRV-01: Tautan publik yang dibuat pegawai untuk file unit/resor lama harus ikut dicabut
        $this->assertDatabaseMissing('drive_shares', ['id' => $publicShare->id]);
        $this->getJson("/api/drive/s/{$publicShare->token}")->assertStatus(404);

        // DRV-02: Ownership folder & file organisasi harus berpindah ke system owner aktif (bukan user lama)
        $this->assertNotSame($user->id, (int) $subFolder->fresh()->user_id);
        $this->assertNotSame($user->id, (int) $orgFile->fresh()->user_id);

        // Pastikan setelah mutasi penuh ke SKW II, file root SKW I juga ikut berpindah ownership-nya
        $rootUnitFile = DriveFile::create([
            'unit_id' => $skw1->drive_unit_id,
            'folder_id' => null,
            'user_id' => $user->id,
            'name' => 'Umum_SKW1.pdf',
            's3_key' => 'units/skw-1-berau/umum_skw1.pdf',
            'size_bytes' => 256,
            'mime_type' => 'application/pdf',
        ]);
        $rootPublicShare = DriveShare::create([
            'file_id' => $rootUnitFile->id,
            'share_type' => 'public',
            'role' => 'viewer',
            'token' => bin2hex(random_bytes(16)),
            'created_by' => $user->id,
        ]);

        $this->putJson("/api/kepegawaian/employees/{$emp->id}", [
            'jenis_pegawai' => 'PNS',
            'nip' => $emp->nip,
            'nama_lengkap' => $emp->nama_lengkap,
            'location_id' => $skw2->id,
            'satuan_kerja' => $skw2->name,
            'is_active' => true,
        ])->assertOk();

        $this->assertDatabaseMissing('drive_shares', ['id' => $rootPublicShare->id]);
        $this->assertNotSame($user->id, (int) $rootUnitFile->fresh()->user_id);
    }

    public function test_drv03_location_relocation_syncs_old_unit_members_without_breaking_relocated_resor(): void
    {
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $skw2 = Location::where('code', 'skw-2-tenggarong')->firstOrFail();

        Sanctum::actingAs($this->superAdmin);
        $resorRes = $this->postJson('/api/locations', [
            'parent_id' => $skw1->id,
            'location_type' => Location::TYPE_RESOR,
            'name' => 'Resor 90. Uji Relokasi',
            'code' => 'resor_90',
            'is_restricted' => true,
        ])->assertCreated();
        $resorLoc = Location::findOrFail($resorRes->json('data.id'));
        $resorFolder = DriveFolder::where('location_id', $resorLoc->id)->firstOrFail();

        [$emp, $user] = $this->makeEmployeeUser('199102022020011102', 'Petugas Relokasi Lokasi', $resorLoc);

        DB::table('drive_unit_members')->insert([
            'drive_unit_id' => $skw1->drive_unit_id,
            'user_id' => $user->id,
            'role' => 'editor',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Pindahkan Resor 90 dari SKW I ke SKW II via Master Lokasi API
        $this->putJson("/api/locations/{$resorLoc->id}", [
            'parent_id' => $skw2->id,
            'location_type' => Location::TYPE_RESOR,
            'name' => 'Resor 90. Uji Relokasi',
            'code' => 'resor_90',
            'is_restricted' => true,
        ])->assertOk();

        $this->assertDatabaseMissing('drive_unit_members', [
            'drive_unit_id' => $skw1->drive_unit_id,
            'user_id' => $user->id,
        ]);

        DriveAccess::clearCache($user);
        $this->assertNull(DriveAccess::unitRole($user->fresh(), $skw1->driveUnit));
        $this->assertSame('editor', DriveAccess::unitRole($user->fresh(), $skw2->driveUnit));
        $this->assertTrue(DriveAccess::canReadFolder($user->fresh(), $resorFolder->fresh()));
    }

    public function test_drv04_drv10_assign_manager_revokes_previous_manager_and_rejects_unprovisioned_employee(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $resor01 = Location::where('code', 'resor_01')->firstOrFail();
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $folderResor01 = DriveFolder::where('location_id', $resor01->id)->firstOrFail();

        [$empA, $officeAdminA] = $this->makeEmployeeUser('199201012020011103', 'Admin Kantor Balai', $balai);
        [$empResor, $resorUser] = $this->makeEmployeeUser('199202022020011104', 'Staf Resor 01', $resor01);
        $empNoUser = Employee::create([
            'nip' => '199203032020011105',
            'nama_lengkap' => 'Pegawai Tanpa Akun IAM',
            'location_id' => $balai->id,
            'satuan_kerja' => $balai->name,
            'is_active' => true,
        ]);

        Sanctum::actingAs($this->superAdmin);

        // Endpoint legacy assign-manager & write endpoint Drive office-admins sudah ditutup (404/405) — IAM Kepegawaian menjadi Single Source of Truth
        $this->postJson("/api/drive/folders/{$folderResor01->id}/assign-manager", [
            'nip' => $empResor->nip,
        ])->assertStatus(404);
        $this->postJson('/api/drive/admin/office-admins', [
            'drive_unit_id' => $balai->drive_unit_id,
            'user_id' => $officeAdminA->id,
        ])->assertStatus(405);
        $this->deleteJson("/api/drive/admin/office-admins/{$balai->drive_unit_id}/{$officeAdminA->id}")
            ->assertStatus(404);

        // DRV-10: Menunjuk pegawai tanpa akun IAM lewat IAM tanpa password ditolak 422, tidak membuat akun bayangan @bksda.local
        $this->putJson("/api/kepegawaian/employees/{$empNoUser->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertStatus(422);
        $this->assertDatabaseMissing('users', ['username' => $empNoUser->nip]);

        // Pegawai resor tidak boleh ditunjuk menjadi Admin Kantor SKW I via IAM maupun Manager Resor
        $this->putJson("/api/kepegawaian/employees/{$empResor->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertStatus(422);
        $this->assertNotSame('admin', $resorUser->fresh()->module_roles['drive'] ?? 'user');

        // Super Admin menunjuk Admin Kantor Balai melalui IAM Kepegawaian -> mendapat hak admin Balai & tidak lintas kantor SKW I
        $this->putJson("/api/kepegawaian/employees/{$empA->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'drive_admin_unit_id' => $balai->drive_unit_id,
        ])->assertOk();
        DriveAccess::clearCache();
        $this->assertTrue(DriveAccess::canAdministerUnit($officeAdminA->fresh(), (int) $balai->drive_unit_id));
        $this->assertFalse(DriveAccess::canAdministerUnit($officeAdminA->fresh(), (int) $skw1->drive_unit_id));

        // Super Admin mencabut Admin Kantor melalui IAM Kepegawaian -> hak administratif & keanggotaan unit tercabut seketika
        $this->putJson("/api/kepegawaian/employees/{$empA->id}/access", [
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
        ])->assertOk();
        DriveAccess::clearCache();
        $this->assertFalse(DriveAccess::canAdministerUnit($officeAdminA->fresh(), (int) $balai->drive_unit_id));
        $this->assertDatabaseMissing('drive_unit_members', [
            'drive_unit_id' => $balai->drive_unit_id,
            'user_id' => $officeAdminA->id,
            'role' => DriveAccess::ROLE_OFFICE_ADMIN,
        ]);
    }

    public function test_drv05_drv06_drv08_deactivation_and_soft_delete_revoke_drive_access_and_public_shares(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();

        // --- A. Scheduler TMT otomatis (DRV-05) ---
        [$empTmt, $userTmt] = $this->makeEmployeeUser('199301012020011106', 'Pegawai TMT Drive', $balai);
        DB::table('drive_unit_members')->insert([
            'drive_unit_id' => $balai->drive_unit_id,
            'user_id' => $userTmt->id,
            'role' => 'editor',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $orgFolderTmt = DriveFolder::create([
            'unit_id' => $balai->drive_unit_id,
            'user_id' => $userTmt->id,
            'name' => 'Folder Organisasi TMT',
        ]);
        $fileTmt = DriveFile::create([
            'unit_id' => $balai->drive_unit_id,
            'folder_id' => $orgFolderTmt->id,
            'user_id' => $userTmt->id,
            'name' => 'Dokumen_TMT.pdf',
            's3_key' => 'units/balai/dokumen_tmt.pdf',
            'size_bytes' => 300,
            'mime_type' => 'application/pdf',
        ]);
        $shareTmt = DriveShare::create([
            'file_id' => $fileTmt->id,
            'share_type' => 'public',
            'role' => 'viewer',
            'token' => bin2hex(random_bytes(16)),
            'created_by' => $userTmt->id,
        ]);

        // Set tanggal TMT lewat sebelum cron dijalankan: resolveActivePublicShare langsung memblokir (404)
        $empTmt->update([
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);
        $this->getJson("/api/drive/s/{$shareTmt->token}")->assertStatus(404);

        // Jalankan scheduler TMT: bersihkan member unit, shares, & ownership
        Artisan::call('employee:apply-lifecycle');
        $this->assertDatabaseMissing('drive_unit_members', ['user_id' => $userTmt->id]);
        $this->assertDatabaseMissing('drive_shares', ['id' => $shareTmt->id]);
        $this->assertNotSame($userTmt->id, (int) $orgFolderTmt->fresh()->user_id);
        $this->assertNotSame($userTmt->id, (int) $fileTmt->fresh()->user_id);

        // --- B. Nonaktif via IAM EmployeeAccessController (DRV-06) ---
        [$empIam, $userIam] = $this->makeEmployeeUser('199302022020011107', 'Pegawai Nonaktif IAM', $balai);
        $fileIam = DriveFile::create([
            'user_id' => $userIam->id,
            'name' => 'Pribadi_IAM.pdf',
            's3_key' => 'personal/iam.pdf',
            'size_bytes' => 100,
            'mime_type' => 'application/pdf',
        ]);
        $shareIam = DriveShare::create([
            'file_id' => $fileIam->id,
            'share_type' => 'public',
            'role' => 'viewer',
            'token' => bin2hex(random_bytes(16)),
            'created_by' => $userIam->id,
        ]);
        DB::table('drive_unit_members')->insert([
            'drive_unit_id' => $balai->drive_unit_id,
            'user_id' => $userIam->id,
            'role' => 'viewer',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        Sanctum::actingAs($this->superAdmin);
        $this->putJson("/api/kepegawaian/employees/{$empIam->id}/access", [
            'role' => 'user',
            'is_active' => false,
            'access_modules' => ['portal'],
        ])->assertOk();

        $this->assertDatabaseMissing('drive_unit_members', ['user_id' => $userIam->id]);
        $this->assertDatabaseMissing('drive_shares', ['id' => $shareIam->id]);

        // --- C. Soft delete pegawai via EmployeeController::destroy (DRV-08) ---
        [$empDel, $userDel] = $this->makeEmployeeUser('199303032020011108', 'Pegawai Soft Delete', $balai);
        $fileDel = DriveFile::create([
            'user_id' => $userDel->id,
            'name' => 'Pribadi_Del.pdf',
            's3_key' => 'personal/del.pdf',
            'size_bytes' => 100,
            'mime_type' => 'application/pdf',
        ]);
        $shareDel = DriveShare::create([
            'file_id' => $fileDel->id,
            'share_type' => 'public',
            'role' => 'viewer',
            'token' => bin2hex(random_bytes(16)),
            'created_by' => $userDel->id,
        ]);

        $this->deleteJson("/api/kepegawaian/employees/{$empDel->id}")->assertOk();
        $this->assertDatabaseMissing('drive_shares', ['id' => $shareDel->id]);
        $this->getJson("/api/drive/s/{$shareDel->token}")->assertStatus(404);
    }

    public function test_drv07_admin_inactive_owners_and_handover_personal_drive(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$empInactive, $inactiveUser] = $this->makeEmployeeUser('199401012020011109', 'Pegawai Purna', $balai);
        [$empCustodian, $custodianUser] = $this->makeEmployeeUser('199402022020011110', 'Penerima Arsip', $balai);
        $custodianUser->update(['drive_quota_bytes' => 10 * 1024 * 1024]);

        $personalFolder = DriveFolder::create([
            'user_id' => $inactiveUser->id,
            'unit_id' => null,
            'name' => 'Dokumen Pribadi Pensiun',
        ]);
        $nestedFile = DriveFile::create([
            'user_id' => $inactiveUser->id,
            'unit_id' => null,
            'folder_id' => $personalFolder->id,
            'name' => 'Arsip_Penting.pdf',
            's3_key' => 'personal/pensiun/arsip.pdf',
            'size_bytes' => 2048,
            'mime_type' => 'application/pdf',
        ]);
        $rootFile = DriveFile::create([
            'user_id' => $inactiveUser->id,
            'unit_id' => null,
            'folder_id' => null,
            'name' => 'Catatan_Kerja.txt',
            's3_key' => 'personal/pensiun/catatan.txt',
            'size_bytes' => 512,
            'mime_type' => 'text/plain',
        ]);

        // Non-admin Drive ditolak
        Sanctum::actingAs($custodianUser);
        $this->getJson('/api/drive/admin/inactive-owners')->assertStatus(403);

        // Tidak boleh handover milik pegawai yang masih aktif
        Sanctum::actingAs($this->superAdmin);
        $this->postJson('/api/drive/admin/handover-personal', [
            'from_user_id' => $inactiveUser->id,
            'to_user_id' => $custodianUser->id,
        ])->assertStatus(422);

        // Nonaktifkan pegawai -> muncul di daftar inactive-owners -> lakukan handover ke custodianUser
        $empInactive->applyLifecycleStatus('deactivate', 'pensiun', now()->subDay()->toDateString(), 'Purna tugas');

        $listRes = $this->getJson('/api/drive/admin/inactive-owners')->assertOk();
        $found = collect($listRes->json('data'))->firstWhere('id', $inactiveUser->id);
        $this->assertNotNull($found);
        $this->assertSame(1, $found['folders_count']);
        $this->assertSame(2, $found['files_count']);
        $this->assertSame(2560, $found['total_bytes']);

        $handoverRes = $this->postJson('/api/drive/admin/handover-personal', [
            'from_user_id' => $inactiveUser->id,
            'to_user_id' => $custodianUser->id,
        ])->assertOk();

        $archiveFolderId = $handoverRes->json('archive_folder.id');
        $this->assertSame($custodianUser->id, (int) $personalFolder->fresh()->user_id);
        $this->assertSame($archiveFolderId, (int) $personalFolder->fresh()->parent_id);
        $this->assertSame($custodianUser->id, (int) $nestedFile->fresh()->user_id);
        $this->assertSame($custodianUser->id, (int) $rootFile->fresh()->user_id);
        $this->assertSame($archiveFolderId, (int) $rootFile->fresh()->folder_id);
    }

    public function test_drv09_force_destroy_employee_with_drive_items_returns_422_instead_of_500(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$emp, $user] = $this->makeEmployeeUser('199501012020011111', 'Pegawai Pemilik Drive', $balai);

        DriveFile::create([
            'user_id' => $user->id,
            'name' => 'Memiliki_Berkas.pdf',
            's3_key' => 'personal/force_block.pdf',
            'size_bytes' => 500,
            'mime_type' => 'application/pdf',
        ]);

        Sanctum::actingAs($this->superAdmin);
        $this->deleteJson("/api/kepegawaian/employees/{$emp->id}")->assertOk();

        // Sebelumnya memicu 500 SQL FK violation (ON DELETE RESTRICT); kini wajib ditahan rapi 422
        $this->deleteJson("/api/kepegawaian/employees/{$emp->id}/force")->assertStatus(422);
        $this->assertNotNull(Employee::withTrashed()->find($emp->id));
    }

    public function test_drv13_drv14_folder_sharing_empty_trash_and_per_user_stars(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$empOwner, $owner] = $this->makeEmployeeUser('199601012020011112', 'Owner Kolaborasi', $balai);
        [$empViewer, $viewer] = $this->makeEmployeeUser('199602022020011113', 'Viewer Kolaborasi', $balai);
        [$empOutsider, $outsider] = $this->makeEmployeeUser('199603032020011114', 'Outsider Star', $balai);

        $balaiUnit = $balai->driveUnit;
        $sharedFolder = DriveFolder::create([
            'unit_id' => $balaiUnit->id,
            'user_id' => $owner->id,
            'name' => 'Folder Berbagi Bersama',
            'is_restricted' => true,
        ]);
        $unitFile = DriveFile::create([
            'unit_id' => $balaiUnit->id,
            'folder_id' => $sharedFolder->id,
            'user_id' => $owner->id,
            'name' => 'Data_Bersama.pdf',
            's3_key' => 'units/balai/data_bersama.pdf',
            'size_bytes' => 1024,
            'mime_type' => 'application/pdf',
        ]);

        // DRV-13b: Bagikan folder secara internal via API
        Sanctum::actingAs($owner);
        $this->postJson("/api/drive/folders/{$sharedFolder->id}/shares", [
            'target_type' => 'user',
            'target_id' => $viewer->id,
            'role' => 'viewer',
        ])->assertCreated();

        $this->getJson("/api/drive/folders/{$sharedFolder->id}/shares")
            ->assertOk()
            ->assertJsonCount(1, 'shares');

        // DRV-14: Viewer dapat memberi bintang tanpa izin tulis, tanpa memengaruhi bintang milik owner
        Sanctum::actingAs($viewer);
        $this->getJson('/api/drive?space=my&filter=shared_with_me')
            ->assertOk()
            ->assertJsonFragment(['id' => $sharedFolder->id]);

        $this->putJson("/api/drive/file/{$unitFile->id}/star")
            ->assertOk()
            ->assertJsonPath('is_starred', true);

        $this->getJson('/api/drive?space=my&filter=starred')
            ->assertOk()
            ->assertJsonFragment(['id' => $unitFile->id]);

        Sanctum::actingAs($owner);
        $ownerFolderView = $this->getJson("/api/drive?space={$balaiUnit->id}&folder_id={$sharedFolder->id}")
            ->assertOk();
        $this->assertFalse($ownerFolderView->json('files.0.is_starred'));

        // Outsider tetap dilarang 403 memberi bintang
        $skw2 = Location::where('code', 'skw-2-tenggarong')->firstOrFail();
        $empOutsider->update(['location_id' => $skw2->id, 'satuan_kerja' => $skw2->name]);
        DriveAccess::clearCache();
        Sanctum::actingAs($outsider);
        $this->putJson("/api/drive/file/{$unitFile->id}/star")->assertStatus(403);

        // DRV-13c: Empty trash pada ruang pribadi langsung membebaskan kuota & hapus objek S3
        Sanctum::actingAs($owner);
        $personalTrash = DriveFile::create([
            'user_id' => $owner->id,
            'name' => 'Sampah_Besar.pdf',
            's3_key' => "personal/{$owner->id}/sampah_besar.pdf",
            'size_bytes' => 4096,
            'mime_type' => 'application/pdf',
        ]);
        Storage::disk('drive')->put($personalTrash->s3_key, str_repeat('Z', 4096));
        $personalTrash->delete();

        $this->deleteJson('/api/drive/trash/empty?space=my')
            ->assertOk()
            ->assertJsonPath('deleted_files', 1);

        $this->assertDatabaseMissing('drive_files', ['id' => $personalTrash->id]);
        $this->assertFalse(Storage::disk('drive')->exists($personalTrash->s3_key));
    }

    public function test_drv15_force_delete_preserves_db_record_when_storage_delete_fails(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$emp, $user] = $this->makeEmployeeUser('199701012020011115', 'Owner Storage Failure', $balai);

        $file = DriveFile::create([
            'user_id' => $user->id,
            'name' => 'Anti_Orphan.pdf',
            's3_key' => "personal/{$user->id}/anti_orphan.pdf",
            'size_bytes' => 256,
            'mime_type' => 'application/pdf',
        ]);
        $file->delete();

        $mockDisk = \Mockery::mock(FilesystemAdapter::class);
        $mockDisk->shouldReceive('exists')->with($file->s3_key)->andReturn(true);
        $mockDisk->shouldReceive('delete')->with($file->s3_key)->andReturn(false);
        Storage::shouldReceive('disk')->with('drive')->andReturn($mockDisk);

        Sanctum::actingAs($user);
        $this->deleteJson("/api/drive/file/{$file->id}/force")->assertStatus(502);
        $this->assertNotNull(DriveFile::withTrashed()->find($file->id));
    }

    public function test_drv16_zip_token_reports_truncation_warning_when_exceeding_limits(): void
    {
        config(['filesystems.drive_zip_max_files' => 2]);

        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$emp, $user] = $this->makeEmployeeUser('199801012020011116', 'Owner Zip Limit', $balai);

        $folder = DriveFolder::create([
            'user_id' => $user->id,
            'name' => 'Folder Banyak File',
        ]);
        for ($i = 1; $i <= 4; $i++) {
            $key = "personal/{$user->id}/zip_{$i}.txt";
            Storage::disk('drive')->put($key, "isi_{$i}");
            DriveFile::create([
                'user_id' => $user->id,
                'folder_id' => $folder->id,
                'name' => "file_{$i}.txt",
                's3_key' => $key,
                'size_bytes' => 5,
                'mime_type' => 'text/plain',
            ]);
        }

        Sanctum::actingAs($user);
        $tokenRes = $this->postJson("/api/drive/folders/{$folder->id}/zip-token")
            ->assertOk()
            ->assertJsonPath('truncated', true)
            ->assertJsonPath('included_files', 2)
            ->assertJsonPath('skipped_files', 2);

        $this->assertNotEmpty($tokenRes->json('warning'));

        $zipRes = $this->get($tokenRes->json('download_url'))->assertOk();
        $tmpZip = tempnam(sys_get_temp_dir(), 'drv16_zip_');
        file_put_contents($tmpZip, $zipRes->streamedContent());

        $zip = new \ZipArchive();
        $this->assertTrue($zip->open($tmpZip) === true);
        $this->assertNotFalse($zip->locateName('PERINGATAN_ARSIP_TERPOTONG.txt'));
        $zip->close();
        @unlink($tmpZip);
    }

    public function test_drv17_restricted_folder_move_revokes_public_shares_and_blocks_staff_public_share(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $ruangTu = Location::where('code', 'ruang_tu')->firstOrFail();
        $ruangTu->update(['is_restricted' => true]);
        $restrictedFolder = $ruangTu->syncDriveFolder();

        [$empStaff, $staff] = $this->makeEmployeeUser('199901012020011117', 'Staf Biasa TU', $ruangTu);
        $balaiUnit = $balai->driveUnit;

        $file = DriveFile::create([
            'unit_id' => $balaiUnit->id,
            'folder_id' => null,
            'user_id' => $staff->id,
            'name' => 'Dokumen_Umum_Ke_Terbatas.pdf',
            's3_key' => 'units/balai/ke_terbatas.pdf',
            'size_bytes' => 256,
            'mime_type' => 'application/pdf',
        ]);
        Storage::disk('drive')->put($file->s3_key, '%PDF-1.4 content');

        // Di luar folder terbatas, pemilik boleh membuat tautan publik
        Sanctum::actingAs($staff);
        $shareRes = $this->postJson("/api/drive/files/{$file->id}/shares", [
            'share_type' => 'public',
        ])->assertCreated();
        $token = $shareRes->json('share.token');

        // Pindahkan file ke folder terbatas -> tautan publik lama harus otomatis tercabut
        $this->postJson("/api/drive/files/{$file->id}/move", [
            'destination_folder_id' => $restrictedFolder->id,
        ])->assertOk();

        $this->assertDatabaseMissing('drive_shares', ['token' => $token]);
        $this->getJson("/api/drive/s/{$token}")->assertStatus(404);

        // Staf biasa tidak boleh membuat tautan publik baru untuk file di folder terbatas; Admin Drive diperbolehkan
        $this->postJson("/api/drive/files/{$file->id}/shares", [
            'share_type' => 'public',
        ])->assertStatus(403);

        Sanctum::actingAs($this->superAdmin);
        $this->postJson("/api/drive/files/{$file->id}/shares", [
            'share_type' => 'public',
        ])->assertCreated();
    }

    public function test_drv18_drv19_pagination_query_budget_and_audit_log_and_audio_inline(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        [$emp, $user] = $this->makeEmployeeUser('199902022020011118', 'User Skala Perf', $balai);

        $perfFolder = DriveFolder::create([
            'unit_id' => $balai->drive_unit_id,
            'user_id' => $user->id,
            'name' => 'Folder Induk Skala Perf',
        ]);

        for ($i = 1; $i <= 10; $i++) {
            DriveFolder::create([
                'unit_id' => $balai->drive_unit_id,
                'parent_id' => $perfFolder->id,
                'user_id' => $user->id,
                'name' => sprintf('Folder_%02d', $i),
            ]);
            DriveFile::create([
                'unit_id' => $balai->drive_unit_id,
                'folder_id' => $perfFolder->id,
                'user_id' => $user->id,
                'name' => sprintf('Berkas_%02d.mp3', $i),
                's3_key' => "units/balai/berkas_{$i}.mp3",
                'size_bytes' => 1024,
                'mime_type' => 'audio/mpeg',
            ]);
        }

        Sanctum::actingAs($user);

        // DRV-18: Pagination + query count tetap efisien tanpa N+1 per item (20 item < 25 query)
        DB::enableQueryLog();
        $pageRes = $this->getJson("/api/drive?space={$balai->drive_unit_id}&folder_id={$perfFolder->id}&per_page=2&page=2")
            ->assertOk()
            ->assertJsonCount(2, 'folders')
            ->assertJsonCount(2, 'files')
            ->assertJsonPath('meta.total_folders', 10)
            ->assertJsonPath('meta.total_files', 10)
            ->assertJsonPath('meta.has_more', true);
        $queryCount = count(DB::getQueryLog());
        DB::disableQueryLog();
        $this->assertLessThan(25, $queryCount, 'Listing Drive tidak boleh memicu N+1 query per folder/file.');

        $sampleFileId = $pageRes->json('files.0.id');

        // DRV-19: Audio aman untuk inline preview; unduhan eksplisit (?download=1) mencatat AuditLog
        $this->getJson("/api/drive/files/{$sampleFileId}/url")
            ->assertOk()
            ->assertJsonPath('is_inline', true);

        $this->getJson("/api/drive/files/{$sampleFileId}/url?download=1")
            ->assertOk()
            ->assertJsonPath('is_inline', false);

        $this->assertTrue(
            AuditLog::where('user_id', $user->id)
                ->get()
                ->contains(fn (AuditLog $log) => ($log->payload['_action'] ?? null) === 'Drive Download File')
        );
    }
}
