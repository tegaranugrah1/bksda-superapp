<?php

namespace Tests\Integration\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveShare;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DriveAccess;
use Illuminate\Console\Scheduling\Schedule;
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
 * Stage 3C Suite 5:
 * Seluruh 5 Artisan Commands + Scheduler withoutOverlapping + Audit Legacy Pre-Addendum `office_admin`
 * + Kompatibilitas Lintas Modul (Persuratan, Keuangan, Inventory, CMS, BMN) + Isolasi Bucket S3/RustFS.
 */
class Stage3cCommandsMigrationAndCrossModuleTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var list<string> */
    private array $tempManifestPaths = [];
    /** @var list<string> */
    private array $tempLegacyS3Keys = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage3c_commands_legacy_office_admin_audit_scheduler_and_cross_module_isolation(): void
    {
        $ctx = $this->beginStage3cSuite('commands-migration-crossmodule');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];

        try {
            $sa01 = $accounts['SA-01'];
            $admBalai = $accounts['ADM-BALAI'];
            $uBalai1 = $accounts['USR-BALAI-1'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1B = $accounts['USR-SKW1-2'];
            $uSpare = $accounts['TMP-04'];
            $uNoDrive = $accounts['TMP-05'];

            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];

            // -----------------------------------------------------------------
            // 1. Verifikasi 5 Artisan Commands
            // -----------------------------------------------------------------
            // (a) drive:backfill-archive — cek deskripsi (bebas BMN) & backfill idempoten Surat Tugas
            $commands = Artisan::all();
            $this->assertArrayHasKey('drive:backfill-archive', $commands);
            $backfillDesc = (string) $commands['drive:backfill-archive']->getDescription();
            $this->assertStringContainsString('Surat Tugas', $backfillDesc);
            $this->assertStringContainsString('Cuti', $backfillDesc);
            $this->assertStringNotContainsStringIgnoringCase('BMN', $backfillDesc);

            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $stPath = "surat-tugas/backfill-{$this->runId}.pdf";
            Storage::disk('local')->put($stPath, $pdfBytes);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $stPath);
            $st = AssignmentLetter::create([
                'nomor_surat' => "3C-BF-{$this->runId}",
                'maksud_tujuan' => 'Uji Backfill ST Stage 3C',
                'tanggal_mulai' => now()->toDateString(),
                'tanggal_selesai' => now()->toDateString(),
                'sumber_dana' => 'DIPA',
                'status' => 'approved',
                'file_surat_path' => $stPath,
                'created_by' => $uSkw1['user_id'],
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', $st->id);

            $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'st', '--limit' => 20]));
            $this->assertSame(1, DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $st->id)->count());
            // Idempotensi pada pemanggilan kedua
            $this->assertSame(0, Artisan::call('drive:backfill-archive', ['--module' => 'st', '--limit' => 20]));
            $this->assertSame(1, DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $st->id)->count());

            // Audit empiris --module=cuti pada command backfill (tanpa mengubah business logic command di Stage 3C)
            $backfillCutiException = null;
            try {
                Artisan::call('drive:backfill-archive', ['--module' => 'cuti', '--limit' => 5]);
            } catch (\Throwable $e) {
                $backfillCutiException = $e->getMessage();
            }

            // (b) drive:cleanup-uploads
            $staleKey = "staging/3c_stale_{$this->runId}.txt";
            Storage::disk('drive')->put($staleKey, 'stale-staging');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $staleKey);
            $activePersonal = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'keep-after-cleanup.txt', null, null);
            $expUp = DriveUpload::create([
                'id' => '3c_exp_' . bin2hex(random_bytes(4)),
                'unit_id' => $skw1UnitId,
                'user_id' => $uSkw1['user_id'],
                'filename' => 'stale.txt',
                's3_key' => $staleKey,
                'staging_s3_key' => $staleKey,
                'total_size_bytes' => 13,
                'parts_count' => 1,
                'status' => 'initiated',
                'expires_at' => now()->subHours(2),
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $expUp->id);
            $this->assertSame(0, Artisan::call('drive:cleanup-uploads'));
            $this->assertSame('aborted', (string) $expUp->fresh()->status);
            $this->assertFalse(Storage::disk('drive')->exists($staleKey));
            $this->assertTrue(Storage::disk('drive')->exists((string) $activePersonal['s3_key']));

            // (c) drive:purge-trash (hapus sampah >30 hari, pertahankan sampah baru & arsip terkunci)
            $oldTrash = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'old-trash.txt', null, null);
            $newTrash = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'new-trash.txt', null, null);
            $this->apiCall((int) $uSkw1['user_id'], 'DELETE', "/api/drive/file/{$oldTrash['id']}")->assertStatus(200);
            $this->apiCall((int) $uSkw1['user_id'], 'DELETE', "/api/drive/file/{$newTrash['id']}")->assertStatus(200);
            DriveFile::onlyTrashed()->whereKey($oldTrash['id'])->update(['deleted_at' => now()->subDays(45)]);

            // Simulasikan arsip terkunci sempat ber-deleted_at >30 hari -> wajib TIDAK tersentuh purge
            $stArchFile = DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $st->id)->firstOrFail();
            DriveFile::withTrashed()->whereKey($stArchFile->id)->update(['deleted_at' => now()->subDays(45)]);

            $this->assertSame(0, Artisan::call('drive:purge-trash', ['--days' => 30]));
            $this->assertNull(DriveFile::withTrashed()->find($oldTrash['id']));
            $this->assertFalse(Storage::disk('drive')->exists((string) $oldTrash['s3_key']));
            $this->assertNotNull(DriveFile::onlyTrashed()->find($newTrash['id']));
            $this->assertNotNull(DriveFile::withTrashed()->find($stArchFile->id));
            $this->assertTrue(Storage::disk('drive')->exists((string) $stArchFile->s3_key));
            DriveFile::withTrashed()->whereKey($stArchFile->id)->update(['deleted_at' => null]);

            // (d) employee:apply-lifecycle
            $empRot = Employee::findOrFail($uSkw1B['employee_id']);
            $tokBeforeCron = $this->tokenFor((int) $uSkw1B['user_id']);
            $empRot->update([
                'inactive_reason' => 'berhenti',
                'inactive_effective_date' => now()->subDay()->toDateString(),
            ]);
            $this->assertSame(0, Artisan::call('employee:apply-lifecycle'));
            $this->assertFalse((bool) User::findOrFail($uSkw1B['user_id'])->is_active);
            $this->rawTokenCall($tokBeforeCron, 'GET', '/api/drive?space=my')->assertStatus(401);

            // (e) drive:migrate-stage3b (--dry-run, --apply, idempoten, --rollback non-resurrection) + Legacy Pre-Addendum office_admin Audit
            $mgrShareId = DB::table('drive_shares')->insertGetId([
                'file_id' => $activePersonal['id'],
                'share_type' => 'internal',
                'user_id' => $uBalai1['user_id'],
                'role' => 'manager',
                'created_by' => $uSkw1['user_id'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $mgrShareId);

            DB::table('drive_unit_members')->updateOrInsert(
                ['drive_unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id']],
                ['role' => 'manager', 'created_at' => now(), 'updated_at' => now()]
            );

            // Legacy pre-addendum `office_admin` row TANPA grant IAM (`uSpare` adalah user biasa di drive)
            DB::table('drive_unit_members')->updateOrInsert(
                ['drive_unit_id' => $balaiUnitId, 'user_id' => $uSpare['user_id']],
                ['role' => DriveAccess::ROLE_OFFICE_ADMIN, 'created_at' => now(), 'updated_at' => now()]
            );
            DriveAccess::clearCache();

            // Runtime wajib fail-closed bagi legacy `office_admin` tanpa grant IAM & audit endpoint menandainya inkonsisten
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSpare['user_id']), $balaiUnitId));
            $this->apiCall((int) $uSpare['user_id'], 'GET', '/api/drive/admin/audit-logs')->assertStatus(403);
            $this->apiCall((int) $uSpare['user_id'], 'PUT', "/api/drive/admin/units/{$balaiUnitId}/quota", ['storage_quota_bytes' => 104857600])->assertStatus(403);
            $officeAdmList = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/drive/admin/office-admins')->assertStatus(200);
            $this->assertGreaterThanOrEqual(1, (int) $officeAdmList->json('inconsistent_count'));

            $drUnownedForm = DynamicForm::create([
                'title' => "Form Unowned Migrate 3C {$this->runId}",
                'slug' => "form-mig-3c-{$this->runId}",
                'created_by' => $uSkw1['user_id'],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $drUnownedForm->id);

            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--dry-run' => true]));
            $this->assertNotNull(DriveShare::find($mgrShareId), '--dry-run dilarang mengubah drive_shares.');

            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--apply' => true]));
            $applyJson = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($applyJson['manifest_path'])) {
                $this->tempManifestPaths[] = (string) $applyJson['manifest_path'];
            }

            $this->assertNull(DriveShare::find($mgrShareId));
            $this->assertNull(DB::table('drive_unit_members')->where('drive_unit_id', $skw1UnitId)->where('user_id', $uSkw1['user_id'])->first());
            $this->assertSame('editor', DriveAccess::unitRole(User::findOrFail($uSkw1['user_id']), \App\Models\DriveUnit::findOrFail($skw1UnitId)));
            $this->assertSame($skw1UnitId, (int) $drUnownedForm->fresh()->owning_unit_id);
            $this->assertSame($activePersonal['content_sha256'], (string) DriveFile::findOrFail($activePersonal['id'])->content_sha256);

            // Stage 6 6E: Legacy pre-addendum `office_admin` tanpa grant IAM otomatis dibersihkan saat --apply
            $legacyOfficeAdminStillInDb = DB::table('drive_unit_members')
                ->where('drive_unit_id', $balaiUnitId)
                ->where('user_id', $uSpare['user_id'])
                ->where('role', DriveAccess::ROLE_OFFICE_ADMIN)
                ->exists();
            $this->assertFalse($legacyOfficeAdminStillInDb, 'Workstream 6E: legacy office_admin tanpa grant IAM wajib dibersihkan oleh drive:migrate-stage3b.');

            // Idempotensi & --rollback non-resurrection
            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--apply' => true]));
            $apply2Json = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($apply2Json['manifest_path'])) {
                $this->tempManifestPaths[] = (string) $apply2Json['manifest_path'];
            }
            $this->assertSame(0, (int) ($apply2Json['summary']['legacy_manager_shares_removed'] ?? -1));
            $this->assertSame(0, (int) ($apply2Json['summary']['unit_members_downgraded_editor'] ?? -1));
            if ($this->tempManifestPaths !== []) {
                $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--rollback' => $this->tempManifestPaths[0]]));
                $rbJson = json_decode(trim(Artisan::output()), true) ?: [];
                $this->assertSame(0, (int) ($rbJson['resurrected_legacy_manager_privileges'] ?? -1));
                $this->assertNull(DriveShare::find($mgrShareId), 'Rollback dilarang menghidupkan kembali share role manager.');
            }

            // Bersihkan row legacy dummy sebelum cek akhir
            DB::table('drive_unit_members')->where('user_id', $uSpare['user_id'])->delete();
            DB::table('drive_unit_members')->where('user_id', $uSkw1['user_id'])->delete();

            // -----------------------------------------------------------------
            // 2. Scheduler `withoutOverlapping` Coverage
            // -----------------------------------------------------------------
            $schedule = $this->app->make(Schedule::class);
            $scheduledCommands = collect($schedule->events())->mapWithKeys(function ($event) {
                $cmd = (string) ($event->command ?? '');
                foreach (['drive:cleanup-uploads', 'drive:purge-trash', 'employee:apply-lifecycle'] as $needle) {
                    if (str_contains($cmd, $needle)) {
                        return [$needle => ['withoutOverlapping' => (bool) $event->withoutOverlapping, 'expression' => $event->expression]];
                    }
                }

                return [];
            })->all();

            foreach (['drive:cleanup-uploads', 'drive:purge-trash', 'employee:apply-lifecycle'] as $expectedCmd) {
                $this->assertArrayHasKey($expectedCmd, $scheduledCommands);
                $this->assertTrue($scheduledCommands[$expectedCmd]['withoutOverlapping'], "{$expectedCmd} wajib withoutOverlapping.");
            }

            // -----------------------------------------------------------------
            // 3. Kompatibilitas Lintas Modul (BMN, Persuratan, Keuangan, Inventory, CMS) & Isolasi Bucket
            // -----------------------------------------------------------------
            $this->apiCall((int) $sa01['user_id'], 'GET', '/api/bmn/ping')->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', '/api/surat/templates')->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', '/api/keuangan/spj')->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', '/api/inventory/ping')->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', '/api/cms/admin/informasi')->assertStatus(200);
            $this->anonApiCall('GET', '/api/cms/public/home')->assertStatus(200);

            // User TMP-05 (hanya modul kepegawaian) ditolak pada seluruh modul lain
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/bmn/ping')->assertStatus(403);
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/surat/templates')->assertStatus(403);
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/keuangan/spj')->assertStatus(403);
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/inventory/ping')->assertStatus(403);
            $this->apiCall((int) $uNoDrive['user_id'], 'GET', '/api/cms/admin/informasi')->assertStatus(403);

            // Isolasi Bucket S3 Legacy (`bksda-e2e-legacy`) vs Drive (`bksda-drive-e2e`)
            $legacyProbeKey = "e2e-isolation/probe-{$this->runId}.txt";
            $this->tempLegacyS3Keys[] = $legacyProbeKey;
            Storage::disk('s3')->put($legacyProbeKey, 'legacy-bucket-only');
            $this->assertTrue(Storage::disk('s3')->exists($legacyProbeKey));
            $this->assertFalse(Storage::disk('drive')->exists($legacyProbeKey));
            $this->assertFalse(Storage::disk('s3')->exists((string) $activePersonal['s3_key']));

            $this->recorder->record([
                'tc_id' => 'TC-3C-COMMANDS-MIGRATION-CROSSMODULE',
                'req_ref' => '5 Artisan Commands + Scheduler + Legacy office_admin Audit + Cross-Module + Bucket Isolation',
                'to_be_status' => 'PASS',
                'actor' => 'Artisan CLI / SA-01 / Multi-Module Actors',
                'endpoint' => 'Artisan + /api/{bmn,surat,keuangan,inventory,cms} + RustFS dual buckets',
                'http_status' => 200,
                'side_effects' => [
                    'backfill_description' => $backfillDesc,
                    'backfill_cuti_exception' => $backfillCutiException,
                    'legacy_office_admin_fail_closed_runtime' => true,
                    'legacy_office_admin_untouched_by_migrate_cmd' => $legacyOfficeAdminStillInDb,
                    'scheduler_events' => $scheduledCommands,
                ],
                'notes' => '5 command, scheduler withoutOverlapping, audit legacy office_admin tanpa IAM grant, kompatibilitas 5 modul, & isolasi bucket lulus.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach ($this->tempLegacyS3Keys as $k) {
                if (Storage::disk('s3')->exists($k)) {
                    Storage::disk('s3')->delete($k);
                }
            }
            foreach ($this->tempManifestPaths as $mp) {
                if (is_file($mp)) {
                    @unlink($mp);
                }
            }
            DB::table('drive_unit_members')->whereIn('user_id', array_values(array_column($accounts, 'user_id')))->delete();
            $this->finishStage3cCleanup($cursors);
        }

        $this->assertStage3cClean();
    }
}
