<?php

namespace App\Jobs;

use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Archive\AssignmentDocumentValidator;
use App\Support\Archive\PendingArchiveStagingService;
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
use Illuminate\Support\Facades\Schema;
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
    public ?string $expectedSourceSha256;
    public ?int $sourceRevisionSeq;
    public bool $allowHistoricalPending;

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
        ?string $replacementReason = null,
        ?string $expectedSourceSha256 = null,
        ?int $sourceRevisionSeq = null,
        bool $allowHistoricalPending = false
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
        $this->expectedSourceSha256 = $expectedSourceSha256 ? strtolower(trim($expectedSourceSha256)) : null;
        $this->sourceRevisionSeq = $sourceRevisionSeq;
        $this->allowHistoricalPending = $allowHistoricalPending;
    }

    /**
     * Hitung SHA-256 streaming atas berkas pada disk tertentu tanpa memuat seluruh file ke memori.
     */
    public static function computeDiskFileSha256(string $diskName, string $path): ?string
    {
        if ($path === '') {
            return null;
        }
        try {
            $disk = Storage::disk($diskName);
            if (! $disk->exists($path)) {
                return null;
            }
            $stream = $disk->readStream($path);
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
        ?string $replacementReason = null,
        ?string $expectedSourceSha256 = null,
        ?int $sourceRevisionSeq = null,
        bool $allowHistoricalPending = false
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
            $replacementReason,
            $expectedSourceSha256,
            $sourceRevisionSeq,
            $allowHistoricalPending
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
                $job->replacementReason,
                $job->expectedSourceSha256,
                $job->sourceRevisionSeq,
                $job->allowHistoricalPending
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

    private function matchesArchivedSuratTugas(DriveFile $archive, ?DriveArchivePending $pending, ?string $digest): bool
    {
        $office = $pending
            ? $pending->owning_office_unit_id
            : ($this->unitId ?? DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $this->sourceId, $this->userId));
        $name = $this->targetName ?? $pending?->target_name ?? basename($this->sourcePath);
        $name = preg_replace('/[\r\n"\/\\\\:*?<>|]/', '_', $name);

        return ! $archive->trashed() && $archive->is_locked_archive && $archive->user_id === null
            && $archive->name === $name && $archive->unit_id === $office && $archive->archive_owner_office_id === $office
            && ($office !== null || $archive->archive_review_status === 'MANUAL_REVIEW_REQUIRED')
            && $digest !== null && $archive->content_sha256 === $digest
            && static::computeDiskFileSha256('drive', (string) $archive->s3_key) === $digest;
    }

    private function flagSuratTugasArchiveRecovery(?DriveArchivePending $pending): void
    {
        $pending?->update(['failure_reason' => 'st_archive_recovery_required']);
        Log::warning('Surat Tugas archive requires recovery.', [
            'letter_id' => $this->sourceId,
            'reason_code' => 'st_archive_recovery_required',
        ]);
    }

    private function handleArchive(): void
    {
        $pendingRecord = $this->findMatchingPendingRecord();

        if ($this->isStaleSourceArchive(null, $pendingRecord)) {
            $this->markPendingStale(null, $pendingRecord);
            Log::info("AutoArchive: Skipped stale archive for {$this->sourceModule} #{$this->sourceId}.");

            return;
        }

        // 1. Tentukan disk & path sumber (dukung fallback terverifikasi ke persistent local staging bila source asli sudah diganti)
        [$effectiveSrcDisk, $effectiveSourcePath, $usingStaging] = $this->resolveReadableSource($pendingRecord);
        $srcDisk = Storage::disk($effectiveSrcDisk);
        if ($effectiveSourcePath === '' || ! $srcDisk->exists($effectiveSourcePath)) {
            Log::warning("AutoArchive: Source file {$this->sourcePath} not found on disk {$this->sourceDisk}.");

            return;
        }

        // 2. Hitung SHA-256 & ukuran byte sumber secara streaming sebelum reservasi kuota atau menulis S3
        [$contentSha256, $sourceByteCount] = $this->measureStreamDigest($srcDisk, $effectiveSourcePath);

        // 3. Revalidasi freshness termasuk expectedSourceSha256 (mencegah job lama/out-of-order menang atas revisi baru)
        if ($this->isStaleSourceArchive($contentSha256, $pendingRecord)) {
            $this->markPendingStale($contentSha256, $pendingRecord);
            Log::info("AutoArchive: Skipped out-of-order/stale hash archive for {$this->sourceModule} #{$this->sourceId}.");

            return;
        }

        if ($this->sourceModule === 'surat_tugas') {
            $extension = pathinfo((string) ($pendingRecord?->source_path ?: $this->sourcePath), PATHINFO_EXTENSION);
            if ($contentSha256 === null
                || AssignmentDocumentValidator::validatedSha256($effectiveSrcDisk, $effectiveSourcePath, $extension) !== $contentSha256) {
                $this->flagSuratTugasArchiveRecovery($pendingRecord);

                return;
            }
        }

        $effectiveSeq = $this->sourceRevisionSeq ?? ($pendingRecord?->source_revision_seq ? (int) $pendingRecord->source_revision_seq : null);

        // 4. Cek existing current archive & idempotensi berbasis (source_revision_seq, SHA-256)
        $existing = DriveFile::withTrashed()
            ->where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->where('is_current_archive', true)
            ->first();

        $isOutOfOrderHistorical = false;
        if ($existing && $effectiveSeq !== null) {
            if ($existing->source_revision_seq !== null && $effectiveSeq === (int) $existing->source_revision_seq) {
                if ($this->sourceModule === 'surat_tugas' && ! $this->matchesArchivedSuratTugas($existing, $pendingRecord, $contentSha256)) {
                    $this->flagSuratTugasArchiveRecovery($pendingRecord);

                    return;
                }
                foreach ($this->resolvePendingArchiveRecord($contentSha256, (int) $existing->id, $effectiveSeq) as $rp) {
                    PendingArchiveStagingService::cleanupResolvedStaging($rp);
                }
                Log::info("AutoArchive: Duplicate delivery for {$this->sourceModule} #{$this->sourceId} seq {$effectiveSeq} (DriveFile #{$existing->id}). Skipping.");

                return;
            }
            if ($existing->source_revision_seq !== null && $effectiveSeq < (int) $existing->source_revision_seq) {
                $alreadyHistorical = DriveFile::withTrashed()
                    ->where('source_module', $this->sourceModule)
                    ->where('source_id', $this->sourceId)
                    ->where('source_revision_seq', $effectiveSeq)
                    ->first();
                if ($alreadyHistorical) {
                    if ($this->sourceModule === 'surat_tugas' && ! $this->matchesArchivedSuratTugas($alreadyHistorical, $pendingRecord, $contentSha256)) {
                        $this->flagSuratTugasArchiveRecovery($pendingRecord);

                        return;
                    }
                    foreach ($this->resolvePendingArchiveRecord($contentSha256, (int) $alreadyHistorical->id, $effectiveSeq) as $rp) {
                        PendingArchiveStagingService::cleanupResolvedStaging($rp);
                    }
                    Log::info("AutoArchive: Historical seq {$effectiveSeq} for {$this->sourceModule} #{$this->sourceId} already archived. Skipping.");

                    return;
                }
                $isOutOfOrderHistorical = true;
            }
        }

        if ($existing && ! ($this->replaceExisting ?? false) && ! $isOutOfOrderHistorical && $effectiveSeq === null) {
            if ($contentSha256 !== null && $existing->content_sha256 === $contentSha256) {
                foreach ($this->resolvePendingArchiveRecord($contentSha256, (int) $existing->id, $effectiveSeq) as $rp) {
                    PendingArchiveStagingService::cleanupResolvedStaging($rp);
                }
            }
            Log::info("AutoArchive: Document {$this->sourceModule} #{$this->sourceId} is already archived (DriveFile #{$existing->id}). Skipping.");

            return;
        }

        $year = date('Y');
        $cleanModule = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $this->sourceModule);
        $filename = $this->targetName ?: basename($this->sourcePath ?: $effectiveSourcePath);
        $cleanFilename = preg_replace('/[\r\n"\/\\\\:*?<>|]/', '_', $filename);

        $isOfficialArchive = in_array($this->sourceModule, DriveAccess::OFFICIAL_ARCHIVE_MODULES, true);
        $shouldLockArchive = $isOfficialArchive;
        if ($this->sourceModule === 'cuti' && ctype_digit($this->sourceId)) {
            $cutiRow = EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
            if ($cutiRow && ! in_array(strtoupper((string) $cutiRow->status), ['DISETUJUI', 'APPROVED'], true)) {
                $shouldLockArchive = false;
            }
        }
        $effectiveLocked = ($existing && $existing->is_locked_archive) ? true : $shouldLockArchive;

        $resolvedUnitId = $this->unitId ?? $pendingRecord?->owning_office_unit_id ?? $pendingRecord?->unit_id;
        if ($resolvedUnitId === null && $isOfficialArchive) {
            $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId($this->sourceModule, $this->sourceId, $this->userId);
        }
        if ($existing && $isOfficialArchive && $resolvedUnitId === null && $existing->archive_owner_office_id !== null) {
            $resolvedUnitId = (int) $existing->archive_owner_office_id;
        }

        $archiveFolder = ($isOfficialArchive && $resolvedUnitId !== null)
            ? DriveAccess::ensureArchiveFolder($resolvedUnitId, $this->sourceModule, $year)
            : null;

        // Idempotent no-op bila konten dan metadata sama HANYA jika tidak ada source_revision_seq lebih baru.
        $isNewerSeqThanExisting = $existing !== null
            && $effectiveSeq !== null
            && $effectiveSeq > (int) ($existing->source_revision_seq ?? $existing->archive_revision);

        $isOfficialRevisionReplacement = $existing !== null && $isOfficialArchive && ($effectiveLocked || $isOutOfOrderHistorical);
        if (
            $isOfficialRevisionReplacement
            && ! $isOutOfOrderHistorical
            && ! $isNewerSeqThanExisting
            && ! $existing->trashed()
            && $contentSha256 !== null
            && $existing->content_sha256 === $contentSha256
            && $existing->name === $cleanFilename
            && (int) ($existing->unit_id ?? 0) === (int) ($resolvedUnitId ?? 0)
            && (int) ($existing->folder_id ?? 0) === (int) ($archiveFolder?->id ?? 0)
            && ($this->sourceModule !== 'surat_tugas' || $this->matchesArchivedSuratTugas($existing, $pendingRecord, $contentSha256))
        ) {
            foreach ($this->resolvePendingArchiveRecord($contentSha256, (int) $existing->id, $effectiveSeq) as $rp) {
                PendingArchiveStagingService::cleanupResolvedStaging($rp);
            }
            Log::info("AutoArchive: No-op revision for identical official archive {$this->sourceModule} #{$this->sourceId} (DriveFile #{$existing->id}).");

            return;
        }

        // 5. Susun key unik non-overwrite untuk revisi baru / out-of-order / draft replacement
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

        // 6. Reservasi kuota atomik jangka pendek (Opsi 1 fail-closed & retriable tanpa menahan lock DB saat stream S3 / file copy)
        $systemReservationId = null;
        $quotaPendingMeta = null;

        if ($resolvedUnitId !== null && Schema::hasTable('drive_uploads') && Schema::hasColumn('drive_uploads', 'reservation_type')) {
            $reservationResult = DB::transaction(function () use (
                $resolvedUnitId,
                $archiveFolder,
                $cleanFilename,
                $targetKey,
                $sourceByteCount
            ): array {
                [$used, $reserved, $quota] = DriveAccess::resolveUnitQuotaState($resolvedUnitId, lockForUpdate: true);
                if (! DriveUnit::whereKey($resolvedUnitId)->exists()) {
                    return ['status' => 'no_unit'];
                }

                if ($quota >= 0 && ($used + $reserved + $sourceByteCount) > $quota) {
                    return [
                        'status' => 'pending_quota',
                        'used' => $used,
                        'reserved' => $reserved,
                        'quota' => $quota,
                    ];
                }

                $reservationId = Str::uuid()->toString();
                DriveUpload::create([
                    'id' => $reservationId,
                    'user_id' => null,
                    'reservation_type' => DriveUpload::TYPE_SYSTEM_ARCHIVE,
                    'unit_id' => $resolvedUnitId,
                    'folder_id' => $archiveFolder?->id,
                    'filename' => $cleanFilename,
                    's3_key' => $targetKey,
                    'staging_s3_key' => $targetKey,
                    'total_size_bytes' => $sourceByteCount,
                    'parts_count' => 1,
                    'status' => 'initiated',
                    'expires_at' => now()->addMinutes(15),
                ]);

                return [
                    'status' => 'reserved',
                    'reservation_id' => $reservationId,
                ];
            });

            if (($reservationResult['status'] ?? '') === 'pending_quota') {
                $quotaPendingMeta = $reservationResult;
            } elseif (($reservationResult['status'] ?? '') === 'reserved') {
                $systemReservationId = (string) $reservationResult['reservation_id'];
            }
        }

        if ($quotaPendingMeta !== null) {
            $this->persistPendingQuotaWithStaging(
                (int) $resolvedUnitId,
                $cleanFilename,
                $contentSha256,
                $sourceByteCount,
                $effectiveSeq,
                $effectiveSrcDisk,
                $effectiveSourcePath,
                $pendingRecord
            );
            DriveAccess::recordAudit(null, null, 'drive.archive.pending_quota', [
                'office_scope' => $resolvedUnitId,
                'source_module' => $this->sourceModule,
                'status' => DriveArchivePending::STATUS_PENDING_QUOTA,
                'required_bytes' => $sourceByteCount,
                'used_bytes' => (int) ($quotaPendingMeta['used'] ?? 0),
                'reserved_bytes' => (int) ($quotaPendingMeta['reserved'] ?? 0),
                'quota_bytes' => (int) ($quotaPendingMeta['quota'] ?? 0),
            ]);
            Log::warning("AutoArchive: Kuota unit #{$resolvedUnitId} penuh untuk {$this->sourceModule} #{$this->sourceId} ({$sourceByteCount} B); dicatat sebagai ARCHIVE_PENDING_QUOTA.");

            return;
        }

        $opManifestPath = $this->writeOperationManifest([
            'status' => 'staging',
            'source_module' => $this->sourceModule,
            'source_id' => $this->sourceId,
            'source_revision_seq' => $effectiveSeq,
            'target_key' => $targetKey,
            'reservation_id' => $systemReservationId,
            'archive_revision' => $nextRevision,
            'expected_sha256' => $contentSha256,
            'expected_bytes' => $sourceByteCount,
            'previous_file_id' => $existing?->id,
            'created_at' => now()->toIso8601String(),
        ]);

        // 7. Stream copy ke disk 'drive' + verifikasi ukuran dan SHA-256 hasil tulis (di luar DB lock)
        $destDisk = Storage::disk('drive');
        try {
            $sourceStream = $srcDisk->readStream($effectiveSourcePath);
            if (! $sourceStream) {
                $this->updateOperationManifest($opManifestPath, 'source_stream_failed');
                throw new \RuntimeException("AutoArchive: Failed to open readStream from {$effectiveSourcePath} on disk {$effectiveSrcDisk}.");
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
        } catch (\Throwable $e) {
            $this->abortSystemReservation($systemReservationId);
            throw $e;
        }

        // 8. Revalidasi freshness sebelum commit finalisasi DB (menjaga race ketika sumber berubah saat stream S3)
        if ($this->isStaleSourceArchive($contentSha256, $pendingRecord)) {
            $this->safeDeleteDriveKey($destDisk, $targetKey, 'stale pre-commit');
            $this->abortSystemReservation($systemReservationId);
            $this->markPendingStale($contentSha256, $pendingRecord);
            if ($opManifestPath && is_file($opManifestPath)) {
                @unlink($opManifestPath);
            }
            Log::info("AutoArchive: Aborted pre-commit due to stale source {$this->sourceModule} #{$this->sourceId}.");

            return;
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
        if (Schema::hasColumn('drive_files', 'source_revision_seq')) {
            $attributes['source_revision_seq'] = $effectiveSeq;
        }

        $oldDraftKey = ($existing && ! $isOfficialRevisionReplacement) ? $existing->s3_key : null;
        $createdRevisionFile = null;
        $savedFileId = null;
        $resolvedPendingModels = [];
        $reason = $this->replacementReason ?: 'official_archive_revision';
        $reservationFailedPendingQuota = false;

        $commitMetadata = function () use (
            $existing,
            $isOfficialRevisionReplacement,
            $isOutOfOrderHistorical,
            $attributes,
            $nextRevision,
            $reason,
            $resolvedUnitId,
            $sizeBytes,
            $systemReservationId,
            $contentSha256,
            $effectiveSeq,
            &$createdRevisionFile,
            &$savedFileId,
            &$resolvedPendingModels,
            &$reservationFailedPendingQuota
        ): void {
            if ($resolvedUnitId !== null && $systemReservationId !== null) {
                DriveUnit::whereKey($resolvedUnitId)->lockForUpdate()->first();
                $activeRes = DriveUpload::where('id', $systemReservationId)
                    ->whereIn('status', ['initiated', 'completing'])
                    ->exists();
                if (! $activeRes) {
                    [$used, $reserved, $quota] = DriveAccess::resolveUnitQuotaState($resolvedUnitId, false);
                    if ($quota >= 0 && ($used + $reserved + $sizeBytes) > $quota) {
                        $reservationFailedPendingQuota = true;

                        return;
                    }
                }
            }

            if ($isOutOfOrderHistorical && $existing) {
                // Out-of-order historical pending revision: arsipkan tanpa menggeser current archive yang lebih baru.
                $createdRevisionFile = DriveFile::create(array_merge([
                    'source_module' => $this->sourceModule,
                    'source_id' => $this->sourceId,
                    'archive_revision' => $nextRevision,
                    'is_current_archive' => false,
                    'is_locked_archive' => true,
                    'superseded_at' => now(),
                    'superseded_by_file_id' => $existing->id,
                    'replacement_reason' => $reason,
                ], $attributes, ['is_locked_archive' => true]));
                $savedFileId = (int) $createdRevisionFile->id;
            } elseif ($isOfficialRevisionReplacement && $existing) {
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
                $savedFileId = (int) $createdRevisionFile->id;
            } elseif ($existing) {
                if ($existing->trashed()) {
                    $existing->restore();
                }
                $existing->update($attributes);
                $savedFileId = (int) $existing->id;
            } else {
                $created = DriveFile::create(array_merge([
                    'source_module' => $this->sourceModule,
                    'source_id' => $this->sourceId,
                    'archive_revision' => 1,
                    'is_current_archive' => true,
                ], $attributes));
                $savedFileId = (int) $created->id;
            }

            $this->completeSystemReservation($systemReservationId);
            $resolvedPendingModels = $this->resolvePendingArchiveRecord($contentSha256, $savedFileId, $effectiveSeq);
        };

        $needsTransaction = ($isOfficialRevisionReplacement && $existing !== null) || ($resolvedUnitId !== null && $systemReservationId !== null);

        try {
            if ($needsTransaction) {
                DB::transaction($commitMetadata);
            } else {
                $commitMetadata();
            }
        } catch (\Throwable $e) {
            if (! $existing || $targetKey !== $existing->s3_key) {
                $this->safeDeleteDriveKey($destDisk, $targetKey, null);
            }
            $this->abortSystemReservation($systemReservationId);
            $this->updateOperationManifest($opManifestPath, 'db_rolled_back');
            throw $e;
        }

        if ($reservationFailedPendingQuota) {
            if (! $existing || $targetKey !== $existing->s3_key) {
                $this->safeDeleteDriveKey($destDisk, $targetKey, 'expired reservation over quota');
            }
            $this->abortSystemReservation($systemReservationId);
            if ($resolvedUnitId !== null) {
                $this->persistPendingQuotaWithStaging(
                    (int) $resolvedUnitId,
                    $cleanFilename,
                    $contentSha256,
                    $sizeBytes,
                    $effectiveSeq,
                    $effectiveSrcDisk,
                    $effectiveSourcePath,
                    $pendingRecord
                );
            }
            if ($opManifestPath && is_file($opManifestPath)) {
                @unlink($opManifestPath);
            }
            Log::warning("AutoArchive: Reservasi sistem {$systemReservationId} berakhir sebelum commit untuk {$this->sourceModule} #{$this->sourceId}; dicatat sebagai ARCHIVE_PENDING_QUOTA.");

            return;
        }

        if ($opManifestPath && is_file($opManifestPath)) {
            @unlink($opManifestPath);
        }

        // Bersihkan staging lokal HANYA setelah DriveFile & objek S3 berhasil di-commit
        foreach ($resolvedPendingModels as $resolvedPending) {
            PendingArchiveStagingService::cleanupResolvedStaging($resolvedPending);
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

    private function findMatchingPendingRecord(): ?DriveArchivePending
    {
        if (! Schema::hasTable('drive_archive_pending')) {
            return null;
        }

        $query = DriveArchivePending::where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES);

        if ($this->sourceRevisionSeq !== null && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')) {
            return (clone $query)->where('source_revision_seq', $this->sourceRevisionSeq)->first();
        }

        if ($this->expectedSourceSha256 !== null) {
            $bySha = (clone $query)->where('expected_source_sha256', $this->expectedSourceSha256)->orderBy('source_revision_seq')->first();
            if ($bySha) {
                return $bySha;
            }
        }

        return $this->sourcePath !== ''
            ? (clone $query)->where('source_path', $this->sourcePath)->orderBy('source_revision_seq')->first()
            : null;
    }

    /**
     * @return array{0: string, 1: string, 2: bool}
     */
    private function resolveReadableSource(?DriveArchivePending $pendingRecord): array
    {
        if ($pendingRecord && ! empty($pendingRecord->staging_path)) {
            $stagingPath = (string) $pendingRecord->staging_path;
            $stagingDisk = Storage::disk('local');
            $preferStaging = $this->sourcePath === ''
                || ! Storage::disk($this->sourceDisk)->exists($this->sourcePath);

            if (! $preferStaging && $this->expectedSourceSha256 !== null) {
                $liveSha = static::computeDiskFileSha256($this->sourceDisk, $this->sourcePath);
                if ($liveSha === null || ! hash_equals($this->expectedSourceSha256, $liveSha)) {
                    $preferStaging = true;
                }
            }

            if ($preferStaging && $stagingDisk->exists($stagingPath)) {
                $stagingSha = static::computeDiskFileSha256('local', $stagingPath);
                if (
                    $stagingSha !== null
                    && (empty($pendingRecord->staging_sha256) || hash_equals(strtolower((string) $pendingRecord->staging_sha256), $stagingSha))
                ) {
                    return ['local', $stagingPath, true];
                }
            }
        }

        return [$this->sourceDisk, $this->sourcePath, false];
    }

    private function persistPendingQuotaWithStaging(
        int $unitId,
        string $targetName,
        ?string $sha256,
        int $requiredBytes,
        ?int $effectiveSeq,
        string $srcDisk,
        string $srcPath,
        ?DriveArchivePending $existingPending
    ): void {
        if (! Schema::hasTable('drive_archive_pending')) {
            return;
        }

        $seq = $effectiveSeq ?? ($existingPending?->source_revision_seq ? (int) $existingPending->source_revision_seq : null);
        if ($seq === null) {
            $seq = PendingArchiveStagingService::allocateSourceRevisionSeq($this->sourceModule, $this->sourceId);
        }

        $isLatest = $existingPending ? (bool) $existingPending->is_latest_source_revision : true;

        if (Schema::hasTable('drive_archive_staging_reservations') && $srcPath !== '' && Storage::disk($srcDisk)->exists($srcPath)) {
            try {
                PendingArchiveStagingService::stagePendingRevision(
                    $this->sourceModule,
                    $this->sourceId,
                    $seq,
                    $srcDisk,
                    $srcPath,
                    $targetName,
                    $unitId,
                    $isLatest,
                    'quota_exceeded',
                    $requiredBytes,
                    validatedSha256: $this->sourceModule === 'surat_tugas' ? $sha256 : null,
                );

                return;
            } catch (\Throwable $e) {
                Log::warning("AutoArchive: Staging gagal untuk {$this->sourceModule} #{$this->sourceId} rev {$seq}: {$e->getMessage()}");
            }
        }

        $this->upsertPendingQuotaRecord($unitId, $targetName, $sha256, $requiredBytes, $seq, $isLatest);
    }

    private function upsertPendingQuotaRecord(
        int $unitId,
        string $targetName,
        ?string $sha256,
        int $requiredBytes,
        int $revisionSeq = 1,
        bool $isLatest = true
    ): void {
        if (! Schema::hasTable('drive_archive_pending')) {
            return;
        }

        $hasSeqColumn = Schema::hasColumn('drive_archive_pending', 'source_revision_seq');
        $query = DriveArchivePending::where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId);
        if ($hasSeqColumn) {
            $query->where('source_revision_seq', $revisionSeq);
        }
        $pending = $query->lockForUpdate()->first();

        if ($hasSeqColumn && $isLatest) {
            DriveArchivePending::where('source_module', $this->sourceModule)
                ->where('source_id', $this->sourceId)
                ->where('source_revision_seq', '<', $revisionSeq)
                ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                ->update([
                    'is_latest_source_revision' => false,
                    'superseded_at' => DB::raw('COALESCE(superseded_at, CURRENT_TIMESTAMP)'),
                    'updated_at' => now(),
                ]);
        }

        $payload = [
            'unit_id' => $unitId,
            'source_disk' => $this->sourceDisk,
            'source_path' => $this->sourcePath,
            'target_name' => $targetName,
            'expected_source_sha256' => $sha256,
            'required_bytes' => max(0, $requiredBytes),
            'status' => DriveArchivePending::STATUS_PENDING_QUOTA,
            'failure_reason' => 'quota_exceeded',
            'last_attempted_at' => now(),
            'resolved_at' => null,
        ];
        if ($hasSeqColumn) {
            $payload['source_revision_seq'] = $revisionSeq;
            $payload['is_latest_source_revision'] = $isLatest;
            $payload['owning_office_unit_id'] = $unitId;
        }

        if ($pending) {
            $pending->update(array_merge($payload, [
                'attempts' => ((int) $pending->attempts) + 1,
            ]));
        } else {
            DriveArchivePending::create(array_merge($payload, [
                'source_module' => $this->sourceModule,
                'source_id' => $this->sourceId,
                'attempts' => 1,
            ]));
        }
    }

    /**
     * @return list<DriveArchivePending>
     */
    private function resolvePendingArchiveRecord(?string $sha256 = null, ?int $archivedFileId = null, ?int $revisionSeq = null): array
    {
        if (! Schema::hasTable('drive_archive_pending')) {
            return [];
        }

        $query = DriveArchivePending::where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES);

        if ($revisionSeq !== null && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')) {
            $query->where('source_revision_seq', $revisionSeq);
        } elseif ($sha256 !== null) {
            $query->where(function ($q2) use ($sha256): void {
                $q2->whereNull('expected_source_sha256')
                    ->orWhere('expected_source_sha256', $sha256);
            });
        }

        $rows = $query->get();
        if ($rows->isEmpty()) {
            return [];
        }

        $updatePayload = [
            'status' => DriveArchivePending::STATUS_RESOLVED,
            'failure_reason' => null,
            'resolved_at' => now(),
            'updated_at' => now(),
        ];
        if ($archivedFileId !== null && Schema::hasColumn('drive_archive_pending', 'archived_drive_file_id')) {
            $updatePayload['archived_drive_file_id'] = $archivedFileId;
        }

        DriveArchivePending::whereIn('id', $rows->pluck('id')->all())->update($updatePayload);

        return $rows->all();
    }

    private function markPendingStale(?string $actualSha256 = null, ?DriveArchivePending $pendingRecord = null): void
    {
        if (! Schema::hasTable('drive_archive_pending')) {
            return;
        }

        $query = DriveArchivePending::where('source_module', $this->sourceModule)
            ->where('source_id', $this->sourceId)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES);

        if ($pendingRecord) {
            $query->where('id', $pendingRecord->id);
        } elseif ($this->sourceRevisionSeq !== null && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')) {
            $query->where('source_revision_seq', $this->sourceRevisionSeq);
        } else {
            $matchSha = $this->expectedSourceSha256 ?: $actualSha256;
            if ($matchSha !== null) {
                $query->where('expected_source_sha256', $matchSha);
            } else {
                $query->where('source_path', $this->sourcePath);
            }
        }

        $rows = $query->get();
        if ($rows->isEmpty()) {
            return;
        }

        DriveArchivePending::whereIn('id', $rows->pluck('id')->all())->update([
            'status' => DriveArchivePending::STATUS_SUPERSEDED,
            'failure_reason' => 'stale_source_superseded',
            'updated_at' => now(),
        ]);

        foreach ($rows as $row) {
            PendingArchiveStagingService::cleanupResolvedStaging($row);
        }
    }

    private function completeSystemReservation(?string $reservationId): void
    {
        if ($reservationId === null || $reservationId === '') {
            return;
        }
        DriveUpload::where('id', $reservationId)->update([
            'status' => 'completed',
            'updated_at' => now(),
        ]);
    }

    private function abortSystemReservation(?string $reservationId): void
    {
        if ($reservationId === null || $reservationId === '') {
            return;
        }
        try {
            DriveUpload::where('id', $reservationId)
                ->whereIn('status', ['initiated', 'completing'])
                ->update([
                    'status' => 'aborted',
                    'updated_at' => now(),
                ]);
        } catch (\Throwable $e) {
            Log::warning("AutoArchive: Failed to abort system reservation {$reservationId}: {$e->getMessage()}");
        }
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
            $dir = PendingArchiveStagingService::operationManifestDir();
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
            $req = EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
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

    private function isStaleSourceArchive(?string $actualSha256 = null, ?DriveArchivePending $pendingRecord = null): bool
    {
        if ($this->expectedSourceSha256 !== null && $actualSha256 !== null && ! hash_equals($this->expectedSourceSha256, strtolower($actualSha256))) {
            return true;
        }

        $hasProtectedStaging = $pendingRecord !== null
            && ! empty($pendingRecord->staging_path)
            && Storage::disk('local')->exists((string) $pendingRecord->staging_path);
        $allowProtectedHistorical = $hasProtectedStaging || $this->allowHistoricalPending;

        if ($this->sourceModule === 'cuti' && ctype_digit($this->sourceId)) {
            $req = EmployeeLeaveRequest::withTrashed()->find((int) $this->sourceId);
            if (! $req) {
                if ($hasProtectedStaging && ($pendingRecord->owning_office_unit_id !== null || $pendingRecord->unit_id !== null)) {
                    return false;
                }

                return $this->expectedSourceSha256 !== null;
            }
            if ($req->trashed()) {
                return ! ($allowProtectedHistorical && $req->shouldRetainOfficialArchive());
            }
            $cancelled = in_array(strtoupper((string) $req->status), ['DIBATALKAN', 'DITOLAK', 'CANCELLED', 'REJECTED'], true);
            if ($cancelled && ! $req->hasLockedOfficialArchive() && ! $allowProtectedHistorical) {
                return true;
            }

            if ($allowProtectedHistorical) {
                return false;
            }

            return ($req->scan_surat_izin_path ?: $req->scan_surat_path) !== $this->sourcePath;
        }

        if ($this->sourceModule === 'surat_tugas') {
            $letter = AssignmentLetter::withTrashed()->find($this->sourceId);
            if (! $letter) {
                if ($hasProtectedStaging && ($pendingRecord->owning_office_unit_id !== null || $pendingRecord->unit_id !== null)) {
                    return false;
                }

                return $this->expectedSourceSha256 !== null;
            }
            $isOfficialStatus = in_array(strtolower((string) $letter->status), AssignmentLetter::OFFICIAL_STATUSES, true);
            $hasLockedArchive = DriveFile::withTrashed()
                ->where('source_module', 'surat_tugas')
                ->where('source_id', $this->sourceId)
                ->where('is_locked_archive', true)
                ->exists();

            if ($letter->trashed()) {
                return ! ($allowProtectedHistorical && ($isOfficialStatus || $hasLockedArchive));
            }
            if (! $isOfficialStatus && ! $hasLockedArchive) {
                return true;
            }

            if ($allowProtectedHistorical) {
                return false;
            }

            return $letter->file_surat_path !== $this->sourcePath;
        }

        return false;
    }

    public function failed(\Throwable $exception): void
    {
        Log::error("AutoArchive failed permanently for {$this->sourceModule} #{$this->sourceId}: {$exception->getMessage()}");
    }
}
