<?php

namespace Tests\Feature;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Asset;
use App\Modules\Bmn\Models\Location;
use App\Modules\Bmn\Models\Tag;
use App\Modules\CMS\Models\Informasi;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Keuangan\Models\Spj;
use App\Modules\Keuangan\Services\Concerns\FormatsSpjExcel;
use App\Modules\Surat\Models\SuratKeluar;
use App\Modules\Surat\Models\SuratMasuk;
use App\Support\Security\LikePattern;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class Pass8SecurityAuditTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $username = '198001012005011001'): User
    {
        return User::factory()->create([
            'name' => 'Super Admin Pass8',
            'username' => $username,
            'role' => 'super_admin',
            'is_active' => true,
            'must_change_password' => false,
            'email_verified_at' => now(),
            'access_modules' => ['bmn', 'keuangan', 'kepegawaian', 'surat', 'cms'],
        ]);
    }

    public function test_ponytail_like_pattern_and_formats_spj_excel_helpers(): void
    {
        $this->assertSame('%a!%b!_c!!d%', LikePattern::contains('  a%b_c!d  '));
        $this->assertSame('%abc%', LikePattern::contains('abcdef', 3));

        $helper = new class
        {
            use FormatsSpjExcel;

            public function sanitize(array $data): array
            {
                $this->sanitizeSpjPayload($data);

                return $data;
            }

            public function indo(?string $date): string
            {
                return $this->formatIndoDate($date);
            }

            public function nip(?string $nip, bool $quoteShort = false): string
            {
                return $this->cleanNip($nip, $quoteShort);
            }
        };

        $sanitized = $helper->sanitize([
            'nama' => "=CMD|'/C calc'!A0",
            'dash' => '-',
            'nested' => ['formula' => '@SUM(1+1)', 'safe' => 'Normal'],
        ]);

        $this->assertSame("'=CMD|'/C calc'!A0", $sanitized['nama']);
        $this->assertSame('-', $sanitized['dash']);
        $this->assertSame("'@SUM(1+1)", $sanitized['nested']['formula']);
        $this->assertSame('Normal', $sanitized['nested']['safe']);

        $this->assertSame('10 Juli 2026', $helper->indo('2026-07-10'));
        $this->assertSame('', $helper->indo(null));
        $this->assertSame('19900101 202012 1 001', $helper->nip('199001012020121001'));
        $this->assertSame("'12345", $helper->nip('12345', true));
        $this->assertSame('12345', $helper->nip('12345', false));
    }

    public function test_sec_63_locations_require_super_admin_block_cycles_and_use_effective_active_count(): void
    {
        $superAdmin = $this->createSuperAdmin('198101012005011001');
        $bmnAdmin = User::factory()->create([
            'name' => 'Admin BMN Biasa',
            'username' => '198201012008011002',
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['bmn'],
            'module_roles' => ['bmn' => 'admin'],
        ]);

        $locA = Location::create(['unit_kerja' => 'Balai KSDA', 'name' => 'Lokasi A']);
        $locB = Location::create(['unit_kerja' => 'Balai KSDA', 'name' => 'Lokasi B', 'parent_id' => $locA->id]);
        $locC = Location::create(['unit_kerja' => 'Balai KSDA', 'name' => 'Lokasi C', 'parent_id' => $locB->id]);

        // Non-super_admin cannot mutate locations via legacy or module endpoints
        Sanctum::actingAs($bmnAdmin, ['*']);
        $this->postJson('/api/locations', ['unit_kerja' => 'Balai KSDA', 'name' => 'Baru'])->assertStatus(403);
        $this->putJson("/api/locations/{$locA->id}", ['unit_kerja' => 'Balai KSDA', 'name' => 'Ubah'])->assertStatus(403);
        $this->deleteJson("/api/locations/{$locC->id}")->assertStatus(403);
        $this->postJson('/api/bmn/locations', ['unit_kerja' => 'Balai KSDA', 'name' => 'Baru BMN'])->assertStatus(403);

        // Multi-hop ancestor cycle A -> B -> C -> A rejected with 422
        Sanctum::actingAs($superAdmin, ['*']);
        $this->putJson("/api/locations/{$locA->id}", [
            'unit_kerja' => 'Balai KSDA',
            'name' => 'Lokasi A',
            'parent_id' => $locC->id,
        ])->assertStatus(422);

        // active_employees_count must exclude scheduled-inactive employee with past effective date
        Employee::create([
            'nip' => '199101012020011011',
            'nama_lengkap' => 'Pegawai Aktif Benar',
            'location_id' => $locA->id,
            'is_active' => true,
        ]);
        Employee::create([
            'nip' => '199101012020011012',
            'nama_lengkap' => 'Pegawai Pensiun Efektif Kemarin',
            'location_id' => $locA->id,
            'is_active' => true,
            'inactive_reason' => 'pensiun',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);

        $res = $this->getJson('/api/locations')->assertOk();
        $rowA = collect($res->json('data'))->firstWhere('id', $locA->id);
        $this->assertNotNull($rowA);
        $this->assertSame(1, (int) $rowA['active_employees_count']);
    }

    public function test_sec_64_drive_lifecycle_wildcard_escape_upload_limits_and_safe_download(): void
    {
        Storage::fake('drive');
        Storage::fake('drive_signer');

        $owner = User::factory()->create([
            'name' => 'Owner Drive',
            'username' => '199301012020011001',
            'email' => 'owner.pass8@bksda.local',
            'role' => 'user',
            'is_active' => true,
        ]);

        $inactiveEmp = Employee::create([
            'nip' => '199301012020011099',
            'nama_lengkap' => 'Target Tidak Aktif',
            'is_active' => true,
            'inactive_reason' => 'mutasi',
            'inactive_effective_date' => now()->subDay()->toDateString(),
        ]);
        $inactiveTarget = User::factory()->create([
            'name' => 'Target User Nonaktif',
            'username' => $inactiveEmp->nip,
            'email' => 'target.nonaktif@bksda.local',
            'role' => 'user',
            'is_active' => true,
        ]);

        $activeTarget = User::factory()->create([
            'name' => 'Kandidat 100% Aktif',
            'username' => '199301012020011055',
            'email' => 'kandidat.persen@bksda.local',
            'role' => 'user',
            'is_active' => true,
        ]);

        $folder = DriveFolder::create([
            'user_id' => $owner->id,
            'name' => 'Folder Utama',
        ]);
        $file = DriveFile::create([
            'user_id' => $owner->id,
            'folder_id' => $folder->id,
            'name' => 'Diskon 100% Promo.pdf',
            's3_key' => "my/{$owner->id}/promo.pdf",
            'size_bytes' => 1024,
            'mime_type' => 'application/pdf',
        ]);
        DriveFile::create([
            'user_id' => $owner->id,
            'name' => 'Laporan Tahunan Biasa.pdf',
            's3_key' => "my/{$owner->id}/laporan.pdf",
            'size_bytes' => 1024,
            'mime_type' => 'application/pdf',
        ]);

        Sanctum::actingAs($owner, ['*']);

        // Effectively-inactive target rejected on transferOwnership and createShare
        $this->postJson("/api/drive/folder/{$folder->id}/transfer-ownership", [
            'target_user_id' => $inactiveTarget->id,
        ])->assertStatus(422);

        $this->postJson("/api/drive/files/{$file->id}/shares", [
            'share_type' => 'internal',
            'target_type' => 'user',
            'target_id' => $inactiveTarget->id,
            'role' => 'viewer',
        ])->assertStatus(422);

        // Upload init enforces max 5 GiB size cap
        $this->postJson('/api/drive/upload/init', [
            'name' => 'huge.bin',
            'mime' => 'application/octet-stream',
            'size' => 5368709121,
        ])->assertStatus(422)->assertJsonValidationErrors(['size']);

        // Literal '%' search must not match unrelated files or users
        $indexRes = $this->getJson('/api/drive?search=%25')->assertOk();
        $fileNames = collect($indexRes->json('files') ?? $indexRes->json('data.files') ?? [])->pluck('name')->all();
        $this->assertContains('Diskon 100% Promo.pdf', $fileNames);
        $this->assertNotContains('Laporan Tahunan Biasa.pdf', $fileNames);

        $candRes = $this->getJson('/api/drive/shares/candidates?search=%25')->assertOk();
        $candEmails = collect($candRes->json('data') ?? [])->pluck('email')->all();
        $this->assertSame([$activeTarget->email], $candEmails);

        // Restoring child folder/file under trashed restricted ancestor is blocked
        $restrictedParent = DriveFolder::create([
            'user_id' => $owner->id,
            'name' => 'Folder Terbatas',
            'is_restricted' => true,
        ]);
        $childFolder = DriveFolder::create([
            'user_id' => $owner->id,
            'parent_id' => $restrictedParent->id,
            'name' => 'Subfolder Terbatas',
        ]);
        $childFile = DriveFile::create([
            'user_id' => $owner->id,
            'folder_id' => $restrictedParent->id,
            'name' => 'Rahasia.txt',
            's3_key' => "my/{$owner->id}/rahasia.txt",
            'size_bytes' => 128,
            'mime_type' => 'text/plain',
        ]);
        $childFile->delete();
        $childFolder->delete();
        $restrictedParent->delete();

        $this->postJson("/api/drive/folder/{$childFolder->id}/restore")->assertStatus(422);
        $this->postJson("/api/drive/file/{$childFile->id}/restore")->assertStatus(422);

        // Public share download neutralizes active SVG/HTML MIME to application/octet-stream
        $svgFile = DriveFile::create([
            'user_id' => $owner->id,
            'name' => 'badge.svg',
            's3_key' => "my/{$owner->id}/badge.svg",
            'size_bytes' => 64,
            'mime_type' => 'image/svg+xml',
        ]);
        Storage::disk('drive')->put($svgFile->s3_key, '<svg><script>alert(1)</script></svg>');
        $share = DriveShare::create([
            'file_id' => $svgFile->id,
            'share_type' => 'public',
            'token' => Str::random(32),
            'created_by' => $owner->id,
        ]);

        $capturedOptions = [];
        Storage::disk('drive_signer')->buildTemporaryUrlsUsing(
            function (string $path, \DateTimeInterface $expiration, array $options) use (&$capturedOptions): string {
                $capturedOptions = $options;

                return 'https://signed.example/download/' . ltrim($path, '/');
            }
        );

        $dlRes = $this->postJson("/api/drive/s/{$share->token}/download");
        $dlRes->assertStatus(200)
            ->assertJsonStructure(['url', 'file_name', 'size_bytes']);
        $this->assertSame('application/octet-stream', $capturedOptions['ResponseContentType'] ?? null);
        $this->assertStringStartsWith('attachment;', (string) ($capturedOptions['ResponseContentDisposition'] ?? ''));
    }

    public function test_sec_66_bmn_bulk_bounds_like_escape_and_error_handling(): void
    {
        $superAdmin = $this->createSuperAdmin('198301012005011003');
        Sanctum::actingAs($superAdmin, ['*']);

        $tooManyIds = array_map(fn ($i) => (string) Str::uuid(), range(1, 501));

        $this->postJson('/api/bmn/assets/bulk-dispose', [
            'ids' => $tooManyIds,
        ])->assertStatus(422)->assertJsonValidationErrors(['ids']);

        $tag = Tag::create(['name' => 'prioritas', 'label' => 'Prioritas', 'color' => '#ff0000']);
        $this->postJson('/api/bmn/tags/bulk-assign', [
            'tag_id' => $tag->id,
            'asset_ids' => $tooManyIds,
        ])->assertStatus(422)->assertJsonValidationErrors(['asset_ids']);

        Asset::create([
            'kode_barang' => '3010101001',
            'nup' => '1',
            'nama_barang' => 'Laptop 100% Ready',
            'kondisi' => 'Baik',
        ]);
        Asset::create([
            'kode_barang' => '3010101002',
            'nup' => '2',
            'nama_barang' => 'Meja Kayu Biasa',
            'kondisi' => 'Baik',
        ]);

        $names = Asset::query()->applyCatalogFilters(['search' => '%'])->pluck('nama_barang')->all();
        $this->assertSame(['Laptop 100% Ready'], $names);

        // Missing asset returns 404 instead of 400 and does not leak raw internals
        Config::set('app.debug', false);
        $missingId = (string) Str::uuid();
        $this->putJson("/api/bmn/assets/{$missingId}", [
            'nama_barang' => 'Update Hilang',
        ])->assertStatus(404);
    }

    public function test_sec_67_keuangan_spj_and_visum_bounds_and_wildcard_escape(): void
    {
        $superAdmin = $this->createSuperAdmin('198401012005011004');
        Sanctum::actingAs($superAdmin, ['*']);

        $tooManyRecipients = array_map(fn ($i) => [
            'id' => "emp-{$i}",
            'name' => "Pegawai {$i}",
            'amount' => 10000,
        ], range(1, 501));

        $this->postJson('/api/keuangan/spj', [
            'nama_kegiatan' => 'Kegiatan Besar',
            'tipe_anggaran' => 'FOLU',
            'recipients' => $tooManyRecipients,
        ])->assertStatus(422)->assertJsonValidationErrors(['recipients']);

        $this->postJson('/api/keuangan/spj', [
            'nama_kegiatan' => 'Kegiatan Negatif',
            'tipe_anggaran' => 'FOLU',
            'total_anggaran' => -5000,
        ])->assertStatus(422)->assertJsonValidationErrors(['total_anggaran']);

        Spj::create([
            'nomor_spj' => 'SPJ-001',
            'tipe_anggaran' => 'FOLU',
            'nama_kegiatan' => 'SPJ 100% Lapangan',
            'status' => 'Draft',
            'total_anggaran' => 100000,
            'employee_count' => 1,
            'created_by_user_id' => $superAdmin->id,
        ]);
        Spj::create([
            'nomor_spj' => 'SPJ-002',
            'tipe_anggaran' => 'FOLU',
            'nama_kegiatan' => 'SPJ Rutin Kantor',
            'status' => 'Draft',
            'total_anggaran' => 100000,
            'employee_count' => 1,
            'created_by_user_id' => $superAdmin->id,
        ]);

        $searchRes = $this->getJson('/api/keuangan/spj?search=%25')->assertOk();
        $spjTitles = collect($searchRes->json('data.data') ?? $searchRes->json('data') ?? [])->pluck('nama_kegiatan')->all();
        $this->assertContains('SPJ 100% Lapangan', $spjTitles);
        $this->assertNotContains('SPJ Rutin Kantor', $spjTitles);

        // Visum template rejects > 128 KB JSON payload
        $this->postJson('/api/keuangan/visum/templates', [
            'name' => 'Template Raksasa',
            'data' => [
                'padding' => str_repeat('A', 135000),
            ],
        ])->assertStatus(422);
    }

    public function test_sec_68_cms_surat_kepegawaian_and_resend_hardening(): void
    {
        Storage::fake('local');

        $superAdmin = $this->createSuperAdmin('198501012005011005');
        Sanctum::actingAs($superAdmin, ['*']);

        // Protocol-relative URL rejected in AdminCrudTrait
        $this->postJson('/api/cms/admin/links', [
            'judul' => 'Phish Link',
            'url' => '//evil.example/steal',
        ])->assertStatus(422);

        // Public CMS search escapes '%'
        Informasi::create([
            'judul' => 'Berita 100% Konservasi',
            'slug' => 'berita-100-konservasi-' . Str::random(6),
            'konten' => '<p>Konten A</p>',
            'is_published' => true,
            'published_at' => now(),
        ]);
        Informasi::create([
            'judul' => 'Berita Rutin Harian',
            'slug' => 'berita-rutin-harian-' . Str::random(6),
            'konten' => '<p>Konten B</p>',
            'is_published' => true,
            'published_at' => now(),
        ]);

        $cmsRes = $this->getJson('/api/cms/public/informasi?search=%25')->assertOk();
        $cmsTitles = collect($cmsRes->json('data.data') ?? $cmsRes->json('data') ?? [])->pluck('judul')->all();
        $this->assertContains('Berita 100% Konservasi', $cmsTitles);
        $this->assertNotContains('Berita Rutin Harian', $cmsTitles);

        // Surat Masuk & Surat Keluar downloads sanitize headers & downgrade active MIME to octet-stream attachment
        Storage::disk('local')->put('surat/masuk/xss.html', '<html><script>alert(1)</script></html>');
        Storage::disk('local')->put('surat/keluar/xss.html', '<html><script>alert(1)</script></html>');

        $sm = SuratMasuk::create([
            'no_agenda' => '9001',
            'tanggal_agenda' => '2026-11-22',
            'no_surat' => 'SM/9001/2026',
            'isi_ringkas' => 'Uji Download Aman',
            'asal_surat' => 'Pengirim',
            'file_path' => 'surat/masuk/xss.html',
            'created_by' => $superAdmin->id,
        ]);
        $sk = SuratKeluar::create([
            'no_surat' => 'SK/9001/2026',
            'tanggal_surat' => '2026-11-22',
            'tujuan_surat' => 'Tujuan',
            'perihal' => 'Uji Download Aman',
            'status' => 'draft',
            'file_path' => 'surat/keluar/xss.html',
            'created_by' => $superAdmin->id,
        ]);

        foreach (["/api/surat/surat-masuk/{$sm->id}/file", "/api/surat/surat-keluar/{$sk->id}/file"] as $dlUrl) {
            $dl = $this->get($dlUrl)->assertStatus(200);
            $this->assertSame('nosniff', $dl->headers->get('X-Content-Type-Options'));
            $this->assertSame('no-referrer', $dl->headers->get('Referrer-Policy'));
            $this->assertStringContainsString('no-store', (string) $dl->headers->get('Cache-Control'));
            $this->assertStringStartsWith('application/octet-stream', (string) $dl->headers->get('Content-Type'));
            $this->assertStringStartsWith('attachment', (string) $dl->headers->get('Content-Disposition'));
        }

        // MealAllowance reconcile array upper bounds (files > 100, overrides > 500)
        $fakeFile = UploadedFile::fake()->createWithContent('presensi.xls', '<table></table>');
        $this->postJson('/api/kepegawaian/uang-makan/reconcile', [
            'files' => [$fakeFile],
            'month' => 11,
            'year' => 2026,
            'overrides' => array_fill(0, 501, ['nip' => '199001012020011001', 'day' => 1, 'status' => 'H']),
        ])->assertStatus(422)->assertJsonValidationErrors(['overrides']);

        $this->post('/api/kepegawaian/uang-makan/reconcile', [
            'files' => array_fill(0, 101, UploadedFile::fake()->create('p.xls', 1)),
            'month' => 11,
            'year' => 2026,
        ], ['Accept' => 'application/json'])->assertStatus(422);

        // Resend webhook strict timestamp digits & strict base64 secret validation
        Config::set('services.resend.webhook_secret', 'whsec_' . base64_encode(random_bytes(32)));
        $this->postJson('/api/webhooks/resend', ['type' => 'email.bounced'], [
            'svix-id' => 'msg_1',
            'svix-timestamp' => 'not-digits',
            'svix-signature' => 'v1,invalid',
        ])->assertStatus(401);

        Config::set('services.resend.webhook_secret', 'whsec_!!!not_valid_base64!!!');
        $this->postJson('/api/webhooks/resend', ['type' => 'email.bounced'], [
            'svix-id' => 'msg_2',
            'svix-timestamp' => (string) time(),
            'svix-signature' => 'v1,anything',
        ])->assertStatus(401);
    }
}
