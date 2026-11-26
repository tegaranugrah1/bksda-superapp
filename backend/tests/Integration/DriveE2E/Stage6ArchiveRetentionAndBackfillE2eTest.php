<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeave;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Security\DriveAccess;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\TestCase;

/**
 * Workstream 6C — Official Cuti Archive Retention (Opsi A) + Backfill Cuti E2E Verification.
 */
class Stage6ArchiveRetentionAndBackfillE2eTest extends TestCase
{
    use Stage3bTestHelpers;

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function cuti_disetujui_cancel_and_soft_delete_retain_locked_archive_and_backfill_is_idempotent(): void
    {
        $ctx = $this->beginStage3cSuite('stage6c-archive-retention');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];

        $orphanEmpIds = [];
        $localFiles = [];

        try {
            $sa01 = $accounts['SA-01'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admBalai = $accounts['ADM-BALAI'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1B = $accounts['USR-SKW1-2'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];

            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$admSkw1['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive', 'kepegawaian'],
                'module_roles' => ['drive' => 'admin', 'kepegawaian' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ])->assertStatus(200);

            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $expectedSha = hash('sha256', $pdfBytes);

            // Ensure yearly leave balance row exists for deterministic idempotent balance assertion
            $year = (int) now()->addDays(40)->format('Y');
            $leaveBalance = EmployeeLeave::forEmployeeYear((int) $uSkw1['employee_id'], $year);
            $leaveBalance->save();
            $initialUsed = (int) $leaveBalance->cuti_terpakai_n0;

            // 1. Cuti Tahunan DISETUJUI + soft-delete via adminDestroy -> arsip resmi & RustFS tetap ada, saldo pulih 1x
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $c1 = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records",
                [
                    'nomor_pengajuan' => "6C-DESTROY-{$this->runId}",
                    'tanggal_pengajuan' => now()->toDateString(),
                    'jenis_cuti' => 'Cuti Tahunan',
                    'alasan_cuti' => 'Retensi Opsi A adminDestroy',
                    'jumlah_hari' => 2,
                    'tanggal_mulai' => now()->addDays(40)->toDateString(),
                    'tanggal_selesai' => now()->addDays(41)->toDateString(),
                    'status' => 'DISETUJUI',
                    'file_scan_surat_izin' => UploadedFile::fake()->createWithContent('cuti-6c-1.pdf', $pdfBytes),
                ],
                ['Accept' => 'application/json']
            );
            $c1->assertStatus(201);
            $c1Id = (int) $c1->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $c1Id);
            $c1Model = EmployeeLeaveRequest::findOrFail($c1Id);
            if ($c1Model->scan_surat_izin_path) {
                $localFiles[] = (string) $c1Model->scan_surat_izin_path;
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', (string) $c1Model->scan_surat_izin_path);
            }

