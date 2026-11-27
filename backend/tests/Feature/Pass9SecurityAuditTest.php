<?php

namespace Tests\Feature;

use App\Models\User;
use App\Modules\Bmn\Models\Asset;
use App\Modules\Bmn\Models\AssetLoan;
use App\Modules\Bmn\Models\HandoverAgreement;
use App\Modules\CMS\Models\Informasi;
use App\Modules\CMS\Models\Website;
use App\Modules\Inventory\Models\Category as InventoryCategory;
use App\Modules\Inventory\Models\Item as InventoryItem;
use App\Modules\Inventory\Models\Office as InventoryOffice;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class Pass9SecurityAuditTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $username = '198001012005011009'): User
    {
        return User::factory()->create([
            'name' => 'Super Admin Pass9',
            'username' => $username,
            'role' => 'super_admin',
            'is_active' => true,
            'must_change_password' => false,
            'email_verified_at' => now(),
            'access_modules' => ['bmn', 'keuangan', 'kepegawaian', 'surat', 'surat_tugas', 'cms', 'inventory'],
        ]);
    }

    public function test_sec_69_cors_and_sanctum_restrict_dev_and_plaintext_origins_in_production(): void
    {
        $keys = ['APP_ENV', 'CORS_ALLOWED_ORIGINS', 'SANCTUM_STATEFUL_DOMAINS'];
        $snapshot = [];
        foreach ($keys as $key) {
            $snapshot[$key] = [
                'env' => $_ENV[$key] ?? null,
                'server' => $_SERVER[$key] ?? null,
                'putenv' => getenv($key),
            ];
        }

        try {
            $_ENV['APP_ENV'] = 'production';
            $_SERVER['APP_ENV'] = 'production';
            putenv('APP_ENV=production');

            foreach (['CORS_ALLOWED_ORIGINS', 'SANCTUM_STATEFUL_DOMAINS'] as $clearKey) {
                unset($_ENV[$clearKey], $_SERVER[$clearKey]);
                putenv($clearKey);
            }

            $cors = require base_path('config/cors.php');
            $sanctum = require base_path('config/sanctum.php');

            $this->assertNotContains('http://localhost:3000', $cors['allowed_origins']);
            $this->assertNotContains('http://127.0.0.1:3000', $cors['allowed_origins']);
            $this->assertContains('https://bksdakaltim.web.id', $cors['allowed_origins']);
            $this->assertNotContains('https://bksdakaltim.net', $cors['allowed_origins']);

            $prodPattern = $cors['allowed_origins_patterns'][0] ?? '';
            $this->assertSame('#^https://(api\.)?bksdakaltim\.web\.id$#', $prodPattern);
            $this->assertSame(1, preg_match($prodPattern, 'https://bksdakaltim.web.id'));
            $this->assertSame(1, preg_match($prodPattern, 'https://api.bksdakaltim.web.id'));
            $this->assertSame(0, preg_match($prodPattern, 'https://bksdakaltim.net'));
            $this->assertSame(0, preg_match($prodPattern, 'http://bksdakaltim.web.id'));
            $this->assertSame(0, preg_match($prodPattern, 'https://bksdakaltim.web.id:8443'));

            $this->assertNotContains('localhost', $sanctum['stateful']);
            $this->assertNotContains('127.0.0.1', $sanctum['stateful']);
            $this->assertContains('bksdakaltim.web.id', $sanctum['stateful']);
            $this->assertNotContains('bksdakaltim.net', $sanctum['stateful']);
        } finally {
            foreach ($snapshot as $key => $prev) {
                if ($prev['env'] !== null) {
                    $_ENV[$key] = $prev['env'];
                } else {
                    unset($_ENV[$key]);
                }
                if ($prev['server'] !== null) {
                    $_SERVER[$key] = $prev['server'];
                } else {
                    unset($_SERVER[$key]);
                }
                if ($prev['putenv'] !== false) {
                    putenv("{$key}={$prev['putenv']}");
                } else {
                    putenv($key);
                }
            }
        }
    }

    public function test_sec_70_cms_admin_requires_cms_admin_on_reads_guards_uuids_and_keeps_website_show_readonly(): void
    {
        $cmsRegularUser = User::factory()->create([
            'name' => 'CMS Viewer Biasa',
            'username' => '199401012020011009',
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['cms'],
            'module_roles' => ['cms' => 'user'],
        ]);

        Sanctum::actingAs($cmsRegularUser, ['*']);
        $this->getJson('/api/cms/admin/informasi')->assertStatus(403);
        $this->getJson('/api/cms/admin/buku')->assertStatus(403);
        $this->getJson('/api/cms/admin/regulasi')->assertStatus(403);
        $this->getJson('/api/cms/admin/website')->assertStatus(403);
        $this->getJson('/api/cms/admin/links')->assertStatus(403);
        $this->getJson('/api/cms/admin/links/' . Str::uuid())->assertStatus(403);

        $superAdmin = $this->createSuperAdmin('198101012005011009');
        Sanctum::actingAs($superAdmin, ['*']);

        // Website::show() must remain read-only on GET (must not insert row)
        $this->assertSame(0, Website::count());
        $this->getJson('/api/cms/admin/website')
            ->assertOk()
            ->assertJsonPath('data.nama_instansi', 'BKSDA');
        $this->assertSame(0, Website::count());

        // Invalid UUID must return 404 (not SQL 500)
        $this->getJson('/api/cms/admin/links/not-a-uuid')->assertStatus(404);
        $this->patchJson('/api/cms/admin/informasi/not-a-uuid/toggle-publish')->assertStatus(404);
        $this->patchJson('/api/cms/admin/pesan/not-a-uuid/read')->assertStatus(404);

        // Non-UUID category_id, array search[], and non-int tahun must not throw 500
        Informasi::create([
            'judul' => 'Berita Aman Pass9',
            'slug' => 'berita-aman-pass9-' . Str::random(6),
            'konten' => '<p>Aman</p>',
            'is_published' => true,
            'published_at' => now(),
        ]);

        $this->getJson('/api/cms/admin/informasi?category_id=bad&search[]=x')->assertOk();
        $this->getJson('/api/cms/public/regulasi?tahun=abc')->assertOk();
        $this->getJson('/api/cms/public/informasi?search[]=x&category_slug[]=y')->assertOk();
    }

    public function test_sec_71_surat_tugas_enforces_employee_cap_validated_snapshot_like_escape_and_download_headers(): void
    {
        Storage::fake('local');

        $superAdmin = $this->createSuperAdmin('198201012005011009');
        $emp = Employee::create([
            'nip' => $superAdmin->username,
            'nama_lengkap' => 'Pelaksana Pass9',
            'is_active' => true,
        ]);

        $tooManyEmployees = array_map(fn () => ['id' => $emp->id], range(1, 51));
        $this->postJson('/api/surat-tugas/submit', [
            'maksud_tujuan' => 'Kegiatan Patroli Lapangan',
            'tanggal_mulai' => '2026-12-01',
            'tanggal_selesai' => '2026-12-02',
            'sumber_dana' => 'dipa',
            'employees' => $tooManyEmployees,
        ])->assertStatus(422)->assertJsonValidationErrors(['employees']);

        Sanctum::actingAs($superAdmin, ['*']);

        // Store validated ST with unvalidated nested key inside template_snapshot
        $createRes = $this->postJson('/api/surat-tugas', [
            'maksud_tujuan' => 'Patroli 100% Lapangan',
            'tempat_tujuan' => 'KSA Teluk Adang',
            'tanggal_mulai' => '2026-12-05',
            'tanggal_selesai' => '2026-12-06',
            'sumber_dana' => 'dipa',
            'status' => 'pending',
            'employees' => [['id' => $emp->id]],
            'template_snapshot' => [
                'name' => 'Snapshot Resmi',
                'arbitrary_evil_key' => 'should_not_persist',
            ],
        ])->assertStatus(201);

        $letterId = $createRes->json('data.id');
        $letter = AssignmentLetter::findOrFail($letterId);
        $this->assertArrayNotHasKey('arbitrary_evil_key', $letter->template_snapshot ?? []);

        AssignmentLetter::create([
            'maksud_tujuan' => 'Tugas Rutin Kantor',
            'tempat_tujuan' => 'Samarinda',
            'tanggal_mulai' => '2026-12-10',
            'tanggal_selesai' => '2026-12-11',
            'sumber_dana' => 'dipa',
            'status' => 'pending',
            'created_by' => $superAdmin->id,
        ]);

        // Approve cap on employee_ids (>50)
        $this->putJson("/api/surat-tugas/{$letter->id}/approve", [
            'status' => 'pending',
            'employee_ids' => array_fill(0, 51, $emp->id),
        ])->assertStatus(422)->assertJsonValidationErrors(['employee_ids']);

        // Wildcard '%' search escaped and array query param does not 500
        $myRes = $this->getJson('/api/surat-tugas/my?search=%25')->assertOk();
        $titles = collect($myRes->json('data') ?? [])->pluck('maksud_tujuan')->all();
        $this->assertContains('Patroli 100% Lapangan', $titles);
        $this->assertNotContains('Tugas Rutin Kantor', $titles);

        $this->getJson('/api/surat-tugas?sumber_dana[]=dipa')->assertOk();

        // Fallback text download includes private no-store/no-referrer/nosniff headers
        $txtDl = $this->get("/api/surat-tugas/my/{$letter->id}/download")->assertStatus(200);
        $this->assertSame('nosniff', $txtDl->headers->get('X-Content-Type-Options'));
        $this->assertSame('no-referrer', $txtDl->headers->get('Referrer-Policy'));
        $this->assertStringContainsString('no-store', (string) $txtDl->headers->get('Cache-Control'));

        // Stored PDF download also includes private no-store/no-referrer/nosniff headers
        Storage::disk('local')->put('surat-tugas/sample.pdf', '%PDF-1.4 dummy');
        $letter->update(['file_surat_path' => 'surat-tugas/sample.pdf']);
        $pdfDl = $this->get("/api/surat-tugas/my/{$letter->id}/download?download=1")->assertStatus(200);
        $this->assertSame('nosniff', $pdfDl->headers->get('X-Content-Type-Options'));
        $this->assertSame('no-referrer', $pdfDl->headers->get('Referrer-Policy'));
        $this->assertStringContainsString('no-store', (string) $pdfDl->headers->get('Cache-Control'));
    }

    public function test_sec_72_profile_blocks_whatsapp_phone_collision_case_insensitive_email_and_login_array_username(): void
    {
        $empA = Employee::create([
            'nip' => '199101012020011001',
            'nama_lengkap' => 'Pegawai Pemilik Nomor',
            'telepon' => '081234567890',
            'is_active' => true,
        ]);
        Employee::create([
            'nip' => '199101012020011002',
            'nama_lengkap' => 'Pegawai Peminta Ubah',
            'is_active' => true,
        ]);

        $userB = User::factory()->create([
            'name' => 'Pegawai Peminta Ubah',
            'username' => '199101012020011002',
            'email' => 'userb@gmail.com',
            'password' => bcrypt('Secret123!'),
            'role' => 'user',
            'is_active' => true,
        ]);
        User::factory()->create([
            'name' => 'User C',
            'username' => '199101012020011003',
            'email' => 'userc@gmail.com',
            'role' => 'user',
            'is_active' => true,
        ]);

        Sanctum::actingAs($userB, ['*']);

        // Canonical E.164 collision against active Employee A blocked with 422
        $this->postJson('/api/me/update-profile', [
            'phone' => '+62 812-3456-7890',
        ])->assertStatus(422)->assertJsonValidationErrors(['phone']);

        // Uppercase email colliding with existing user blocked cleanly with 422 (not DB unique 500)
        $this->postJson('/api/me/update-profile', [
            'email' => 'USERC@GMAIL.COM',
            'current_password' => 'Secret123!',
        ])->assertStatus(422)->assertJsonValidationErrors(['email']);

        // Inactive Employee A no longer reserves the number
        $empA->update(['is_active' => false]);
        $this->postJson('/api/me/update-profile', [
            'phone' => '+6281234567890',
        ])->assertOk();

        // Array username on /api/login must return 422 instead of TypeError 500
        $this->postJson('/api/login', [
            'username' => ['array_payload'],
            'password' => 'Secret123!',
        ])->assertStatus(422)->assertJsonValidationErrors(['username']);
    }

    public function test_sec_73_bmn_geotag_ssrf_bypasses_loan_bounds_and_inventory_error_masking(): void
    {
        Config::set('app.debug', false);

        $superAdmin = $this->createSuperAdmin('198301012005011009');
        $emp = Employee::create([
            'nip' => '199501012020011099',
            'nama_lengkap' => 'Pegawai BMN Inv',
            'is_active' => true,
        ]);
        $asset = Asset::create([
            'kode_barang' => '3010101099',
            'nup' => '99',
            'nama_barang' => 'Aset Geotag Test',
            'kondisi' => 'Baik',
        ]);

        Sanctum::actingAs($superAdmin, ['*']);

        foreach ([
            'http://2130706433/secret.jpg',
            'http://0x7f000001/secret.jpg',
            'http://localhost./secret.jpg',
            'http://[::ffff:127.0.0.1]/secret.jpg',
            'http://user:pass@example.com/secret.jpg',
        ] as $ssrfUrl) {
            $this->postJson("/api/bmn/assets/{$asset->id}/geotag", [
                'url' => $ssrfUrl,
            ])->assertStatus(422);
        }

        // Loan bulk asset_ids max:500
        $tooManyAssets = array_map(fn () => (string) Str::uuid(), range(1, 501));
        $this->postJson('/api/bmn/loans', [
            'asset_ids' => $tooManyAssets,
            'borrower_employee_id' => $emp->id,
            'loan_date' => '2026-11-22',
        ])->assertStatus(422)->assertJsonValidationErrors(['asset_ids']);

        // Missing loan returns 404 (not 400)
        $this->putJson('/api/bmn/loans/' . Str::uuid(), [
            'purpose' => 'Test Update Missing',
        ])->assertStatus(404);

        // Literal '%' search escaped in loans and document histories; array filter safe on assets
        $otherAsset = Asset::create([
            'kode_barang' => '3010101098',
            'nup' => '98',
            'nama_barang' => 'Lemari Biasa',
            'kondisi' => 'Baik',
        ]);
        AssetLoan::create([
            'asset_id' => $asset->id,
            'employee_id' => $emp->id,
            'tanggal_pinjam' => '2026-11-20',
            'purpose' => 'Survei 100% Lapangan',
            'status' => 'dipinjam',
        ]);
        AssetLoan::create([
            'asset_id' => $otherAsset->id,
            'employee_id' => $emp->id,
            'tanggal_pinjam' => '2026-11-20',
            'purpose' => 'Peminjaman Biasa',
            'status' => 'dipinjam',
        ]);

        $loanRes = $this->getJson('/api/bmn/loans?search=%25')->assertOk();
        $purposes = collect($loanRes->json('data') ?? [])->pluck('purpose')->all();
        $this->assertSame(['Survei 100% Lapangan'], $purposes);

        $this->getJson('/api/bmn/assets?search[]=bad')->assertOk();

        HandoverAgreement::create([
            'variant' => 'general_goods',
            'first_party_employee_id' => $emp->id,
            'second_party_employee_id' => $emp->id,
            'generated_by' => $superAdmin->id,
            'title' => 'Berita Acara Serah Terima Khusus',
            'number' => 'BAST/100%/01',
            'status' => 'draft',
            'document_date' => '2026-11-22',
            'first_party_snapshot' => ['name' => 'Pihak 1'],
            'second_party_snapshot' => ['name' => 'Pihak 2'],
            'items_snapshot' => [],
        ]);
        HandoverAgreement::create([
            'variant' => 'general_goods',
            'first_party_employee_id' => $emp->id,
            'second_party_employee_id' => $emp->id,
            'generated_by' => $superAdmin->id,
            'title' => 'Berita Acara Rutin',
            'number' => 'BAST/BIASA/02',
            'status' => 'draft',
            'document_date' => '2026-11-22',
            'first_party_snapshot' => ['name' => 'Pihak 1'],
            'second_party_snapshot' => ['name' => 'Pihak 2'],
            'items_snapshot' => [],
        ]);

        $histRes = $this->getJson('/api/bmn/document-histories?search=%25')->assertOk();
        $numbers = collect($histRes->json('data') ?? [])->pluck('number')->all();
        $this->assertSame(['BAST/100%/01'], $numbers);

        // Inventory stockOut domain exception returns clean 400
        $cat = InventoryCategory::create(['nama_kategori' => 'ATK']);
        $office = InventoryOffice::create(['nama_kantor' => 'Gudang Samarinda']);
        $item = InventoryItem::create([
            'category_id' => $cat->id,
            'kode_barang' => 'ATK-01',
            'nama_barang' => 'Kertas A4',
            'satuan' => 'Rim',
            'min_stock' => 5,
        ]);

        $this->postJson('/api/inventory/stock/out', [
            'office_id' => $office->id,
            'item_id' => $item->id,
            'employee_id' => $emp->id,
            'quantity' => 1,
        ])->assertStatus(400)->assertJsonPath('message', 'Barang tidak ditemukan di Kantor/Penyimpanan yang dipilih.');
    }
}
