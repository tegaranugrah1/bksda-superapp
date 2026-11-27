<?php

namespace Tests\Feature;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class Stage7PendingArchiveRetentionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Storage::fake('drive');
        DriveAccess::clearCache();
        DrRecoveryGate::clearForTests();
    }

    /**
     * @return array{unit: DriveUnit, location: Location, admin: User, user: User, employee: Employee}
     */
    private function seedOfficeActor(int $quotaBytes = 1048576): array
    {
        $unit = DriveUnit::create([
            'name' => 'SKW I Berau',
            'slug' => 'skw-1-berau-' . Str::random(4),
            'storage_quota_bytes' => $quotaBytes,
        ]);
        $loc = Location::create([
            'code' => 'skw-1-' . Str::random(4),
            'name' => 'SKW I Berau',
            'unit_kerja' => 'SKW I Berau',
            'location_type' => Location::TYPE_SEKSI,
            'drive_unit_id' => $unit->id,
            'is_active' => true,
        ]);
        $admin = User::create([
            'name' => 'Admin SDM',
            'username' => '198001012000011002',
            'email' => 'admin-sdm-' . Str::random(4) . '@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'is_active' => true,
            'access_modules' => ['drive', 'kepegawaian', 'surat_tugas'],
            'module_roles' => ['drive' => 'admin', 'kepegawaian' => 'admin', 'surat_tugas' => 'admin'],
        ]);
        $emp = Employee::create([
            'nip' => '198805052012011005',
            'nama_lengkap' => 'Pegawai Arsip',
            'satuan_kerja' => $loc->unit_kerja,
            'location_id' => $loc->id,
            'is_active' => true,
        ]);
        $user = User::create([
            'employee_id' => $emp->id,
            'name' => $emp->nama_lengkap,
            'username' => $emp->nip,
            'email' => 'pegawai-' . Str::random(4) . '@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'user',
            'is_active' => true,
            'access_modules' => ['drive', 'kepegawaian'],
            'module_roles' => ['drive' => 'user'],
        ]);

        return ['unit' => $unit, 'location' => $loc, 'admin' => $admin, 'user' => $user, 'employee' => $emp];
    }

    public function test_a_to_b_to_a_revision_identity_creates_distinct_revision_and_deduplicates_same_seq(): void
    {
        $env = $this->seedOfficeActor(1048576);
        $pathA1 = 'cuti_scans/surat_izin/rev-a1.pdf';
        $pathB = 'cuti_scans/surat_izin/rev-b.pdf';
        $pathA2 = 'cuti_scans/surat_izin/rev-a2.pdf';
        $bytesA = '%PDF-1.4 DOKUMEN_A_' . str_repeat('A', 64);
        $bytesB = '%PDF-1.4 DOKUMEN_B_' . str_repeat('B', 64);
        Storage::disk('local')->put($pathA1, $bytesA);
        Storage::disk('local')->put($pathB, $bytesB);
        Storage::disk('local')->put($pathA2, $bytesA);

        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $env['employee']->id,
            'nomor_pengajuan' => 'CUTI-ABA-01',
            'tanggal_pengajuan' => '2026-10-01',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Uji revisi A-B-A',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-05',
            'tanggal_selesai' => '2026-10-05',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $pathA1,
            'scan_surat_izin_nama' => 'SK-A.pdf',
        ]);

        $seq1 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $pathA1, 'SK-A.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, hash('sha256', $bytesA), $seq1);

        $leave->update(['scan_surat_izin_path' => $pathB, 'scan_surat_izin_nama' => 'SK-B.pdf']);
        $seq2 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $pathB, 'SK-B.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, hash('sha256', $bytesB), $seq2);

        // Kembali ke konten identik A dengan sequence baru ($seq3 > $seq2) -> wajib terarsip sebagai rev 3!
        $leave->update(['scan_surat_izin_path' => $pathA2, 'scan_surat_izin_nama' => 'SK-A-reverted.pdf']);
        $seq3 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $pathA2, 'SK-A-reverted.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, hash('sha256', $bytesA), $seq3);

        // Redeliver seq3 yang sama -> idempotent no-op (tetap 3 revisi, tidak jadi 4)
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $pathA2, 'SK-A-reverted.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, hash('sha256', $bytesA), $seq3);

        $revisions = DriveFile::withTrashed()
            ->where('source_module', 'cuti')
            ->where('source_id', (string) $leave->id)
            ->orderBy('archive_revision')
            ->get();

        $this->assertCount(3, $revisions);
        $this->assertSame([1, 2, 3], $revisions->pluck('archive_revision')->all());
        $this->assertTrue($revisions[2]->is_current_archive);
        $this->assertSame(hash('sha256', $bytesA), $revisions[2]->content_sha256);
    }

    public function test_pending_staging_survives_source_deletion_and_resolves_via_backfill_with_cleanup(): void
    {
        $env = $this->seedOfficeActor(100); // Kuota terlalu kecil -> pending_quota + staging
        $srcPath = 'cuti_scans/surat_izin/staged-cuti.pdf';
        $payload = '%PDF-1.4 ' . str_repeat('S', 300);
        Storage::disk('local')->put($srcPath, $payload);
        $sha = hash('sha256', $payload);

        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $env['employee']->id,
            'nomor_pengajuan' => 'CUTI-STAGE-01',
            'tanggal_pengajuan' => '2026-10-02',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Uji durable staging',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-06',
            'tanggal_selesai' => '2026-10-06',
            'alamat_menjalankan_cuti' => 'Berau',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $srcPath,
            'scan_surat_izin_nama' => 'SK-Staged.pdf',
        ]);

        $seq = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $srcPath, 'SK-Staged.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, $sha, $seq);

        $pending = DriveArchivePending::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->firstOrFail();
        $this->assertSame(DriveArchivePending::STATUS_PENDING_QUOTA, $pending->status);
        $this->assertNotEmpty($pending->staging_path);
        $this->assertTrue(Storage::disk('local')->exists($pending->staging_path));

        // Admin menghapus slot scan dari record cuti & hapus file asli di path sumber -> file staging tetap utuh!
        $this->actingAs($env['admin'], 'sanctum')
            ->deleteJson("/api/kepegawaian/leave-requests/{$leave->id}/scan?type=surat_izin")
            ->assertOk();
        $this->assertTrue(Storage::disk('local')->exists($pending->staging_path));

        // Naikkan kuota unit lalu jalankan backfill -> mengarsipkan dari staging_path & membersihkan file staging
        $env['unit']->update(['storage_quota_bytes' => 1048576]);
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));

        $archived = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->first();
        $this->assertNotNull($archived);
        $this->assertSame($sha, $archived->content_sha256);
        $this->assertSame(DriveArchivePending::STATUS_RESOLVED, $pending->fresh()->status);
        $this->assertFalse(Storage::disk('local')->exists($pending->staging_path));
    }

    public function test_source_deletion_paths_retain_official_archives_before_delete(): void
    {
        $env = $this->seedOfficeActor(100); // Kuota kecil agar proteksi staging dapat diuji langsung
        $superAdmin = User::create([
            'name' => 'Super Admin Retain',
            'username' => '197901012000011001',
            'email' => 'sa-retain-' . Str::random(4) . '@bksda.test',
            'password' => Hash::make('Secret123!'),
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['drive', 'kepegawaian', 'surat_tugas'],
            'module_roles' => ['drive' => 'super_admin', 'kepegawaian' => 'admin', 'surat_tugas' => 'admin'],
        ]);

        // 1. EmployeeLeaveController::updateRecord melindungi scan surat izin lama sebelum menggantinya
        $oldScan = 'cuti_scans/surat_izin/direct-old.pdf';
        Storage::disk('local')->put($oldScan, '%PDF-1.4 OLD_DIRECT_' . str_repeat('X', 200));
        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $env['employee']->id,
            'nomor_pengajuan' => 'CUTI-DIRECT-01',
            'tanggal_pengajuan' => '2026-10-03',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Direct leave update',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-07',
            'tanggal_selesai' => '2026-10-07',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $oldScan,
            'scan_surat_izin_nama' => 'old-direct.pdf',
        ]);

        $newPdf = UploadedFile::fake()->create('new-direct.pdf', 10, 'application/pdf');
        $this->actingAs($env['admin'], 'sanctum')
            ->post("/api/kepegawaian/employees/{$env['employee']->id}/leave-records/{$leave->id}", [
                'tanggal_pengajuan' => '2026-10-03',
                'jenis_cuti' => 'Cuti Tahunan',
                'tanggal_mulai' => '2026-10-07',
                'tanggal_selesai' => '2026-10-07',
                'jumlah_hari' => 1,
                'alasan_cuti' => 'Direct leave update',
                'file_scan_surat_izin' => $newPdf,
            ], ['Accept' => 'application/json'])
            ->assertOk();

        $oldPending = DriveArchivePending::where('source_module', 'cuti')
            ->where('source_id', (string) $leave->id)
            ->where('failure_reason', 'superseded_before_archival')
            ->first();
        $this->assertNotNull($oldPending);
        $this->assertTrue(Storage::disk('local')->exists($oldPending->staging_path));

        // 2. AssignmentLetterController::forceDestroy melindungi file surat tugas resmi sebelum forceDelete
        $stPath = 'surat_tugas/st-retain.pdf';
        Storage::disk('local')->put($stPath, '%PDF-1.4 ST_OFFICIAL_' . str_repeat('Y', 200));
        $st = AssignmentLetter::create([
            'nomor_surat' => 'ST/99/2026',
            'kode_surat' => 'ST',
            'template_type' => 'standard',
            'dasar_hukum' => 'SK',
            'maksud_tujuan' => 'Patroli',
            'tanggal_mulai' => '2026-10-10',
            'tanggal_selesai' => '2026-10-12',
            'tempat_tujuan' => 'Berau',
            'status' => 'approved',
            'file_surat_path' => $stPath,
            'tanggal_surat' => '2026-10-09',
            'created_by' => $env['user']->id,
        ]);
        $st->delete();
        $this->actingAs($superAdmin, 'sanctum')
            ->deleteJson("/api/surat-tugas/{$st->id}/force")
            ->assertOk();

        $stPending = DriveArchivePending::where('source_module', 'surat_tugas')
            ->where('source_id', (string) $st->id)
            ->first();
        $this->assertNotNull($stPending);
        $this->assertTrue(Storage::disk('local')->exists($stPending->staging_path));

        // 3. EmployeeController::forceDestroy menolak hard-delete pegawai berriwayat cuti (HIST-01 = 422),
        // dan EmployeeLeaveController::destroyRecord mempertahankan arsip cuti resmi saat soft-delete record
        $this->actingAs($superAdmin, 'sanctum')
            ->deleteJson("/api/kepegawaian/employees/{$env['employee']->id}/force")
            ->assertStatus(422);

        $this->actingAs($env['admin'], 'sanctum')
            ->deleteJson("/api/kepegawaian/employees/{$env['employee']->id}/leave-records/{$leave->id}")
            ->assertOk();

        $this->assertTrue($leave->fresh()->trashed());
        $this->assertDatabaseHas('drive_archive_pending', [
            'source_module' => 'cuti',
            'source_id' => (string) $leave->id,
        ]);
        $this->assertTrue(Storage::disk('local')->exists($oldPending->staging_path));
    }
}
