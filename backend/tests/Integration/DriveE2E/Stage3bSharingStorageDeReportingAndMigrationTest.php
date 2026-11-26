<?php

namespace Tests\Integration\DriveE2E;

use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Support\Security\DriveAccess;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\Stage3aEvidenceRecorder;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Stage 3B TO-BE Suite 3:
 * - Kebijakan tunggal Public Share (create & resolve), TTL presigned URL pendek, Cache-Control: no-store, & AuditLog lengkap
 * - Promosi key upload staging -> final + SHA-256 + CleanupDriveUploadsCommand aman terhadap file terkomit
 * - DeReporting `owning_unit_id`, `is_global_form`, & `shareResponseFolder()` scoped
 * - Migrasi `drive:migrate-stage3b` (`--dry-run`, `--apply` idempoten, `--rollback` non-resurrection, zero touch file pribadi)
 */
class Stage3bSharingStorageDeReportingAndMigrationTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var array<int, string> */
    private array $tempManifestPaths = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
    }

    #[Test]
    public function stage3b_enforces_sharing_staging_storage_dereporting_and_safe_idempotent_migration(): void
    {
        $this->runId = 'stage3b_stor_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('sharing-storage-dereporting-migration', $this->runId, 'stage3b');
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        $auditCursor = (int) (DB::table('audit_logs')->max('id') ?? 0);
        $folderCursor = (int) (DB::table('drive_folders')->max('id') ?? 0);
        $fileCursor = (int) (DB::table('drive_files')->max('id') ?? 0);
        $shareCursor = (int) (DB::table('drive_shares')->max('id') ?? 0);

        try {
            $topology = OrganizationDiscovery::discoverAndValidate();
            $prov = AccountRegistryBuilder::provision($this->runId, true);
            $this->assertCount(47, $prov['accounts']);
            foreach ($prov['credentials'] as $cred) {
                $this->recorder->registerSecrets([$cred['password']]);
            }

            IntegrityAndCleanupService::writeManifestAtomic($this->runId, [
                'status' => 'running',
                'pid' => getmypid(),
                'profile' => 'INTEGRATION_E2E',
                'resources' => [
                    'user_ids' => array_values(array_column($prov['accounts'], 'user_id')),
                    'employee_ids' => array_values(array_column($prov['accounts'], 'employee_id')),
                ],
            ]);

            $fixturesDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'fixtures';
            $fixtures = SyntheticFixtureFactory::createStandardSuite($this->runId, $fixturesDir);
            $accounts = $prov['accounts'];

            $sa01 = $accounts['SA-01'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1B = $accounts['USR-SKW1-2'];

            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];

            $skw1ResortCode = null;
            foreach ($topology['resorts'] as $code => $entry) {
                if ((int) $entry['drive_unit_id'] === $skw1UnitId) {
                    $skw1ResortCode = $code;
                    break;
                }
            }
            $this->assertNotNull($skw1ResortCode);
            $skw1ResortUser = $this->findAccountByLocation($accounts, $skw1ResortCode);
            $skw1ResortFolderId = (int) $topology['folders_by_code'][$skw1ResortCode]['id'];

            // -----------------------------------------------------------------
            // 1. Upload Staging -> Final Key Promotion + SHA-256 + CleanupDriveUploadsCommand
            // -----------------------------------------------------------------
            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $pdfSha = hash('sha256', $pdfBytes);

            $init = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'staging-promote.pdf',
                'size' => strlen($pdfBytes),
                'mime' => 'application/pdf',
                'unit_id' => $skw1UnitId,
            ]);
            $init->assertStatus(200);
            $stagingKey = (string) $init->json('staging_s3_key');
            $this->assertStringStartsWith('staging/', $stagingKey);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $init->json('upload_id'));
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);

            $putRes = Http::withBody($pdfBytes, 'application/pdf')->put((string) $init->json('presigned_url'));
            $this->assertTrue($putRes->successful());
            $this->assertTrue(Storage::disk('drive')->exists($stagingKey));

            $done = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => (string) $init->json('upload_id'),
            ]);
            $done->assertStatus(201);
            $committedFile = (array) $done->json('file');
            $finalKey = (string) $committedFile['s3_key'];
            $this->assertStringNotContainsString('staging/', $finalKey);
            $this->assertSame($pdfSha, $committedFile['content_sha256']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $committedFile['id']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $finalKey);
            $this->assertFalse(Storage::disk('drive')->exists($stagingKey));
            $this->assertTrue(Storage::disk('drive')->exists($finalKey));

            // Buat upload kedaluwarsa di staging + upload kedaluwarsa yg menunjuk s3_key file aktif
            $orphanStaging = "staging/orphan_{$this->runId}.pdf";
            Storage::disk('drive')->put($orphanStaging, 'stale-orphan');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $orphanStaging);
            $exp1 = DriveUpload::create([
                'id' => 'exp_stg_' . bin2hex(random_bytes(4)),
                'unit_id' => $skw1UnitId,
                'user_id' => $uSkw1['user_id'],
                'filename' => 'orphan.pdf',
                's3_key' => $orphanStaging,
                'staging_s3_key' => $orphanStaging,
                'total_size_bytes' => 12,
                'parts_count' => 1,
                'status' => 'initiated',
                'expires_at' => now()->subHours(4),
            ]);
            $exp2 = DriveUpload::create([
                'id' => 'exp_dup_' . bin2hex(random_bytes(4)),
                'unit_id' => $skw1UnitId,
                'user_id' => $uSkw1['user_id'],
                'filename' => 'dup.pdf',
                's3_key' => $finalKey,
                'staging_s3_key' => null,
                'total_size_bytes' => strlen($pdfBytes),
                'parts_count' => 1,
                'status' => 'initiated',
                'expires_at' => now()->subHours(4),
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $exp1->id);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $exp2->id);

            Artisan::call('drive:cleanup-uploads');
            $this->assertFalse(Storage::disk('drive')->exists($orphanStaging), 'Staging upload kedaluwarsa wajib dibersihkan.');
            $this->assertTrue(Storage::disk('drive')->exists($finalKey), 'Objek S3 yang sudah terkomit sebagai DriveFile DILARANG dihapus.');

            // -----------------------------------------------------------------
            // 2. Public Share Policy, TTL Pendek Presigned URL, Cache-Control & AuditLog
            // -----------------------------------------------------------------
            // Non-owner editor (uSkw1B) tidak boleh mempublikasikan berkas milik uSkw1
            $this->apiCall((int) $uSkw1B['user_id'], 'POST', "/api/drive/files/{$committedFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(403);

            // Berkas di folder resor terbatas tidak boleh dipublikasikan oleh staf resor biasa
            $resortFile = $this->uploadRealFileViaApi((int) $skw1ResortUser['user_id'], $fixtures['pdf_valid']['path'], 'resor-pub-deny.pdf', $skw1ResortFolderId, $skw1UnitId);
            $this->apiCall((int) $skw1ResortUser['user_id'], 'POST', "/api/drive/files/{$resortFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(403);

            // Owner file umum boleh membuat public share -> download URL TTL pendek + no-store + AuditLog
            $pubRes = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$committedFile['id']}/shares", [
                'share_type' => 'public',
            ]);
            $pubRes->assertStatus(201);
            $pubToken = (string) $pubRes->json('share.token');
            $this->recorder->registerSecrets([$pubToken]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $pubRes->json('share.id'));

            $pubDl = $this->anonApiCall('POST', "/api/drive/s/{$pubToken}/download");
            $pubDl->assertStatus(200);
            $cacheControl = strtolower((string) $pubDl->headers->get('Cache-Control', ''));
            $this->assertStringContainsString('no-store', $cacheControl);
            $pubUrl = (string) $pubDl->json('url');
            $this->recorder->registerSecrets([$pubUrl]);
            $this->assertStringContainsString('X-Amz-Expires=' . ((int) config('filesystems.drive_presign_public_ttl_minutes', 2) * 60), $pubUrl);

            // Download URL (?download=1) & Preview URL (?preview=1) terautentikasi + AuditLog tanpa membocorkan token/signature
            $dlRes = $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$committedFile['id']}/url?download=1");
            $dlRes->assertStatus(200);
            $dlUrl = (string) $dlRes->json('url');
            $this->recorder->registerSecrets([$dlUrl]);
            $this->assertStringContainsString('X-Amz-Expires=' . ((int) config('filesystems.drive_presign_download_ttl_minutes', 3) * 60), $dlUrl);

            $prevRes = $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$committedFile['id']}/url?preview=1");
            $prevRes->assertStatus(200);
            $prevUrl = (string) $prevRes->json('url');
            $this->recorder->registerSecrets([$prevUrl]);
            $this->assertStringContainsString('X-Amz-Expires=' . ((int) config('filesystems.drive_presign_preview_ttl_minutes', 5) * 60), $prevUrl);

            $recentActions = AuditLog::where('id', '>', $auditCursor)->get()->map(fn ($l) => $l->payload['_action'] ?? null)->all();
            $this->assertContains('Drive Download File', $recentActions);
            $this->assertContains('Drive Preview URL Issued', $recentActions);
            $this->assertContains('Drive Public Share Created', $recentActions);
            $this->assertContains('Drive Public Share Download URL Issued', $recentActions);

            // -----------------------------------------------------------------
            // 3. DeReporting `owning_unit_id`, Global Form Guard, & `shareResponseFolder` Scoped
            // -----------------------------------------------------------------
            foreach ([(int) $uSkw1['user_id'], (int) $admSkw1['user_id'], (int) $admSkw2['user_id']] as $drActorId) {
                User::whereKey($drActorId)->update([
                    'access_modules' => ['drive', 'dereporting'],
                    'module_roles' => ['drive' => 'user', 'dereporting' => 'user'],
                ]);
            }

            // User biasa tidak boleh memalsukan owning_unit_id ke kantor lain maupun is_global_form=true
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Form Tamper {$this->runId}",
                'owning_unit_id' => $skw2UnitId,
            ])->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Form Global Tamper {$this->runId}",
                'is_global_form' => true,
            ])->assertStatus(403);

            $createFormRes = $this->apiCall((int) $admSkw1['user_id'], 'POST', '/api/dereporting/forms', [
                'title' => "Laporan Patroli SKW I {$this->runId}",
                'fields' => [
                    ['id' => 'judul', 'label' => 'Judul Kegiatan', 'type' => 'text', 'required' => true],
                    ['id' => 'lampiran', 'label' => 'Lampiran PDF', 'type' => 'file', 'required' => true],
                ],
                'is_active' => true,
            ]);
            $createFormRes->assertStatus(201);
            $formId = (string) $createFormRes->json('data.id');
            $formSlug = (string) $createFormRes->json('data.slug');
            $formObj = DynamicForm::findOrFail($formId);
            $this->assertSame($skw1UnitId, (int) $formObj->owning_unit_id);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $formId);

            // Submit form publik dengan PDF sintetis -> tersimpan ke SKW I
            $this->app['auth']->forgetGuards();
            $subRes = $this->post("/api/dereporting/public-forms/{$formSlug}/submit", [
                'judul' => 'Patroli E2E',
                'lampiran' => UploadedFile::fake()->createWithContent('patroli.pdf', $pdfBytes),
            ], ['Accept' => 'application/json']);
            $subRes->assertStatus(201);
            $respId = (string) $subRes->json('id');
            $formResp = DynamicFormResponse::findOrFail($respId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_response_id', $respId);
            $this->assertSame($skw1UnitId, (int) DriveFolder::findOrFail($formResp->drive_folder_id)->unit_id);

            // Admin Kantor SKW II ditolak membagikan response milik SKW I (403); Admin SKW I diizinkan (201)
            $this->apiCall((int) $admSkw2['user_id'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => (int) $uSkw1['user_id'],
                'role' => 'viewer',
            ])->assertStatus(403);

            $drShareOk = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/dereporting/forms/responses/{$respId}/share", [
                'target_type' => 'user',
                'target_id' => (int) $uSkw1['user_id'],
                'role' => 'viewer',
            ]);
            $drShareOk->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $drShareOk->json('share.id'));

            // -----------------------------------------------------------------
            // 4. `drive:migrate-stage3b`: --dry-run, --apply (idempoten & SHA-256), & --rollback non-resurrection
            // -----------------------------------------------------------------
            // Siapkan fixture legacy terkendali milik run ini
            $personalUntouched = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'personal-stay-untouched.txt', null, null);

            $legacyShareId = DB::table('drive_shares')->insertGetId([
                'file_id' => $committedFile['id'],
                'share_type' => 'internal',
                'user_id' => $uSkw1B['user_id'],
                'role' => 'manager',
                'created_by' => $uSkw1['user_id'],
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $legacyShareId);

            // Resort staff diberi role legacy 'manager' -> meski dipetakan ke office_admin map, wajib turun ke 'editor'
            DB::table('drive_unit_members')->updateOrInsert(
                ['drive_unit_id' => $skw1UnitId, 'user_id' => $skw1ResortUser['user_id']],
                ['role' => 'manager', 'updated_at' => now(), 'created_at' => now()]
            );
            $resortLegacyMemberId = (int) DB::table('drive_unit_members')
                ->where('drive_unit_id', $skw1UnitId)
                ->where('user_id', $skw1ResortUser['user_id'])
                ->value('id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_unit_member_id', $resortLegacyMemberId);

            // Staf kantor SKW I layak diberi role legacy 'manager' & masuk office_admin map -> naik ke 'office_admin'
            DB::table('drive_unit_members')->updateOrInsert(
                ['drive_unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id']],
                ['role' => 'manager', 'updated_at' => now(), 'created_at' => now()]
            );
            $officeLegacyMemberId = (int) DB::table('drive_unit_members')
                ->where('drive_unit_id', $skw1UnitId)
                ->where('user_id', $uSkw1['user_id'])
                ->value('id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_unit_member_id', $officeLegacyMemberId);

            // Arsip cuti legacy yang belum ter-lock & belum punya folder arsip / SHA-256
            $legacyArchiveKey = "system_archive/legacy_e2e_{$this->runId}.pdf";
            Storage::disk('drive')->put($legacyArchiveKey, $pdfBytes);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $legacyArchiveKey);
            $legacyArchive = DriveFile::create([
                'unit_id' => $skw1UnitId,
                'folder_id' => null,
                'user_id' => $uSkw1['user_id'],
                'name' => 'legacy-cuti.pdf',
                's3_key' => $legacyArchiveKey,
                'size_bytes' => strlen($pdfBytes),
                'mime_type' => 'application/pdf',
                'source_module' => 'cuti',
                'source_id' => 'legacy-' . $this->runId,
                'is_locked_archive' => false,
                'archive_owner_office_id' => $skw1UnitId,
                'content_sha256' => null,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $legacyArchive->id);

            $adminMapJson = json_encode([
                'skw-1-berau' => [(int) $uSkw1['user_id'], (int) $skw1ResortUser['user_id']],
            ], JSON_THROW_ON_ERROR);

            // 4a. Dry-run tidak boleh mengubah database
            Artisan::call('drive:migrate-stage3b', [
                '--dry-run' => true,
                '--office-admin-map' => $adminMapJson,
            ]);
            $drySummary = json_decode(trim(Artisan::output()), true);
            $this->assertIsArray($drySummary);
            $this->assertSame('dry_run', $drySummary['mode']);
            if (! empty($drySummary['manifest_path'])) {
                $this->tempManifestPaths[] = $drySummary['manifest_path'];
            }
            $this->assertSame(1, DB::table('drive_shares')->where('id', $legacyShareId)->count());
            $this->assertFalse((bool) $legacyArchive->fresh()->is_locked_archive);

            // 4b. Apply migrasi -> bersih, SHA-256 terhitung, personal file untouched
            Artisan::call('drive:migrate-stage3b', [
                '--apply' => true,
                '--office-admin-map' => $adminMapJson,
            ]);
            $applyResult = json_decode(trim(Artisan::output()), true);
            $this->assertIsArray($applyResult);
            $this->assertSame('apply', $applyResult['mode']);
            $manifestPath = (string) $applyResult['manifest_path'];
            $this->tempManifestPaths[] = $manifestPath;
            $this->assertFileExists($manifestPath);

            $this->assertSame(0, DB::table('drive_shares')->where('id', $legacyShareId)->count());
            $this->assertNull(DB::table('drive_unit_members')->where('id', $resortLegacyMemberId)->first());
            $this->assertSame('editor', DriveAccess::unitRole(User::findOrFail($skw1ResortUser['user_id']), \App\Models\DriveUnit::findOrFail($skw1UnitId)));
            $this->assertSame(DriveAccess::ROLE_OFFICE_ADMIN, DB::table('drive_unit_members')->where('id', $officeLegacyMemberId)->value('role'));
            $this->assertSame('admin', User::findOrFail($uSkw1['user_id'])->module_roles['drive'] ?? null);
            $this->assertNotSame('admin', User::findOrFail($skw1ResortUser['user_id'])->module_roles['drive'] ?? 'user');

            $migratedArchive = $legacyArchive->fresh();
            $this->assertTrue((bool) $migratedArchive->is_locked_archive);
            $this->assertNull($migratedArchive->user_id);
            $this->assertSame($pdfSha, $migratedArchive->content_sha256);
            $this->assertNotNull($migratedArchive->folder_id);
            $this->assertNull($migratedArchive->archive_review_status);

            // File pribadi user tidak tersentuh sedikitpun
            $personalFresh = DriveFile::findOrFail($personalUntouched['id']);
            $this->assertSame((int) $uSkw1['user_id'], (int) $personalFresh->user_id);
            $this->assertNull($personalFresh->unit_id);
            $this->assertFalse((bool) $personalFresh->is_locked_archive);

            // 4c. Idempotensi re-run apply
            Artisan::call('drive:migrate-stage3b', [
                '--apply' => true,
                '--office-admin-map' => $adminMapJson,
            ]);
            $secondApply = json_decode(trim(Artisan::output()), true);
            if (! empty($secondApply['manifest_path'])) {
                $this->tempManifestPaths[] = $secondApply['manifest_path'];
            }
            $this->assertSame(0, $secondApply['summary']['legacy_manager_shares_removed']);
            $this->assertSame(0, $secondApply['summary']['official_archives_migrated']);

            // 4d. Rollback memulihkan metadata arsip tanpa membangkitkan kembali privilege 'manager'
            Artisan::call('drive:migrate-stage3b', [
                '--rollback' => $manifestPath,
            ]);
            $rbOut = json_decode(trim(Artisan::output()), true);
            $this->assertSame('rollback', $rbOut['mode']);
            $this->assertSame(0, $rbOut['resurrected_legacy_manager_privileges']);
            $this->assertSame(0, DB::table('drive_shares')->where('id', $legacyShareId)->count());
            $this->assertSame(0, DB::table('drive_unit_members')->whereIn('id', [$resortLegacyMemberId, $officeLegacyMemberId])->where('role', 'manager')->count());
            $this->assertNotSame('admin', User::findOrFail($uSkw1['user_id'])->module_roles['drive'] ?? 'user');
            $this->assertFalse((bool) $legacyArchive->fresh()->is_locked_archive);

            $this->recorder->record([
                'tc_id' => 'TC-3B-SHARING-STORAGE-DEREP-MIGRATE',
                'req_ref' => 'Public Share + Staging Promotion + DeReporting + Migrate Stage 3B',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / Admin Kantor / User / Anon',
                'endpoint' => 'Shares / Upload / DeReporting / drive:migrate-stage3b',
                'http_status' => 200,
                'notes' => 'Seluruh kontrol sharing, TTL pendek, staging promotion, DeReporting, & migrasi/rollback aman terverifikasi.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach ($this->tempManifestPaths as $mp) {
                if (is_file($mp)) {
                    @unlink($mp);
                }
            }
            if ($this->runId !== '') {
                $this->registerPostCursorResources($auditCursor, $folderCursor, $fileCursor, $shareCursor);
                IntegrityAndCleanupService::cleanupRun($this->runId, true);
                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($integrity['clean'], 'Post-run integrity harus clean: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Post-run quotas harus consistent: ' . json_encode($quotas));
    }
}
