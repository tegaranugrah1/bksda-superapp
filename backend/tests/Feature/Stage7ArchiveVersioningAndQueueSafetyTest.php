<?php

namespace Tests\Feature;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrRecoveryGatePausedException;
use App\Support\Security\DriveAccess;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Support\SyntheticPdf;
use Tests\TestCase;

class Stage7ArchiveVersioningAndQueueSafetyTest extends TestCase
{
    use RefreshDatabase;

    private ?string $tempGateDir = null;

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('drive');
        Storage::fake('local');
        Storage::fake('public');
        DriveAccess::clearCache();
        DrRecoveryGate::clearForTests();

        foreach (['DRIVE_DR_RECOVERY_STATE_PATH', 'DRIVE_DR_STATE_HMAC_KEY', 'DRIVE_DR_MANIFEST_HMAC_KEY'] as $key) {
            $this->savedEnv[$key] = getenv($key);
        }
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();
        DriveAccess::clearCache();

        foreach ($this->savedEnv as $key => $val) {
            if ($val === false) {
                putenv($key);
                unset($_ENV[$key], $_SERVER[$key]);
            } else {
                putenv("{$key}={$val}");
                $_ENV[$key] = $val;
                $_SERVER[$key] = $val;
            }
        }

        if ($this->tempGateDir && is_dir($this->tempGateDir)) {
            foreach (glob($this->tempGateDir . '/*') ?: [] as $f) {
                @unlink($f);
            }
            @rmdir($this->tempGateDir);
        }

