<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Console\Commands\ArchiveOfficialDocumentCommand;
use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Providers\AppServiceProvider;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Console\Exception\InvalidOptionException;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\TestCase;

class Stage71ReleaseGateRemediationTest extends TestCase
{
    use RefreshDatabase;

    private string $tempDir;

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Storage::fake('drive');
        DriveAccess::clearCache();
        DrRecoveryGate::clearForTests();

        foreach ([
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
            'REVERB_APP_KEY',
            'REVERB_APP_SECRET',
            'REVERB_APP_ID',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/stage71_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);
        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', str_repeat('s', 48));
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', str_repeat('m', 48));
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();
        DriveAccess::clearCache();

        foreach ($this->savedEnv as $k => $val) {
            if ($val === false) {
                putenv($k);
                unset($_ENV[$k], $_SERVER[$k]);
            } else {
                putenv("{$k}={$val}");
                $_ENV[$k] = $val;
                $_SERVER[$k] = $val;
            }
        }

        if (is_dir($this->tempDir)) {
            foreach (glob($this->tempDir . '/*') ?: [] as $f) {
                @unlink($f);
            }
            @rmdir($this->tempDir);
        }

        parent::tearDown();
    }

    private function setEnvVar(string $key, ?string $value): void
    {
        if ($value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);

            return;
        }
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    /**
     * @return array{0: DriveUnit, 1: Location}
     */
    private function createOfficeUnitAndLocation(string $slug, string $name): array
    {
        $unit = DriveUnit::where('slug', $slug)->first();
        if (! $unit) {
            $unit = DriveUnit::create([
                'name' => $name,
                'slug' => $slug,
                'storage_quota_bytes' => 104857600,
            ]);
        }

        $loc = Location::where('drive_unit_id', $unit->id)
            ->whereIn('location_type', [Location::TYPE_BALAI, Location::TYPE_SEKSI])
            ->first();

        if (! $loc) {
            $loc = Location::create([
                'code' => $slug,
                'name' => $name,
                'location_type' => Location::TYPE_SEKSI,
                'unit_kerja' => $name,
                'drive_unit_id' => $unit->id,
                'is_active' => true,
            ]);
        }

        return [$unit, $loc];
    }

