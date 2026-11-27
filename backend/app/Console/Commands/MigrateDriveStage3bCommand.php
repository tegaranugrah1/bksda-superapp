<?php

namespace App\Console\Commands;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class MigrateDriveStage3bCommand extends Command
{
    protected $signature = 'drive:migrate-stage3b
                            {--dry-run : Simulasi migrasi Stage 3B tanpa mengubah database atau storage}
                            {--apply : Terapkan migrasi Stage 3B secara atomik dan tulis manifest}
                            {--rollback= : Path file manifest JSON untuk rollback aman tanpa menghidupkan kembali privilege legacy}
                            {--office-admin-map= : JSON string atau path file JSON pemetaan unit (slug/id => array user_id/username)}
                            {--keep-access-map= : JSON string atau path file JSON bukti akses sah non-admin (unit => {user: viewer|editor})}
                            {--confirm-production : Konfirmasi eksplisit opsional}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Token konfirmasi production (<env>:<host>:<port>:<db>)}
                            {--plan-checksum= : Checksum SHA-256 rencana dari --dry-run (wajib untuk --apply pada production)}';

    protected $description = 'Migrasi aman & idempoten BKSDA Drive menuju model 3-role Stage 3B (tanpa menyentuh berkas Drive Saya pribadi).';

    public function handle(): int
    {
        $rollbackPath = $this->option('rollback');
        $isApply = (bool) $this->option('apply');
        $isDryRun = ! $isApply && ! $rollbackPath;

        try {
            $verifiedTarget = TargetEnvironmentGuard::assertPreConnection('drive:migrate-stage3b', $this->options(), ! $isDryRun);
            TargetEnvironmentGuard::assertRuntimeIdentity('drive:migrate-stage3b', $verifiedTarget);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        if (DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:migrate-stage3b diblokir saat DR Recovery Gate aktif.');

            return self::FAILURE;
        }

        if ($rollbackPath) {
            return $this->handleRollback((string) $rollbackPath);
        }

        $adminMap = $this->parseUnitUserMap($this->option('office-admin-map'), '--office-admin-map');
        $keepMap = $this->parseUnitUserMap($this->option('keep-access-map'), '--keep-access-map');
        if ($adminMap === null || $keepMap === null) {
            return self::FAILURE;
        }

        $manifest = [
            'version' => 'stage3b-migration-v2',
            'executed_at' => now()->toIso8601String(),
            'mode' => $isDryRun ? 'dry_run' : 'apply',
            'removed_manager_shares' => [],
            'unit_member_changes' => [],
            'manual_review_items' => [],
            'archive_file_changes' => [],
            'created_archive_folder_ids' => [],
            'form_changes' => [],
            'summary' => [
                'legacy_manager_shares_removed' => 0,
                'unit_members_promoted_office_admin' => 0,
                'unit_members_downgraded_editor' => 0,
                'unit_members_removed_redundant' => 0,
                'unit_members_removed_inactive' => 0,
                'office_admins_verified_valid' => 0,
                'office_admins_cleaned' => 0,
                'manual_review_required' => 0,
                'official_archives_migrated' => 0,
                'official_archives_manual_review' => 0,
                'forms_backfilled' => 0,
                'personal_non_archive_files_untouched' => 0,
            ],
        ];

        $runAction = function () use ($isDryRun, $adminMap, $keepMap, &$manifest): void {
            // 1. Legacy drive_shares.role = 'manager' -> cabut tanpa pernah dipulihkan saat rollback
            if (Schema::hasTable('drive_shares')) {
                $legacyShares = DriveShare::where('role', 'manager')->get();
                foreach ($legacyShares as $share) {
                    $manifest['removed_manager_shares'][] = [
                        'id' => (int) $share->id,
                        'folder_id' => $share->folder_id ? (int) $share->folder_id : null,
                        'file_id' => $share->file_id ? (int) $share->file_id : null,
                        'user_id' => $share->user_id ? (int) $share->user_id : null,
                        'unit_id' => $share->unit_id ? (int) $share->unit_id : null,
                        'share_type' => (string) $share->share_type,
                    ];
                    $manifest['summary']['legacy_manager_shares_removed']++;
                    if (! $isDryRun) {
                        $share->delete();
                    }
                }
            }

            // 2. Audit drive_unit_members role `manager` DAN `office_admin` terhadap IAM & Master Lokasi
            if (Schema::hasTable('drive_unit_members')) {
                $unitsById = DriveUnit::all()->keyBy('id');
                $legacyMembers = DB::table('drive_unit_members')
                    ->whereIn('role', ['manager', DriveAccess::ROLE_OFFICE_ADMIN])
                    ->orderBy('id')
                    ->get();

                foreach ($legacyMembers as $member) {
                    $unitId = (int) $member->drive_unit_id;
                    $userId = (int) $member->user_id;
                    $beforeRole = (string) $member->role;
                    $unit = $unitsById->get($unitId);
                    $user = User::withTrashed()->find($userId);

                    $keepRole = $this->resolveKeepAccessRole($keepMap, $unit, $unitId, $userId, $user);

                    if (! $isDryRun) {
                        DrSecurityOutboxService::acquireWriterLocks(["drive_unit_member:{$userId}", "user:{$userId}"]);
                    }

                    if ($beforeRole === DriveAccess::ROLE_OFFICE_ADMIN) {
                        if ($user && $unit && DriveAccess::isOfficeAdministrator($user, $unitId)) {
                            $manifest['summary']['office_admins_verified_valid']++;
                            continue;
                        }

                        if (! $user || ! DriveAccess::isEffectiveActiveUser($user)) {
                            $action = 'removed_inactive_office_admin';
                            $newRole = null;
                            $manifest['summary']['unit_members_removed_inactive']++;
                            $manifest['summary']['office_admins_cleaned']++;
                            if (! $isDryRun) {
                                DB::table('drive_unit_members')->where('id', $member->id)->delete();
                                DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'revoked', 'migration_removed_inactive_office_admin', DriveAccess::ROLE_OFFICE_ADMIN);
                                if ($user) {
                                    DriveAccess::downgradeIamDriveAdminRole($user, 'migration_removed_inactive_office_admin');
                                }
                                DriveAccess::recordAudit(null, $user, 'Drive Migration Stale Office Admin Removed', [
                                    'target_user_id' => $userId,
                                    'office_scope' => $unitId,
                                    'result' => 'deleted_inactive',
                                ]);
                            }
                        } elseif ($keepRole !== null) {
                            $action = "downgraded_office_admin_to_{$keepRole}";
                            $newRole = $keepRole;
                            $manifest['summary']['office_admins_cleaned']++;
                            $manifest['summary']['unit_members_downgraded_editor']++;
                            if (! $isDryRun) {
                                DB::table('drive_unit_members')->where('id', $member->id)->update(['role' => $keepRole, 'updated_at' => now()]);
                                DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'downgraded', 'migration_cleaned_ineligible_office_admin', $keepRole);
                                DriveAccess::downgradeIamDriveAdminRole($user, 'migration_cleaned_ineligible_office_admin');
                                DriveAccess::recordAudit(null, null, 'Drive Migration Legacy Office Admin Downgraded', [
                                    'target_user_id' => $userId,
                                    'office_scope' => $unitId,
                                    'after_role' => $keepRole,
                                    'result' => 'downgraded_with_evidence',
                                ]);
                            }
                        } else {
                            $coveredByPlacement = $unit && DriveAccess::hasActiveStandardPlacementInUnit($user, $unit);
                            $action = $coveredByPlacement ? 'removed_legacy_office_admin' : 'removed_legacy_office_admin_manual_review';
                            $newRole = null;
                            $manifest['summary']['office_admins_cleaned']++;
                            if (! $coveredByPlacement) {
                                $manifest['summary']['manual_review_required']++;
                                $manifest['manual_review_items'][] = [
                                    'type' => 'legacy_office_admin_without_iam_grant',
                                    'status' => 'MANUAL_REVIEW_REQUIRED',
                                    'drive_unit_id' => $unitId,
                                    'user_id' => $userId,
                                ];
                            }
                            if (! $isDryRun) {
                                DB::table('drive_unit_members')->where('id', $member->id)->delete();
                                DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'revoked', 'migration_removed_legacy_office_admin', DriveAccess::ROLE_OFFICE_ADMIN);
                                DriveAccess::downgradeIamDriveAdminRole($user, 'migration_removed_legacy_office_admin');
                                DriveAccess::recordAudit(null, null, 'Drive Migration Legacy Office Admin Removed', [
                                    'target_user_id' => $userId,
                                    'office_scope' => $unitId,
                                    'covered_by_placement' => $coveredByPlacement,
                                    'result' => $action,
                                ]);
                            }
                        }

                        $manifest['unit_member_changes'][] = [
                            'id' => (int) $member->id,
                            'drive_unit_id' => $unitId,
                            'user_id' => $userId,
                            'before_role' => $beforeRole,
                            'after_role' => $newRole,
                            'action' => $action,
                        ];
                        continue;
                    }

                    // Role === 'manager'
                    $mappedForUnit = $this->isUserMappedForUnit($adminMap, $unit, $unitId, $userId, $user);

                    if ($mappedForUnit && $user && DriveAccess::isEligibleOfficeAdminForUnit($user, $unitId)) {
                        $action = 'promoted_to_office_admin';
                        $newRole = DriveAccess::ROLE_OFFICE_ADMIN;
                        $manifest['summary']['unit_members_promoted_office_admin']++;
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')
                                ->where('id', $member->id)
                                ->update(['role' => $newRole, 'updated_at' => now()]);
                            DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'assigned', 'migration_iam_sync', $newRole);

                            if ($user->role !== DriveAccess::ROLE_SUPER_ADMIN) {
                                $modules = array_values(array_unique(array_merge(
                                    is_array($user->access_modules) ? array_map('strval', $user->access_modules) : [],
                                    ['drive']
                                )));
                                $modRoles = is_array($user->module_roles) ? $user->module_roles : [];
                                $modRoles['drive'] = 'admin';
                                $filtered = [];
                                foreach ($modules as $modKey) {
                                    if (isset($modRoles[$modKey]) && in_array($modRoles[$modKey], User::ALLOWED_MODULE_ROLES, true)) {
                                        $filtered[$modKey] = $modRoles[$modKey];
                                    }
                                }
                                $allAdmin = $modules !== []
                                    && count($filtered) === count($modules)
                                    && count(array_unique(array_values($filtered))) === 1
                                    && reset($filtered) === 'admin';
                                $user->update([
                                    'role' => $allAdmin ? 'admin' : 'user',
                                    'access_modules' => $modules,
                                    'module_roles' => $modRoles,
                                ]);
                            }

                            DriveAccess::recordAudit(null, null, 'Drive Migration Office Admin Promoted', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'source' => 'migration_iam_sync',
                                'result' => 'promoted',
                            ]);
                        }
                    } elseif (! $user || ! DriveAccess::isEffectiveActiveUser($user)) {
                        $action = 'removed_inactive';
                        $newRole = null;
                        $manifest['summary']['unit_members_removed_inactive']++;
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')->where('id', $member->id)->delete();
                            DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'revoked', 'migration_removed_inactive');
                            if ($user) {
                                DriveAccess::downgradeIamDriveAdminRole($user, 'migration_removed_inactive');
                            }
                            DriveAccess::recordAudit(null, $user, 'Drive Migration Legacy Inactive Member Removed', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'result' => 'deleted',
                            ]);
                        }
                    } elseif ($keepRole !== null) {
                        $action = "downgraded_approved_{$keepRole}";
                        $newRole = $keepRole;
                        $manifest['summary']['unit_members_downgraded_editor']++;
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')
                                ->where('id', $member->id)
                                ->update(['role' => $newRole, 'updated_at' => now()]);
                            DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'downgraded', 'migration_approved_non_admin', $newRole);
                            DriveAccess::downgradeIamDriveAdminRole($user, 'migration_approved_non_admin');
                            DriveAccess::recordAudit(null, null, 'Drive Migration Legacy Manager Downgraded', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'after_role' => $newRole,
                                'result' => $action,
                            ]);
                        }
                    } elseif ($unit && DriveAccess::hasActiveStandardPlacementInUnit($user, $unit)) {
                        // Penempatan lokasi aktif sudah memberi akses standar kantor ini -> hapus baris legacy manager yang redundan
                        $action = 'removed_redundant_manager';
                        $newRole = null;
                        $manifest['summary']['unit_members_removed_redundant']++;
                        if (! $isDryRun) {
                            $reason = $mappedForUnit ? 'ineligible_office_admin_placement' : 'redundant_legacy_manager_covered_by_placement';
                            DB::table('drive_unit_members')->where('id', $member->id)->delete();
                            DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'revoked', $reason);
                            DriveAccess::downgradeIamDriveAdminRole($user, $reason);
                            DriveAccess::recordAudit(null, null, 'Drive Migration Redundant Legacy Manager Removed', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'reason' => $reason,
                                'result' => 'deleted_redundant',
                            ]);
                        }
                    } else {
                        $action = 'removed_unmapped_manual_review';
                        $newRole = null;
                        $manifest['summary']['manual_review_required']++;
                        $manifest['manual_review_items'][] = [
                            'type' => 'unmapped_cross_office_legacy_manager',
                            'status' => 'MANUAL_REVIEW_REQUIRED',
                            'drive_unit_id' => $unitId,
                            'user_id' => $userId,
                        ];
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')->where('id', $member->id)->delete();
                            DrSecurityOutboxService::recordUnitMemberMutation($userId, [$unitId], 'revoked', 'unmapped_cross_office_legacy_manager');
                            DriveAccess::downgradeIamDriveAdminRole($user, 'unmapped_cross_office_legacy_manager');
                            DriveAccess::recordAudit(null, null, 'Drive Migration Unmapped Legacy Manager Removed', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'result' => 'MANUAL_REVIEW_REQUIRED',
                            ]);
                        }
                    }

                    $manifest['unit_member_changes'][] = [
                        'id' => (int) $member->id,
                        'drive_unit_id' => $unitId,
                        'user_id' => $userId,
                        'before_role' => $beforeRole,
                        'after_role' => $newRole,
                        'action' => $action,
                    ];
                }
            }

            // 3. Arsip Kedinasan resmi (`cuti` & `surat_tugas`) — JANGAN PERNAH menyentuh file pribadi non-arsip
            if (Schema::hasTable('drive_files')) {
                $manifest['summary']['personal_non_archive_files_untouched'] = DriveFile::withTrashed()
                    ->whereNull('unit_id')
                    ->where(function ($q): void {
                        $q->whereNull('source_module')
                            ->orWhereNotIn('source_module', DriveAccess::OFFICIAL_ARCHIVE_MODULES);
                    })
                    ->count();

                $officialArchives = DriveFile::withTrashed()
                    ->whereIn('source_module', DriveAccess::OFFICIAL_ARCHIVE_MODULES)
                    ->orderBy('id')
                    ->get();

                $driveDisk = Storage::disk('drive');
                foreach ($officialArchives as $file) {
                    $resolvedUnitId = $file->archive_owner_office_id
                        ? (int) $file->archive_owner_office_id
                        : DriveAccess::resolveArchiveOfficeUnitId(
                            (string) $file->source_module,
                            (string) $file->source_id,
                            $file->user_id ? (int) $file->user_id : null
                        );

                    $year = $file->created_at ? $file->created_at->format('Y') : date('Y');
                    $computedSha = $this->computeStorageSha256($driveDisk, (string) $file->s3_key);
                    $shaMismatch = ($computedSha === null)
                        || ($file->content_sha256 && ! hash_equals(strtolower((string) $file->content_sha256), $computedSha));
                    $needsReview = ($resolvedUnitId === null) || $shaMismatch;

                    $before = [
                        'id' => (int) $file->id,
                        'unit_id' => $file->unit_id ? (int) $file->unit_id : null,
                        'folder_id' => $file->folder_id ? (int) $file->folder_id : null,
                        'user_id' => $file->user_id ? (int) $file->user_id : null,
                        'is_locked_archive' => (bool) $file->is_locked_archive,
                        'archive_owner_office_id' => $file->archive_owner_office_id ? (int) $file->archive_owner_office_id : null,
                        'archive_review_status' => $file->archive_review_status,
                        'content_sha256' => $file->content_sha256,
                    ];

                    $targetFolderId = null;
                    if (! $isDryRun && $resolvedUnitId !== null) {
                        $existedYearFolder = DriveFolder::where('unit_id', $resolvedUnitId)
                            ->where('folder_scope', $file->source_module === 'cuti' ? 'archive_cuti' : 'archive_st')
                            ->where('name', $year)
                            ->exists();
                        $targetFolder = DriveAccess::ensureArchiveFolder($resolvedUnitId, (string) $file->source_module, $year);
                        $targetFolderId = (int) $targetFolder->id;
                        if (! $existedYearFolder) {
                            $manifest['created_archive_folder_ids'][] = $targetFolderId;
                        }
                    }

                    $newSha = $file->content_sha256 ?: $computedSha;
                    $newStatus = $needsReview ? 'MANUAL_REVIEW_REQUIRED' : null;
                    $changed = ! $before['is_locked_archive']
                        || $before['user_id'] !== null
                        || $before['unit_id'] !== $resolvedUnitId
                        || $before['archive_owner_office_id'] !== $resolvedUnitId
                        || ($targetFolderId !== null && $before['folder_id'] !== $targetFolderId)
                        || $before['archive_review_status'] !== $newStatus
                        || $before['content_sha256'] !== $newSha;

                    if ($changed) {
                        $manifest['summary']['official_archives_migrated']++;
                        if ($needsReview) {
                            $manifest['summary']['official_archives_manual_review']++;
                        }
                        if (! $isDryRun) {
                            $updateData = [
                                'unit_id' => $resolvedUnitId,
                                'user_id' => null,
                                'is_locked_archive' => true,
                                'archive_owner_office_id' => $resolvedUnitId,
                                'archive_review_status' => $newStatus,
                                'content_sha256' => $newSha,
                            ];
                            if ($resolvedUnitId === null) {
                                $updateData['folder_id'] = null;
                            } elseif ($targetFolderId !== null) {
                                $updateData['folder_id'] = $targetFolderId;
                            }
                            $file->update($updateData);
                        }
                        $manifest['archive_file_changes'][] = [
                            'before' => $before,
                            'after' => [
                                'unit_id' => $resolvedUnitId,
                                'folder_id' => $resolvedUnitId === null ? null : ($targetFolderId ?? $before['folder_id']),
                                'user_id' => null,
                                'is_locked_archive' => true,
                                'archive_owner_office_id' => $resolvedUnitId,
                                'archive_review_status' => $newStatus,
                                'content_sha256' => $newSha,
                            ],
                        ];
                    }
                }
            }

            // 4. Backfill dr_forms.owning_unit_id
            if (Schema::hasTable('dr_forms') && Schema::hasColumn('dr_forms', 'owning_unit_id')) {
                $defaultUnitId = (int) (DriveUnit::where('slug', 'balai-samarinda')->value('id') ?: (DriveUnit::query()->value('id') ?: 1));
                $forms = DynamicForm::whereNull('owning_unit_id')->with('driveFolder')->get();
                foreach ($forms as $form) {
                    $resolvedFormUnit = $form->driveFolder?->unit_id ? (int) $form->driveFolder->unit_id : null;
                    if (! $resolvedFormUnit && $form->created_by) {
                        $creator = User::withTrashed()->find($form->created_by);
                        $emp = $creator ? DriveAccess::getEmployee($creator) : null;
                        if ($emp) {
                            $resolvedFormUnit = $emp->location?->effectiveDriveUnitId();
                            if (! $resolvedFormUnit && ($slug = Location::resolveUnitSlug($emp->resor, $emp->satuan_kerja))) {
                                $resolvedFormUnit = DriveUnit::where('slug', $slug)->value('id');
                            }
                        }
                    }
                    $finalUnitId = $resolvedFormUnit ? (int) $resolvedFormUnit : $defaultUnitId;
                    $manifest['form_changes'][] = [
                        'id' => (string) $form->id,
                        'before_owning_unit_id' => null,
                        'after_owning_unit_id' => $finalUnitId,
                    ];
                    $manifest['summary']['forms_backfilled']++;
                    if (! $isDryRun) {
                        $form->update(['owning_unit_id' => $finalUnitId]);
                    }
                }
            }
        };

        $buildPlan = static function (array $m) use ($verifiedTarget, $adminMap, $keepMap): array {
            return TargetEnvironmentGuard::buildCanonicalPlan(
                'drive:migrate-stage3b',
                'stage3b_migration',
                $verifiedTarget,
                [
                    'removed_manager_shares' => array_values(array_map(static fn (array $s): array => [
                        'id' => (int) ($s['id'] ?? 0),
                        'folder_id' => $s['folder_id'] ?? null,
                        'file_id' => $s['file_id'] ?? null,
                        'user_id' => $s['user_id'] ?? null,
                        'unit_id' => $s['unit_id'] ?? null,
                        'share_type' => (string) ($s['share_type'] ?? ''),
                    ], (array) ($m['removed_manager_shares'] ?? []))),
                    'unit_member_changes' => array_values(array_map(static fn (array $c): array => [
                        'id' => (int) ($c['id'] ?? 0),
                        'unit_id' => (int) ($c['drive_unit_id'] ?? $c['unit_id'] ?? 0),
                        'user_id' => (int) ($c['user_id'] ?? 0),
                        'action' => (string) ($c['action'] ?? ''),
                        'before_role' => $c['before_role'] ?? null,
                        'after_role' => $c['after_role'] ?? null,
                    ], (array) ($m['unit_member_changes'] ?? []))),
                    'archive_file_changes' => array_values(array_map(static fn (array $f): array => [
                        'id' => (int) ($f['before']['id'] ?? $f['id'] ?? 0),
                        'before_unit_id' => $f['before']['unit_id'] ?? null,
                        'after_unit_id' => $f['after']['unit_id'] ?? null,
                        'before_sha256' => $f['before']['content_sha256'] ?? null,
                        'after_sha256' => $f['after']['content_sha256'] ?? null,
                        'before_status' => $f['before']['archive_review_status'] ?? null,
                        'after_status' => $f['after']['archive_review_status'] ?? null,
                    ], (array) ($m['archive_file_changes'] ?? []))),
                    'form_changes' => (array) ($m['form_changes'] ?? []),
                ],
                [
                    'office_admin_map' => $adminMap,
                    'keep_access_map' => $keepMap,
                    'summary' => (array) ($m['summary'] ?? []),
                ],
                (string) ($m['version'] ?? 'stage3b-migration-v2')
            );
        };

        if ($isDryRun) {
            $runAction();
            $manifest['plan_checksum'] = TargetEnvironmentGuard::computePlanChecksum($buildPlan($manifest));
        } else {
            try {
                DB::transaction(function () use ($runAction, $buildPlan, &$manifest): void {
                    DrSecurityOutboxService::acquireWriterLocks(['migration:stage3b']);
                    $runAction();
                    $manifest['plan_checksum'] = TargetEnvironmentGuard::verifyPlanChecksumIfRequired(
                        'drive:migrate-stage3b',
                        $buildPlan($manifest),
                        (string) ($this->option('plan-checksum') ?? '')
                    );
                    DriveAccess::clearCache();
                    DriveAccess::recordAudit(null, null, 'Drive Stage3B Migration Applied', [
                        'summary' => $manifest['summary'],
                        'result' => 'applied',
                    ]);
                });
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
        }

        $manifest['plan_checksum'] = $manifest['plan_checksum'] ?? TargetEnvironmentGuard::computePlanChecksum($buildPlan($manifest));
        $manifestPath = $this->writeManifestFile($manifest);
        $manifest['manifest_path'] = $manifestPath;

        $this->line(json_encode($manifest, JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function handleRollback(string $manifestPath): int
    {
        if (! is_file($manifestPath)) {
            $this->error("Manifest rollback tidak ditemukan: {$manifestPath}");

            return self::FAILURE;
        }

        $manifest = json_decode((string) file_get_contents($manifestPath), true);
        if (! is_array($manifest)) {
            $this->error("Format manifest rollback tidak valid JSON: {$manifestPath}");

            return self::FAILURE;
        }

        $restoredFiles = 0;
        $restoredForms = 0;
        $downgradedOfficeAdmins = 0;

        DB::transaction(function () use ($manifest, $manifestPath, &$restoredFiles, &$restoredForms, &$downgradedOfficeAdmins): void {
            DrSecurityOutboxService::acquireWriterLocks(['migration:stage3b_rollback']);
            foreach ((array) ($manifest['archive_file_changes'] ?? []) as $entry) {
                $before = $entry['before'] ?? null;
                if (! is_array($before) || empty($before['id'])) {
                    continue;
                }
                $file = DriveFile::withTrashed()->find((int) $before['id']);
                if (! $file) {
                    continue;
                }
                $file->update([
                    'unit_id' => $before['unit_id'] ?? null,
                    'folder_id' => $before['folder_id'] ?? null,
                    'user_id' => $before['user_id'] ?? null,
                    'is_locked_archive' => (bool) ($before['is_locked_archive'] ?? false),
                    'archive_owner_office_id' => $before['archive_owner_office_id'] ?? null,
                    'archive_review_status' => $before['archive_review_status'] ?? null,
                    'content_sha256' => $before['content_sha256'] ?? null,
                ]);
                $restoredFiles++;
            }

            if (Schema::hasTable('dr_forms') && Schema::hasColumn('dr_forms', 'owning_unit_id')) {
                foreach ((array) ($manifest['form_changes'] ?? []) as $entry) {
                    if (empty($entry['id'])) {
                        continue;
                    }
                    DynamicForm::where('id', (string) $entry['id'])
                        ->update(['owning_unit_id' => $entry['before_owning_unit_id'] ?? null]);
                    $restoredForms++;
                }
            }

            // Non-resurrection guarantee: JANGAN PERNAH memulihkan role `'manager'` atau share `'manager'` yang sudah dicabut.
            // Akun yang sempat dipromosikan ke `office_admin` dikembalikan ke `editor` biasa dan hak IAM Drive diturunkan ke `user`.
            if (Schema::hasTable('drive_unit_members')) {
                foreach ((array) ($manifest['unit_member_changes'] ?? []) as $entry) {
                    if (($entry['action'] ?? '') === 'promoted_to_office_admin' && ! empty($entry['id'])) {
                        if (! empty($entry['user_id'])) {
                            DrSecurityOutboxService::acquireWriterLocks(['drive_unit_member:'.(int) $entry['user_id'], 'user:'.(int) $entry['user_id']]);
                        }
                        $updated = DB::table('drive_unit_members')
                            ->where('id', (int) $entry['id'])
                            ->where('role', DriveAccess::ROLE_OFFICE_ADMIN)
                            ->update(['role' => 'editor', 'updated_at' => now()]);
                        if ($updated > 0 && ! empty($entry['user_id']) && ! empty($entry['drive_unit_id'])) {
                            DrSecurityOutboxService::recordUnitMemberMutation((int) $entry['user_id'], [(int) $entry['drive_unit_id']], 'downgraded', 'migration_rollback', 'editor');
                        }
                        $downgradedOfficeAdmins += $updated;

                        if (! empty($entry['user_id'])) {
                            $targetUser = User::withTrashed()->find((int) $entry['user_id']);
                            if ($targetUser) {
                                DriveAccess::downgradeIamDriveAdminRole($targetUser, 'migration_rollback');
                            }
                        }
                    }
                }
            }

            DriveAccess::clearCache();
            DriveAccess::recordAudit(null, null, 'Drive Stage3B Migration Rolled Back', [
                'manifest' => basename($manifestPath),
                'restored_files' => $restoredFiles,
                'restored_forms' => $restoredForms,
                'downgraded_office_admins_non_resurrection' => $downgradedOfficeAdmins,
                'resurrected_legacy_managers' => 0,
                'result' => 'rolled_back',
            ]);
        });

        $this->line(json_encode([
            'mode' => 'rollback',
            'manifest_path' => $manifestPath,
            'restored_files' => $restoredFiles,
            'restored_forms' => $restoredForms,
            'downgraded_office_admins_to_editor' => $downgradedOfficeAdmins,
            'resurrected_legacy_manager_privileges' => 0,
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    /**
     * @return array<string, array<mixed>>|null
     */
    private function parseUnitUserMap(mixed $raw, string $flag): ?array
    {
        if ($raw === null || $raw === '') {
            return [];
        }

        $str = trim((string) $raw);
        if (is_file($str)) {
            $str = (string) file_get_contents($str);
        }

        $decoded = json_decode($str, true);
        if (! is_array($decoded)) {
            $this->error("Option {$flag} harus berupa JSON valid atau path file JSON.");

            return null;
        }

        $normalized = [];
        foreach ($decoded as $unitKey => $entries) {
            $normalized[(string) $unitKey] = is_array($entries) ? $entries : [$entries];
        }

        return $normalized;
    }

    private function isUserMappedForUnit(array $map, ?DriveUnit $unit, int $unitId, int $userId, ?User $user): bool
    {
        $candidates = array_merge(
            $unit ? (array) ($map[(string) $unit->slug] ?? []) : [],
            (array) ($map[(string) $unitId] ?? [])
        );
        foreach ($candidates as $cand) {
            if ((string) $cand === (string) $userId || ($user && strcasecmp((string) $cand, (string) $user->username) === 0)) {
                return true;
            }
        }

        return false;
    }

    private function resolveKeepAccessRole(array $keepMap, ?DriveUnit $unit, int $unitId, int $userId, ?User $user): ?string
    {
        $entries = array_replace(
            $unit ? (array) ($keepMap[(string) $unit->slug] ?? []) : [],
            (array) ($keepMap[(string) $unitId] ?? [])
        );
        foreach ($entries as $key => $val) {
            $isAssocRole = in_array($val, ['viewer', 'editor'], true);
            $targetUserRef = $isAssocRole ? (string) $key : (string) $val;
            $role = $isAssocRole ? (string) $val : 'editor';

            if ($targetUserRef === (string) $userId || ($user && strcasecmp($targetUserRef, (string) $user->username) === 0)) {
                return $role;
            }
        }

        return null;
    }

    private function computeStorageSha256(\Illuminate\Contracts\Filesystem\Filesystem $disk, string $key): ?string
    {
        if ($key === '') {
            return null;
        }
        try {
            if (! $disk->exists($key)) {
                return null;
            }
            $stream = $disk->readStream($key);
            if (! is_resource($stream)) {
                return null;
            }
            $ctx = hash_init('sha256');
            while (! feof($stream)) {
                $chunk = fread($stream, 65536);
                if ($chunk !== false && $chunk !== '') {
                    hash_update($ctx, $chunk);
                }
            }
            fclose($stream);

            return hash_final($ctx);
        } catch (\Throwable) {
            return null;
        }
    }

    private function writeManifestFile(array $manifest): string
    {
        $isE2e = getenv('E2E_PROFILE') !== false || is_dir(storage_path('e2e/runs'));
        $dir = $isE2e ? storage_path('e2e/runs') : storage_path('app/drive-migrations');
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $prefix = $manifest['mode'] === 'dry_run' ? 'stage3b-migration-dryrun-' : 'stage3b-migration-manifest-';
        $target = $dir . DIRECTORY_SEPARATOR . $prefix . date('Ymd_His') . '_' . bin2hex(random_bytes(3)) . '.json';
        $tmp = $target . '.tmp';
        file_put_contents($tmp, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        rename($tmp, $target);

        return $target;
    }
}
