<?php

namespace App\Support\Archive;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class PendingArchiveStagingService
{
    public const DEFAULT_PER_FILE_MAX_BYTES = 26214400; // 25 MiB
    public const DEFAULT_AGGREGATE_MAX_BYTES = 536870912; // 512 MiB
    public const STAGING_PREFIX = 'archive-pending';

    public static function retryPendingDeliveries(): void
    {
        if (DrRecoveryGate::isLocked() || ! Schema::hasTable('drive_archive_pending')) {
            return;
        }

        $readyBefore = now()->subMinutes(5);
        $ready = DriveArchivePending::where('status', DriveArchivePending::STATUS_PENDING_DELIVERY)
            ->where('source_module', 'surat_tugas')
            ->whereNotNull('staging_path')
            ->whereNotNull('expected_source_sha256')
            ->where('last_attempted_at', '<=', $readyBefore)
            ->where('failure_reason', '!=', 'st_archive_recovery_required');
        foreach ((clone $ready)->orderBy('last_attempted_at')->orderBy('id')->limit(10)->get() as $pending) {
            if ((clone $ready)->whereKey($pending->id)->update(['last_attempted_at' => now()]) !== 1) {
                continue;
            }
            ArchiveOfficialDocument::dispatchBestEffort(
                $pending->source_module, $pending->source_id, $pending->source_disk, $pending->source_path,
                $pending->target_name, $pending->owning_office_unit_id, replaceExisting: true,
                expectedSourceSha256: $pending->expected_source_sha256, sourceRevisionSeq: $pending->source_revision_seq,
            );
        }
    }

    public static function perFileMaxBytes(): int
    {
        $runtime = $_ENV['DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES']
            ?? $_SERVER['DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES']
            ?? getenv('DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES');
        if ($runtime !== false && $runtime !== null && $runtime !== '') {
            return max(1, (int) $runtime);
        }

        return max(1, (int) config('filesystems.drive_archive_staging_per_file_max_bytes', self::DEFAULT_PER_FILE_MAX_BYTES));
    }

    public static function aggregateMaxBytes(): int
    {
        $runtime = $_ENV['DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES']
            ?? $_SERVER['DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES']
            ?? getenv('DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES');
        if ($runtime !== false && $runtime !== null && $runtime !== '') {
            return max(1, (int) $runtime);
        }

        return max(1, (int) config('filesystems.drive_archive_staging_aggregate_max_bytes', self::DEFAULT_AGGREGATE_MAX_BYTES));
    }

    public static function currentSourceRevisionSeq(string $module, string|int $sourceId): int
    {
        $sid = (string) $sourceId;
        $counterSeq = Schema::hasTable('drive_archive_revision_counters')
            ? (int) (DB::table('drive_archive_revision_counters')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->value('last_revision_seq') ?? 0)
            : 0;

        $pendingMax = Schema::hasTable('drive_archive_pending') && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')
            ? (int) (DB::table('drive_archive_pending')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->max('source_revision_seq') ?? 0)
            : 0;

        $fileMax = Schema::hasTable('drive_files') && Schema::hasColumn('drive_files', 'source_revision_seq')
            ? (int) (DB::table('drive_files')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->max('source_revision_seq') ?? 0)
            : 0;

        $archiveRevMax = Schema::hasTable('drive_files')
            ? (int) (DB::table('drive_files')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->max('archive_revision') ?? 0)
            : 0;

        return max($counterSeq, $pendingMax, $fileMax, $archiveRevMax);
    }