    /**
     * @param  list<string>  $accessModules
     * @param  array<string, string>  $moduleRoles
     * @param  list<string>  $permissions
     */
    private function createEmployeeUser(
        string $nip,
        Location $loc,
        string $role,
        array $accessModules,
        array $moduleRoles,
        array $permissions = []
    ): User {
        $emp = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => "Pegawai {$nip}",
            'satuan_kerja' => $loc->unit_kerja ?: $loc->name,
            'location_id' => $loc->id,
            'is_active' => true,
        ]);

        return User::create([
            'employee_id' => $emp->id,
            'name' => $emp->nama_lengkap,
            'username' => $nip,
            'email' => "{$nip}@bksdakaltim.web.id",
            'password' => Hash::make('Secret#1234'),
            'role' => $role,
            'access_modules' => $accessModules,
            'module_roles' => $moduleRoles,
            'permissions' => $permissions,
            'is_active' => true,
        ]);
    }

    public function test_archive_history_confidentiality_and_quotas_pending_aggregation_without_pii(): void
    {
        [$unit1, $loc1] = $this->createOfficeUnitAndLocation('skw-1-berau', 'SKW I Berau');
        [$unit2, $loc2] = $this->createOfficeUnitAndLocation('skw-2-tenggarong', 'SKW II Tenggarong');

        $superAdmin = $this->createEmployeeUser('198001012005011101', $loc1, 'super_admin', ['drive', 'kepegawaian', 'surat_tugas'], ['drive' => 'admin', 'kepegawaian' => 'admin', 'surat_tugas' => 'admin']);
        $adminKepegawaian = $this->createEmployeeUser('198101012006011102', $loc1, 'user', ['kepegawaian'], ['kepegawaian' => 'admin'], ['kepegawaian.view']);
        $adminKantor1 = $this->createEmployeeUser('198201012007011103', $loc1, 'user', ['drive'], ['drive' => 'admin']);
        DB::table('drive_unit_members')->updateOrInsert(
            ['drive_unit_id' => $unit1->id, 'user_id' => $adminKantor1->id],
            ['role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]
        );
        $pegawai = $this->createEmployeeUser('198301012008011104', $loc1, 'user', ['drive'], ['drive' => 'user']);
        DriveAccess::clearCache();

        $cutiFile = DriveFile::create([
            'unit_id' => $unit1->id,
            'archive_owner_office_id' => $unit1->id,
            'user_id' => null,
            'name' => 'SK_Cuti_RAHASIA_Budi_19900101.pdf',
            's3_key' => 'system_archive/2026/cuti/cuti-101.pdf',
            'size_bytes' => 4096,
            'mime_type' => 'application/pdf',
            'source_module' => 'cuti',
            'source_id' => '101',
            'archive_revision' => 1,
            'is_current_archive' => true,
            'is_locked_archive' => true,
        ]);
        $stFile1 = DriveFile::create([
            'unit_id' => $unit1->id,
            'archive_owner_office_id' => $unit1->id,
            'user_id' => null,
            'name' => 'ST_Unit1_2026.pdf',
            's3_key' => 'system_archive/2026/surat_tugas/st-u1.pdf',
            'size_bytes' => 2048,
            'mime_type' => 'application/pdf',
            'source_module' => 'surat_tugas',
            'source_id' => 'st-u1',
            'archive_revision' => 1,
            'is_current_archive' => true,
            'is_locked_archive' => true,
        ]);
        $stFile2 = DriveFile::create([
            'unit_id' => $unit2->id,
            'archive_owner_office_id' => $unit2->id,
            'user_id' => null,
            'name' => 'ST_Unit2_2026.pdf',
            's3_key' => 'system_archive/2026/surat_tugas/st-u2.pdf',
            'size_bytes' => 2048,
            'mime_type' => 'application/pdf',
            'source_module' => 'surat_tugas',
            'source_id' => 'st-u2',
            'archive_revision' => 1,
            'is_current_archive' => true,
            'is_locked_archive' => true,
        ]);

        // Pending quota item containing sensitive name that must NEVER appear in quotas JSON
        $unit1->update(['storage_quota_bytes' => 10000]);
        DriveArchivePending::create([
            'source_module' => 'cuti',
            'source_id' => '102',
            'unit_id' => $unit1->id,
            'source_disk' => 'local',
            'source_path' => 'cuti_scans/RAHASIA_KARYAWAN_SENSITIF.pdf',
            'target_name' => 'SK_Cuti_PII_Rahasia_Karyawan.pdf',
            'required_bytes' => 102400,
            'status' => DriveArchivePending::STATUS_PENDING_QUOTA,
            'failure_reason' => 'quota_exceeded',
            'attempts' => 1,
        ]);

        // 1. Pegawai biasa -> 403
        $this->actingAs($pegawai)->getJson('/api/drive/admin/archive-history')->assertStatus(403);
        $this->actingAs($pegawai)->getJson('/api/drive/admin/quotas')->assertStatus(403);

        // 2. Admin Kantor tanpa kepegawaian.view -> hanya melihat ST kantornya, cuti tersembunyi di SQL & pagination
        $kantorRes = $this->actingAs($adminKantor1)->getJson('/api/drive/admin/archive-history')->assertStatus(200);
        $kantorRes->assertJsonPath('meta.total', 1);
        $this->assertSame([$stFile1->id], array_column($kantorRes->json('data'), 'id'));
        $this->assertStringNotContainsString('RAHASIA_Budi', $kantorRes->getContent());
        $this->actingAs($adminKantor1)->getJson('/api/drive/admin/archive-history?source_module=cuti')->assertStatus(403);
        $this->actingAs($adminKantor1)->getJson("/api/drive/admin/archive-history?unit_id={$unit2->id}")->assertStatus(403);

        // 3. Quotas aggregate menampilkan kebutuhan kapasitas tanpa PII pegawai/cuti
        $quotaRes = $this->actingAs($adminKantor1)->getJson('/api/drive/admin/quotas')->assertStatus(200);
        $quotaRes->assertJsonPath('data.0.pending_archive_count', 1);
        $quotaRes->assertJsonPath('data.0.pending_archive_bytes', 102400);
        $quotaRes->assertJsonPath('data.0.archive_status', DriveArchivePending::STATUS_PENDING_QUOTA);
        $this->assertGreaterThan(0, (int) $quotaRes->json('data.0.quota_shortfall_bytes'));
        $this->assertStringNotContainsString('RAHASIA_KARYAWAN_SENSITIF', $quotaRes->getContent());
        $this->assertStringNotContainsString('SK_Cuti_PII_Rahasia_Karyawan', $quotaRes->getContent());

        // 4. Admin Kepegawaian (tanpa Drive Admin) -> melihat cuti terpusat, tidak melihat ST
        $kpgRes = $this->actingAs($adminKepegawaian)->getJson('/api/drive/admin/archive-history')->assertStatus(200);
        $kpgRes->assertJsonPath('meta.total', 1);
        $this->assertSame([$cutiFile->id], array_column($kpgRes->json('data'), 'id'));
        $this->actingAs($adminKepegawaian)->getJson('/api/drive/admin/archive-history?source_module=surat_tugas')->assertStatus(403);

        // 5. Super Admin -> melihat seluruh arsip resmi
        $superRes = $this->actingAs($superAdmin)->getJson('/api/drive/admin/archive-history')->assertStatus(200);
        $superRes->assertJsonPath('meta.total', 3);
        $ids = array_column($superRes->json('data'), 'id');
        $this->assertContains($cutiFile->id, $ids);
        $this->assertContains($stFile1->id, $ids);
        $this->assertContains($stFile2->id, $ids);
    }

    public function test_opsi_a_system_reservation_constraints_and_quota_enforcement(): void
    {
        [$unit, $loc] = $this->createOfficeUnitAndLocation('skw-1-berau', 'SKW I Berau');
        $unit->update(['storage_quota_bytes' => 1000]);

        $superAdmin = $this->createEmployeeUser('198401012009011201', $loc, 'super_admin', ['drive', 'kepegawaian'], ['drive' => 'admin', 'kepegawaian' => 'admin']);
        $adminKantor = $this->createEmployeeUser('198501012010011202', $loc, 'user', ['drive'], ['drive' => 'admin']);
        DB::table('drive_unit_members')->updateOrInsert(
            ['drive_unit_id' => $unit->id, 'user_id' => $adminKantor->id],
            ['role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]
        );
        $pegawai = $this->createEmployeeUser('198601012011011203', $loc, 'user', ['drive'], ['drive' => 'user']);
        $pegawaiEmp = $pegawai->employee;
        DriveAccess::clearCache();

        // 1. DB CHECK / trigger invariant menolak kombinasi tidak sah
        $badUserNullThrew = false;
        try {
            DB::table('drive_uploads')->insert([
                'id' => Str::uuid()->toString(),
                'user_id' => null,
                'reservation_type' => DriveUpload::TYPE_USER_UPLOAD,
                'unit_id' => $unit->id,
                'filename' => 'bad.pdf',
                's3_key' => 'tmp/bad1.pdf',
                'total_size_bytes' => 100,
                'status' => 'initiated',
                'expires_at' => now()->addMinutes(10),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } catch (\Throwable) {
            $badUserNullThrew = true;
        }
        $this->assertTrue($badUserNullThrew, 'Trigger/CHECK wajib menolak user_upload dengan user_id NULL.');

        $badSystemOwnedThrew = false;
        try {
            DB::table('drive_uploads')->insert([
                'id' => Str::uuid()->toString(),
                'user_id' => $pegawai->id,
                'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
                'unit_id' => $unit->id,
                'filename' => 'bad2.pdf',
                's3_key' => 'tmp/bad2.pdf',
                'total_size_bytes' => 100,
                'status' => 'initiated',
                'expires_at' => now()->addMinutes(10),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } catch (\Throwable) {
            $badSystemOwnedThrew = true;
        }
        $this->assertTrue($badSystemOwnedThrew, 'Trigger/CHECK wajib menolak system_archive dengan user_id non-NULL.');

        // 2. User / Admin Kantor / Super Admin ditolak saat mencoba complete/abort system_archive reservation
        $sysResId = Str::uuid()->toString();
        DriveUpload::create([
            'id' => $sysResId,
            'user_id' => null,
            'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
            'unit_id' => $unit->id,
            'filename' => 'sys.pdf',
            's3_key' => 'system_archive/2026/cuti/sys.pdf',
            'total_size_bytes' => 100,
            'status' => 'initiated',
            'expires_at' => now()->addMinutes(10),
        ]);

        foreach ([$pegawai, $adminKantor, $superAdmin] as $actor) {
            $this->actingAs($actor)->postJson('/api/drive/upload/complete', ['upload_id' => $sysResId])->assertStatus(403);
            $this->actingAs($actor)->postJson("/api/drive/upload/{$sysResId}/abort")->assertStatus(403);
        }

        // Nonaktifkan sysRes sementara, buat user_upload aktif (700 bytes -> headroom tersisa 300 bytes)
        DriveUpload::where('id', $sysResId)->update(['status' => 'aborted']);
        $activeUserUploadId = Str::uuid()->toString();
        DriveUpload::create([
            'id' => $activeUserUploadId,
            'user_id' => $pegawai->id,
            'reservation_type' => DriveUpload::TYPE_USER_UPLOAD,
            'unit_id' => $unit->id,
            'filename' => 'inflight-user.pdf',
            's3_key' => 'uploads/inflight-user.pdf',
            'total_size_bytes' => 700,
            'status' => 'completing',
            'expires_at' => now()->addMinutes(10),
        ]);

        // Public API /drive/upload/init memaksa TYPE_USER_UPLOAD walau payload disusupi field liar
        $initRes = $this->actingAs($pegawai)->postJson('/api/drive/upload/init', [
            'name' => 'small.pdf',
            'size' => 100,
            'mime' => 'application/pdf',
            'unit_id' => $unit->id,
            'reservation_type' => 'system_archive',
            'user_id' => null,
        ])->assertStatus(200);
        $createdUpload = DriveUpload::findOrFail($initRes->json('upload_id'));
        $this->assertSame(DriveUpload::TYPE_USER_UPLOAD, $createdUpload->reservation_type);
        $this->assertSame($pegawai->id, $createdUpload->user_id);
        $createdUpload->update(['status' => 'aborted']);

        // 3. Official archive 500 bytes (used 0 + reserved 700 + 500 = 1200 > 1000) -> Opsi 1 fail-closed ARCHIVE_PENDING_QUOTA
        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $pegawaiEmp->id,
            'nomor_pengajuan' => 'CUTI-QUOTA-01',
            'tanggal_pengajuan' => '2026-09-01',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Keperluan keluarga',
            'jumlah_hari' => 2,
            'tanggal_mulai' => '2026-09-05',
            'tanggal_selesai' => '2026-09-06',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => 'cuti_scans/surat_izin/cuti-quota-500b.pdf',
        ]);
        $pdf500 = '%PDF-1.4 ' . str_repeat('Q', 491); // exactly 500 bytes
        Storage::disk('local')->put($leave->scan_surat_izin_path, $pdf500);
        $sha500 = hash('sha256', $pdf500);

        ArchiveOfficialDocument::dispatchSync(
            'cuti',
            $leave->id,
            'local',
            $leave->scan_surat_izin_path,
            'SK-Cuti-Quota.pdf',
            $unit->id,
            $pegawai->id,
            true,
            'archive',
            null,
            $sha500
        );

        // Sumber cuti tetap DISETUJUI, tidak dibatalkan, belum ada DriveFile baru, pending tercatat durable
        $this->assertSame('DISETUJUI', $leave->fresh()->status);
        $this->assertNull(DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->first());
        $pending = DriveArchivePending::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->firstOrFail();
        $this->assertSame(DriveArchivePending::STATUS_PENDING_QUOTA, $pending->status);
        $this->assertSame(500, $pending->required_bytes);
        $this->assertSame(0, DriveUpload::where('reservation_type', DriveUpload::TYPE_SYSTEM_ARCHIVE)->whereIn('status', ['initiated', 'completing'])->count());

        // 4. Naikkan kuota unit ke 3000 -> backfill berhasil mengarsipkan dan mengubah status pending -> RESOLVED
        $unit->update(['storage_quota_bytes' => 3000]);
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));

        $archived = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->first();
        $this->assertNotNull($archived);
        $this->assertSame($sha500, $archived->content_sha256);
        $this->assertSame(DriveArchivePending::STATUS_RESOLVED, $pending->fresh()->status);
        $share = DriveShare::create([
            'file_id' => $archived->id,
            'share_type' => 'public',
            'token' => 'tok_official_' . Str::random(8),
            'created_by' => $superAdmin->id,
        ]);
        // Share pada arsip resmi tetap diblokir 404 oleh DriveShareController
        $this->getJson("/api/drive/s/{$share->token}")->assertStatus(404);

        // 5. drive:cleanup-uploads membersihkan upload kedaluwarsa tanpa menghapus active completing/initiated atau file DriveFile
        $committedKey = $archived->s3_key;
        Storage::disk('drive')->put('tmp/expired-orphan.bin', 'orphan');
        $expOrphan = DriveUpload::create([
            'id' => Str::uuid()->toString(),
            'user_id' => null,
            'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
            'unit_id' => $unit->id,
            'filename' => 'exp-orphan.bin',
            's3_key' => 'tmp/expired-orphan.bin',
            'staging_s3_key' => 'tmp/expired-orphan.bin',
            'total_size_bytes' => 6,
            'status' => 'initiated',
            'expires_at' => now()->subMinute(),
        ]);
        $expCommitted = DriveUpload::create([
            'id' => Str::uuid()->toString(),
            'user_id' => null,
            'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
            'unit_id' => $unit->id,
            'filename' => 'exp-committed.pdf',
            's3_key' => $committedKey,
            'staging_s3_key' => $committedKey,
            'total_size_bytes' => 500,
            'status' => 'completing',
            'expires_at' => now()->subMinute(),
        ]);

        $this->assertSame(0, Artisan::call('drive:cleanup-uploads'));
        $this->assertSame('aborted', $expOrphan->fresh()->status);
        $this->assertFalse(Storage::disk('drive')->exists('tmp/expired-orphan.bin'));
        $this->assertSame('completed', $expCommitted->fresh()->status);
        $this->assertTrue(Storage::disk('drive')->exists($committedKey));
        $this->assertSame('completing', DriveUpload::findOrFail($activeUserUploadId)->status);

        // 6. EmployeeController::destroy hanya menghapus user_upload milik user, bukan system_archive
        $keptSysId = Str::uuid()->toString();
        DriveUpload::create([
            'id' => $keptSysId,
            'user_id' => null,
            'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
            'unit_id' => $unit->id,
            'filename' => 'sys-keep.pdf',
            's3_key' => 'tmp/sys-keep.pdf',
            'total_size_bytes' => 50,
            'status' => 'completed',
            'expires_at' => now()->addMinute(),
        ]);
        $this->actingAs($superAdmin)->deleteJson("/api/kepegawaian/employees/{$pegawaiEmp->id}")->assertStatus(200);
        $this->assertDatabaseHas('drive_uploads', ['id' => $keptSysId]);
    }

    public function test_freshness_check_rejects_stale_source_and_backfill_detects_revision_by_sha256(): void
    {
        [$unit, $loc] = $this->createOfficeUnitAndLocation('skw-1-berau', 'SKW I Berau');
        $user = $this->createEmployeeUser('198701012012011301', $loc, 'user', ['drive'], ['drive' => 'user']);
        $emp = $user->employee;

        // Cuti approved rev 1
        $cutiPathV1 = 'cuti_scans/surat_izin/cuti-v1.pdf';
        $cutiPathV2 = 'cuti_scans/surat_izin/cuti-v2.pdf';
        Storage::disk('local')->put($cutiPathV1, '%PDF-1.4 Cuti V1');
        Storage::disk('local')->put($cutiPathV2, '%PDF-1.4 Cuti V2 UPDATED');

        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $emp->id,
            'nomor_pengajuan' => 'CUTI-FRESH-01',
            'tanggal_pengajuan' => '2026-09-02',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Keperluan',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-09-10',
            'tanggal_selesai' => '2026-09-10',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $cutiPathV2,
        ]);

        // Job lama untuk pathV1 datang terlambat -> ditolak freshness check
        ArchiveOfficialDocument::dispatchSync(
            'cuti',
            $leave->id,
            'local',
            $cutiPathV1,
            'SK-Cuti-Old.pdf',
            $unit->id,
            $user->id,
            true,
            'archive',
            null,
            hash('sha256', '%PDF-1.4 Cuti V1')
        );
        $this->assertNull(DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->first());

        // Job sah untuk pathV2 namun file diubah di disk sebelum eksekusi -> SHA mismatch stale rejection
        ArchiveOfficialDocument::dispatchSync(
            'cuti',
            $leave->id,
            'local',
            $cutiPathV2,
            'SK-Cuti-V2.pdf',
            $unit->id,
            $user->id,
            true,
            'archive',
            null,
            hash('sha256', 'OUTDATED-BYTES')
        );
        $this->assertNull(DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->first());

        // Simpan arsip resmi v1 sah terlebih dahulu
        $leave->update(['scan_surat_izin_path' => $cutiPathV1]);
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));
        $rev1 = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->firstOrFail();
        $this->assertSame(1, $rev1->archive_revision);

        // Sekarang sumber berubah konten pada disk -> backfill mendeteksi SHA-256 drift & membuat rev 2!
        Storage::disk('local')->put($cutiPathV1, '%PDF-1.4 Cuti V1 MUTATED REVISION');
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));
        $rev2 = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->firstOrFail();
        $this->assertSame(2, $rev2->archive_revision);
        $this->assertSame(hash('sha256', '%PDF-1.4 Cuti V1 MUTATED REVISION'), $rev2->content_sha256);
        $this->assertFalse((bool) $rev1->fresh()->is_current_archive);

        // Freshness check untuk Surat Tugas juga menolak source stale
        $st = AssignmentLetter::create([
            'nomor_surat' => 'ST-001/2026',
            'maksud_tujuan' => 'Monitoring lapangan',
            'tanggal_mulai' => '2026-09-12',
            'tanggal_selesai' => '2026-09-13',
            'tempat_tujuan' => 'Berau',
            'status' => 'approved',
            'file_surat_path' => 'surat-tugas/current.pdf',
        ]);
        Storage::disk('local')->put('surat-tugas/stale.pdf', '%PDF-1.4 ST STALE');
        Storage::disk('local')->put('surat-tugas/current.pdf', '%PDF-1.4 ST CURRENT');

        ArchiveOfficialDocument::dispatchSync(
            'surat_tugas',
            $st->id,
            'local',
            'surat-tugas/stale.pdf',
            'ST-Stale.pdf',
            $unit->id,
            $user->id,
            true,
            'archive',
            null,
            hash('sha256', '%PDF-1.4 ST STALE')
        );
        $this->assertNull(DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $st->id)->first());
    }

    public function test_database_queue_worker_pauses_cleanly_past_max_tries_when_dr_gate_locked(): void
    {
        [$unit, $loc] = $this->createOfficeUnitAndLocation('skw-1-berau', 'SKW I Berau');
        $user = $this->createEmployeeUser('198801012013011401', $loc, 'user', ['drive'], ['drive' => 'user']);
        $emp = $user->employee;

        $path = 'cuti_scans/surat_izin/queue-dr-pause.pdf';
        $bytes = '%PDF-1.4 Real Database Queue Pause Safety Test';
        Storage::disk('local')->put($path, $bytes);

        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $emp->id,
            'nomor_pengajuan' => 'CUTI-QDR-01',
            'tanggal_pengajuan' => '2026-09-03',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Tes Worker Database',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-09-15',
            'tanggal_selesai' => '2026-09-15',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $path,
        ]);

        config(['queue.default' => 'database']);
        ArchiveOfficialDocument::dispatch(
            'cuti',
            $leave->id,
            'local',
            $path,
            'SK-Queue-Pause.pdf',
            $unit->id,
            $user->id,
            true,
            'archive',
            null,
            hash('sha256', $bytes)
        );

        $this->assertSame(1, DB::table('jobs')->count());
        $this->assertSame(0, DB::table('failed_jobs')->count());

        DrRecoveryGate::enterRecovery('Simulasi recovery terkunci', 'sre.operator', 'testing', ':memory:');
        $this->assertTrue(DrRecoveryGate::isLocked());

        // Jalankan worker nyata sebanyak 5 kali (> tries=3) selama gate terkunci
        for ($i = 0; $i < 5; $i++) {
            DB::table('jobs')->update(['available_at' => now()->subSeconds(5)->timestamp]);
            $exit = Artisan::call('queue:work', [
                'connection' => 'database',
                '--once' => true,
                '--tries' => 3,
            ]);
            $this->assertSame(0, $exit, "Iterasi #{$i} queue:work harus keluar bersih.");
            $this->assertSame(1, DB::table('jobs')->count(), "Job wajib tetap ada di antrean pada iterasi #{$i}.");
            $this->assertSame(0, (int) DB::table('jobs')->value('attempts'), "Attempts wajib tetap 0 pada iterasi #{$i}.");
            $this->assertSame(0, DB::table('failed_jobs')->count(), "failed_jobs wajib 0 pada iterasi #{$i}.");
            $this->assertNull(DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->first());
        }

        // Buka DR gate lalu jalankan 1x -> job langsung diproses sampai tuntas
        DrRecoveryGate::clearForTests();
        DB::table('jobs')->update(['available_at' => now()->subSeconds(5)->timestamp]);
        $exitOpen = Artisan::call('queue:work', [
            'connection' => 'database',
            '--once' => true,
            '--tries' => 3,
        ]);
        $this->assertSame(0, $exitOpen);
        $this->assertSame(0, DB::table('jobs')->count());
        $this->assertSame(0, DB::table('failed_jobs')->count());
        $this->assertNotNull(DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->first());
    }

    public function test_dr_cli_plaintext_secret_rejection_signed_failure_and_canonical_plan_checksum(): void
    {
        // 1. Plaintext --signing-key & --state-key CLI ditolak oleh Symfony Console
        $rejectedSigning = false;
        try {
            Artisan::call('drive:dr-reconcile', ['--signing-key' => 'leaked-cli-secret']);
        } catch (InvalidOptionException) {
            $rejectedSigning = true;
        }
        $this->assertTrue($rejectedSigning, '--signing-key CLI wajib dihapus dan ditolak.');

        $rejectedState = false;
        try {
            Artisan::call('drive:dr-reconcile', ['--state-key' => 'leaked-cli-secret']);
        } catch (InvalidOptionException) {
            $rejectedState = true;
        }
        $this->assertTrue($rejectedState, '--state-key CLI wajib dihapus dan ditolak.');

        // 2. recordFailure() pada verifikasi manifest gagal tetap menandatangani state DR memakai --state-key-file
        $sigKeyFile = $this->tempDir . '/sig.key';
        $stateKeyFile = $this->tempDir . '/state.key';
        file_put_contents($sigKeyFile, str_repeat('m', 48));
        file_put_contents($stateKeyFile, str_repeat('s', 48));

        $badManifestPath = $this->tempDir . '/bad-sig.json';
        $signed = DrRecoveryGate::signManifest([
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'bad-sig-1',
            'sequence' => 1,
            'previous_sequence' => 0,
            'target_env' => 'testing',
            'target_db_identity' => ':memory:',
            'issued_at' => gmdate('c'),
            'expires_at' => gmdate('c', time() + 600),
            'created_at' => gmdate('c'),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint(),
        ], str_repeat('x', 48));
        file_put_contents($badManifestPath, json_encode($signed));

        $this->assertSame(1, Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $badManifestPath,
            '--signing-key-file' => $sigKeyFile,
            '--state-key-file' => $stateKeyFile,
            '--target-env' => 'testing',
            '--target-db' => ':memory:',
        ]));
        $state = DrRecoveryGate::readState(str_repeat('s', 48));
        $this->assertSame('failed', $state['reconcile_status'] ?? null);
        $this->assertTrue(DrRecoveryGate::isLocked(str_repeat('s', 48)));

        // 3. Canonical plan_checksum membedakan target & resource ID walau jumlah (counts) identik
        $targetA = ['env' => 'production', 'connection' => 'pgsql', 'host' => '127.0.0.1', 'port' => '5432', 'database' => 'db_a', 'username' => 'u_a', 'storage_driver' => 'drive', 'storage_endpoint' => 'http://127.0.0.1:9000', 'storage_bucket' => 'b_a'];
        $targetB = array_merge($targetA, ['database' => 'db_b']);
        $plan1 = TargetEnvironmentGuard::buildCanonicalPlan('drive:test', 'op', $targetA, ['ids' => [101], 'counts' => ['changed' => 1]], [], 'm-1');
        $planDiffTarget = TargetEnvironmentGuard::buildCanonicalPlan('drive:test', 'op', $targetB, ['ids' => [101], 'counts' => ['changed' => 1]], [], 'm-1');
        $planDiffResource = TargetEnvironmentGuard::buildCanonicalPlan('drive:test', 'op', $targetA, ['ids' => [202], 'counts' => ['changed' => 1]], [], 'm-1');

        $c1 = TargetEnvironmentGuard::computePlanChecksum($plan1);
        $this->assertNotSame($c1, TargetEnvironmentGuard::computePlanChecksum($planDiffTarget));
        $this->assertNotSame($c1, TargetEnvironmentGuard::computePlanChecksum($planDiffResource));

        // 4. Dry-run vs apply mismatch memblokir eksekusi lintas command admin/migrasi, lalu checksum sah lulus
        DrRecoveryGate::clearForTests();
        $commandsWithDry = [
            ['drive:migrate-stage3b', true],
            ['drive:migrate-dereporting-keys', true],
            ['drive:reconcile-org-folders', true],
            ['drive:backfill-archive', false],
        ];
        foreach ($commandsWithDry as [$cmd, $usesApplyFlag]) {
            $this->assertSame(0, Artisan::call($cmd, ['--dry-run' => true]));
            $rawOut = trim(Artisan::output());
            $decoded = null;
            foreach (preg_split('/\r?\n/', $rawOut) ?: [] as $line) {
                $trimLine = trim($line);
                if (str_starts_with($trimLine, '{')) {
                    $decoded = json_decode($trimLine, true);
                    if (is_array($decoded)) {
                        break;
                    }
                }
            }
            $validChecksum = (string) ($decoded['plan_checksum'] ?? '');
            $this->assertNotEmpty($validChecksum, "{$cmd} harus menghasilkan plan_checksum. Output: {$rawOut}");

            $applyBase = $usesApplyFlag ? ['--apply' => true] : [];
            $this->assertSame(1, Artisan::call($cmd, array_merge($applyBase, [
                '--plan-checksum' => str_repeat('0', 64),
            ])), "{$cmd} wajib menolak --plan-checksum yang salah.");

            $this->assertSame(0, Artisan::call($cmd, array_merge($applyBase, [
                '--plan-checksum' => $validChecksum,
            ])), "{$cmd} wajib menerima --plan-checksum kanonik hasil --dry-run.");
        }
    }

    public function test_production_like_e2e_guard_profile_positive_and_negative(): void
    {
        $validCtx = [
            'app_env' => 'production',
            'config_cached' => true,
            'app_debug' => false,
            'app_key_set' => true,
            'app_key_is_base64' => true,
            'app_url' => 'http://127.0.0.1:8088',
            'public_app_url' => 'http://127.0.0.1:8088',
            'frontend_url' => 'http://127.0.0.1:3002',
            'cors_allow_private' => false,
            'db_driver' => 'pgsql',
            'db_host' => 'db-prodlike',
            'db_port' => 5432,
            'db_database' => 'bksda_superapp_prodlike',
            'db_username' => 'bksda_prodlike',
            'live_db_name' => 'bksda_superapp_prodlike',
            'live_db_user' => 'bksda_prodlike',
            'live_db_identity' => 'bksda-drive-stage7-prodlike-db-v1',
            'pg_is_superuser' => false,
            'pg_can_createdb' => false,
            'pg_can_createrole' => false,
            'pg_can_bypassrls' => false,
            'pg_schema_create' => false,
            'pg_public_usage' => false,
            'pg_public_create' => false,
            'pg_conn_postgres' => false,
            'drive_bucket' => 'bksda-drive-prodlike',
            'drive_endpoint' => 'http://rustfs-prodlike:9000',
            'drive_path_style' => true,
            'drive_key' => 'bksda_prodlike_app_s3',
            'signer_bucket' => 'bksda-drive-prodlike',
            'signer_endpoint' => 'http://127.0.0.1:9032',
            'signer_path_style' => true,
            's3_bucket' => 'bksda-prodlike-legacy',
            's3_endpoint' => 'http://rustfs-prodlike:9000',
            's3_url' => '',
            'supabase_endpoint' => '',
            'supabase_bucket' => '',
            'supabase_url' => '',
            'local_root' => '/var/www/backend/storage/prodlike/app/private',
            'public_root' => '/var/www/backend/storage/prodlike/app/public',
            'storage_path' => '/var/www/backend/storage/prodlike',
            'mail_mailer' => 'log',
            'resend_key' => '',
            'brevo_key' => '',
            'session_driver' => 'database',
            'session_files' => '/var/www/backend/storage/prodlike/framework/sessions',
            'session_cookie' => 'bksda_prodlike_session',
            'cache_store' => 'database',
            'cache_path' => '/var/www/backend/storage/prodlike/framework/cache/data',
            'cache_prefix' => 'bksda_prodlike_cache_',
            'queue_default' => 'database',
            'broadcast_default' => 'reverb',
            'reverb_key' => 'prodlike_ephemeral_reverb_key_2026',
            'e2e_service_identity' => 'bksda-drive-stage7-prodlike-v1',
            'live_s3_identity' => 'bksda-drive-stage7-prodlike-s3-v1',
            'fe_prodlike_build' => '1',
            'fe_backend_url' => 'http://127.0.0.1:8088',
            'fe_api_url' => 'http://127.0.0.1:8088/api',
            'fe_storage_url' => 'http://127.0.0.1:9032/bksda-drive-prodlike',
        ];

        $ok = E2eSafetyGuard::evaluate('PRODUCTION_LIKE_E2E', $validCtx, false);
        $this->assertTrue($ok['passed'], json_encode($ok['checks']));

        $negatives = [
            ['db_port' => 5435, 'db_host' => '127.0.0.1'],
            ['db_port' => 5445, 'db_host' => '127.0.0.1'],
            ['app_url' => 'http://127.0.0.1:8080'],
            ['frontend_url' => 'http://127.0.0.1:8081'],
            ['signer_endpoint' => 'http://127.0.0.1:9002'],
            ['signer_endpoint' => 'http://127.0.0.1:9012'],
            ['app_debug' => true],
            ['reverb_key' => 'bksda-superapp-reverb-key'],
            ['queue_default' => 'sync'],
            ['cache_store' => 'redis'],
            ['fe_backend_url' => 'https://bksdakaltim.web.id'],
        ];

        foreach ($negatives as $badOverride) {
            $res = E2eSafetyGuard::evaluate('PRODUCTION_LIKE_E2E', array_merge($validCtx, $badOverride), false);
            $this->assertFalse($res['passed'], 'Negative case wajib ditolak: ' . json_encode($badOverride));
        }
    }

    public function test_reverb_has_no_hardcoded_secret_fallback_and_fails_closed_in_production(): void
    {
        $cfgFile = (string) file_get_contents(config_path('broadcasting.php'));
        $this->assertStringNotContainsString('bksda-superapp-reverb-key', $cfgFile);
        $this->assertStringNotContainsString('bksda-reverb-secret-key-2026', $cfgFile);
        $this->assertStringNotContainsString('106001', $cfgFile);

        $this->setEnvVar('REVERB_APP_KEY', null);
        $this->setEnvVar('REVERB_APP_SECRET', null);
        $this->setEnvVar('REVERB_APP_ID', null);
        $freshCfg = require config_path('broadcasting.php');
        $this->assertNull($freshCfg['connections']['reverb']['key']);
        $this->assertNull($freshCfg['connections']['reverb']['secret']);
        $this->assertNull($freshCfg['connections']['reverb']['app_id']);

        $prevEnv = $this->app['env'];
        $prevDefault = config('broadcasting.default');
        $prevReverb = config('broadcasting.connections.reverb');

        $this->app->detectEnvironment(static fn (): string => 'production');
        config([
            'broadcasting.default' => 'reverb',
            'broadcasting.connections.reverb' => array_merge((array) $prevReverb, [
                'key' => '',
                'secret' => '',
                'app_id' => '',
            ]),
        ]);

        try {
            $threw = false;
            try {
                (new AppServiceProvider($this->app))->boot();
            } catch (\RuntimeException $e) {
                $threw = str_contains($e->getMessage(), 'FAIL-CLOSED');
            }
            $this->assertTrue($threw, 'AppServiceProvider wajib fail-closed di production jika Reverb secret/key kosong.');
        } finally {
            $this->app->detectEnvironment(static fn (): string => (string) $prevEnv);
            config([
                'broadcasting.default' => $prevDefault,
                'broadcasting.connections.reverb' => $prevReverb,
            ]);
        }
    }
}
