<?php

declare(strict_types=1);

namespace Tests\Support\DriveE2E\Stage5;

use App\Support\Security\DrRecoveryGate;
use Aws\S3\S3Client;
use PDO;

/**
 * Backup, Fail-Closed Restore Validation, & DR Authorization Reconciliation Manager
 * untuk profile DISASTER_RECOVERY_E2E (:5446 / :9022 / :8002).
 * Tidak pernah menulis secret plaintext (APP_KEY / password / token) ke disk atau evidence JSON.
 */
final class BackupRestoreDrManager
{
    private string $repoRoot;
    private string $backendRoot;

    public function __construct(string $backendRoot)
    {
        $this->backendRoot = rtrim(str_replace('\\', '/', $backendRoot), '/');
        $this->repoRoot = dirname($this->backendRoot);
    }

    /**
     * @return array<string, string>
     */
    public function parseEnvFile(string $path): array
    {
        if (! is_file($path)) {
            throw new \RuntimeException("Env file tidak ditemukan: {$path}");
        }
        $vars = [];
        foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $t = trim($line);
            if ($t === '' || str_starts_with($t, '#') || ! str_contains($t, '=')) {
                continue;
            }
            [$k, $v] = explode('=', $t, 2);
            $vars[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
        }

        return $vars;
    }

    /**
     * Jalankan backup penuh dari Primary E2E (`bksda-e2e-db` :5445 & `bksda-drive-e2e` :9012)
     * ke `backend/storage/e2e/backups/{$backupId}/` dengan SHA-256 manifest.
     *
     * @return array<string, mixed>
     */
    public function createPrimaryBackup(string $backupId, bool $activeWriteDuringBackup = false, ?callable $concurrentWriter = null): array
    {
        if (! preg_match('/^[A-Za-z0-9_-]{6,64}$/', $backupId)) {
            throw new \InvalidArgumentException("Invalid backup_id: {$backupId}");
        }

        $primaryEnv = $this->parseEnvFile($this->backendRoot . '/.env.e2e');
        $backupDir = $this->backendRoot . '/storage/e2e/backups/' . $backupId;
        $objectsDir = $backupDir . '/objects';
        if (! is_dir($objectsDir)) {
            mkdir($objectsDir, 0775, true);
        }

        $t0 = microtime(true);
        $dumpPath = $backupDir . '/primary_db.dump';

        // 1. PostgreSQL pg_dump custom-format (-Fc) menggunakan superuser di dalam container bksda-e2e-db
        $tDb = microtime(true);
        $this->runCommandToFile(['docker', 'exec', '-i', 'bksda-e2e-db', 'sh', '-c', 'pg_dump -Fc --no-owner --no-privileges -U "$POSTGRES_USER" "$POSTGRES_DB"'], $dumpPath);
        $dbDumpMs = round((microtime(true) - $tDb) * 1000, 2);
        $dumpSha256 = hash_file('sha256', $dumpPath) ?: '';
        if ($dumpSha256 === '' || (int) filesize($dumpPath) < 1024) {
            throw new \RuntimeException('pg_dump gagal menghasilkan dump yang valid.');
        }

        // Simulasi active workload antara PG dump dan S3 snapshot (untuk karakterisasi skew)
        $activeSkewMarker = null;
        if ($activeWriteDuringBackup && $concurrentWriter !== null) {
            $activeSkewMarker = $concurrentWriter();
        }

        // 2. Snapshot seluruh objek bucket bksda-drive-e2e (kecuali marker identitas Primary)
        $tS3 = microtime(true);
        $s3Client = $this->buildS3Client($primaryEnv);
        $bucket = (string) $primaryEnv['DRIVE_BUCKET'];
        $objects = [];
        $params = ['Bucket' => $bucket];
        do {
            $list = $s3Client->listObjectsV2($params);
            foreach ($list['Contents'] ?? [] as $item) {
                $key = (string) $item['Key'];
                if ($key === '.e2e-service-identity.json') {
                    continue;
                }
                $relSafe = sha1($key) . '.bin';
                $localObj = $objectsDir . '/' . $relSafe;
                $s3Client->getObject(['Bucket' => $bucket, 'Key' => $key, 'SaveAs' => $localObj]);
                $objects[] = [
                    'key' => $key,
                    'archive_file' => 'objects/' . $relSafe,
                    'size_bytes' => (int) filesize($localObj),
                    'sha256' => hash_file('sha256', $localObj) ?: '',
                ];
            }
            $params['ContinuationToken'] = $list['NextContinuationToken'] ?? null;
        } while (! empty($params['ContinuationToken']));
        $s3DumpMs = round((microtime(true) - $tS3) * 1000, 2);

        $migrationsCount = (int) trim($this->runPsqlQuery('bksda-e2e-db', 'SELECT count(*) FROM migrations;'));

        $pendingRowsJson = trim($this->runPsqlQuery(
            'bksda-e2e-db',
            "SELECT COALESCE(json_agg(t), '[]'::json) FROM (SELECT source_module, source_id, source_revision_seq, owning_office_unit_id, expected_source_sha256, staging_path FROM drive_archive_pending WHERE status IN ('ARCHIVE_PENDING_QUOTA','ARCHIVE_PENDING_DELIVERY') ORDER BY source_module, source_id, source_revision_seq, id) t;"
        ));
        $expectedPendingRecords = json_decode($pendingRowsJson !== '' ? $pendingRowsJson : '[]', true);
        if (! is_array($expectedPendingRecords)) {
            $expectedPendingRecords = [];
        }

        // 3. Snapshot persistent local staging (archive-pending + archive-ops) dengan SHA-256 inventory
        $localStagingFiles = [];
        $primaryStorageRoot = $this->backendRoot . '/storage/e2e';
        foreach (['app/private/archive-pending', 'app/archive-ops'] as $subDir) {
            $absSubDir = $primaryStorageRoot . '/' . $subDir;
            if (! is_dir($absSubDir)) {
                continue;
            }
            $it = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($absSubDir, \FilesystemIterator::SKIP_DOTS)
            );
            foreach ($it as $fileInfo) {
                if (! $fileInfo->isFile()) {
                    continue;
                }
                $absFile = str_replace('\\', '/', $fileInfo->getPathname());
                $relUnderStorage = ltrim(substr($absFile, strlen(str_replace('\\', '/', $primaryStorageRoot))), '/');
                $archiveName = 'local_staging/' . sha1($relUnderStorage) . '.bin';
                $destFile = $backupDir . '/' . $archiveName;
                if (! is_dir(dirname($destFile))) {
                    mkdir(dirname($destFile), 0775, true);
                }
                copy($absFile, $destFile);
                $localStagingFiles[] = [
                    'storage_rel_path' => $relUnderStorage,
                    'archive_file' => $archiveName,
                    'size_bytes' => (int) filesize($destFile),
                    'sha256' => hash_file('sha256', $destFile) ?: '',
                ];
            }
        }

