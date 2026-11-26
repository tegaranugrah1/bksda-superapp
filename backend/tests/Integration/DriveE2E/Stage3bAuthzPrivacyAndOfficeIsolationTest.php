<?php

namespace Tests\Integration\DriveE2E;

use App\Models\AuditLog;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\Stage3aEvidenceRecorder;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Stage 3B TO-BE Suite 1:
 * - Model 3 Role (`super_admin`, `office_admin`, `user`), ZERO Manager Resort (`assign-manager` 404)
 * - FND-03 Basic-Service Confirmation (pegawai aktif tanpa `drive` di access_modules tetap berakses)
 * - Privasi Mutlak Drive Saya (Super Admin & Admin Kantor ditolak 403 pada Drive Saya pegawai aktif)
 * - Isolasi Lintas Kantor untuk 4 Admin Kantor (folder, file, kuota, audit log, handover, share)
 * - Kelayakan, Penunjukan, Pencabutan Admin Kantor & Last-Admin Warning Audit
 */
class Stage3bAuthzPrivacyAndOfficeIsolationTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var array<int, int> */
    private array $restoredUnitQuotas = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
    }

    #[Test]
    public function stage3b_enforces_three_role_authz_personal_privacy_office_isolation_and_office_admin_lifecycle(): void
    {
        $this->runId = 'stage3b_authz_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('authz-privacy-isolation', $this->runId, 'stage3b');
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        $auditCursor = (int) (DB::table('audit_logs')->max('id') ?? 0);
        $folderCursor = (int) (DB::table('drive_folders')->max('id') ?? 0);
        $fileCursor = (int) (DB::table('drive_files')->max('id') ?? 0);
        $shareCursor = (int) (DB::table('drive_shares')->max('id') ?? 0);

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
            $admBalai = $accounts['ADM-BALAI'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $admSkw3 = $accounts['ADM-SKW3'];
            $uBalai1 = $accounts['USR-BALAI-1'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1Spare = $accounts['USR-SKW1-2'];
            $uSkw2 = $accounts['USR-SKW2-1'];
            $uNoDriveMod = $accounts['TMP-05'];
            $uEmptyModRoles = $accounts['USR-SKW3-1'];
            $uLegacyAdminFallback = $accounts['USR-SKW3-2'];

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];

            $skw1ResortCode = null;
            $skw2ResortCode = null;
            foreach ($topology['resorts'] as $code => $entry) {
                if ((int) $entry['drive_unit_id'] === $skw1UnitId) {
                    $skw1ResortCode ??= $code;
                } elseif ((int) $entry['drive_unit_id'] === $skw2UnitId) {
                    $skw2ResortCode ??= $code;
                }
            }
            $this->assertNotNull($skw1ResortCode);
            $this->assertNotNull($skw2ResortCode);
            $skw1ResortUser = $this->findAccountByLocation($accounts, $skw1ResortCode);
            $skw1ResortFolderId = (int) $topology['folders_by_code'][$skw1ResortCode]['id'];

            // Simulasikan variasi legacy IAM: module_roles=[], role='admin' non-super_admin
            User::whereKey($uEmptyModRoles['user_id'])->update(['module_roles' => []]);
            User::whereKey($uLegacyAdminFallback['user_id'])->update([
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ]);
            DriveAccess::clearCache();

            // 1. Verifikasi 3-role matrix & zero isDriveAdmin() bypass untuk non-super_admin
            $this->assertTrue(DriveAccess::isGlobalDriveAdmin(User::findOrFail($sa01['user_id'])));
            $this->assertFalse(DriveAccess::isGlobalDriveAdmin(User::findOrFail($admSkw1['user_id'])));
            $this->assertFalse(DriveAccess::isGlobalDriveAdmin(User::findOrFail($uEmptyModRoles['user_id'])));
            $this->assertFalse(DriveAccess::isGlobalDriveAdmin(User::findOrFail($uLegacyAdminFallback['user_id'])));
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uEmptyModRoles['user_id']), $skw3UnitId));
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uLegacyAdminFallback['user_id']), $skw3UnitId));
            $this->assertTrue(DriveAccess::isOfficeAdministrator(User::findOrFail($admSkw1['user_id']), $skw1UnitId));
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($admSkw1['user_id']), $skw2UnitId));

            // 2. Verifikasi /api/drive capabilities untuk Super Admin, Admin Kantor, & User
            $saIdx = $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive?space={$skw1UnitId}");
            $saIdx->assertStatus(200);
            $this->assertSame('super_admin', $saIdx->json('capabilities.organization_role'));
            $this->assertFalse((bool) $saIdx->json('capabilities.can_assign_office_admin'));
            $this->assertTrue((bool) $saIdx->json('capabilities.can_view_office_admins'));
            $this->assertSame('iam_kepegawaian', $saIdx->json('capabilities.office_admin_managed_via'));
            $this->assertTrue((bool) $saIdx->json('capabilities.can_manage_quota'));
            $this->assertTrue((bool) $saIdx->json('capabilities.can_view_office_quota'));
            $this->assertTrue((bool) $saIdx->json('capabilities.can_handover'));

            $admIdx = $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive?space={$skw1UnitId}");
            $admIdx->assertStatus(200);
            $this->assertSame('office_admin', $admIdx->json('capabilities.organization_role'));
            $this->assertSame([$skw1UnitId], $admIdx->json('capabilities.managed_unit_ids'));
            $this->assertFalse((bool) $admIdx->json('capabilities.can_assign_office_admin'));
            $this->assertTrue((bool) $admIdx->json('capabilities.can_handover'));
            $this->assertFalse((bool) $admIdx->json('capabilities.can_manage_quota'));
            $this->assertTrue((bool) $admIdx->json('capabilities.can_view_office_quota'));
            $this->assertTrue((bool) $admIdx->json('capabilities.can_view_audit'));

            $usrIdx = $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive?space={$skw1UnitId}");
            $usrIdx->assertStatus(200);
            $this->assertSame('user', $usrIdx->json('capabilities.organization_role'));
            $this->assertSame([], $usrIdx->json('capabilities.managed_unit_ids'));
            $this->assertFalse((bool) $usrIdx->json('capabilities.can_assign_office_admin'));
            $this->assertFalse((bool) $usrIdx->json('capabilities.can_handover'));
            $this->assertFalse((bool) $usrIdx->json('capabilities.can_manage_quota'));
            $this->assertFalse((bool) $usrIdx->json('capabilities.can_view_office_quota'));
            $this->assertFalse((bool) $usrIdx->json('capabilities.can_view_audit'));

            // 3. FND-03 Basic-Service Confirmation: pegawai aktif tanpa 'drive' di access_modules tetap berakses
            $noModIdx = $this->apiCall((int) $uNoDriveMod['user_id'], 'GET', '/api/drive?space=my');
            $noModIdx->assertStatus(200);
            $this->assertSame('user', $noModIdx->json('capabilities.organization_role'));

            $this->recorder->record([
                'tc_id' => 'TC-3B-FND03-BASIC-SERVICE',
                'req_ref' => 'FND-03',
                'actor' => 'TMP-05',
                'method' => 'GET',
                'endpoint' => '/api/drive?space=my',
                'http_status' => 200,
                'to_be_status' => 'PASS',
                'notes' => 'BKSDA Drive sebagai basic service pegawai aktif ber-IAM valid.',
            ]);

            // 4. Zero Manager Resort: route /assign-manager wajib 404
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/folders/{$skw1ResortFolderId}/assign-manager", [
                'user_id' => (int) $skw1ResortUser['user_id'],
            ])->assertStatus(404);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1ResortFolderId}/assign-manager", [
                'user_id' => (int) $skw1ResortUser['user_id'],
            ])->assertStatus(404);

            // 5. Privasi Mutlak Drive Saya: Super Admin & Admin Kantor DITOLAK 403 pada berkas/folder/share Drive Saya aktif
            $personalFolder = $this->createFolderViaApi((int) $uSkw1['user_id'], "E2E_3B_PRIV_{$this->runId}", null, null);
            $personalFile = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'rahasia-pribadi.txt', $personalFolder['id'], null);

            $personalShareRes = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$personalFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => (int) $uSkw1Spare['user_id'],
                'role' => 'viewer',
            ]);
            $personalShareRes->assertStatus(201);
            $personalShareId = (int) $personalShareRes->json('share.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $personalShareId);

            foreach ([$sa01['user_id'], $admSkw1['user_id']] as $privTesterId) {
                $this->apiCall((int) $privTesterId, 'GET', "/api/drive?space=my&folder_id={$personalFolder['id']}")->assertStatus(403);
                $this->apiCall((int) $privTesterId, 'GET', "/api/drive/files/{$personalFile['id']}/url")->assertStatus(403);
                $this->apiCall((int) $privTesterId, 'GET', "/api/drive/files/{$personalFile['id']}/shares")->assertStatus(403);
                $this->apiCall((int) $privTesterId, 'DELETE', "/api/drive/shares/{$personalShareId}")->assertStatus(403);
                $this->apiCall((int) $privTesterId, 'PUT', "/api/drive/file/{$personalFile['id']}/rename", ['name' => 'intrusif.txt'])->assertStatus(403);
                $this->apiCall((int) $privTesterId, 'POST', "/api/drive/file/{$personalFile['id']}/transfer-ownership", [
                    'target_user_id' => (int) $admSkw1['user_id'],
                ])->assertStatus(403);
            }

            // 6. Isolasi Lintas Kantor untuk ke-4 Admin Kantor (Balai, SKW I, SKW II, SKW III)
            $skw2Dir = $this->createFolderViaApi((int) $admSkw2['user_id'], "E2E_3B_SKW2_{$this->runId}", null, $skw2UnitId);
            $skw2File = $this->uploadRealFileViaApi((int) $admSkw2['user_id'], $fixtures['pdf_valid']['path'], 'skw2-office.pdf', $skw2Dir['id'], $skw2UnitId);

            // Admin SKW I tidak bisa membaca/menulis/berbagi/audit/kuota di SKW II, Balai, maupun SKW III
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive?space={$skw2UnitId}")->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive?space={$balaiUnitId}")->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive?space={$skw3UnitId}")->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$skw2File['id']}/url")->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw2File['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/admin/quotas?unit_id={$skw2UnitId}")->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'PUT', "/api/drive/admin/units/{$skw2UnitId}/quota", [
                'storage_quota_bytes' => 53687091200,
            ])->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/admin/audit-logs?unit_id={$skw2UnitId}")->assertStatus(403);

            // Policy Opsi A: hanya Super Admin yang boleh mengubah kuota; Admin Kantor memantau kuota sendiri (200 read-only, PUT 403) & melakukan mutasi public share (201)
            $origSkw1Quota = (int) DriveUnit::whereKey($skw1UnitId)->value('storage_quota_bytes');
            $this->restoredUnitQuotas[$skw1UnitId] = $origSkw1Quota;
            $skw1ProbeFile = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'skw1-iam-probe.txt', null, $skw1UnitId);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', '/api/drive/admin/quotas')
                ->assertStatus(200)
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.id', $skw1UnitId)
                ->assertJsonPath('data.0.can_edit', false);
            $this->apiCall((int) $admSkw1['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota + 1048576,
            ])->assertStatus(403);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota + 1048576,
            ])->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota,
            ])->assertStatus(200);
            $pubShareSkw1Res = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1ProbeFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(201);
            if ($pid = $pubShareSkw1Res->json('share.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $pid);
            }

            $admAuditRes = $this->apiCall((int) $admSkw1['user_id'], 'GET', '/api/drive/admin/audit-logs');
            $admAuditRes->assertStatus(200);
            foreach ((array) $admAuditRes->json('data') as $row) {
                $scope = $row['payload']['office_scope'] ?? null;
                $this->assertSame($skw1UnitId, (int) $scope, 'Audit Admin Kantor SKW I bocor ke unit lain.');
            }

            // 7. Penunjukan Admin Kantor Terpusat via IAM Kepegawaian + Tutup Jalur Write Drive + Konsistensi Fail-Closed
            // Jalur write independen Drive API ditutup permanen (405/404); GET /api/drive/admin/office-admins tetap read-only untuk SA
            $this->apiCall((int) $admBalai['user_id'], 'POST', '/api/drive/admin/office-admins', [
                'drive_unit_id' => $balaiUnitId,
                'user_id' => (int) $uBalai1['user_id'],
            ])->assertStatus(405);
            $this->apiCall((int) $sa01['user_id'], 'POST', '/api/drive/admin/office-admins', [
                'drive_unit_id' => $balaiUnitId,
                'user_id' => (int) $uBalai1['user_id'],
            ])->assertStatus(405);
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/drive/admin/office-admins/{$skw1UnitId}/{$admSkw1['user_id']}")
                ->assertStatus(404);

            $roAdminsSa = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(200);
            $this->assertSame('iam_kepegawaian', $roAdminsSa->json('managed_via'));
            $this->assertSame(0, (int) $roAdminsSa->json('inconsistent_count'));
            $this->apiCall((int) $admBalai['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(403);
            $this->apiCall((int) $uBalai1['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(403);

            // Admin Kantor tidak boleh menunjuk Admin Kantor atau memodifikasi IAM pegawai lain (403)
            $this->apiCall((int) $admBalai['user_id'], 'PUT', "/api/kepegawaian/employees/{$uBalai1['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(403);

            // Super Admin via IAM: peg. resor ditolak 422, mismatch scope drive_admin_unit_id ditolak 422, tanpa akun IAM ditolak 422
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$skw1ResortUser['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(422);
            $this->assertNotSame('admin', User::findOrFail($skw1ResortUser['user_id'])->module_roles['drive'] ?? 'user');

            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw2['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ])->assertStatus(422);
            $this->assertNotSame('admin', User::findOrFail($uSkw2['user_id'])->module_roles['drive'] ?? 'user');

            $unprovNip = '199911112026011' . random_int(100, 999);
            $unprovEmp = Employee::create([
                'nip' => $unprovNip,
                'nama_lengkap' => 'Pegawai SKW I Tanpa IAM E2E',
                'satuan_kerja' => 'Seksi KSDA Wilayah I Berau',
                'location_id' => $topology['offices']['skw-1-berau']['id'],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $unprovEmp->id);

            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$unprovEmp->id}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(422);
            $this->assertNull(User::where('username', $unprovNip)->first());

            // Super Admin tunjuk uSkw1 via IAM -> cabut admSkw1 via IAM (token aktif admSkw1 langsung 403 admin, namun tetap User 200) -> cabut uSkw1 (trigger last_admin_warning)
            $grantSkw1 = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ]);
            $grantSkw1->assertStatus(200);
            $this->assertTrue((bool) $grantSkw1->json('data.drive_admin_scope.consistent'));
            $this->assertSame($skw1UnitId, (int) $grantSkw1->json('data.drive_admin_scope.assigned_unit_id'));

            $revFirst = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$admSkw1['employee_id']}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ]);
            $revFirst->assertStatus(200);
            $this->assertFalse((bool) $revFirst->json('data.last_admin_warning'));
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1ProbeFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', '/api/drive/admin/quotas')->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota + 1048576,
            ])->assertStatus(403);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', '/api/drive?space=my')
                ->assertStatus(200)
                ->assertJsonPath('capabilities.organization_role', 'user');

            $revLast = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1['employee_id']}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ]);
            $revLast->assertStatus(200);
            $this->assertTrue((bool) $revLast->json('data.last_admin_warning'));

            $hasWarningAudit = AuditLog::where('id', '>', $auditCursor)
                ->get()
                ->contains(fn (AuditLog $l) => ($l->payload['_action'] ?? '') === 'Drive Office Last Admin Warning'
                    && (int) ($l->payload['office_scope'] ?? 0) === $skw1UnitId);
            $this->assertTrue($hasWarningAudit, 'Last-admin warning audit tidak tercatat.');

            // Fail-closed konsistensi PG E2E: (a) IAM user + sisa baris office_admin DB -> ditolak; (b) IAM admin + multi-office -> ditolak
            DB::table('drive_unit_members')->updateOrInsert(
                ['drive_unit_id' => $skw2UnitId, 'user_id' => $uSkw2['user_id']],
                ['role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]
            );
            DriveAccess::clearCache();
            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive?space={$skw2UnitId}")
                ->assertStatus(200)
                ->assertJsonPath('capabilities.organization_role', 'user');
            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive/admin/audit-logs?unit_id={$skw2UnitId}")->assertStatus(403);
            DB::table('drive_unit_members')->where('drive_unit_id', $skw2UnitId)->where('user_id', $uSkw2['user_id'])->update(['role' => 'editor']);

            $uSkw2Quota = (int) DriveUnit::whereKey($skw2UnitId)->value('storage_quota_bytes');
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1Spare['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(200);
            DB::table('drive_unit_members')->insert([
                'drive_unit_id' => $skw2UnitId,
                'user_id' => $uSkw1Spare['user_id'],
                'role' => DriveAccess::ROLE_OFFICE_ADMIN,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DriveAccess::clearCache();
            $this->apiCall((int) $uSkw1Spare['user_id'], 'GET', '/api/drive/admin/quotas')->assertStatus(403);
            $this->apiCall((int) $uSkw1Spare['user_id'], 'GET', '/api/drive/admin/audit-logs')->assertStatus(403);
            $this->apiCall((int) $uSkw1Spare['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota + 1048576,
            ])->assertStatus(403);
            $this->apiCall((int) $uSkw1Spare['user_id'], 'PUT', "/api/drive/admin/units/{$skw2UnitId}/quota", [
                'storage_quota_bytes' => $uSkw2Quota + 1048576,
            ])->assertStatus(403);
            DB::table('drive_unit_members')->where('drive_unit_id', $skw2UnitId)->where('user_id', $uSkw1Spare['user_id'])->delete();
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1Spare['employee_id']}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);

            // Cross-office Balai/SKW III check untuk ADM-BALAI dan ADM-SKW3
            $this->apiCall((int) $admBalai['user_id'], 'GET', "/api/drive?space={$balaiUnitId}")->assertStatus(200);
            $this->apiCall((int) $admBalai['user_id'], 'GET', "/api/drive?space={$skw3UnitId}")->assertStatus(403);
            $this->apiCall((int) $admSkw3['user_id'], 'GET', "/api/drive?space={$skw3UnitId}")->assertStatus(200);
            $this->apiCall((int) $admSkw3['user_id'], 'GET', "/api/drive?space={$balaiUnitId}")->assertStatus(403);

            $this->recorder->record([
                'tc_id' => 'TC-3B-AUTHZ-3ROLE-ISOLATION',
                'req_ref' => '3-Role + Centralized IAM SSoT + Office Isolation + Drive Saya Privacy',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / 4 Admin Kantor / User',
                'endpoint' => '/api/kepegawaian/employees/{id}/access + /api/drive',
                'http_status' => 200,
                'notes' => 'Centralized IAM SSoT, penutupan write Drive, konsistensi fail-closed, privasi Drive Saya, isolasi 4 kantor, & last-admin audit terverifikasi.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach ($this->restoredUnitQuotas as $uId => $origQuota) {
                DB::table('drive_units')->where('id', $uId)->update(['storage_quota_bytes' => $origQuota]);
            }
            if ($this->runId !== '') {
                $this->registerPostCursorResources($auditCursor, $folderCursor, $fileCursor, $shareCursor);
                IntegrityAndCleanupService::cleanupRun($this->runId, true);
                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($integrity['clean'], 'Post-run integrity harus clean: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Post-run quotas harus consistent: ' . json_encode($quotas));
    }
}
