<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Asset;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Surat\Models\SuratTemplate;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\SpreadsheetSanitizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class Pass7SecurityAuditTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $username = '198001012005011001'): User
    {
        return User::factory()->create([
            'name' => 'Super Admin Pass7',
            'username' => $username,
            'role' => 'super_admin',
            'is_active' => true,
            'must_change_password' => false,
            'email_verified_at' => now(),
            'access_modules' => ['kepegawaian', 'dereporting', 'bmn', 'surat'],
        ]);
    }

    private function createStaffUser(
        string $username = '199202022020121002',
        array $modules = ['kepegawaian', 'dereporting', 'bmn', 'surat']
    ): User {
        return User::factory()->create([
            'name' => 'Pegawai Biasa',
            'username' => $username,
            'role' => 'pegawai',
            'is_active' => true,
            'must_change_password' => false,
            'email_verified_at' => now(),
            'access_modules' => $modules,
            'module_roles' => array_fill_keys($modules, 'user'),
        ]);
    }

    public function test_ponytail_11_spreadsheet_sanitizer_neutralizes_formula_injection(): void
    {
        $this->assertSame("'=CMD|'/C calc'!A0", SpreadsheetSanitizer::cell("=CMD|'/C calc'!A0"));
        $this->assertSame("'+1+1", SpreadsheetSanitizer::cell('+1+1'));
        $this->assertSame("'-2+3", SpreadsheetSanitizer::cell('-2+3'));
        $this->assertSame("'@SUM(A1)", SpreadsheetSanitizer::cell('@SUM(A1)'));
        $this->assertSame("'\t=1", SpreadsheetSanitizer::cell("\t=1"));
        $this->assertSame("'\r\n=1", SpreadsheetSanitizer::cell("\r\n=1"));
        $this->assertSame("'  =1", SpreadsheetSanitizer::cell('  =1'));
        $this->assertSame('-', SpreadsheetSanitizer::cell(null, '-'));
        $this->assertSame('-', SpreadsheetSanitizer::cell('', '-'));
        $this->assertSame('', SpreadsheetSanitizer::cell('', ''));
        $this->assertSame('Budi Santoso', SpreadsheetSanitizer::cell('Budi Santoso'));

        $this->assertSame(
            ["'=1", 'Aman', null],
            SpreadsheetSanitizer::row(['=1', 'Aman', null])
        );
    }

    public function test_sec_57_employee_select_blocks_guest_nip_oracle_and_escapes_wildcards(): void
    {
        $admin = $this->createSuperAdmin('198101012005011001');

        Employee::create([
            'nip' => '199512122022031077',
            'nama_lengkap' => 'Rina Mahardika',
            'jabatan' => 'Polisi Kehutanan',
            'is_active' => true,
        ]);

        Employee::create([
            'nip' => '199612122022031088',
            'nama_lengkap' => 'Andi Persen 100% Lapangan',
            'jabatan' => 'PEH',
            'is_active' => true,
        ]);

        // Unauthenticated caller searching by exact NIP must not discover employee via NIP oracle
        $guestNipRes = $this->getJson('/api/kepegawaian/employees/select?search=199512122022031077')
            ->assertOk();
        $this->assertCount(0, $guestNipRes->json('data') ?? []);

        // Unauthenticated caller searching by name sees masked NIP only
        $guestNameRes = $this->getJson('/api/kepegawaian/employees/select?search=Rina')
            ->assertOk();
        $this->assertCount(1, $guestNameRes->json('data') ?? []);
        $this->assertSame('1995**********1077', $guestNameRes->json('data.0.nip'));

        // Searching literal '%' must only match literal '%' and not act as SQL wildcard
        $wildcardRes = $this->getJson('/api/kepegawaian/employees/select?search=%25')
            ->assertOk();
        $names = collect($wildcardRes->json('data') ?? [])->pluck('nama_lengkap')->all();
        $this->assertContains('Andi Persen 100% Lapangan', $names);
        $this->assertNotContains('Rina Mahardika', $names);

        // Authenticated user CAN search by NIP
        Sanctum::actingAs($admin, ['*']);
        $adminNipRes = $this->getJson('/api/kepegawaian/employees/select?search=199512122022031077')
            ->assertOk();
        $this->assertCount(1, $adminNipRes->json('data') ?? []);
    }

    public function test_sec_57_trashed_user_nip_and_effective_inactive_lifecycle_enforcement(): void
    {
        $admin = $this->createSuperAdmin('198201012005011002');
        $trashedUser = User::factory()->create([
            'username' => '199001012020121099',
            'role' => 'pegawai',
        ]);
        $trashedUser->delete();

        Sanctum::actingAs($admin, ['*']);
        $beforeStats = $this->getJson('/api/kepegawaian/dashboard-stats')->assertOk()->json('data');

        // Creating employee with soft-deleted user's NIP must be blocked cleanly
        $this->postJson('/api/kepegawaian/employees', [
            'nip' => '199001012020121099',
            'nama_lengkap' => 'Bentrok Soft Delete',
            'is_active' => true,
        ])->assertStatus(422)->assertJsonValidationErrors(['nip']);

        // Scheduled-inactive employee (past effective date) cannot have linked account activated
        $scheduledInactive = Employee::create([
            'nip' => '198801012015011011',
            'nama_lengkap' => 'Pegawai Pensiun Terjadwal',
            'is_active' => true,
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);

        $this->putJson("/api/kepegawaian/employees/{$scheduledInactive->id}/access", [
            'is_active' => true,
            'role' => 'pegawai',
            'access_modules' => ['kepegawaian'],
            'password' => 'SecretPass123!',
        ])->assertStatus(422);

        // NIP change revokes all Sanctum tokens; deactivating employee deactivates user & revokes tokens
        $activeEmp = Employee::create([
            'nip' => '198501012010011001',
            'nama_lengkap' => 'Pegawai Aktif Awal',
            'is_active' => true,
        ]);
        $linkedUser = $this->createStaffUser('198501012010011001');
        $linkedUser->update(['employee_id' => $activeEmp->id]);
        $linkedUser->createToken('device-1');
        $this->assertSame(1, $linkedUser->tokens()->count());

        $this->putJson("/api/kepegawaian/employees/{$activeEmp->id}", [
            'nip' => '198501012010011002',
            'nama_lengkap' => 'Pegawai Aktif Baru',
            'is_active' => true,
        ])->assertOk();

        $linkedUser->refresh();
        $this->assertSame('198501012010011002', $linkedUser->username);
        $this->assertSame(0, $linkedUser->tokens()->count());

        $linkedUser->createToken('device-2');
        $this->assertSame(1, $linkedUser->tokens()->count());

        $this->putJson("/api/kepegawaian/employees/{$activeEmp->id}", [
            'nip' => '198501012010011002',
            'nama_lengkap' => 'Pegawai Aktif Baru',
            'is_active' => false,
            'inactive_reason' => 'pensiun',
        ])->assertOk();

        $linkedUser->refresh();
        $this->assertFalse((bool) $linkedUser->is_active);
        $this->assertSame(0, $linkedUser->tokens()->count());

        // Dashboard stats must exclude effectively inactive employees from active count
        $afterStats = $this->getJson('/api/kepegawaian/dashboard-stats')->assertOk()->json('data');
        $this->assertSame((int) $beforeStats['total_employees'] + 2, (int) $afterStats['total_employees']);
        $this->assertSame((int) $beforeStats['active_employees'], (int) $afterStats['active_employees']);
    }

    public function test_sec_58_form_builder_rbac_csv_sanitization_and_atomic_upload(): void
    {
        Storage::fake('drive');

        $creator = $this->createStaffUser('199103032020011001', ['dereporting']);
        $otherStaff = $this->createStaffUser('199204042020011002', ['dereporting']);
        $admin = $this->createSuperAdmin('198301012005011003');

        $inactiveForm = DynamicForm::create([
            'title' => 'Formulir Rahasia Nonaktif',
            'slug' => 'rahasia-nonaktif',
            'fields' => [
                ['id' => 'f_txt', 'type' => 'text', 'label' => '=CMD|calc', 'required' => false],
            ],
            'is_active' => false,
            'created_by' => $creator->id,
        ]);

        // Other non-admin staff cannot list or view another user's inactive form
        Sanctum::actingAs($otherStaff, ['*']);
        $listIds = collect($this->getJson('/api/dereporting/forms')->assertOk()->json('data'))->pluck('id')->all();
        $this->assertNotContains($inactiveForm->id, $listIds);
        $this->getJson("/api/dereporting/forms/{$inactiveForm->id}")->assertStatus(403);

        // Public view of closed/inactive form hides field schema
        $publicClosed = $this->getJson('/api/dereporting/public-forms/rahasia-nonaktif')
            ->assertOk()
            ->json('data');
        $this->assertTrue((bool) $publicClosed['is_closed']);
        $this->assertSame([], $publicClosed['fields']);

        // Create second active form with multiple fields for update, upload & CSV tests
        $activeForm = DynamicForm::create([
            'title' => 'Formulir Laporan Publik',
            'slug' => 'laporan-publik',
            'fields' => [
                ['id' => 'f_img', 'type' => 'file', 'label' => 'Foto', 'required' => true],
                ['id' => 'f_doc', 'type' => 'file', 'label' => 'Dokumen PDF', 'required' => true],
                ['id' => 'f_gps', 'type' => 'gps_location', 'label' => 'Lokasi', 'required' => false],
                ['id' => 'f_txt', 'type' => 'text', 'label' => '=CatatanHeader', 'required' => false],
                ['id' => 'f_arr', 'type' => 'checkbox', 'label' => 'Pilihan', 'required' => false],
            ],
            'is_active' => true,
            'created_by' => $creator->id,
        ]);

        // Creator updating own form with unchanged slug succeeds (Rule::unique ignore self)
        Sanctum::actingAs($creator, ['*']);
        $this->putJson("/api/dereporting/forms/{$activeForm->id}", [
            'title' => 'Formulir Laporan Publik Rev',
            'slug' => 'laporan-publik',
        ])->assertOk();

        // Spoofed PDF mime + second-field failure must leave ZERO orphan S3 files
        $fakePdf = UploadedFile::fake()->createWithContent('evil.pdf', 'plain text not pdf');
        $validImg = UploadedFile::fake()->image('ok.jpg');

        $this->post('/api/dereporting/public-forms/laporan-publik/submit', [
            'f_img' => $validImg,
            'f_doc' => $fakePdf,
        ])->assertStatus(422);
        $this->assertSame([], Storage::disk('drive')->allFiles());

        // Oversized scalar & array bounds must reject 422
        $validPdf = UploadedFile::fake()->createWithContent('ok.pdf', "%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
        $this->post('/api/dereporting/public-forms/laporan-publik/submit', [
            'f_img' => UploadedFile::fake()->image('ok2.jpg'),
            'f_doc' => $validPdf,
            'f_txt' => str_repeat('A', 5001),
        ])->assertStatus(422);
        $this->assertSame([], Storage::disk('drive')->allFiles());

        $this->post('/api/dereporting/public-forms/laporan-publik/submit', [
            'f_img' => UploadedFile::fake()->image('ok3.jpg'),
            'f_doc' => UploadedFile::fake()->createWithContent('ok3.pdf', "%PDF-1.4\n%%EOF"),
            'f_arr' => array_fill(0, 51, 'opsi'),
        ])->assertStatus(422);
        $this->assertSame([], Storage::disk('drive')->allFiles());

        // Valid public submission with HTML+oversized GPS address_hint & formula payload succeeds and CSV sanitizes it
        $longAddr = '<script>x</script>Jalan ' . str_repeat('Z', 600);
        $this->post('/api/dereporting/public-forms/laporan-publik/submit', [
            'f_img' => UploadedFile::fake()->image('ok4.jpg'),
            'f_doc' => UploadedFile::fake()->createWithContent('ok4.pdf', "%PDF-1.4\n%%EOF"),
            'f_gps' => json_encode(['latitude' => -0.5, 'longitude' => 117.15, 'address_hint' => $longAddr]),
            'f_txt' => '=1+1',
        ])->assertStatus(201);

        $savedResp = DynamicFormResponse::where('form_id', $activeForm->id)->firstOrFail();
        $savedAddr = $savedResp->answers['f_gps']['address_hint'] ?? '';
        $this->assertStringNotContainsString('<script>', $savedAddr);
        $this->assertLessThanOrEqual(500, mb_strlen($savedAddr));

        Sanctum::actingAs($admin, ['*']);
        $csvRes = $this->get("/api/dereporting/forms/{$activeForm->id}/responses/export")
            ->assertOk();
        $csvRes->assertHeader('X-Content-Type-Options', 'nosniff');
        $csvBody = $csvRes->streamedContent();
        $this->assertStringContainsString("'=CatatanHeader", $csvBody);
        $this->assertStringContainsString("'=1+1", $csvBody);

        // shareResponseFolder rejects inactive user / nonexistent unit and deduplicates shares
        $unit = DriveUnit::first() ?? DriveUnit::create([
            'slug' => 'balai-samarinda',
            'name' => 'Balai Samarinda',
            'storage_quota_bytes' => 1024 * 1024 * 1024,
        ]);
        if (! $savedResp->drive_folder_id) {
            $folder = DriveFolder::create([
                'unit_id' => $unit->id,
                'user_id' => $admin->id,
                'name' => 'Test Subfolder',
            ]);
            $savedResp->update(['drive_folder_id' => $folder->id]);
        }

        $inactiveTarget = User::factory()->create(['is_active' => false]);
        $this->postJson("/api/dereporting/forms/responses/{$savedResp->id}/share", [
            'target_type' => 'user',
            'target_id' => $inactiveTarget->id,
            'role' => 'viewer',
        ])->assertStatus(422);

        $this->postJson("/api/dereporting/forms/responses/{$savedResp->id}/share", [
            'target_type' => 'unit',
            'target_id' => 999999,
            'role' => 'viewer',
        ])->assertStatus(422);

        $this->postJson("/api/dereporting/forms/responses/{$savedResp->id}/share", [
            'target_type' => 'user',
            'target_id' => $creator->id,
            'role' => 'viewer',
        ])->assertStatus(201);

        $this->postJson("/api/dereporting/forms/responses/{$savedResp->id}/share", [
            'target_type' => 'user',
            'target_id' => $creator->id,
            'role' => 'editor',
        ])->assertSuccessful();

        $this->assertSame(
            1,
            DriveShare::where('folder_id', $savedResp->fresh()->drive_folder_id)
                ->where('user_id', $creator->id)
                ->count()
        );
        $this->assertSame(
            'editor',
            DriveShare::where('folder_id', $savedResp->fresh()->drive_folder_id)
                ->where('user_id', $creator->id)
                ->value('role')
        );
    }

    public function test_sec_59_dereporting_input_bounds_wildcard_escape_and_inactive_candidates(): void
    {
        Storage::fake('local');

        // StoreEksternalRequest enforces deskripsi max:10000
        $this->postJson('/api/dereporting/eksternals/public', [
            'nama_pelapor' => 'Masyarakat',
            'judul_laporan' => 'Uji Batas',
            'deskripsi' => str_repeat('X', 10001),
            'file' => UploadedFile::fake()->createWithContent('doc.pdf', "%PDF-1.4\n%%EOF"),
        ])->assertStatus(422)->assertJsonValidationErrors(['deskripsi']);

        $admin = $this->createSuperAdmin('198401012005011004');
        $activeEmp = Employee::create([
            'nip' => '199301012020011010',
            'nama_lengkap' => 'Kandidat Aktif Persen%',
            'is_active' => true,
        ]);
        $activeUser = $this->createStaffUser($activeEmp->nip, ['dereporting']);
        $activeUser->update(['name' => 'Kandidat Aktif Persen%']);

        $inactiveEmp = Employee::create([
            'nip' => '199301012020011011',
            'nama_lengkap' => 'Kandidat Nonaktif Terjadwal',
            'is_active' => true,
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);
        $inactiveUser = $this->createStaffUser($inactiveEmp->nip, ['dereporting']);
        $inactiveUser->update(['name' => 'Kandidat Nonaktif Persen%']);

        Sanctum::actingAs($admin, ['*']);

        // StoreInternalRequest rejects >100 recipients and >10000 keterangan chars
        $this->postJson('/api/dereporting/internals', [
            'recipients' => array_fill(0, 101, ['type' => 'user', 'id' => $activeUser->id]),
            'keterangan' => str_repeat('Y', 10001),
        ])->assertStatus(422)->assertJsonValidationErrors(['recipients', 'keterangan']);

        // candidateRecipients excludes effectively inactive employees & escapes '%' wildcard
        $candidates = $this->getJson('/api/dereporting/recipients/candidates?search=%25')
            ->assertOk()
            ->json('data') ?? [];
        $nips = collect($candidates)->pluck('nip')->all();
        $this->assertContains($activeUser->username, $nips);
        $this->assertNotContains($inactiveUser->username, $nips);
        $this->assertNotContains($admin->username, $nips);
    }

    public function test_sec_60_agent_surat_tugas_user_scoping_and_validation(): void
    {
        config(['services.agent.internal_key' => 'agent-secret-test-key']);

        $emp = Employee::create([
            'nip' => '199401012020011005',
            'nama_lengkap' => 'Agent Personil',
            'is_active' => true,
        ]);
        $ownerUser = $this->createStaffUser($emp->nip, ['surat-tugas']);
        $otherCreator = $this->createStaffUser('199402022020011006', ['surat-tugas']);

        $ownDraft = AssignmentLetter::create([
            'maksud_tujuan' => 'Draft Milik Sendiri',
            'tanggal_mulai' => now()->toDateString(),
            'tanggal_selesai' => now()->addDays(2)->toDateString(),
            'tempat_tujuan' => 'Balikpapan',
            'status' => 'draft',
            'created_by' => $ownerUser->id,
        ]);
        $ownDraft->employees()->attach($emp->id);

        $otherDraft = AssignmentLetter::create([
            'maksud_tujuan' => 'Draft Milik Orang Lain',
            'tanggal_mulai' => now()->toDateString(),
            'tanggal_selesai' => now()->addDays(2)->toDateString(),
            'tempat_tujuan' => 'Samarinda',
            'status' => 'draft',
            'created_by' => $otherCreator->id,
        ]);
        $otherDraft->employees()->attach($emp->id);

        $approvedLetter = AssignmentLetter::create([
            'maksud_tujuan' => 'ST Resmi Terbit',
            'tanggal_mulai' => now()->toDateString(),
            'tanggal_selesai' => now()->addDays(2)->toDateString(),
            'tempat_tujuan' => 'Berau',
            'status' => 'approved',
            'created_by' => $otherCreator->id,
        ]);
        $approvedLetter->employees()->attach($emp->id);

        $headers = ['X-Agent-Internal-Key' => 'agent-secret-test-key'];

        $res = $this->withHeaders($headers)
            ->getJson("/api/agent/v1/employees/{$emp->nip}/surat-tugas/active")
            ->assertOk();
        $titles = collect($res->json('data.surat_tugas') ?? [])->pluck('maksud_tujuan')->all();
        $this->assertContains('Draft Milik Sendiri', $titles);
        $this->assertContains('ST Resmi Terbit', $titles);
        $this->assertNotContains('Draft Milik Orang Lain', $titles);

        // Over 50 NIPs rejected 422
        $tooManyNips = array_map(fn (int $i) => '19900101202001' . str_pad((string) $i, 4, '0', STR_PAD_LEFT), range(1, 51));
        $this->withHeaders($headers)
            ->postJson('/api/agent/v1/surat-tugas/draft', [
                'maksud_tujuan' => 'Uji Patroli',
                'tempat_tujuan' => 'Kutai',
                'tanggal_mulai' => now()->addDay()->toDateString(),
                'tanggal_selesai' => now()->addDays(3)->toDateString(),
                'personil_nips' => $tooManyNips,
            ])->assertStatus(422);

        // If linked user is inactive, active ST lookup is denied (404 anti-enumeration)
        $ownerUser->update(['is_active' => false]);
        $this->withHeaders($headers)
            ->getJson("/api/agent/v1/employees/{$emp->nip}/surat-tugas/active")
            ->assertStatus(404);
    }

    public function test_sec_61_sec_62_audit_log_redaction_bmn_bounds_and_inactive_surat_template(): void
    {
        $admin = $this->createSuperAdmin('198501012005011005');
        $staff = $this->createStaffUser('199505052020011005', ['surat']);

        // SEC-61: 2FA confirmation codes & recovery codes must be redacted in audit logs
        Sanctum::actingAs($admin, ['*']);
        $this->postJson('/api/me/2fa/confirm', [
            'code' => '654321',
            'recovery_code' => 'ZXCV-9876',
        ]);

        $audit = AuditLog::latest('id')->first();
        $this->assertNotNull($audit);
        $this->assertSame('[redacted]', $audit->payload['code'] ?? null);
        $this->assertSame('[redacted]', $audit->payload['recovery_code'] ?? null);

        // SEC-62: BMN toggle-selection rejects > 500 IDs
        $this->postJson('/api/bmn/import-review/toggle-selection', [
            'ids' => array_map(fn () => (string) Str::uuid(), range(1, 501)),
            'selected' => true,
        ])->assertStatus(422)->assertJsonValidationErrors(['ids']);

        // SEC-62: StoreAssetMaintenanceRequest rejects javascript: and protocol-relative // URLs
        $asset = Asset::create([
            'kode_barang' => '3.01.01.01.001',
            'nup' => '1',
            'nama_barang' => 'Kendaraan Patroli',
        ]);

        $this->postJson("/api/bmn/assets/{$asset->id}/maintenances", [
            'tanggal_service' => now()->toDateString(),
            'biaya' => 500000,
            'deskripsi' => 'Servis berkala',
            'bukti_nota_url' => 'javascript:alert(1)',
        ])->assertStatus(422)->assertJsonValidationErrors(['bukti_nota_url']);

        $this->postJson("/api/bmn/assets/{$asset->id}/maintenances", [
            'tanggal_service' => now()->toDateString(),
            'biaya' => 500000,
            'deskripsi' => 'Servis berkala',
            'bukti_nota_url' => '//evil.example/nota.pdf',
        ])->assertStatus(422)->assertJsonValidationErrors(['bukti_nota_url']);

        // SEC-62: SuratTemplateController::show hides inactive templates from non-super_admin
        $inactiveTemplate = SuratTemplate::create([
            'key' => 'template-nonaktif-pass7',
            'nama' => 'Template Nonaktif',
            'is_active' => false,
        ]);

        Sanctum::actingAs($staff, ['*']);
        $this->getJson("/api/surat/templates/{$inactiveTemplate->id}")->assertStatus(404);

        Sanctum::actingAs($admin, ['*']);
        $this->getJson("/api/surat/templates/{$inactiveTemplate->id}")->assertOk();
    }
}