        $manifest = [
            'manifest_version' => 1,
            'backup_id' => $backupId,
            'created_at' => gmdate('c'),
            'mode' => $activeWriteDuringBackup ? 'active_workload_skew_probe' : 'idle_consistent',
            'source_profile' => 'INTEGRATION_E2E',
            'source_db' => (string) $primaryEnv['DB_DATABASE'],
            'source_bucket' => $bucket,
            'app_key_sha256_fingerprint' => hash('sha256', (string) $primaryEnv['APP_KEY']),
            'schema_migrations_count' => $migrationsCount,
            'db_dump' => [
                'file' => 'primary_db.dump',
                'size_bytes' => (int) filesize($dumpPath),
                'sha256' => $dumpSha256,
            ],
            'objects_count' => count($objects),
            'objects' => $objects,
            'expected_pending_records' => $expectedPendingRecords,
            'local_staging_count' => count($localStagingFiles),
            'local_staging_files' => $localStagingFiles,
            'active_skew_marker' => $activeSkewMarker,
            'timing_ms' => [
                'pg_dump_ms' => $dbDumpMs,
                's3_archive_ms' => $s3DumpMs,
                'total_backup_ms' => round((microtime(true) - $t0) * 1000, 2),
            ],
        ];

        $manifestPath = $backupDir . '/backup-manifest.json';
        file_put_contents($manifestPath . '.tmp', json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        rename($manifestPath . '.tmp', $manifestPath);

        return ['backup_dir' => $backupDir, 'manifest_path' => $manifestPath, 'manifest' => $manifest];
    }

