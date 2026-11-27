<?php

namespace Tests\Feature;

use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class Stage7SuratTugasCutiConfidentialityTest extends TestCase
{
    use RefreshDatabase;

    private Employee $targetEmployee;
    private EmployeeLeaveRequest $secretLeave;
    private User $superAdmin;
    private User $adminKepegawaian;
    private User $adminSuratTugas;
    private User $approverSuratTugas;
    private User $regularStUser;
    private User $crossModuleBmnAdmin;
    private User $noAccessUser;
    private User $inactiveUser;

    protected function setUp(): void
    {
        parent::setUp();

        $this->targetEmployee = Employee::create([
            'nip' => '199001012015011010',
            'nama_lengkap' => 'Budi Santoso',
            'satuan_kerja' => 'SKW I Berau',
            'is_active' => true,
        ]);

        // Cuti sensitif: 2026-08-05 s/d 2026-08-20 (alasan & nomor pengajuan rahasia)
        $this->secretLeave = EmployeeLeaveRequest::create([
            'employee_id' => $this->targetEmployee->id,
            'nomor_pengajuan' => 'CUTI-RAHASIA-2026-089',
            'tanggal_pengajuan' => '2026-08-01',
            'jenis_cuti' => 'Cuti Alasan Penting',
            'alasan_cuti' => 'Operasi medis keluarga rahasia RSUD',
            'jumlah_hari' => 12,
            'tanggal_mulai' => '2026-08-05',
            'tanggal_selesai' => '2026-08-20',
            'alamat_menjalankan_cuti' => 'Jl. Rahasia Pribadi No. 99 Samarinda',
            'status' => 'DISETUJUI',
        ]);

        $this->superAdmin = $this->makeUser('198001012005011001', 'super_admin', ['kepegawaian', 'surat_tugas'], ['kepegawaian' => 'admin', 'surat_tugas' => 'admin']);
        $this->adminKepegawaian = $this->makeUser('198101012006011002', 'user', ['kepegawaian', 'surat_tugas'], ['kepegawaian' => 'admin', 'surat_tugas' => 'admin']);
        $this->adminSuratTugas = $this->makeUser('198201012007011003', 'user', ['surat_tugas'], ['surat_tugas' => 'admin']);
        $this->approverSuratTugas = $this->makeUser('198301012008011004', 'user', ['surat_tugas'], ['surat_tugas' => 'user'], ['surat_tugas.view', 'surat_tugas.create', 'surat_tugas.approve']);
        $this->regularStUser = $this->makeUser('198401012009011005', 'user', ['surat_tugas'], ['surat_tugas' => 'user'], ['surat_tugas.view', 'surat_tugas.create']);
        $this->crossModuleBmnAdmin = $this->makeUser('198501012010011006', 'user', ['bmn'], ['bmn' => 'admin']);
        $this->noAccessUser = $this->makeUser('198601012011011007', 'user', ['drive'], ['drive' => 'user']);
        $this->inactiveUser = $this->makeUser('198701012012011008', 'user', ['kepegawaian', 'surat_tugas'], ['kepegawaian' => 'admin', 'surat_tugas' => 'admin'], [], false);
    }

    /**
     * @param  list<string>  $accessModules
     * @param  array<string, string>  $moduleRoles
     * @param  list<string>  $permissions
     */
    private function makeUser(string $username, string $role, array $accessModules, array $moduleRoles, array $permissions = [], bool $isActive = true): User
    {
        return User::create([
            'name' => 'User ' . $username,
            'username' => $username,
            'email' => $username . '@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => $role,
            'access_modules' => $accessModules,
            'module_roles' => $moduleRoles,
            'permissions' => $permissions,
            'is_active' => $isActive,
        ]);
    }

    private function stPayload(string $start = '2026-08-10', string $end = '2026-08-25'): array
    {
        return [
            'maksud_tujuan' => 'Patroli pengamanan kawasan hutan konservasi',
            'tanggal_mulai' => $start,
            'tanggal_selesai' => $end,
            'tempat_tujuan' => 'Berau',
            'sumber_dana' => 'dipa',
            'employees' => [
                ['id' => $this->targetEmployee->id, 'peran' => 'Ketua Tim'],
            ],
        ];
    }

    private function actAs(User $user): void
    {
        $this->app['auth']->forgetGuards();
        $this->actingAs($user, 'sanctum');
        $this->actingAs($user);
    }

    private function assertSecretsNotLeaked(string $body): void
    {
        $this->assertStringNotContainsString('Operasi medis keluarga rahasia RSUD', $body);
        $this->assertStringNotContainsString('CUTI-RAHASIA-2026-089', $body);
        $this->assertStringNotContainsString('Cuti Alasan Penting', $body);
        $this->assertStringNotContainsString('2026-08-05', $body);
        $this->assertStringNotContainsString('Jl. Rahasia Pribadi', $body);
    }

    public function test_three_tier_cuti_redaction_across_check_conflicts_and_public_submit(): void
    {
        $checkBody = [
            'tanggal_mulai' => '2026-08-10',
            'tanggal_selesai' => '2026-08-25',
            'employees' => [['id' => $this->targetEmployee->id]],
        ];

        // Tier A: Super Admin & Admin Kepegawaian memperoleh detail lengkap Cuti
        foreach ([$this->superAdmin, $this->adminKepegawaian] as $tierAUser) {
            $this->actAs($tierAUser);
            $res = $this->postJson('/api/surat-tugas/check-conflicts', $checkBody)->assertStatus(200);
            $res->assertJsonPath('has_conflict', true);
            $item = $res->json('conflicts.0');
            $this->assertSame('cuti', $item['type']);
            $this->assertSame($this->secretLeave->id, $item['reference_id']);
            $this->assertSame('CUTI-RAHASIA-2026-089', $item['nomor']);
            $this->assertSame('2026-08-05', $item['tanggal_mulai']);
            $this->assertSame('2026-08-20', $item['tanggal_selesai']);
            $this->assertStringContainsString('Operasi medis keluarga rahasia RSUD', (string) ($item['keterangan'] ?? ''));
        }

        // Tier B: Admin ST & Approver ST tanpa hak Kepegawaian hanya mendapat status minimum & irisan tanggal bentrok
        foreach ([$this->adminSuratTugas, $this->approverSuratTugas] as $tierBUser) {
            $this->actAs($tierBUser);
            $res = $this->postJson('/api/surat-tugas/check-conflicts', $checkBody)->assertStatus(200);
            $res->assertJsonPath('has_conflict', true);
            $item = $res->json('conflicts.0');
            $this->assertSame('cuti', $item['type']);
            $this->assertNull($item['reference_id']);
            $this->assertNull($item['nomor']);
            $this->assertSame('Cuti Aktif', $item['status']);
            $this->assertSame('Cuti Aktif', $item['keterangan']);
            // Irisan 2026-08-10..2026-08-25 & 2026-08-05..2026-08-20 adalah 2026-08-10..2026-08-20 (bukan tanggal awal cuti 2026-08-05)
            $this->assertSame('2026-08-10', $item['tanggal_mulai']);
            $this->assertSame('2026-08-20', $item['tanggal_selesai']);
            $this->assertSecretsNotLeaked((string) $res->getContent());
        }

        // Tier C: User biasa, admin modul lain & user tanpa akses ST hanya memperoleh pesan generik terdeduplikasi
        foreach ([$this->regularStUser, $this->crossModuleBmnAdmin, $this->noAccessUser] as $tierCUser) {
            $this->actAs($tierCUser);
            $res = $this->postJson('/api/surat-tugas/check-conflicts', $checkBody)->assertStatus(200);
            $res->assertJsonPath('has_conflict', true);
            $conflicts = $res->json('conflicts');
            $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $conflicts);
            $this->assertSecretsNotLeaked((string) $res->getContent());
        }

        // User nonaktif diblokir middleware fail-closed (403) tanpa membocorkan detail Cuti
        $this->actAs($this->inactiveUser);
        $inactiveRes = $this->postJson('/api/surat-tugas/check-conflicts', $checkBody)->assertStatus(403);
        $this->assertSecretsNotLeaked((string) $inactiveRes->getContent());

        // Anonymous caller via public check-conflicts & public submit
        auth()->guard('web')->logout();
        $this->app['auth']->forgetGuards();
        $anonCheck = $this->postJson('/api/surat-tugas/check-conflicts', $checkBody)->assertStatus(200);
        $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $anonCheck->json('conflicts'));
        $this->assertSecretsNotLeaked((string) $anonCheck->getContent());

        $anonSubmit = $this->postJson('/api/surat-tugas/submit', $this->stPayload())->assertStatus(422);
        $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $anonSubmit->json('conflicts'));
        $this->assertSecretsNotLeaked((string) $anonSubmit->getContent());
    }

    public function test_confidentiality_enforced_across_store_update_status_approve_restore_and_hermes_cli(): void
    {
        // 1. POST /api/surat-tugas (store) sebagai user ST biasa -> hanya pesan generik
        $this->actAs($this->regularStUser);
        $storeRes = $this->postJson('/api/surat-tugas', $this->stPayload())->assertStatus(422);
        $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $storeRes->json('conflicts'));
        $this->assertSecretsNotLeaked((string) $storeRes->getContent());

        // Buat ST draft tanpa bentrok (September), lalu uji update / updateStatus / approve / restore saat diarahkan ke periode Cuti
        $draftRes = $this->postJson('/api/surat-tugas', array_merge($this->stPayload('2026-09-10', '2026-09-12'), [
            'status' => 'draft',
        ]))->assertStatus(201);
        $letterId = (string) $draftRes->json('data.id');

        // 2. PUT /api/surat-tugas/{id} sebagai user ST biasa -> redacted Tier C
        $updateRes = $this->putJson("/api/surat-tugas/{$letterId}", $this->stPayload())->assertStatus(422);
        $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $updateRes->json('conflicts'));
        $this->assertSecretsNotLeaked((string) $updateRes->getContent());

        // Ubah tanggal DB draft ke periode bentrok & status pending untuk menguji updateStatus, approve, dan restore
        AssignmentLetter::where('id', $letterId)->update([
            'status' => 'pending',
            'tanggal_mulai' => '2026-08-10',
            'tanggal_selesai' => '2026-08-25',
        ]);

        // 3. PUT /api/surat-tugas/{id}/status sebagai Approver ST -> Tier B (overlap only, no alasan/nomor/reference_id)
        $this->actAs($this->approverSuratTugas);
        $statusRes = $this->putJson("/api/surat-tugas/{$letterId}/status", ['status' => 'pending'])->assertStatus(422);
        $this->assertNull($statusRes->json('conflicts.0.reference_id'));
        $this->assertNull($statusRes->json('conflicts.0.nomor'));
        $this->assertSame('2026-08-10', $statusRes->json('conflicts.0.tanggal_mulai'));
        $this->assertSame('2026-08-20', $statusRes->json('conflicts.0.tanggal_selesai'));
        $this->assertSecretsNotLeaked((string) $statusRes->getContent());

        // 4. PUT /api/surat-tugas/{id}/approve sebagai Admin ST -> Tier B
        $this->actAs($this->adminSuratTugas);
        $approveRes = $this->putJson("/api/surat-tugas/{$letterId}/approve", [
            'status' => 'approved',
        ])->assertStatus(422);
        $this->assertNull($approveRes->json('conflicts.0.reference_id'));
        $this->assertSame('Cuti Aktif', $approveRes->json('conflicts.0.status'));
        $this->assertSecretsNotLeaked((string) $approveRes->getContent());

        // 5. POST /api/surat-tugas/{id}/restore sebagai creator biasa -> 422 generik tanpa bocor detail Cuti
        AssignmentLetter::where('id', $letterId)->firstOrFail()->delete();
        $this->actAs($this->regularStUser);
        $restoreRes = $this->postJson("/api/surat-tugas/{$letterId}/restore")->assertStatus(422);
        $this->assertSecretsNotLeaked((string) $restoreRes->getContent());

        // 6. Artisan hermes:st check-conflict berjalan fail-closed tanpa bocoran detail Cuti sensitif
        $exitCode = Artisan::call('hermes:st', [
            'action' => 'check-conflict',
            '--employees' => (string) $this->targetEmployee->id,
            '--start' => '2026-08-10',
            '--end' => '2026-08-25',
        ]);
        $this->assertSame(1, $exitCode);
        $cliOutput = Artisan::output();
        $decoded = json_decode($cliOutput, true);
        $this->assertIsArray($decoded);
        $this->assertTrue((bool) ($decoded['has_conflict'] ?? false));
        $this->assertSame([['message' => 'Pegawai tidak tersedia pada periode yang dipilih.']], $decoded['conflicts']);
        $this->assertSecretsNotLeaked($cliOutput);
    }
}
