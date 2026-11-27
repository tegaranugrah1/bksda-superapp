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

    private string $tempDir = '';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        Storage::fake('drive');
        DriveAccess::clearCache();
        DrRecoveryGate::clearForTests();

        $this->tempDir = storage_path('framework/testing/stage7_r3_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);
        config()->set('filesystems.archive_ops_dir', $this->tempDir . '/archive-ops');
    }

    protected function tearDown(): void
    {
        putenv('DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES');
        putenv('DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES');
        unset(
            $_ENV['DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES'],
            $_SERVER['DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES'],
            $_ENV['DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES'],
            $_SERVER['DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES']
        );

        if ($this->tempDir !== '' && is_dir($this->tempDir)) {
            $it = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($this->tempDir, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($it as $entry) {
                $entry->isDir() ? @rmdir($entry->getPathname()) : @unlink($entry->getPathname());
            }
            @rmdir($this->tempDir);
        }

        parent::tearDown();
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

    public function test_r3_staging_caps_match_official_upload_limit_and_fail_closed_without_reservation_leak(): void
    {
        // Konfigurasi aktual: staging cap 25 MiB per-file & 512 MiB aggregate (> 10 MiB max upload Cuti/Surat Tugas).
        $this->assertSame(26214400, PendingArchiveStagingService::perFileMaxBytes());
        $this->assertSame(536870912, PendingArchiveStagingService::aggregateMaxBytes());

        $env = $this->seedOfficeActor(100);
        $smallPath = 'cuti_scans/surat_izin/small-ok.pdf';
        $bigPath = 'cuti_scans/surat_izin/over-per-file.pdf';
        Storage::disk('local')->put($smallPath, str_repeat('A', 400));
        Storage::disk('local')->put($bigPath, str_repeat('B', 900));

        // 1. Per-file cap fail-closed tanpa reservation leak dan menjaga sumber asli tetap aman
        putenv('DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES=512');
        try {
            $seqBig = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', '501');
            $threwPerFile = false;
            try {
                PendingArchiveStagingService::stagePendingRevision('cuti', '501', $seqBig, 'local', $bigPath, 'big.pdf', $env['unit']->id, true);
            } catch (\RuntimeException $e) {
                $threwPerFile = str_contains($e->getMessage(), 'melebihi batas per-file');
            }
            $this->assertTrue($threwPerFile);
            $this->assertSame(0, DB::table('drive_archive_staging_reservations')->count());
            $this->assertTrue(Storage::disk('local')->exists($bigPath));
        } finally {
            putenv('DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES');
        }

        // 2. Aggregate cap fail-closed saat concurrent/overlapping replacement -> sumber lama aman, nol reservation leak
        putenv('DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES=600');
        try {
            $occupiedPath = 'cuti_scans/surat_izin/occupied.pdf';
            Storage::disk('local')->put($occupiedPath, str_repeat('C', 400));
            $seqOcc = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', '502');
            $stagedOcc = PendingArchiveStagingService::stagePendingRevision('cuti', '502', $seqOcc, 'local', $occupiedPath, 'occupied.pdf', $env['unit']->id, true);

            $leave = EmployeeLeaveRequest::create([
                'employee_id' => $env['employee']->id,
                'nomor_pengajuan' => 'CUTI-CAP-01',
                'tanggal_pengajuan' => '2026-10-04',
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'Uji batas agregat',
                'jumlah_hari' => 1,
                'tanggal_mulai' => '2026-10-08',
                'tanggal_selesai' => '2026-10-08',
                'alamat_menjalankan_cuti' => 'Samarinda',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $smallPath,
                'scan_surat_izin_nama' => 'small-ok.pdf',
            ]);
            $this->assertSame(1, DB::table('drive_archive_staging_reservations')->where('status', 'staged')->count());

            // File pengganti memicu staging smallPath (400 B) saat kapasitas terpakai 400 B -> 800 > 600 -> gagal, sumber lama utuh!
            $newPdf = UploadedFile::fake()->create('replacement.pdf', 1, 'application/pdf');
            $res = $this->actingAs($env['admin'], 'sanctum')
                ->post("/api/kepegawaian/employees/{$env['employee']->id}/leave-records/{$leave->id}", [
                    'tanggal_pengajuan' => '2026-10-04',
                    'jenis_cuti' => 'Cuti Tahunan',
                    'tanggal_mulai' => '2026-10-08',
                    'tanggal_selesai' => '2026-10-08',
                    'jumlah_hari' => 1,
                    'alasan_cuti' => 'Uji batas agregat',
                    'file_scan_surat_izin' => $newPdf,
                ], ['Accept' => 'application/json']);
            $this->assertGreaterThanOrEqual(400, $res->status());
            $this->assertSame($smallPath, $leave->fresh()->scan_surat_izin_path);
            $this->assertTrue(Storage::disk('local')->exists($smallPath));
            $this->assertTrue(Storage::disk('local')->exists($stagedOcc->staging_path));
            $this->assertSame(1, DB::table('drive_archive_staging_reservations')->whereIn('status', ['reserved', 'staged'])->count());
        } finally {
            putenv('DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES');
        }
    }

    public function test_r3_recover_interrupted_staging_and_crash_simulations_preserve_active_staging(): void
    {
        $env = $this->seedOfficeActor(100);
        $validSrc = 'cuti_scans/surat_izin/valid-src.pdf';
        Storage::disk('local')->put($validSrc, '%PDF-1.4 VALID_' . str_repeat('V', 120));

        // 1. Pre-copy crash: file sumber hilang sebelum staging -> gagal tanpa reservation leak
        $missingSeq = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', '601');
        $preCopyThrew = false;
        try {
            PendingArchiveStagingService::stagePendingRevision('cuti', '601', $missingSeq, 'local', 'cuti_scans/missing.pdf', 'missing.pdf', $env['unit']->id, true);
        } catch (\RuntimeException) {
            $preCopyThrew = true;
        }
        $this->assertTrue($preCopyThrew);
        $this->assertSame(0, DB::table('drive_archive_staging_reservations')->count());

        // 2. Active staged pending + valid source
        $seqActive = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', '602');
        $activePending = PendingArchiveStagingService::stagePendingRevision('cuti', '602', $seqActive, 'local', $validSrc, 'active.pdf', $env['unit']->id, true);

        // 3. Simulasi crash post-copy pre-commit: reserved kedaluwarsa + orphan staging file
        $orphanStaging = PendingArchiveStagingService::STAGING_PREFIX . '/cuti/603/rev1_orphan.bin';
        Storage::disk('local')->put($orphanStaging, 'orphaned-partial-bytes');
        DB::table('drive_archive_staging_reservations')->insert([
            'id' => (string) Str::uuid(),
            'source_module' => 'cuti',
            'source_id' => '603',
            'source_revision_seq' => 1,
            'unit_id' => $env['unit']->id,
            'staging_path' => $orphanStaging,
            'staging_sha256' => hash('sha256', 'orphaned-partial-bytes'),
            'size_bytes' => 22,
            'status' => 'reserved',
            'expires_at' => now()->subMinutes(5),
            'created_at' => now()->subMinutes(20),
            'updated_at' => now()->subMinutes(20),
        ]);

        // Unexpired active reserved (in-flight) -> TIDAK boleh dibersihkan paksa
        $inflightStaging = PendingArchiveStagingService::STAGING_PREFIX . '/cuti/604/rev1_inflight.bin';
        Storage::disk('local')->put($inflightStaging, 'inflight-bytes');
        $inflightId = (string) Str::uuid();
        DB::table('drive_archive_staging_reservations')->insert([
            'id' => $inflightId,
            'source_module' => 'cuti',
            'source_id' => '604',
            'source_revision_seq' => 1,
            'unit_id' => $env['unit']->id,
            'staging_path' => $inflightStaging,
            'staging_sha256' => hash('sha256', 'inflight-bytes'),
            'size_bytes' => 14,
            'status' => 'reserved',
            'expires_at' => now()->addMinutes(10),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $recovered = PendingArchiveStagingService::recoverInterruptedStaging();
        $this->assertSame(1, $recovered['aborted_reservations']);
        $this->assertSame(1, $recovered['cleaned_files']);
        $this->assertFalse(Storage::disk('local')->exists($orphanStaging));
        $this->assertTrue(Storage::disk('local')->exists($activePending->staging_path));
        $this->assertTrue(Storage::disk('local')->exists($validSrc));
        $this->assertTrue(Storage::disk('local')->exists($inflightStaging));
        $this->assertSame('reserved', DB::table('drive_archive_staging_reservations')->where('id', $inflightId)->value('status'));

        // 4. Post-stage pre-archive failure: job S3 write gagal -> staging & op manifest bertahan & sukses saat backfill
        $leave602 = EmployeeLeaveRequest::create([
            'employee_id' => $env['employee']->id,
            'nomor_pengajuan' => 'CUTI-602',
            'tanggal_pengajuan' => '2026-10-05',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Backfill crash recovery',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-09',
            'tanggal_selesai' => '2026-10-09',
            'alamat_menjalankan_cuti' => 'Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $validSrc,
            'scan_surat_izin_nama' => 'active.pdf',
        ]);
        DB::table('drive_archive_pending')->where('id', $activePending->id)->update([
            'source_id' => (string) $leave602->id,
        ]);
        $env['unit']->update(['storage_quota_bytes' => 1048576]);
        Storage::disk('local')->delete($validSrc);

        // Simulasikan disk drive gagal saat upload S3
        $origDriveCfg = config('filesystems.disks.drive');
        Storage::forgetDisk('drive');
        config()->set('filesystems.disks.drive', ['driver' => 's3', 'bucket' => '', 'endpoint' => 'http://127.0.0.1:9999']);
        $jobThrew = false;
        try {
            ArchiveOfficialDocument::dispatchSync('cuti', $leave602->id, 'local', $validSrc, 'active.pdf', $env['unit']->id, $env['user']->id, true, 'archive', null, $activePending->expected_source_sha256, $activePending->source_revision_seq);
        } catch (\Throwable) {
            $jobThrew = true;
        } finally {
            Storage::forgetDisk('drive');
            config()->set('filesystems.disks.drive', $origDriveCfg);
            Storage::fake('drive');
        }
        $this->assertTrue($jobThrew);
        $this->assertTrue(Storage::disk('local')->exists($activePending->staging_path));

        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));
        $this->assertSame(DriveArchivePending::STATUS_RESOLVED, $activePending->fresh()->status);
    }

    public function test_r3_out_of_order_historical_job_owning_office_retention_and_historical_quota_accounting(): void
    {
        $envA = $this->seedOfficeActor(1048576);
        $unitB = DriveUnit::create([
            'name' => 'SKW II Tenggarong',
            'slug' => 'skw-2-' . Str::random(4),
            'storage_quota_bytes' => 1048576,
        ]);
        $locB = Location::create([
            'code' => 'skw-2-' . Str::random(4),
            'name' => 'SKW II Tenggarong',
            'unit_kerja' => 'SKW II Tenggarong',
            'location_type' => Location::TYPE_SEKSI,
            'drive_unit_id' => $unitB->id,
            'is_active' => true,
        ]);

        $bytes1 = '%PDF-1.4 REV1_' . str_repeat('1', 450);
        $bytes2 = '%PDF-1.4 REV2_' . str_repeat('2', 650);
        $bytes3 = '%PDF-1.4 REV3_' . str_repeat('3', 500);
        $path1 = 'cuti_scans/surat_izin/ooo-rev1.pdf';
        $path2 = 'cuti_scans/surat_izin/ooo-rev2.pdf';
        $path3 = 'cuti_scans/surat_izin/ooo-rev3.pdf';
        Storage::disk('local')->put($path1, $bytes1);
        Storage::disk('local')->put($path2, $bytes2);
        Storage::disk('local')->put($path3, $bytes3);

        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $envA['employee']->id,
            'nomor_pengajuan' => 'CUTI-OOO-01',
            'tanggal_pengajuan' => '2026-10-06',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Out-of-order & transfer office',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-10',
            'tanggal_selesai' => '2026-10-10',
            'alamat_menjalankan_cuti' => 'Berau',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $path2,
            'scan_surat_izin_nama' => 'rev2.pdf',
        ]);

        $seq1 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        $seq2 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);

        // 1. Arsipkan seq=2 lebih dulu -> menjadi current archive
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $path2, 'rev2.pdf', $envA['unit']->id, $envA['user']->id, true, 'archive', null, hash('sha256', $bytes2), $seq2);
        $curAfterSeq2 = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->firstOrFail();
        $this->assertSame($seq2, (int) $curAfterSeq2->source_revision_seq);

        // 2. Job historis out-of-order seq=1 menyusul belakangan (allowHistoricalPending=true) -> diarsip historis tanpa merebut is_current_archive!
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $path1, 'rev1.pdf', $envA['unit']->id, $envA['user']->id, true, 'archive', null, hash('sha256', $bytes1), $seq1, true);
        $allFiles = DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $leave->id)->orderBy('id')->get();
        $this->assertCount(2, $allFiles);
        $this->assertSame($curAfterSeq2->id, DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->value('id'));
        $histRev1 = $allFiles->firstWhere('source_revision_seq', $seq1);
        $this->assertNotNull($histRev1);
        $this->assertFalse((bool) $histRev1->is_current_archive);
        $this->assertTrue((bool) $histRev1->is_locked_archive);

        // 3. Historical archive quota accounting: used_bytes menghitung baik arsip historis maupun current
        [$usedBytes] = DriveAccess::resolveUnitQuotaState($envA['unit']->id);
        $this->assertSame(strlen($bytes1) + strlen($bytes2), $usedBytes);

        // 4. Kuota penuh -> rev 3 masuk pending di Unit A (`is_latest_source_revision=true` sementara `DriveFile` current tetap rev 2)
        $envA['unit']->update(['storage_quota_bytes' => $usedBytes + 100]); // kurang untuk 500+ B rev 3
        $leave->update(['scan_surat_izin_path' => $path3, 'scan_surat_izin_nama' => 'rev3.pdf']);
        $seq3 = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        ArchiveOfficialDocument::dispatchSync('cuti', $leave->id, 'local', $path3, 'rev3.pdf', $envA['unit']->id, $envA['user']->id, true, 'archive', null, hash('sha256', $bytes3), $seq3);

        $pending3 = DriveArchivePending::where('source_module', 'cuti')
            ->where('source_id', (string) $leave->id)
            ->where('source_revision_seq', $seq3)
            ->firstOrFail();
        $this->assertSame(DriveArchivePending::STATUS_PENDING_QUOTA, $pending3->status);
        $this->assertTrue((bool) $pending3->is_latest_source_revision);
        $this->assertNull($pending3->archived_drive_file_id);
        $this->assertSame($envA['unit']->id, (int) $pending3->owning_office_unit_id);
        $this->assertSame($curAfterSeq2->id, DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->where('is_current_archive', true)->value('id'));

        // 5. Pegawai mutasi ke Unit B, lalu kuota Unit A dinaikkan & backfill berjalan -> arsip tetap milik Unit A!
        $envA['employee']->update([
            'location_id' => $locB->id,
            'satuan_kerja' => $locB->unit_kerja,
        ]);
        $envA['unit']->update(['storage_quota_bytes' => 1048576]);
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));

        $rev3Archived = DriveFile::where('source_module', 'cuti')
            ->where('source_id', (string) $leave->id)
            ->where('is_current_archive', true)
            ->firstOrFail();
        $this->assertSame($seq3, (int) $rev3Archived->source_revision_seq);
        $this->assertSame($envA['unit']->id, (int) $rev3Archived->unit_id);
        $this->assertSame($envA['unit']->id, (int) $rev3Archived->archive_owner_office_id);
        $this->assertSame($rev3Archived->id, (int) $pending3->fresh()->archived_drive_file_id);
        $this->assertFalse((bool) $curAfterSeq2->fresh()->is_current_archive);
        $this->assertSame($rev3Archived->id, (int) $curAfterSeq2->fresh()->superseded_by_file_id);
    }

    public function test_r3_concurrent_replacement_under_overlapping_transactions_preserves_distinct_revisions(): void
    {
        $env = $this->seedOfficeActor(1048576);
        $leave = EmployeeLeaveRequest::create([
            'employee_id' => $env['employee']->id,
            'nomor_pengajuan' => 'CUTI-CONC-01',
            'tanggal_pengajuan' => '2026-10-07',
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Concurrent replacement',
            'jumlah_hari' => 1,
            'tanggal_mulai' => '2026-10-11',
            'tanggal_selesai' => '2026-10-11',
            'alamat_menjalankan_cuti' => 'Berau',
            'status' => 'DISETUJUI',
        ]);

        // Simulasikan dua alokasi sequence konkuren sebelum job diproses
        $seqA = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        $seqB = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leave->id);
        $this->assertSame($seqA + 1, $seqB);

        $pA = 'cuti_scans/surat_izin/conc-a.pdf';
        $pB = 'cuti_scans/surat_izin/conc-b.pdf';
        $bA = '%PDF-1.4 CONC_A_' . str_repeat('X', 80);
        $bB = '%PDF-1.4 CONC_B_' . str_repeat('Y', 90);
        Storage::disk('local')->put($pA, $bA);
        Storage::disk('local')->put($pB, $bB);

        $env['unit']->update(['storage_quota_bytes' => 50]); // kuota penuh agar keduanya tertahan di staging
        $stA = PendingArchiveStagingService::stagePendingRevision('cuti', $leave->id, $seqA, 'local', $pA, 'conc-a.pdf', $env['unit']->id, true);
        $stB = PendingArchiveStagingService::stagePendingRevision('cuti', $leave->id, $seqB, 'local', $pB, 'conc-b.pdf', $env['unit']->id, true);

        $this->assertFalse((bool) $stA->fresh()->is_latest_source_revision);
        $this->assertTrue((bool) $stB->fresh()->is_latest_source_revision);
        $this->assertTrue(Storage::disk('local')->exists($stA->staging_path));
        $this->assertTrue(Storage::disk('local')->exists($stB->staging_path));

        $env['unit']->update(['storage_quota_bytes' => 1048576]);
        $leave->update(['scan_surat_izin_path' => $pB, 'scan_surat_izin_nama' => 'conc-b.pdf']);
        $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'cuti']));

        $archived = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leave->id)->orderBy('archive_revision')->get();
        $this->assertCount(2, $archived);
        $this->assertSame(hash('sha256', $bB), $archived->firstWhere('is_current_archive', true)?->content_sha256);
    }
}