            $df1 = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $c1Id)->firstOrFail();
            $this->assertTrue((bool) $df1->is_locked_archive);
            $this->assertNull($df1->user_id);
            $this->assertSame($skw1UnitId, (int) $df1->unit_id);

            $leaveBalance->refresh();
            $this->assertSame($initialUsed + 2, (int) $leaveBalance->cuti_terpakai_n0);

            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/kepegawaian/leave-requests/{$c1Id}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/kepegawaian/leave-requests/{$c1Id}")->assertStatus(404);

            $leaveBalance->refresh();
            $this->assertSame($initialUsed, (int) $leaveBalance->cuti_terpakai_n0, 'Saldo cuti wajib pulih idempoten tepat 1x.');

            $df1After = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $c1Id)->first();
            $this->assertNotNull($df1After, 'Arsip resmi cuti DISETUJUI wajib dipertahankan setelah soft-delete.');
            $this->assertTrue((bool) $df1After->is_locked_archive);
            $this->assertSame($expectedSha, hash('sha256', (string) Storage::disk('drive')->get((string) $df1After->s3_key)));
            $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$df1After->id}/url")->assertStatus(200);
            $this->apiCall((int) $uSkw1B['user_id'], 'GET', "/api/drive/files/{$df1After->id}/url")->assertStatus(403);
            $this->apiCall((int) $admBalai['user_id'], 'GET', "/api/drive/files/{$df1After->id}/url")->assertStatus(403);

            // 2. Cuti DISETUJUI dibatalkan statusnya (DISETUJUI -> DITOLAK) & delete via destroyRecord -> arsip tetap aman
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $c2 = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records",
                [
                    'nomor_pengajuan' => "6C-CANCEL-{$this->runId}",
                    'tanggal_pengajuan' => now()->toDateString(),
                    'jenis_cuti' => 'Cuti Tahunan',
                    'alasan_cuti' => 'Retensi Opsi A cancel + destroyRecord',
                    'jumlah_hari' => 1,
                    'tanggal_mulai' => now()->addDays(43)->toDateString(),
                    'tanggal_selesai' => now()->addDays(43)->toDateString(),
                    'status' => 'DISETUJUI',
                    'file_scan_surat_izin' => UploadedFile::fake()->createWithContent('cuti-6c-2.pdf', $pdfBytes),
                ],
                ['Accept' => 'application/json']
            );
            $c2->assertStatus(201);
            $c2Id = (int) $c2->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $c2Id);
            $c2Model = EmployeeLeaveRequest::findOrFail($c2Id);
            if ($c2Model->scan_surat_izin_path) {
                $localFiles[] = (string) $c2Model->scan_surat_izin_path;
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', (string) $c2Model->scan_surat_izin_path);
            }

            $this->apiCall((int) $admSkw1['user_id'], 'PUT', "/api/kepegawaian/leave-requests/{$c2Id}/status", [
                'status' => 'DITOLAK',
                'catatan_atasan' => 'Dibatalkan uji retensi Stage 6C',
            ])->assertStatus(200);
            $leaveBalance->refresh();
            $this->assertSame($initialUsed, (int) $leaveBalance->cuti_terpakai_n0);

            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records/{$c2Id}")->assertStatus(200);
            $df2After = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $c2Id)->first();
            $this->assertNotNull($df2After);
            $this->assertTrue((bool) $df2After->is_locked_archive);
            $this->assertTrue(Storage::disk('drive')->exists((string) $df2After->s3_key));

            // 3. Draft non-resmi (PENGAJUAN) -> penghapusan draft tetap membersihkan arsip draft & RustFS object
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $cDraft = $this->withToken($this->tokenFor((int) $admSkw1['user_id']))->post(
                "/api/kepegawaian/employees/{$uSkw1['employee_id']}/leave-records",
                [
                    'nomor_pengajuan' => "6C-DRAFT-{$this->runId}",
                    'tanggal_pengajuan' => now()->toDateString(),
                    'jenis_cuti' => 'Cuti Sakit',
                    'alasan_cuti' => 'Draft non-resmi harus terhapus',
                    'jumlah_hari' => 1,
                    'tanggal_mulai' => now()->addDays(45)->toDateString(),
                    'tanggal_selesai' => now()->addDays(45)->toDateString(),
                    'status' => 'PENGAJUAN',
                    'file_scan_surat_izin' => UploadedFile::fake()->createWithContent('cuti-6c-draft.pdf', $pdfBytes),
                ],
                ['Accept' => 'application/json']
            );
            $cDraft->assertStatus(201);
            $cDraftId = (int) $cDraft->json('data.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $cDraftId);
            $draftDrive = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $cDraftId)->firstOrFail();
            $this->assertFalse((bool) $draftDrive->is_locked_archive);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/kepegawaian/leave-requests/{$cDraftId}")->assertStatus(200);
            $this->assertNull(DriveFile::withTrashed()->find($draftDrive->id));
            $this->assertFalse(Storage::disk('drive')->exists((string) $draftDrive->s3_key));

            // 4. Backfill Cuti (--dry-run, apply idempotent, ambiguous historical office -> MANUAL_REVIEW_REQUIRED)
            $bfPathValid = "cuti_scans/surat_izin/bf_valid_{$this->runId}.pdf";
            Storage::disk('local')->put($bfPathValid, $pdfBytes);
            $localFiles[] = $bfPathValid;
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $bfPathValid);

            $bfReqValid = EmployeeLeaveRequest::create([
                'employee_id' => $uSkw1['employee_id'],
                'nomor_pengajuan' => "6C-BF-OK-{$this->runId}",
                'tanggal_pengajuan' => now()->toDateString(),
                'jenis_cuti' => 'Cuti Alasan Penting',
                'alasan_cuti' => 'Backfill SKW1',
                'jumlah_hari' => 1,
                'tanggal_mulai' => now()->addDays(50)->toDateString(),
                'tanggal_selesai' => now()->addDays(50)->toDateString(),
                'alamat_menjalankan_cuti' => 'Berau',
                'telepon' => '081200000001',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $bfPathValid,
                'scan_surat_izin_nama' => 'bf-skw1.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $bfReqValid->id);

            $empAmb = Employee::create([
                'nip' => '19988800' . substr(preg_replace('/\D/', '', uniqid('', true)) ?: '1122334455', 0, 10),
                'nama_lengkap' => "Historical Ambiguous {$this->runId}",
                'location_id' => null,
                'satuan_kerja' => null,
                'is_active' => true,
            ]);
            $orphanEmpIds[] = $empAmb->id;
            $bfPathAmb = "cuti_scans/surat_izin/bf_amb_{$this->runId}.pdf";
            Storage::disk('local')->put($bfPathAmb, $pdfBytes);
            $localFiles[] = $bfPathAmb;
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $bfPathAmb);

            $bfReqAmb = EmployeeLeaveRequest::create([
                'employee_id' => $empAmb->id,
                'nomor_pengajuan' => "6C-BF-AMB-{$this->runId}",
                'tanggal_pengajuan' => now()->toDateString(),
                'jenis_cuti' => 'Cuti Sakit',
                'alasan_cuti' => 'Backfill Kantor Ambigu',
                'jumlah_hari' => 1,
                'tanggal_mulai' => now()->addDays(52)->toDateString(),
                'tanggal_selesai' => now()->addDays(52)->toDateString(),
                'alamat_menjalankan_cuti' => 'Samarinda',
                'telepon' => '081200000002',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $bfPathAmb,
                'scan_surat_izin_nama' => 'bf-ambig.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $bfReqAmb->id);

            // --dry-run menulis 0 baris DB & melaporkan MANUAL_REVIEW_REQUIRED
            $exitDry = Artisan::call('drive:backfill-archive', ['--module' => 'cuti', '--limit' => 50, '--dry-run' => true]);
            $dryOut = Artisan::output();
            $this->assertSame(0, $exitDry);
            $this->assertStringContainsString('MANUAL_REVIEW_REQUIRED', $dryOut);
            $this->assertNull(DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $bfReqValid->id)->first());
            $this->assertNull(DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $bfReqAmb->id)->first());

            // Apply backfill
            $exitApply = Artisan::call('drive:backfill-archive', ['--module' => 'cuti', '--limit' => 50]);
            $this->assertSame(0, $exitApply);

            $bfValidDf = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $bfReqValid->id)->firstOrFail();
            $this->assertTrue((bool) $bfValidDf->is_locked_archive);
            $this->assertNull($bfValidDf->user_id);
            $this->assertSame($skw1UnitId, (int) $bfValidDf->unit_id);
            $this->assertNull($bfValidDf->archive_review_status);

            $bfAmbDf = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $bfReqAmb->id)->firstOrFail();
            $this->assertTrue((bool) $bfAmbDf->is_locked_archive);
            $this->assertNull($bfAmbDf->user_id);
            $this->assertNull($bfAmbDf->unit_id);
            $this->assertSame('MANUAL_REVIEW_REQUIRED', (string) $bfAmbDf->archive_review_status);

            // Re-run harus 100% idempoten
            $exitRepeat = Artisan::call('drive:backfill-archive', ['--module' => 'cuti', '--limit' => 50]);
            $this->assertSame(0, $exitRepeat);
            $this->assertSame(1, DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $bfReqValid->id)->count());
            $this->assertSame(1, DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $bfReqAmb->id)->count());
        } finally {
            foreach ($localFiles as $lp) {
                Storage::disk('local')->delete($lp);
            }
            $this->finishStage3cCleanup($cursors);
            foreach ($orphanEmpIds as $eid) {
                EmployeeLeaveRequest::withTrashed()->where('employee_id', $eid)->forceDelete();
                Employee::withTrashed()->whereKey($eid)->forceDelete();
            }
        }

        $this->assertStage3cClean();
    }
}