    public static function allocateSourceRevisionSeq(string $module, string|int $sourceId): int
    {
        $sid = (string) $sourceId;
        if (! Schema::hasTable('drive_archive_revision_counters')) {
            return static::currentSourceRevisionSeq($module, $sid) + 1;
        }

        $allocate = static function () use ($module, $sid): int {
            $baseline = max(
                Schema::hasTable('drive_archive_pending') && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')
                    ? (int) (DB::table('drive_archive_pending')
                        ->where('source_module', $module)
                        ->where('source_id', $sid)
                        ->max('source_revision_seq') ?? 0)
                    : 0,
                Schema::hasTable('drive_files')
                    ? (int) (DB::table('drive_files')
                        ->where('source_module', $module)
                        ->where('source_id', $sid)
                        ->max(DB::raw('COALESCE(source_revision_seq, archive_revision)')) ?? 0)
                    : 0
            );

            $now = now();
            if (DB::getDriverName() === 'pgsql') {
                DB::statement(
                    'INSERT INTO drive_archive_revision_counters (source_module, source_id, last_revision_seq, created_at, updated_at) '
                    . 'VALUES (?, ?, ?, ?, ?) ON CONFLICT (source_module, source_id) DO NOTHING',
                    [$module, $sid, $baseline, $now, $now]
                );
            } else {
                DB::table('drive_archive_revision_counters')->insertOrIgnore([
                    'source_module' => $module,
                    'source_id' => $sid,
                    'last_revision_seq' => $baseline,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            $row = DB::table('drive_archive_revision_counters')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->lockForUpdate()
                ->first();

            $current = max($baseline, (int) ($row?->last_revision_seq ?? 0));
            $next = $current + 1;

            DB::table('drive_archive_revision_counters')
                ->where('source_module', $module)
                ->where('source_id', $sid)
                ->update([
                    'last_revision_seq' => $next,
                    'updated_at' => $now,
                ]);

            return $next;
        };

        return DB::transactionLevel() > 0 ? $allocate() : DB::transaction($allocate);
    }

    /**
     * @return array{sha256: string, size_bytes: int}
     */
    public static function measureLocalFile(string $diskName, string $path): array
    {
        if ($path === '') {
            throw new \RuntimeException('Path berkas arsip sumber kosong.');
        }
        $disk = Storage::disk($diskName);
        if (! $disk->exists($path)) {
            throw new \RuntimeException("Berkas arsip sumber tidak ditemukan pada disk {$diskName}: {$path}");
        }
        $stream = $disk->readStream($path);
        if (! is_resource($stream)) {
            throw new \RuntimeException("Gagal membaca stream berkas sumber {$path} pada disk {$diskName}.");
        }

        $ctx = hash_init('sha256');
        $bytes = 0;
        try {
            while (! feof($stream)) {
                $chunk = fread($stream, 65536);
                if ($chunk !== false && $chunk !== '') {
                    hash_update($ctx, $chunk);
                    $bytes += strlen($chunk);
                }
            }
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        return [
            'sha256' => hash_final($ctx),
            'size_bytes' => $bytes,
        ];
    }

    /**
     * Stage salinan persisten berkas sumber di bawah batasan kapasitas atomik (tanpa menahan lock DB selama I/O file).
     */
    public static function stagePendingRevision(
        string $module,
        string|int $sourceId,
        int $revisionSeq,
        string $sourceDisk,
        string $sourcePath,
        ?string $targetName,
        ?int $owningOfficeUnitId,
        bool $isLatestSourceRevision,
        string $failureReason = 'quota_exceeded',
        ?int $requiredBytes = null,
        string $pendingStatus = DriveArchivePending::STATUS_PENDING_QUOTA,
        ?string $validatedSha256 = null
    ): DriveArchivePending {
        if (! in_array($pendingStatus, DriveArchivePending::RECOVERABLE_STATUSES, true)) {
            throw new \InvalidArgumentException('Invalid archive staging status.');
        }

        $sid = (string) $sourceId;
        $measured = static::measureLocalFile($sourceDisk, $sourcePath);
        $sourceSha = $measured['sha256'];
        $sourceBytes = $measured['size_bytes'];
        if ($validatedSha256 !== null && ! hash_equals($validatedSha256, $sourceSha)) {
            throw new \RuntimeException('Berkas sumber berubah setelah validasi dokumen.');
        }

        $reqBytes = $requiredBytes !== null ? max(0, $requiredBytes) : $sourceBytes;

        $perFileMax = static::perFileMaxBytes();
        if ($sourceBytes > $perFileMax) {
            throw new \RuntimeException(
                "Ukuran berkas staging ({$sourceBytes} B) melebihi batas per-file ({$perFileMax} B)."
            );
        }

        $existingPending = DriveArchivePending::where('source_module', $module)
            ->where('source_id', $sid)
            ->where('source_revision_seq', $revisionSeq)
            ->first();

        if (
            $existingPending
            && in_array($existingPending->status, DriveArchivePending::RECOVERABLE_STATUSES, true)
            && ! empty($existingPending->staging_path)
            && ! empty($existingPending->staging_sha256)
            && hash_equals(strtolower((string) $existingPending->staging_sha256), $sourceSha)
            && ArchiveOfficialDocument::computeDiskFileSha256('local', (string) $existingPending->staging_path) === $sourceSha
        ) {
            $existingPending->update([
                'unit_id' => $owningOfficeUnitId ?? $existingPending->unit_id,
                'owning_office_unit_id' => $owningOfficeUnitId ?? $existingPending->owning_office_unit_id,
                'is_latest_source_revision' => $isLatestSourceRevision,
                'superseded_at' => $isLatestSourceRevision ? null : ($existingPending->superseded_at ?? now()),
                'status' => $pendingStatus,
                'failure_reason' => $failureReason,
                'last_attempted_at' => now(),
            ]);

            return $existingPending->fresh();
        }

        $reservationId = Str::uuid()->toString();
        $cleanModule = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $module);
        $cleanSid = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $sid);
        $shaTag = substr($sourceSha, 0, 8);
        $stagingPath = self::STAGING_PREFIX . "/{$cleanModule}/{$cleanSid}/rev{$revisionSeq}_{$reservationId}_{$shaTag}.bin";
        $aggregateMax = static::aggregateMaxBytes();

        // 1. Short TX: atomic staging capacity reservation
        if (Schema::hasTable('drive_archive_staging_reservations')) {
            DB::transaction(function () use (
                $module,
                $sid,
                $revisionSeq,
                $owningOfficeUnitId,
                $stagingPath,
                $sourceSha,
                $sourceBytes,
                $reservationId,
                $aggregateMax
            ): void {
                static::acquireCapacityLock();

                DB::table('drive_archive_staging_reservations')
                    ->where('status', 'reserved')
                    ->where('expires_at', '<=', now())
                    ->update(['status' => 'aborted', 'updated_at' => now()]);

                $activeReservationBytes = (int) DB::table('drive_archive_staging_reservations')
                    ->whereIn('status', ['reserved', 'staged'])
                    ->sum('size_bytes');

                $untrackedPendingBytes = 0;
                if (Schema::hasTable('drive_archive_pending') && Schema::hasColumn('drive_archive_pending', 'staging_size_bytes')) {
                    $untrackedPendingBytes = (int) DB::table('drive_archive_pending')
                        ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                        ->whereNotNull('staging_path')
                        ->whereNotExists(function ($q): void {
                            $q->select(DB::raw(1))
                                ->from('drive_archive_staging_reservations as r')
                                ->whereColumn('r.staging_path', 'drive_archive_pending.staging_path')
                                ->whereIn('r.status', ['reserved', 'staged']);
                        })
                        ->sum('staging_size_bytes');
                }

                if (($activeReservationBytes + $untrackedPendingBytes + $sourceBytes) > $aggregateMax) {
                    throw new \RuntimeException(
                        'Kapasitas staging arsip tertunda penuh (fail-closed); penggantian atau penghapusan sumber resmi ditolak.'
                    );
                }

                DB::table('drive_archive_staging_reservations')->insert([
                    'id' => $reservationId,
                    'source_module' => $module,
                    'source_id' => $sid,
                    'source_revision_seq' => $revisionSeq,
                    'unit_id' => $owningOfficeUnitId,
                    'staging_path' => $stagingPath,
                    'staging_sha256' => $sourceSha,
                    'size_bytes' => $sourceBytes,
                    'status' => 'reserved',
                    'expires_at' => now()->addMinutes(15),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        }

        // 2. Stream copy ke disk 'local' di luar DB row lock + verifikasi SHA-256 + chmod 0640 + op manifest
        $opManifestPath = null;
        $localDisk = Storage::disk('local');
        try {
            $srcStream = Storage::disk($sourceDisk)->readStream($sourcePath);
            if (! is_resource($srcStream)) {
                throw new \RuntimeException("Gagal membuka stream sumber untuk staging: {$sourcePath}");
            }

            try {
                $ok = $localDisk->writeStream($stagingPath, $srcStream);
            } finally {
                if (is_resource($srcStream)) {
                    fclose($srcStream);
                }
            }

            if (! $ok || ! $localDisk->exists($stagingPath)) {
                throw new \RuntimeException("Gagal menulis berkas staging ke {$stagingPath}");
            }

            $stagedMeasured = static::measureLocalFile('local', $stagingPath);
            if (
                $stagedMeasured['size_bytes'] !== $sourceBytes
                || ! hash_equals($sourceSha, $stagedMeasured['sha256'])
            ) {
                throw new \RuntimeException('Verifikasi ukuran/SHA-256 berkas staging gagal.');
            }

            try {
                $absStaging = $localDisk->path($stagingPath);
                if (is_file($absStaging)) {
                    @chmod($absStaging, 0640);
                }
            } catch (\Throwable) {
                // Storage::fake('local') pada unit test tetap aman
            }

            $opManifestPath = static::writeStagingManifest([
                'reservation_id' => $reservationId,
                'status' => 'staged',
                'source_module' => $module,
                'source_id' => $sid,
                'source_revision_seq' => $revisionSeq,
                'owning_office_unit_id' => $owningOfficeUnitId,
                'source_disk' => $sourceDisk,
                'source_path' => $sourcePath,
                'staging_path' => $stagingPath,
                'staging_sha256' => $sourceSha,
                'size_bytes' => $sourceBytes,
                'created_at' => now()->toIso8601String(),
            ]);

            if (DB::transactionLevel() > 0) {
                DB::afterRollBack(static function () use ($localDisk, $stagingPath, $opManifestPath): void {
                    try {
                        $localDisk->delete($stagingPath);
                        if ($opManifestPath && is_file($opManifestPath)) {
                            unlink($opManifestPath);
                        }
                    } catch (\Throwable) {
                        Log::warning('Archive staging rollback cleanup requires recovery.');
                    }
                });
            }

            // 3. Short TX commit staged reservation & pending record
            return DB::transaction(function () use (
                $module,
                $sid,
                $revisionSeq,
                $owningOfficeUnitId,
                $sourceDisk,
                $sourcePath,
                $stagingPath,
                $sourceSha,
                $sourceBytes,
                $reqBytes,
                $targetName,
                $isLatestSourceRevision,
                $failureReason,
                $reservationId,
                $pendingStatus
            ): DriveArchivePending {
                if (Schema::hasTable('drive_archive_staging_reservations')) {
                    DB::table('drive_archive_staging_reservations')
                        ->where('id', $reservationId)
                        ->update([
                            'status' => 'staged',
                            'updated_at' => now(),
                        ]);
                }

                if ($isLatestSourceRevision) {
                    DriveArchivePending::where('source_module', $module)
                        ->where('source_id', $sid)
                        ->where('source_revision_seq', '<', $revisionSeq)
                        ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                        ->update([
                            'is_latest_source_revision' => false,
                            'superseded_at' => DB::raw('COALESCE(superseded_at, CURRENT_TIMESTAMP)'),
                            'updated_at' => now(),
                        ]);
                }

                $pending = DriveArchivePending::where('source_module', $module)
                    ->where('source_id', $sid)
                    ->where('source_revision_seq', $revisionSeq)
                    ->lockForUpdate()
                    ->first();

                $payload = [
                    'unit_id' => $owningOfficeUnitId,
                    'owning_office_unit_id' => $owningOfficeUnitId,
                    'source_disk' => $sourceDisk,
                    'source_path' => $sourcePath,
                    'staging_path' => $stagingPath,
                    'staging_sha256' => $sourceSha,
                    'staging_size_bytes' => $sourceBytes,
                    'target_name' => $targetName,
                    'expected_source_sha256' => $sourceSha,
                    'required_bytes' => $reqBytes,
                    'is_latest_source_revision' => $isLatestSourceRevision,
                    'superseded_at' => $isLatestSourceRevision ? null : now(),
                    'status' => $pendingStatus,
                    'failure_reason' => $failureReason,
                    'last_attempted_at' => now(),
                    'resolved_at' => null,
                ];

                if ($pending) {
                    $pending->update(array_merge($payload, [
                        'attempts' => ((int) $pending->attempts) + 1,
                    ]));

                    return $pending->fresh();
                }

                return DriveArchivePending::create(array_merge($payload, [
                    'source_module' => $module,
                    'source_id' => $sid,
                    'source_revision_seq' => $revisionSeq,
                    'attempts' => 1,
                ]));
            });
        } catch (\Throwable $e) {
            try {
                if ($localDisk->exists($stagingPath)) {
                    $localDisk->delete($stagingPath);
                }
            } catch (\Throwable) {
            }
            if ($opManifestPath && is_file($opManifestPath)) {
                @unlink($opManifestPath);
            }
            if (Schema::hasTable('drive_archive_staging_reservations')) {
                try {
                    DB::table('drive_archive_staging_reservations')
                        ->where('id', $reservationId)
                        ->update([
                            'status' => 'aborted',
                            'updated_at' => now(),
                        ]);
                } catch (\Throwable) {
                }
            }
            throw $e;
        }
    }

    /**
     * Lindungi berkas sumber resmi lama sebelum diganti atau dihapus apabila belum tersimpan di Drive / masih pending.
     */
    public static function protectSourceBeforeReplacementOrDelete(
        string $module,
        string|int $sourceId,
        ?string $oldPath,
        ?int $owningOfficeUnitId,
        ?string $targetName = null,
        string $reason = 'superseded_before_archival',
        bool $isOfficialSource = true
    ): ?DriveArchivePending {
        $sid = (string) $sourceId;
        if ($oldPath === null || $oldPath === '' || ! Storage::disk('local')->exists($oldPath)) {
            return null;
        }
        if (! Schema::hasTable('drive_archive_pending')) {
            return null;
        }

        $measured = static::measureLocalFile('local', $oldPath);
        $oldSha = $measured['sha256'];

        $pendingMatching = DriveArchivePending::where('source_module', $module)
            ->where('source_id', $sid)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
            ->where(function ($q) use ($oldPath, $oldSha): void {
                $q->where('source_path', $oldPath)
                    ->orWhere('expected_source_sha256', $oldSha);
            })
            ->orderByDesc('source_revision_seq')
            ->first();

        if ($pendingMatching) {
            return static::stagePendingRevision(
                $module,
                $sid,
                max(1, (int) $pendingMatching->source_revision_seq),
                'local',
                $oldPath,
                $targetName ?: $pendingMatching->target_name,
                $owningOfficeUnitId ?? $pendingMatching->owning_office_unit_id ?? $pendingMatching->unit_id,
                (bool) $pendingMatching->is_latest_source_revision,
                (string) ($pendingMatching->failure_reason ?: $reason),
                (int) $pendingMatching->required_bytes,
                $pendingMatching->status
            );
        }

        if (! $isOfficialSource) {
            return null;
        }

        $currentArchive = DriveFile::withTrashed()
            ->where('source_module', $module)
            ->where('source_id', $sid)
            ->where('is_current_archive', true)
            ->first();

        $currentSeq = static::currentSourceRevisionSeq($module, $sid);
        $hasUnresolvedPending = DriveArchivePending::where('source_module', $module)
            ->where('source_id', $sid)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
            ->exists();

        if (
            $currentArchive
            && $currentArchive->is_locked_archive
            && ! $hasUnresolvedPending
            && ! empty($currentArchive->content_sha256)
            && hash_equals(strtolower((string) $currentArchive->content_sha256), $oldSha)
            && (
                $currentArchive->source_revision_seq === null
                || (int) $currentArchive->source_revision_seq >= max(1, $currentSeq)
            )
        ) {
            return null;
        }

        $seqForOld = $currentSeq > 0 ? $currentSeq : static::allocateSourceRevisionSeq($module, $sid);

        // Jika counter sudah punya revisi dengan SHA berbeda di drive_files untuk seq yang sama, alokasikan seq baru.
        $seqAlreadyArchivedDifferent = $currentArchive
            && ((int) ($currentArchive->source_revision_seq ?? $currentArchive->archive_revision) === $seqForOld)
            && ! empty($currentArchive->content_sha256)
            && ! hash_equals(strtolower((string) $currentArchive->content_sha256), $oldSha);

        if ($seqAlreadyArchivedDifferent) {
            $seqForOld = static::allocateSourceRevisionSeq($module, $sid);
        }

        return static::stagePendingRevision(
            $module,
            $sid,
            $seqForOld,
            'local',
            $oldPath,
            $targetName,
            $owningOfficeUnitId,
            true,
            $reason,
            $measured['size_bytes']
        );
    }

    /**
     * Tandai seluruh pending revision lama sebagai historical (bukan latest source revision) saat revisi baru di-commit.
     */
    public static function markActivePendingSuperseded(string $module, string|int $sourceId, ?int $beforeRevisionSeq = null): void
    {
        if (! Schema::hasTable('drive_archive_pending')) {
            return;
        }

        $query = DriveArchivePending::where('source_module', $module)
            ->where('source_id', (string) $sourceId)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
            ->where('is_latest_source_revision', true);

        if ($beforeRevisionSeq !== null) {
            $query->where('source_revision_seq', '<', $beforeRevisionSeq);
        }

        $query->update([
            'is_latest_source_revision' => false,
            'superseded_at' => DB::raw('COALESCE(superseded_at, CURRENT_TIMESTAMP)'),
            'updated_at' => now(),
        ]);
    }

    public static function isPathReferencedByActivePending(string $disk, string $path): bool
    {
        if ($path === '' || ! Schema::hasTable('drive_archive_pending')) {
            return false;
        }

        return DriveArchivePending::whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
            ->where('source_disk', $disk)
            ->where(function ($q) use ($path): void {
                $q->where('source_path', $path)
                    ->orWhere('staging_path', $path);
            })
            ->where(function ($q) use ($path): void {
                // Jika staging_path sudah terisi terpisah, source_path asli aman dihapus.
                $q->whereNull('staging_path')
                    ->orWhere('staging_path', '')
                    ->orWhere('staging_path', $path);
            })
            ->exists();
    }

    public static function safeDeleteSourceIfUnreferenced(string $disk, ?string $path, ?callable $additionalInUseCheck = null): bool
    {
        if ($path === null || $path === '') {
            return false;
        }

        try {
            if (static::isPathReferencedByActivePending($disk, $path)) {
                return false;
            }
            if ($additionalInUseCheck !== null && $additionalInUseCheck($path)) {
                return false;
            }

            $storage = Storage::disk($disk);
            if ($storage->exists($path)) {
                return $storage->delete($path);
            }
        } catch (\Throwable $e) {
            Log::warning("PendingArchiveStagingService cleanup skipped for {$disk}:{$path}: {$e->getMessage()}");
        }

        return false;
    }

    public static function cleanupResolvedStaging(DriveArchivePending $pending): void
    {
        $stagingPath = (string) ($pending->staging_path ?? '');
        if ($stagingPath === '') {
            return;
        }

        $stillNeeded = DriveArchivePending::where('id', '!=', $pending->id)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
            ->where('staging_path', $stagingPath)
            ->exists();

        if (! $stillNeeded) {
            try {
                if (Storage::disk('local')->exists($stagingPath)) {
                    Storage::disk('local')->delete($stagingPath);
                }
            } catch (\Throwable $e) {
                Log::warning("PendingArchiveStagingService failed deleting resolved staging {$stagingPath}: {$e->getMessage()}");
            }
        }

        if (Schema::hasTable('drive_archive_staging_reservations')) {
            DB::table('drive_archive_staging_reservations')
                ->where('staging_path', $stagingPath)
                ->whereIn('status', ['reserved', 'staged'])
                ->update([
                    'status' => 'released',
                    'updated_at' => now(),
                ]);
        }

        $pending->update([
            'staging_path' => null,
            'staging_size_bytes' => 0,
        ]);

        // Bersihkan op manifest staging yang cocok bila ada
        $opsDir = self::operationManifestDir();
        if (is_dir($opsDir)) {
            foreach (glob($opsDir . DIRECTORY_SEPARATOR . 'staging_*.json') ?: [] as $manifestFile) {
                $decoded = json_decode((string) @file_get_contents($manifestFile), true);
                if (is_array($decoded) && ($decoded['staging_path'] ?? '') === $stagingPath) {
                    @unlink($manifestFile);
                }
            }
        }
    }

    /**
     * @return array{aborted_reservations: int, cleaned_files: int}
     */
    public static function recoverInterruptedStaging(): array
    {
        $abortedReservations = 0;
        $cleanedFiles = 0;

        if (Schema::hasTable('drive_archive_staging_reservations')) {
            $stale = DB::table('drive_archive_staging_reservations')
                ->where('status', 'reserved')
                ->where('expires_at', '<=', now())
                ->get(['id', 'staging_path']);

            foreach ($stale as $row) {
                $referenced = Schema::hasTable('drive_archive_pending') && DriveArchivePending::where('staging_path', $row->staging_path)
                    ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                    ->exists();

                if (! $referenced && ! empty($row->staging_path) && Storage::disk('local')->exists((string) $row->staging_path)) {
                    Storage::disk('local')->delete((string) $row->staging_path);
                    $cleanedFiles++;
                }

                DB::table('drive_archive_staging_reservations')
                    ->where('id', $row->id)
                    ->update(['status' => 'aborted', 'updated_at' => now()]);
                $abortedReservations++;
            }
        }

        return [
            'aborted_reservations' => $abortedReservations,
            'cleaned_files' => $cleanedFiles,
        ];
    }

    private static function acquireCapacityLock(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::select("SELECT pg_advisory_xact_lock(hashtext('drive_archive_staging_cap'))");
        }
    }

    public static function operationManifestDir(): string
    {
        $override = trim((string) config('filesystems.archive_ops_dir', ''));

        return $override !== '' ? $override : storage_path('app/archive-ops');
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private static function writeStagingManifest(array $payload): ?string
    {
        try {
            $dir = self::operationManifestDir();
            if (! is_dir($dir) && ! @mkdir($dir, 0750, true) && ! is_dir($dir)) {
                return null;
            }
            $resId = preg_replace('/[^a-zA-Z0-9_\-]/', '_', (string) ($payload['reservation_id'] ?? Str::uuid()));
            $file = $dir . DIRECTORY_SEPARATOR . "staging_{$resId}.json";
            $json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            @file_put_contents($file . '.tmp', $json . "\n", LOCK_EX);
            @chmod($file . '.tmp', 0640);
            @rename($file . '.tmp', $file);

            return $file;
        } catch (\Throwable) {
            return null;
        }
    }
}
