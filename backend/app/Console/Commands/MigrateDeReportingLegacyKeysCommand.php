<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class MigrateDeReportingLegacyKeysCommand extends Command
{
    protected $signature = 'drive:migrate-dereporting-keys
                            {--dry-run : Simulasi migrasi key S3 legacy DeReporting tanpa mengubah DB atau object storage}
                            {--apply : Salin objek ke key kanonik, verifikasi SHA-256, perbarui metadata, lalu hapus key lama secara aman}
                            {--manifest= : Path output file manifest JSON kustom}
                            {--rollback= : Path file manifest JSON untuk mengembalikan objek dan key DB ke posisi sebelum migrasi}
                            {--checkpoint= : Path file checkpoint progres migrasi resumable}
                            {--confirm-production : Konfirmasi eksplisit opsional}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Token konfirmasi production (<env>:<host>:<port>:<db>)}
                            {--plan-checksum= : Checksum SHA-256 rencana dari --dry-run (wajib untuk --apply pada production)}';

    protected $description = 'Migrasi idempoten key S3 legacy DeReporting menuju path kanonik units/{unitSlug}/dereporting/{formSlug}/... dengan verifikasi SHA-256.';

    public function handle(): int
    {
        $rollbackPath = $this->option('rollback');
        $isApply = (bool) $this->option('apply');
        $isDryRun = ! $isApply && ! $rollbackPath;

        try {
            $verifiedTarget = TargetEnvironmentGuard::assertPreConnection('drive:migrate-dereporting-keys', $this->options(), ! $isDryRun);
            TargetEnvironmentGuard::assertRuntimeIdentity('drive:migrate-dereporting-keys', $verifiedTarget);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        if (DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:migrate-dereporting-keys diblokir saat DR Recovery Gate aktif.');

            return self::FAILURE;
        }

        if ($rollbackPath) {
            return $this->handleRollback((string) $rollbackPath);
        }

        $manifest = [
            'version' => 'dereporting-keys-migration-v1',
            'executed_at' => now()->toIso8601String(),
            'mode' => $isDryRun ? 'dry_run' : 'apply',
            'changes' => [],
            'manual_review_items' => [],
            'summary' => [
                'scanned' => 0,
                'already_canonical' => 0,
                'migrated' => 0,
                'manual_review_required' => 0,
            ],
        ];

        $disk = Storage::disk('drive');
        $unitsById = DriveUnit::all()->keyBy('id');

        $candidates = DriveFile::withTrashed()
            ->where(function ($q): void {
                $q->where('source_module', 'dereporting')
                    ->orWhere('s3_key', 'like', 'dereporting/%')
                    ->orWhere('s3_key', 'like', '%/dereporting/%');
            })
            ->orderBy('id')
            ->get();

        $plannedOperations = [];
        foreach ($candidates as $file) {
            $manifest['summary']['scanned']++;
            $oldKey = (string) $file->s3_key;
            $unitId = $file->unit_id ? (int) $file->unit_id : null;
            if (! $unitId && $file->folder_id) {
                $unitId = DriveFolder::withTrashed()->where('id', $file->folder_id)->value('unit_id');
                $unitId = $unitId ? (int) $unitId : null;
            }
            $unit = $unitId ? $unitsById->get($unitId) : null;
            if (! $unit || trim((string) $unit->slug) === '') {
                $this->flagManualReview($manifest, $file, 'missing_or_unknown_unit');
                continue;
            }

            $formSlug = $this->resolveFormSlug($file, $oldKey);
            if ($formSlug === null) {
                $this->flagManualReview($manifest, $file, 'unresolvable_form_slug');
                continue;
            }

            $expectedPrefix = "units/{$unit->slug}/dereporting/{$formSlug}/";
            if (str_starts_with($oldKey, "units/{$unit->slug}/dereporting/")) {
                $manifest['summary']['already_canonical']++;
                continue;
            }

            $basename = basename($oldKey);
            if ($basename === '' || $basename === '.' || $basename === '..') {
                $this->flagManualReview($manifest, $file, 'invalid_source_basename');
                continue;
            }

            $targetKey = $expectedPrefix . $basename;
            $collision = DriveFile::withTrashed()
                ->where('s3_key', $targetKey)
                ->where('id', '!=', $file->id)
                ->exists();
            if ($collision) {
                $this->flagManualReview($manifest, $file, 'target_s3_key_collision');
                continue;
            }

            $sourceSha = $this->streamSha256($disk, $oldKey);
            if ($sourceSha === null) {
                $this->flagManualReview($manifest, $file, 'source_object_missing_in_storage');
                continue;
            }

            if ($file->content_sha256 && ! hash_equals(strtolower((string) $file->content_sha256), $sourceSha)) {
                $this->flagManualReview($manifest, $file, 'source_sha256_mismatch');
                continue;
            }

            $manifest['summary']['migrated']++;
            $entry = [
                'file_id' => (int) $file->id,
                'unit_id' => (int) $unit->id,
                'before_s3_key' => $oldKey,
                'after_s3_key' => $targetKey,
                'sha256' => $sourceSha,
            ];
            $plannedOperations[] = ['file' => $file, 'unit' => $unit, 'entry' => $entry];
            if ($isDryRun) {
                $manifest['changes'][] = $entry;
            }
        }

        $canonicalPlan = TargetEnvironmentGuard::buildCanonicalPlan(
            'drive:migrate-dereporting-keys',
            'dereporting_legacy_keys_migration',
            $verifiedTarget,
            [
                'operations' => array_values(array_map(
                    static fn (array $op): array => (array) ($op['entry'] ?? []),
                    $plannedOperations
                )),
            ],
            [
                'summary' => $manifest['summary'],
            ],
            (string) $manifest['version']
        );

        $manifest['plan_checksum'] = TargetEnvironmentGuard::computePlanChecksum($canonicalPlan);

        if (! $isDryRun) {
            try {
                TargetEnvironmentGuard::verifyPlanChecksumIfRequired(
                    'drive:migrate-dereporting-keys',
                    $canonicalPlan,
                    (string) ($this->option('plan-checksum') ?? '')
                );
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }

            $checkpointPath = $this->resolveCheckpointPath();
            $checkpointState = $this->readCheckpoint($checkpointPath);
            $completedIds = array_flip(array_map('intval', (array) ($checkpointState['completed_file_ids'] ?? [])));

            foreach ($plannedOperations as $op) {
                /** @var DriveFile $file */
                $file = $op['file'];
                /** @var DriveUnit $unit */
                $unit = $op['unit'];
                $entry = $op['entry'];
                $oldKey = (string) $entry['before_s3_key'];
                $targetKey = (string) $entry['after_s3_key'];
                $sourceSha = (string) $entry['sha256'];

                if (isset($completedIds[(int) $file->id]) && (string) $file->s3_key === $targetKey) {
                    continue;
                }

                if (! $this->copyAndVerifyObject($disk, $oldKey, $targetKey, $sourceSha)) {
                    $this->flagManualReview($manifest, $file, 'target_copy_verification_failed');
                    $manifest['summary']['migrated']--;
                    continue;
                }

                DB::transaction(function () use ($file, $unit, $targetKey, $sourceSha): void {
                    DriveFile::withTrashed()
                        ->where('id', $file->id)
                        ->update([
                            'unit_id' => $unit->id,
                            's3_key' => $targetKey,
                            'content_sha256' => $sourceSha,
                            'updated_at' => now(),
                        ]);
                });

                // Penghapusan legacy S3 key dijalankan strictly pasca-commit DB & verifikasi tidak ada referensi tersisa.
                $stillReferenced = DriveFile::withTrashed()->where('s3_key', $oldKey)->exists();
                if (! $stillReferenced && $oldKey !== $targetKey) {
                    try {
                        $disk->delete($oldKey);
                    } catch (\Throwable) {
                    }
                }

                $completedIds[(int) $file->id] = true;
                $this->writeCheckpoint($checkpointPath, [
                    'version' => 'dereporting-keys-checkpoint-v1',
                    'plan_checksum' => $manifest['plan_checksum'],
                    'last_completed_file_id' => (int) $file->id,
                    'completed_file_ids' => array_values(array_map('intval', array_keys($completedIds))),
                    'updated_at' => now()->toIso8601String(),
                ]);

                DriveAccess::recordAudit(null, null, 'Drive DeReporting Legacy Key Migrated', [
                    'file_id' => (int) $file->id,
                    'office_scope' => (int) $unit->id,
                    'sha256' => $sourceSha,
                    'result' => 'migrated',
                ]);

                $manifest['changes'][] = $entry;
            }
            $manifest['checkpoint_path'] = $checkpointPath;
        }

        $manifestPath = $this->writeManifest($manifest, $this->option('manifest'));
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
            $this->error("Format JSON manifest tidak valid: {$manifestPath}");

            return self::FAILURE;
        }

        $disk = Storage::disk('drive');
        $reverted = 0;

        foreach (array_reverse((array) ($manifest['changes'] ?? [])) as $entry) {
            $fileId = (int) ($entry['file_id'] ?? 0);
            $beforeKey = (string) ($entry['before_s3_key'] ?? '');
            $afterKey = (string) ($entry['after_s3_key'] ?? '');
            $expectedSha = strtolower((string) ($entry['sha256'] ?? ''));

            if ($fileId <= 0 || $beforeKey === '' || $afterKey === '' || $expectedSha === '') {
                continue;
            }

            if (! $this->copyAndVerifyObject($disk, $afterKey, $beforeKey, $expectedSha)) {
                $this->error("FAIL-CLOSED: Gagal memulihkan objek rollback {$afterKey} -> {$beforeKey}.");

                return self::FAILURE;
            }

            DB::transaction(function () use ($fileId, $beforeKey): void {
                DriveFile::withTrashed()
                    ->where('id', $fileId)
                    ->update(['s3_key' => $beforeKey, 'updated_at' => now()]);
            });

            if ($afterKey !== $beforeKey && ! DriveFile::withTrashed()->where('s3_key', $afterKey)->exists()) {
                try {
                    $disk->delete($afterKey);
                } catch (\Throwable) {
                }
            }
            $reverted++;
        }

        DriveAccess::recordAudit(null, null, 'Drive DeReporting Legacy Key Rolled Back', [
            'reverted' => $reverted,
            'manifest' => basename($manifestPath),
            'result' => 'rolled_back',
        ]);

        $this->line(json_encode([
            'mode' => 'rollback',
            'manifest_path' => $manifestPath,
            'reverted' => $reverted,
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function resolveFormSlug(DriveFile $file, string $key): ?string
    {
        if (preg_match('~^(?:units/[^/]+/)?dereporting/([A-Za-z0-9._-]+)/~', $key, $m)) {
            return $m[1];
        }

        if ($file->folder_id && Schema::hasTable('dr_forms')) {
            $folder = DriveFolder::withTrashed()->find($file->folder_id);
            $probeFolderIds = array_filter([$folder?->id, $folder?->parent_id]);
            if ($probeFolderIds !== []) {
                $slug = DynamicForm::whereIn('drive_folder_id', $probeFolderIds)->value('slug');
                if (is_string($slug) && $slug !== '') {
                    return $slug;
                }
            }
        }

        if (str_starts_with($key, 'dereporting/')) {
            return 'umum';
        }

        return null;
    }

    private function flagManualReview(array &$manifest, DriveFile $file, string $reason): void
    {
        $manifest['summary']['manual_review_required']++;
        $manifest['manual_review_items'][] = [
            'file_id' => (int) $file->id,
            's3_key' => (string) $file->s3_key,
            'status' => 'MANUAL_REVIEW_REQUIRED',
            'reason' => $reason,
        ];
    }

    private function copyAndVerifyObject(
        \Illuminate\Contracts\Filesystem\Filesystem $disk,
        string $sourceKey,
        string $targetKey,
        string $expectedSha256
    ): bool {
        if ($sourceKey === $targetKey) {
            return $this->streamSha256($disk, $targetKey) === $expectedSha256;
        }

        $stream = $disk->readStream($sourceKey);
        if (! is_resource($stream)) {
            return false;
        }

        try {
            $ok = $disk->writeStream($targetKey, $stream);
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        if (! $ok) {
            return false;
        }

        return $this->streamSha256($disk, $targetKey) === strtolower($expectedSha256);
    }

    private function streamSha256(\Illuminate\Contracts\Filesystem\Filesystem $disk, string $key): ?string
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
            try {
                $ctx = hash_init('sha256');
                while (! feof($stream)) {
                    $chunk = fread($stream, 65536);
                    if ($chunk !== false && $chunk !== '') {
                        hash_update($ctx, $chunk);
                    }
                }

                return hash_final($ctx);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        } catch (\Throwable) {
            return null;
        }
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
        $prefix = $manifest['mode'] === 'dry_run' ? 'dereporting-keys-dryrun-' : 'dereporting-keys-manifest-';
        $target = $dir . DIRECTORY_SEPARATOR . $prefix . date('Ymd_His') . '_' . bin2hex(random_bytes(3)) . '.json';
        $tmp = $target . '.tmp';
        file_put_contents($tmp, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
        rename($tmp, $target);

        return $target;
    }

    private function resolveCheckpointPath(): string
    {
        $opt = trim((string) ($this->option('checkpoint') ?? ''));
        if ($opt !== '') {
            return $opt;
        }
        $isE2e = getenv('E2E_PROFILE') !== false || is_dir(storage_path('e2e/runs'));
        $dir = $isE2e ? storage_path('e2e/runs') : storage_path('app/drive-migrations');

        return $dir . DIRECTORY_SEPARATOR . 'dereporting-keys-checkpoint.json';
    }

    /**
     * @return array<string, mixed>
     */
    private function readCheckpoint(string $path): array
    {
        if (! is_file($path)) {
            return [];
        }
        $decoded = json_decode((string) @file_get_contents($path), true);

        return is_array($decoded) ? $decoded : [];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function writeCheckpoint(string $path, array $data): void
    {
        $dir = dirname($path);
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $tmp = $path . '.tmp';
        file_put_contents($tmp, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
        rename($tmp, $path);
    }
}
