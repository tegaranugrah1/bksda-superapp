<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\User;
use App\Support\Security\DriveAccess;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\LikePattern;
use App\Support\Security\UploadValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;

class DriveShareController extends Controller
{
    /**
     * Internal/Public: Create a new share for a file.
     */
    public function createShare(Request $request, int $fileId): JsonResponse
    {
        $user = $request->user();
        $file = DriveFile::findOrFail($fileId);

        if (DriveAccess::isHistoricalArchive($file)) {
            return response()->json([
                'message' => 'Arsip resmi historis tidak dapat dibagikan.',
            ], 403);
        }

        if (DriveAccess::isProtectedOfficialArchive($file)) {
            DriveAccess::recordAudit($request, $user, 'Drive Archive Protection Blocked', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'office_scope' => $file->archive_owner_office_id ?: $file->unit_id,
                'reason' => 'official_archive_share_blocked',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Arsip resmi kedinasan terproteksi dan tidak dapat dibagikan melalui jalur ini.'], 403);
        }

        $validated = $request->validate([
            'share_type' => 'required|in:internal,public',
            'target_type' => 'required_if:share_type,internal|in:user,unit',
            'target_id' => 'required_if:share_type,internal|integer',
            'role' => 'nullable|in:viewer,editor',
            'password' => 'nullable|string|min:8|max:128',
            'expires_in_days' => 'nullable|integer|min:1|max:365',
        ]);

        if (! DriveAccess::canWriteFile($user, $file)) {
            DriveAccess::recordAudit($request, $user, 'Drive Share Permission Denied', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'office_scope' => $file->unit_id,
                'reason' => 'no_write_permission',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Anda tidak memiliki izin membagikan berkas ini.'], 403);
        }

        if ($validated['share_type'] === 'public') {
            $policy = DriveAccess::evaluatePublicSharePolicy($file, $user, isCreating: true);
            if (! $policy['allowed']) {
                DriveAccess::recordAudit($request, $user, 'Drive Public Share Denied', [
                    'resource_type' => 'file',
                    'resource_id' => $file->id,
                    'office_scope' => $file->unit_id,
                    'reason' => $policy['reason'],
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => $policy['reason']], 403);
            }

            $token = bin2hex(random_bytes(16));
            $expiresAt = ! empty($validated['expires_in_days']) ? now()->addDays((int) $validated['expires_in_days']) : null;
            $passwordHash = ! empty($validated['password']) ? Hash::make($validated['password']) : null;

            $share = DrSecurityOutboxService::transactionalMutation(
                ["drive_file:{$file->id}"],
                fn () => DriveShare::create([
                    'file_id' => $file->id,
                    'share_type' => 'public',
                    'role' => 'viewer',
                    'token' => $token,
                    'password_hash' => $passwordHash,
                    'expires_at' => $expiresAt,
                    'created_by' => $user->id,
                ])
            );

            DriveAccess::recordAudit($request, $user, 'Drive Public Share Created', [
                'resource_type' => 'file',
                'resource_id' => $file->id,
                'share_id' => $share->id,
                'token_hash' => substr(hash('sha256', $token), 0, 16),
                'has_password' => $passwordHash !== null,
                'expires_at' => $expiresAt?->toIso8601String(),
                'office_scope' => $file->unit_id,
                'result' => 'created',
            ], 201);

            $frontendUrl = $this->resolveFrontendUrl($request);

            return response()->json([
                'message' => 'Tautan publik berhasil dibuat.',
                'share' => $share,
                'public_url' => "{$frontendUrl}/drive/s/{$token}",
            ], 201);
        }

        $target = $this->resolveInternalTarget($validated);
        if ($target instanceof JsonResponse) {
            return $target;
        }

        $role = $validated['role'] ?? 'viewer';
        $share = DrSecurityOutboxService::transactionalMutation(
            ["drive_file:{$file->id}"],
            fn () => DriveShare::updateOrCreate(
                [
                    'file_id' => $file->id,
                    'share_type' => 'internal',
                    'user_id' => $target['user_id'],
                    'unit_id' => $target['unit_id'],
                ],
                [
                    'role' => $role,
                    'created_by' => $user->id,
                ]
            )
        );

        DriveAccess::recordAudit($request, $user, 'Drive Internal Share Created', [
            'resource_type' => 'file',
            'resource_id' => $file->id,
            'share_id' => $share->id,
            'target_type' => $validated['target_type'],
            'target_id' => (int) $validated['target_id'],
            'role' => $role,
            'office_scope' => $file->unit_id,
            'result' => 'created',
        ], 201);

        return response()->json([
            'message' => 'Berkas berhasil dibagikan.',
            'share' => $share->load(['user:id,name,email', 'unit:id,name']),
        ], 201);
    }

    /**
     * List all shares for a file.
     */
    public function listShares(Request $request, int $fileId): JsonResponse
    {
        $user = $request->user();
        $file = DriveFile::findOrFail($fileId);

        if (DriveAccess::isHistoricalArchive($file)) {
            return response()->json([
                'message' => 'Arsip resmi historis tidak dapat dibagikan.',
            ], 403);
        }

        if (! DriveAccess::canWriteFile($user, $file)) {
            return response()->json(['message' => 'Akses ditolak.'], 403);
        }

        $shares = DriveShare::where('file_id', $file->id)
            ->with(['user:id,name,email', 'unit:id,name', 'creator:id,name'])
            ->latest()
            ->get();

        $frontendUrl = $this->resolveFrontendUrl($request);

        return response()->json(['shares' => $this->formatShareList($shares, $frontendUrl)]);
    }

    /**
     * List internal shares for a folder.
     */
    public function listFolderShares(Request $request, int $folderId): JsonResponse
    {
        $user = $request->user();
        $folder = DriveFolder::findOrFail($folderId);

        if (! DriveAccess::canWriteFolder($user, $folder)) {
            return response()->json(['message' => 'Akses ditolak.'], 403);
        }

        $shares = DriveShare::where('folder_id', $folder->id)
            ->where('share_type', 'internal')
            ->with(['user:id,name,email', 'unit:id,name', 'creator:id,name'])
            ->latest()
            ->get();

        return response()->json(['shares' => $this->formatShareList($shares, $this->resolveFrontendUrl($request))]);
    }

    /**
     * Share a folder internally with a user or unit (`viewer` or `editor` only).
     */
    public function createFolderShare(Request $request, int $folderId): JsonResponse
    {
        $user = $request->user();
        $folder = DriveFolder::findOrFail($folderId);

        $state = DriveAccess::resolveFolderHierarchyState($folder);
        if (DriveAccess::isProtectedOfficialArchive($folder) || $state['system_managed'] || $state['archive_scope'] !== null) {
            return response()->json(['message' => 'Folder arsip kedinasan terproteksi dan tidak dapat diubah perizinannya.'], 403);
        }

        $validated = $request->validate([
            'target_type' => 'required|in:user,unit',
            'target_id' => 'required|integer',
            'role' => 'nullable|in:viewer,editor',
        ]);

        if (! DriveAccess::canWriteFolder($user, $folder)) {
            return response()->json(['message' => 'Anda tidak memiliki izin membagikan folder ini.'], 403);
        }

        $target = $this->resolveInternalTarget($validated);
        if ($target instanceof JsonResponse) {
            return $target;
        }

        $role = $validated['role'] ?? 'viewer';
        $share = DrSecurityOutboxService::transactionalMutation(
            ["drive_folder:{$folder->id}"],
            fn () => DriveShare::updateOrCreate(
                [
                    'folder_id' => $folder->id,
                    'share_type' => 'internal',
                    'user_id' => $target['user_id'],
                    'unit_id' => $target['unit_id'],
                ],
                [
                    'role' => $role,
                    'created_by' => $user->id,
                ]
            )
        );

        DriveAccess::recordAudit($request, $user, 'Drive Folder Share Created', [
            'resource_type' => 'folder',
            'resource_id' => $folder->id,
            'share_id' => $share->id,
            'target_type' => $validated['target_type'],
            'target_id' => (int) $validated['target_id'],
            'role' => $role,
            'office_scope' => $folder->unit_id,
            'result' => 'created',
        ], 201);

        return response()->json([
            'message' => 'Folder berhasil dibagikan.',
            'share' => $share->load(['user:id,name,email', 'unit:id,name']),
        ], 201);
    }

    /**
     * Revoke / delete a share (scoped strictly per office / ownership).
     */
    public function deleteShare(Request $request, int $shareId): JsonResponse
    {
        $user = $request->user();
        $share = DriveShare::with([
            'file' => fn ($q) => $q->withTrashed(),
            'folder' => fn ($q) => $q->withTrashed(),
        ])->findOrFail($shareId);

        $unitId = $share->file?->unit_id ?? $share->folder?->unit_id;

        if ($unitId === null) {
            // Drive Saya pribadi: hanya pemilik sah berkas/folder yang aktif (NO admin bypass).
            $canRevokePersonal = ($share->file && DriveAccess::canWriteFile($user, $share->file))
                || ($share->folder && DriveAccess::canWriteFolder($user, $share->folder));
            if (! $canRevokePersonal) {
                DriveAccess::recordAudit($request, $user, 'Drive Share Revoke Denied', [
                    'share_id' => $share->id,
                    'office_scope' => null,
                    'reason' => 'personal_privacy_denied',
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => 'Anda tidak memiliki izin mencabut akses berbagi Drive pribadi ini.'], 403);
            }
        } else {
            $isScopedOfficeOrSuperAdmin = DriveAccess::canAdministerUnit($user, (int) $unitId);

            if ($share->role === 'manager' && ! $isScopedOfficeOrSuperAdmin) {
                return response()->json(['message' => 'Hanya Super Admin atau Admin Kantor terkait yang berhak mencabut akses legacy ini.'], 403);
            }

            $canRevoke = $isScopedOfficeOrSuperAdmin
                || ($share->file && DriveAccess::canWriteFile($user, $share->file))
                || ($share->folder && DriveAccess::canWriteFolder($user, $share->folder));

            if (! $canRevoke) {
                DriveAccess::recordAudit($request, $user, 'Drive Share Revoke Denied', [
                    'share_id' => $share->id,
                    'office_scope' => (int) $unitId,
                    'reason' => 'cross_office_or_unauthorized',
                    'result' => 'denied',
                ], 403);

                return response()->json(['message' => 'Anda tidak memiliki izin mencabut akses berbagi ini.'], 403);
            }
        }

        $shareType = $share->share_type;
        $shareFileId = $share->file_id;
        $shareFolderId = $share->folder_id;
        $lockKeys = ["drive_share:{$share->id}"];
        if ($shareFileId) {
            $lockKeys[] = "drive_file:{$shareFileId}";
        }
        if ($shareFolderId) {
            $lockKeys[] = "drive_folder:{$shareFolderId}";
        }
        DrSecurityOutboxService::transactionalMutation($lockKeys, fn () => $share->delete());

        DriveAccess::recordAudit($request, $user, 'Drive Share Revoked', [
            'share_id' => $shareId,
            'share_type' => $shareType,
            'resource_type' => $shareFileId ? 'file' : 'folder',
            'resource_id' => $shareFileId ?: $shareFolderId,
            'office_scope' => $unitId ? (int) $unitId : null,
            'result' => 'revoked',
        ], 200);

        return response()->json(['message' => 'Akses berbagi berhasil dicabut.']);
    }

    /**
     * Public Link Info (no authentication required).
     */
    public function getPublicShareInfo(Request $request, string $token): JsonResponse
    {
        $share = $this->resolveActivePublicShare($request, $token);
        if ($share instanceof JsonResponse) {
            return $share;
        }

        DriveAccess::recordAudit($request, null, 'Drive Public Share Info Accessed', [
            'share_id' => $share->id,
            'resource_type' => 'file',
            'resource_id' => $share->file_id,
            'token_hash' => substr(hash('sha256', $token), 0, 16),
            'office_scope' => $share->file?->unit_id,
            'result' => 'allowed',
        ], 200);

        return response()->json([
            'token' => $token,
            'file_name' => $share->file->name,
            'size_bytes' => $share->file->size_bytes,
            'mime_type' => $share->file->mime_type,
            'requires_password' => $share->hasPassword(),
            'expires_at' => $share->expires_at?->toISOString(),
            'created_at' => $share->created_at->toISOString(),
        ])->header('X-Robots-Tag', 'noindex, nofollow')
          ->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }

    /**
     * Access / Download Public File with optional password verification.
     */
    public function downloadPublicShare(Request $request, string $token): JsonResponse
    {
        $share = $this->resolveActivePublicShare($request, $token);
        if ($share instanceof JsonResponse) {
            return $share;
        }

        if ($share->hasPassword()) {
            $throttleKey = 'drive-share-pw:' . $share->token . '|' . $request->ip();
            if (RateLimiter::tooManyAttempts($throttleKey, 5)) {
                DriveAccess::recordAudit($request, null, 'Drive Public Share Rate Limited', [
                    'share_id' => $share->id,
                    'token_hash' => substr(hash('sha256', $token), 0, 16),
                    'result' => 'rate_limited',
                ], 429);

                return response()->json(['message' => 'Terlalu banyak percobaan sandi salah. Silakan coba beberapa saat lagi.'], 429)
                    ->header('X-Robots-Tag', 'noindex, nofollow');
            }

            $request->validate([
                'password' => 'required|string',
            ], [
                'password.required' => 'Dokumen ini dilindungi sandi. Harap masukkan kata sandi.',
            ]);

            if (! $share->verifyPassword($request->password)) {
                RateLimiter::hit($throttleKey, 300);
                DriveAccess::recordAudit($request, null, 'Drive Public Share Password Failed', [
                    'share_id' => $share->id,
                    'token_hash' => substr(hash('sha256', $token), 0, 16),
                    'result' => 'wrong_password',
                ], 401);

                return response()->json(['message' => 'Kata sandi yang Anda masukkan salah.'], 401)
                    ->header('X-Robots-Tag', 'noindex, nofollow');
            }
            RateLimiter::clear($throttleKey);
        }

        $share->increment('download_count');

        $file = $share->file;
        $signerDisk = Storage::disk('drive_signer');
        $safeFilename = UploadValidationRules::sanitizeFilename((string) $file->name, 'file');

        $dangerousMimes = [
            'text/html',
            'application/xhtml+xml',
            'image/svg+xml',
            'text/xml',
            'application/xml',
            'text/javascript',
            'application/javascript',
        ];
        $rawMime = strtolower(trim((string) $file->mime_type));
        $responseMime = ($rawMime !== '' && ! in_array($rawMime, $dangerousMimes, true))
            ? $rawMime
            : 'application/octet-stream';

        $publicTtlMinutes = max(1, (int) config('filesystems.drive_presign_public_ttl_minutes', 2));

        $downloadUrl = $signerDisk->temporaryUrl(
            $file->s3_key,
            now()->addMinutes($publicTtlMinutes),
            [
                'ResponseContentDisposition' => 'attachment; filename="' . $safeFilename . '"',
                'ResponseContentType' => $responseMime,
            ]
        );

        DriveAccess::recordAudit($request, null, 'Drive Public Share Download URL Issued', [
            'share_id' => $share->id,
            'resource_type' => 'file',
            'resource_id' => $file->id,
            'token_hash' => substr(hash('sha256', $token), 0, 16),
            'ttl_seconds' => $publicTtlMinutes * 60,
            'audit_event_type' => 'public_download_url_issuance',
            'office_scope' => $file->unit_id,
            'result' => 'issued',
        ], 200);

        return response()->json([
            'url' => $downloadUrl,
            'file_name' => $file->name,
            'size_bytes' => $file->size_bytes,
            'expires_in_seconds' => $publicTtlMinutes * 60,
        ])->header('X-Robots-Tag', 'noindex, nofollow')
          ->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    }

    private function resolveActivePublicShare(Request $request, string $token): DriveShare|JsonResponse
    {
        if (! config('filesystems.drive_public_share_enabled', true)) {
            return response()->json(['message' => 'Berbagi link publik sedang dinonaktifkan.'], 404)
                ->header('X-Robots-Tag', 'noindex, nofollow');
        }

        $share = DriveShare::where('token', $token)
            ->where('share_type', 'public')
            ->with(['file', 'creator.employee'])
            ->first();

        if (! $share || ! $share->file || $share->isExpired()) {
            return response()->json(['message' => 'Tautan berbagi tidak ditemukan atau sudah kedaluwarsa.'], 404)
                ->header('X-Robots-Tag', 'noindex, nofollow');
        }

        if (DriveAccess::isProtectedOfficialArchive($share->file) || DriveAccess::isHistoricalArchive($share->file)) {
            return response()->json(['message' => 'Tautan berbagi tidak ditemukan atau sudah kedaluwarsa.'], 404)
                ->header('X-Robots-Tag', 'noindex, nofollow');
        }

        $policy = DriveAccess::evaluatePublicSharePolicy($share->file, $share->creator, isCreating: false);
        if (! $policy['allowed']) {
            DriveAccess::recordAudit($request, null, 'Drive Public Share Rejected By Policy', [
                'share_id' => $share->id,
                'resource_id' => $share->file_id,
                'token_hash' => substr(hash('sha256', $token), 0, 16),
                'reason' => $policy['reason'],
                'office_scope' => $share->file->unit_id,
                'result' => 'denied',
            ], 404);

            return response()->json(['message' => 'Tautan berbagi tidak ditemukan atau sudah kedaluwarsa.'], 404)
                ->header('X-Robots-Tag', 'noindex, nofollow');
        }

        return $share;
    }

    private function resolveFrontendUrl(?Request $request = null): string
    {
        $configured = trim((string) config('app.frontend_url', ''));
        if ($configured !== '') {
            return rtrim($configured, '/');
        }

        if ($request && $request->getHttpHost() !== '') {
            return rtrim($request->getSchemeAndHttpHost(), '/');
        }

        return rtrim((string) config('app.url', 'http://localhost:3000'), '/');
    }

    private function formatShareList($shares, string $frontendUrl)
    {
        return $shares->map(function ($s) use ($frontendUrl) {
            $arr = $s->toArray();
            $arr['has_password'] = $s->hasPassword();
            $arr['is_expired'] = $s->isExpired();
            if ($s->share_type === 'public' && $s->token) {
                $arr['public_url'] = "{$frontendUrl}/drive/s/{$s->token}";
            }

            return $arr;
        });
    }

    /**
     * @return array{user_id: int|null, unit_id: int|null}|JsonResponse
     */
    private function resolveInternalTarget(array $validated): array|JsonResponse
    {
        if ($validated['target_type'] === 'user') {
            $targetUser = User::with('employee')->where('is_active', true)->findOrFail($validated['target_id']);
            if ($targetUser->employee && ! $targetUser->employee->isEffectiveActive()) {
                return response()->json(['message' => 'Pegawai tujuan sudah tidak aktif.'], 422);
            }

            return ['user_id' => (int) $validated['target_id'], 'unit_id' => null];
        }

        DriveUnit::findOrFail($validated['target_id']);

        return ['user_id' => null, 'unit_id' => (int) $validated['target_id']];
    }

    /**
     * GET /api/drive/shares/candidates
     */
    public function candidates(Request $request): JsonResponse
    {
        $search = mb_substr(trim((string) $request->query('search', '')), 0, 100);
        $query = User::query()
            ->where('is_active', true)
            ->select(['id', 'name', 'email', 'username']);

        if ($search !== '') {
            $pattern = LikePattern::contains($search);
            $likeOp = LikePattern::operator();
            $query->where(function ($q) use ($pattern, $likeOp) {
                $q->whereRaw("name {$likeOp} ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("email {$likeOp} ? ESCAPE '!'", [$pattern]);
            });
        }

        $candidates = $query->with('employee:id,nip,is_active,inactive_effective_date')
            ->orderBy('name')
            ->limit(150)
            ->get()
            ->filter(fn (User $u) => ! $u->employee || $u->employee->isEffectiveActive())
            ->take(100)
            ->map(fn (User $u) => [
                'id' => $u->id,
                'name' => $u->name,
                'email' => $u->email,
                'username' => $u->username,
            ])
            ->values();

        return response()->json([
            'data' => $candidates,
        ]);
    }
}
