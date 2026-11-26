<?php

namespace Tests\Integration\DriveE2E;

use App\Events\UserAccessChanged;
use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeHistory;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\TestCase;

/**
 * Stage 3C Suite 1:
 * Full Centralized IAM Kepegawaian Acceptance + Final Session/Token Policy + Full 26-Location Role Matrix + Security Abuse Checks.
 */
class Stage3cIamAndAuthzMatrixTest extends TestCase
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
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage3c_full_centralized_iam_and_26_location_authorization_matrix(): void
    {
        $ctx = $this->beginStage3cSuite('iam-authz-matrix');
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
            $uSkw2 = $accounts['USR-SKW2-1'];
            $uSkw3 = $accounts['USR-SKW3-1'];
            $uNoDrive = $accounts['TMP-05'];
            $uRotator = $accounts['TMP-06'];

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];
            $adminByUnit = [
                $balaiUnitId => $admBalai,
                $skw1UnitId => $admSkw1,
                $skw2UnitId => $admSkw2,
                $skw3UnitId => $admSkw3,
            ];

            // 1. Provision ke-4 Admin Kantor melalui endpoint IAM Kepegawaian yang sebenarnya
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $roList = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(200);
            $this->assertSame('iam_kepegawaian', $roList->json('managed_via'));
            $this->assertSame(0, (int) $roList->json('inconsistent_count'));
            $this->apiCall((int) $admBalai['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(403);
            $this->apiCall((int) $sa01['user_id'], 'POST', '/api/drive/admin/office-admins', [
                'drive_unit_id' => $balaiUnitId,
                'user_id' => (int) $uBalai1['user_id'],
            ])->assertStatus(405);
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/drive/admin/office-admins/{$balaiUnitId}/{$admBalai['user_id']}")
                ->assertStatus(404);

            // 2. Pembuatan akun IAM baru + aktivasi + promosi + multi-modul admin non-regresi + rollback atomik + 2FA enforcement
            $newNip = '199712122026011' . random_int(100, 999);
            $newEmpRes = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/kepegawaian/employees', [
                'nip' => $newNip,
                'nama_lengkap' => 'Pegawai IAM Baru Stage 3C',
                'location_id' => $topology['offices']['skw-1-berau']['id'],
                'satuan_kerja' => $topology['offices']['skw-1-berau']['name'],
                'is_active' => true,
            ])->assertStatus(201);
            $newEmpId = (int) $newEmpRes->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $newEmpId);
            $newUser = User::where('username', $newNip)->firstOrFail();
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_id', (int) $newUser->id);
            $this->assertFalse((bool) $newUser->is_active);

            // Akun nonaktif tidak boleh ditunjuk sebagai Admin Kantor via IAM (422)
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'admin',
                'is_active' => false,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(422);

            // Aktifkan sebagai user BMN admin + Drive user (uji non-eskalasi & token policy)
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => ['bmn' => 'admin', 'drive' => 'user'],
            ])->assertStatus(200);
            $newTok = $this->tokenFor((int) $newUser->id);
            $this->apiCall((int) $newUser->id, 'GET', '/api/bmn/ping')->assertStatus(200);
            $this->apiCall((int) $newUser->id, 'GET', '/api/drive/admin/audit-logs')->assertStatus(403);

            // Rollback atomik: salah `drive_admin_unit_id` tidak mengirim event UserAccessChanged dan tidak mengubah DB
            Event::fake([UserAccessChanged::class]);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => ['bmn' => 'admin', 'drive' => 'admin'],
                'drive_admin_unit_id' => $skw2UnitId,
            ])->assertStatus(422);
            Event::assertNotDispatched(UserAccessChanged::class);
            $this->assertSame('user', $newUser->fresh()->module_roles['drive'] ?? null);
            Event::clearResolvedInstances();

            // Malformed/empty/null module_roles tidak pernah mengangkat menjadi admin Drive
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => [],
            ])->assertStatus(200);
            $this->assertFalse(DriveAccess::hasExplicitIamDriveAdminGrant($newUser->fresh()));
            $this->apiCall((int) $newUser->id, 'GET', '/api/drive/admin/audit-logs')->assertStatus(403);

            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => ['drive' => 'superadmin'],
            ])->assertStatus(422);

            // Promosikan ke Drive Admin + BMN Admin, lalu uji token lama wajib terblokir 423 saat TWO_FACTOR_ENFORCE=true
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['bmn', 'drive'],
                'module_roles' => ['bmn' => 'admin', 'drive' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ])->assertStatus(200);

            config(['auth.two_factor_enforce' => true]);
            $this->rawTokenCall($newTok, 'GET', '/api/drive?space=my')
                ->assertStatus(423)
                ->assertJsonPath('reason', 'must_setup_2fa');
            config(['auth.two_factor_enforce' => false]);

            // Pencabutan hak modul BMN -> token lama TETAP hidup (200 /api/me), akses /api/bmn langsung 403
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);
            $this->rawTokenCall($newTok, 'GET', '/api/me')->assertStatus(200);
            $this->rawTokenCall($newTok, 'GET', '/api/bmn/ping')->assertStatus(403);
            $this->rawTokenCall($newTok, 'GET', '/api/drive/admin/audit-logs')->assertStatus(403);
            $this->rawTokenCall($newTok, 'GET', '/api/drive?space=my')->assertStatus(200)->assertJsonPath('capabilities.organization_role', 'user');
            $this->assertNotNull(EmployeeHistory::where('employee_id', $newEmpId)->where('action', 'UPDATE_IAM_ACCESS')->latest('id')->first());

            // Password reset mencabut token -> 401
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$newEmpId}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'password' => 'ResetStage3cPass!99',
            ])->assertStatus(200);
            $this->rawTokenCall($newTok, 'GET', '/api/me')->assertStatus(401);

            // 3. Layanan dasar TMP-05 (tanpa modul drive di access_modules) tetap mengakses Drive Saya 200
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/drive?space=my')
                ->assertStatus(200)
                ->assertJsonPath('capabilities.organization_role', 'user');

            // 4. Negative Legacy / Inconsistent DB States wajib fail-closed
            $unmappedEmp = Employee::create([
                'nip' => '199801012026011' . random_int(100, 999),
                'nama_lengkap' => 'Pegawai Tanpa Lokasi IAM 3C',
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $unmappedEmp->id);
            $unmappedUser = User::create([
                'name' => 'Pegawai Tanpa Lokasi',
                'username' => $unmappedEmp->nip,
                'email' => "unmapped.{$this->runId}@e2e.bksda.invalid",
                'password' => 'Pass3c!Unmap',
                'must_change_password' => false,
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_id', $unmappedUser->id);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$unmappedEmp->id}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(422);
            DB::table('drive_unit_members')->insert([
                'drive_unit_id' => $balaiUnitId,
                'user_id' => $unmappedUser->id,
                'role' => DriveAccess::ROLE_OFFICE_ADMIN,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DriveAccess::clearCache();
            $this->assertFalse(DriveAccess::isOfficeAdministrator($unmappedUser->fresh(), $balaiUnitId));
            DB::table('drive_unit_members')->where('user_id', $unmappedUser->id)->delete();

            // 5. Full 26-Location × Role Coverage Matrix + Seluruh Endpoint Drive + Privasi Drive Saya
            $allLocations = [];
            foreach ($topology['offices'] as $code => $meta) {
                $allLocations[] = ['code' => $code, 'type' => 'office', 'meta' => $meta];
            }
            foreach ($topology['rooms'] as $code => $meta) {
                $allLocations[] = ['code' => $code, 'type' => 'room', 'meta' => $meta];
            }
            foreach ($topology['resorts'] as $code => $meta) {
                $allLocations[] = ['code' => $code, 'type' => 'resort', 'meta' => $meta];
            }
            $this->assertCount(26, $allLocations);

            $locationTestedCount = 0;
            foreach ($allLocations as $locEntry) {
                $code = $locEntry['code'];
                $locMeta = $locEntry['meta'];
                $unitId = (int) $locMeta['drive_unit_id'];
                $folderId = isset($topology['folders_by_code'][$code]['id'])
                    ? (int) $topology['folders_by_code'][$code]['id']
                    : (int) DriveFolder::where('location_id', $locMeta['id'])->value('id');
                $this->assertGreaterThan(0, $folderId, "Folder lokasi {$code} harus tersedia.");

                // SA-01 baca semua 26 lokasi -> 200
                $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive?space={$unitId}&folder_id={$folderId}")->assertStatus(200);

                // Admin Kantor pemilik mengelola lokasinya -> 200; Admin Kantor lain -> 403
                $ownerAdm = $adminByUnit[$unitId];
                $this->apiCall((int) $ownerAdm['user_id'], 'GET', "/api/drive?space={$unitId}&folder_id={$folderId}")->assertStatus(200);
                foreach ($adminByUnit as $otherUnitId => $otherAdm) {
                    if ($otherUnitId !== $unitId) {
                        $this->apiCall((int) $otherAdm['user_id'], 'GET', "/api/drive?space={$unitId}&folder_id={$folderId}")->assertStatus(403);
                    }
                }

                // Cek akses user spesifik di resor/ruangan tersebut bila tersedia di registry 47 akun, atau tempatkan rotator
                $placedAcc = collect($accounts)->first(fn (array $a) => ($a['location_code'] ?? '') === $code && str_starts_with($a['code'], 'USR-'));
                if ($placedAcc) {
                    $this->apiCall((int) $placedAcc['user_id'], 'GET', "/api/drive?space={$unitId}&folder_id={$folderId}")->assertStatus(200);
                } elseif ($locEntry['type'] === 'room') {
                    // Rotasikan TMP-06 melintasi ruangan Balai yang tidak ditempati langsung oleh USR-BALAI-1/2
                    $empRot = Employee::findOrFail($uRotator['employee_id']);
                    $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empRot->id}", [
                        'nama_lengkap' => $empRot->nama_lengkap,
                        'nip' => $empRot->nip,
                        'location_id' => $locMeta['id'],
                        'satuan_kerja' => $locMeta['unit_kerja'] ?? 'Balai KSDA Kalimantan Timur',
                        'is_active' => true,
                    ])->assertStatus(200);
                    $this->apiCall((int) $uRotator['user_id'], 'GET', "/api/drive?space={$unitId}&folder_id={$folderId}")->assertStatus(200);
                }
                $locationTestedCount++;
            }
            $this->assertSame(26, $locationTestedCount);

            // 6. Cakupan Lengkap Seluruh Endpoint Drive + Privasi Drive Saya + Security Abuse
            $uBalaiFolder = $this->createFolderViaApi((int) $uBalai1['user_id'], "E2E_3C_MY_{$this->runId}", null, null);
            $uBalaiTargetDir = $this->createFolderViaApi((int) $uBalai1['user_id'], "E2E_3C_MY_SUB_{$this->runId}", $uBalaiFolder['id'], null);
            $uBalaiFile = $this->uploadRealFileViaApi((int) $uBalai1['user_id'], $fixtures['txt_valid']['path'], 'my-priv.txt', $uBalaiFolder['id'], null);

            // Privasi Drive Saya terhadap SA-01 & ADM-BALAI lintas semua operasi
            foreach ([(int) $sa01['user_id'], (int) $admBalai['user_id']] as $intruderId) {
                $this->apiCall($intruderId, 'GET', "/api/drive?space=my&folder_id={$uBalaiFolder['id']}")->assertStatus(403);
                $this->apiCall($intruderId, 'GET', "/api/drive/files/{$uBalaiFile['id']}/url")->assertStatus(403);
                $this->apiCall($intruderId, 'POST', "/api/drive/folders/{$uBalaiFolder['id']}/zip-token")->assertStatus(403);
                $this->apiCall($intruderId, 'PUT', "/api/drive/file/{$uBalaiFile['id']}/rename", ['name' => 'x.txt'])->assertStatus(403);
                $this->apiCall($intruderId, 'POST', "/api/drive/files/{$uBalaiFile['id']}/move", ['destination_folder_id' => $uBalaiTargetDir['id']])->assertStatus(403);
                $this->apiCall($intruderId, 'DELETE', "/api/drive/file/{$uBalaiFile['id']}")->assertStatus(403);
                $this->apiCall($intruderId, 'POST', "/api/drive/file/{$uBalaiFile['id']}/transfer-ownership", ['target_user_id' => $intruderId])->assertStatus(403);
                $this->apiCall($intruderId, 'POST', "/api/drive/files/{$uBalaiFile['id']}/shares", ['share_type' => 'public'])->assertStatus(403);
            }

            // Favorites (star), search, preview, download, ZIP, move, trash, restore, empty trash, abort upload
            $this->apiCall((int) $uBalai1['user_id'], 'PUT', "/api/drive/file/{$uBalaiFile['id']}/star")->assertStatus(200);
            $starred = $this->apiCall((int) $uBalai1['user_id'], 'GET', '/api/drive?space=my&filter=starred')->assertStatus(200);
            $this->assertTrue(collect($starred->json('files'))->contains('id', $uBalaiFile['id']));
            $searched = $this->apiCall((int) $uBalai1['user_id'], 'GET', '/api/drive?space=my&search=my-priv')->assertStatus(200);
            $this->assertTrue(collect($searched->json('files'))->contains('id', $uBalaiFile['id']));

            $dlUrl = (string) $this->apiCall((int) $uBalai1['user_id'], 'GET', "/api/drive/files/{$uBalaiFile['id']}/url")->assertStatus(200)->json('url');
            $this->apiCall((int) $uBalai1['user_id'], 'GET', "/api/drive/files/{$uBalaiFile['id']}/url?preview=1")->assertStatus(200);
            $this->assertSame(200, Http::get($dlUrl)->status());

            // Direct unauthenticated RustFS access ke object privat -> 403
            $bucket = (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e');
            $endpoint = rtrim((string) config('filesystems.disks.drive.endpoint'), '/');
            $directHttp = Http::get("{$endpoint}/{$bucket}/{$uBalaiFile['s3_key']}");
            $this->assertSame(403, $directHttp->status(), 'Bucket RustFS privat wajib menolak HTTP langsung tanpa signature.');

            // ZIP token + download
            $zipTokRes = $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/folders/{$uBalaiFolder['id']}/zip-token")->assertStatus(200);
            $zipUrl = (string) $zipTokRes->json('download_url');
            $zipPath = (string) parse_url($zipUrl, PHP_URL_PATH) . '?' . (string) parse_url($zipUrl, PHP_URL_QUERY);
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $zipResp = $this->withToken($this->tokenFor((int) $uBalai1['user_id']))->get($zipPath);
            $zipResp->assertStatus(200);

            // Move, Trash, Restore, & Empty Trash (personal)
            $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/files/{$uBalaiFile['id']}/move", ['destination_folder_id' => $uBalaiTargetDir['id']])->assertStatus(200);
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/file/{$uBalaiFile['id']}")->assertStatus(200);
            $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/file/{$uBalaiFile['id']}/restore")->assertStatus(200);
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', "/api/drive/file/{$uBalaiFile['id']}")->assertStatus(200);
            $this->apiCall((int) $uBalai1['user_id'], 'DELETE', '/api/drive/trash/empty', ['space' => 'my'])->assertStatus(200);
            $this->assertNull(DriveFile::withTrashed()->find($uBalaiFile['id']));

            // Upload abort & Security Abuse: polyglot PHP/SVG spoof ditolak 422, legacy assign-manager 404
            $abortInit = $this->apiCall((int) $uBalai1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'abort-me.txt',
                'size' => 10,
                'mime' => 'text/plain',
            ])->assertStatus(200);
            $abortId = (string) $abortInit->json('upload_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $abortId);
            $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/upload/{$abortId}/abort")->assertStatus(200);

            $badInit = $this->apiCall((int) $uBalai1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'webshell.php',
                'size' => 28,
                'mime' => 'application/x-php',
            ])->assertStatus(200);
            $badUploadId = (string) $badInit->json('upload_id');
            $badStagingKey = (string) ($badInit->json('staging_s3_key') ?: $badInit->json('s3_key'));
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $badUploadId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $badStagingKey);
            Http::withBody('<?php echo shell_exec("id"); ?>', 'application/x-php')
                ->put((string) $badInit->json('presigned_url'));
            $this->apiCall((int) $uBalai1['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => $badUploadId,
            ])->assertStatus(422);
            $this->assertFalse(\Illuminate\Support\Facades\Storage::disk('drive')->exists($badStagingKey));

            $res01FolderId = (int) $topology['folders_by_code']['resor_01']['id'];
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/folders/{$res01FolderId}/assign-manager", [
                'user_id' => (int) $uBalai1['user_id'],
            ])->assertStatus(404);

            // Quota & Ownership Transfer pada Unit Kantor
            $unitDir = $this->createFolderViaApi((int) $admBalai['user_id'], "E2E_3C_OWN_{$this->runId}", null, $balaiUnitId);
            $unitFile = $this->uploadRealFileViaApi((int) $admBalai['user_id'], $fixtures['txt_valid']['path'], 'unit-own.txt', $unitDir['id'], $balaiUnitId);
            $this->apiCall((int) $admBalai['user_id'], 'POST', "/api/drive/file/{$unitFile['id']}/transfer-ownership", [
                'target_user_id' => (int) $uBalai1['user_id'],
            ])->assertStatus(200);
            $this->assertSame((int) $uBalai1['user_id'], (int) DriveFile::findOrFail($unitFile['id'])->user_id);

            $origBalaiQuota = (int) DriveUnit::whereKey($balaiUnitId)->value('storage_quota_bytes');
            $this->restoredUnitQuotas[$balaiUnitId] = $origBalaiQuota;
            // Policy Opsi A: mutasi PUT quota khusus Super Admin (200), Admin Kantor monitoring read-only (GET quotas 200, PUT quota 403), mutasi sah Admin Kantor (public share) tetap 201
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/admin/units/{$balaiUnitId}/quota", [
                'storage_quota_bytes' => $origBalaiQuota + 4096,
            ])->assertStatus(200);
            $this->apiCall((int) $admBalai['user_id'], 'PUT', "/api/drive/admin/units/{$balaiUnitId}/quota", [
                'storage_quota_bytes' => $origBalaiQuota + 8192,
            ])->assertStatus(403);
            $this->apiCall((int) $admBalai['user_id'], 'GET', '/api/drive/admin/quotas')
                ->assertStatus(200)
                ->assertJsonPath('data.0.can_edit', false);
            $shareRes = $this->apiCall((int) $admBalai['user_id'], 'POST', "/api/drive/files/{$unitFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(201);
            if ($shareId = $shareRes->json('share.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $shareId);
            }
            $this->apiCall((int) $uBalai1['user_id'], 'GET', '/api/drive/admin/quotas')->assertStatus(403);
            $this->apiCall((int) $uBalai1['user_id'], 'PUT', "/api/drive/admin/units/{$balaiUnitId}/quota", [
                'storage_quota_bytes' => $origBalaiQuota + 4096,
            ])->assertStatus(403);

            $this->recorder->record([
                'tc_id' => 'TC-3C-IAM-AND-26LOC-MATRIX',
                'req_ref' => 'Centralized IAM + 26 Locations + Full Endpoint Sweep + Token Policy + Abuse Guard',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / 4 Admin Kantor (IAM-provisioned) / 26 Lokasi / User',
                'endpoint' => '/api/kepegawaian/employees/{id}/access + /api/drive/*',
                'http_status' => 200,
                'side_effects' => [
                    'locations_verified' => $locationTestedCount,
                    'not_implemented_features' => ['copy_file_folder', 'folder_upload', 'multi_file_non_zip', 'public_folder_link', 'recent_files', 'shared_by_me', 'version_history', 'file_locking'],
                ],
                'notes' => 'Centralized IAM SSoT, 4 Admin Kantor diprovision via IAM, token 423 2FA guard, seluruh 26 lokasi, & endpoint Drive lulus.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            $this->finishStage3cCleanup($cursors, $this->restoredUnitQuotas);
        }

        $this->assertStage3cClean();
    }
}