        parent::tearDown();
    }

    private function setEnvVar(string $key, string $value): void
    {
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    public function test_archive_versioning_db_constraints_and_fail_closed_rollback(): void
    {
        $unit = DriveUnit::firstOrCreate(
            ['slug' => 'balai-samarinda'],
            ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 1024 * 1024 * 100]
        );

        // Existing/first current archive row
        $rev1 = DriveFile::create([
            'unit_id' => $unit->id,
            'archive_owner_office_id' => $unit->id,
            'name' => 'SK_Cuti_01.pdf',
            's3_key' => 'system_archive/2026/cuti/101_SK_Cuti_01.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 128,
            'content_sha256' => hash('sha256', 'v1'),
            'source_module' => 'cuti',
            'source_id' => '101',
            'is_locked_archive' => true,
        ]);
        $rev1->refresh();

        $this->assertSame(1, (int) $rev1->archive_revision);
        $this->assertTrue((bool) $rev1->is_current_archive);

        // Invariant: partial unique index menolak baris ke-2 dengan is_current_archive = true untuk sumber sama
        $duplicateCurrentBlocked = false;
        try {
            DriveFile::create([
                'unit_id' => $unit->id,
                'archive_owner_office_id' => $unit->id,
                'name' => 'SK_Cuti_01_dup.pdf',
                's3_key' => 'system_archive/2026/cuti/101_dup.pdf',
                'mime_type' => 'application/pdf',
                'size_bytes' => 128,
                'source_module' => 'cuti',
                'source_id' => '101',
                'archive_revision' => 2,
                'is_current_archive' => true,
                'is_locked_archive' => true,
            ]);
        } catch (QueryException) {
            $duplicateCurrentBlocked = true;
        }
        $this->assertTrue($duplicateCurrentBlocked, 'Partial unique index harus menolak 2 current archive untuk sumber sama.');

        // Invariant: modul non-official (dereporting) dilarang di level DB memiliki revisi historis
        $nonOfficialHistoricalBlocked = false;
        try {
            DriveFile::create([
                'unit_id' => $unit->id,
                'name' => 'DeReporting_Old.pdf',
                's3_key' => 'units/balai-samarinda/dereporting/old.pdf',
                'mime_type' => 'application/pdf',
                'size_bytes' => 64,
                'source_module' => 'dereporting',
                'source_id' => '55',
                'archive_revision' => 1,
                'is_current_archive' => false,
                'is_locked_archive' => false,
            ]);
        } catch (QueryException) {
            $nonOfficialHistoricalBlocked = true;
        }
        $this->assertTrue($nonOfficialHistoricalBlocked, 'Modul dereporting tidak boleh memiliki archive historis.');

        // Jika rev1 ditandai historis + rev2 dibuat current -> sah untuk cuti, dan migration down() wajib fail-closed
        $rev1->update(['is_current_archive' => false, 'superseded_at' => now()]);
        $rev2 = DriveFile::create([
            'unit_id' => $unit->id,
            'archive_owner_office_id' => $unit->id,
            'name' => 'SK_Cuti_01.pdf',
            's3_key' => 'system_archive/2026/cuti/101_rev2_SK_Cuti_01.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 256,
            'content_sha256' => hash('sha256', 'v2'),
            'source_module' => 'cuti',
            'source_id' => '101',
            'archive_revision' => 2,
            'is_current_archive' => true,
            'is_locked_archive' => true,
        ]);
        $rev1->update(['superseded_by_file_id' => $rev2->id]);

        $migration = require database_path('migrations/2026_11_27_000002_add_official_archive_versioning_to_drive_files.php');
        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('Rollback diblokir');
        $migration->down();
    }

    public function test_official_archive_revision_workflow_immutability_quota_visibility_and_admin_history_scope(): void
    {
        $balai = DriveUnit::firstOrCreate(
            ['slug' => 'balai-samarinda'],
            ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 1024 * 1024 * 100]
        );
        $skw1 = DriveUnit::firstOrCreate(
            ['slug' => 'skw-1-berau'],
            ['name' => 'SKW I Berau', 'storage_quota_bytes' => 1024 * 1024 * 100]
        );

        $balaiLoc = Location::where('drive_unit_id', $balai->id)
            ->where('location_type', Location::TYPE_BALAI)
            ->where('is_active', true)
            ->first()
            ?: Location::create([
                'location_type' => Location::TYPE_BALAI,
                'unit_kerja' => 'Balai KSDA Kaltim',
                'drive_unit_id' => $balai->id,
                'name' => 'Kantor Balai Samarinda',
                'code' => 'BALAI-SMR-' . Str::random(4),
                'is_active' => true,
            ]);

        $superAdmin = User::create([
            'name' => 'Super Admin',
            'username' => '198001012005011001',
            'email' => 'superadmin@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'super_admin',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'is_active' => true,
        ]);

        $adminBalai = User::create([
            'name' => 'Admin Kantor Balai',
            'username' => '198502022010011002',
            'email' => 'adminbalai@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'admin'],
            'is_active' => true,
        ]);
        Employee::create([
            'nip' => $adminBalai->username,
            'nama_lengkap' => 'Admin Kantor Balai',
            'satuan_kerja' => 'Balai KSDA Kaltim',
            'location_id' => $balaiLoc->id,
            'is_active' => true,
        ]);
        DB::table('drive_unit_members')->insert([
            'drive_unit_id' => $balai->id,
            'user_id' => $adminBalai->id,
            'role' => DriveAccess::ROLE_OFFICE_ADMIN,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $regularUser = User::create([
            'name' => 'Pegawai Biasa',
            'username' => '199203032019011003',
            'email' => 'user@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'is_active' => true,
        ]);
        Employee::create([
            'nip' => $regularUser->username,
            'nama_lengkap' => 'Pegawai Biasa',
            'satuan_kerja' => 'Balai KSDA Kaltim',
            'location_id' => $balaiLoc->id,
            'is_active' => true,
        ]);

        // File pribadi user tidak boleh bocor ke /api/drive/admin/archive-history
        $personalFolder = DriveFolder::create([
            'unit_id' => null,
            'user_id' => $regularUser->id,
            'name' => 'Pribadi Rahasia',
        ]);
        DriveFile::create([
            'unit_id' => null,
            'folder_id' => $personalFolder->id,
            'user_id' => $regularUser->id,
            'name' => 'catatan-pribadi.pdf',
            's3_key' => 'personal/' . $regularUser->id . '/catatan.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 90,
            'source_module' => null,
            'source_id' => null,
            'is_locked_archive' => false,
        ]);

        $stUuid = (string) Str::uuid();
        $pdfV1 = SyntheticPdf::document('Surat Tugas revision 1');
        $pdfV2 = SyntheticPdf::document('Surat Tugas revision 2');
        Storage::disk('local')->put('st/st_v1.pdf', $pdfV1);
        Storage::disk('local')->put('st/st_v2.pdf', $pdfV2);

        // 1. Arsip pertama -> rev1
        (new ArchiveOfficialDocument('surat_tugas', $stUuid, 'local', 'st/st_v1.pdf', 'ST-2026-01.pdf', $balai->id, $superAdmin->id, false))->handle();

        // 2. Pengarsipan ulang konten identik -> idempotent no-op
        (new ArchiveOfficialDocument('surat_tugas', $stUuid, 'local', 'st/st_v1.pdf', 'ST-2026-01.pdf', $balai->id, $superAdmin->id, true, 'archive', 'no-op check'))->handle();
        $this->assertSame(1, DriveFile::where('source_module', 'surat_tugas')->where('source_id', $stUuid)->count());

        // 3. Revisi ke-2 dengan konten baru -> non-overwrite key _rev2_, rev1 dipertahankan historis
        (new ArchiveOfficialDocument('surat_tugas', $stUuid, 'local', 'st/st_v2.pdf', 'ST-2026-01.pdf', $balai->id, $superAdmin->id, true, 'archive', 'Perbaikan lampiran pegawai'))->handle();

        // Tambahkan 1 arsip SKW I untuk verifikasi isolasi kantor Admin Kantor
        Storage::disk('local')->put('st/skw1_v1.pdf', SyntheticPdf::document('SKW1'));
        $skwStUuid = (string) Str::uuid();
        (new ArchiveOfficialDocument('surat_tugas', $skwStUuid, 'local', 'st/skw1_v1.pdf', 'ST-SKW1.pdf', $skw1->id, $superAdmin->id, false))->handle();

        $allRevisions = DriveFile::where('source_module', 'surat_tugas')
            ->where('source_id', $stUuid)
            ->orderBy('archive_revision')
            ->get();
        $this->assertCount(2, $allRevisions);

        [$rev1, $rev2] = [$allRevisions[0], $allRevisions[1]];
        $this->assertSame(1, (int) $rev1->archive_revision);
        $this->assertFalse((bool) $rev1->is_current_archive);
        $this->assertNotNull($rev1->superseded_at);
        $this->assertSame((int) $rev2->id, (int) $rev1->superseded_by_file_id);
        $this->assertTrue(Storage::disk('drive')->exists($rev1->s3_key), 'Objek S3 revisi lama harus dipertahankan.');

        $this->assertSame(2, (int) $rev2->archive_revision);
        $this->assertTrue((bool) $rev2->is_current_archive);
        $this->assertStringContainsString('_rev2_', $rev2->s3_key);
        $this->assertNotSame($rev1->s3_key, $rev2->s3_key);
        $this->assertSame('Perbaikan lampiran pegawai', $rev2->replacement_reason);
        $this->assertTrue(Storage::disk('drive')->exists($rev2->s3_key));

        // Quota tetap menjumlahkan seluruh revisi arsip resmi
        $this->assertSame(strlen($pdfV1) + strlen($pdfV2), $balai->usedStorageBytes());

        // Tampilan Drive normal & ZIP hanya menampilkan revisi current
        $this->actingAs($adminBalai);
        $driveRes = $this->getJson("/api/drive?space={$balai->id}&folder_id={$rev2->folder_id}")->assertStatus(200);
        $listedIds = array_column($driveRes->json('files'), 'id');
        $this->assertSame([(int) $rev2->id], $listedIds);

        $zipTokenRes = $this->postJson("/api/drive/folders/{$rev2->folder_id}/zip-token")->assertStatus(200);
        $this->assertSame(1, (int) $zipTokenRes->json('included_files'));

        // Mutasi / share / move / trash / force delete terhadap arsip historis wajib ditolak
        $this->actingAs($superAdmin);
        $this->putJson("/api/drive/file/{$rev1->id}/rename", ['name' => 'ubah.pdf'])->assertStatus(403);
        $this->deleteJson("/api/drive/file/{$rev1->id}")->assertStatus(403);
        $this->deleteJson("/api/drive/file/{$rev1->id}/force")->assertStatus(404);
        $this->postJson("/api/drive/files/{$rev1->id}/move", ['target_unit_id' => $balai->id, 'target_folder_id' => $rev2->folder_id])->assertStatus(403);
        $this->postJson("/api/drive/files/{$rev1->id}/shares", ['share_type' => 'public'])->assertStatus(403);

        // Endpoint admin archive-history: Super Admin melihat semua kantor
        $superHist = $this->getJson('/api/drive/admin/archive-history')->assertStatus(200);
        $superSourceIds = array_column($superHist->json('data'), 'source_id');
        $this->assertContains($stUuid, $superSourceIds);
        $this->assertContains($skwStUuid, $superSourceIds);
        $this->assertNotContains('catatan-pribadi.pdf', array_column($superHist->json('data'), 'name'));

        // Admin Kantor hanya melihat kantornya sendiri & 403 untuk kantor lain
        $this->actingAs($adminBalai);
        $balaiHist = $this->getJson('/api/drive/admin/archive-history')->assertStatus(200);
        $balaiSourceIds = array_column($balaiHist->json('data'), 'source_id');
        $this->assertContains($stUuid, $balaiSourceIds);
        $this->assertNotContains($skwStUuid, $balaiSourceIds);
        $this->getJson("/api/drive/admin/archive-history?unit_id={$skw1->id}")->assertStatus(403);

        // User biasa wajib ditolak 403
        $this->actingAs($regularUser);
        $this->getJson('/api/drive/admin/archive-history')->assertStatus(403);
    }

    public function test_database_queue_worker_pauses_archive_job_without_incrementing_attempts_or_failing_when_dr_gate_locked(): void
    {
        $this->tempGateDir = storage_path('framework/testing/stage7_q_' . Str::random(8));
        mkdir($this->tempGateDir, 0775, true);
        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempGateDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', 'stage7-queue-state-hmac-key-unique-2026');
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', 'stage7-queue-manifest-hmac-key-unique-2026');

        DrRecoveryGate::enterRecovery('stage7.test', 'testing', 'sqlite_test');
        $this->assertTrue(DrRecoveryGate::isLocked());

        config(['queue.default' => 'database']);

        $unit = DriveUnit::firstOrCreate(
            ['slug' => 'balai-samarinda'],
            ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 1024 * 1024 * 10]
        );
        Storage::disk('local')->put('st/queued.pdf', SyntheticPdf::document('Queued document'));

        ArchiveOfficialDocument::dispatch('surat_tugas', (string) Str::uuid(), 'local', 'st/queued.pdf', 'ST-Q.pdf', $unit->id, null, false)
            ->onConnection('database');

        $this->assertSame(1, DB::table('jobs')->count());
        $beforeJob = DB::table('jobs')->first();
        $this->assertSame(0, (int) $beforeJob->attempts);

        // Eksekusi worker 1x saat DR gate LOCKED -> tidak masuk failed_jobs & attempts tetap 0
        Artisan::call('queue:work', [
            'connection' => 'database',
            '--once' => true,
            '--tries' => 3,
        ]);

        $this->assertSame(0, DB::table('failed_jobs')->count(), 'Job arsip tidak boleh dipindah ke failed_jobs saat DR lock.');
        $this->assertSame(1, DB::table('jobs')->count(), 'Job arsip harus tetap berada di antrean jobs.');
        $afterJob = DB::table('jobs')->first();
        $this->assertSame(0, (int) $afterJob->attempts, 'Attempts tidak boleh bertambah saat job ditunda karena DR Recovery Gate.');
        $this->assertNull($afterJob->reserved_at);
        $this->assertGreaterThan((int) $beforeJob->available_at, (int) $afterJob->available_at);

        // Eksekusi handle() langsung juga wajib melempar DrRecoveryGatePausedException
        $this->expectException(DrRecoveryGatePausedException::class);
        (new ArchiveOfficialDocument('surat_tugas', '999', 'local', 'st/queued.pdf', 'ST-Q.pdf', $unit->id, null, false))->handle();
    }
}
