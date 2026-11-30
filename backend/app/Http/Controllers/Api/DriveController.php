<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
use App\Support\Security\DriveFileValidator;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DrTimestamp;
use App\Support\Security\LikePattern;
use App\Support\Security\UploadValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class DriveController extends Controller
{
    /**
     * GET /api/drive
     * Menampilkan daftar folder & berkas, statistik kuota, capability UI, dan daftar unit kerja.
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! DriveAccess::isEffectiveActiveUser($user)) {
            return response()->json(['message' => 'Akun pengguna atau status kepegawaian tidak aktif.'], 403);
        }

        $space = $request->query('space', 'my'); // 'my' | unitId
        $folderId = $request->query('folder_id') ? (int) $request->query('folder_id') : null;
        $search = mb_substr(trim((string) $request->query('search', '')), 0, 100);
        $filter = $request->query('filter', 'all'); // 'all' | 'starred' | 'trash' | 'shared_with_me'
        $perPageParam = $request->query('per_page');
        $perPage = $perPageParam !== null ? min(200, max(1, (int) $perPageParam)) : null;
        $page = max(1, (int) $request->query('page', 1));

        return DriveAccess::withRequestCache($user, function () use ($request, $user, $space, $folderId, $search, $filter, $perPage, $page): JsonResponse {
            $unit = null;
            $targetFolder = $folderId ? DriveFolder::find($folderId) : null;
            if ($space !== 'my') {
                $unit = DriveUnit::findOrFail((int) $space);
                if (! DriveAccess::canRead($user, $unit)) {
                    if (! ($targetFolder && (int) $targetFolder->unit_id === (int) $unit->id && DriveAccess::canReadFolder($user, $targetFolder))) {
                        DriveAccess::recordAudit($request, $user, 'Drive Unit Access Denied', [
                            'resource_type' => 'unit',
                            'resource_id' => $unit->id,
                            'office_scope' => $unit->id,
                            'reason' => 'unauthorized_unit',
                            'result' => 'denied',
                        ], 403);

                        return response()->json(['message' => 'Anda tidak memiliki akses ke Drive Unit ini.'], 403);
                    }
                }
            }

            if ($targetFolder && ! DriveAccess::canReadFolder($user, $targetFolder)) {
                DriveAccess::recordAudit($request, $user, 'Drive Folder Access Denied', [
                    'resource_type' => 'folder',
                    'resource_id' => $targetFolder->id,
                    'office_scope' => $targetFolder->unit_id,
                    'reason' => $targetFolder->unit_id === null ? 'personal_privacy_denied' : 'unauthorized_folder',
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => 'Anda tidak memiliki akses ke folder ini.'], 403);
            }

            $starredFolderIds = [];
            $starredFileIds = [];
            foreach (DB::table('drive_stars')->where('user_id', $user->id)->get(['folder_id', 'file_id']) as $starRow) {
                if ($starRow->folder_id !== null) {
                    $starredFolderIds[(int) $starRow->folder_id] = true;
                }
                if ($starRow->file_id !== null) {
                    $starredFileIds[(int) $starRow->file_id] = true;
                }
            }

            $folderQuery = DriveFolder::query();
            $fileQuery = DriveFile::query()->where('is_current_archive', true);

            if ($filter === 'trash') {
                $folderQuery->onlyTrashed();
                $fileQuery->onlyTrashed();
            } else {
                $folderQuery->whereNull('deleted_at');
                $fileQuery->whereNull('deleted_at');
            }

            if ($filter === 'starred') {
                $folderQuery->whereIn('id', array_keys($starredFolderIds) ?: [-1]);
                $fileQuery->whereIn('id', array_keys($starredFileIds) ?: [-1]);
            }

            if ($filter === 'shared_with_me') {
                $userUnits = DriveAccess::getUserUnitIds($user);
                $shares = DriveShare::where('share_type', 'internal')
                    ->whereIn('role', ['viewer', 'editor'])
                    ->where(function ($q) use ($user, $userUnits) {
                        $q->where('user_id', $user->id)
                            ->orWhereIn('unit_id', $userUnits);
                    })
                    ->get();

                $sharedFileIds = $shares->whereNotNull('file_id')->pluck('file_id');
                $sharedFolderIds = $shares->whereNotNull('folder_id')->pluck('folder_id');

                $folderQuery->whereIn('id', $sharedFolderIds);
                $fileQuery->whereIn('id', $sharedFileIds);
            } elseif ($unit) {
                $folderQuery->where('unit_id', $unit->id);
                $fileQuery->where('unit_id', $unit->id);
            } else {
                $folderQuery->where('user_id', $user->id)->whereNull('unit_id');
                $fileQuery->where('user_id', $user->id)->whereNull('unit_id');
            }

            if ($search === '' && $filter === 'all') {
                if ($folderId) {
                    $folderQuery->where('parent_id', $folderId);
                    $fileQuery->where('folder_id', $folderId);
                } else {
                    $folderQuery->whereNull('parent_id');
                    $fileQuery->whereNull('folder_id');
                }
            } elseif ($search !== '') {
                $likeOp = LikePattern::operator();
                $pattern = LikePattern::contains($search);
                $folderQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$pattern]);
                $fileQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$pattern]);
            }

            $folders = $folderQuery->with([
                'unit:id,slug,name',
                'parent' => fn ($q) => $q->withTrashed()->select(['id', 'deleted_at']),
            ])
                ->orderBy('name')
                ->get()
                ->filter(function ($f) use ($user, $filter) {
                    if ($filter !== 'trash' && $f->parent && $f->parent->trashed()) {
                        return false;
                    }

                    return DriveAccess::canReadFolder($user, $f);
                })
                ->map(function ($f) use ($user, $starredFolderIds) {
                    $isProtected = DriveAccess::isProtectedOfficialArchive($f);
                    $canWriteFolder = ! $isProtected && DriveAccess::canWriteFolder($user, $f);
                    $f->setAttribute('can_write', $canWriteFolder);
                    $f->setAttribute('is_starred', isset($starredFolderIds[$f->id]));
                    $f->setAttribute('is_protected_archive', $isProtected);

                    return $f;
                })
                ->values();

            $files = $fileQuery->with([
                'folder' => fn ($q) => $q->withTrashed()->select(['id', 'unit_id', 'location_id', 'user_id', 'parent_id', 'is_restricted', 'is_system_managed', 'folder_scope', 'resor_code', 'room_code', 'deleted_at']),
                'unit:id,slug,name',
            ])
                ->orderByDesc('created_at')
                ->get()
                ->filter(function ($f) use ($user, $filter) {
                    if ($filter !== 'trash' && $f->folder && $f->folder->trashed()) {
                        return false;
                    }

                    return DriveAccess::canReadFile($user, $f);
                })
                ->map(function ($f) use ($user, $starredFileIds) {
                    $isLocked = DriveAccess::isProtectedOfficialArchive($f);
                    $canWriteFile = ! $isLocked && DriveAccess::canWriteFile($user, $f);
                    $f->setAttribute('can_write', $canWriteFile);
                    $f->setAttribute('is_starred', isset($starredFileIds[$f->id]));
                    $f->setAttribute('is_locked_archive', $isLocked);

                    return $f;
                })
                ->values();

            $totalFolders = $folders->count();
            $totalFiles = $files->count();
            $foldersHasMore = false;
            $filesHasMore = false;
            if ($perPage !== null) {
                $offset = ($page - 1) * $perPage;
                $foldersHasMore = ($offset + $perPage) < $totalFolders;
                $filesHasMore = ($offset + $perPage) < $totalFiles;
                $folders = $folders->slice($offset, $perPage)->values();
                $files = $files->slice($offset, $perPage)->values();
            }

            $breadcrumbs = [];
            if ($targetFolder && $filter === 'all') {
                $curr = $targetFolder;
                $visited = [];
                while ($curr && ! isset($visited[$curr->id]) && DriveAccess::canReadFolder($user, $curr)) {
                    $visited[$curr->id] = true;
                    array_unshift($breadcrumbs, ['id' => $curr->id, 'name' => $curr->name]);
                    $curr = $curr->parent_id ? DriveFolder::find($curr->parent_id) : null;
                }
            }

            if ($unit && ! DriveAccess::canRead($user, $unit)) {
                $usedBytes = 0;
                $quotaBytes = 0;
            } else {
                [$usedBytes, , $quotaBytes] = $this->resolveQuotaState($unit?->id, (int) $user->id);
            }
            $userRole = $unit ? DriveAccess::unitRole($user, $unit) : 'owner';

            $allUnits = DriveAccess::cachedUnits()->map(function ($u) use ($user) {
                $role = DriveAccess::unitRole($user, $u);

                return [
                    'id' => $u->id,
                    'slug' => $u->slug,
                    'name' => $u->name,
                    'can_access' => $role !== null,
                    'role' => $role,
                ];
            })->filter(fn ($u) => $u['can_access'])->values();

            $spaceCanWrite = $filter === 'shared_with_me'
                ? false
                : ($targetFolder
                    ? DriveAccess::canWriteFolder($user, $targetFolder)
                    : ($unit ? DriveAccess::canWrite($user, $unit) : true));

            return response()->json([
                'space' => $space,
                'unit' => $unit ? ['id' => $unit->id, 'name' => $unit->name, 'slug' => $unit->slug, 'role' => $userRole] : null,
                'current_folder_id' => $folderId,
                'breadcrumbs' => $breadcrumbs,
                'folders' => $folders,
                'files' => $files,
                'meta' => [
                    'page' => $page,
                    'per_page' => $perPage,
                    'total_folders' => $totalFolders,
                    'total_files' => $totalFiles,
                    'folders_has_more' => $foldersHasMore,
                    'files_has_more' => $filesHasMore,
                    'has_more' => $foldersHasMore || $filesHasMore,
                ],
                'storage' => [
                    'used_bytes' => $usedBytes,
                    'quota_bytes' => $quotaBytes,
                    'used_percent' => $quotaBytes > 0 ? round(($usedBytes / $quotaBytes) * 100, 1) : 0,
                ],
                'units' => $allUnits,
                'capabilities' => DriveAccess::capabilitiesFor($user, $unit),
                'can_write' => $spaceCanWrite,
            ]);
        });
    }

    /**
     * POST /api/drive/folders
     */
    public function createFolder(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'parent_id' => ['nullable', 'integer', 'exists:drive_folders,id'],
            'unit_id' => ['nullable', 'integer', 'exists:drive_units,id'],
            'color' => ['nullable', 'string', 'max:32'],
        ]);

        $user = $request->user();
        $parentFolder = null;
        if (! empty($validated['parent_id'])) {
            $parentFolder = DriveFolder::find($validated['parent_id']);
            if (! $parentFolder) {
                return response()->json(['message' => 'Folder induk tidak ditemukan atau sudah dihapus.'], 404);
            }
            if (! DriveAccess::canWriteFolder($user, $parentFolder)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di folder ini (folder terproteksi atau lokasi nonaktif).'], 403);
            }
        } elseif (! empty($validated['unit_id'])) {
            $unit = DriveUnit::findOrFail($validated['unit_id']);
            if (! DriveAccess::canWrite($user, $unit)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di Drive Unit ini.'], 403);
            }
        }

        $unitId = $parentFolder ? $parentFolder->unit_id : ($validated['unit_id'] ?? null);
        $isRestricted = $parentFolder ? (bool) $parentFolder->is_restricted : false;
        $folderScope = $parentFolder?->folder_scope ?: 'general';
        $locationId = $parentFolder?->location_id;
        $resorCode = $parentFolder?->resor_code;
        $roomCode = $parentFolder?->room_code;

        $cleanName = $this->sanitizeFilesystemName($validated['name'], 'folder');

        $folder = DriveFolder::create([
            'unit_id' => $unitId,
            'location_id' => $locationId,
            'user_id' => $user->id,
            'parent_id' => $parentFolder?->id,
            'name' => $cleanName,
            'color' => $validated['color'] ?? null,
            'is_restricted' => $isRestricted,
            'folder_scope' => $folderScope,
            'resor_code' => $resorCode,
            'room_code' => $roomCode,
        ]);

        return response()->json([
            'message' => 'Folder berhasil dibuat.',
            'folder' => $folder,
        ], 201);
    }

    /**
     * Resolve folder/file, enforce official archive protection, and enforce write permission.
     */
    private function resolveWritableItem(?\App\Models\User $user, string $type, int $id, bool $trashed = false): DriveFolder|DriveFile|JsonResponse
    {
        if (! $user || ! DriveAccess::isEffectiveActiveUser($user)) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        if ($type === 'folder') {
            $folder = ($trashed ? DriveFolder::onlyTrashed() : DriveFolder::query())->findOrFail($id);
            if (DriveAccess::isProtectedOfficialArchive($folder) || DriveAccess::folderTreeContainsProtectedArchive($folder->id)) {
                DriveAccess::recordAudit(request(), $user, 'Drive Archive Protection Blocked', [
                    'resource_type' => 'folder',
                    'resource_id' => $folder->id,
                    'office_scope' => $folder->unit_id,
                    'reason' => 'folder_contains_protected_archive',
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => 'Folder arsip resmi kedinasan terproteksi dan tidak dapat diubah atau dihapus.'], 403);
            }

            return DriveAccess::canWriteFolder($user, $folder)
                ? $folder
                : response()->json(['message' => 'Unauthorized'], 403);
        }

        $file = ($trashed ? DriveFile::onlyTrashed() : DriveFile::query())->findOrFail($id);
        if (DriveAccess::isHistoricalArchive($file)) {
            return response()->json([
                'message' => 'Arsip resmi historis bersifat baca-saja dan tidak dapat dimodifikasi.',
            ], 403);
        }
        if (DriveAccess::isProtectedOfficialArchive($file)) {
            DriveAccess::recordAudit(request(), $user, 'Drive Archive Protection Blocked', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'office_scope' => $file->archive_owner_office_id ?: $file->unit_id,
                'reason' => 'locked_official_archive',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Arsip resmi kedinasan terkunci dan tidak dapat diubah atau dihapus melalui Drive.'], 403);
        }

        return DriveAccess::canWriteFile($user, $file)
            ? $file
            : response()->json(['message' => 'Unauthorized'], 403);
    }

    /**
     * PUT /api/drive/{type}/{id}/rename
     */
    public function rename(Request $request, string $type, int $id): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
        ]);

        $model = $this->resolveWritableItem($request->user(), $type, $id);
        if ($model instanceof JsonResponse) {
            return $model;
        }

        $cleanName = $this->sanitizeFilesystemName($validated['name'], $type === 'folder' ? 'folder' : 'file');
        $model->update(['name' => $cleanName]);

        return response()->json(['message' => 'Nama berhasil diperbarui.', 'item' => $model]);
    }

    /**
     * PUT /api/drive/{type}/{id}/star
     */
    public function toggleStar(Request $request, string $type, int $id): JsonResponse
    {
        $user = $request->user();
        $model = $type === 'folder' ? DriveFolder::findOrFail($id) : DriveFile::findOrFail($id);
        if ($model instanceof DriveFile && DriveAccess::isHistoricalArchive($model)) {
            return response()->json(['message' => 'Arsip resmi historis bersifat baca-saja dan tidak dapat diubah namanya.'], 403);
        }
        $canRead = $type === 'folder'
            ? DriveAccess::canReadFolder($user, $model)
            : DriveAccess::canReadFile($user, $model);

        if (! $canRead) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }

        $column = $type === 'folder' ? 'folder_id' : 'file_id';
        $existing = DB::table('drive_stars')
            ->where('user_id', $user->id)
            ->where($column, $model->id)
            ->first();

        if ($existing) {
            DB::table('drive_stars')->where('id', $existing->id)->delete();
            $isStarred = false;
        } else {
            DB::table('drive_stars')->insert([
                'user_id' => $user->id,
                'folder_id' => $type === 'folder' ? $model->id : null,
                'file_id' => $type === 'file' ? $model->id : null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $isStarred = true;
        }

        return response()->json(['message' => 'Status bintang diperbarui.', 'is_starred' => $isStarred]);
    }

    /**
     * DELETE /api/drive/{type}/{id} (Soft Delete to Trash)
     */
    public function trash(Request $request, string $type, int $id): JsonResponse
    {
        $model = $this->resolveWritableItem($request->user(), $type, $id);
        if ($model instanceof JsonResponse) {
            return $model;
        }

        DB::transaction(function () use ($model) {
            if ($model instanceof DriveFolder) {
                $allFolderIds = array_merge([$model->id], $this->collectDescendantFolderIds($model->id));
                DriveFile::whereIn('folder_id', $allFolderIds)->delete();
                DriveFolder::whereIn('id', $allFolderIds)->delete();
            } else {
                $model->delete();
            }
        });

        return response()->json(['message' => 'Item berhasil dipindahkan ke sampah.']);
    }

    private function hasTrashedRestrictedAncestor(?int $folderId): bool
    {
        $currId = $folderId;
        $visited = [];

        while ($currId !== null && ! isset($visited[$currId])) {
            $visited[$currId] = true;
            $ancestor = DriveFolder::withTrashed()
                ->select(['id', 'parent_id', 'is_restricted', 'deleted_at'])
                ->find($currId);
            if (! $ancestor) {
                break;
            }
            if ($ancestor->trashed() && $ancestor->is_restricted) {
                return true;
            }
            $currId = $ancestor->parent_id;
        }

        return false;
    }

    /**
     * POST /api/drive/{type}/{id}/restore
     */
    public function restore(Request $request, string $type, int $id): JsonResponse
    {
        $model = $this->resolveWritableItem($request->user(), $type, $id, trashed: true);
        if ($model instanceof JsonResponse) {
            return $model;
        }

        $ancestorFolderId = $model instanceof DriveFolder ? $model->parent_id : $model->folder_id;
        if ($this->hasTrashedRestrictedAncestor($ancestorFolderId)) {
            return response()->json([
                'message' => 'Folder induk terbatas sedang berada di Sampah. Pulihkan folder induknya terlebih dahulu.',
            ], 422);
        }

        DB::transaction(function () use ($model) {
            if ($model instanceof DriveFolder) {
                if ($model->parent_id) {
                    $parent = DriveFolder::withTrashed()->find($model->parent_id);
                    if (! $parent || $parent->trashed()) {
                        $model->parent_id = null;
                        $model->save();
                    }
                }
                $allFolderIds = array_merge([$model->id], $this->collectDescendantFolderIds($model->id, withTrashed: true));
                DriveFolder::withTrashed()->whereIn('id', $allFolderIds)->restore();
                DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->restore();
            } else {
                if ($model->folder_id) {
                    $parent = DriveFolder::withTrashed()->find($model->folder_id);
                    if (! $parent || $parent->trashed()) {
                        $model->folder_id = null;
                        $model->save();
                    }
                }
                $model->restore();
            }
        });

        DriveAccess::recordAudit($request, $request->user(), 'Drive Item Restored', [
            'resource_type' => $type,
            'resource_id' => $model->id,
            'office_scope' => $model->unit_id,
            'result' => 'restored',
        ], 200);

        return response()->json(['message' => 'Item berhasil dipulihkan.']);
    }

    private function deleteStorageObjectSafely(?string $s3Key): bool
    {
        if ($s3Key === null || $s3Key === '') {
            return true;
        }

        try {
            $disk = Storage::disk('drive');
            if (! $disk->exists($s3Key)) {
                return true;
            }
            if ($disk->delete($s3Key)) {
                return true;
            }
            Log::warning("Drive storage delete returned false for key: {$s3Key}");

            return false;
        } catch (\Throwable $e) {
            Log::warning("Drive storage delete failed for key {$s3Key}: {$e->getMessage()}");

            return false;
        }
    }

    /**
     * DELETE /api/drive/{type}/{id}/force (Permanent Deletion)
     */
    public function forceDelete(Request $request, string $type, int $id): JsonResponse
    {
        $model = $this->resolveWritableItem($request->user(), $type, $id, trashed: true);
        if ($model instanceof JsonResponse) {
            return $model;
        }

        if ($model instanceof DriveFolder) {
            $allFolderIds = array_merge([$model->id], $this->collectDescendantFolderIds($model->id, withTrashed: true));
            $files = DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->get();
            foreach ($files as $file) {
                if (DriveAccess::isProtectedOfficialArchive($file)) {
                    return response()->json(['message' => 'Folder mengandung arsip kedinasan terproteksi dan tidak dapat dihapus permanen.'], 403);
                }
                if (! $this->deleteStorageObjectSafely($file->s3_key)) {
                    return response()->json([
                        'message' => 'Gagal menghapus objek berkas dari storage. Penghapusan permanen dibatalkan agar tidak meninggalkan file yatim.',
                    ], 502);
                }
            }

            DB::transaction(function () use ($allFolderIds, $files) {
                $fileIds = $files->pluck('id')->all();
                $fileShareIds = ! empty($fileIds) ? DriveShare::whereIn('file_id', $fileIds)->pluck('id')->all() : [];
                $folderShareIds = DriveShare::whereIn('folder_id', $allFolderIds)->pluck('id')->all();
                $lockKeys = array_merge(
                    array_map(static fn ($fid): string => "drive_folder:{$fid}", $allFolderIds),
                    array_map(static fn ($id): string => "drive_file:{$id}", $fileIds),
                    array_map(static fn ($sid): string => "drive_share:{$sid}", array_merge($fileShareIds, $folderShareIds))
                );
                DrSecurityOutboxService::acquireWriterLocks($lockKeys);

                if (! empty($fileIds)) {
                    if ($fileShareIds !== []) {
                        DrSecurityOutboxService::revokeSharesByIds($fileShareIds, 'drive_force_delete_folder_files');
                    }
                    DB::table('drive_stars')->whereIn('file_id', $fileIds)->delete();
                    foreach ($files as $f) {
                        DrSecurityOutboxService::record('drive_file.security_changed', 'drive_file', (int) $f->id, [
                            'id' => (int) $f->id,
                            's3_key' => $f->s3_key,
                            'reason' => 'force_deleted',
                        ]);
                    }
                    DriveFile::withTrashed()->whereIn('id', $fileIds)->forceDelete();
                }
                if ($folderShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($folderShareIds, 'drive_force_delete_folders');
                }
                DB::table('drive_stars')->whereIn('folder_id', $allFolderIds)->delete();
                DriveFolder::withTrashed()->whereIn('id', $allFolderIds)->forceDelete();
            });
        } else {
            if (! $this->deleteStorageObjectSafely($model->s3_key)) {
                return response()->json([
                    'message' => 'Gagal menghapus objek berkas dari storage. Penghapusan permanen dibatalkan agar tidak meninggalkan file yatim.',
                ], 502);
            }

            DB::transaction(function () use ($model) {
                $fileShareIds = DriveShare::where('file_id', $model->id)->pluck('id')->all();
                $lockKeys = array_merge(["drive_file:{$model->id}"], array_map(static fn ($sid): string => "drive_share:{$sid}", $fileShareIds));
                DrSecurityOutboxService::acquireWriterLocks($lockKeys);
                if ($fileShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($fileShareIds, 'drive_force_delete_file');
                }
                DB::table('drive_stars')->where('file_id', $model->id)->delete();
                $model->forceDelete();
            });
        }

        DriveAccess::recordAudit($request, $request->user(), 'Drive Force Delete', [
            'resource_type' => $type,
            'resource_id' => $id,
            'office_scope' => $model->unit_id,
            'result' => 'deleted_permanently',
        ], 200);

        return response()->json(['message' => 'Item berhasil dihapus permanen.']);
    }

    /**
     * DELETE /api/drive/trash/empty
     */
    public function emptyTrash(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! DriveAccess::isEffectiveActiveUser($user)) {
            return response()->json(['message' => 'Akun tidak aktif.'], 403);
        }

        $space = (string) $request->input('space', $request->query('space', 'my'));
        $unit = null;
        if ($space !== '' && $space !== 'my') {
            $unit = DriveUnit::findOrFail((int) $space);
            if (! DriveAccess::canWrite($user, $unit)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis untuk mengosongkan sampah Drive Unit ini.'], 403);
            }
        }

        $folderBase = DriveFolder::onlyTrashed();
        $fileBase = DriveFile::onlyTrashed();

        if ($unit) {
            $folderBase->where('unit_id', $unit->id);
            $fileBase->where('unit_id', $unit->id);
        } else {
            $folderBase->where('user_id', $user->id)->whereNull('unit_id');
            $fileBase->where('user_id', $user->id)->whereNull('unit_id');
        }

        $trashedFiles = $fileBase->get()->filter(
            fn (DriveFile $f) => ! DriveAccess::isProtectedOfficialArchive($f) && DriveAccess::canWriteFile($user, $f)
        );
        $trashedFolders = $folderBase->get()->filter(
            fn (DriveFolder $f) => ! DriveAccess::isProtectedOfficialArchive($f)
                && ! DriveAccess::folderTreeContainsProtectedArchive($f->id)
                && DriveAccess::canWriteFolder($user, $f)
        );

        $deletedFiles = 0;
        $deletedFolders = 0;
        $failedCount = 0;

        foreach ($trashedFiles as $file) {
            if (! $this->deleteStorageObjectSafely($file->s3_key)) {
                $failedCount++;
                continue;
            }
            DB::transaction(function () use ($file, &$deletedFiles) {
                $shareIds = DriveShare::where('file_id', $file->id)->pluck('id')->all();
                DrSecurityOutboxService::acquireWriterLocks(array_merge(
                    ["drive_file:{$file->id}"],
                    array_map(static fn ($sid): string => "drive_share:{$sid}", $shareIds)
                ));
                if ($shareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($shareIds, 'drive_empty_trash_file');
                }
                DB::table('drive_stars')->where('file_id', $file->id)->delete();
                $file->forceDelete();
                $deletedFiles++;
            });
        }

        $folderIds = $trashedFolders->pluck('id')->all();
        foreach (array_reverse($folderIds) as $fid) {
            $folder = DriveFolder::withTrashed()->find($fid);
            if (! $folder || ! $folder->trashed() || DriveAccess::folderTreeContainsProtectedArchive($folder->id)) {
                continue;
            }

            $allTreeIds = array_merge([$folder->id], $this->collectDescendantFolderIds($folder->id, withTrashed: true));
            $remainingChildFiles = DriveFile::withTrashed()->whereIn('folder_id', $allTreeIds)->get();

            $treeBlocked = false;
            foreach ($remainingChildFiles as $cf) {
                if (DriveAccess::isProtectedOfficialArchive($cf) || ! DriveAccess::canWriteFile($user, $cf) || ! $this->deleteStorageObjectSafely($cf->s3_key)) {
                    $treeBlocked = true;
                    $failedCount++;
                } else {
                    DB::transaction(function () use ($cf, &$deletedFiles) {
                        $shareIds = DriveShare::where('file_id', $cf->id)->pluck('id')->all();
                        DrSecurityOutboxService::acquireWriterLocks(array_merge(
                            ["drive_file:{$cf->id}"],
                            array_map(static fn ($sid): string => "drive_share:{$sid}", $shareIds)
                        ));
                        if ($shareIds !== []) {
                            DrSecurityOutboxService::revokeSharesByIds($shareIds, 'drive_empty_trash_folder_file');
                        }
                        DB::table('drive_stars')->where('file_id', $cf->id)->delete();
                        $cf->forceDelete();
                        $deletedFiles++;
                    });
                }
            }

            if ($treeBlocked || DriveFolder::withTrashed()->whereIn('id', $allTreeIds)->whereNull('deleted_at')->exists()) {
                continue;
            }

            DB::transaction(function () use ($allTreeIds, &$deletedFolders) {
                $folderShareIds = DriveShare::whereIn('folder_id', $allTreeIds)->pluck('id')->all();
                DrSecurityOutboxService::acquireWriterLocks(array_merge(
                    array_map(static fn ($id): string => "drive_folder:{$id}", $allTreeIds),
                    array_map(static fn ($sid): string => "drive_share:{$sid}", $folderShareIds)
                ));
                if ($folderShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($folderShareIds, 'drive_empty_trash_folder');
                }
                DB::table('drive_stars')->whereIn('folder_id', $allTreeIds)->delete();
                $deletedFolders += DriveFolder::withTrashed()->whereIn('id', $allTreeIds)->forceDelete();
            });
        }

        DriveAccess::recordAudit($request, $user, 'Drive Empty Trash', [
            'office_scope' => $unit?->id,
            'deleted_folders' => $deletedFolders,
            'deleted_files' => $deletedFiles,
            'failed_count' => $failedCount,
            'result' => $failedCount > 0 ? 'partial' : 'completed',
        ], ($failedCount > 0 && $deletedFiles === 0 && $deletedFolders === 0) ? 502 : 200);

        if ($failedCount > 0 && $deletedFiles === 0 && $deletedFolders === 0) {
            return response()->json([
                'message' => 'Gagal mengosongkan sampah karena objek storage gagal dihapus.',
                'deleted_folders' => 0,
                'deleted_files' => 0,
                'failed_count' => $failedCount,
            ], 502);
        }

        return response()->json([
            'message' => $failedCount > 0
                ? "Sampah dikosongkan sebagian ({$deletedFolders} folder, {$deletedFiles} berkas dihapus; {$failedCount} gagal dari storage)."
                : 'Tempat Sampah berhasil dikosongkan.',
            'deleted_folders' => $deletedFolders,
            'deleted_files' => $deletedFiles,
            'failed_count' => $failedCount,
        ]);
    }

    /**
     * POST /api/drive/upload/init
     * Menggunakan key staging sementara untuk mencegah URL PUT lama menimpa objek final setelah finalisasi.
     */
    public function initUpload(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'size' => ['required', 'integer', 'min:1', 'max:5368709120'],
            'mime' => ['required', 'string', 'max:128'],
            'folder_id' => ['nullable', 'integer', 'exists:drive_folders,id'],
            'unit_id' => ['nullable', 'integer', 'exists:drive_units,id'],
            'is_multipart' => ['nullable', 'boolean'],
        ]);

        $user = $request->user();
        if (! DriveAccess::isEffectiveActiveUser($user)) {
            return response()->json(['message' => 'Akun pengguna atau pegawai tidak aktif.'], 403);
        }

        $size = (int) $validated['size'];

        $targetFolder = null;
        if (! empty($validated['folder_id'])) {
            $targetFolder = DriveFolder::find($validated['folder_id']);
            if (! $targetFolder) {
                return response()->json(['message' => 'Folder tujuan tidak ditemukan atau sudah dihapus.'], 404);
            }
            if (! DriveAccess::canWriteFolder($user, $targetFolder)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di folder ini.'], 403);
            }
        }

        $unitId = $targetFolder ? $targetFolder->unit_id : ($validated['unit_id'] ?? null);
        $unit = ! empty($unitId) ? DriveUnit::findOrFail($unitId) : null;

        if ($unit && ! DriveAccess::canWrite($user, $unit)) {
            if (! ($targetFolder && DriveAccess::canWriteFolder($user, $targetFolder))) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di Drive Unit ini.'], 403);
            }
        }

        $cleanFilename = $this->sanitizeFilesystemName($validated['name'], 'file');
        $ext = pathinfo($cleanFilename, PATHINFO_EXTENSION);
        $safeExt = $ext ? '.' . strtolower($ext) : '';
        $uuid = Str::uuid()->toString();
        $year = date('Y');
        $finalKey = $unit
            ? "units/{$unit->slug}/{$year}/{$uuid}{$safeExt}"
            : "personal/{$user->id}/{$year}/{$uuid}{$safeExt}";

        $uploadId = Str::random(32);
        $stagingKey = "staging/uploads/{$uploadId}/{$uuid}{$safeExt}";

        $isMultipart = ! empty($validated['is_multipart']) || $size > (50 * 1024 * 1024);
        $uploadTtlMinutes = max(1, (int) config('filesystems.drive_presign_upload_ttl_minutes', 15));
        $expiresAt = now()->addMinutes($uploadTtlMinutes);

        DriveUpload::where('status', 'initiated')
            ->where('reservation_type', DriveUpload::TYPE_USER_UPLOAD)
            ->where('expires_at', '<=', now())
            ->limit(10)
            ->get()
            ->each(fn (DriveUpload $expired) => $this->cleanupFailedUpload($expired));

        $quotaError = null;
        $createdUpload = null;

        DB::transaction(function () use ($unit, $user, $size, $validated, $cleanFilename, $uploadId, $finalKey, $stagingKey, $expiresAt, &$quotaError, &$createdUpload) {
            [$used, $reserved, $limit] = $this->resolveQuotaState($unit?->id, (int) $user->id, lockForUpdate: true);
            if ($used + $reserved + $size > $limit) {
                $quotaError = $unit
                    ? 'Kapasitas penyimpanan Drive Unit tidak mencukupi.'
                    : 'Kapasitas penyimpanan Drive Anda telah penuh.';

                return;
            }

            $createdUpload = DriveUpload::create([
                'id' => $uploadId,
                'user_id' => $user->id,
                'reservation_type' => DriveUpload::TYPE_USER_UPLOAD,
                'unit_id' => $unit?->id,
                'folder_id' => $validated['folder_id'] ?? null,
                'filename' => $cleanFilename,
                's3_key' => $finalKey,
                'staging_s3_key' => $stagingKey,
                'total_size_bytes' => $size,
                'parts_count' => 1,
                'status' => 'initiated',
                'expires_at' => $expiresAt,
            ]);
        });

        if ($quotaError !== null) {
            return response()->json(['message' => $quotaError], 422);
        }

        $bucket = config('filesystems.disks.drive_signer.bucket', 'bksda-drive');

        if (! $isMultipart) {
            $presignedUrl = Storage::disk('drive_signer')->temporaryUploadUrl($stagingKey, $expiresAt);
            $targetUrl = is_array($presignedUrl) ? ($presignedUrl['url'] ?? '') : (string) $presignedUrl;

            return response()->json([
                'upload_id' => $uploadId,
                's3_key' => $stagingKey,
                'staging_s3_key' => $stagingKey,
                'final_s3_key' => $finalKey,
                'is_multipart' => false,
                'presigned_url' => $targetUrl,
                'expires_in_seconds' => $uploadTtlMinutes * 60,
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        }

        try {
            $client = Storage::disk('drive')->getClient();
            $multiRes = $client->createMultipartUpload([
                'Bucket' => $bucket,
                'Key' => $stagingKey,
                'ContentType' => $validated['mime'],
            ]);
            $s3UploadId = $multiRes['UploadId'];
        } catch (\Throwable $e) {
            $presignedUrl = Storage::disk('drive_signer')->temporaryUploadUrl($stagingKey, $expiresAt);
            $targetUrl = is_array($presignedUrl) ? ($presignedUrl['url'] ?? '') : (string) $presignedUrl;

            return response()->json([
                'upload_id' => $uploadId,
                's3_key' => $stagingKey,
                'staging_s3_key' => $stagingKey,
                'final_s3_key' => $finalKey,
                'is_multipart' => false,
                'presigned_url' => $targetUrl,
                'expires_in_seconds' => $uploadTtlMinutes * 60,
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        }

        $partSize = 25 * 1024 * 1024;
        $partsCount = (int) ceil($size / $partSize);

        $signerClient = Storage::disk('drive_signer')->getClient();
        $partsUrls = [];

        for ($i = 1; $i <= $partsCount; $i++) {
            $cmd = $signerClient->getCommand('UploadPart', [
                'Bucket' => $bucket,
                'Key' => $stagingKey,
                'UploadId' => $s3UploadId,
                'PartNumber' => $i,
            ]);
            $req = $signerClient->createPresignedRequest($cmd, "+{$uploadTtlMinutes} minutes");
            $partsUrls[] = [
                'part_number' => $i,
                'url' => (string) $req->getUri(),
            ];
        }

        $createdUpload->update([
            'upload_id' => $s3UploadId,
            'parts_count' => $partsCount,
        ]);

        return response()->json([
            'upload_id' => $uploadId,
            's3_key' => $stagingKey,
            'staging_s3_key' => $stagingKey,
            'final_s3_key' => $finalKey,
            'is_multipart' => true,
            's3_upload_id' => $s3UploadId,
            'part_size' => $partSize,
            'parts' => $partsUrls,
            'expires_in_seconds' => $uploadTtlMinutes * 60,
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }

    /**
     * POST /api/drive/upload/complete
     * Re-evaluates permission & promotes from staging key -> immutable final key (preventing post-finalization overwrite).
     */
    public function completeUpload(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'upload_id' => ['required', 'string', 'max:64'],
            'parts' => ['nullable', 'array', 'max:1000'],
            'parts.*.PartNumber' => ['required_with:parts', 'integer', 'min:1', 'max:10000'],
            'parts.*.ETag' => ['required_with:parts', 'string', 'max:255'],
        ]);

        $user = $request->user();
        if ($user && ! DriveAccess::isEffectiveActiveUser($user)) {
            return response()->json(['message' => 'Akun pengguna atau status kepegawaian Anda tidak aktif.'], 403);
        }

        $claimError = null;
        $upload = null;
        $expiredUpload = null;

        DB::transaction(function () use ($validated, $user, &$claimError, &$upload, &$expiredUpload) {
            $locked = DriveUpload::where('id', $validated['upload_id'])->lockForUpdate()->first();
            if (! $locked) {
                $claimError = ['message' => 'Sesi upload tidak ditemukan.', 'code' => 404];

                return;
            }
            if ($locked->isSystemReservation()) {
                $claimError = ['message' => 'Reservasi arsip internal sistem tidak dapat diakses melalui API unggahan.', 'code' => 403];

                return;
            }
            if ($user && (int) $locked->user_id !== (int) $user->id) {
                $allowedUnitAdmin = $locked->unit_id !== null && DriveAccess::canAdministerUnit($user, (int) $locked->unit_id);
                if (! $allowedUnitAdmin) {
                    $claimError = ['message' => 'Anda tidak memiliki otorisasi untuk menyelesaikan upload ini.', 'code' => 403];

                    return;
                }
            }
            if ($locked->status !== 'initiated') {
                $claimError = ['message' => 'Sesi upload sudah diproses atau dibatalkan.', 'code' => 409];

                return;
            }
            if ($locked->expires_at && $locked->expires_at->isPast()) {
                $locked->update(['status' => 'aborted']);
                $expiredUpload = $locked;
                $claimError = ['message' => 'Sesi upload telah kedaluwarsa.', 'code' => 410];

                return;
            }
            $locked->update(['status' => 'completing']);
            $upload = $locked;
        });

        if ($expiredUpload !== null) {
            $this->cleanupFailedUpload($expiredUpload);
        }

        if ($claimError !== null) {
            return response()->json(['message' => $claimError['message']], $claimError['code']);
        }

        if ($upload->folder_id) {
            $targetFolder = DriveFolder::find($upload->folder_id);
            if (! $targetFolder) {
                $this->cleanupFailedUpload($upload);

                return response()->json(['message' => 'Folder tujuan telah dihapus sebelum upload selesai.'], 404);
            }
            if ($user && ! DriveAccess::canWriteFolder($user, $targetFolder)) {
                $this->cleanupFailedUpload($upload);

                return response()->json(['message' => 'Anda tidak lagi memiliki hak menulis di folder tujuan.'], 403);
            }
        } elseif ($upload->unit_id) {
            $targetUnit = DriveUnit::find($upload->unit_id);
            if (! $targetUnit || ($user && ! DriveAccess::canWrite($user, $targetUnit))) {
                $this->cleanupFailedUpload($upload);

                return response()->json(['message' => 'Anda tidak lagi memiliki hak menulis di Drive Unit tujuan.'], 403);
            }
        }

        $tTotal0 = microtime(true);
        $timings = [
            'multipart_complete_ms' => 0.0,
            'head_size_ms' => 0.0,
            'stream_hash_ms' => 0.0,
            'validator_ms' => 0.0,
            'promote_ms' => 0.0,
            'db_commit_ms' => 0.0,
            'cleanup_ms' => 0.0,
            'total_ms' => 0.0,
        ];

        $disk = Storage::disk('drive');
        $sourceKey = $upload->staging_s3_key ?: $upload->s3_key;
        $finalKey = $upload->s3_key;

        if ($upload->upload_id && ! empty($validated['parts'])) {
            $tMultipart0 = microtime(true);
            try {
                $client = $disk->getClient();
                $bucket = config('filesystems.disks.drive.bucket', 'bksda-drive');
                $client->completeMultipartUpload([
                    'Bucket' => $bucket,
                    'Key' => $sourceKey,
                    'UploadId' => $upload->upload_id,
                    'MultipartUpload' => [
                        'Parts' => $validated['parts'],
                    ],
                ]);
            } catch (\Throwable $e) {
                $this->cleanupFailedUpload($upload);

                return response()->json([
                    'message' => config('app.debug')
                        ? 'Gagal menyelesaikan multipart upload: ' . $e->getMessage()
                        : 'Gagal menyelesaikan multipart upload.',
                ], 500);
            }
            $timings['multipart_complete_ms'] = round((microtime(true) - $tMultipart0) * 1000, 2);
        }

        $tHead0 = microtime(true);
        if (! $disk->exists($sourceKey)) {
            $upload->update(['status' => 'aborted']);

            return response()->json(['message' => 'Berkas belum ditemukan di storage. Silakan ulangi upload.'], 422);
        }

        $actualSize = (int) $disk->size($sourceKey);
        $timings['head_size_ms'] = round((microtime(true) - $tHead0) * 1000, 2);

        if ($actualSize <= 0) {
            $this->cleanupFailedUpload($upload);

            return response()->json(['message' => 'Ukuran berkas di storage tidak valid.'], 422);
        }

        $uploadExt = strtolower(pathinfo((string) $upload->filename, PATHINFO_EXTENSION));
        if (in_array($uploadExt, ['json', 'geojson'], true) && $actualSize > DriveFileValidator::MAX_JSON_INSPECT_BYTES) {
            $this->cleanupFailedUpload($upload);

            return response()->json([
                'message' => 'Ukuran berkas JSON/GeoJSON melebihi batas inspeksi aman 10 MiB.',
            ], 422);
        }

        $detectedMime = 'application/octet-stream';
        $headerBytes = '';
        $contentSha256 = null;
        $needsTempFile = DriveFileValidator::requiresTempFile((string) $upload->filename)
            && $actualSize <= DriveFileValidator::maxInspectBytesForExtension((string) $upload->filename);
        $tempPath = null;
        $tempHandle = null;
        $validation = null;

        try {
            $tStream0 = microtime(true);
            if ($needsTempFile) {
                $candidateTemp = tempnam(sys_get_temp_dir(), 'drvval_');
                if ($candidateTemp !== false) {
                    $tempPath = $candidateTemp;
                    $tempHandle = fopen($tempPath, 'wb');
                }
            }

            $stream = $disk->readStream($sourceKey);
            if (! $stream) {
                throw new \RuntimeException('Failed to read uploaded object stream.');
            }

            $hashCtx = hash_init('sha256');
            while (! feof($stream)) {
                $chunk = fread($stream, 65536);
                if ($chunk === false || $chunk === '') {
                    break;
                }
                if (strlen($headerBytes) < 65536) {
                    $headerBytes .= substr($chunk, 0, 65536 - strlen($headerBytes));
                }
                if (is_resource($tempHandle)) {
                    fwrite($tempHandle, $chunk);
                }
                hash_update($hashCtx, $chunk);
            }
            fclose($stream);
            if (is_resource($tempHandle)) {
                fclose($tempHandle);
                $tempHandle = null;
            }
            $contentSha256 = hash_final($hashCtx);

            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            if ($finfo) {
                $detectedMime = ($tempPath && is_file($tempPath) ? finfo_file($finfo, $tempPath) : finfo_buffer($finfo, $headerBytes)) ?: 'application/octet-stream';
                finfo_close($finfo);
            }
            $timings['stream_hash_ms'] = round((microtime(true) - $tStream0) * 1000, 2);

            $tVal0 = microtime(true);
            $validation = DriveFileValidator::validate(
                (string) $upload->filename,
                $headerBytes,
                (string) $detectedMime,
                $actualSize,
                $tempPath
            );
            $timings['validator_ms'] = round((microtime(true) - $tVal0) * 1000, 2);
        } catch (\Throwable $e) {
            $validation = [
                'valid' => false,
                'canonical_mime' => 'application/octet-stream',
                'reason_code' => 'stream_inspection_failed',
                'is_dangerous' => false,
                'message' => 'Gagal memverifikasi isi berkas yang diunggah.',
            ];
        } finally {
            if (is_resource($tempHandle)) {
                fclose($tempHandle);
            }
            if ($tempPath && is_file($tempPath)) {
                @unlink($tempPath);
            }
        }

        if (! ($validation['valid'] ?? false)) {
            $this->cleanupFailedUpload($upload);

            return response()->json([
                'message' => (string) ($validation['message'] ?? 'Berkas ditolak sistem.'),
            ], 422);
        }

        $detectedMime = (string) ($validation['canonical_mime'] ?? $detectedMime);

        $promotedToFinal = false;
        if ($sourceKey !== $finalKey) {
            $tPromote0 = microtime(true);
            try {
                if (! $disk->copy($sourceKey, $finalKey)) {
                    $readStream = $disk->readStream($sourceKey);
                    if (! $readStream || ! $disk->writeStream($finalKey, $readStream)) {
                        throw new \RuntimeException('Promotion stream copy failed.');
                    }
                    if (is_resource($readStream)) {
                        fclose($readStream);
                    }
                }
                if (! $disk->exists($finalKey) || (int) $disk->size($finalKey) !== $actualSize) {
                    throw new \RuntimeException('Final object size verification mismatch.');
                }
                $promotedToFinal = true;
            } catch (\Throwable $e) {
                $this->deleteStorageObjectSafely($finalKey);
                $this->cleanupFailedUpload($upload);

                return response()->json(['message' => 'Gagal memfinalisasi objek unggahan ke penyimpanan akhir.'], 500);
            }
            $timings['promote_ms'] = round((microtime(true) - $tPromote0) * 1000, 2);
        }

        $file = null;
        $quotaExceeded = false;
        $tDb0 = microtime(true);
        DB::transaction(function () use ($upload, $finalKey, $actualSize, $detectedMime, $contentSha256, &$file, &$quotaExceeded) {
            if ($this->exceedsQuota($upload->unit_id, (int) $upload->user_id, $actualSize, $upload->id, lockForUpdate: true)) {
                $quotaExceeded = true;

                return;
            }

            $file = DriveFile::create([
                'unit_id' => $upload->unit_id,
                'user_id' => $upload->user_id,
                'folder_id' => $upload->folder_id,
                'name' => $upload->filename,
                's3_key' => $finalKey,
                'size_bytes' => $actualSize,
                'mime_type' => $detectedMime,
                'content_sha256' => $contentSha256,
            ]);

            $upload->update(['status' => 'completed']);
        });
        $timings['db_commit_ms'] = round((microtime(true) - $tDb0) * 1000, 2);

        if ($quotaExceeded) {
            if ($promotedToFinal) {
                $this->deleteStorageObjectSafely($finalKey);
            }
            $this->cleanupFailedUpload($upload);

            return response()->json(['message' => 'Ukuran berkas melebihi sisa kuota penyimpanan.'], 422);
        }

        if ($promotedToFinal) {
            $tClean0 = microtime(true);
            $this->deleteStorageObjectSafely($sourceKey);
            $timings['cleanup_ms'] = round((microtime(true) - $tClean0) * 1000, 2);
        }

        $timings['total_ms'] = round((microtime(true) - $tTotal0) * 1000, 2);
        \Illuminate\Support\Facades\Log::debug('drive.complete_upload.timings', [
            'size_bytes' => $actualSize,
            'ext' => $uploadExt,
            'timings' => $timings,
        ]);

        $response = response()->json([
            'message' => 'Berkas berhasil diunggah.',
            'file' => $file,
        ], 201);

        if (app()->environment(['testing', 'e2e']) || app()->runningUnitTests()) {
            $response->header('X-Drive-Complete-Timings', (string) json_encode($timings, JSON_UNESCAPED_SLASHES));
        }

        return $response;
    }

    private function cleanupFailedUpload(DriveUpload $upload): void
    {
        $sourceKey = $upload->staging_s3_key ?: $upload->s3_key;
        if ($upload->upload_id && $sourceKey) {
            try {
                Storage::disk('drive')->getClient()->abortMultipartUpload([
                    'Bucket' => config('filesystems.disks.drive.bucket', 'bksda-drive'),
                    'Key' => $sourceKey,
                    'UploadId' => $upload->upload_id,
                ]);
            } catch (\Throwable $e) {
                // Best-effort abort
            }
        }
        if ($upload->staging_s3_key) {
            $this->deleteStorageObjectSafely($upload->staging_s3_key);
        }
        if ($upload->s3_key && ! DriveFile::withTrashed()->where('s3_key', $upload->s3_key)->exists()) {
            $this->deleteStorageObjectSafely($upload->s3_key);
        }
        $upload->update(['status' => 'aborted']);
    }

    /**
     * POST /api/drive/upload/{id}/abort
     */
    public function abortUpload(Request $request, string $id): JsonResponse
    {
        $user = $request->user();
        $upload = DriveUpload::findOrFail($id);
        if ($upload->isSystemReservation()) {
            return response()->json(['message' => 'Reservasi arsip internal sistem tidak dapat dibatalkan melalui API unggahan.'], 403);
        }

        $isAllowedAdmin = $upload->unit_id !== null && DriveAccess::canAdministerUnit($user, (int) $upload->unit_id);
        if ((int) $upload->user_id !== (int) $user->id && ! $isAllowedAdmin) {
            return response()->json(['message' => 'Akses ditolak.'], 403);
        }

        if (in_array($upload->status, ['initiated', 'completing'], true)) {
            $this->cleanupFailedUpload($upload);
        }

        return response()->json(['message' => 'Sesi upload dibatalkan.']);
    }

    /**
     * GET /api/drive/files/{id}/url
     * Menghasilkan signed GET URL dengan TTL ketat & mencatat AuditLog baik untuk pratinjau maupun unduhan.
     */
    public function downloadUrl(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $file = DriveFile::findOrFail($id);

        if (! DriveAccess::canReadFile($user, $file)) {
            DriveAccess::recordAudit($request, $user, 'Drive File URL Denied', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'office_scope' => $file->unit_id,
                'reason' => $file->unit_id === null ? 'personal_privacy_denied' : 'unauthorized',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Unauthorized'], 403);
        }

        $safeInlineMimes = [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
            'application/pdf',
            'video/mp4',
            'audio/mpeg',
            'audio/mp4',
            'audio/wav',
            'audio/ogg',
            'audio/webm',
        ];

        $isDownload = $request->query('download') === '1';
        $isInline = in_array(strtolower($file->mime_type), $safeInlineMimes, true) && ! $isDownload;

        $ttlMinutes = max(1, (int) ($isDownload
            ? config('filesystems.drive_presign_download_ttl_minutes', 3)
            : config('filesystems.drive_presign_preview_ttl_minutes', 5)));

        $safeFilename = UploadValidationRules::sanitizeFilename((string) $file->name, 'file');
        $disposition = $isInline
            ? "inline; filename=\"{$safeFilename}\""
            : "attachment; filename=\"{$safeFilename}\"";
        $responseMime = $isInline ? ($file->mime_type ?: 'application/octet-stream') : 'application/octet-stream';

        try {
            $signerClient = Storage::disk('drive_signer')->getClient();
            $cmd = $signerClient->getCommand('GetObject', [
                'Bucket' => config('filesystems.disks.drive_signer.bucket', 'bksda-drive'),
                'Key' => $file->s3_key,
                'ResponseContentDisposition' => $disposition,
                'ResponseContentType' => $responseMime,
            ]);
            $req = $signerClient->createPresignedRequest($cmd, "+{$ttlMinutes} minutes");
            $url = (string) $req->getUri();
        } catch (\Throwable $e) {
            $url = Storage::disk('drive_signer')->temporaryUrl($file->s3_key, now()->addMinutes($ttlMinutes), [
                'ResponseContentDisposition' => $disposition,
                'ResponseContentType' => $responseMime,
            ]);
        }

        DriveAccess::recordAudit(
            $request,
            $user,
            $isDownload ? 'Drive Download File' : 'Drive Preview URL Issued',
            [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'file_id' => $file->id,
                'file_name' => $file->unit_id === null ? '[redacted-personal]' : $file->name,
                'unit_id' => $file->unit_id,
                'office_scope' => $file->archive_owner_office_id ?: $file->unit_id,
                'audit_event_type' => $isDownload ? 'download_url_issuance' : 'preview_url_issuance',
                'ttl_seconds' => $ttlMinutes * 60,
                'result' => 'issued',
            ],
            200
        );

        return response()->json([
            'url' => $url,
            'name' => $file->name,
            'size' => $file->size_bytes,
            'mime_type' => $file->mime_type,
            'is_inline' => $isInline,
            'expires_in_seconds' => $ttlMinutes * 60,
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }

    /**
     * POST /api/drive/folders/{id}/zip-token
     */
    public function requestZipToken(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $folder = DriveFolder::findOrFail($id);

        if (! DriveAccess::canReadFolder($user, $folder)) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk mengunduh folder ini.'], 403);
        }

        $summary = DriveAccess::withRequestCache($user, function () use ($folder, $user) {
            $state = ['files' => 0, 'bytes' => 0, 'skipped_files' => 0, 'truncated' => false, 'visited' => []];
            $this->traverseFolderForZip($folder, '', $user, 0, $state, null);

            return $state;
        });

        $zipTtlMinutes = max(1, (int) config('filesystems.drive_zip_signed_ttl_minutes', 15));
        $signedUrl = \Illuminate\Support\Facades\URL::temporarySignedRoute(
            'drive.folder.download_zip',
            now()->addMinutes($zipTtlMinutes),
            ['id' => $folder->id, 'u' => $user->id]
        );

        $warning = $summary['truncated']
            ? "Arsip ZIP melebihi batas keamanan unduhan ({$summary['files']} berkas disertakan, {$summary['skipped_files']} berkas dilewati)."
            : null;

        DriveAccess::recordAudit($request, $user, 'Drive ZIP Token Issued', [
            'resource_type' => 'folder',
            'resource_id' => $folder->id,
            'office_scope' => $folder->unit_id,
            'included_files' => $summary['files'],
            'skipped_files' => $summary['skipped_files'],
            'result' => 'issued',
        ], 200);

        return response()->json([
            'download_url' => $signedUrl,
            'folder_name' => $folder->name,
            'expires_in_minutes' => $zipTtlMinutes,
            'included_files' => $summary['files'],
            'skipped_files' => $summary['skipped_files'],
            'truncated' => $summary['truncated'],
            'warning' => $warning,
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }

    /**
     * GET /api/drive/folders/{id}/download-zip
     */
    public function downloadFolderZip(Request $request, int $id)
    {
        if (! $request->hasValidSignature()) {
            abort(403, 'Tautan unduhan ZIP tidak valid atau sudah kedaluwarsa.');
        }

        $userId = $request->query('u');
        $folder = DriveFolder::findOrFail($id);
        $user = $userId !== null
            ? User::find($userId)
            : ($request->user() ?: ($folder->unit_id === null ? User::find($folder->user_id) : null));

        if (! $user || ! DriveAccess::isEffectiveActiveUser($user) || ! empty($user->must_change_password)
            || ! DriveAccess::canReadFolder($user, $folder)) {
            abort(403, 'Anda tidak memiliki hak untuk mengunduh arsip ZIP folder ini.');
        }

        DriveAccess::recordAudit($request, $user, 'Drive ZIP Downloaded', [
            'resource_type' => 'folder',
            'resource_id' => $folder->id,
            'office_scope' => $folder->unit_id,
            'audit_event_type' => 'zip_stream_download',
            'result' => 'streamed',
        ], 200);

        $cleanFolderName = preg_replace('/[^\w\-]/', '_', $folder->name) ?: 'folder';
        $zipFilename = "{$cleanFolderName}.zip";

        return response()->streamDownload(function () use ($folder, $user) {
            $out = fopen('php://output', 'wb');
            try {
                $zip = new \ZipStream\ZipStream(
                    outputStream: $out,
                    sendHttpHeaders: false
                );

                $state = ['files' => 0, 'bytes' => 0, 'skipped_files' => 0, 'truncated' => false, 'visited' => []];
                DriveAccess::withRequestCache($user, function () use ($zip, $folder, $user, &$state) {
                    $this->addFolderToZipStream($zip, $folder, '', $user, 0, $state);
                });

                if ($state['truncated']) {
                    $zip->addFile(
                        fileName: 'PERINGATAN_ARSIP_TERPOTONG.txt',
                        data: "Sebagian berkas atau subfolder tidak disertakan karena melebihi batas keamanan unduhan ZIP.\n"
                            . "Berkas disertakan: {$state['files']}\n"
                            . "Berkas dilewati: {$state['skipped_files']}\n"
                    );
                }

                $zip->finish();
            } finally {
                if (is_resource($out)) {
                    fclose($out);
                }
            }
        }, $zipFilename, [
            'Content-Type' => 'application/zip',
            'Cache-Control' => 'no-cache, no-store, must-revalidate',
        ]);
    }

    protected function addFolderToZipStream(
        \ZipStream\ZipStream $zip,
        DriveFolder $folder,
        string $basePath,
        User $user,
        int $depth = 0,
        array &$state = ['files' => 0, 'bytes' => 0, 'skipped_files' => 0, 'truncated' => false, 'visited' => []]
    ): void {
        $this->traverseFolderForZip(
            $folder,
            $basePath,
            $user,
            $depth,
            $state,
            static function (DriveFile $file, string $safePath) use ($zip): bool {
                if (! Storage::disk('drive')->exists($file->s3_key)) {
                    return false;
                }
                $stream = Storage::disk('drive')->readStream($file->s3_key);
                if (! $stream) {
                    return false;
                }
                $zip->addFileFromStream(fileName: $safePath, stream: $stream);
                if (is_resource($stream)) {
                    fclose($stream);
                }

                return true;
            }
        );
    }

    protected function traverseFolderForZip(
        DriveFolder $folder,
        string $basePath,
        User $user,
        int $depth,
        array &$state,
        ?callable $onFile = null
    ): void {
        $maxDepth = (int) config('filesystems.drive_zip_max_depth', 20);
        if (isset($state['visited'][$folder->id])) {
            return;
        }
        $state['visited'][$folder->id] = true;

        $maxFiles = (int) config('filesystems.drive_zip_max_files', 500);
        $maxBytes = (int) config('filesystems.drive_zip_max_bytes', 500 * 1024 * 1024);

        if ($depth > $maxDepth) {
            $readableCount = DriveFile::where('folder_id', $folder->id)
                ->where('is_current_archive', true)
                ->whereNull('deleted_at')
                ->get()
                ->filter(fn (DriveFile $f) => DriveAccess::canReadFile($user, $f))
                ->count();
            if ($readableCount > 0) {
                $state['truncated'] = true;
                $state['skipped_files'] += $readableCount;
            }

            return;
        }

        $files = DriveFile::where('folder_id', $folder->id)
            ->where('is_current_archive', true)
            ->whereNull('deleted_at')
            ->get();
        foreach ($files as $file) {
            if (! DriveAccess::canReadFile($user, $file)) {
                continue;
            }
            if ($state['files'] >= $maxFiles || ($state['bytes'] + (int) $file->size_bytes) > $maxBytes) {
                $state['truncated'] = true;
                $state['skipped_files']++;
                continue;
            }

            if ($onFile === null) {
                $state['files']++;
                $state['bytes'] += (int) $file->size_bytes;
                continue;
            }

            $cleanName = $this->sanitizeFilesystemName((string) $file->name, "file_{$file->id}");
            $safePath = ltrim(($basePath !== '' ? "{$basePath}/" : '') . $cleanName, '/');

            try {
                if ($onFile($file, $safePath)) {
                    $state['files']++;
                    $state['bytes'] += (int) $file->size_bytes;
                }
            } catch (\Throwable $e) {
                // Lewati berkas bermasalah
            }
        }

        $subfolders = DriveFolder::where('parent_id', $folder->id)->whereNull('deleted_at')->get();
        foreach ($subfolders as $sub) {
            if (! DriveAccess::canReadFolder($user, $sub)) {
                continue;
            }

            $subClean = $this->sanitizeFilesystemName((string) $sub->name, "folder_{$sub->id}");
            $subPath = ltrim(($basePath !== '' ? "{$basePath}/" : '') . $subClean, '/');
            $this->traverseFolderForZip($sub, $subPath, $user, $depth + 1, $state, $onFile);
        }
    }

    /**
     * POST /api/drive/files/{id}/move
     */
    public function moveFile(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $file = DriveFile::findOrFail($id);
        if (DriveAccess::isHistoricalArchive($file)) {
            return response()->json(['message' => 'Arsip resmi historis tidak dapat dipindahkan.'], 403);
        }

        if (DriveAccess::isProtectedOfficialArchive($file)) {
            DriveAccess::recordAudit($request, $user, 'Drive Archive Protection Blocked', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'reason' => 'move_locked_archive_blocked',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Arsip resmi kedinasan terkunci dan tidak dapat dipindahkan.'], 403);
        }

        $validated = $request->validate([
            'destination_folder_id' => ['nullable', 'integer', 'exists:drive_folders,id'],
            'destination_unit_id' => ['nullable', 'integer', 'exists:drive_units,id'],
        ]);

        $destFolderId = $validated['destination_folder_id'] ?? null;
        $destUnitId = $validated['destination_unit_id'] ?? null;

        $destFolder = null;
        $targetFolderId = null;
        $targetUnitId = null;
        $targetUserId = $file->user_id;

        if ($destFolderId) {
            $destFolder = DriveFolder::findOrFail($destFolderId);
            if (! DriveAccess::canWriteFolder($user, $destFolder)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di folder tujuan.'], 403);
            }
            $targetFolderId = $destFolder->id;
            $targetUnitId = $destFolder->unit_id;
            if ($targetUnitId === null) {
                $targetUserId = $destFolder->user_id;
            }
        } elseif ($destUnitId) {
            $destUnit = DriveUnit::findOrFail($destUnitId);
            if (! DriveAccess::canWrite($user, $destUnit)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di unit tujuan.'], 403);
            }
            $targetUnitId = $destUnit->id;
        } else {
            $targetUserId = $user->id;
        }

        // Prosedur evakuasi sah dari lokasi nonaktif: hanya oleh Admin Kantor unit terkait atau Super Admin menuju folder aktif unit yang sesuai
        $sourceFolder = $file->folder_id ? DriveFolder::find($file->folder_id) : null;
        $sourceState = $sourceFolder ? DriveAccess::resolveFolderHierarchyState($sourceFolder) : ['inactive' => false, 'restricted' => false];
        $isAdminEvacuation = ($sourceState['inactive'] ?? false)
            && $file->unit_id !== null
            && DriveAccess::canAdministerUnit($user, (int) $file->unit_id)
            && ($targetUnitId !== null && (int) $targetUnitId === (int) $file->unit_id || DriveAccess::isGlobalDriveAdmin($user));

        if (! $isAdminEvacuation && ! DriveAccess::canWriteFile($user, $file)) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk memindahkan berkas ini.'], 403);
        }

        $changingSpace = ((int) ($file->unit_id ?? 0) !== (int) ($targetUnitId ?? 0))
            || ($targetUnitId === null && (int) $file->user_id !== (int) $targetUserId);

        if ($sourceState['restricted'] && ! ($destFolder && $destFolder->is_restricted)) {
            $isSourceAdmin = $file->unit_id !== null && DriveAccess::canAdministerUnit($user, (int) $file->unit_id);
            if ((int) $file->user_id !== (int) $user->id && ! $isSourceAdmin) {
                return response()->json(['message' => 'Hanya pemilik atau Admin Kantor yang dapat memindahkan berkas dari folder terbatas ke folder umum.'], 403);
            }
        }

        if ($changingSpace || ($file->unit_id !== null && $targetUnitId === null) || (int) $file->user_id !== (int) $targetUserId) {
            $canCrossMove = false;
            if (DriveAccess::isGlobalDriveAdmin($user)) {
                // Global Admin pun tidak boleh memindah paksa item personal pegawai lain
                $canCrossMove = ($file->unit_id !== null || (int) $file->user_id === (int) $user->id)
                    && ($targetUnitId !== null || (int) $targetUserId === (int) $user->id);
            } elseif ((int) $file->user_id === (int) $user->id) {
                $canCrossMove = true;
            } elseif ($file->unit_id !== null && $targetUnitId !== null
                && (int) $file->unit_id === (int) $targetUnitId
                && DriveAccess::canAdministerUnit($user, (int) $file->unit_id)) {
                $canCrossMove = true;
            }

            if (! $canCrossMove) {
                return response()->json(['message' => 'Anda tidak memiliki otorisasi memindahkan berkas antar ruang penyimpanan ini.'], 403);
            }
        }

        $quotaExceeded = false;
        DB::transaction(function () use ($file, $destFolder, $changingSpace, $targetFolderId, $targetUnitId, $targetUserId, &$quotaExceeded) {
            if ($changingSpace && $this->exceedsQuota($targetUnitId, (int) $targetUserId, (int) $file->size_bytes, lockForUpdate: true)) {
                $quotaExceeded = true;

                return;
            }

            $file->update([
                'folder_id' => $targetFolderId,
                'unit_id' => $targetUnitId,
                'user_id' => $targetUserId,
            ]);

            if ($destFolder && DriveAccess::resolveFolderHierarchyState($destFolder)['restricted']) {
                DriveShare::where('file_id', $file->id)->where('share_type', 'public')->delete();
            }
        });

        if ($quotaExceeded) {
            return response()->json(['message' => 'Kapasitas penyimpanan ruang tujuan tidak mencukupi.'], 422);
        }

        return response()->json([
            'message' => 'Berkas berhasil dipindahkan.',
            'file' => $file->fresh(),
        ]);
    }

    /**
     * POST /api/drive/folders/{id}/move
     */
    public function moveFolder(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $folder = DriveFolder::findOrFail($id);

        if (DriveAccess::isProtectedOfficialArchive($folder) || DriveAccess::folderTreeContainsProtectedArchive($folder->id)) {
            DriveAccess::recordAudit($request, $user, 'Drive Archive Protection Blocked', [
                'resource_type' => 'folder',
                'resource_id' => $folder->id,
                'reason' => 'move_protected_archive_folder_blocked',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Folder arsip resmi kedinasan terproteksi dan tidak dapat dipindahkan.'], 403);
        }

        if (! DriveAccess::canWriteFolder($user, $folder)) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk memindahkan folder ini.'], 403);
        }

        $validated = $request->validate([
            'destination_parent_id' => ['nullable', 'integer', 'exists:drive_folders,id'],
            'destination_unit_id' => ['nullable', 'integer', 'exists:drive_units,id'],
        ]);

        $destParentId = $validated['destination_parent_id'] ?? null;
        $destParent = null;
        $targetUnitId = $folder->unit_id;
        $targetParentId = null;

        if ($destParentId) {
            if ((int) $destParentId === (int) $folder->id) {
                return response()->json(['message' => 'Folder tidak dapat dipindahkan ke dalam dirinya sendiri.'], 422);
            }

            $destParent = DriveFolder::findOrFail($destParentId);
            if (! DriveAccess::canWriteFolder($user, $destParent)) {
                return response()->json(['message' => 'Anda tidak memiliki hak menulis di folder tujuan.'], 403);
            }

            $curr = $destParent;
            $visited = [];
            while ($curr && ! isset($visited[$curr->id])) {
                $visited[$curr->id] = true;
                if ((int) $curr->id === (int) $folder->id) {
                    return response()->json([
                        'message' => 'Folder tidak dapat dipindahkan ke dalam subfoldernya sendiri.',
                    ], 422);
                }
                $curr = $curr->parent_id ? DriveFolder::find($curr->parent_id) : null;
            }

            $targetParentId = $destParent->id;
            $targetUnitId = $destParent->unit_id;
        } elseif (array_key_exists('destination_unit_id', $validated)) {
            $destUnitId = $validated['destination_unit_id'];
            if ($destUnitId) {
                $destUnit = DriveUnit::findOrFail($destUnitId);
                if (! DriveAccess::canWrite($user, $destUnit)) {
                    return response()->json(['message' => 'Anda tidak memiliki hak menulis di unit tujuan.'], 403);
                }
                $targetUnitId = $destUnit->id;
            } else {
                $targetUnitId = null;
            }
        }

        if ($folder->location_id !== null && $folder->parent_id === null && ! DriveAccess::isGlobalDriveAdmin($user)) {
            return response()->json(['message' => 'Folder induk resmi unit/ruangan/resor hanya dapat dipindahkan oleh Super Admin melalui Master Lokasi.'], 403);
        }

        $allFolderIds = array_merge([$folder->id], $this->collectDescendantFolderIds($folder->id, withTrashed: true));
        $changingUnit = (int) ($folder->unit_id ?? 0) !== (int) ($targetUnitId ?? 0);

        if ($changingUnit || ($folder->unit_id !== null && $targetUnitId === null)) {
            $allowedUnitTransfer = DriveAccess::isGlobalDriveAdmin($user)
                || ((int) $folder->user_id === (int) $user->id && ($folder->unit_id === null || $targetUnitId === null));
            if ($folder->unit_id === null && (int) $folder->user_id !== (int) $user->id) {
                $allowedUnitTransfer = false;
            }
            if (! $allowedUnitTransfer) {
                return response()->json(['message' => 'Anda tidak memiliki hak memindahkan folder antar ruang atau unit kantor.'], 403);
            }
        }

        $hasRestrictedInTree = DriveFolder::withTrashed()
            ->whereIn('id', $allFolderIds)
            ->where(fn ($q) => $q->where('is_restricted', true)->orWhereNotNull('location_id'))
            ->exists();

        if (($changingUnit || ! $destParent || ! $destParent->is_restricted) && $hasRestrictedInTree) {
            $allowedRestrictedMove = DriveAccess::isGlobalDriveAdmin($user)
                || (! $changingUnit && $folder->unit_id !== null && DriveAccess::canAdministerUnit($user, (int) $folder->unit_id));
            if (! $allowedRestrictedMove) {
                return response()->json(['message' => 'Hanya Super Admin atau Admin Kantor terkait yang dapat memindahkan folder terbatas dalam scope kantornya.'], 403);
            }
        }

        $targetUserId = ($targetUnitId === null && $folder->unit_id !== null)
            ? (int) ($destParent?->user_id ?? $user->id)
            : (int) $folder->user_id;

        $treeBytes = $changingUnit
            ? (int) DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->sum('size_bytes')
            : 0;

        $inheritedAttrs = $destParent ? [
            'unit_id' => $targetUnitId,
            'location_id' => $destParent->location_id,
            'folder_scope' => $destParent->folder_scope ?: 'general',
            'resor_code' => $destParent->resor_code,
            'room_code' => $destParent->room_code,
        ] : [
            'unit_id' => $targetUnitId,
            'location_id' => null,
            'folder_scope' => 'general',
            'resor_code' => null,
            'room_code' => null,
        ];

        $quotaExceeded = false;
        DB::transaction(function () use ($request, $folder, $destParent, $targetParentId, $targetUnitId, $targetUserId, $allFolderIds, $changingUnit, $treeBytes, $inheritedAttrs, &$quotaExceeded) {
            $movedFileIds = DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->pluck('id')->all();
            $pubShareIds = ($destParent && DriveAccess::resolveFolderHierarchyState($destParent)['restricted'] && ! empty($movedFileIds))
                ? DriveShare::whereIn('file_id', $movedFileIds)->where('share_type', 'public')->pluck('id')->all()
                : [];
            $lockKeys = array_merge(
                array_map(static fn ($id): string => "drive_folder:{$id}", $allFolderIds),
                array_map(static fn ($id): string => "drive_file:{$id}", $movedFileIds),
                array_map(static fn ($id): string => "drive_share:{$id}", $pubShareIds)
            );
            DrSecurityOutboxService::acquireWriterLocks($lockKeys);

            if ($changingUnit && $treeBytes > 0 && $this->exceedsQuota($targetUnitId, $targetUserId, $treeBytes, lockForUpdate: true)) {
                $quotaExceeded = true;

                return;
            }

            $folderUpdates = array_merge($inheritedAttrs, [
                'parent_id' => $targetParentId,
            ]);
            if ($destParent && $destParent->is_restricted) {
                $folderUpdates['is_restricted'] = true;
            }
            if ($changingUnit && $targetUnitId === null) {
                $folderUpdates['user_id'] = $targetUserId;
            }
            $folder->update($folderUpdates);

            $descendantUpdates = ['unit_id' => $targetUnitId];
            if ($destParent && $destParent->is_restricted) {
                $descendantUpdates['is_restricted'] = true;
            }
            if ($changingUnit && $targetUnitId === null) {
                $descendantUpdates['user_id'] = $targetUserId;
            }
            DriveFolder::withTrashed()->whereIn('id', $allFolderIds)
                ->where('id', '!=', $folder->id)
                ->update($descendantUpdates);

            $descendantIds = array_values(array_diff($allFolderIds, [$folder->id]));
            if ($descendantIds !== [] && ($changingUnit || ($destParent && $destParent->is_restricted))) {
                DrSecurityOutboxService::record('drive.folder_tree_moved', 'drive_folder', (int) $folder->id, [
                    'root_folder_id' => (int) $folder->id,
                    'unit_id' => $targetUnitId,
                    'restricted_folder_ids' => ($destParent && $destParent->is_restricted) ? $descendantIds : [],
                    'folder_bindings' => DriveFolder::withTrashed()->whereIn('id', $descendantIds)->get(['id', 'created_at'])
                        ->mapWithKeys(static fn (DriveFolder $child): array => [
                            $child->id => $child->created_at ? DrTimestamp::toUtcIso8601($child->created_at, withMicroseconds: true) : null,
                        ])->all(),
                ]);
            }

            if ($changingUnit) {
                $fileUpdates = ['unit_id' => $targetUnitId];
                if ($targetUnitId === null) {
                    $fileUpdates['user_id'] = $targetUserId;
                }
                DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->update($fileUpdates);
            }

            if ($destParent && DriveAccess::resolveFolderHierarchyState($destParent)['restricted']) {
                if (! empty($movedFileIds) && $pubShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($pubShareIds, 'drive_move_folder_restricted', $request->user()?->id);
                }
            }
        });

        if ($quotaExceeded) {
            return response()->json(['message' => 'Kapasitas penyimpanan ruang tujuan tidak mencukupi.'], 422);
        }

        return response()->json([
            'message' => 'Folder berhasil dipindahkan.',
            'folder' => $folder->fresh(),
        ]);
    }

    /**
     * GET /api/drive/admin/office-admins
     * Read-only: hanya Super Admin yang berhak melihat daftar Admin Kantor aktif terverifikasi IAM Kepegawaian.
     * Penunjukan dan pencabutan Admin Kantor dikelola terpusat melalui IAM Kepegawaian (`EmployeeAccessController`).
     */
    public function listOfficeAdmins(Request $request): JsonResponse
    {
        $actor = $request->user();
        if (! DriveAccess::isGlobalDriveAdmin($actor)) {
            return response()->json(['message' => 'Hanya Super Admin yang berhak melihat daftar Admin Kantor.'], 403);
        }

        $rows = DB::table('drive_unit_members as m')
            ->join('drive_units as du', 'du.id', '=', 'm.drive_unit_id')
            ->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.role', DriveAccess::ROLE_OFFICE_ADMIN)
            ->orderBy('du.id')
            ->orderBy('u.name')
            ->get([
                'm.id',
                'm.drive_unit_id',
                'du.slug as unit_slug',
                'du.name as unit_name',
                'm.user_id',
                'u.name as user_name',
                'u.username',
                'u.email',
                'u.is_active',
                'm.created_at',
                'm.updated_at',
            ]);

        $usersById = User::whereIn('id', $rows->pluck('user_id')->all())->get()->keyBy('id');
        $consistent = [];
        $inconsistentCount = 0;

        foreach ($rows as $row) {
            $userModel = $usersById->get((int) $row->user_id);
            $isValid = $userModel !== null && DriveAccess::isOfficeAdministrator($userModel, (int) $row->drive_unit_id);
            if ($isValid) {
                $row->iam_consistent = true;
                $consistent[] = $row;
            } else {
                $inconsistentCount++;
            }
        }

        return response()->json([
            'data' => $consistent,
            'managed_via' => 'iam_kepegawaian',
            'inconsistent_count' => $inconsistentCount,
        ]);
    }

    /**
     * GET /api/drive/admin/quotas
     * Monitoring kuota ruang penyimpanan kantor: seluruh unit untuk Super Admin, scope kantor sendiri (read-only) untuk Admin Kantor.
     */
    public function listAdminQuotas(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isGlobal = DriveAccess::isGlobalDriveAdmin($actor);
        $managedUnitIds = DriveAccess::managedUnitIds($actor);
        $unitFilter = $request->query('unit_id') !== null && $request->query('unit_id') !== ''
            ? (int) $request->query('unit_id')
            : null;

        if (! DriveAccess::canViewOfficeQuota($actor, $unitFilter)) {
            return response()->json(['message' => 'Akses monitoring kuota kantor ditolak.'], 403);
        }

        $query = DriveUnit::query()->orderBy('id');
        if (! $isGlobal) {
            $query->whereIn('id', $managedUnitIds);
        }
        if ($unitFilter !== null) {
            $query->where('id', $unitFilter);
        }

        $units = $query->get();
        $unitIds = $units->pluck('id')->map(fn ($id) => (int) $id)->all();
        $pendingAgg = ($unitIds !== [] && \Illuminate\Support\Facades\Schema::hasTable('drive_archive_pending'))
            ? DriveArchivePending::query()
                ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                ->whereIn('unit_id', $unitIds)
                ->select('unit_id')
                ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS pending_count', [DriveArchivePending::STATUS_PENDING_QUOTA])
                ->selectRaw('SUM(CASE WHEN status = ? THEN required_bytes ELSE 0 END) AS pending_bytes', [DriveArchivePending::STATUS_PENDING_QUOTA])
                ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS delivery_count', [DriveArchivePending::STATUS_PENDING_DELIVERY])
                ->groupBy('unit_id')
                ->get()
                ->keyBy('unit_id')
            : collect();

        $totalPendingCount = 0;
        $totalPendingBytes = 0;
        $totalShortfallBytes = 0;
        $affectedUnitIds = [];

        $items = $units->map(function (DriveUnit $unit) use (
            $actor,
            $isGlobal,
            $pendingAgg,
            &$totalPendingCount,
            &$totalPendingBytes,
            &$totalShortfallBytes,
            &$affectedUnitIds
        ): array {
            [$used, $reserved, $quota] = $this->resolveQuotaState((int) $unit->id, (int) $actor->id);
            $effectiveQuota = max(0, (int) $quota);
            $available = max(0, $effectiveQuota - $used - $reserved);
            $usagePercent = $effectiveQuota > 0
                ? round(min(100, (($used + $reserved) / $effectiveQuota) * 100), 2)
                : 0.0;

            $agg = $pendingAgg->get($unit->id);
            $pendingCount = (int) ($agg->pending_count ?? 0);
            $pendingBytes = (int) ($agg->pending_bytes ?? 0);
            $deliveryCount = (int) ($agg->delivery_count ?? 0);
            $shortfallBytes = max(0, $pendingBytes - $available);
            if ($pendingCount > 0) {
                $totalPendingCount += $pendingCount;
                $totalPendingBytes += $pendingBytes;
                $totalShortfallBytes += $shortfallBytes;
                $affectedUnitIds[] = (int) $unit->id;
            }

            return [
                'id' => (int) $unit->id,
                'name' => (string) $unit->name,
                'slug' => (string) $unit->slug,
                'storage_quota_bytes' => $effectiveQuota,
                'used_bytes' => (int) $used,
                'reserved_bytes' => (int) $reserved,
                'available_bytes' => (int) $available,
                'usage_percent' => $usagePercent,
                'pending_archive_count' => $pendingCount,
                'pending_archive_bytes' => $pendingBytes,
                'quota_shortfall_bytes' => $shortfallBytes,
                'pending_archive_delivery_count' => $deliveryCount,
                'archive_status' => $pendingCount > 0 ? DriveArchivePending::STATUS_PENDING_QUOTA
                    : ($deliveryCount > 0 ? DriveArchivePending::STATUS_PENDING_DELIVERY : 'OK'),
                'needs_quota_action' => $pendingCount > 0,
                'can_edit' => $isGlobal,
            ];
        })->values();

        return response()->json([
            'data' => $items,
            'scope' => [
                'is_global' => $isGlobal,
                'can_manage_quota' => $isGlobal,
                'managed_unit_ids' => $managedUnitIds,
                'pending_archive_summary' => [
                    'pending_count' => $totalPendingCount,
                    'pending_bytes' => $totalPendingBytes,
                    'shortfall_bytes' => $totalShortfallBytes,
                    'affected_unit_ids' => $affectedUnitIds,
                    'action_required' => $totalPendingCount > 0 && $isGlobal,
                ],
            ],
        ]);
    }

    /**
     * GET /api/drive/admin/audit-logs
     * Audit administratif Drive: filter SQL sebelum paginasi, bebas kebocoran Drive Saya pribadi, & redaksi field sensitif.
     */
    public function listAdminAuditLogs(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isGlobal = DriveAccess::isGlobalDriveAdmin($actor);
        $managedUnitIds = DriveAccess::managedUnitIds($actor);

        if (! $isGlobal && $managedUnitIds === []) {
            return response()->json(['message' => 'Akses audit administratif Drive ditolak.'], 403);
        }

        $validated = $request->validate([
            'unit_id' => ['nullable', 'integer', 'min:1'],
            'action' => ['nullable', 'string', 'max:100'],
            'actor_id' => ['nullable', 'integer', 'min:1'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $unitFilter = isset($validated['unit_id']) ? (int) $validated['unit_id'] : null;
        if (! $isGlobal && $unitFilter !== null && ! in_array($unitFilter, $managedUnitIds, true)) {
            return response()->json(['message' => 'Anda tidak berhak melihat log audit kantor lain.'], 403);
        }

        $isPgsql = DB::getDriverName() === 'pgsql';
        $jsonText = static fn (string $key): string => $isPgsql
            ? "(payload->>'{$key}')"
            : "CAST(json_extract(payload, '$.{$key}') AS TEXT)";

        $actionCol = $jsonText('_action');
        $scopeCol = $jsonText('office_scope');
        $personalCol = $jsonText('personal_scope');
        $reasonCol = $jsonText('reason');
        $likeOp = $isPgsql ? 'ilike' : 'like';

        $query = AuditLog::query()->with('user:id,name,username');

        $query->whereRaw("{$actionCol} LIKE ?", ['Drive%'])
            ->whereRaw("COALESCE({$personalCol}, 'false') NOT IN ('true', '1')")
            ->whereRaw("COALESCE({$reasonCol}, '') <> ?", ['personal_privacy_denied']);

        if ($isGlobal) {
            // Super Admin hanya melihat event unit kantor & event administratif global (tidak pernah event Drive Saya pribadi)
            $globalAdminActions = [
                'Drive Stage3B Migration%',
                'Drive DeReporting Legacy%',
                'Drive Org Folders Reconciled',
                'Drive Office Admin%',
                'Drive Unit Quota Updated',
                'Drive Personal Archive Handover%',
                'Drive Office Last Admin Warning',
            ];
            $query->where(function ($q) use ($scopeCol, $actionCol, $globalAdminActions): void {
                $q->whereRaw("({$scopeCol} IS NOT NULL AND {$scopeCol} <> '')")
                    ->orWhere(function ($q2) use ($actionCol, $globalAdminActions): void {
                        foreach ($globalAdminActions as $idx => $pat) {
                            $idx === 0
                                ? $q2->whereRaw("{$actionCol} LIKE ?", [$pat])
                                : $q2->orWhereRaw("{$actionCol} LIKE ?", [$pat]);
                        }
                    });
            });
        } else {
            $scopeStrs = array_map('strval', $managedUnitIds);
            $placeholders = implode(', ', array_fill(0, count($scopeStrs), '?'));
            $query->whereRaw("{$scopeCol} IN ({$placeholders})", $scopeStrs);
        }

        if ($unitFilter !== null) {
            $query->whereRaw("{$scopeCol} = ?", [(string) $unitFilter]);
        }

        if (! empty($validated['action'])) {
            $query->whereRaw("{$actionCol} {$likeOp} ?", ['%' . trim((string) $validated['action']) . '%']);
        }

        if (! empty($validated['actor_id'])) {
            $query->where('user_id', (int) $validated['actor_id']);
        }

        if (! empty($validated['date_from'])) {
            $query->where('created_at', '>=', \Illuminate\Support\Carbon::parse((string) $validated['date_from'])->startOfDay());
        }

        if (! empty($validated['date_to'])) {
            $query->where('created_at', '<=', \Illuminate\Support\Carbon::parse((string) $validated['date_to'])->endOfDay());
        }

        $perPage = (int) ($validated['per_page'] ?? 25);
        $paginator = $query->orderByDesc('id')->paginate($perPage);

        $unitNames = DriveUnit::pluck('name', 'id')->all();
        $allowedKeys = [
            '_action', 'actor_id', 'actor_role', 'correlation_id', 'office_scope',
            'old_quota_bytes', 'new_quota_bytes', 'result', 'reason', 'source',
            'target_user_id', 'last_admin_user_id', 'destination_unit_id', 'unit_slug',
            'share_type', 'role', 'resource_type', 'resource_id', 'file_id', 'folder_id',
            'share_id', 'transferred_files', 'transferred_folders', 'deleted_folders',
            'deleted_files', 'reverted', 'after_role', 'covered_by_placement', 'old_role',
            'new_role', 'summary', 'manifest',
        ];

        $items = collect($paginator->items())->map(function (AuditLog $log) use ($allowedKeys, $unitNames): array {
            $rawPayload = is_array($log->payload) ? $log->payload : [];
            $safePayload = [];
            foreach ($allowedKeys as $k) {
                if (array_key_exists($k, $rawPayload)) {
                    $safePayload[$k] = $rawPayload[$k];
                }
            }
            $scopeId = isset($safePayload['office_scope']) ? (int) $safePayload['office_scope'] : null;

            return [
                'id' => (int) $log->id,
                'user_id' => $log->user_id ? (int) $log->user_id : null,
                'actor_name' => $log->user?->name ?: ($log->user?->username ?: 'Sistem / Anonim'),
                'action' => (string) ($safePayload['_action'] ?? 'Drive Event'),
                'office_scope' => $scopeId,
                'office_name' => $scopeId ? ($unitNames[$scopeId] ?? "Unit #{$scopeId}") : 'Global / Lintas Unit',
                'method' => (string) $log->method,
                'url' => (string) (parse_url((string) $log->url, PHP_URL_PATH) ?: '/drive'),
                'status_code' => (int) $log->status_code,
                'payload' => $safePayload,
                'created_at' => $log->created_at?->toIso8601String(),
            ];
        })->values();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'scope' => [
                'is_global' => $isGlobal,
                'managed_unit_ids' => $managedUnitIds,
            ],
        ]);
    }

    /**
     * GET /api/drive/admin/archive-history
     * Daftar read-only riwayat revisi arsip resmi dengan kerahasiaan berbasis modul sumber & isolasi kantor.
     */
    public function listAdminArchiveHistory(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user) {
            return response()->json(['message' => 'Akses ditolak.'], 403);
        }

        $auth = DriveAccess::archiveHistoryAccessFor($user);
        if (! $auth['authorized']) {
            return response()->json(['message' => 'Anda tidak memiliki hak melihat riwayat revisi arsip resmi.'], 403);
        }

        $sourceModule = $request->query('source_module');
        if (is_string($sourceModule) && $sourceModule !== '') {
            if (! in_array($sourceModule, DriveAccess::OFFICIAL_ARCHIVE_MODULES, true)) {
                return response()->json(['message' => 'Filter source_module tidak valid.'], 422);
            }
            if (! in_array($sourceModule, $auth['allowed_modules'], true)) {
                return response()->json(['message' => 'Anda tidak berhak melihat riwayat arsip modul ini.'], 403);
            }
        } else {
            $sourceModule = null;
        }

        $unitFilter = null;
        if ($request->filled('unit_id')) {
            if (! ctype_digit((string) $request->query('unit_id')) || (int) $request->query('unit_id') < 1) {
                return response()->json(['message' => 'Filter unit_id tidak valid.'], 422);
            }
            $unitFilter = (int) $request->query('unit_id');
            $hasGlobalScope = $sourceModule === 'cuti'
                ? $auth['cuti_scope'] === 'global'
                : ($sourceModule === 'surat_tugas'
                    ? $auth['st_scope'] === 'global'
                    : ($auth['cuti_scope'] === 'global' || $auth['st_scope'] === 'global'));

            if (! $hasGlobalScope && ! in_array($unitFilter, $auth['managed_unit_ids'], true)) {
                return response()->json(['message' => 'Anda tidak berhak melihat riwayat arsip kantor lain.'], 403);
            }
        }

        $query = DriveFile::query()
            ->whereIn('source_module', $auth['allowed_modules'])
            ->whereNull('user_id');

        $query->where(function ($outer) use ($auth): void {
            if ($auth['cuti_scope'] === 'global') {
                $outer->orWhere('source_module', 'cuti');
            }
            if ($auth['st_scope'] === 'global') {
                $outer->orWhere('source_module', 'surat_tugas');
            } elseif ($auth['st_scope'] === 'office' && $auth['managed_unit_ids'] !== []) {
                $outer->orWhere(function ($stQ) use ($auth): void {
                    $stQ->where('source_module', 'surat_tugas')
                        ->where(function ($uQ) use ($auth): void {
                            $uQ->whereIn('archive_owner_office_id', $auth['managed_unit_ids'])
                                ->orWhere(function ($uQ2) use ($auth): void {
                                    $uQ2->whereNull('archive_owner_office_id')->whereIn('unit_id', $auth['managed_unit_ids']);
                                });
                        });
                });
            }
        });

        if ($unitFilter !== null) {
            $query->where(function ($q) use ($unitFilter): void {
                $q->where('archive_owner_office_id', $unitFilter)
                    ->orWhere(function ($q2) use ($unitFilter): void {
                        $q2->whereNull('archive_owner_office_id')->where('unit_id', $unitFilter);
                    });
            });
        }

        if ($sourceModule !== null) {
            $query->where('source_module', $sourceModule);
        }

        if ($request->filled('source_id')) {
            $query->where('source_id', (string) $request->query('source_id'));
        }

        if ($request->filled('search')) {
            $search = mb_substr(trim((string) $request->query('search')), 0, 100);
            if ($search !== '') {
                $likeOp = LikePattern::operator();
                $pattern = LikePattern::contains($search);
                $query->whereRaw("name {$likeOp} ? ESCAPE '!'", [$pattern]);
            }
        }

        $perPage = min(50, max(1, (int) $request->query('per_page', 25)));
        $paginator = $query
            ->orderByDesc('updated_at')
            ->orderByDesc('archive_revision')
            ->paginate($perPage);

        $unitNames = \App\Models\DriveUnit::query()->pluck('name', 'id');

        $items = collect($paginator->items())->map(function (DriveFile $file) use ($unitNames): array {
            $officeId = $file->archive_owner_office_id ? (int) $file->archive_owner_office_id : ($file->unit_id ? (int) $file->unit_id : null);

            return [
                'id' => (int) $file->id,
                'source_module' => $file->source_module,
                'source_id' => $file->source_id,
                'office_id' => $officeId,
                'office_name' => $officeId ? ($unitNames[$officeId] ?? "Unit #{$officeId}") : null,
                'name' => $file->name,
                'mime_type' => $file->mime_type,
                'size_bytes' => (int) $file->size_bytes,
                'content_sha256' => $file->content_sha256,
                'archive_revision' => (int) ($file->archive_revision ?? 1),
                'is_current_archive' => (bool) ($file->is_current_archive ?? true),
                'is_locked_archive' => (bool) $file->is_locked_archive,
                'superseded_at' => $file->superseded_at?->toIso8601String(),
                'superseded_by_file_id' => $file->superseded_by_file_id ? (int) $file->superseded_by_file_id : null,
                'replacement_reason' => $file->replacement_reason,
                'created_at' => $file->created_at?->toIso8601String(),
                'updated_at' => $file->updated_at?->toIso8601String(),
            ];
        })->values()->all();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    /**
     * PUT /api/drive/admin/units/{unitId}/quota
     * Hanya Super Admin yang dapat mengubah alokasi kuota kantor; dikunci atomic dan menolak nilai di bawah terpakai + tereservasi.
     */
    public function updateUnitQuota(Request $request, int $unitId): JsonResponse
    {
        $actor = $request->user();
        $unit = DriveUnit::findOrFail($unitId);

        if (! DriveAccess::canManageOfficeQuota($actor, (int) $unit->id)) {
            return response()->json(['message' => 'Hanya Super Admin yang berhak mengubah alokasi kuota kantor.'], 403);
        }

        $validated = $request->validate([
            'storage_quota_bytes' => ['required', 'integer', 'min:1048576', 'max:10995116277760'],
        ]);

        $newQuota = (int) $validated['storage_quota_bytes'];
        $outcome = DB::transaction(function () use ($unitId, $actor, $newQuota): array {
            [$used, $reserved, $oldQuota] = $this->resolveQuotaState($unitId, (int) $actor->id, null, true);
            $minAllowed = $used + $reserved;
            if ($newQuota < $minAllowed) {
                return [
                    'ok' => false,
                    'used' => $used,
                    'reserved' => $reserved,
                    'min_allowed' => $minAllowed,
                ];
            }

            $lockedUnit = DriveUnit::whereKey($unitId)->lockForUpdate()->firstOrFail();
            $lockedUnit->update(['storage_quota_bytes' => $newQuota]);

            return [
                'ok' => true,
                'old_quota' => (int) $oldQuota,
                'used' => $used,
                'reserved' => $reserved,
                'unit' => $lockedUnit->fresh(),
            ];
        });

        if (! $outcome['ok']) {
            return response()->json([
                'message' => sprintf(
                    'Kuota baru tidak boleh lebih kecil dari total pemakaian + reservasi aktif (%s bytes).',
                    number_format((int) $outcome['min_allowed'])
                ),
                'used_bytes' => (int) $outcome['used'],
                'reserved_bytes' => (int) $outcome['reserved'],
                'min_allowed_bytes' => (int) $outcome['min_allowed'],
            ], 422);
        }

        DriveAccess::recordAudit($request, $actor, 'Drive Unit Quota Updated', [
            'office_scope' => $unit->id,
            'old_quota_bytes' => $outcome['old_quota'],
            'new_quota_bytes' => $newQuota,
            'result' => 'updated',
        ], 200);

        return response()->json([
            'message' => 'Kuota Drive Unit berhasil diperbarui.',
            'unit' => $outcome['unit'],
        ]);
    }

    /**
     * GET /api/drive/admin/inactive-owners
     * Daftar pengguna nonaktif yang masih memiliki arsip pribadi (`unit_id IS NULL`) — scoped per kantor untuk Admin Kantor.
     */
    public function listInactivePersonalOwners(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isGlobal = DriveAccess::isGlobalDriveAdmin($actor);
        $managedUnitIds = DriveAccess::managedUnitIds($actor);

        if (! $isGlobal && $managedUnitIds === []) {
            return response()->json(['message' => 'Hanya Super Admin atau Admin Kantor berwenang yang dapat melihat daftar arsip pegawai nonaktif.'], 403);
        }

        $folderOwnerIds = DriveFolder::withTrashed()
            ->whereNull('unit_id')
            ->where('is_system_managed', false)
            ->whereNotNull('user_id')
            ->distinct()
            ->pluck('user_id')
            ->all();
        $fileOwnerIds = DriveFile::withTrashed()
            ->whereNull('unit_id')
            ->where('is_locked_archive', false)
            ->whereNotNull('user_id')
            ->where(fn ($q) => $q->whereNull('source_module')->orWhereNotIn('source_module', DriveAccess::OFFICIAL_ARCHIVE_MODULES))
            ->distinct()
            ->pluck('user_id')
            ->all();

        $allOwnerIds = array_values(array_unique(array_merge($folderOwnerIds, $fileOwnerIds)));
        if (empty($allOwnerIds)) {
            return response()->json(['data' => []]);
        }

        $owners = User::withTrashed()
            ->with('employee:id,nip,location_id,satuan_kerja,resor,is_active,inactive_reason,inactive_effective_date')
            ->whereIn('id', $allOwnerIds)
            ->get(['id', 'name', 'username', 'email', 'is_active', 'deleted_at'])
            ->filter(function (User $u) {
                if ($u->deleted_at !== null || ! $u->is_active) {
                    return true;
                }

                return $u->employee && ! $u->employee->isEffectiveActive();
            })
            ->map(function (User $u) {
                $lastUnitId = DriveAccess::resolveLastValidOfficeUnitId($u);
                $foldersCount = DriveFolder::withTrashed()
                    ->where('user_id', $u->id)
                    ->whereNull('unit_id')
                    ->where('is_system_managed', false)
                    ->count();
                $filesQuery = DriveFile::withTrashed()
                    ->where('user_id', $u->id)
                    ->whereNull('unit_id')
                    ->where('is_locked_archive', false)
                    ->where(fn ($q) => $q->whereNull('source_module')->orWhereNotIn('source_module', DriveAccess::OFFICIAL_ARCHIVE_MODULES));

                return [
                    'id' => $u->id,
                    'name' => $u->name,
                    'username' => $u->username,
                    'email' => $u->email,
                    'user_is_active' => (bool) $u->is_active,
                    'employee_inactive_reason' => $u->employee?->inactive_reason,
                    'last_valid_unit_id' => $lastUnitId,
                    'manual_review_required' => $lastUnitId === null,
                    'folders_count' => $foldersCount,
                    'files_count' => (clone $filesQuery)->count(),
                    'total_bytes' => (int) (clone $filesQuery)->sum('size_bytes'),
                ];
            })
            ->filter(function (array $row) use ($isGlobal, $managedUnitIds): bool {
                if (($row['folders_count'] + $row['files_count']) === 0) {
                    return false;
                }
                if ($isGlobal) {
                    return true;
                }

                return $row['last_valid_unit_id'] !== null && in_array((int) $row['last_valid_unit_id'], $managedUnitIds, true);
            })
            ->sortBy('name')
            ->values();

        return response()->json(['data' => $owners]);
    }

    /**
     * POST /api/drive/admin/handover-personal
     * Serah terima Drive Saya pegawai nonaktif secara atomik & scoped per kantor.
     */
    public function handoverPersonalDrive(Request $request): JsonResponse
    {
        $actor = $request->user();
        $isGlobal = DriveAccess::isGlobalDriveAdmin($actor);
        $managedUnitIds = DriveAccess::managedUnitIds($actor);

        if (! $isGlobal && $managedUnitIds === []) {
            return response()->json(['message' => 'Hanya Super Admin atau Admin Kantor berwenang yang dapat mengalihkan arsip Drive pribadi.'], 403);
        }

        $validated = $request->validate([
            'from_user_id' => ['required', 'integer', 'exists:users,id'],
            'to_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'destination_unit_id' => ['nullable', 'integer', 'exists:drive_units,id'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $fromUser = User::withTrashed()->with('employee')->findOrFail($validated['from_user_id']);
        $isFromStillActive = DriveAccess::isEffectiveActiveUser($fromUser);
        if ($isFromStillActive) {
            return response()->json(['message' => 'Pengambilalihan hanya dapat dilakukan untuk akun atau pegawai berstatus nonaktif efektif.'], 422);
        }

        $targetUser = ! empty($validated['to_user_id'])
            ? User::with('employee')->where('is_active', true)->findOrFail($validated['to_user_id'])
            : $actor;
        if (! DriveAccess::isEffectiveActiveUser($targetUser)) {
            return response()->json(['message' => 'Pegawai tujuan tidak aktif atau sudah melewati TMT nonaktif.'], 422);
        }

        $destUnit = ! empty($validated['destination_unit_id'])
            ? DriveUnit::findOrFail($validated['destination_unit_id'])
            : null;
        if ((int) $targetUser->id === (int) $fromUser->id && ! $destUnit) {
            return response()->json(['message' => 'Pengguna tujuan harus akun aktif yang berbeda.'], 422);
        }

        $lastValidUnitId = DriveAccess::resolveLastValidOfficeUnitId($fromUser);

        if (! $isGlobal) {
            if ($lastValidUnitId === null) {
                return response()->json(['message' => 'Scope kantor terakhir pegawai nonaktif bersifat ambigu (MANUAL_REVIEW_REQUIRED); hanya Super Admin yang dapat memproses.'], 422);
            }
            if (! in_array($lastValidUnitId, $managedUnitIds, true)) {
                DriveAccess::recordAudit($request, $actor, 'Drive Handover Cross-Office Denied', [
                    'from_user_id' => $fromUser->id,
                    'source_last_unit_id' => $lastValidUnitId,
                    'office_scope' => $lastValidUnitId,
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => 'Admin Kantor hanya boleh melakukan handover pegawai nonaktif dari kantor yang dikelolanya.'], 403);
            }
            if (! $destUnit || (int) $destUnit->id !== $lastValidUnitId) {
                return response()->json(['message' => 'Tujuan handover Admin Kantor wajib diarahkan ke Drive Unit kantor yang dikelola.'], 403);
            }
            $targetEmp = DriveAccess::getEmployee($targetUser);
            if ((int) $targetUser->id !== (int) $actor->id) {
                if (! $targetEmp || ! DriveAccess::canRead($targetUser, $destUnit)) {
                    return response()->json(['message' => 'Penerima kuasa aktif harus merupakan pegawai dalam kantor yang sama.'], 422);
                }
            }
        } elseif ($destUnit && DriveAccess::isUnitRootLocationInactive((int) $destUnit->id)) {
            return response()->json(['message' => 'Unit tujuan handover sedang berstatus lokasi nonaktif.'], 422);
        }

        $errorResp = null;
        $archiveFolder = null;
        $movedCount = ['folders' => 0, 'files' => 0, 'total_bytes' => 0];

        DB::transaction(function () use ($fromUser, $targetUser, $destUnit, &$errorResp, &$archiveFolder, &$movedCount) {
            DrSecurityOutboxService::acquireWriterLocks(["user:{$fromUser->id}", "user:{$targetUser->id}"]);
            // Lock row user sumber untuk mencegah race / duplikasi handover konkuren
            User::withTrashed()->whereKey($fromUser->id)->lockForUpdate()->first();

            $folderIds = DriveFolder::withTrashed()
                ->where('user_id', $fromUser->id)
                ->whereNull('unit_id')
                ->where('is_system_managed', false)
                ->pluck('id')
                ->all();
            $fileQuery = DriveFile::withTrashed()
                ->where('user_id', $fromUser->id)
                ->whereNull('unit_id')
                ->where('is_locked_archive', false)
                ->where(fn ($q) => $q->whereNull('source_module')->orWhereNotIn('source_module', DriveAccess::OFFICIAL_ARCHIVE_MODULES));
            $fileIds = (clone $fileQuery)->pluck('id')->all();
            $totalBytes = (int) (clone $fileQuery)->sum('size_bytes');

            if (empty($folderIds) && empty($fileIds)) {
                $errorResp = response()->json(['message' => 'Tidak ada arsip Drive Saya pribadi milik pengguna tersebut.'], 422);

                return;
            }

            if ($totalBytes > 0 && $this->exceedsQuota($destUnit?->id, (int) $targetUser->id, $totalBytes, lockForUpdate: true)) {
                $errorResp = response()->json(['message' => 'Kuota penyimpanan ruang tujuan tidak mencukupi untuk menampung arsip pegawai nonaktif.'], 422);

                return;
            }

            $archiveFolder = DriveFolder::create([
                'unit_id' => $destUnit?->id,
                'user_id' => $targetUser->id,
                'parent_id' => null,
                'name' => $this->sanitizeFilesystemName("Arsip Drive - {$fromUser->name} (" . now()->format('Y-m-d') . ')', 'Arsip Drive Nonaktif'),
                'is_restricted' => $destUnit !== null,
                'folder_scope' => 'general',
            ]);

            if (! empty($folderIds)) {
                DriveFolder::withTrashed()
                    ->whereIn('id', $folderIds)
                    ->whereNull('parent_id')
                    ->update(['parent_id' => $archiveFolder->id]);

                $folderUpdate = [
                    'user_id' => $targetUser->id,
                    'unit_id' => $destUnit?->id,
                ];
                if ($destUnit !== null) {
                    $folderUpdate['is_restricted'] = true;
                }
                DriveFolder::withTrashed()->whereIn('id', $folderIds)->update($folderUpdate);
                $folderShareIds = DriveShare::whereIn('folder_id', $folderIds)->pluck('id')->all();
                if ($folderShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($folderShareIds, 'handover_personal_folders');
                }
                $movedCount['folders'] = count($folderIds);
            }

            if (! empty($fileIds)) {
                DriveFile::withTrashed()
                    ->whereIn('id', $fileIds)
                    ->whereNull('folder_id')
                    ->update(['folder_id' => $archiveFolder->id]);

                DriveFile::withTrashed()->whereIn('id', $fileIds)->update([
                    'user_id' => $targetUser->id,
                    'unit_id' => $destUnit?->id,
                ]);
                $fileShareIds = DriveShare::whereIn('file_id', $fileIds)->pluck('id')->all();
                if ($fileShareIds !== []) {
                    DrSecurityOutboxService::revokeSharesByIds($fileShareIds, 'handover_personal_files');
                }
                $movedCount['files'] = count($fileIds);
                $movedCount['total_bytes'] = $totalBytes;
            }

            $handedOverFolders = ! empty($folderIds)
                ? DriveFolder::withTrashed()
                    ->whereIn('id', $folderIds)
                    ->get(['id', 'unit_id', 'user_id', 'parent_id', 'name', 'is_restricted', 'is_system_managed', 'folder_scope', 'created_at'])
                    ->map(static fn (DriveFolder $f): array => $f->only(['id', 'unit_id', 'user_id', 'parent_id', 'name', 'is_restricted', 'is_system_managed', 'folder_scope']) + [
                        'origin_created_at' => $f->created_at ? DrTimestamp::toUtcIso8601($f->created_at, withMicroseconds: true) : null,
                    ])
                    ->all()
                : [];
            $handedOverFiles = ! empty($fileIds)
                ? DriveFile::withTrashed()
                    ->whereIn('id', $fileIds)
                    ->get(['id', 'user_id', 'unit_id', 'folder_id', 's3_key'])
                    ->map(static fn (DriveFile $f): array => $f->only(['id', 'user_id', 'unit_id', 'folder_id']) + [
                        'storage_key_sha256' => hash('sha256', (string) $f->s3_key),
                    ])
                    ->all()
                : [];

            DrSecurityOutboxService::record('drive.handover_personal', 'user', (int) $fromUser->id, [
                'from_user_id' => (int) $fromUser->id,
                'to_user_id' => (int) $targetUser->id,
                'from_user_identity' => DrSecurityOutboxService::replayIdentity((string) $fromUser->username, $fromUser->created_at),
                'to_user_identity' => DrSecurityOutboxService::replayIdentity((string) $targetUser->username, $targetUser->created_at),
                'unit_slug' => $destUnit?->slug,
                'unit_id' => $destUnit?->id,
                'archive_folder' => $archiveFolder->only(['id', 'unit_id', 'user_id', 'parent_id', 'name', 'is_restricted', 'folder_scope']) + [
                    'origin_created_at' => DrTimestamp::toUtcIso8601($archiveFolder->created_at, withMicroseconds: true),
                ],
                'handed_over_folders' => $handedOverFolders,
                'handed_over_files' => $handedOverFiles,
                'file_ids' => $fileIds,
                'folder_ids' => $folderIds,
            ]);
        });

        if ($errorResp !== null) {
            return $errorResp;
        }

        DriveAccess::recordAudit($request, $actor, 'Drive Handover Personal Archive', [
            'from_user_id' => $fromUser->id,
            'to_user_id' => $targetUser->id,
            'destination_unit_id' => $destUnit?->id,
            'office_scope' => $destUnit?->id ?? $lastValidUnitId,
            'moved_folders' => $movedCount['folders'],
            'moved_files' => $movedCount['files'],
            'total_bytes' => $movedCount['total_bytes'],
            'reason' => $validated['reason'] ?? ($isGlobal && $lastValidUnitId !== $destUnit?->id ? 'super_admin_handover' : 'scoped_office_handover'),
            'result' => 'completed',
        ], 200);

        return response()->json([
            'message' => "Arsip Drive Saya milik {$fromUser->name} ({$movedCount['folders']} folder, {$movedCount['files']} berkas) berhasil dialihkan ke {$targetUser->name}.",
            'archive_folder' => $archiveFolder?->fresh(),
            'moved' => ['folders' => $movedCount['folders'], 'files' => $movedCount['files']],
        ]);
    }

    protected function sanitizeFilesystemName(string $name, string $default = 'item'): string
    {
        return UploadValidationRules::sanitizeFilename($name, $default);
    }

    /**
     * POST /api/drive/{type}/{id}/transfer-ownership
     */
    public function transferOwnership(Request $request, string $type, int $id): JsonResponse
    {
        if (! in_array($type, ['folder', 'file'], true)) {
            abort(404);
        }

        $user = $request->user();
        $model = $type === 'folder' ? DriveFolder::findOrFail($id) : DriveFile::findOrFail($id);
        if ($model instanceof DriveFile && DriveAccess::isHistoricalArchive($model)) {
            return response()->json(['message' => 'Arsip resmi historis bersifat baca-saja dan tidak dapat diubah namanya.'], 403);
        }

        if (DriveAccess::isProtectedOfficialArchive($model)
            || ($model instanceof DriveFolder && DriveAccess::folderTreeContainsProtectedArchive($model->id))) {
            return response()->json(['message' => 'Kepemilikan arsip resmi kedinasan tidak dapat dialihkan melalui jalur ini.'], 403);
        }

        $unitId = $model->unit_id ? (int) $model->unit_id : null;
        if ($unitId === null) {
            // Drive Saya pribadi: hanya pemilik aktif sendiri (NO admin bypass)
            if ((int) $model->user_id !== (int) $user->id || ! DriveAccess::isEffectiveActiveUser($user)) {
                return response()->json(['message' => 'Hanya pemilik sah yang dapat mengalihkan item Drive Saya pribadi.'], 403);
            }
        } else {
            $isOrgAdmin = DriveAccess::canAdministerUnit($user, $unitId);
            if ((int) $model->user_id !== (int) $user->id && ! $isOrgAdmin) {
                return response()->json(['message' => 'Hanya pemilik atau Admin Kantor terkait yang dapat mengalihkan kepemilikan.'], 403);
            }
        }

        $validated = $request->validate([
            'target_user_id' => ['required', 'integer', 'exists:users,id'],
        ]);

        $targetUser = User::with('employee')
            ->where('is_active', true)
            ->findOrFail($validated['target_user_id']);
        if (! DriveAccess::isEffectiveActiveUser($targetUser)) {
            return response()->json(['message' => 'Pegawai tujuan tidak aktif atau dinonaktifkan.'], 422);
        }
        if ((int) $targetUser->id === (int) $model->user_id) {
            return response()->json(['message' => 'Pengguna tujuan sudah menjadi pemilik item ini.'], 422);
        }

        if ($model instanceof DriveFolder) {
            $allFolderIds = array_merge([$model->id], $this->collectDescendantFolderIds($model->id, withTrashed: true));
            $quotaExceeded = false;
            DB::transaction(function () use ($model, $allFolderIds, $targetUser, $user, &$quotaExceeded) {
                $fileIds = DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->pluck('id')->all();
                $lockKeys = array_merge(
                    ["user:{$model->user_id}", "user:{$targetUser->id}"],
                    array_map(static fn ($id): string => "drive_folder:{$id}", $allFolderIds),
                    array_map(static fn ($id): string => "drive_file:{$id}", $fileIds)
                );
                DrSecurityOutboxService::acquireWriterLocks($lockKeys);

                if ($model->unit_id === null) {
                    $treeBytes = (int) DriveFile::withTrashed()
                        ->whereIn('folder_id', $allFolderIds)
                        ->whereNull('unit_id')
                        ->sum('size_bytes');
                    if ($treeBytes > 0 && $this->exceedsQuota(null, (int) $targetUser->id, $treeBytes, lockForUpdate: true)) {
                        $quotaExceeded = true;

                        return;
                    }
                }
                DriveFolder::withTrashed()->whereIn('id', $allFolderIds)->update(['user_id' => $targetUser->id]);
                DriveFile::withTrashed()->whereIn('folder_id', $allFolderIds)->update(['user_id' => $targetUser->id]);
                DrSecurityOutboxService::record('drive.ownership_transferred', 'drive_folder', (int) $model->id, [
                    'folder_ids' => $allFolderIds,
                    'to_user_id' => (int) $targetUser->id,
                ], (int) $user->id);
            });
            if ($quotaExceeded) {
                return response()->json(['message' => 'Kuota Drive pribadi pengguna tujuan tidak mencukupi.'], 422);
            }
        } else {
            $quotaExceeded = false;
            DB::transaction(function () use ($model, $targetUser, &$quotaExceeded) {
                DrSecurityOutboxService::acquireWriterLocks([
                    "drive_file:{$model->id}",
                    "user:{$model->user_id}",
                    "user:{$targetUser->id}",
                ]);
                if ($model->unit_id === null && $this->exceedsQuota(null, (int) $targetUser->id, (int) $model->size_bytes, lockForUpdate: true)) {
                    $quotaExceeded = true;

                    return;
                }
                $model->update(['user_id' => $targetUser->id]);
            });
            if ($quotaExceeded) {
                return response()->json(['message' => 'Kuota Drive pribadi pengguna tujuan tidak mencukupi.'], 422);
            }
        }

        DriveAccess::recordAudit($request, $user, 'Drive Transfer Ownership', [
            'resource_type' => $type,
            'resource_id' => $model->id,
            'target_user_id' => $targetUser->id,
            'office_scope' => $unitId,
            'result' => 'transferred',
        ], 200);

        return response()->json([
            'message' => "Kepemilikan berhasil dialihkan ke {$targetUser->name}.",
            'item' => $model->fresh(),
        ]);
    }

    protected function resolveQuotaState(?int $unitId, int $userId, ?string $excludeUploadId = null, bool $lockForUpdate = false): array
    {
        if ($unitId) {
            return DriveAccess::resolveUnitQuotaState($unitId, $lockForUpdate, $excludeUploadId);
        }

        $reservedQuery = DriveUpload::whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '>', now());
        if ($excludeUploadId) {
            $reservedQuery->where('id', '!=', $excludeUploadId);
        }

        $userQuery = User::where('id', $userId);
        if ($lockForUpdate) {
            $userQuery->lockForUpdate();
        }
        $targetUser = $userQuery->first();
        $quota = (int) ($targetUser?->drive_quota_bytes ?: 5368709120);
        $used = (int) DriveFile::withTrashed()
            ->where('user_id', $userId)
            ->whereNull('unit_id')
            ->sum('size_bytes');
        $reserved = (int) $reservedQuery->where('user_id', $userId)->whereNull('unit_id')->sum('total_size_bytes');

        return [$used, $reserved, $quota];
    }

    protected function exceedsQuota(?int $unitId, int $userId, int $bytesToAdd, ?string $excludeUploadId = null, bool $lockForUpdate = false): bool
    {
        [$used, $reserved, $quota] = $this->resolveQuotaState($unitId, $userId, $excludeUploadId, $lockForUpdate);
        if ($quota < 0) {
            return true;
        }

        return ($used + $reserved + $bytesToAdd) > $quota;
    }

    protected function collectDescendantFolderIds(int $rootId, bool $withTrashed = false): array
    {
        return DriveFolder::collectDescendantIds($rootId, $withTrashed);
    }
}
