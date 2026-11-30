<?php

namespace Tests\Support\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DriveAccess;
use Aws\S3\S3Client;
use Illuminate\Support\Facades\DB;

/**
 * Manajemen run lock, pre-registrasi pending resource, atomic manifest,
 * exact manifest cleanup, interrupted-run recovery, dan orphan scanner DB/RustFS.
 */
class IntegrityAndCleanupService
{
    /** @var array<string, resource> */
    private static array $lockHandles = [];

    /** @var array<string, string> */
    private static array $lockOwners = [];

    public static function validateRunId(string $runId): string
    {
        if (! preg_match('/^[A-Za-z0-9._-]{3,80}$/', $runId)) {
            throw new \InvalidArgumentException("Invalid E2E_RUN_ID format: {$runId}");
        }

        return $runId;
    }

    public static function storageRoot(): string
    {
        $root = str_replace('\\', '/', app()->storagePath());
        if (! str_contains($root, '/storage/e2e') && ! str_contains($root, '/storage/prodlike')) {
            throw new \RuntimeException("FAIL-CLOSED: storagePath bukan /storage/e2e atau /storage/prodlike: {$root}");
        }

        return app()->storagePath();
    }

    public static function runDir(string $runId): string
    {
        $safe = self::validateRunId($runId);
        $dir = self::storageRoot() . DIRECTORY_SEPARATOR . 'runs' . DIRECTORY_SEPARATOR . $safe;
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }

