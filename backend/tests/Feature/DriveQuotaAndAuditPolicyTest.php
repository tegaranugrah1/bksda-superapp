<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
use Database\Seeders\BmnMasterDataSeeder;
use Database\Seeders\DriveHierarchicalFoldersSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class DriveQuotaAndAuditPolicyTest extends TestCase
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

        $this->superAdmin = User::factory()->create([
            'username' => '198001012005011099',
            'name' => 'Super Admin Kuota Audit',
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['kepegawaian', 'bmn', 'drive'],
        ]);

        $this->seed(BmnMasterDataSeeder::class);
        $this->seed(DriveHierarchicalFoldersSeeder::class);
    }

    public function test_quota_policy_opsi_a_matrix_and_underflow_prevention(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;
        $skw1UnitId = (int) $skw1->drive_unit_id;

        [$empAdmBalai, $usrAdmBalai] = $this->makeEmployeeUser('199101012020011301', $balai);
        [$empStaff, $usrStaff] = $this->makeEmployeeUser('199101012020011302', $balai);

        $saTok = $this->superAdmin->createToken('sa')->plainTextToken;
        $this->withBearer($saTok)->putJson("/api/kepegawaian/employees/{$empAdmBalai->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'drive_admin_unit_id' => $balaiUnitId,
        ])->assertOk();

        $admTok = $usrAdmBalai->createToken('adm-balai')->plainTextToken;
        $usrTok = $usrStaff->createToken('usr-balai')->plainTextToken;

        // Capability matrix check
        $this->withBearer($saTok)->getJson("/api/drive?space={$balaiUnitId}")
            ->assertOk()
            ->assertJsonPath('capabilities.can_manage_quota', true)
            ->assertJsonPath('capabilities.can_view_office_quota', true);
        $this->withBearer($admTok)->getJson("/api/drive?space={$balaiUnitId}")
            ->assertOk()
            ->assertJsonPath('capabilities.can_manage_quota', false)
            ->assertJsonPath('capabilities.can_view_office_quota', true);
        $this->withBearer($usrTok)->getJson("/api/drive?space={$balaiUnitId}")
            ->assertOk()
            ->assertJsonPath('capabilities.can_manage_quota', false)
            ->assertJsonPath('capabilities.can_view_office_quota', false);

        // GET /api/drive/admin/quotas 3-role isolation
        $saQuotas = $this->withBearer($saTok)->getJson('/api/drive/admin/quotas')->assertOk();
        $this->assertGreaterThanOrEqual(4, count($saQuotas->json('data')));
        $this->assertTrue((bool) $saQuotas->json('data.0.can_edit'));

        $admQuotas = $this->withBearer($admTok)->getJson('/api/drive/admin/quotas')->assertOk();
        $this->assertCount(1, $admQuotas->json('data'));
        $this->assertSame($balaiUnitId, (int) $admQuotas->json('data.0.id'));
        $this->assertFalse((bool) $admQuotas->json('data.0.can_edit'));
        $this->withBearer($admTok)->getJson("/api/drive/admin/quotas?unit_id={$skw1UnitId}")->assertForbidden();
        $this->withBearer($usrTok)->getJson('/api/drive/admin/quotas')->assertForbidden();

        // Seed 20 MiB used + 10 MiB active reservation => 30 MiB floor
        DriveFile::create([
            'unit_id' => $balaiUnitId,
            'user_id' => $usrStaff->id,
            'name' => 'quota-heavy.bin',
            's3_key' => 'units/balai-samarinda/quota-heavy.bin',
            'size_bytes' => 20 * 1024 * 1024,
            'mime_type' => 'application/octet-stream',
        ]);
        DriveUpload::create([
            'id' => (string) Str::uuid(),
            'user_id' => $usrStaff->id,
            'unit_id' => $balaiUnitId,
            'filename' => 'quota-res.bin',
            'mime_type' => 'application/octet-stream',
            'total_size_bytes' => 10 * 1024 * 1024,
            's3_key' => 'units/balai-samarinda/quota-res.bin',
            'status' => 'initiated',
            'expires_at' => now()->addMinutes(15),
        ]);

        // Admin Kantor & User ditolak mutasi kuota (403)
        $this->withBearer($admTok)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => 45 * 1024 * 1024,
        ])->assertForbidden();
        $this->withBearer($usrTok)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => 45 * 1024 * 1024,
        ])->assertForbidden();

        // Super Admin gagal menetapkan kuota di bawah used + reserved (25 MiB < 30 MiB => 422)
        $this->withBearer($saTok)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => 25 * 1024 * 1024,
        ])->assertUnprocessable()->assertJsonPath('min_allowed_bytes', 30 * 1024 * 1024);

        // Super Admin berhasil menetapkan 40 MiB >= 30 MiB => 200 & tersedia = 10 MiB
        $this->withBearer($saTok)->putJson("/api/drive/admin/units/{$balaiUnitId}/quota", [
            'storage_quota_bytes' => 40 * 1024 * 1024,
        ])->assertOk();
        $balaiRow = $this->withBearer($admTok)->getJson('/api/drive/admin/quotas')->assertOk()->json('data.0');
        $this->assertSame(20 * 1024 * 1024, (int) $balaiRow['used_bytes']);
        $this->assertSame(10 * 1024 * 1024, (int) $balaiRow['reserved_bytes']);
        $this->assertSame(10 * 1024 * 1024, (int) $balaiRow['available_bytes']);
    }

    public function test_admin_audit_logs_sql_filtering_pagination_personal_exclusion_and_redaction(): void
    {
        $balai = Location::where('code', 'balai-samarinda')->firstOrFail();
        $skw1 = Location::where('code', 'skw-1-berau')->firstOrFail();
        $balaiUnitId = (int) $balai->drive_unit_id;
        $skw1UnitId = (int) $skw1->drive_unit_id;

        [$empAdmBalai, $usrAdmBalai] = $this->makeEmployeeUser('199101012020011303', $balai);
        [, $usrStaff] = $this->makeEmployeeUser('199101012020011304', $balai);

        $saTok = $this->superAdmin->createToken('sa')->plainTextToken;
        $this->withBearer($saTok)->putJson("/api/kepegawaian/employees/{$empAdmBalai->id}/access", [
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'drive_admin_unit_id' => $balaiUnitId,
        ])->assertOk();

        // Bersihkan log audit seeder awal supaya hitung deterministik
        AuditLog::query()->delete();

        for ($i = 1; $i <= 12; $i++) {
            DriveAccess::recordAudit(null, $this->superAdmin, 'Drive Unit Quota Updated', [
                'office_scope' => $balaiUnitId,
                'old_quota_bytes' => 1000 * $i,
                'new_quota_bytes' => 2000 * $i,
                'result' => 'updated',
                'token' => 'SHOULD_NEVER_LEAK',
            ], 200);
        }
        for ($i = 1; $i <= 3; $i++) {
            DriveAccess::recordAudit(null, $this->superAdmin, 'Drive Share Created', [
                'office_scope' => $skw1UnitId,
                'share_type' => 'public',
                'result' => 'created',
            ], 201);
        }

        // Personal Drive Saya events + token URL query MUST NEVER leak into admin audit logs
        AuditLog::create([
            'user_id' => $usrStaff->id,
            'method' => 'DELETE',
            'url' => '/api/drive/file/99/force?token=LEAKED_PERSONAL_TOKEN&file=gaji-rahasia.pdf',
            'ip_address' => '127.0.0.1',
            'status_code' => 200,
            'payload' => [
                '_action' => 'Drive Force Delete',
                'actor_id' => $usrStaff->id,
                'office_scope' => null,
                'personal_scope' => true,
                'password' => 'LEAKED_PW',
            ],
        ]);
        AuditLog::create([
            'user_id' => $this->superAdmin->id,
            'method' => 'GET',
            'url' => '/api/drive?space=my&folder_id=77',
            'ip_address' => '127.0.0.1',
            'status_code' => 403,
            'payload' => [
                '_action' => 'Drive Folder Access Denied',
                'office_scope' => null,
                'reason' => 'personal_privacy_denied',
            ],
        ]);

        $admTok = $usrAdmBalai->createToken('adm')->plainTextToken;
        $usrTok = $usrStaff->createToken('usr')->plainTextToken;

        // Super Admin paginasi + SQL total 15 (personal Drive Saya dikecualikan!)
        $saPage2 = $this->withBearer($saTok)->getJson('/api/drive/admin/audit-logs?per_page=10&page=2')->assertOk();
        $this->assertSame(15, (int) $saPage2->json('meta.total'));
        $this->assertCount(5, $saPage2->json('data'));
        $rawBody = $saPage2->getContent();
        $this->assertStringNotContainsString('LEAKED_PERSONAL_TOKEN', $rawBody);
        $this->assertStringNotContainsString('SHOULD_NEVER_LEAK', $rawBody);
        $this->assertStringNotContainsString('gaji-rahasia.pdf', $rawBody);

        // Filter unit & aksi bekerja pada level SQL
        $this->withBearer($saTok)->getJson("/api/drive/admin/audit-logs?unit_id={$skw1UnitId}&action=Share")
            ->assertOk()
            ->assertJsonPath('meta.total', 3);

        // Admin Kantor Balai terisolasi ketat pada unit Balai & ditolak query unit lain
        $admLogs = $this->withBearer($admTok)->getJson('/api/drive/admin/audit-logs?per_page=5')->assertOk();
        $this->assertSame(12, (int) $admLogs->json('meta.total'));
        $this->assertCount(5, $admLogs->json('data'));
        foreach ($admLogs->json('data') as $row) {
            $this->assertSame($balaiUnitId, (int) ($row['office_scope'] ?? 0));
        }
        $this->withBearer($admTok)->getJson("/api/drive/admin/audit-logs?unit_id={$skw1UnitId}")->assertForbidden();
        $this->withBearer($usrTok)->getJson('/api/drive/admin/audit-logs')->assertForbidden();
    }

    private function withBearer(string $token): self
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($token);
    }

    /**
     * @return array{0: Employee, 1: User}
     */
    private function makeEmployeeUser(string $nip, Location $loc): array
    {
        $emp = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => "Tester {$nip}",
            'location_id' => $loc->id,
            'satuan_kerja' => $loc->effectiveUnitKerja(),
            'resor' => $loc->derivedResorCode(),
            'is_active' => true,
        ]);

        $usr = User::factory()->create([
            'username' => $nip,
            'name' => "Tester {$nip}",
            'email' => "{$nip}@e2e.bksda.invalid",
            'password' => Hash::make('SecretIamPass123!'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'is_active' => true,
        ]);

        return [$emp, $usr];
    }
}
