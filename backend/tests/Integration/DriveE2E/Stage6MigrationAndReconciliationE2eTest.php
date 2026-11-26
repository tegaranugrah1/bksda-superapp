<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Support\Security\DriveAccess;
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
 * Workstream 6E — Legacy Member Cleanup, DeReporting Key Migration, & Org Folder Reconciliation E2E.
 */
class Stage6MigrationAndReconciliationE2eTest extends TestCase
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
    public function stage6e_member_cleanup_dereporting_keys_and_org_folder_reconcile_are_idempotent_and_safe(): void
    {
        $ctx = $this->beginStage3cSuite('stage6e-migrate');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];

        $sa01 = $accounts['SA-01'];
        $uBalai1 = $accounts['USR-BALAI-1'];
        $uBalai2 = $accounts['USR-BALAI-2'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $uSpare = $accounts['TMP-06'];

        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
        $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];

        $tempFiles = [];
        $insertedMemberIds = [];

        try {
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            // -----------------------------------------------------------------
            // 1. drive:migrate-stage3b (cleanup redundant `manager` & stale `office_admin`, keep evidence-only access)
            // -----------------------------------------------------------------
            $insertMember = function (int $unitId, int $userId, string $role) use (&$insertedMemberIds): int {
                DB::table('drive_unit_members')->where('drive_unit_id', $unitId)->where('user_id', $userId)->delete();
                $id = DB::table('drive_unit_members')->insertGetId([
                    'drive_unit_id' => $unitId,
                    'user_id' => $userId,
                    'role' => $role,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                $insertedMemberIds[] = $id;
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_unit_member_id', $id);

                return $id;
            };

            // Redundant legacy `manager` pada unit asal user SKW I (sudah tercover penempatan aktif) -> wajib DIHAPUS
            $redundantMgrId = $insertMember($skw1UnitId, (int) $uSkw1['user_id'], 'manager');
            // Legacy `manager` lintas kantor DENGAN bukti sah viewer -> wajib turun ke `viewer`
            $keepViewerId = $insertMember($skw2UnitId, (int) $uBalai1['user_id'], 'manager');
            // Legacy `manager` lintas kantor TANPA bukti sah -> wajib dihapus + MANUAL_REVIEW_REQUIRED
            $unmappedMgrId = $insertMember($skw3UnitId, (int) $uBalai2['user_id'], 'manager');
            // Legacy `office_admin` tanpa IAM grant -> wajib dibersihkan
            $staleOfficeAdmId = $insertMember($balaiUnitId, (int) $uSpare['user_id'], DriveAccess::ROLE_OFFICE_ADMIN);

            $keepMapJson = json_encode([(string) $skw2UnitId => [(string) $uBalai1['user_id'] => 'viewer']], JSON_THROW_ON_ERROR);

            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--dry-run' => true, '--keep-access-map' => $keepMapJson]));
            $dry3b = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($dry3b['manifest_path'])) {
                $tempFiles[] = (string) $dry3b['manifest_path'];
            }
            $this->assertGreaterThanOrEqual(1, (int) ($dry3b['summary']['unit_members_removed_redundant'] ?? 0));
            $this->assertGreaterThanOrEqual(1, (int) ($dry3b['summary']['office_admins_cleaned'] ?? 0));
            $this->assertGreaterThanOrEqual(4, (int) ($dry3b['summary']['office_admins_verified_valid'] ?? 0));
            $this->assertSame('manager', DB::table('drive_unit_members')->where('id', $redundantMgrId)->value('role'));

            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--apply' => true, '--keep-access-map' => $keepMapJson]));
            $apply3b = json_decode(trim(Artisan::output()), true) ?: [];
            $manifest3bPath = (string) ($apply3b['manifest_path'] ?? '');
            if ($manifest3bPath !== '') {
                $tempFiles[] = $manifest3bPath;
            }
            $this->assertNull(DB::table('drive_unit_members')->where('id', $redundantMgrId)->first());
            $this->assertSame('editor', DriveAccess::unitRole(User::findOrFail($uSkw1['user_id']), DriveUnit::findOrFail($skw1UnitId)));
            $this->assertSame('viewer', DB::table('drive_unit_members')->where('id', $keepViewerId)->value('role'));
            $this->assertNull(DB::table('drive_unit_members')->where('id', $unmappedMgrId)->first());
            $this->assertNull(DB::table('drive_unit_members')->where('id', $staleOfficeAdmId)->first());
            $this->assertNotEmpty(array_filter($apply3b['manual_review_items'] ?? [], fn ($i) => ($i['type'] ?? '') === 'unmapped_cross_office_legacy_manager'));

            // Idempotensi & rollback non-resurrection
            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--apply' => true, '--keep-access-map' => $keepMapJson]));
            $apply3b2 = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($apply3b2['manifest_path'])) {
                $tempFiles[] = (string) $apply3b2['manifest_path'];
            }
            $this->assertSame(0, (int) ($apply3b2['summary']['unit_members_removed_redundant'] ?? -1));
            $this->assertSame(0, (int) ($apply3b2['summary']['office_admins_cleaned'] ?? -1));

            $this->assertSame(0, Artisan::call('drive:migrate-stage3b', ['--rollback' => $manifest3bPath]));
            $this->assertSame(0, DB::table('drive_unit_members')->whereIn('id', $insertedMemberIds)->whereIn('role', ['manager', DriveAccess::ROLE_OFFICE_ADMIN])->count());
            DB::table('drive_unit_members')->whereIn('id', $insertedMemberIds)->delete();

            // -----------------------------------------------------------------
            // 2. drive:migrate-dereporting-keys (--dry-run, --apply, SHA-256, idempoten, --rollback, MANUAL_REVIEW)
            // -----------------------------------------------------------------
            $disk = Storage::disk('drive');
            $bytes = "DEREP-STAGE6E-CANARY-{$this->runId}\n";
            $sha = hash('sha256', $bytes);
            $oldKey = "dereporting/patroli-6e/rep-{$this->runId}.txt";
            $canonicalKey = "units/balai-samarinda/dereporting/patroli-6e/rep-{$this->runId}.txt";
            $missingKey = "dereporting/missing-6e/absent-{$this->runId}.txt";

            $disk->put($oldKey, $bytes);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $oldKey);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $canonicalKey);

            $legacyFile = DriveFile::create([
                'unit_id' => $balaiUnitId,
                'folder_id' => null,
                'user_id' => $uBalai1['user_id'],
                'name' => "rep-{$this->runId}.txt",
                's3_key' => $oldKey,
                'size_bytes' => strlen($bytes),
                'mime_type' => 'text/plain',
                'source_module' => 'dereporting',
                'content_sha256' => $sha,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $legacyFile->id);

            $missingFile = DriveFile::create([
                'unit_id' => $balaiUnitId,
                'folder_id' => null,
                'user_id' => $uBalai1['user_id'],
                'name' => "absent-{$this->runId}.txt",
                's3_key' => $missingKey,
                'size_bytes' => 10,
                'mime_type' => 'text/plain',
                'source_module' => 'dereporting',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $missingFile->id);

            $this->assertSame(0, Artisan::call('drive:migrate-dereporting-keys', ['--dry-run' => true]));
            $dryDrp = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($dryDrp['manifest_path'])) {
                $tempFiles[] = (string) $dryDrp['manifest_path'];
            }
            $this->assertSame(1, (int) ($dryDrp['summary']['migrated'] ?? 0));
            $this->assertGreaterThanOrEqual(1, (int) ($dryDrp['summary']['manual_review_required'] ?? 0));
            $this->assertTrue($disk->exists($oldKey));
            $this->assertFalse($disk->exists($canonicalKey));

            $this->assertSame(0, Artisan::call('drive:migrate-dereporting-keys', ['--apply' => true]));
            $applyDrp = json_decode(trim(Artisan::output()), true) ?: [];
            $manifestDrpPath = (string) ($applyDrp['manifest_path'] ?? '');
            if ($manifestDrpPath !== '') {
                $tempFiles[] = $manifestDrpPath;
            }
            $this->assertSame($canonicalKey, (string) $legacyFile->fresh()->s3_key);
            $this->assertTrue($disk->exists($canonicalKey));
            $this->assertFalse($disk->exists($oldKey));
            $this->assertSame($sha, hash('sha256', (string) $disk->get($canonicalKey)));

            // Idempotent re-run
            $this->assertSame(0, Artisan::call('drive:migrate-dereporting-keys', ['--apply' => true]));
            $applyDrp2 = json_decode(trim(Artisan::output()), true) ?: [];
            if (! empty($applyDrp2['manifest_path'])) {
                $tempFiles[] = (string) $applyDrp2['manifest_path'];
            }
            $this->assertSame(0, (int) ($applyDrp2['summary']['migrated'] ?? -1));

            // Rollback
            $this->assertSame(0, Artisan::call('drive:migrate-dereporting-keys', ['--rollback' => $manifestDrpPath]));
            $this->assertSame($oldKey, (string) $legacyFile->fresh()->s3_key);
            $this->assertTrue($disk->exists($oldKey));
            $this->assertFalse($disk->exists($canonicalKey));

            // -----------------------------------------------------------------
            // 3. drive:reconcile-org-folders (26 Master Lokasi + orphan & duplicate detection + metadata align)
            // -----------------------------------------------------------------
            $tempLoc = \App\Modules\Bmn\Models\Location::create([
                'parent_id' => $topology['offices']['balai-samarinda']['id'],
                'location_type' => \App\Modules\Bmn\Models\Location::TYPE_ROOM,
                'unit_kerja' => $topology['offices']['balai-samarinda']['name'],
                'drive_unit_id' => $balaiUnitId,
                'name' => "Ruang Uji Stage6E {$this->runId}",
                'code' => 'ruang_6e_' . substr(sha1($this->runId), 0, 8),
                'is_restricted' => false,
                'is_active' => true,
            ]);

            $orphanFolder = DriveFolder::create([
                'unit_id' => $balaiUnitId,
                'location_id' => null,
                'user_id' => $sa01['user_id'],
                'parent_id' => null,
                'name' => "OrphanRoomScope_{$this->runId}",
                'is_restricted' => false,
                'folder_scope' => 'ruangan',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $orphanFolder->id);

            try {
                $this->assertSame(0, Artisan::call('drive:reconcile-org-folders', ['--dry-run' => true]));
                $dryOrg = json_decode(trim(Artisan::output()), true) ?: [];
                if (! empty($dryOrg['manifest_path'])) {
                    $tempFiles[] = (string) $dryOrg['manifest_path'];
                }
                $this->assertGreaterThanOrEqual(27, (int) ($dryOrg['summary']['locations_scanned'] ?? 0));
                $this->assertSame(4, (int) ($dryOrg['summary']['units_checked'] ?? 0));
                $this->assertGreaterThanOrEqual(1, (int) ($dryOrg['summary']['folders_created'] ?? 0));
                $this->assertGreaterThanOrEqual(1, (int) ($dryOrg['summary']['manual_review_required'] ?? 0));

                $this->assertSame(0, Artisan::call('drive:reconcile-org-folders', ['--apply' => true]));
                $applyOrg = json_decode(trim(Artisan::output()), true) ?: [];
                if (! empty($applyOrg['manifest_path'])) {
                    $tempFiles[] = (string) $applyOrg['manifest_path'];
                }

                $createdRoomFolder = DriveFolder::where('location_id', $tempLoc->id)->first();
                $this->assertNotNull($createdRoomFolder);
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $createdRoomFolder->id);
                $this->assertNotNull(DriveFolder::find($orphanFolder->id));

                // Idempotent re-run: zero created/aligned
                $this->assertSame(0, Artisan::call('drive:reconcile-org-folders', ['--apply' => true]));
                $applyOrg2 = json_decode(trim(Artisan::output()), true) ?: [];
                if (! empty($applyOrg2['manifest_path'])) {
                    $tempFiles[] = (string) $applyOrg2['manifest_path'];
                }
                $this->assertSame(0, (int) ($applyOrg2['summary']['folders_created'] ?? -1));
                $this->assertSame(0, (int) ($applyOrg2['summary']['folders_aligned'] ?? -1));
            } finally {
                DriveFolder::withTrashed()->where('location_id', $tempLoc->id)->forceDelete();
                $tempLoc->delete();
            }
        } finally {
            foreach ($tempFiles as $tf) {
                if (is_file($tf)) {
                    @unlink($tf);
                }
            }
            $this->finishStage3cCleanup($cursors);
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($integrity['clean'], 'Orphan ditemukan pasca Stage 6E: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota pasca Stage 6E: ' . json_encode($quotas));
    }
}
