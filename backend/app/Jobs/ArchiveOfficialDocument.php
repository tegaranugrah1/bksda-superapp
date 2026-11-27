<?php

namespace App\Jobs;

use App\Models\DriveFile;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrRecoveryGatePausedException;
use App\Support\Security\DriveAccess;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class ArchiveOfficialDocument implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;
    public array $backoff = [10, 60, 300];

    public string $sourceModule;
    public string $sourceId;
    public string $sourceDisk;
    public string $sourcePath;
    public ?string $targetName;
    public ?int $unitId;
    public ?int $userId;
    public bool $replaceExisting;
    public string $action;
    public ?string $replacementReason;

    public function __construct(
        string $sourceModule,
        string|int $sourceId,
        string $sourceDisk = 'local',
        string $sourcePath = '',
        ?string $targetName = null,
        ?int $unitId = null,
        ?int $userId = null,
        bool $replaceExisting = false,
        string $action = 'archive',
        ?string $replacementReason = null
    ) {
        $this->sourceModule = $sourceModule;
        $this->sourceId = (string) $sourceId;
        $this->sourceDisk = $sourceDisk;
        $this->sourcePath = $sourcePath;
        $this->targetName = $targetName;
        $this->unitId = $unitId;
        $this->userId = $userId;
        $this->replaceExisting = $replaceExisting;
        $this->action = $action;
        $this->replacementReason = $replacementReason;
    }

    /**
     * Best-effort background archival: never blocks or fails the originating HTTP commit.
     */
    public static function dispatchBestEffort(
        string $sourceModule,
        string|int $sourceId,
        string $sourceDisk,
        string $sourcePath,
        ?string $targetName = null,
        ?int $unitId = null,
        ?int $userId = null,
        bool $replaceExisting = false,
        ?string $replacementReason = null
    ): void {
        $job = new static(
            $sourceModule,
            $sourceId,
            $sourceDisk,
            $sourcePath,
            $targetName,
            $unitId,
            $userId,
            $replaceExisting,
            'archive',
            $replacementReason
        );
        static::enqueueBestEffort($job, "AutoArchive ({$sourceModule} #{$sourceId})");
    }

    /**
     * Best-effort background purge of an archived DriveFile and its S3 object.
     */
    public static function deleteBestEffort(string $sourceModule, string|int $sourceId): void
    {
        $job = new static(
            $sourceModule,
            $sourceId,
            'local',
            '',
            null,
            null,
            null,
            false,
            'delete'
        );
        static::enqueueBestEffort($job, "AutoArchive delete ({$sourceModule} #{$sourceId})");
    }

    private static function enqueueBestEffort(self $job, string $label): void
    {
        try {
            if (config('queue.default') === 'sync' && ! app()->runningUnitTests()) {
                app()->terminating(static function () use ($job, $label): void {
                    $prevRetries = config('filesystems.disks.drive.retries');
                    $prevHttp = config('filesystems.disks.drive.http');
                    // ponytail: sync queue runs inside PHP request lifecycle (30s ceiling under php artisan serve);
                    // cap S3 stall when Drive/RustFS is unresponsive so HTTP sockets don't block; queued workers keep 60s.
                    config([
                        'filesystems.disks.drive.retries' => 0,
                        'filesystems.disks.drive.http' => ['connect_timeout' => 1.5, 'timeout' => 2],
                    ]);
                    Storage::forgetDisk('drive');
                    try {
                        $job->handle();
                    } catch (\Throwable $e) {
                        Log::warning("{$label} terminating skipped: {$e->getMessage()}");
                    } finally {
                        config([
                            'filesystems.disks.drive.retries' => $prevRetries,
                            'filesystems.disks.drive.http' => $prevHttp,
                        ]);
                        Storage::forgetDisk('drive');
                    }
                });
                return;
            }

            static::dispatch(
                $job->sourceModule,
                $job->sourceId,
                $job->sourceDisk,
                $job->sourcePath,
                $job->targetName,
                $job->unitId,
                $job->userId,
                $job->replaceExisting,
                $job->action,
                $job->replacementReason
            );
        } catch (\Throwable $e) {
            Log::warning("{$label} dispatch skipped: {$e->getMessage()}");
        }
    }

    public function handle(): void
    {
        if (DrRecoveryGate::isLocked()) {
            throw new DrRecoveryGatePausedException(
                "FAIL-CLOSED: Eksekusi ArchiveOfficialDocument diblokir saat DR Recovery Gate aktif ({$this->sourceModule} #{$this->sourceId})."
            );
        }

        if (($this->action ?? 'archive') === 'delete') {
            $this->withArchiveLock(fn () => $this->handleDelete());
            return;
        }

        $this->withArchiveLock(fn () => $this->handleArchive());
    }

    /**
     * Eksekusi sinkronisasi arsip resmi dengan advisory lock kanonik pada PostgreSQL.
     */
    private function withArchiveLock(callable $callback): void
    {
        $lockKey = "drive_archive:{$this->sourceModule}:{$this->sourceId}";
        $isPgsql = DB::getDriverName() === 'pgsql';
        if ($isPgsql) {
            DB::select('SELECT pg_advisory_lock(hashtext(?))', [$lockKey]);
        }

        try {
            $callback();
        } finally {
            if ($isPgsql) {
                try {
                    DB::select('SELECT pg_advisory_unlock(hashtext(?))', [$lockKey]);
                } catch (\Throwable) {
                    // Putuskan koneksi kotor bila transaksi PG gagal agar advisory lock tidak bocor ke pool.
                    DB::purge();
                }
            }
        }
    }

    private function handleArchive(): void
    {
        if ($this->isStaleCutiArchive()) {
            Log::info("AutoArchive: Skipped stale archive for {$this->sourceModule} #{$this->sourceId}.");
            return;
        }

        // 1. Idempotency check pada revisi arsip aktif di bawah canonical advisory lock.
        $existing = DriveFile::withTrashed()
            ->where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->where('is_current_archive', true)
            ->first();

        if ($existing && ! ($this->replaceExisting ?? false)) {
            Log::info("AutoArchive: Document {$this->sourceModule} #{$this->sourceId} is already archived (DriveFile #{$existing->id}). Skipping.");
            return;
        }

        // 2. Validate source disk and file existence
        $srcDisk = Storage::disk($this->sourceDisk);
        if (! $srcDisk->exists($this->sourcePath)) {
            Log::warning("AutoArchive: Source file {$this->sourcePath} not found on disk {$this->sourceDisk}.");
            return;
        }

        $year = date('Y');
        $cleanModule = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $this->sourceModule);
        $filename = $this->targetName ?: basename($this->sourcePath);
        $cleanFilename = preg_replace('/[\r\n"\/\\\\:*?<>|]/', '_', $filename);

        // 3. Hitung SHA-256 dan ukuran byte sumber secara streaming sebelum unggah ke Drive
        [$contentSha256, $sourceByteCount] = $this->measureStreamDigest($srcDisk, $this->sourcePath);

        // 4. Tentukan sifat penguncian, unit pemilik, dan folder arsip lebih awal untuk idempotency & kunci non-overwrite
        $isOfficialArchive = in_array($this->sourceModule, DriveAccess::OFFICIAL_ARCHIVE_MODULES, true);
        $shouldLockArchive = $isOfficialArchive;
        if ($this->sourceModule === 'cuti' && ctype_digit($this->sourceId)) {
            $cutiRow = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
            if ($cutiRow && ! in_array(strtoupper((string) $cutiRow->status), ['DISETUJUI', 'APPROVED'], true)) {
                $shouldLockArchive = false;
            }
        }
        $effectiveLocked = ($existing && $existing->is_locked_archive) ? true : $shouldLockArchive;

        $resolvedUnitId = $this->unitId;
        if ($resolvedUnitId === null && $isOfficialArchive) {
            $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId($this->sourceModule, $this->sourceId, $this->userId);
        }
        if ($existing && $isOfficialArchive && $resolvedUnitId === null && $existing->archive_owner_office_id !== null) {
            $resolvedUnitId = (int) $existing->archive_owner_office_id;
        }

        $archiveFolder = ($isOfficialArchive && $resolvedUnitId !== null)
            ? DriveAccess::ensureArchiveFolder($resolvedUnitId, $this->sourceModule, $year)
            : null;

        // Idempotent no-op bila konten dan metadata arsip resmi terkunci tidak berubah sama sekali.
        $isOfficialRevisionReplacement = $existing !== null && $isOfficialArchive && $effectiveLocked;
        if (
            $isOfficialRevisionReplacement
            && ! $existing->trashed()
            && $contentSha256 !== null
            && $existing->content_sha256 === $contentSha256
            && $existing->name === $cleanFilename
            && (int) ($existing->unit_id ?? 0) === (int) ($resolvedUnitId ?? 0)
            && (int) ($existing->folder_id ?? 0) === (int) ($archiveFolder?->id ?? 0)
        ) {
            Log::info("AutoArchive: No-op revision for identical official archive {$this->sourceModule} #{$this->sourceId} (DriveFile #{$existing->id}).");
            return;
        }

        // 5. Susun key unik non-overwrite untuk revisi baru / draft replacement
        $shaTag = substr((string) ($contentSha256 ?: hash('sha256', $cleanFilename . microtime(true))), 0, 8);
        if ($existing === null) {
            $nextRevision = 1;
            $targetKey = "system_archive/{$year}/{$cleanModule}/{$this->sourceId}_{$cleanFilename}";
        } elseif ($isOfficialRevisionReplacement) {
            $maxRevision = (int) DriveFile::withTrashed()
                ->where('source_module', $this->sourceModule)
                ->where('source_id', $this->sourceId)
                ->max('archive_revision');
            $nextRevision = max(1, $maxRevision) + 1;
            $targetKey = "system_archive/{$year}/{$cleanModule}/{$this->sourceId}_rev{$nextRevision}_{$shaTag}_{$cleanFilename}";
        } else {
            $nextRevision = max(1, (int) ($existing->archive_revision ?? 1));
            $targetKey = "system_archive/{$year}/{$cleanModule}/{$this->sourceId}_draft_{$shaTag}_{$cleanFilename}";
        }

        $opManifestPath = $this->writeOperationManifest([
            'status' => 'staging',
            'source_module' => $this->sourceModule,
            'source_id' => $this->sourceId,
            'target_key' => $targetKey,
            'archive_revision' => $nextRevision,
            'expected_sha256' => $contentSha256,
            'expected_bytes' => $sourceByteCount,
            'previous_file_id' => $existing?->id,
            'created_at' => now()->toIso8601String(),
        ]);

        // 6. Stream copy ke disk 'drive' + verifikasi ukuran dan SHA-256 hasil tulis
        $destDisk = Storage::disk('drive');
        $sourceStream = $srcDisk->readStream($this->sourcePath);
        if (! $sourceStream) {
            $this->updateOperationManifest($opManifestPath, 'source_stream_failed');
            throw new \RuntimeException("AutoArchive: Failed to open readStream from {$this->sourcePath} on disk {$this->sourceDisk}.");
        }

        $writeSuccess = $destDisk->writeStream($targetKey, $sourceStream);
        if (is_resource($sourceStream)) {
            fclose($sourceStream);
        }
        if (! $writeSuccess) {
            $this->updateOperationManifest($opManifestPath, 'write_failed');
            throw new \RuntimeException("AutoArchive: Failed to writeStream to {$targetKey} on disk drive.");
        }

        [$writtenSha256, $writtenByteCount] = $this->measureStreamDigest($destDisk, $targetKey);
        if (
            $writtenByteCount !== $sourceByteCount
            || ($contentSha256 !== null && $writtenSha256 !== $contentSha256)
        ) {
            $this->safeDeleteDriveKey($destDisk, $targetKey, null);
            $this->updateOperationManifest($opManifestPath, 'checksum_mismatch');
            throw new \RuntimeException("AutoArchive: Verifikasi ukuran/SHA-256 objek {$targetKey} gagal.");
        }

        $sizeBytes = $writtenByteCount;
        $mimeType = 'application/pdf';
        try {
            $mimeType = $destDisk->mimeType($targetKey) ?: 'application/pdf';
        } catch (\Throwable) {
            // Fallback ke application/pdf
        }

        $attributes = [
            'unit_id' => $resolvedUnitId,
            'folder_id' => $archiveFolder?->id,
            'user_id' => $isOfficialArchive ? null : $this->userId,
            'name' => $cleanFilename,
            's3_key' => $targetKey,
            'size_bytes' => $sizeBytes,
            'mime_type' => $mimeType,
            'is_locked_archive' => $effectiveLocked,
            'archive_owner_office_id' => $isOfficialArchive ? $resolvedUnitId : null,
            'archive_review_status' => ($isOfficialArchive && $resolvedUnitId === null) ? 'MANUAL_REVIEW_REQUIRED' : null,
            'content_sha256' => $contentSha256,
        ];

        $oldDraftKey = ($existing && ! $isOfficialRevisionReplacement) ? $existing->s3_key : null;
        $createdRevisionFile = null;
        $reason = $this->replacementReason ?: 'official_archive_revision';

        try {
            if ($isOfficialRevisionReplacement && $existing) {
                DB::transaction(function () use (
                    $existing,
                    $attributes,
                    $nextRevision,
                    $reason,
                    &$createdRevisionFile
                ): void {
                    // Turunkan revisi sebelumnya ke historical locked archive terlebih dahulu agar partial unique index lolos.
                    DB::table('drive_files')
                        ->where('id', $existing->id)
                        ->update([
                            'is_current_archive' => false,
                            'is_locked_archive' => true,
                            'deleted_at' => null,
                            'superseded_at' => now(),
                            'replacement_reason' => $reason,
                            'updated_at' => now(),
                        ]);

                    $createdRevisionFile = DriveFile::create(array_merge([
                        'source_module' => $this->sourceModule,
                        'source_id' => $this->sourceId,
                        'archive_revision' => $nextRevision,
                        'is_current_archive' => true,
                        'superseded_at' => null,
                        'superseded_by_file_id' => null,
                        'replacement_reason' => $this->replacementReason,
                    ], $attributes));

                    DB::table('drive_files')
                        ->where('id', $existing->id)
                        ->update([
                            'superseded_by_file_id' => $createdRevisionFile->id,
                            'updated_at' => now(),
                        ]);
                });
            } elseif ($existing) {
                if ($existing->trashed()) {
                    $existing->restore();
                }
                $existing->update($attributes);
            } else {
                // Pembuatan baris pertama berjalan di luar DB::transaction agar listener/integrasi pasca-commit terjamin.
                DriveFile::create(array_merge([
                    'source_module' => $this->sourceModule,
                    'source_id' => $this->sourceId,
                    'archive_revision' => 1,
                    'is_current_archive' => true,
                ], $attributes));
            }
        } catch (\Throwable $e) {
            if (! $existing || $targetKey !== $existing->s3_key) {
                $this->safeDeleteDriveKey($destDisk, $targetKey, null);
            }
            $this->updateOperationManifest($opManifestPath, 'db_rolled_back');
            throw $e;
        }

        if ($opManifestPath && is_file($opManifestPath)) {
            @unlink($opManifestPath);
        }

        // Hapus objek draft lama HANYA setelah commit DB berhasil; arsip resmi historis tidak pernah dihapus.
        if ($oldDraftKey && $oldDraftKey !== $targetKey) {
            $this->safeDeleteDriveKey($destDisk, $oldDraftKey, 'replaced draft');
        }

        if ($isOfficialRevisionReplacement && $existing && $createdRevisionFile) {
            DriveAccess::recordAudit(null, null, 'drive.archive.revision_created', [
                'office_scope' => $resolvedUnitId,
                'source_module' => $this->sourceModule,
                'source_id' => $this->sourceId,
                'previous_file_id' => (int) $existing->id,
                'new_file_id' => (int) $createdRevisionFile->id,
                'archive_revision' => $nextRevision,
                'content_sha256' => $contentSha256,
                'replacement_reason' => $reason,
            ]);
        }

        Log::info("AutoArchive: Successfully archived {$this->sourceModule} #{$this->sourceId} (rev {$nextRevision}) to {$targetKey}.");
    }

    /**
     * @return array{0: ?string, 1: int}
     */
    private function measureStreamDigest(Filesystem $disk, string $path): array
    {
        $stream = $disk->readStream($path);
        if (! is_resource($stream)) {
            return [null, (int) ($disk->size($path) ?? 0)];
        }

        $ctx = hash_init('sha256');
        $bytes = 0;
        while (! feof($stream)) {
            $chunk = fread($stream, 65536);
            if ($chunk !== false && $chunk !== '') {
                hash_update($ctx, $chunk);
                $bytes += strlen($chunk);
            }
        }
        fclose($stream);

        return [hash_final($ctx), $bytes];
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function writeOperationManifest(array $payload): ?string
    {
        try {
            $dir = storage_path('app/archive-ops');
            if (! is_dir($dir) && ! @mkdir($dir, 0750, true) && ! is_dir($dir)) {
                return null;
            }
            $file = $dir . DIRECTORY_SEPARATOR . preg_replace('/[^a-zA-Z0-9_\-]/', '_', "{$this->sourceModule}_{$this->sourceId}") . '_' . Str::uuid() . '.json';
            $json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            @file_put_contents($file, $json . "\n", LOCK_EX);
            return $file;
        } catch (\Throwable) {
            return null;
        }
    }

    private function updateOperationManifest(?string $path, string $status): void
    {
        if (! $path || ! is_file($path)) {
            return;
        }
        try {
            $decoded = json_decode((string) @file_get_contents($path), true);
            if (is_array($decoded)) {
                $decoded['status'] = $status;
                $decoded['updated_at'] = now()->toIso8601String();
                @file_put_contents($path, json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
            }
        } catch (\Throwable) {
        }
    }

    private function safeDeleteDriveKey(Filesystem $disk, string $key, ?string $context): void
    {
        try {
            if ($disk->exists($key)) {
                $disk->delete($key);
            }
        } catch (\Throwable $e) {
            $suffix = $context ? " ({$context})" : '';
            Log::warning("AutoArchive: Failed to delete S3 key {$key}{$suffix}: {$e->getMessage()}");
        }
    }

    private function handleDelete(): void
    {
        $hasAnyLockedRevision = DriveFile::withTrashed()
            ->where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->where('is_locked_archive', true)
            ->exists();

        if ($hasAnyLockedRevision) {
            Log::info("AutoArchive: Retained locked official archive revisions for {$this->sourceModule} #{$this->sourceId}.");
            return;
        }

        $file = DriveFile::withTrashed()
            ->where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->where('is_current_archive', true)
            ->first();

        if (! $file) {
            return;
        }

        // Skip stale delete if the cuti row currently points to an active non-deleted scan or is DISETUJUI.
        if ($this->sourceModule === 'cuti' && ctype_digit($this->sourceId)) {
            $req = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
            if ($req && ($req->shouldRetainOfficialArchive() || (! $req->trashed() && ! empty($req->scan_surat_izin_path ?: $req->scan_surat_path)))) {
                return;
            }
        }

        $deletedKey = $file->s3_key;
        $file->forceDelete();

        if ($deletedKey) {
            $this->safeDeleteDriveKey(Storage::disk('drive'), $deletedKey, 'deleted draft');
        }
    }

    private function isStaleCutiArchive(): bool
    {
        if ($this->sourceModule !== 'cuti' || ! ctype_digit($this->sourceId)) {
            return false;
        }

        $req = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
        if (! $req) {
            return false;
        }

        return $req->trashed() || ($req->scan_surat_izin_path ?: $req->scan_surat_path) !== $this->sourcePath;
    }

    public function failed(\Throwable $exception): void
    {
        Log::error("AutoArchive failed permanently for {$this->sourceModule} #{$this->sourceId}: {$exception->getMessage()}");
    }
}