        return $dir;
    }

    public static function lockFilePath(): string
    {
        $locksDir = self::storageRoot() . DIRECTORY_SEPARATOR . 'locks';
        if (! is_dir($locksDir)) {
            mkdir($locksDir, 0775, true);
        }

        return $locksDir . DIRECTORY_SEPARATOR . 'e2e.lock';
    }

    public static function acquireRunLock(string $runId, string $profile = 'INTEGRATION_E2E'): void
    {
        self::validateRunId($runId);
        $lockPath = self::lockFilePath();

        if (isset(self::$lockHandles[$lockPath])) {
            $owner = self::$lockOwners[$lockPath] ?? 'unknown';
            throw new \RuntimeException("Run lock aktif sudah dipegang dalam proses ini oleh '{$owner}'; ditolak untuk '{$runId}'.");
        }

        $fh = fopen($lockPath, 'c+');
        if ($fh === false) {
            throw new \RuntimeException("Gagal membuka run lock file: {$lockPath}");
        }

        if (! flock($fh, LOCK_EX | LOCK_NB)) {
            $existing = stream_get_contents($fh);
            fclose($fh);
            throw new \RuntimeException("Run lock sedang dipegang oleh run lain: " . trim((string) $existing));
        }

        $payload = json_encode([
            'run_id' => $runId,
            'pid' => getmypid(),
            'profile' => $profile,
            'status' => 'active',
            'acquired_at' => gmdate('c'),
        ], JSON_UNESCAPED_SLASHES);

        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, (string) $payload);
        fflush($fh);

        // Simpan metadata lock ke file pendamping non-locked agar proses lain di Windows dapat membaca owner PID tanpa Permission Denied.
        $metaPath = $lockPath . '.meta';
        file_put_contents($metaPath . '.tmp', (string) $payload, LOCK_EX);
        @rename($metaPath . '.tmp', $metaPath);

        self::$lockHandles[$lockPath] = $fh;
        self::$lockOwners[$lockPath] = $runId;
    }

    public static function releaseRunLock(string $runId): void
    {
        $lockPath = self::lockFilePath();
        $metaPath = $lockPath . '.meta';

        $releasedPayload = (string) json_encode([
            'run_id' => $runId,
            'pid' => getmypid(),
            'status' => 'released',
            'released_at' => gmdate('c'),
        ], JSON_UNESCAPED_SLASHES);

        if (! isset(self::$lockHandles[$lockPath])) {
            if (is_file($metaPath)) {
                $meta = json_decode((string) file_get_contents($metaPath), true);
                if (is_array($meta) && ($meta['run_id'] ?? '') === $runId) {
                    file_put_contents($metaPath . '.tmp', $releasedPayload, LOCK_EX);
                    @rename($metaPath . '.tmp', $metaPath);
                    @file_put_contents($lockPath, $releasedPayload, LOCK_EX);
                }
            }

            return;
        }
        $owner = self::$lockOwners[$lockPath] ?? '';
        if ($owner !== $runId) {
            throw new \RuntimeException("Tidak dapat melepas lock milik '{$owner}' menggunakan run '{$runId}'.");
        }

        $fh = self::$lockHandles[$lockPath];
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, $releasedPayload);
        fflush($fh);
        flock($fh, LOCK_UN);
        fclose($fh);

        file_put_contents($metaPath . '.tmp', $releasedPayload, LOCK_EX);
        @rename($metaPath . '.tmp', $metaPath);

        unset(self::$lockHandles[$lockPath], self::$lockOwners[$lockPath]);
    }

    /**
     * Pre-registrasi resource tepat sebelum atau segera setelah alokasi agar crash
     * sebelum manifest final ditulis tetap terdeteksi untuk cleanup exact.
     *
     * @param  array<string, mixed>  $meta
     */
    public static function appendPendingResource(string $runId, string $type, string|int $identifier, array $meta = []): void
    {
        $file = self::runDir($runId) . DIRECTORY_SEPARATOR . 'pending-resources.ndjson';
        $line = json_encode([
            'ts' => gmdate('c'),
            'run_id' => $runId,
            'type' => $type,
            'id' => $identifier,
            'meta' => $meta,
        ], JSON_UNESCAPED_SLASHES) . "\n";

        file_put_contents($file, $line, FILE_APPEND | LOCK_EX);
    }

    /**
     * @param  array<string, mixed>  $manifest
     */
    public static function writeManifestAtomic(string $runId, array $manifest): string
    {
        $dir = self::runDir($runId);
        $target = $dir . DIRECTORY_SEPARATOR . 'manifest.json';
        $tmp = $target . '.tmp';
        $manifest['run_id'] = $runId;
        $manifest['updated_at'] = gmdate('c');

        $encoded = json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        if ($encoded === false || file_put_contents($tmp, $encoded, LOCK_EX) === false) {
            throw new \RuntimeException("Gagal menulis manifest sementara: {$tmp}");
        }
        if (! rename($tmp, $target)) {
            @unlink($tmp);
            throw new \RuntimeException("Gagal rename manifest atomik: {$target}");
        }

        return $target;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function readManifest(string $runId): ?array
    {
        $path = self::runDir($runId) . DIRECTORY_SEPARATOR . 'manifest.json';
        if (! is_file($path)) {
            return null;
        }
        $decoded = json_decode((string) file_get_contents($path), true);

        return is_array($decoded) ? $decoded : null;
    }

    /**
     * Kumpulkan seluruh resource exact milik run dari manifest.json, account-registry.json,
     * dan pending-resources.ndjson secara dedup.
     *
     * @return array<string, mixed>
     */
    public static function collectTrackedResources(string $runId): array
    {
        $dir = self::runDir($runId);
        $buckets = [
            'user_ids' => [],
            'user_usernames' => [],
            'employee_ids' => [],
            'employee_nips' => [],
            'drive_unit_member_ids' => [],
            'drive_folder_ids' => [],
            'drive_file_ids' => [],
            'drive_share_ids' => [],
            'drive_star_ids' => [],
            'drive_upload_ids' => [],
            'dr_form_ids' => [],
            'dr_form_response_ids' => [],
            'kpg_leave_request_ids' => [],
            'st_assignment_letter_ids' => [],
            'bmn_asset_ids' => [],
            'temp_location_ids' => [],
            'audit_log_ids' => [],
            'local_files' => [],
            's3_objects' => [],     // keyed by bucket|key
            's3_multiparts' => [],  // keyed by bucket|key|uploadId
        ];

        $ingest = static function (string $type, mixed $id, array $meta = []) use (&$buckets): void {
            if ($id === null || $id === '') {
                return;
            }
            match ($type) {
                'user_id' => $buckets['user_ids'][(int) $id] = (int) $id,
                'user_username' => $buckets['user_usernames'][(string) $id] = (string) $id,
                'employee_id' => $buckets['employee_ids'][(int) $id] = (int) $id,
                'employee_nip' => $buckets['employee_nips'][(string) $id] = (string) $id,
                'drive_unit_member_id' => $buckets['drive_unit_member_ids'][(int) $id] = (int) $id,
                'drive_folder_id' => $buckets['drive_folder_ids'][(int) $id] = (int) $id,
                'drive_file_id' => $buckets['drive_file_ids'][(int) $id] = (int) $id,
                'drive_share_id' => $buckets['drive_share_ids'][(int) $id] = (int) $id,
                'drive_star_id' => $buckets['drive_star_ids'][(int) $id] = (int) $id,
                'drive_upload_id' => $buckets['drive_upload_ids'][(string) $id] = (string) $id,
                'dr_form_id' => $buckets['dr_form_ids'][(string) $id] = (string) $id,
                'dr_form_response_id' => $buckets['dr_form_response_ids'][(string) $id] = (string) $id,
                'kpg_leave_request_id' => $buckets['kpg_leave_request_ids'][(int) $id] = (int) $id,
                'st_assignment_letter_id' => $buckets['st_assignment_letter_ids'][(string) $id] = (string) $id,
                'bmn_asset_id' => $buckets['bmn_asset_ids'][(int) $id] = (int) $id,
                'temp_location_id' => $buckets['temp_location_ids'][(string) $id] = (string) $id,
                'audit_log_id' => $buckets['audit_log_ids'][(int) $id] = (int) $id,
                'local_file' => $buckets['local_files'][(string) $id] = (string) $id,
                's3_key' => (function () use (&$buckets, $id, $meta): void {
                    $bucket = (string) ($meta['bucket'] ?? config('filesystems.disks.drive.bucket', 'bksda-drive-e2e'));
                    $key = (string) $id;
                    $buckets['s3_objects']["{$bucket}|{$key}"] = ['bucket' => $bucket, 'key' => $key];
                })(),
                's3_multipart' => (function () use (&$buckets, $id, $meta): void {
                    $bucket = (string) ($meta['bucket'] ?? config('filesystems.disks.drive.bucket', 'bksda-drive-e2e'));
                    $key = (string) ($meta['s3_key'] ?? '');
                    $uploadId = (string) $id;
                    if ($key !== '') {
                        $buckets['s3_multiparts']["{$bucket}|{$key}|{$uploadId}"] = [
                            'bucket' => $bucket,
                            'key' => $key,
                            'upload_id' => $uploadId,
                        ];
                    }
                })(),
                default => null,
            };
        };

        $pendingFile = $dir . DIRECTORY_SEPARATOR . 'pending-resources.ndjson';
        if (is_file($pendingFile)) {
            foreach (file($pendingFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $raw) {
                $row = json_decode($raw, true);
                if (is_array($row) && isset($row['type'], $row['id'])) {
                    $ingest((string) $row['type'], $row['id'], is_array($row['meta'] ?? null) ? $row['meta'] : []);
                }
            }
        }

        $manifest = self::readManifest($runId);
        if (is_array($manifest['resources'] ?? null)) {
            $res = $manifest['resources'];
            foreach (($res['user_ids'] ?? []) as $id) {
                $ingest('user_id', $id);
            }
            foreach (($res['user_usernames'] ?? []) as $u) {
                $ingest('user_username', $u);
            }
            foreach (($res['employee_ids'] ?? []) as $id) {
                $ingest('employee_id', $id);
            }
            foreach (($res['employee_nips'] ?? []) as $n) {
                $ingest('employee_nip', $n);
            }
            foreach (($res['drive_unit_member_ids'] ?? []) as $id) {
                $ingest('drive_unit_member_id', $id);
            }
            foreach (($res['drive_folder_ids'] ?? []) as $id) {
                $ingest('drive_folder_id', $id);
            }
            foreach (($res['drive_file_ids'] ?? []) as $id) {
                $ingest('drive_file_id', $id);
            }
            foreach (($res['drive_share_ids'] ?? []) as $id) {
                $ingest('drive_share_id', $id);
            }
            foreach (($res['drive_upload_ids'] ?? []) as $id) {
                $ingest('drive_upload_id', $id);
            }
            foreach (($res['s3_objects'] ?? []) as $obj) {
                if (is_array($obj) && isset($obj['key'])) {
                    $ingest('s3_key', $obj['key'], ['bucket' => $obj['bucket'] ?? config('filesystems.disks.drive.bucket', 'bksda-drive-e2e')]);
                }
            }
        }

        return [
            'user_ids' => array_values($buckets['user_ids']),
            'user_usernames' => array_values($buckets['user_usernames']),
            'employee_ids' => array_values($buckets['employee_ids']),
            'employee_nips' => array_values($buckets['employee_nips']),
            'drive_unit_member_ids' => array_values($buckets['drive_unit_member_ids']),
            'drive_folder_ids' => array_values($buckets['drive_folder_ids']),
            'drive_file_ids' => array_values($buckets['drive_file_ids']),
            'drive_share_ids' => array_values($buckets['drive_share_ids']),
            'drive_star_ids' => array_values($buckets['drive_star_ids']),
            'drive_upload_ids' => array_values($buckets['drive_upload_ids']),
            'dr_form_ids' => array_values($buckets['dr_form_ids']),
            'dr_form_response_ids' => array_values($buckets['dr_form_response_ids']),
            'kpg_leave_request_ids' => array_values($buckets['kpg_leave_request_ids']),
            'st_assignment_letter_ids' => array_values($buckets['st_assignment_letter_ids']),
            'bmn_asset_ids' => array_values($buckets['bmn_asset_ids']),
            'temp_location_ids' => array_values($buckets['temp_location_ids']),
            'audit_log_ids' => array_values($buckets['audit_log_ids']),
            'local_files' => array_values($buckets['local_files']),
            's3_objects' => array_values($buckets['s3_objects']),
            's3_multiparts' => array_values($buckets['s3_multiparts']),
        ];
    }

    /**
     * Exact manifest-driven cleanup DB + RustFS + file lokal untuk $runId.
     *
     * @return array<string, mixed>
     */
    public static function cleanupRun(
        string $runId,
        bool $preserveReceipt = true,
        string $finalStatus = 'cleaned',
        ?string $executionStatus = null
    ): array
    {
        E2eSafetyGuard::enforceOrFail(self::activeProfile(), [], true);

        $dir = self::runDir($runId);
        $tracked = self::collectTrackedResources($runId);

        // Resolusi ID dari username/nip bila run sempat terhenti sebelum user_id tercatat.
        $userIds = $tracked['user_ids'];
        if ($tracked['user_usernames'] !== []) {
            $foundUserIds = DB::table('users')
                ->whereIn('username', $tracked['user_usernames'])
                ->where('username', '!=', 'e2e_system_owner')
                ->pluck('id')
                ->map(fn ($v) => (int) $v)
                ->all();
            $userIds = array_values(array_unique(array_merge($userIds, $foundUserIds)));
        }

        $employeeIds = $tracked['employee_ids'];
        if ($tracked['employee_nips'] !== []) {
            $foundEmpIds = DB::table('kpg_employees')
                ->whereIn('nip', $tracked['employee_nips'])
                ->pluck('id')
                ->map(fn ($v) => (int) $v)
                ->all();
            $employeeIds = array_values(array_unique(array_merge($employeeIds, $foundEmpIds)));
        }

        // Pastikan s3_key dari drive_files (termasuk seluruh revisi historis) & drive_uploads milik test users ikut dihapus exact.
        $s3Objects = $tracked['s3_objects'];
        $driveBucket = (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e');
        if ($userIds !== [] || $tracked['drive_file_ids'] !== []) {
            $sourcePairs = $tracked['drive_file_ids'] !== []
                ? DB::table('drive_files')
                    ->whereIn('id', $tracked['drive_file_ids'])
                    ->whereNotNull('source_module')
                    ->whereNotNull('source_id')
                    ->get(['source_module', 'source_id'])
                    ->all()
                : [];
            $dbFileKeys = DB::table('drive_files')
                ->where(function ($q) use ($userIds, $tracked, $sourcePairs): void {
                    if ($tracked['drive_file_ids'] !== []) {
                        $q->whereIn('id', $tracked['drive_file_ids']);
                    }
                    if ($userIds !== []) {
                        $q->orWhereIn('user_id', $userIds);
                    }
                    foreach ($sourcePairs as $pair) {
                        $q->orWhere(function ($pq) use ($pair): void {
                            $pq->where('source_module', $pair->source_module)
                                ->where('source_id', $pair->source_id);
                        });
                    }
                })
                ->pluck('s3_key')
                ->all();
            $dbUploadRows = DB::table('drive_uploads')
                ->where(function ($q) use ($userIds, $tracked): void {
                    if ($tracked['drive_upload_ids'] !== []) {
                        $q->whereIn('id', $tracked['drive_upload_ids']);
                    }
                    if ($userIds !== []) {
                        $q->orWhereIn('user_id', $userIds);
                    }
                })
                ->get(['s3_key', 'upload_id']);
            foreach ($dbFileKeys as $k) {
                $s3Objects[] = ['bucket' => $driveBucket, 'key' => (string) $k];
            }
            foreach ($dbUploadRows as $uRow) {
                $s3Objects[] = ['bucket' => $driveBucket, 'key' => (string) $uRow->s3_key];
                if (! empty($uRow->upload_id)) {
                    $tracked['s3_multiparts'][] = [
                        'bucket' => $driveBucket,
                        'key' => (string) $uRow->s3_key,
                        'upload_id' => (string) $uRow->upload_id,
                    ];
                }
            }
        }

        $s3Deleted = 0;
        $s3Aborted = 0;
        $s3Client = self::makeS3Client();

        foreach ($tracked['s3_multiparts'] as $mp) {
            if (! self::isAllowedE2eBucket((string) $mp['bucket'])) {
                continue;
            }
            try {
                $s3Client->abortMultipartUpload([
                    'Bucket' => $mp['bucket'],
                    'Key' => $mp['key'],
                    'UploadId' => $mp['upload_id'],
                ]);
                $s3Aborted++;
            } catch (\Throwable) {
                // Multipart sudah complete/aborted sebelumnya.
            }
        }

        $seenS3 = [];
        foreach ($s3Objects as $obj) {
            $b = (string) $obj['bucket'];
            $k = (string) $obj['key'];
            if ($k === '' || $k === '.e2e-service-identity.json' || ! self::isAllowedE2eBucket($b)) {
                continue;
            }
            if (isset($seenS3["{$b}|{$k}"])) {
                continue;
            }
            $seenS3["{$b}|{$k}"] = true;
            try {
                $s3Client->deleteObject(['Bucket' => $b, 'Key' => $k]);
                $s3Deleted++;
            } catch (\Throwable) {
                // Abaikan jika object belum/tidak ada.
            }
        }

        $deletedCounts = DB::transaction(function () use ($userIds, $employeeIds, $tracked): array {
            $counts = [
                'dr_form_responses' => 0,
                'dr_forms' => 0,
                'st_assignment_letters' => 0,
                'kpg_employee_leave_requests' => 0,
                'kpg_employee_histories' => 0,
                'bmn_assets' => 0,
                'portal_notifications' => 0,
                'drive_stars' => 0,
                'drive_shares' => 0,
                'drive_uploads' => 0,
                'drive_files' => 0,
                'drive_folders' => 0,
                'drive_unit_members' => 0,
                'personal_access_tokens' => 0,
                'audit_logs' => 0,
                'kpg_employees' => 0,
                'bmn_locations' => 0,
                'users' => 0,
            ];

            if ($tracked['dr_form_response_ids'] !== [] || $tracked['dr_form_ids'] !== []) {
                $counts['dr_form_responses'] = DB::table('dr_form_responses')
                    ->where(function ($q) use ($tracked): void {
                        if ($tracked['dr_form_response_ids'] !== []) {
                            $q->whereIn('id', $tracked['dr_form_response_ids']);
                        }
                        if ($tracked['dr_form_ids'] !== []) {
                            $q->orWhereIn('form_id', $tracked['dr_form_ids']);
                        }
                    })->delete();
            }

            if ($tracked['dr_form_ids'] !== [] || $userIds !== []) {
                $counts['dr_forms'] = DB::table('dr_forms')
                    ->where(function ($q) use ($tracked, $userIds): void {
                        if ($tracked['dr_form_ids'] !== []) {
                            $q->whereIn('id', $tracked['dr_form_ids']);
                        }
                        if ($userIds !== []) {
                            $q->orWhereIn('created_by', $userIds);
                        }
                    })->delete();
            }

            if ($tracked['st_assignment_letter_ids'] !== [] || $userIds !== [] || $employeeIds !== []) {
                if ($tracked['st_assignment_letter_ids'] !== []) {
                    DB::table('st_assignment_letter_employees')
                        ->whereIn('assignment_letter_id', $tracked['st_assignment_letter_ids'])
                        ->delete();
                }
                if ($employeeIds !== []) {
                    DB::table('st_assignment_letter_employees')->whereIn('employee_id', $employeeIds)->delete();
                }
                $counts['st_assignment_letters'] = DB::table('st_assignment_letters')
                    ->where(function ($q) use ($tracked, $userIds): void {
                        if ($tracked['st_assignment_letter_ids'] !== []) {
                            $q->whereIn('id', $tracked['st_assignment_letter_ids']);
                        }
                        if ($userIds !== []) {
                            $q->orWhereIn('created_by', $userIds);
                        }
                    })->delete();
            }

            if ($tracked['kpg_leave_request_ids'] !== [] || $employeeIds !== []) {
                $counts['kpg_employee_leave_requests'] = DB::table('kpg_employee_leave_requests')
                    ->where(function ($q) use ($tracked, $employeeIds): void {
                        if ($tracked['kpg_leave_request_ids'] !== []) {
                            $q->whereIn('id', $tracked['kpg_leave_request_ids']);
                        }
                        if ($employeeIds !== []) {
                            $q->orWhereIn('employee_id', $employeeIds);
                        }
                    })->delete();
            }

            if ($employeeIds !== []) {
                DB::table('kpg_employee_leaves')->whereIn('employee_id', $employeeIds)->delete();
                $counts['kpg_employee_histories'] = DB::table('kpg_employee_histories')->whereIn('employee_id', $employeeIds)->delete();
            }

            if ($tracked['bmn_asset_ids'] !== [] || $employeeIds !== []) {
                $counts['bmn_assets'] = DB::table('bmn_assets')
                    ->where(function ($q) use ($tracked, $employeeIds): void {
                        if ($tracked['bmn_asset_ids'] !== []) {
                            $q->whereIn('id', $tracked['bmn_asset_ids']);
                        }
                        if ($employeeIds !== []) {
                            $q->orWhereIn('employee_id', $employeeIds);
                        }
                    })->delete();
            }

            if ($userIds !== []) {
                $counts['portal_notifications'] = DB::table('portal_notifications')->whereIn('user_id', $userIds)->delete();
            }

            $fileIds = $tracked['drive_file_ids'];
            if ($fileIds !== []) {
                $pairs = DB::table('drive_files')
                    ->whereIn('id', $fileIds)
                    ->whereNotNull('source_module')
                    ->whereNotNull('source_id')
                    ->get(['source_module', 'source_id'])
                    ->all();
                foreach ($pairs as $pair) {
                    $revIds = DB::table('drive_files')
                        ->where('source_module', $pair->source_module)
                        ->where('source_id', $pair->source_id)
                        ->pluck('id')
                        ->map(fn ($v) => (int) $v)
                        ->all();
                    $fileIds = array_values(array_unique(array_merge($fileIds, $revIds)));
                }
            }
            if ($userIds !== []) {
                $ownedFileIds = DB::table('drive_files')->whereIn('user_id', $userIds)->pluck('id')->map(fn ($v) => (int) $v)->all();
                $fileIds = array_values(array_unique(array_merge($fileIds, $ownedFileIds)));
            }

            $folderIds = $tracked['drive_folder_ids'];
            if ($userIds !== []) {
                $ownedFolderIds = DB::table('drive_folders')
                    ->whereIn('user_id', $userIds)
                    ->where(function ($q): void {
                        $q->whereNull('location_id')->orWhereNotNull('parent_id');
                    })
                    ->pluck('id')
                    ->map(fn ($v) => (int) $v)
                    ->all();
                $folderIds = array_values(array_unique(array_merge($folderIds, $ownedFolderIds)));
            }

            if ($tracked['drive_star_ids'] !== [] || $fileIds !== [] || $folderIds !== [] || $userIds !== []) {
                $counts['drive_stars'] = DB::table('drive_stars')
                    ->where(function ($q) use ($tracked, $fileIds, $folderIds, $userIds): void {
                        if ($tracked['drive_star_ids'] !== []) {
                            $q->whereIn('id', $tracked['drive_star_ids']);
                        }
                        if ($fileIds !== []) {
                            $q->orWhereIn('file_id', $fileIds);
                        }
                        if ($folderIds !== []) {
                            $q->orWhereIn('folder_id', $folderIds);
                        }
                        if ($userIds !== []) {
                            $q->orWhereIn('user_id', $userIds);
                        }
                    })->delete();
            }

            if ($tracked['drive_share_ids'] !== [] || $fileIds !== [] || $folderIds !== [] || $userIds !== []) {
                $shares = DriveShare::query()
                    ->where(function ($q) use ($tracked, $fileIds, $folderIds, $userIds): void {
                        if ($tracked['drive_share_ids'] !== []) {
                            $q->whereIn('id', $tracked['drive_share_ids']);
                        }
                        if ($fileIds !== []) {
                            $q->orWhereIn('file_id', $fileIds);
                        }
                        if ($folderIds !== []) {
                            $q->orWhereIn('folder_id', $folderIds);
                        }
                        if ($userIds !== []) {
                            $q->orWhereIn('user_id', $userIds)->orWhereIn('created_by', $userIds);
                        }
                    })->lockForUpdate()->get();
                $counts['drive_shares'] = $shares->count();
                $shares->each->delete();
            }

            if ($tracked['drive_upload_ids'] !== [] || $userIds !== [] || $tracked['kpg_leave_request_ids'] !== [] || $tracked['st_assignment_letter_ids'] !== []) {
                $archiveSourceS3Keys = $fileIds !== []
                    ? DB::table('drive_files')->whereIn('id', $fileIds)->pluck('s3_key')->filter()->all()
                    : [];
                $counts['drive_uploads'] = DB::table('drive_uploads')
                    ->where(function ($q) use ($tracked, $userIds, $archiveSourceS3Keys): void {
                        if ($tracked['drive_upload_ids'] !== []) {
                            $q->whereIn('id', $tracked['drive_upload_ids']);
                        }
                        if ($userIds !== []) {
                            $q->orWhereIn('user_id', $userIds);
                        }
                        if ($archiveSourceS3Keys !== []) {
                            $q->orWhereIn('s3_key', $archiveSourceS3Keys);
                        }
                    })->delete();
            }

            if (
                \Illuminate\Support\Facades\Schema::hasTable('drive_archive_pending')
                && ($tracked['kpg_leave_request_ids'] !== [] || $tracked['st_assignment_letter_ids'] !== [])
            ) {
                $pendingQuery = DB::table('drive_archive_pending')
                    ->where(function ($q) use ($tracked): void {
                        if ($tracked['kpg_leave_request_ids'] !== []) {
                            $q->orWhere(function ($q2) use ($tracked): void {
                                $q2->where('source_module', 'cuti')
                                    ->whereIn('source_id', array_map('strval', $tracked['kpg_leave_request_ids']));
                            });
                        }
                        if ($tracked['st_assignment_letter_ids'] !== []) {
                            $q->orWhere(function ($q2) use ($tracked): void {
                                $q2->where('source_module', 'surat_tugas')
                                    ->whereIn('source_id', array_map('strval', $tracked['st_assignment_letter_ids']));
                            });
                        }
                    });

                if (\Illuminate\Support\Facades\Schema::hasColumn('drive_archive_pending', 'staging_path')) {
                    foreach ((clone $pendingQuery)->pluck('staging_path')->filter()->all() as $stgPath) {
                        $tracked['local_files'][] = (string) $stgPath;
                    }
                }
                $counts['drive_archive_pending'] = $pendingQuery->delete();
            }

            foreach (['drive_archive_staging_reservations', 'drive_archive_revision_counters'] as $stagingTable) {
                if (
                    \Illuminate\Support\Facades\Schema::hasTable($stagingTable)
                    && ($tracked['kpg_leave_request_ids'] !== [] || $tracked['st_assignment_letter_ids'] !== [])
                ) {
                    $qTable = DB::table($stagingTable)->where(function ($q) use ($tracked): void {
                        if ($tracked['kpg_leave_request_ids'] !== []) {
                            $q->orWhere(function ($q2) use ($tracked): void {
                                $q2->where('source_module', 'cuti')
                                    ->whereIn('source_id', array_map('strval', $tracked['kpg_leave_request_ids']));
                            });
                        }
                        if ($tracked['st_assignment_letter_ids'] !== []) {
                            $q->orWhere(function ($q2) use ($tracked): void {
                                $q2->where('source_module', 'surat_tugas')
                                    ->whereIn('source_id', array_map('strval', $tracked['st_assignment_letter_ids']));
                            });
                        }
                    });
                    if ($stagingTable === 'drive_archive_staging_reservations') {
                        foreach ((clone $qTable)->pluck('staging_path')->filter()->all() as $stgPath) {
                            $tracked['local_files'][] = (string) $stgPath;
                        }
                    }
                    $counts[$stagingTable] = $qTable->delete();
                }
            }

            if ($fileIds !== []) {
                DB::table('drive_files')->whereIn('id', $fileIds)->update(['superseded_by_file_id' => null]);
                $files = DriveFile::withTrashed()->whereIn('id', $fileIds)->lockForUpdate()->get();
                $counts['drive_files'] = $files->count();
                $files->each->forceDelete();
            }

            if ($folderIds !== []) {
                $deletableFolderIds = DB::table('drive_folders')
                    ->whereIn('id', $folderIds)
                    ->where(function ($q): void {
                        $q->whereNull('location_id')->orWhereNotNull('parent_id');
                    })
                    ->pluck('id')
                    ->map(fn ($v) => (int) $v)
                    ->all();
                if ($deletableFolderIds !== []) {
                    DB::table('drive_folders')->whereIn('id', $deletableFolderIds)->update(['parent_id' => null]);
                    $folders = DriveFolder::withTrashed()->whereIn('id', $deletableFolderIds)->lockForUpdate()->get();
                    $counts['drive_folders'] = $folders->count();
                    $folders->each->forceDelete();
                }
            }

            if ($tracked['drive_unit_member_ids'] !== [] || $userIds !== []) {
                $members = DB::table('drive_unit_members')
                    ->where(function ($q) use ($tracked, $userIds): void {
                        $q->whereIn('id', $tracked['drive_unit_member_ids'])->orWhereIn('user_id', $userIds);
                    })->lockForUpdate()->get();
                foreach ($members as $member) {
                    $counts['drive_unit_members'] += DB::table('drive_unit_members')->where('id', $member->id)->delete();
                    DrSecurityOutboxService::recordUnitMemberMutation(
                        (int) $member->user_id, [(int) $member->drive_unit_id], 'revoked', 'e2e_cleanup', $member->role
                    );
                }
            }

            if ($userIds !== []) {
                $users = User::withTrashed()->whereIn('id', $userIds)
                    ->where('username', '!=', 'e2e_system_owner')->orderBy('id')->lockForUpdate()->get();
                foreach ($users as $user) {
                    $counts['personal_access_tokens'] += $user->tokens()->delete();
                    DrSecurityOutboxService::recordTokensRevoked($user, 'e2e_cleanup');
                    if ($user->is_active && ! $user->trashed()) {
                        $user->update(['is_active' => false]);
                    } else {
                        DriveAccess::revokeInactiveUserAccess($user);
                    }
                }
            }

            if ($userIds !== [] || $tracked['audit_log_ids'] !== []) {
                $counts['audit_logs'] = DB::table('audit_logs')
                    ->where(function ($q) use ($userIds, $tracked): void {
                        if ($userIds !== []) {
                            $q->orWhereIn('user_id', $userIds);
                        }
                        if ($tracked['audit_log_ids'] !== []) {
                            $q->orWhereIn('id', $tracked['audit_log_ids']);
                        }
                    })
                    ->delete();
            }

            if ($employeeIds !== []) {
                $employees = Employee::withoutGlobalScope('excludeAdminPusat')->withTrashed()
                    ->whereIn('id', $employeeIds)->orderBy('id')->lockForUpdate()->get();
                $counts['kpg_employees'] = $employees->count();
                $employees->each->forceDelete();
            }

            if ($tracked['temp_location_ids'] !== []) {
                DB::table('drive_folders')->whereIn('location_id', $tracked['temp_location_ids'])->update(['parent_id' => null]);
                DriveFolder::withTrashed()->whereIn('location_id', $tracked['temp_location_ids'])
                    ->lockForUpdate()->get()->each->forceDelete();
                $locations = Location::whereIn('id', $tracked['temp_location_ids'])->lockForUpdate()->get();
                $counts['bmn_locations'] = $locations->count();
                $locations->each->delete();
            }

            if ($userIds !== []) {
                $sysOwnerId = (int) (DB::table('users')->where('username', 'e2e_system_owner')->value('id') ?: 0);
                if ($sysOwnerId > 0) {
                    DB::table('drive_folders')
                        ->whereNotNull('location_id')
                        ->whereIn('user_id', $userIds)
                        ->update(['user_id' => $sysOwnerId]);
                }

                $counts['users'] = $users->count();
                $users->each->forceDelete();
            }

            return $counts;
        });

        $localDeleted = 0;
        $storagePrivateNorm = str_replace('\\', '/', self::storageRoot() . DIRECTORY_SEPARATOR . 'app');
        foreach ($tracked['local_files'] as $relOrAbs) {
            $candidate = str_starts_with(str_replace('\\', '/', $relOrAbs), $storagePrivateNorm)
                ? $relOrAbs
                : self::storageRoot() . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'private' . DIRECTORY_SEPARATOR . ltrim(str_replace('/', DIRECTORY_SEPARATOR, $relOrAbs), DIRECTORY_SEPARATOR);
            $real = realpath($candidate);
            if ($real !== false && str_starts_with(str_replace('\\', '/', $real), $storagePrivateNorm . '/') && is_file($real)) {
                @unlink($real);
                $localDeleted++;
            }
        }

        self::deleteDirectory($dir . DIRECTORY_SEPARATOR . 'fixtures');

        $receipt = [
            'run_id' => $runId,
            'status' => $finalStatus,
            'cleanup_status' => $finalStatus,
            'execution_status' => $executionStatus,
            'cleaned_at' => gmdate('c'),
            's3_deleted' => $s3Deleted,
            's3_multiparts_aborted' => $s3Aborted,
            'local_deleted' => $localDeleted,
            'db_deleted' => $deletedCounts,
        ];

        if ($preserveReceipt) {
            $existing = self::readManifest($runId) ?? [];
            $existing['status'] = $finalStatus;
            $existing['cleanup_status'] = $finalStatus;
            if ($executionStatus !== null) {
                $existing['execution_status'] = $executionStatus;
            }
            $existing['cleanup'] = $receipt;
            self::writeManifestAtomic($runId, $existing);
        } else {
            self::deleteDirectory($dir);
        }

        return $receipt;
    }

    /**
     * Recover interrupted runs sambil menjamin active locked runs & PID hidup tidak disentuh.
     *
     * @return array{recovered: list<array<string, mixed>>, skipped_active: list<string>}
     */
    public static function recoverInterruptedRuns(?string $excludeRunId = null): array
    {
        E2eSafetyGuard::enforceOrFail(self::activeProfile(), [], true);

        $runsRoot = self::storageRoot() . DIRECTORY_SEPARATOR . 'runs';
        if (! is_dir($runsRoot)) {
            return ['recovered' => [], 'skipped_active' => []];
        }

        $lockFile = self::lockFilePath();
        $activeLockRunId = self::$lockOwners[$lockFile] ?? null;
        $lockMetaFile = $lockFile . '.meta';
        if ($activeLockRunId === null && is_file($lockMetaFile)) {
            $lockData = json_decode((string) file_get_contents($lockMetaFile), true);
            if (is_array($lockData) && ($lockData['status'] ?? '') === 'active') {
                $lockPid = (int) ($lockData['pid'] ?? 0);
                if ($lockPid > 0 && self::isProcessAlive($lockPid)) {
                    $activeLockRunId = (string) ($lockData['run_id'] ?? '');
                }
            }
        }

        $recovered = [];
        $skippedActive = [];

        foreach (scandir($runsRoot) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }
            $dir = $runsRoot . DIRECTORY_SEPARATOR . $entry;
            if (! is_dir($dir)) {
                continue;
            }
            if ($entry === $excludeRunId || $entry === $activeLockRunId) {
                $skippedActive[] = $entry;
                continue;
            }

            $manifest = null;
            $mPath = $dir . DIRECTORY_SEPARATOR . 'manifest.json';
            if (is_file($mPath)) {
                $manifest = json_decode((string) file_get_contents($mPath), true);
            }

            $status = is_array($manifest) ? (string) ($manifest['status'] ?? 'interrupted') : 'interrupted';
            if (in_array($status, ['cleaned', 'recovered'], true)) {
                continue;
            }

            $pid = is_array($manifest) ? (int) ($manifest['pid'] ?? 0) : 0;
            if ($pid > 0 && self::isProcessAlive($pid)) {
                $skippedActive[] = $entry;
                continue;
            }

            $pendingPath = $dir . DIRECTORY_SEPARATOR . 'pending-resources.ndjson';
            if (! is_file($pendingPath) && ! is_array($manifest)) {
                continue;
            }

            $recovered[] = self::cleanupRun($entry, true, 'recovered');
        }

        return [
            'recovered' => $recovered,
            'skipped_active' => $skippedActive,
        ];
    }

    /**
     * Audit integritas DB, RustFS E2E, incomplete multipart, stale lock, dan stale run.
     *
     * @return array<string, mixed>
     */
    public static function scanIntegrity(?string $excludeRunId = null): array
    {
        E2eSafetyGuard::enforceOrFail(self::activeProfile(), [], true);

        $org = OrganizationDiscovery::discoverAndValidate();

        $baselinePath = self::storageRoot() . DIRECTORY_SEPARATOR . 'baselines' . DIRECTORY_SEPARATOR . 'e2e-db-baseline.json';
        $baselineData = is_file($baselinePath) ? json_decode((string) file_get_contents($baselinePath), true) : null;
        $baselineUsernames = is_array($baselineData['baseline_usernames'] ?? null)
            ? $baselineData['baseline_usernames']
            : ['e2e_system_owner'];
        $baselineEmployeeNips = is_array($baselineData['baseline_employee_nips'] ?? null)
            ? $baselineData['baseline_employee_nips']
            : [];

        $nonBaselineEmployees = $baselineEmployeeNips === []
            ? (int) DB::table('kpg_employees')->count()
            : (int) DB::table('kpg_employees')
                ->where(function ($q) use ($baselineEmployeeNips): void {
                    $q->where('nip', 'like', 'E2E\\_%')
                        ->orWhere('email', 'like', '%@e2e.bksda.invalid')
                        ->orWhereNotIn('nip', $baselineEmployeeNips);
                })
                ->count();

        $dbOrphans = [
            'non_baseline_users' => (int) DB::table('users')->whereNotIn('username', $baselineUsernames)->count(),
            'non_baseline_employees' => $nonBaselineEmployees,
            'drive_unit_members' => (int) DB::table('drive_unit_members')->count(),
            'drive_files' => (int) DB::table('drive_files')->count(),
            'drive_uploads' => (int) DB::table('drive_uploads')->count(),
            'drive_archive_pending' => \Illuminate\Support\Facades\Schema::hasTable('drive_archive_pending')
                ? (int) DB::table('drive_archive_pending')->where('status', 'ARCHIVE_PENDING_QUOTA')->count()
                : 0,
            'drive_archive_staging_reservations' => \Illuminate\Support\Facades\Schema::hasTable('drive_archive_staging_reservations')
                ? (int) DB::table('drive_archive_staging_reservations')->whereIn('status', ['reserved', 'staged'])->count()
                : 0,
            'drive_shares' => (int) DB::table('drive_shares')->count(),
            'drive_stars' => (int) DB::table('drive_stars')->count(),
            'non_org_drive_folders' => (int) DB::table('drive_folders')
                ->where(function ($q): void {
                    $q->whereNull('location_id')->orWhereNotNull('parent_id');
                })
                ->count(),
            'personal_access_tokens' => (int) DB::table('personal_access_tokens')->count(),
            'dr_forms' => (int) DB::table('dr_forms')->count(),
            'dr_form_responses' => (int) DB::table('dr_form_responses')->count(),
            'st_assignment_letters' => (int) DB::table('st_assignment_letters')->count(),
            'kpg_employee_leave_requests' => (int) DB::table('kpg_employee_leave_requests')->count(),
            'bmn_assets' => (int) DB::table('bmn_assets')->count(),
            'portal_notifications' => (int) DB::table('portal_notifications')->count(),
            'extra_bmn_locations' => max(0, (int) DB::table('bmn_locations')->count() - 26),
        ];

        $s3Client = self::makeS3Client();
        $driveBucket = (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e');
        $legacyBucket = (string) config('filesystems.disks.s3.bucket', 'bksda-e2e-legacy');

        $driveLeftover = self::listNonIdentityKeys($s3Client, $driveBucket);
        $legacyLeftover = self::listNonIdentityKeys($s3Client, $legacyBucket);
        $driveMultiparts = self::listMultipartUploadsCount($s3Client, $driveBucket);
        $legacyMultiparts = self::listMultipartUploadsCount($s3Client, $legacyBucket);
        $runtimeHygiene = self::inspectRuntimeHygiene($excludeRunId);
        $orphanStagingFiles = self::listLocalStagingLeftovers();

        $orphanDbCount = array_sum($dbOrphans);
        $orphanS3Count = count($driveLeftover) + count($legacyLeftover);
        $incompleteMultipartCount = $driveMultiparts + $legacyMultiparts;
        $staleLockCount = (int) $runtimeHygiene['stale_lock_count'];
        $staleRunsCount = count($runtimeHygiene['stale_runs']);

        return [
            'clean' => (
                $orphanDbCount === 0
                && $orphanS3Count === 0
                && $orphanStagingFiles === []
                && $incompleteMultipartCount === 0
                && $staleLockCount === 0
                && $staleRunsCount === 0
            ),
            'orphan_db_count' => $orphanDbCount,
            'orphan_s3_count' => $orphanS3Count,
            'orphan_local_staging_count' => count($orphanStagingFiles),
            'orphan_local_staging_files' => $orphanStagingFiles,
            'incomplete_multipart_count' => $incompleteMultipartCount,
            'stale_lock_count' => $staleLockCount,
            'stale_runs' => $runtimeHygiene['stale_runs'],
            'db_orphans' => $dbOrphans,
            's3_drive_leftovers' => $driveLeftover,
            's3_legacy_leftovers' => $legacyLeftover,
            's3_drive_multiparts' => $driveMultiparts,
            's3_legacy_multiparts' => $legacyMultiparts,
            'organization_summary' => $org['summary'],
        ];
    }

    /**
     * Rekonsiliasi konsistensi kuota Drive (unit & personal) terhadap file aktual dan reservasi aktif.
     *
     * @return array<string, mixed>
     */
    public static function reconcileQuotas(): array
    {
        E2eSafetyGuard::enforceOrFail(self::activeProfile(), [], true);

        $negativeFileSizes = (int) DB::table('drive_files')->where('size_bytes', '<', 0)->count();
        $negativeUploadSizes = (int) DB::table('drive_uploads')->where('total_size_bytes', '<', 0)->count();
        $activeReservations = (int) DB::table('drive_uploads')
            ->whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '>', now())
            ->count();
        $systemArchiveReservations = \Illuminate\Support\Facades\Schema::hasColumn('drive_uploads', 'reservation_type')
            ? (int) DB::table('drive_uploads')
                ->where('reservation_type', 'system_archive')
                ->whereIn('status', ['initiated', 'completing'])
                ->where('expires_at', '>', now())
                ->count()
            : 0;
        $pendingArchiveCount = \Illuminate\Support\Facades\Schema::hasTable('drive_archive_pending')
            ? (int) DB::table('drive_archive_pending')
                ->where('status', 'ARCHIVE_PENDING_QUOTA')
                ->count()
            : 0;
        $staleUnclosedUploads = (int) DB::table('drive_uploads')
            ->whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '<=', now())
            ->count();

        $unitMismatches = [];
        $overQuotaUnits = [];
        $units = DB::table('drive_units')->get(['id', 'slug', 'storage_quota_bytes']);
        foreach ($units as $unit) {
            $usedFromFiles = (int) DB::table('drive_files')->where('unit_id', $unit->id)->sum('size_bytes');
            $reservedActive = (int) DB::table('drive_uploads')
                ->where('unit_id', $unit->id)
                ->whereIn('status', ['initiated', 'completing'])
                ->where('expires_at', '>', now())
                ->sum('total_size_bytes');
            $quota = (int) $unit->storage_quota_bytes;
            if ($usedFromFiles < 0 || $reservedActive < 0) {
                $unitMismatches[] = (string) $unit->slug;
            }
            if ($quota >= 0 && ($usedFromFiles + $reservedActive) > $quota) {
                $overQuotaUnits[] = (string) $unit->slug;
            }
        }

        $overQuotaUsers = [];
        $personalOwnerIds = DB::table('drive_files')
            ->whereNull('unit_id')
            ->whereNotNull('user_id')
            ->distinct()
            ->pluck('user_id')
            ->merge(
                DB::table('drive_uploads')
                    ->whereNull('unit_id')
                    ->whereNotNull('user_id')
                    ->whereIn('status', ['initiated', 'completing'])
                    ->where('expires_at', '>', now())
                    ->distinct()
                    ->pluck('user_id')
            )
            ->unique()
            ->values();

        foreach ($personalOwnerIds as $uid) {
            $quota = (int) (DB::table('users')->where('id', $uid)->value('drive_quota_bytes') ?: 5368709120);
            $usedPersonal = (int) DB::table('drive_files')
                ->whereNull('unit_id')
                ->where('user_id', $uid)
                ->sum('size_bytes');
            $reservedPersonal = (int) DB::table('drive_uploads')
                ->whereNull('unit_id')
                ->where('user_id', $uid)
                ->whereIn('status', ['initiated', 'completing'])
                ->where('expires_at', '>', now())
                ->sum('total_size_bytes');
            if ($quota >= 0 && ($usedPersonal + $reservedPersonal) > $quota) {
                $overQuotaUsers[] = (int) $uid;
            }
        }

        return [
            'consistent' => (
                $negativeFileSizes === 0
                && $negativeUploadSizes === 0
                && $activeReservations === 0
                && $staleUnclosedUploads === 0
                && $unitMismatches === []
                && $overQuotaUnits === []
                && $overQuotaUsers === []
            ),
            'negative_file_sizes' => $negativeFileSizes,
            'negative_upload_sizes' => $negativeUploadSizes,
            'active_reservations' => $activeReservations,
            'system_archive_reservations' => $systemArchiveReservations,
            'pending_archive_count' => $pendingArchiveCount,
            'stale_unclosed_uploads' => $staleUnclosedUploads,
            'unit_mismatches' => $unitMismatches,
            'over_quota_units' => $overQuotaUnits,
            'over_quota_users' => $overQuotaUsers,
            'units_checked' => $units->count(),
            'personal_owners_checked' => $personalOwnerIds->count(),
        ];
    }

    public static function isProcessAlive(int $pid): bool
    {
        if ($pid <= 0) {
            return false;
        }
        if ($pid === getmypid()) {
            return true;
        }
        if (DIRECTORY_SEPARATOR === '\\') {
            $out = [];
            @exec("tasklist /FI \"PID eq {$pid}\" /NH /FO CSV 2>NUL", $out);
            foreach ($out as $line) {
                if (str_contains($line, ",\"{$pid}\",")) {
                    return true;
                }
            }

            return false;
        }

        return function_exists('posix_kill') && @posix_kill($pid, 0);
    }

    private static function makeS3Client(): S3Client
    {
        return new S3Client([
            'version' => 'latest',
            'region' => (string) config('filesystems.disks.drive.region', 'us-east-1'),
            'endpoint' => (string) config('filesystems.disks.drive.endpoint'),
            'use_path_style_endpoint' => true,
            'http' => ['connect_timeout' => 3, 'timeout' => 5],
            'credentials' => [
                'key' => (string) config('filesystems.disks.drive.key'),
                'secret' => (string) config('filesystems.disks.drive.secret'),
            ],
        ]);
    }

    /**
     * @return list<string>
     */
    private static function listNonIdentityKeys(S3Client $client, string $bucket): array
    {
        $leftovers = [];
        $token = null;
        do {
            $params = ['Bucket' => $bucket];
            if ($token !== null) {
                $params['ContinuationToken'] = $token;
            }
            $res = $client->listObjectsV2($params);
            foreach (($res['Contents'] ?? []) as $obj) {
                $k = (string) ($obj['Key'] ?? '');
                if ($k !== '' && $k !== '.e2e-service-identity.json') {
                    $leftovers[] = $k;
                }
            }
            $token = ($res['IsTruncated'] ?? false) ? ($res['NextContinuationToken'] ?? null) : null;
        } while ($token !== null);

        return $leftovers;
    }

    private static function listMultipartUploadsCount(S3Client $client, string $bucket): int
    {
        $count = 0;
        $keyMarker = null;
        $uploadMarker = null;
        do {
            $params = ['Bucket' => $bucket];
            if ($keyMarker !== null) {
                $params['KeyMarker'] = $keyMarker;
                $params['UploadIdMarker'] = $uploadMarker;
            }
            $res = $client->listMultipartUploads($params);
            $count += count($res['Uploads'] ?? []);
            $truncated = (bool) ($res['IsTruncated'] ?? false);
            $keyMarker = $truncated ? ($res['NextKeyMarker'] ?? null) : null;
            $uploadMarker = $truncated ? ($res['NextUploadIdMarker'] ?? null) : null;
        } while ($truncated && $keyMarker !== null);

        return $count;
    }

    /**
     * @return array{stale_lock_count: int, stale_runs: list<string>}
     */
    private static function inspectRuntimeHygiene(?string $excludeRunId = null): array
    {
        $staleLockCount = 0;
        $lockMetaFile = self::lockFilePath() . '.meta';
        if (is_file($lockMetaFile)) {
            $lockData = json_decode((string) file_get_contents($lockMetaFile), true);
            if (is_array($lockData) && ($lockData['status'] ?? '') === 'active') {
                $lockPid = (int) ($lockData['pid'] ?? 0);
                $lockRunId = (string) ($lockData['run_id'] ?? '');
                if (($excludeRunId === null || $lockRunId !== $excludeRunId) && ($lockPid <= 0 || ! self::isProcessAlive($lockPid))) {
                    $staleLockCount = 1;
                }
            }
        }

        $staleRuns = [];
        $runsRoot = self::storageRoot() . DIRECTORY_SEPARATOR . 'runs';
        if (is_dir($runsRoot)) {
            foreach (scandir($runsRoot) ?: [] as $entry) {
                if ($entry === '.' || $entry === '..' || $entry === $excludeRunId) {
                    continue;
                }
                $dir = $runsRoot . DIRECTORY_SEPARATOR . $entry;
                if (! is_dir($dir)) {
                    continue;
                }
                $mPath = $dir . DIRECTORY_SEPARATOR . 'manifest.json';
                if (! is_file($mPath)) {
                    continue;
                }
                $manifest = json_decode((string) file_get_contents($mPath), true);
                if (! is_array($manifest)) {
                    $staleRuns[] = $entry;
                    continue;
                }
                $status = (string) ($manifest['status'] ?? 'interrupted');
                if (in_array($status, ['cleaned', 'recovered'], true)) {
                    continue;
                }
                $pid = (int) ($manifest['pid'] ?? 0);
                if ($pid <= 0 || ! self::isProcessAlive($pid)) {
                    $staleRuns[] = $entry;
                }
            }
        }

        return [
            'stale_lock_count' => $staleLockCount,
            'stale_runs' => $staleRuns,
        ];
    }

    private static function activeProfile(): string
    {
        $envProfile = (string) ($_ENV['E2E_PROFILE'] ?? $_SERVER['E2E_PROFILE'] ?? (getenv('E2E_PROFILE') !== false ? getenv('E2E_PROFILE') : 'INTEGRATION_E2E'));

        return in_array($envProfile, ['DISASTER_RECOVERY_E2E', 'PRODUCTION_LIKE_E2E'], true)
            ? $envProfile
            : 'INTEGRATION_E2E';
    }

    private static function isAllowedE2eBucket(string $bucket): bool
    {
        return in_array($bucket, [
            'bksda-drive-e2e',
            'bksda-e2e-legacy',
            'bksda-drive-e2e-dr',
            'bksda-e2e-legacy-dr',
            'bksda-drive-prodlike',
            'bksda-prodlike-legacy',
        ], true);
    }

    /**
     * @return list<string>
     */
    private static function listLocalStagingLeftovers(): array
    {
        $stagingRoot = self::storageRoot() . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'private' . DIRECTORY_SEPARATOR . 'archive-pending';
        if (! is_dir($stagingRoot)) {
            return [];
        }

        $leftovers = [];
        $it = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($stagingRoot, \FilesystemIterator::SKIP_DOTS)
        );
        foreach ($it as $fileInfo) {
            if ($fileInfo->isFile()) {
                $norm = str_replace('\\', '/', $fileInfo->getPathname());
                $prefix = str_replace('\\', '/', self::storageRoot() . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'private' . DIRECTORY_SEPARATOR);
                $leftovers[] = str_starts_with($norm, $prefix) ? substr($norm, strlen($prefix)) : $norm;
            }
        }

        return $leftovers;
    }

    private static function deleteDirectory(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }
        $normalized = str_replace('\\', '/', $dir);
        if (! str_contains($normalized, '/storage/e2e/') && ! str_contains($normalized, '/storage/prodlike/')) {
            return;
        }
        foreach (scandir($dir) ?: [] as $item) {
            if ($item === '.' || $item === '..') {
                continue;
            }
            $path = $dir . DIRECTORY_SEPARATOR . $item;
            is_dir($path) ? self::deleteDirectory($path) : @unlink($path);
        }
        @rmdir($dir);
    }
}