    /**
     * Validasi fail-closed sebelum restore DR dijalankan (8 precondition wajib).
     *
     * @param  array<string, mixed>  $target
     * @return array<string, mixed> Manifest tervalidasi
     */
    public function validateRestorePreconditions(string $backupDir, array $target): array
    {
        $dbHost = (string) ($target['db_host'] ?? '');
        $dbPort = (int) ($target['db_port'] ?? 0);
        $dbName = (string) ($target['db_database'] ?? '');
        $bucket = (string) ($target['drive_bucket'] ?? '');
        $endpoint = (string) ($target['s3_endpoint'] ?? '');
        $profile = (string) ($target['profile'] ?? '');
        $activeWriteLocked = (bool) ($target['target_quiesced'] ?? false);
        $expectedAppKeyFp = (string) ($target['app_key_sha256_fingerprint'] ?? '');
        $minMigrations = (int) ($target['expected_migrations_count'] ?? 0);

        // Check 1: Tolak development DB (:5435 / bksda_superapp) & prod hostname
        if ($dbPort === 5435 || $dbName === 'bksda_superapp' || ! in_array($dbHost, ['127.0.0.1', 'localhost'], true)) {
            throw new \RuntimeException("RESTORE BLOCKED [Check-1 Dev/Prod DB Guard]: target {$dbHost}:{$dbPort}/{$dbName}");
        }
        // Check 2: Tolak development/prod bucket (bksda-drive, bksda, :9002)
        if ($bucket === 'bksda-drive' || $bucket === 'bksda' || str_contains($endpoint, ':9002')) {
            throw new \RuntimeException("RESTORE BLOCKED [Check-2 Dev/Prod Bucket Guard]: bucket={$bucket} endpoint={$endpoint}");
        }
        // Check 3: Tolak cross-profile restore ke Primary E2E (:5445 / bksda-drive-e2e)
        if ($profile !== 'DISASTER_RECOVERY_E2E' || $dbPort !== 5446 || $dbName !== 'bksda_superapp_e2e_dr' || $bucket !== 'bksda-drive-e2e-dr' || str_contains($endpoint, ':9012')) {
            throw new \RuntimeException("RESTORE BLOCKED [Check-3 Cross-Profile Guard]: target harus DISASTER_RECOVERY_E2E (:5446 / bksda-drive-e2e-dr), bukan Primary (:5445 / :9012).");
        }
        // Check 8: Precondition tulis aktif / lock quiescence
        if (! $activeWriteLocked) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-8 Quiescence Guard]: target DR tidak dalam status write-quiesced.');
        }

        // Check 6: Manifest ada dan valid
        $manifestPath = rtrim(str_replace('\\', '/', $backupDir), '/') . '/backup-manifest.json';
        if (! is_file($manifestPath)) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-6 Manifest Missing]: backup-manifest.json tidak ditemukan.');
        }
        $manifest = json_decode((string) file_get_contents($manifestPath), true);
        if (! is_array($manifest) || empty($manifest['db_dump']['file']) || empty($manifest['db_dump']['sha256']) || ! is_array($manifest['objects'] ?? null)) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-6 Manifest Invalid]: struktur backup-manifest.json rusak.');
        }

        // Check 7: APP_KEY fingerprint & schema compatibility
        if ($expectedAppKeyFp === '' || ($manifest['app_key_sha256_fingerprint'] ?? '') !== $expectedAppKeyFp) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-7 APP_KEY Mismatch]: fingerprint APP_KEY tidak cocok.');
        }
        if ($minMigrations > 0 && (int) ($manifest['schema_migrations_count'] ?? 0) !== $minMigrations) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-7 Schema Mismatch]: jumlah migrasi manifest tidak kompatibel.');
        }

        // Check 4: Integritas SHA-256 pg_dump
        $dumpFile = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . $manifest['db_dump']['file'];
        $actualDumpSha = is_file($dumpFile) ? (hash_file('sha256', $dumpFile) ?: '') : '';
        if ($actualDumpSha === '' || $actualDumpSha !== $manifest['db_dump']['sha256']) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-4 Dump Corrupted]: checksum pg_dump tidak cocok.');
        }

        // Check 5: Integritas SHA-256 seluruh objek arsip S3
        foreach ($manifest['objects'] as $obj) {
            $objPath = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . (string) ($obj['archive_file'] ?? '');
            $sha = is_file($objPath) ? (hash_file('sha256', $objPath) ?: '') : '';
            if ($sha === '' || $sha !== (string) ($obj['sha256'] ?? '')) {
                throw new \RuntimeException('RESTORE BLOCKED [Check-5 Object Corrupted]: checksum objek ' . ($obj['key'] ?? '?') . ' gagal.');
            }
        }

        // Check 5b: Integritas SHA-256 local persistent staging & archive-ops (count + hash + op manifest JSON + expected pending)
        $localStagingEntries = $manifest['local_staging_files'] ?? [];
        if (! is_array($localStagingEntries)) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-5b Local Staging Invalid]: local_staging_files bukan array.');
        }
        if (array_key_exists('local_staging_count', $manifest) && (int) $manifest['local_staging_count'] !== count($localStagingEntries)) {
            throw new \RuntimeException('RESTORE BLOCKED [Check-5b Local Staging Count Mismatch]: local_staging_count tidak cocok dengan jumlah local_staging_files.');
        }
        $stagingByRel = [];
        foreach ($localStagingEntries as $stg) {
            $rel = ltrim(str_replace('\\', '/', (string) ($stg['storage_rel_path'] ?? '')), '/');
            $stgPath = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . (string) ($stg['archive_file'] ?? '');
            $sha = is_file($stgPath) ? (hash_file('sha256', $stgPath) ?: '') : '';
            if ($sha === '' || $sha !== (string) ($stg['sha256'] ?? '')) {
                throw new \RuntimeException('RESTORE BLOCKED [Check-5b Local Staging Corrupted]: checksum berkas staging ' . ($stg['storage_rel_path'] ?? '?') . ' gagal.');
            }
            if (isset($stg['size_bytes']) && (int) filesize($stgPath) !== (int) $stg['size_bytes']) {
                throw new \RuntimeException('RESTORE BLOCKED [Check-5b Local Staging Size Mismatch]: ukuran berkas staging ' . ($stg['storage_rel_path'] ?? '?') . ' tidak cocok.');
            }
            if (str_starts_with($rel, 'app/archive-ops/') && str_ends_with($rel, '.json')) {
                $decodedOp = json_decode((string) file_get_contents($stgPath), true);
                if (! is_array($decodedOp)) {
                    throw new \RuntimeException("RESTORE BLOCKED [Check-5b Local Staging Corrupt OpManifest]: {$rel} bukan JSON valid.");
                }
            }
            if ($rel !== '') {
                $stagingByRel[$rel] = $stg;
            }
        }
        foreach ((array) ($manifest['expected_pending_records'] ?? []) as $expRec) {
            $expRel = ltrim((string) ($expRec['staging_path'] ?? ''), '/');
            if ($expRel === '') {
                continue;
            }
            $expectedPrivateRel = str_starts_with($expRel, 'app/private/') ? $expRel : 'app/private/' . $expRel;
            if (! isset($stagingByRel[$expectedPrivateRel])) {
                throw new \RuntimeException("RESTORE BLOCKED [Check-5b Local Staging Missing Expected Entry]: {$expectedPrivateRel} tidak ada pada snapshot.");
            }
            $hasOpManifest = false;
            foreach (array_keys($stagingByRel) as $relKey) {
                if (str_starts_with($relKey, 'app/archive-ops/staging_') && str_ends_with($relKey, '.json')) {
                    $hasOpManifest = true;
                    break;
                }
            }
            if (! $hasOpManifest) {
                throw new \RuntimeException('RESTORE BLOCKED [Check-5b Local Staging Missing OpManifest]: tidak ada berkas app/archive-ops/staging_*.json.');
            }
        }

        return $manifest;
    }

    /**
     * Restore tervalidasi ke Postgres DR (:5446) dan RustFS DR (:9022), mempertahankan marker & least-privilege DB.
     *
     * @return array<string, mixed>
     */
    public function restoreBackupToDr(string $backupDir): array
    {
        $drEnv = $this->parseEnvFile($this->backendRoot . '/.env.e2e.dr');
        $manifest = $this->validateRestorePreconditions($backupDir, [
            'profile' => 'DISASTER_RECOVERY_E2E',
            'db_host' => (string) $drEnv['DB_HOST'],
            'db_port' => (int) $drEnv['DB_PORT'],
            'db_database' => (string) $drEnv['DB_DATABASE'],
            'drive_bucket' => (string) $drEnv['DRIVE_BUCKET'],
            's3_endpoint' => (string) $drEnv['AWS_ENDPOINT'],
            'app_key_sha256_fingerprint' => hash('sha256', (string) $drEnv['APP_KEY']),
            'expected_migrations_count' => (int) trim($this->runPsqlQuery('bksda-e2e-db', 'SELECT count(*) FROM migrations;')),
            'target_quiesced' => true,
        ]);

        // 1. Restore schema + data ke PostgreSQL DR menggunakan docker exec psql/pg_restore + terapkan ulang comment & privilege SG-05/06/07
        $tDbStart = microtime(true);
        $this->runPsqlQuery('bksda-e2e-db-dr', 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');

        $dumpFile = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . $manifest['db_dump']['file'];
        $this->runFileIntoCommand($dumpFile, ['docker', 'exec', '-i', 'bksda-e2e-db-dr', 'sh', '-c', 'pg_restore --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"']);

        $hardenSql = <<<'SQL'
COMMENT ON DATABASE bksda_superapp_e2e_dr IS 'bksda-drive-e2e-db-dr-v1';
REVOKE ALL ON DATABASE bksda_superapp_e2e_dr FROM PUBLIC;
REVOKE ALL ON DATABASE postgres FROM PUBLIC;
REVOKE ALL ON DATABASE template1 FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE bksda_superapp_e2e_dr TO bksda_e2e_dr;
GRANT USAGE ON SCHEMA public TO bksda_e2e_dr;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bksda_e2e_dr;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bksda_e2e_dr;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bksda_e2e_dr;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO bksda_e2e_dr;
SQL;
        $this->runPsqlQuery('bksda-e2e-db-dr', $hardenSql);
        $dbRestoreMs = round((microtime(true) - $tDbStart) * 1000, 2);

        // 2. Sinkronisasi objek S3 ke bksda-drive-e2e-dr (pertahankan .e2e-service-identity.json DR)
        $tS3Start = microtime(true);
        $drS3 = $this->buildS3Client($drEnv);
        $drBucket = (string) $drEnv['DRIVE_BUCKET'];

        // Hapus objek non-identity sebelumnya pada bucket DR agar restore bersih
        $existing = $drS3->listObjectsV2(['Bucket' => $drBucket]);
        foreach ($existing['Contents'] ?? [] as $item) {
            $k = (string) $item['Key'];
            if ($k !== '.e2e-service-identity.json') {
                $drS3->deleteObject(['Bucket' => $drBucket, 'Key' => $k]);
            }
        }

        $restoredObjects = 0;
        foreach ($manifest['objects'] as $obj) {
            $key = (string) $obj['key'];
            $localObj = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . (string) $obj['archive_file'];
            $fh = fopen($localObj, 'rb');
            $drS3->putObject(['Bucket' => $drBucket, 'Key' => $key, 'Body' => $fh]);
            if (is_resource($fh)) {
                fclose($fh);
            }
            $restoredObjects++;
        }
        $s3RestoreMs = round((microtime(true) - $tS3Start) * 1000, 2);

        // 2b. Sinkronisasi berkas local persistent staging (archive-pending + archive-ops) ke DR storage
        $drStorageRoot = $this->backendRoot . '/storage/e2e/dr';
        foreach (['app/private/archive-pending', 'app/archive-ops'] as $subDir) {
            $absDrSubDir = $drStorageRoot . '/' . $subDir;
            if (is_dir($absDrSubDir)) {
                $it = new \RecursiveIteratorIterator(
                    new \RecursiveDirectoryIterator($absDrSubDir, \FilesystemIterator::SKIP_DOTS),
                    \RecursiveIteratorIterator::CHILD_FIRST
                );
                foreach ($it as $entry) {
                    $entry->isDir() ? @rmdir($entry->getPathname()) : @unlink($entry->getPathname());
                }
            }
        }
        $restoredLocalStaging = 0;
        foreach ($manifest['local_staging_files'] ?? [] as $stg) {
            $rel = ltrim(str_replace('\\', '/', (string) ($stg['storage_rel_path'] ?? '')), '/');
            if ($rel === '' || str_contains($rel, '..')) {
                continue;
            }
            $src = rtrim(str_replace('\\', '/', $backupDir), '/') . '/' . (string) ($stg['archive_file'] ?? '');
            $dest = $drStorageRoot . '/' . $rel;
            if (! is_dir(dirname($dest))) {
                mkdir(dirname($dest), 0775, true);
            }
            copy($src, $dest);
            @chmod($dest, 0640);
            $restoredLocalStaging++;
        }

        // Fail-closed 6D: pg_restore tidak boleh membuka layanan secara otomatis -> langsung kunci Recovery Gate
        $this->clearDrGateStateFiles();
        $enterGate = $this->runDrArtisanCommand('drive:dr-reconcile', [
            '--enter-recovery' => true,
            '--operator' => 'dr-restore-pipeline',
            '--target-env' => (string) ($drEnv['APP_ENV'] ?? 'e2e'),
            '--target-db' => (string) $drEnv['DB_DATABASE'],
        ]);
        if (($enterGate['status'] ?? 1) !== 0) {
            throw new \RuntimeException('FAIL-CLOSED: Gagal mengunci DR Recovery Gate pasca pg_restore: ' . json_encode($enterGate));
        }

        return [
            'ok' => true,
            'db_restore_ms' => $dbRestoreMs,
            's3_restore_ms' => $s3RestoreMs,
            'restored_objects' => $restoredObjects,
            'restored_local_staging_files' => $restoredLocalStaging,
            'recovery_gate_locked' => true,
        ];
    }

    public function clearDrGateStateFiles(): void
    {
        $drAppDir = $this->backendRoot . '/storage/e2e/dr/app';
        if (! is_dir($drAppDir)) {
            return;
        }
        foreach (glob($drAppDir . '/dr-recovery-gate-*.json*') ?: [] as $f) {
            if (is_file($f)) {
                @unlink($f);
            }
        }
    }

    /**
     * @param  array<string, mixed>  $authoritativeState
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    public function buildSignedDrManifest(
        array $authoritativeState,
        string $signingKey,
        int $sequence,
        string $manifestId,
        array $overrides = []
    ): array {
        $drEnv = $this->parseEnvFile($this->backendRoot . '/.env.e2e.dr');
        $nowIso = gmdate('c');
        $expIso = gmdate('c', time() + 3600);

        $payload = array_merge([
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => $manifestId,
            'sequence' => $sequence,
            'previous_sequence' => max(0, $sequence - 1),
            'source_env' => 'e2e_primary',
            'target_env' => (string) ($drEnv['APP_ENV'] ?? 'e2e'),
            'target_db_identity' => (string) $drEnv['DB_DATABASE'],
            'generated_at' => $nowIso,
            'expires_at' => $expIso,
            'token_revocation_cutoff' => $authoritativeState['captured_at'] ?? $nowIso,
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint((string) $drEnv['APP_KEY']),
            'completeness_status' => 'COMPLETE',
            'authoritative_cutoff_id' => 'e2e-cutoff-' . $manifestId,
            'authoritative_cutoff_seq' => max(1, $sequence),
            'users' => $authoritativeState['users'] ?? [],
            'unit_members' => $authoritativeState['unit_members'] ?? [],
            'unit_member_user_ids' => $authoritativeState['unit_member_user_ids'] ?? [],
            'unit_member_removals' => $authoritativeState['unit_member_removals'] ?? [],
            'employees' => $authoritativeState['employees'] ?? [],
            'deleted_share_ids' => $authoritativeState['deleted_share_ids'] ?? [],
            'restricted_folder_ids' => $authoritativeState['restricted_folder_ids'] ?? [],
            'deactivated_location_ids' => $authoritativeState['deactivated_location_ids'] ?? [],
            'handed_over_folders' => $authoritativeState['handed_over_folders'] ?? [],
            'handed_over_files' => $authoritativeState['handed_over_files'] ?? [],
            'force_deleted_files' => $authoritativeState['force_deleted_files'] ?? [],
        ], $overrides);

        return DrRecoveryGate::signManifest($payload, $signingKey);
    }

    /**
     * Eksekusi command Artisan secara langsung pada profil terisolasi DISASTER_RECOVERY_E2E (:5446 / :9022).
     *
     * @param  array<string, mixed>  $args
     * @param  array<string, string>  $envOverrides
     * @return array<string, mixed>
     */
    public function runDrArtisanCommand(string $command, array $args = [], array $envOverrides = []): array
    {
        $workerScript = $this->backendRoot . '/tests/Support/DriveE2E/Stage5/concurrency_worker.php';
        $minEnv = [];
        foreach (['SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'PATH', 'PATHEXT'] as $k) {
            $v = getenv($k);
            if ($v !== false && $v !== '') {
                $minEnv[$k] = $v;
            }
        }

        $specJson = json_encode([
            'label' => 'dr-artisan-' . $command,
            'profile' => 'DISASTER_RECOVERY_E2E',
            'action' => 'artisan',
            'command' => $command,
            'args' => $args,
            'env_overrides' => $envOverrides,
        ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

        $proc = proc_open(
            [PHP_BINARY, '-d', 'variables_order=EGPCS', $workerScript],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            $this->backendRoot,
            $minEnv
        );
        if (! is_resource($proc)) {
            throw new \RuntimeException("Gagal menjalankan worker DR artisan untuk {$command}.");
        }

        fwrite($pipes[0], $specJson);
        fclose($pipes[0]);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exit = proc_close($proc);

        $lines = array_values(array_filter(array_map('trim', explode("\n", trim($out))), static fn (string $l): bool => $l !== ''));
        $decoded = $lines !== [] ? json_decode($lines[count($lines) - 1], true) : null;
        if (! is_array($decoded)) {
            throw new \RuntimeException("Worker DR artisan {$command} output tidak valid (exit={$exit}): {$err} {$out}");
        }

        return $decoded;
    }

    public function connectDrAppPdo(): PDO
    {
        $drEnv = $this->parseEnvFile($this->backendRoot . '/.env.e2e.dr');
        $dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s', $drEnv['DB_HOST'], (int) $drEnv['DB_PORT'], $drEnv['DB_DATABASE']);
        return new PDO($dsn, $drEnv['DB_USERNAME'], $drEnv['DB_PASSWORD'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }

    /**
     * @param  array<string, string>  $env
     */
    public function buildS3Client(array $env): S3Client
    {
        return new S3Client([
            'version' => 'latest',
            'region' => (string) ($env['AWS_DEFAULT_REGION'] ?? 'us-east-1'),
            'endpoint' => (string) $env['AWS_ENDPOINT'],
            'use_path_style_endpoint' => true,
            'http' => ['connect_timeout' => 5, 'timeout' => 30],
            'credentials' => [
                'key' => (string) $env['AWS_ACCESS_KEY_ID'],
                'secret' => (string) $env['AWS_SECRET_ACCESS_KEY'],
            ],
        ]);
    }

    private function runPsqlQuery(string $containerName, string $sql): string
    {
        if (! in_array($containerName, ['bksda-e2e-db', 'bksda-e2e-db-dr'], true)) {
            throw new \InvalidArgumentException("Container not allowed: {$containerName}");
        }
        $proc = proc_open(
            ['docker', 'exec', '-i', $containerName, 'sh', '-c', 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes
        );
        fwrite($pipes[0], $sql);
        fclose($pipes[0]);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $code = proc_close($proc);
        if ($code !== 0) {
            throw new \RuntimeException("psql ({$containerName}) failed ({$code}): {$err}");
        }
        return $out;
    }

    /**
     * @param  list<string>  $cmd
     */
    private function runCommandToFile(array $cmd, string $outFile): void
    {
        $fh = fopen($outFile, 'wb');
        $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => $fh, 2 => ['pipe', 'w']], $pipes);
        fclose($pipes[0]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[2]);
        $code = proc_close($proc);
        fclose($fh);
        if ($code !== 0) {
            throw new \RuntimeException("Command failed ({$code}): {$err}");
        }
    }

    /**
     * @param  list<string>  $cmd
     */
    private function runFileIntoCommand(string $inFile, array $cmd): void
    {
        $fh = fopen($inFile, 'rb');
        $proc = proc_open($cmd, [0 => $fh, 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $code = proc_close($proc);
        fclose($fh);
        if ($code !== 0) {
            throw new \RuntimeException("Restore command failed ({$code}): {$err} {$out}");
        }
    }
}
