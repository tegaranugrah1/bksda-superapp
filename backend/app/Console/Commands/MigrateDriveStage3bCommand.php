<?php

namespace App\Console\Commands;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Support\Security\DriveAccess;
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
                            {--confirm-production : Konfirmasi eksplisit jika dijalankan pada APP_ENV=production}';

    protected $description = 'Migrasi aman & idempoten BKSDA Drive menuju model 3-role Stage 3B (tanpa menyentuh berkas Drive Saya pribadi).';

    public function handle(): int
    {
        $rollbackPath = $this->option('rollback');
        $isApply = (bool) $this->option('apply');
        $isDryRun = ! $isApply && ! $rollbackPath;

        if ($this->isDevDatabaseTarget()) {
            $this->error('FAIL-CLOSED: drive:migrate-stage3b dilarang menyentuh database development (:5435 / bksda_superapp).');

            return self::FAILURE;
        }

        if (app()->environment('production') && ! $this->option('confirm-production')) {
            $this->error('FAIL-CLOSED: Jalankan --confirm-production untuk mengeksekusi migrasi pada lingkungan production.');

            return self::FAILURE;
        }

        if ($rollbackPath) {
            return $this->handleRollback((string) $rollbackPath);
        }

        $adminMap = $this->parseOfficeAdminMap($this->option('office-admin-map'));
        if ($adminMap === null) {
            return self::FAILURE;
        }

        $manifest = [
            'version' => 'stage3b-migration-v1',
            'executed_at' => now()->toIso8601String(),
            'mode' => $isDryRun ? 'dry_run' : 'apply',
            'removed_manager_shares' => [],
            'unit_member_changes' => [],
            'archive_file_changes' => [],
            'created_archive_folder_ids' => [],
            'form_changes' => [],
            'summary' => [
                'legacy_manager_shares_removed' => 0,
                'unit_members_promoted_office_admin' => 0,
                'unit_members_downgraded_editor' => 0,
                'unit_members_removed_inactive' => 0,
                'official_archives_migrated' => 0,
                'official_archives_manual_review' => 0,
                'forms_backfilled' => 0,
                'personal_non_archive_files_untouched' => 0,
            ],
        ];

        $runAction = function () use ($isDryRun, $adminMap, &$manifest): void {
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

            // 2. Legacy drive_unit_members.role = 'manager'
            if (Schema::hasTable('drive_unit_members')) {
                $unitsById = DriveUnit::all()->keyBy('id');
                $legacyMembers = DB::table('drive_unit_members')
                    ->where('role', 'manager')
                    ->get();

                foreach ($legacyMembers as $member) {
                    $unitId = (int) $member->drive_unit_id;
                    $userId = (int) $member->user_id;
                    $unit = $unitsById->get($unitId);
                    $user = User::withTrashed()->find($userId);

                    $mappedForUnit = false;
                    if ($unit) {
                        $candidates = array_merge(
                            $adminMap[(string) $unit->slug] ?? [],
                            $adminMap[(string) $unitId] ?? []
                        );
                        foreach ($candidates as $cand) {
                            if ((string) $cand === (string) $userId || ($user && strcasecmp((string) $cand, (string) $user->username) === 0)) {
                                $mappedForUnit = true;
                                break;
                            }
                        }
                    }

                    if ($mappedForUnit && $user && DriveAccess::isEligibleOfficeAdminForUnit($user, $unitId)) {
                        $action = 'promoted_to_office_admin';
                        $newRole = DriveAccess::ROLE_OFFICE_ADMIN;
                        $manifest['summary']['unit_members_promoted_office_admin']++;
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')
                                ->where('id', $member->id)
                                ->update(['role' => $newRole, 'updated_at' => now()]);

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
                    } elseif ($user && DriveAccess::isEffectiveActiveUser($user)) {
                        $action = 'downgraded_to_editor';
                        $newRole = 'editor';
                        $manifest['summary']['unit_members_downgraded_editor']++;
                        if (! $isDryRun) {
                            $reason = $mappedForUnit ? 'ineligible_office_admin_placement' : 'unmapped_legacy_manager';
                            DB::table('drive_unit_members')
                                ->where('id', $member->id)
                                ->update(['role' => $newRole, 'updated_at' => now()]);
                            DriveAccess::downgradeIamDriveAdminRole($user, $reason);
                            DriveAccess::recordAudit(null, null, 'Drive Migration Legacy Manager Downgraded', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'reason' => $reason,
                                'result' => 'downgraded_to_editor',
                            ]);
                        }
                    } else {
                        $action = 'removed_inactive';
                        $newRole = null;
                        $manifest['summary']['unit_members_removed_inactive']++;
                        if (! $isDryRun) {
                            DB::table('drive_unit_members')->where('id', $member->id)->delete();
                            if ($user) {
                                DriveAccess::downgradeIamDriveAdminRole($user, 'migration_removed_inactive');
                            }
                            DriveAccess::recordAudit(null, $user, 'Drive Migration Legacy Inactive Member Removed', [
                                'target_user_id' => $userId,
                                'office_scope' => $unitId,
                                'result' => 'deleted',
                            ]);
                        }
                    }

                    $manifest['unit_member_changes'][] = [
                        'id' => (int) $member->id,
                        'drive_unit_id' => $unitId,
                        'user_id' => $userId,
                        'before_role' => 'manager',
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

        if ($isDryRun) {
            $runAction();
        } else {
            DB::transaction(function () use ($runAction, &$manifest): void {
                $runAction();
                DriveAccess::clearCache();
                DriveAccess::recordAudit(null, null, 'Drive Stage3B Migration Applied', [
                    'summary' => $manifest['summary'],
                    'result' => 'applied',
                ]);
            });
        }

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
                        $updated = DB::table('drive_unit_members')
                            ->where('id', (int) $entry['id'])
                            ->where('role', DriveAccess::ROLE_OFFICE_ADMIN)
                            ->update(['role' => 'editor', 'updated_at' => now()]);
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
     * @return array<string, list<string|int>>|null
     */
    private function parseOfficeAdminMap(mixed $raw): ?array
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
            $this->error('Option --office-admin-map harus berupa JSON valid atau path file JSON.');

            return null;
        }

        $normalized = [];
        foreach ($decoded as $unitKey => $users) {
            $normalized[(string) $unitKey] = is_array($users) ? array_values($users) : [$users];
        }

        return $normalized;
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

    private function isDevDatabaseTarget(): bool
    {
        if (config('database.default') !== 'pgsql') {
            return false;
        }
        $dbName = (string) config('database.connections.pgsql.database');
        $port = (string) config('database.connections.pgsql.port');

        return $dbName === 'bksda_superapp' || $port === '5435';
    }
}
