<?php

namespace Tests\Feature;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeHistory;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Security\DriveAccess;
use Database\Seeders\BmnMasterDataSeeder;
use Database\Seeders\DriveHierarchicalFoldersSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DriveCentralizedIamAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    private User $superAdmin;

    protected function setUp(): void
    {
        parent::setUp();
        config(['auth.two_factor_enforce' => false, 'broadcasting.default' => 'null']);
        DriveAccess::clearCache();
        Storage::fake('drive');
        Storage::fake('drive_signer');
        Storage::fake('local');

        $this->superAdmin = User::factory()->create([
            'username' => '198001012005011099',
            'name' => 'Super Admin IAM Central',
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['kepegawaian', 'bmn', 'drive', 'dereporting', 'surat'],
        ]);

        $this->seed(BmnMasterDataSeeder::class);
        $this->seed(DriveHierarchicalFoldersSeeder::class);
    }

    /**
     * @return array{0: Employee, 1: User}
     */
    private function makeEmployeeUser(
        string $nip,
        string $name,
        ?Location $location,
        string $role = 'user',
        array $accessModules = ['drive'],
        ?array $moduleRoles = ['drive' => 'user'],
        bool $isActive = true
    ): array {
        $employee = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => $name,
            'location_id' => $location?->id,
            'satuan_kerja' => $location?->effectiveUnitKerja(),
            'resor' => $location?->derivedResorCode(),
            'is_active' => $isActive,
        ]);

        $user = User::factory()->create([
            'username' => $nip,
            'name' => $name,
            'email' => "{$nip}@e2e.bksda.invalid",
            'password' => Hash::make('SecretIamPass123!'),
            'role' => $role,
            'access_modules' => $accessModules,
            'module_roles' => $moduleRoles,
            'is_active' => $isActive,
        ]);

        return [$employee, $user];
    }

    private function withBearer(string $plainToken): self
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withHeader('Authorization', 'Bearer '.$plainToken);
    }

    public function test_iam_ssot_grant_and_demotion_with_active_token_privacy_archive_and_office_isolation(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;
        $skw1UnitId = (int) $skw1->drive_unit_id;

        [$empBalai, $userBalai] = $this->makeEmployeeUser('199101012020011201', 'Calon Admin Balai IAM', $balai);
        [$empStaff, $userStaff] = $this->makeEmployeeUser('199102022020011202', 'Pegawai Balai Pribadi', $balai);

        $saToken = $this->superAdmin->createToken('sa-iam')->plainTextToken;
        $balaiToken = $userBalai->createToken('balai-session')->plainTextToken;

        // Sebelum penunjukan via IAM, endpoint admin ditolak 403
        $this->withBearer($balaiToken)->getJson('/api/drive/admin/audit-logs')->assertForbidden();

        // Super Admin menunjuk Admin Kantor Balai melalui IAM Kepegawaian
        $grantRes = $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empBalai->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'drive_admin_unit_id' => $balaiUnitId,
        ])->assertOk();

        $grantRes->assertJsonPath('data.drive_admin_scope.consistent', true)
            ->assertJsonPath('data.drive_admin_scope.assigned_unit_id', $balaiUnitId)
            ->assertJsonPath('data.drive_admin_scope.is_effective_office_admin', true);

        // Idempotent repeat call tetap menghasilkan 1 baris office_admin
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empBalai->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->assertSame(1, DB::table('drive_unit_members')->where('user_id', $userBalai->id)->where('role', DriveAccess::ROLE_OFFICE_ADMIN)->count());

        // GET /access menampilkan scope terpusat konsisten
        $this->withBearer($saToken)->getJson("/api/kepegawaian/employees/{$empBalai->id}/access")
            ->assertOk()
            ->assertJsonPath('data.drive_admin_scope.eligible_unit_id', $balaiUnitId)
            ->assertJsonPath('data.drive_admin_scope.consistent', true);

        // Token aktif yang sama memperoleh hak admin Balai (mutasi public share 201, monitoring kuota 200, PUT kuota 403 khusus Super Admin), terisolasi dari SKW I & modul lain
        $origQuota = (int) DriveUnit::whereKey($balaiUnitId)->value('storage_quota_bytes');
        $balaiUnitFile = DriveFile::create([
            'unit_id' => $balaiUnitId,
            'user_id' => $userStaff->id,
            'name' => 'unit-iam-probe.txt',
            's3_key' => 'units/balai-samarinda/unit-iam-probe-' . uniqid('', true) . '.txt',
            'size_bytes' => 128,
            'mime_type' => 'text/plain',
        ]);

        $this->withBearer($balaiToken)->getJson("/api/drive?space={$balaiUnitId}")
            ->assertOk()
            ->assertJsonPath('capabilities.can_manage_quota', false)
            ->assertJsonPath('capabilities.can_view_office_quota', true);
        $this->withBearer($balaiToken)->getJson('/api/drive/admin/quotas')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $balaiUnitId)
            ->assertJsonPath('data.0.can_edit', false);
        $this->withBearer($balaiToken)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => $origQuota + 2048,
        ])->assertForbidden();
        $this->withBearer($saToken)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => $origQuota + 2048,
        ])->assertOk();
        $this->withBearer($balaiToken)->postJson("/api/drive/files/{$balaiUnitFile->id}/shares", [
            'share_type' => 'public',
        ])->assertCreated();
        $this->withBearer($balaiToken)->getJson('/api/drive/admin/audit-logs')->assertOk();

        $this->withBearer($balaiToken)->getJson("/api/drive/admin/quotas?unit_id={$skw1UnitId}")->assertForbidden();
        $this->withBearer($balaiToken)->putJson("/api/drive/admin/units/{$skw1UnitId}/quota", [
            'storage_quota_bytes' => $origQuota + 2048,
        ])->assertForbidden();
        $this->withBearer($balaiToken)->getJson("/api/drive?space={$skw1UnitId}")->assertForbidden();
        $this->withBearer($balaiToken)->getJson('/api/kepegawaian/employees')->assertForbidden();
        $this->withBearer($balaiToken)->getJson('/api/bmn/dashboard/stats')->assertForbidden();

        // Privasi Drive Saya & Proteksi Arsip Resmi tetap terlindungi terhadap Admin Kantor
        $personalFolder = DriveFolder::create(['user_id' => $userStaff->id, 'unit_id' => null, 'name' => 'Rahasia Pribadi IAM']);
        $this->withBearer($balaiToken)->getJson("/api/drive?space=my&folder_id={$personalFolder->id}")->assertForbidden();

        Storage::disk('local')->put('cuti_scans/iam-test-cuti.pdf', "%PDF-1.4\n%cuti-iam\n");
        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $empStaff->id,
            'nomor_pengajuan' => 'CUTI-IAM-001',
            'tanggal_pengajuan' => date('Y-m-d'),
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Uji Arsip',
            'jumlah_hari' => 1,
            'tanggal_mulai' => date('Y-m-d'),
            'tanggal_selesai' => date('Y-m-d'),
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => 'cuti_scans/iam-test-cuti.pdf',
            'scan_surat_izin_nama' => 'cuti-iam.pdf',
        ]);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', 'cuti_scans/iam-test-cuti.pdf', 'cuti-iam.pdf', $balaiUnitId, $userStaff->id, true);
        $archiveFile = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->firstOrFail();
        $this->withBearer($balaiToken)->putJson("/api/drive/file/{$archiveFile->id}/rename", ['name' => 'ubah.pdf'])->assertForbidden();

        // Super Admin menurunkan Admin Balai menjadi User melalui IAM
        $demoteRes = $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empBalai->id}/access", [
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
        ])->assertOk();
        $demoteRes->assertJsonPath('data.last_admin_warning', true)
            ->assertJsonPath('data.drive_admin_scope.consistent', true)
            ->assertJsonPath('data.drive_admin_scope.assigned_unit_id', null);

        // Token lama user yang sama TIDAK mempertahankan privilege admin (termasuk mutasi share publik & monitoring kuota), namun tetap berfungsi sebagai User sah
        $this->withBearer($balaiToken)->postJson("/api/drive/files/{$balaiUnitFile->id}/shares", [
            'share_type' => 'public',
        ])->assertForbidden();
        $this->withBearer($balaiToken)->getJson('/api/drive/admin/quotas')->assertForbidden();
        $this->withBearer($balaiToken)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => $origQuota,
        ])->assertForbidden();
        $this->withBearer($saToken)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => $origQuota,
        ])->assertOk();
        $this->withBearer($balaiToken)->getJson('/api/drive/admin/audit-logs')->assertForbidden();
        $this->withBearer($balaiToken)->getJson('/api/drive?space=my')
            ->assertOk()
            ->assertJsonPath('capabilities.organization_role', 'user')
            ->assertJsonPath('capabilities.can_view_office_quota', false);
        $this->withBearer($balaiToken)->getJson("/api/drive?space={$balaiUnitId}")->assertOk();

        $this->assertDatabaseMissing('drive_unit_members', [
            'user_id' => $userBalai->id,
            'role' => DriveAccess::ROLE_OFFICE_ADMIN,
        ]);
        $this->assertSame($balaiUnitId, EmployeeHistory::where('employee_id', $empBalai->id)->latest('id')->first()?->changes['drive_admin_unit_id']['old'] ?? null);
        $this->assertTrue(AuditLog::get()->contains(fn (AuditLog $l) => ($l->payload['_action'] ?? '') === 'Drive Office Last Admin Warning'));
    }

    public function test_all_twelve_consistency_failure_modes_and_atomic_rollback(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $skw2 = Location::where('code', 'skw-2-tenggarong')->firstOrFail();
        $resor01 = Location::where('code', 'resor_01')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;
        $skw1UnitId = (int) $skw1->drive_unit_id;
        $skw2UnitId = (int) $skw2->drive_unit_id;

        $saToken = $this->superAdmin->createToken('sa-matrix')->plainTextToken;

        // 1. IAM User tetapi masih memiliki baris `office_admin` DB -> fail-closed
        [$emp1, $u1] = $this->makeEmployeeUser('199201012020011301', 'Kasus 1 Stale DB', $balai, 'user', ['drive'], ['drive' => 'user']);
        DB::table('drive_unit_members')->insert(['drive_unit_id' => $balaiUnitId, 'user_id' => $u1->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]);
        $t1 = $u1->createToken('t1')->plainTextToken;
        $this->assertFalse(DriveAccess::isOfficeAdministrator($u1->fresh(), $balaiUnitId));
        $this->withBearer($t1)->getJson('/api/drive/admin/audit-logs')->assertForbidden();

        // 2. IAM Admin Drive tanpa assignment kantor di `drive_unit_members` -> fail-closed
        [$emp2, $u2] = $this->makeEmployeeUser('199201012020011302', 'Kasus 2 No Row', $balai, 'admin', ['drive'], ['drive' => 'admin']);
        $t2 = $u2->createToken('t2')->plainTextToken;
        $this->assertFalse(DriveAccess::isOfficeAdministrator($u2->fresh(), $balaiUnitId));
        $this->withBearer($t2)->getJson('/api/drive/admin/audit-logs')->assertForbidden();

        // 3. IAM Admin Drive dengan assignment kantor yang salah (staf SKW1 diikat ke Balai) -> fail-closed
        [$emp3, $u3] = $this->makeEmployeeUser('199201012020011303', 'Kasus 3 Wrong Unit', $skw1, 'admin', ['drive'], ['drive' => 'admin']);
        DB::table('drive_unit_members')->insert(['drive_unit_id' => $balaiUnitId, 'user_id' => $u3->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]);
        $t3 = $u3->createToken('t3')->plainTextToken;
        $this->assertFalse(DriveAccess::isOfficeAdministrator($u3->fresh(), $balaiUnitId));
        $this->withBearer($t3)->getJson('/api/drive/admin/audit-logs')->assertForbidden();

        // 4. IAM Admin Drive dengan multiple office_admin rows (>1 kantor) -> fail-closed pada semua kantor
        [$emp4, $u4] = $this->makeEmployeeUser('199201012020011304', 'Kasus 4 Multi Office', $balai, 'admin', ['drive'], ['drive' => 'admin']);
        DB::table('drive_unit_members')->insert([
            ['drive_unit_id' => $balaiUnitId, 'user_id' => $u4->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()],
            ['drive_unit_id' => $skw1UnitId, 'user_id' => $u4->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()],
        ]);
        $t4 = $u4->createToken('t4')->plainTextToken;
        $this->assertSame([], DriveAccess::managedUnitIds($u4->fresh()));
        $this->withBearer($t4)->getJson('/api/drive/admin/audit-logs')->assertForbidden();

        // 5. Akun nonaktif dengan office_admin & drive=admin -> fail-closed; IAM menolak grant admin pada akun nonaktif (422 rollback)
        [$emp5, $u5] = $this->makeEmployeeUser('199201012020011305', 'Kasus 5 Inactive User', $balai, 'admin', ['drive'], ['drive' => 'admin'], false);
        DB::table('drive_unit_members')->insert(['drive_unit_id' => $balaiUnitId, 'user_id' => $u5->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]);
        $this->assertFalse(DriveAccess::isOfficeAdministrator($u5->fresh(), $balaiUnitId));

        [$emp5b, $u5b] = $this->makeEmployeeUser('199201012020011355', 'Kasus 5b Keep Inactive', $balai, 'user', ['drive'], ['drive' => 'user'], false);
        $emp5b->update(['is_active' => true]);
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp5b->id}/access", [
            'role' => 'admin',
            'is_active' => false,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertStatus(422);
        $this->assertSame('user', $u5b->fresh()->module_roles['drive'] ?? null);
        $this->assertDatabaseMissing('drive_unit_members', ['user_id' => $u5b->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN]);

        // 6. Pegawai tanpa mapping lokasi + office_admin DB -> fail-closed & 422 atomik saat ditunjuk via IAM
        [$emp6, $u6] = $this->makeEmployeeUser('199201012020011306', 'Kasus 6 Unmapped', null, 'user', ['drive'], ['drive' => 'user']);
        DB::table('drive_unit_members')->insert(['drive_unit_id' => $balaiUnitId, 'user_id' => $u6->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]);
        $this->assertFalse(DriveAccess::isOfficeAdministrator($u6->fresh(), $balaiUnitId));
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp6->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertStatus(422);
        $this->assertSame('user', $u6->fresh()->module_roles['drive'] ?? null);

        // 7 & 8. Pegawai Admin Kantor mutasi ke kantor lain atau ke resor -> mencabut office_admin & menurunkan IAM tanpa auto-promosi
        [$emp7, $u7] = $this->makeEmployeeUser('199201012020011307', 'Kasus 7 Transfer', $skw1);
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp7->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp7->id}", [
            'nama_lengkap' => $emp7->nama_lengkap,
            'nip' => $emp7->nip,
            'location_id' => $skw2->id,
            'satuan_kerja' => $skw2->effectiveUnitKerja(),
            'is_active' => true,
        ])->assertOk();
        $this->assertSame([], DriveAccess::managedUnitIds($u7->fresh()));
        $this->assertSame('user', $u7->fresh()->module_roles['drive'] ?? null);

        // Pindah ke resor -> dicabut & IAM diturunkan; permintaan promosi staf resor gagal atomik 422
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp7->id}", [
            'nama_lengkap' => $emp7->nama_lengkap,
            'nip' => $emp7->nip,
            'location_id' => $resor01->id,
            'satuan_kerja' => $skw1->effectiveUnitKerja(),
            'resor' => 'resor_01',
            'is_active' => true,
        ])->assertOk();
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp7->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertStatus(422);
        $this->assertSame('user', $u7->fresh()->module_roles['drive'] ?? null);

        // 11. Admin modul lain + module_roles kosong/null TIDAK menjadi Admin Drive, dan Drive Admin tidak merusak admin modul lain
        [$empOther, $uOther] = $this->makeEmployeeUser('199201012020011311', 'Kasus 11 Other Mod Admin', $balai, 'admin', ['bmn', 'kepegawaian'], null);
        $tOther = $uOther->createToken('tOther')->plainTextToken;
        $this->assertFalse(DriveAccess::isGlobalDriveAdmin($uOther->fresh()));
        $this->assertFalse(DriveAccess::isOfficeAdministrator($uOther->fresh(), $balaiUnitId));
        $this->withBearer($tOther)->getJson('/api/drive/admin/audit-logs')->assertForbidden();
        $this->assertTrue($uOther->fresh()->isAdminFor('bmn'));

        // Multi-modul admin (`bmn:admin` + `drive:admin`) mutasi -> hanya `drive` turun ke `user`, `bmn` tetap `admin`!
        [$empMulti, $uMulti] = $this->makeEmployeeUser('199201012020011312', 'Multi Mod Admin', $skw1);
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empMulti->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['bmn', 'drive'],
            'module_roles' => ['bmn' => 'admin', 'drive' => 'admin'],
        ])->assertOk();
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empMulti->id}", [
            'nama_lengkap' => $empMulti->nama_lengkap,
            'nip' => $empMulti->nip,
            'location_id' => $skw2->id,
            'satuan_kerja' => $skw2->effectiveUnitKerja(),
            'is_active' => true,
        ])->assertOk();
        $freshMulti = $uMulti->fresh();
        $this->assertTrue($freshMulti->isAdminFor('bmn'), 'Hak admin modul BMN wajib tetap utuh saat Drive Admin dicabut karena mutasi.');
        $this->assertSame('user', $freshMulti->module_roles['drive'] ?? null);

        // 12. Direct API bypass attempts outside IAM ditolak + atomic wrong unit rollback
        $this->withBearer($saToken)->postJson('/api/drive/admin/office-admins', [
            'drive_unit_id' => $balaiUnitId,
            'user_id' => $u1->id,
        ])->assertStatus(405);
        $this->withBearer($saToken)->deleteJson("/api/drive/admin/office-admins/{$balaiUnitId}/{$u1->id}")
            ->assertStatus(404);
        $this->withBearer($t1)->getJson('/api/drive/admin/office-admins')->assertForbidden();
        $this->withBearer($saToken)->getJson('/api/drive/admin/office-admins')
            ->assertOk()
            ->assertJsonPath('managed_via', 'iam_kepegawaian');

        // Rollback atomik saat `drive_admin_unit_id` tidak cocok dengan penempatan pegawai
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp1->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'drive_admin_unit_id' => $skw2UnitId,
        ])->assertStatus(422);
        $this->assertSame('user', $u1->fresh()->module_roles['drive'] ?? null);
    }

    public function test_lifecycle_deactivation_scheduled_tmt_and_reactivation_never_resurrects_office_admin(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;
        [$emp, $user] = $this->makeEmployeeUser('199301012020011401', 'Lifecycle Admin Kantor', $balai);
        $saToken = $this->superAdmin->createToken('sa-life')->plainTextToken;

        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->assertTrue(DriveAccess::isOfficeAdministrator($user->fresh(), $balaiUnitId));

        // 1. Deaktivasi melalui IAM (mengirim payload form yang masih bernilai admin) -> otomatis diturunkan ke user & nonaktif
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'admin',
            'is_active' => false,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->assertFalse($user->fresh()->is_active);
        $this->assertSame('user', $user->fresh()->module_roles['drive'] ?? null);
        $this->assertSame([], DriveAccess::managedUnitIds($user->fresh()));

        // Reaktivasi IAM sebagai user biasa TIDAK menghidupkan kembali Admin Kantor
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
        ])->assertOk();
        $this->assertFalse(DriveAccess::isOfficeAdministrator($user->fresh(), $balaiUnitId));

        // 2. Pulihkan via IAM lalu nonaktifkan via endpoint lifecycle Kepegawaian (`pensiun`)
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $activeTok = $user->createToken('active-before-retire')->plainTextToken;

        $this->withBearer($saToken)->postJson("/api/kepegawaian/employees/{$emp->id}/lifecycle", [
            'action' => 'deactivate',
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->toDateString(),
            'notes' => 'Pensiun E2E IAM',
        ])->assertOk();

        $this->assertSame(0, $user->fresh()->tokens()->count());
        $this->assertSame('user', $user->fresh()->module_roles['drive'] ?? null);
        $this->withBearer($activeTok)->getJson('/api/drive?space=my')->assertUnauthorized();

        // Reactivate pegawai -> akun tetap nonaktif sampai Super Admin buka via IAM; dibuka sebagai user -> tetap bukan admin
        $this->withBearer($saToken)->postJson("/api/kepegawaian/employees/{$emp->id}/lifecycle", [
            'action' => 'reactivate',
            'notes' => 'Aktif kembali',
        ])->assertOk();
        $this->assertFalse($user->fresh()->is_active);

        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
        ])->assertOk();
        $this->assertFalse(DriveAccess::isOfficeAdministrator($user->fresh(), $balaiUnitId));

        // 3. Scheduler TMT `employee:apply-lifecycle` juga mencabut `office_admin` & menurunkan IAM
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$emp->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $emp->update([
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);
        Artisan::call('employee:apply-lifecycle');
        $this->assertFalse($user->fresh()->is_active);
        $this->assertSame('user', $user->fresh()->module_roles['drive'] ?? null);
        $this->assertDatabaseMissing('drive_unit_members', ['user_id' => $user->id, 'role' => DriveAccess::ROLE_OFFICE_ADMIN]);
    }

    public function test_basic_service_sharing_non_escalation_and_no_legacy_manager_resurrection(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;

        [$empBasic, $uBasic] = $this->makeEmployeeUser('199401012020011501', 'Pegawai Layanan Dasar', $balai, 'user', ['kepegawaian'], ['kepegawaian' => 'user']);
        $basicTok = $uBasic->createToken('basic-tok')->plainTextToken;

        $this->withBearer($basicTok)->getJson('/api/drive?space=my')
            ->assertOk()
            ->assertJsonPath('capabilities.organization_role', 'user')
            ->assertJsonPath('capabilities.can_manage_quota', false);

        // Explicit editor/viewer folder share + legacy `manager` member tidak mengangkat admin
        $folder = DriveFolder::create(['unit_id' => $balaiUnitId, 'user_id' => $this->superAdmin->id, 'name' => 'Folder Unit Uji']);
        DB::table('drive_shares')->insert(['folder_id' => $folder->id, 'share_type' => 'internal', 'user_id' => $uBasic->id, 'role' => 'editor', 'created_by' => $this->superAdmin->id, 'created_at' => now(), 'updated_at' => now()]);
        DB::table('drive_unit_members')->insert(['drive_unit_id' => $balaiUnitId, 'user_id' => $uBasic->id, 'role' => 'manager', 'created_at' => now(), 'updated_at' => now()]);
        DriveAccess::clearCache();

        $this->assertFalse(DriveAccess::isOfficeAdministrator($uBasic->fresh(), $balaiUnitId));
        $this->withBearer($basicTok)->getJson('/api/drive/admin/audit-logs')->assertForbidden();
    }

    public function test_atomic_switch_of_office_admin_and_location_deactivation_downgrades_iam(): void
    {
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $skw1UnitId = (int) $skw1->drive_unit_id;
        [$empA, $uA] = $this->makeEmployeeUser('199501012020011601', 'Admin SKW1 A', $skw1);
        [$empB, $uB] = $this->makeEmployeeUser('199502022020011602', 'Admin SKW1 B', $skw1);
        $saToken = $this->superAdmin->createToken('sa-switch')->plainTextToken;

        // Pergantian Admin Kantor A -> B melalui IAM (last_admin_warning false karena masih ada B)
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empA->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empB->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
        ])->assertOk();
        $this->withBearer($saToken)->putJson("/api/kepegawaian/employees/{$empA->id}/access", [
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
        ])->assertOk()->assertJsonPath('data.last_admin_warning', false);
        $this->assertTrue(DriveAccess::isOfficeAdministrator($uB->fresh(), $skw1UnitId));
        $this->assertFalse(DriveAccess::isOfficeAdministrator($uA->fresh(), $skw1UnitId));

        // Penonaktifan lokasi induk SKW I otomatis mencabut `office_admin` & menurunkan IAM `module_roles['drive']` ke `'user'`
        $this->withBearer($saToken)->putJson("/api/locations/{$skw1->id}", [
            'parent_id' => $skw1->parent_id,
            'location_type' => $skw1->location_type,
            'name' => $skw1->name,
            'code' => $skw1->code,
            'is_restricted' => $skw1->is_restricted,
            'is_active' => false,
        ])->assertOk();

        DriveAccess::clearCache();
        $this->assertFalse(DriveAccess::isOfficeAdministrator($uB->fresh(), $skw1UnitId));
        $this->assertSame('user', $uB->fresh()->module_roles['drive'] ?? null);
        $this->assertDatabaseMissing('drive_unit_members', [
            'drive_unit_id' => $skw1UnitId,
            'user_id' => $uB->id,
            'role' => DriveAccess::ROLE_OFFICE_ADMIN,
        ]);
    }
}
