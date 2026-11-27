<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ReconcileOrgFoldersCommand extends Command
{
    protected $signature = 'drive:reconcile-org-folders
                            {--dry-run : Simulasi rekonsiliasi 26 Master Lokasi vs DriveUnit & DriveFolder tanpa mutasi}
                            {--apply : Sinkronkan unit & folder organisasi yang kurang/menyimpang secara idempoten (tanpa hapus data)}
                            {--manifest= : Path output file manifest JSON kustom}
                            {--confirm-production : Konfirmasi eksplisit opsional}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Token konfirmasi production (<env>:<host>:<port>:<db>)}
                            {--plan-checksum= : Checksum SHA-256 rencana dari --dry-run (wajib untuk --apply pada production)}';

    protected $description = 'Rekonsiliasi idempoten struktur Master Lokasi (Balai, SKW, Ruangan, Resor) terhadap drive_units & drive_folders.';

    public function handle(): int
    {
        $isDryRun = ! (bool) $this->option('apply');

        try {
            $verifiedTarget = TargetEnvironmentGuard::assertPreConnection('drive:reconcile-org-folders', $this->options(), ! $isDryRun);
            TargetEnvironmentGuard::assertRuntimeIdentity('drive:reconcile-org-folders', $verifiedTarget);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        if (DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:reconcile-org-folders diblokir saat DR Recovery Gate aktif.');

            return self::FAILURE;
        }
        $systemActorId = User::where('role', 'super_admin')->orderBy('id')->value('id') ?: (User::orderBy('id')->value('id') ?: 1);

        $manifest = [
            'version' => 'org-folder-reconcile-v1',
            'executed_at' => now()->toIso8601String(),
            'mode' => $isDryRun ? 'dry_run' : 'apply',
            'changes' => [],
            'manual_review_items' => [],
            'summary' => [
                'locations_scanned' => 0,
                'units_checked' => 0,
                'units_aligned' => 0,
                'folders_created' => 0,
                'folders_aligned' => 0,
                'manual_review_required' => 0,
            ],
        ];

        $execute = function () use ($isDryRun, $systemActorId, &$manifest): void {
            $locations = Location::with('parent')->orderBy('id')->get();
            $locationIds = $locations->pluck('id')->all();

            // 1. Audit Unit (Balai & Seksi)
            foreach ($locations->whereIn('location_type', [Location::TYPE_BALAI, Location::TYPE_SEKSI]) as $loc) {
                $manifest['summary']['locations_scanned']++;
                $manifest['summary']['units_checked']++;
                $slug = $loc->code ?: Location::canonicalUnitSlug($loc->unit_kerja ?: $loc->name);
                $unit = $loc->drive_unit_id ? DriveUnit::find($loc->drive_unit_id) : null;
                if (! $unit && $slug) {
                    $unit = DriveUnit::where('slug', $slug)->first();
                }

                if (! $unit) {
                    $manifest['summary']['manual_review_required']++;
                    $manifest['manual_review_items'][] = [
                        'type' => 'missing_drive_unit_for_location',
                        'status' => 'MANUAL_REVIEW_REQUIRED',
                        'location_id' => $loc->id,
                        'name' => $loc->name,
                    ];
                    continue;
                }

                if ((int) $loc->drive_unit_id !== (int) $unit->id) {
                    $manifest['summary']['units_aligned']++;
                    $manifest['changes'][] = [
                        'action' => 'link_location_drive_unit',
                        'location_id' => $loc->id,
                        'drive_unit_id' => (int) $unit->id,
                    ];
                    if (! $isDryRun) {
                        $loc->update(['drive_unit_id' => $unit->id]);
                    }
                }
            }

            // 2. Audit Ruangan & Resor
            foreach ($locations->whereIn('location_type', [Location::TYPE_ROOM, Location::TYPE_RESOR]) as $loc) {
                $manifest['summary']['locations_scanned']++;
                $expectedUnitId = $loc->effectiveDriveUnitId();
                $expectedScope = $loc->folderScope();
                $expectedName = trim((string) preg_replace('/\s+/', ' ', preg_replace('/[\\\\\\/:\*\?"<>\|]/', '-', trim((string) $loc->name)) ?: 'Folder'));
                $resorCode = $loc->location_type === Location::TYPE_RESOR ? $loc->code : null;
                $roomCode = $loc->location_type === Location::TYPE_ROOM ? $loc->code : null;

                $matches = DriveFolder::withTrashed()
                    ->whereNull('parent_id')
                    ->where(function ($q) use ($loc, $resorCode, $roomCode): void {
                        $q->where('location_id', $loc->id);
                        if ($resorCode) {
                            $q->orWhere('resor_code', $resorCode);
                        }
                        if ($roomCode) {
                            $q->orWhere('room_code', $roomCode);
                        }
                    })
                    ->orderBy('id')
                    ->get();

                if ($matches->count() > 1) {
                    $manifest['summary']['manual_review_required']++;
                    $manifest['manual_review_items'][] = [
                        'type' => 'duplicate_org_root_folders',
                        'status' => 'MANUAL_REVIEW_REQUIRED',
                        'location_id' => $loc->id,
                        'code' => $loc->code,
                        'folder_ids' => $matches->pluck('id')->all(),
                    ];
                    continue;
                }

                $existing = $matches->first();
                if (! $existing) {
                    if (! $loc->is_active || ! $expectedUnitId) {
                        continue;
                    }
                    $manifest['summary']['folders_created']++;
                    $manifest['changes'][] = [
                        'action' => 'create_missing_org_folder',
                        'location_id' => $loc->id,
                        'unit_id' => $expectedUnitId,
                        'name' => $expectedName,
                        'scope' => $expectedScope,
                    ];
                    if (! $isDryRun) {
                        $loc->syncDriveFolder($systemActorId);
                    }
                    continue;
                }

                $needsRestore = $loc->is_active && $existing->trashed();
                $needsUpdate = (int) $existing->unit_id !== (int) $expectedUnitId
                    || (string) $existing->location_id !== (string) $loc->id
                    || (string) $existing->name !== $expectedName
                    || (bool) $existing->is_restricted !== (bool) $loc->is_restricted
                    || (string) $existing->folder_scope !== (string) $expectedScope
                    || ($resorCode !== null && $existing->resor_code !== $resorCode)
                    || ($roomCode !== null && $existing->room_code !== $roomCode);

                if ($needsRestore || $needsUpdate) {
                    $manifest['summary']['folders_aligned']++;
                    $manifest['changes'][] = [
                        'action' => $needsRestore ? 'restore_and_align_org_folder' : 'align_org_folder_metadata',
                        'folder_id' => (int) $existing->id,
                        'location_id' => $loc->id,
                        'name' => $expectedName,
                    ];
                    if (! $isDryRun) {
                        if ($needsRestore) {
                            $existing->restore();
                        }
                        $loc->syncDriveFolder($systemActorId);
                    }
                }
            }

            // 3. Deteksi folder organisasi yatim (`location_id` tidak ada di bmn_locations, atau folder `ruangan`/`resor` dengan `location_id` NULL akibat ON DELETE SET NULL) -> jangan pernah hapus otomatis!
            $orphanFolders = DriveFolder::withTrashed()
                ->whereNull('parent_id')
                ->where(function ($q) use ($locationIds): void {
                    $q->where(function ($q1): void {
                        $q1->whereIn('folder_scope', ['ruangan', 'resor'])
                            ->whereNull('location_id');
                    });
                    if ($locationIds !== []) {
                        $q->orWhere(function ($q2) use ($locationIds): void {
                            $q2->whereNotNull('location_id')->whereNotIn('location_id', $locationIds);
                        });
                    }
                })
                ->get(['id', 'unit_id', 'location_id', 'name', 'folder_scope']);

            foreach ($orphanFolders as $orphan) {
                $manifest['summary']['manual_review_required']++;
                $manifest['manual_review_items'][] = [
                    'type' => 'orphan_folder_unknown_location',
                    'status' => 'MANUAL_REVIEW_REQUIRED',
                    'folder_id' => (int) $orphan->id,
                    'location_id' => $orphan->location_id,
                    'name' => (string) $orphan->name,
                ];
            }
        };

        $buildCanonicalPlan = static function (array $m) use ($verifiedTarget): array {
            return TargetEnvironmentGuard::buildCanonicalPlan(
                'drive:reconcile-org-folders',
                'org_folder_reconcile',
                $verifiedTarget,
                [
                    'changes' => array_values(array_map(static fn (array $c): array => [
                        'action' => (string) ($c['action'] ?? ''),
                        'location_id' => $c['location_id'] ?? null,
                        'drive_unit_id' => $c['drive_unit_id'] ?? null,
                        'folder_id' => $c['folder_id'] ?? null,
                        'name' => $c['name'] ?? null,
                        'unit_id' => $c['unit_id'] ?? null,
                        'scope' => $c['scope'] ?? null,
                    ], (array) ($m['changes'] ?? []))),
                    'manual_review_items' => (array) ($m['manual_review_items'] ?? []),
                ],
                [
                    'summary' => (array) ($m['summary'] ?? []),
                ],
                (string) ($m['version'] ?? 'org-folder-reconcile-v1')
            );
        };

        if ($isDryRun) {
            $execute();
            $manifest['plan_checksum'] = TargetEnvironmentGuard::computePlanChecksum($buildCanonicalPlan($manifest));
        } else {
            try {
                DB::transaction(function () use ($execute, $buildCanonicalPlan, &$manifest): void {
                    $execute();
                    TargetEnvironmentGuard::verifyPlanChecksumIfRequired(
                        'drive:reconcile-org-folders',
                        $buildCanonicalPlan($manifest),
                        (string) ($this->option('plan-checksum') ?? '')
                    );
                    DriveAccess::clearCache();
                    DriveAccess::recordAudit(null, null, 'Drive Org Folders Reconciled', [
                        'summary' => $manifest['summary'],
                        'result' => 'applied',
                    ]);
                });
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
        }

        $manifest['plan_checksum'] = $manifest['plan_checksum'] ?? TargetEnvironmentGuard::computePlanChecksum($buildCanonicalPlan($manifest));
        $manifestPath = $this->writeManifest($manifest, $this->option('manifest'));
        $manifest['manifest_path'] = $manifestPath;
        $this->line(json_encode($manifest, JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function writeManifest(array $manifest, mixed $customPath): string
    {
        $custom = is_string($customPath) ? trim($customPath) : '';
        if ($custom !== '') {
            $dir = dirname($custom);
            if (! is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
            $tmp = $custom . '.tmp';
            file_put_contents($tmp, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
            rename($tmp, $custom);

            return $custom;
        }

        $isE2e = getenv('E2E_PROFILE') !== false || is_dir(storage_path('e2e/runs'));
        $dir = $isE2e ? storage_path('e2e/runs') : storage_path('app/drive-migrations');
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $prefix = $manifest['mode'] === 'dry_run' ? 'org-folder-reconcile-dryrun-' : 'org-folder-reconcile-manifest-';
        $target = $dir . DIRECTORY_SEPARATOR . $prefix . date('Ymd_His') . '_' . bin2hex(random_bytes(3)) . '.json';
        $tmp = $target . '.tmp';
        file_put_contents($tmp, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
        rename($tmp, $target);

        return $target;
    }
}
