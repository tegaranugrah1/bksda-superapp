<?php

declare(strict_types=1);

namespace App\Support\Security;

use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Fail-closed Disaster Recovery Gate & signed-manifest verification store (Workstream 6D Opsi B).
 * State disimpan DI LUAR database hasil restore sehingga pg_restore atau restart runtime tidak membuka akses.
 */
final class DrRecoveryGate
{
    public const MANIFEST_VERSION = '1.0';
    public const BOOTSTRAP_MODES = ['fresh_install', 'existing_adoption'];
    public const LOCK_ADVISORY_INTERLOCK_KEY = 7042006;

    /** @var array<string, array{level: 'ex'|'sh', depth: int, handle: resource|null}> */
    private static array $heldStateLocks = [];

    private static ?string $testFaultMode = null;
    private static ?string $testFaultTarget = null;

    public static function stateFilePath(): string
    {
        $override = $_ENV['DRIVE_DR_RECOVERY_STATE_PATH']
            ?? $_SERVER['DRIVE_DR_RECOVERY_STATE_PATH']
            ?? getenv('DRIVE_DR_RECOVERY_STATE_PATH');

        if (is_string($override) && trim($override) !== '') {
            return trim($override);
        }

        $dbHash = substr(sha1(self::databaseIdentityKey()), 0, 12);

        return storage_path("app/dr-recovery-gate-{$dbHash}.json");
    }

    public static function initMarkerPath(): string
    {
        $statePath = self::stateFilePath();

        return dirname($statePath) . DIRECTORY_SEPARATOR . basename($statePath, '.json') . '.init-marker.json';
    }

    public static function interlockFilePath(): string
    {
        $override = $_ENV['DRIVE_DR_INTERLOCK_PATH']
            ?? $_SERVER['DRIVE_DR_INTERLOCK_PATH']
            ?? getenv('DRIVE_DR_INTERLOCK_PATH');

        if (is_string($override) && trim($override) !== '') {
            return trim($override);
        }

        $statePath = self::stateFilePath();

        return dirname($statePath) . DIRECTORY_SEPARATOR . basename($statePath, '.json') . '.interlock.json';
    }

    public static function lockFilePath(): string
    {
        $statePath = self::stateFilePath();

        return dirname($statePath) . DIRECTORY_SEPARATOR . basename($statePath, '.json') . '.lock';
    }

    public static function setTestFaultMode(?string $mode, ?string $targetPath = null): void
    {
        if (! app()->runningUnitTests() && ! app()->environment(['testing', 'e2e'])) {
            throw new \RuntimeException('setTestFaultMode hanya diizinkan pada environment uji.');
        }

        self::$testFaultMode = $mode;
        self::$testFaultTarget = $targetPath;
    }

    public static function isProductionEnvironment(): bool
    {
        $env = $_ENV['APP_ENV']
            ?? $_SERVER['APP_ENV']
            ?? getenv('APP_ENV');
        if (is_string($env) && trim($env) !== '') {
            return strtolower(trim($env)) === 'production';
        }

        return function_exists('app') && app()->environment('production');
    }

    public static function resolveStateHmacKey(?string $explicitKey = null): string
    {
        if (is_string($explicitKey) && trim($explicitKey) !== '') {
            return trim($explicitKey);
        }

        $envKey = $_ENV['DRIVE_DR_STATE_HMAC_KEY']
            ?? $_SERVER['DRIVE_DR_STATE_HMAC_KEY']
            ?? getenv('DRIVE_DR_STATE_HMAC_KEY');

        return is_string($envKey) ? trim($envKey) : '';
    }

    public static function validateStateHmacKey(?string $explicitKey = null, ?string $manifestKey = null): ?string
    {
        $stateKey = self::resolveStateHmacKey($explicitKey);
        if ($stateKey === '' || strlen($stateKey) < 16) {
            return 'state_hmac_key_missing';
        }

        $appKeys = [
            trim((string) config('app.key', '')),
            trim((string) ($_ENV['APP_KEY'] ?? $_SERVER['APP_KEY'] ?? getenv('APP_KEY') ?: '')),
        ];
        foreach ($appKeys as $ak) {
            if ($ak === '') {
                continue;
            }
            if (hash_equals($ak, $stateKey)) {
                return 'state_hmac_key_equals_app_key';
            }
            if (str_starts_with($ak, 'base64:')) {
                $raw = base64_decode(substr($ak, 7), true);
                if (is_string($raw) && $raw !== '' && hash_equals($raw, $stateKey)) {
                    return 'state_hmac_key_equals_app_key';
                }
            }
        }

        $mKey = is_string($manifestKey) && trim($manifestKey) !== ''
            ? trim($manifestKey)
            : trim((string) ($_ENV['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY') ?: ''));
        if ($mKey !== '' && hash_equals($mKey, $stateKey)) {
            return 'state_hmac_key_equals_manifest_key';
        }

        $jKey = trim((string) ($_ENV['DRIVE_DR_JOURNAL_SIGNING_KEY'] ?? $_SERVER['DRIVE_DR_JOURNAL_SIGNING_KEY'] ?? getenv('DRIVE_DR_JOURNAL_SIGNING_KEY') ?: ''));
        if ($jKey !== '' && hash_equals($jKey, $stateKey)) {
            return 'state_hmac_key_equals_journal_key';
        }

        $cKey = trim((string) ($_ENV['DRIVE_DR_CUTOFF_SIGNING_KEY'] ?? $_SERVER['DRIVE_DR_CUTOFF_SIGNING_KEY'] ?? getenv('DRIVE_DR_CUTOFF_SIGNING_KEY') ?: ''));
        if ($cKey !== '' && hash_equals($cKey, $stateKey)) {
            return 'state_hmac_key_equals_cutoff_key';
        }

        return null;
    }

    public static function databaseIdentityKey(): string
    {
        $conn = (string) config('database.default', 'pgsql');
        $host = (string) (config("database.connections.{$conn}.host") ?? '');
        $port = (string) (config("database.connections.{$conn}.port") ?? '');
        $db = (string) (config("database.connections.{$conn}.database") ?? '');

        return "{$conn}|{$host}|{$port}|{$db}";
    }

    public static function currentDatabaseName(): string
    {
        $conn = (string) config('database.default', 'pgsql');

        return (string) (config("database.connections.{$conn}.database") ?? '');
    }

    public static function isLocked(?string $explicitStateKey = null): bool
    {
        $envRaw = $_ENV['DRIVE_DR_RECOVERY_MODE']
            ?? $_SERVER['DRIVE_DR_RECOVERY_MODE']
            ?? getenv('DRIVE_DR_RECOVERY_MODE');

        if ($envRaw !== false && $envRaw !== null && trim((string) $envRaw) !== '') {
            if (filter_var($envRaw, FILTER_VALIDATE_BOOLEAN)) {
                return true;
            }
        }

        try {
            return self::withStateLock(static function () use ($explicitStateKey): bool {
                $isProd = self::isProductionEnvironment();
                $markerPath = self::initMarkerPath();
                $markerExists = is_file($markerPath);
                $path = self::stateFilePath();
                $interlockPath = self::interlockFilePath();

                if (! is_file($path)) {
                    if ($isProd || $markerExists || is_file($interlockPath)) {
                        return true;
                    }
                    $requireRaw = $_ENV['DRIVE_REQUIRE_RECOVERY_STATE_FILE']
                        ?? $_SERVER['DRIVE_REQUIRE_RECOVERY_STATE_FILE']
                        ?? getenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE');

                    if ($requireRaw !== false && $requireRaw !== null && filter_var($requireRaw, FILTER_VALIDATE_BOOLEAN)) {
                        return true;
                    }

                    // DB interlock ada (mis. sisa pg_restore OPEN) saat state file host hilang -> tetap fail-closed LOCKED!
                    if (self::readDbInterlockRow() !== null) {
                        return true;
                    }

                    return false;
                }

                $verified = self::readVerifiedState($explicitStateKey);
                if ($verified === null) {
                    return true;
                }

                $data = $verified['data'];
                $stateKey = $verified['state_key'];
                $expectedHmac = $verified['state_hmac'];

                if ($markerExists && ! self::verifyInitMarker($markerPath, $stateKey)) {
                    return true;
                }

                if (($data['status'] ?? null) !== 'OPEN') {
                    return true;
                }

                $basicOk = ($data['reconcile_status'] ?? null) === 'completed'
                    && ($data['storage_isolated'] ?? false) === true
                    && ($data['manual_review_confirmed'] ?? false) === true
                    && trim((string) ($data['reopened_by'] ?? '')) !== '';
                if (! $basicOk) {
                    return true;
                }

                if ($isProd || ! empty($data['dual_control_required'])) {
                    $reviewer = trim((string) ($data['reviewed_by'] ?? ''));
                    $operator = trim((string) ($data['reopened_by'] ?? ''));
                    if ($reviewer === '' || strcasecmp($reviewer, $operator) === 0) {
                        return true;
                    }
                }

                if (! self::verifyInterlockFile($stateKey, $data, $expectedHmac)) {
                    return true;
                }

                if (! self::verifyDbInterlock($data, $expectedHmac)) {
                    return true;
                }

                return false;
            }, exclusive: false);
        } catch (\Throwable) {
            return true;
        }
    }

    public static function currentRecoveryEpoch(?string $explicitStateKey = null): int
    {
        try {
            return self::withStateLock(static function () use ($explicitStateKey): int {
                $verified = self::readVerifiedState($explicitStateKey);
                $stateEpoch = $verified !== null ? (int) ($verified['data']['recovery_epoch'] ?? 0) : 0;
                $dbEpoch = self::readDbInterlockEpoch();

                return max(0, $stateEpoch, $dbEpoch);
            }, exclusive: false);
        } catch (\Throwable) {
            return max(0, self::readDbInterlockEpoch());
        }
    }

    public static function sessionInvalidatedBefore(?string $explicitStateKey = null): ?CarbonImmutable
    {
        try {
            return self::withStateLock(static function () use ($explicitStateKey): ?CarbonImmutable {
                $candidates = [];

                $verified = self::readVerifiedState($explicitStateKey);
                $stateCutoff = $verified['data']['session_invalidated_before'] ?? null;
                if (is_string($stateCutoff) && trim($stateCutoff) !== '') {
                    try {
                        $candidates[] = CarbonImmutable::parse($stateCutoff)->utc();
                    } catch (\Throwable) {
                    }
                }

                $dbRow = self::readDbInterlockRow();
                $dbCutoff = $dbRow->session_cutoff_at ?? null;
                if (is_string($dbCutoff) && trim($dbCutoff) !== '') {
                    try {
                        $candidates[] = CarbonImmutable::parse($dbCutoff)->utc();
                    } catch (\Throwable) {
                    }
                }

                if ($candidates === []) {
                    return null;
                }

                usort($candidates, static fn (CarbonImmutable $a, CarbonImmutable $b): int => $b->getPreciseTimestamp(6) <=> $a->getPreciseTimestamp(6));

                return $candidates[0];
            }, exclusive: false);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return array<string, mixed>
     */
    public static function readState(?string $explicitStateKey = null): array
    {
        try {
            return self::withStateLock(static fn (): array => self::readStateUnlocked($explicitStateKey), exclusive: false);
        } catch (\Throwable) {
            return [
                'status' => 'RECOVERY_LOCKED',
                'reconcile_status' => 'failed',
                'last_sequence' => 0,
                'history' => [],
            ];
        }
    }

    /**
     * @return array<string, mixed>
     */
    private static function readStateUnlocked(?string $explicitStateKey = null): array
    {
        $path = self::stateFilePath();
        if (! is_file($path)) {
            $lockedWithoutFile = self::isProductionEnvironment()
                || is_file(self::initMarkerPath())
                || is_file(self::interlockFilePath())
                || filter_var($_ENV['DRIVE_REQUIRE_RECOVERY_STATE_FILE'] ?? $_SERVER['DRIVE_REQUIRE_RECOVERY_STATE_FILE'] ?? getenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE'), FILTER_VALIDATE_BOOLEAN)
                || self::readDbInterlockRow() !== null;

            return [
                'status' => $lockedWithoutFile ? 'RECOVERY_LOCKED' : 'UNINITIALIZED',
                'reconcile_status' => 'none',
                'last_sequence' => 0,
                'history' => [],
            ];
        }

        $raw = @file_get_contents($path);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($decoded)) {
            return [
                'status' => 'CORRUPT_FAIL_CLOSED',
                'reconcile_status' => 'failed',
                'last_sequence' => 0,
                'history' => [],
            ];
        }

        return $decoded;
    }

    /**
     * Inisialisasi trusted DR gate + init marker LOCKED-first secara satu kali (anti-rebootstrap).
     *
     * @return array<string, mixed>
     */
    public static function initBootstrap(
        string $mode,
        string $operator,
        ?string $targetEnv = null,
        ?string $targetDb = null,
        ?string $explicitStateKey = null,
        ?string $manifestKey = null
    ): array {
        if (! in_array($mode, self::BOOTSTRAP_MODES, true)) {
            throw new \InvalidArgumentException('Mode bootstrap DR tidak valid (gunakan fresh_install atau existing_adoption).');
        }
        $cleanOp = trim($operator);
        if ($cleanOp === '') {
            throw new \InvalidArgumentException('Identitas --operator wajib diisi untuk --init-bootstrap.');
        }

        $keyErr = self::validateStateHmacKey($explicitStateKey, $manifestKey);
        if ($keyErr !== null) {
            throw new \RuntimeException("FAIL-CLOSED [{$keyErr}]: Kunci HMAC state DR (DRIVE_DR_STATE_HMAC_KEY) harus terpisah & >= 16 karakter.");
        }
        $stateKey = self::resolveStateHmacKey($explicitStateKey);

        return self::withStateLock(static function () use ($mode, $cleanOp, $targetEnv, $targetDb, $stateKey): array {
            $markerPath = self::initMarkerPath();
            if (is_file($markerPath)) {
                throw new \RuntimeException('FAIL-CLOSED: Init bootstrap DR Gate sudah pernah dijalankan dan tidak boleh diulang.');
            }

            self::ensureDirectory(dirname($markerPath), 'init_marker_dir_failed');

            $markerPayload = [
                'marker_version' => self::MANIFEST_VERSION,
                'bootstrap_mode' => $mode,
                'initialized_by' => $cleanOp,
                'initialized_at' => gmdate('c'),
                'target_env' => $targetEnv ?: (string) config('app.env'),
                'target_db_identity' => $targetDb ?: self::currentDatabaseName(),
                'database_identity_key' => self::databaseIdentityKey(),
            ];
            $markerPayload['marker_hmac_sha256'] = hash_hmac('sha256', self::encodeCanonical($markerPayload), $stateKey);
            self::writeJsonFileAtomic($markerPath, $markerPayload);

            $state = [
                'status' => 'RECOVERY_LOCKED',
                'reconcile_status' => 'pending',
                'recovery_epoch' => 0,
                'session_invalidated_before' => null,
                'bootstrap_mode' => $mode,
                'bootstrapped_by' => $cleanOp,
                'bootstrapped_at' => $markerPayload['initialized_at'],
                'entered_at' => gmdate('c'),
                'entered_by' => $cleanOp,
                'reason' => "Trusted bootstrap LOCKED-first ({$mode})",
                'target_env' => $markerPayload['target_env'],
                'target_db_identity' => $markerPayload['target_db_identity'],
                'last_manifest_id' => null,
                'last_manifest_checksum' => null,
                'last_sequence' => 0,
                'last_verified_cutoff_seq' => 0,
                'consumed_cutoff_ids' => [],
                'checkpoint_path' => null,
                'token_revocation_cutoff' => null,
                'storage_isolated' => false,
                'manual_review_confirmed' => false,
                'dual_control_required' => self::isProductionEnvironment(),
                'reviewed_by' => null,
                'reopened_at' => null,
                'reopened_by' => null,
                'last_error' => null,
                'history' => [[
                    'event' => 'INIT_BOOTSTRAP',
                    'mode' => $mode,
                    'at' => gmdate('c'),
                    'by' => $cleanOp,
                ]],
            ];

            self::writeState($state, $stateKey);

            return $state;
        }, exclusive: true);
    }

    /**
     * @return array<string, mixed>
     */
    public static function enterRecovery(
        string $reason,
        ?string $operator = null,
        ?string $targetEnv = null,
        ?string $targetDb = null,
        ?string $explicitStateKey = null
    ): array {
        return self::withStateLock(static function () use ($reason, $operator, $targetEnv, $targetDb, $explicitStateKey): array {
            $prev = self::readStateUnlocked($explicitStateKey);
            $history = is_array($prev['history'] ?? null) ? $prev['history'] : [];
            $history[] = [
                'event' => 'ENTER_RECOVERY',
                'at' => gmdate('c'),
                'by' => trim((string) ($operator ?: 'system')),
                'reason' => $reason,
            ];

            $state = [
                'status' => 'RECOVERY_LOCKED',
                'reconcile_status' => 'pending',
                'recovery_epoch' => (int) ($prev['recovery_epoch'] ?? 0),
                'session_invalidated_before' => $prev['session_invalidated_before'] ?? null,
                'entered_at' => gmdate('c'),
                'entered_by' => trim((string) ($operator ?: 'system')),
                'reason' => $reason,
                'target_env' => $targetEnv ?: (string) config('app.env'),
                'target_db_identity' => $targetDb ?: self::currentDatabaseName(),
                'last_manifest_id' => $prev['last_manifest_id'] ?? null,
                'last_manifest_checksum' => $prev['last_manifest_checksum'] ?? null,
                'last_sequence' => (int) ($prev['last_sequence'] ?? 0),
                'last_verified_cutoff_seq' => (int) ($prev['last_verified_cutoff_seq'] ?? 0),
                'consumed_cutoff_ids' => array_values(array_map('strval', (array) ($prev['consumed_cutoff_ids'] ?? []))),
                'backup_manifest_sha256' => null,
                'backup_manifest_path' => null,
                'checkpoint_path' => $prev['checkpoint_path'] ?? null,
                'token_revocation_cutoff' => $prev['token_revocation_cutoff'] ?? null,
                'storage_isolated' => false,
                'manual_review_confirmed' => false,
                'reviewed_by' => null,
                'reopened_at' => null,
                'reopened_by' => null,
                'last_error' => null,
                'history' => array_slice($history, -20),
            ];

            self::writeState($state, $explicitStateKey);
            if (! self::isLocked($explicitStateKey)) {
                throw new \RuntimeException('FAIL-CLOSED: Penguncian DR Recovery Gate gagal diverifikasi setelah enterRecovery; jalankan isolasi ingress darurat.');
            }

            return $state;
        }, exclusive: true);
    }

    /**
     * @param  array<string, mixed>  $updates
     * @return array<string, mixed>
     */
    public static function updateRecoveryState(
        array $updates,
        string $eventName,
        ?string $operator = null,
        ?string $explicitStateKey = null
    ): array {
        return self::withStateLock(static function () use ($updates, $eventName, $operator, $explicitStateKey): array {
            $prev = self::readStateUnlocked($explicitStateKey);
            $history = is_array($prev['history'] ?? null) ? $prev['history'] : [];
            $history[] = [
                'event' => $eventName,
                'at' => gmdate('c'),
                'by' => trim((string) ($operator ?: 'system')),
                'status' => $updates['reconcile_status'] ?? ($prev['reconcile_status'] ?? 'pending'),
            ];

            $merged = array_merge([
                'status' => 'RECOVERY_LOCKED',
                'reconcile_status' => 'pending',
                'recovery_epoch' => (int) ($prev['recovery_epoch'] ?? 0),
                'session_invalidated_before' => $prev['session_invalidated_before'] ?? null,
                'last_sequence' => 0,
                'last_verified_cutoff_seq' => (int) ($prev['last_verified_cutoff_seq'] ?? 0),
                'consumed_cutoff_ids' => array_values(array_map('strval', (array) ($prev['consumed_cutoff_ids'] ?? []))),
                'storage_isolated' => false,
                'manual_review_confirmed' => false,
            ], $prev, $updates, [
                'status' => 'RECOVERY_LOCKED',
                'recovery_epoch' => (int) ($updates['recovery_epoch'] ?? ($prev['recovery_epoch'] ?? 0)),
                'reviewed_by' => null,
                'reopened_at' => null,
                'reopened_by' => null,
                'history' => array_slice($history, -20),
            ]);

            self::writeState($merged, $explicitStateKey);

            return $merged;
        }, exclusive: true);
    }

    /**
     * @param  array<string, mixed>  $verificationSummary
     * @return array<string, mixed>
     */
    public static function reopen(
        string $operator,
        bool $storageIsolated,
        bool $manualReviewConfirmed,
        array $verificationSummary = [],
        ?string $reviewer = null,
        bool $requireDualControl = false,
        ?string $explicitStateKey = null,
        ?string $sessionInvalidatedBefore = null,
        ?callable $verifyBeforeOpen = null,
    ): array {
        return self::withStateLock(static function () use (
            $operator,
            $storageIsolated,
            $manualReviewConfirmed,
            $verificationSummary,
            $reviewer,
            $requireDualControl,
            $explicitStateKey,
            $sessionInvalidatedBefore,
            $verifyBeforeOpen,
        ): array {
            $prev = self::readStateUnlocked($explicitStateKey);
            if (($prev['reconcile_status'] ?? null) !== 'completed') {
                throw new \RuntimeException('FAIL-CLOSED: Layanan tidak dapat dibuka sebelum rekonsiliasi DR berstatus completed.');
            }
            $cleanOp = trim($operator);
            if (! $storageIsolated || ! $manualReviewConfirmed || $cleanOp === '') {
                throw new \RuntimeException('FAIL-CLOSED: Buka layanan memerlukan --operator, --storage-isolated, dan --confirm-manual-review.');
            }

            $cleanReviewer = $reviewer !== null ? trim($reviewer) : null;
            $needsDual = self::isProductionEnvironment() || $requireDualControl;
            if ($needsDual) {
                if ($cleanReviewer === null || $cleanReviewer === '' || strcasecmp($cleanReviewer, $cleanOp) === 0) {
                    throw new \RuntimeException('FAIL-CLOSED: Dual-control mewajibkan --reviewer berbeda dari --operator.');
                }
            }

            if ($verifyBeforeOpen !== null) {
                $verifyBeforeOpen($prev);
            }

            $nextEpoch = max(
                (int) ($prev['recovery_epoch'] ?? 0),
                self::readInterlockEpoch($explicitStateKey),
                self::readDbInterlockEpoch()
            ) + 1;
            $cutoffIso = $sessionInvalidatedBefore !== null && trim($sessionInvalidatedBefore) !== ''
                ? DrTimestamp::toUtcIso8601($sessionInvalidatedBefore, true)
                : DrTimestamp::toUtcIso8601(null, true);

            $history = is_array($prev['history'] ?? null) ? $prev['history'] : [];
            $history[] = [
                'event' => 'REOPEN_SERVICE',
                'at' => gmdate('c'),
                'by' => $cleanOp,
                'reviewer' => $cleanReviewer,
                'recovery_epoch' => $nextEpoch,
            ];

            $state = array_merge($prev, [
                'status' => 'OPEN',
                'recovery_epoch' => $nextEpoch,
                'session_invalidated_before' => $cutoffIso,
                'storage_isolated' => true,
                'manual_review_confirmed' => true,
                'dual_control_required' => $needsDual,
                'reviewed_by' => $cleanReviewer,
                'reopened_at' => gmdate('c'),
                'reopened_by' => $cleanOp,
                'verification' => $verificationSummary,
                'last_error' => null,
                'history' => array_slice($history, -20),
            ]);

            $lockedRollback = array_merge($prev, [
                'status' => 'RECOVERY_LOCKED',
                'reviewed_by' => null,
                'reopened_at' => null,
                'reopened_by' => null,
            ]);

            try {
                self::writeState($state, $explicitStateKey, true);
            } catch (\Throwable $e) {
                try {
                    self::writeState($lockedRollback, $explicitStateKey, false);
                } catch (\Throwable) {
                }
                throw $e;
            }

            return $state;
        }, exclusive: true);
    }

    /**
     * @param  array<string, mixed>  $checkpoint
     * @return array<string, mixed>
     */
    public static function signCheckpoint(array $checkpoint, ?string $explicitStateKey = null): array
    {
        $keyErr = self::validateStateHmacKey($explicitStateKey);
        if ($keyErr !== null) {
            throw new \RuntimeException("FAIL-CLOSED [{$keyErr}]: Kunci HMAC state DR (DRIVE_DR_STATE_HMAC_KEY) wajib valid untuk menandatangani checkpoint.");
        }
        $stateKey = self::resolveStateHmacKey($explicitStateKey);
        unset($checkpoint['checkpoint_hmac_sha256']);
        $checkpoint['checkpoint_hmac_sha256'] = hash_hmac('sha256', self::encodeCanonical($checkpoint), $stateKey);

        return $checkpoint;
    }

    /**
     * @param  array<string, mixed>  $checkpoint
     */
    public static function verifyCheckpoint(array $checkpoint, ?string $explicitStateKey = null): bool
    {
        if (self::validateStateHmacKey($explicitStateKey) !== null) {
            return false;
        }
        $sig = (string) ($checkpoint['checkpoint_hmac_sha256'] ?? '');
        if ($sig === '') {
            return false;
        }
        unset($checkpoint['checkpoint_hmac_sha256']);
        $stateKey = self::resolveStateHmacKey($explicitStateKey);

        return hash_equals($sig, hash_hmac('sha256', self::encodeCanonical($checkpoint), $stateKey));
    }

    public static function clearForTests(): void
    {
        if (! app()->runningUnitTests() && ! app()->environment(['testing', 'e2e'])) {
            throw new \RuntimeException('clearForTests hanya boleh dijalankan pada environment uji.');
        }

        self::$testFaultMode = null;
        self::$testFaultTarget = null;
        foreach (self::$heldStateLocks as $held) {
            if (is_resource($held['handle'])) {
                @flock($held['handle'], LOCK_UN);
                @fclose($held['handle']);
            }
        }
        self::$heldStateLocks = [];

        DrSecurityOutboxService::clearCache();

        foreach ([self::stateFilePath(), self::initMarkerPath(), self::interlockFilePath(), self::lockFilePath()] as $path) {
            if (is_file($path)) {
                @unlink($path);
            }
        }

        try {
            if (Schema::hasTable('dr_recovery_interlocks')) {
                DB::table('dr_recovery_interlocks')->where('id', 1)->delete();
            }
        } catch (\Throwable) {
        }
    }

    public static function appKeyFingerprint(?string $rawKey = null): string
    {
        $key = $rawKey ?? (string) config('app.key', '');

        return $key !== '' ? hash('sha256', $key) : '';
    }

    /**
     * Bangun & tandatangani manifest keamanan DR dari payload otoritatif dengan HMAC-SHA256 eksternal.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function signManifest(array $payload, string $signingKey): array
    {
        if (strlen($signingKey) < 16) {
            throw new \InvalidArgumentException('DRIVE_DR_MANIFEST_HMAC_KEY minimal 16 karakter.');
        }

        unset($payload['checksum_sha256'], $payload['signature']);
        $canonical = self::encodeCanonical($payload);
        $checksum = hash('sha256', $canonical);
        $signature = hash_hmac('sha256', $canonical, $signingKey);

        return array_merge($payload, [
            'checksum_sha256' => $checksum,
            'signature' => $signature,
        ]);
    }

    /**
     * Verifikasi ketat manifest keamanan DR (versi, identitas, masa berlaku, anti-rollback sequence,
     * checksum SHA-256, HMAC-SHA256 signature eksternal, dan kompatibilitas APP_KEY/2FA).
     *
     * @param  array<string, mixed>  $manifest
     * @param  array{target_env: string, target_db: string, min_sequence: int, last_manifest_id?: ?string, last_manifest_checksum?: ?string}  $expected
     * @return array{valid: bool, error: ?string, reason_code: ?string, checksum_sha256: string}
     */
    public static function verifySignedManifest(array $manifest, string $signingKey, array $expected): array
    {
        if (strlen($signingKey) < 16) {
            return ['valid' => false, 'reason_code' => 'missing_signing_key', 'error' => 'Signing key eksternal tidak tersedia atau terlalu pendek.', 'checksum_sha256' => ''];
        }

        $requiredStrings = [
            'manifest_version',
            'manifest_id',
            'source_env',
            'target_env',
            'target_db_identity',
            'generated_at',
            'expires_at',
            'token_revocation_cutoff',
            'app_key_fingerprint',
            'checksum_sha256',
            'signature',
        ];
        foreach ($requiredStrings as $reqKey) {
            if (! is_string($manifest[$reqKey] ?? null) || trim((string) $manifest[$reqKey]) === '') {
                return ['valid' => false, 'reason_code' => 'missing_manifest_field', 'error' => "Field wajib manifest hilang/kosong: {$reqKey}", 'checksum_sha256' => ''];
            }
        }

        if ($manifest['manifest_version'] !== self::MANIFEST_VERSION) {
            return ['valid' => false, 'reason_code' => 'unsupported_manifest_version', 'error' => 'Versi manifest tidak didukung.', 'checksum_sha256' => ''];
        }

        $providedChecksum = (string) $manifest['checksum_sha256'];
        $providedSig = (string) $manifest['signature'];
        $payload = $manifest;
        unset($payload['checksum_sha256'], $payload['signature']);
        $canonical = self::encodeCanonical($payload);
        $computedChecksum = hash('sha256', $canonical);
        $computedSig = hash_hmac('sha256', $canonical, $signingKey);

        if (! hash_equals($computedChecksum, $providedChecksum)) {
            return ['valid' => false, 'reason_code' => 'checksum_mismatch', 'error' => 'Checksum SHA-256 manifest tidak cocok.', 'checksum_sha256' => $computedChecksum];
        }

        if (! hash_equals($computedSig, $providedSig)) {
            return ['valid' => false, 'reason_code' => 'invalid_signature', 'error' => 'Signature HMAC-SHA256 manifest tidak valid.', 'checksum_sha256' => $computedChecksum];
        }

        if (strcasecmp((string) $manifest['target_env'], (string) $expected['target_env']) !== 0) {
            return ['valid' => false, 'reason_code' => 'target_env_mismatch', 'error' => 'Target environment pada manifest tidak cocok dengan host pemulihan.', 'checksum_sha256' => $computedChecksum];
        }

        if ((string) $manifest['target_db_identity'] !== (string) $expected['target_db']) {
            return ['valid' => false, 'reason_code' => 'target_db_mismatch', 'error' => 'Identitas database target pada manifest tidak cocok.', 'checksum_sha256' => $computedChecksum];
        }

        $seq = $manifest['sequence'] ?? null;
        if (! is_int($seq) && ! (is_string($seq) && ctype_digit($seq))) {
            return ['valid' => false, 'reason_code' => 'invalid_sequence', 'error' => 'Sequence manifest wajib integer.', 'checksum_sha256' => $computedChecksum];
        }
        $seqInt = (int) $seq;
        $minSeq = (int) $expected['min_sequence'];
        if ($seqInt < $minSeq) {
            return ['valid' => false, 'reason_code' => 'sequence_rollback', 'error' => "Sequence manifest ({$seqInt}) lebih kecil daripada sequence terpasang ({$minSeq}).", 'checksum_sha256' => $computedChecksum];
        }
        $sameIdentity = $minSeq > 0
            && $seqInt === $minSeq
            && ($manifest['manifest_id'] === ($expected['last_manifest_id'] ?? null))
            && hash_equals((string) ($expected['last_manifest_checksum'] ?? ''), $computedChecksum);
        if ($seqInt === $minSeq && $minSeq > 0 && ! $sameIdentity) {
            return ['valid' => false, 'reason_code' => 'sequence_conflict', 'error' => "Sequence manifest ({$seqInt}) sudah terpakai oleh manifest berbeda.", 'checksum_sha256' => $computedChecksum];
        }
        if (! $sameIdentity) {
            $hasPrevSeq = array_key_exists('previous_sequence', $manifest);
            if ($seqInt > $minSeq + 1) {
                return ['valid' => false, 'reason_code' => 'manifest_sequence_gap', 'error' => "Gap sequence manifest terdeteksi ({$minSeq} -> {$seqInt}).", 'checksum_sha256' => $computedChecksum];
            }
            if ((self::isProductionEnvironment() || $seqInt > 1 || $hasPrevSeq)) {
                $prevSeqRaw = $manifest['previous_sequence'] ?? null;
                if ((! is_int($prevSeqRaw) && ! (is_string($prevSeqRaw) && ctype_digit($prevSeqRaw))) || (int) $prevSeqRaw !== $minSeq) {
                    return ['valid' => false, 'reason_code' => 'manifest_sequence_gap', 'error' => "previous_sequence manifest tidak cocok dengan sequence terpasang ({$minSeq}).", 'checksum_sha256' => $computedChecksum];
                }
            }
        }

        try {
            $genAt = DrTimestamp::parseToUtc((string) $manifest['generated_at']);
            $expAt = DrTimestamp::parseToUtc((string) $manifest['expires_at']);
            $cutoffAt = DrTimestamp::parseToUtc((string) $manifest['token_revocation_cutoff']);
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'invalid_timestamp', 'error' => 'Format timestamp manifest tidak valid.', 'checksum_sha256' => $computedChecksum];
        }

        $nowUtc = CarbonImmutable::now('UTC');
        if ($cutoffAt->gt($nowUtc->addMinutes(5))) {
            return ['valid' => false, 'reason_code' => 'invalid_manifest_cutoff', 'error' => 'Cutoff pencabutan token manifest berada di masa depan.', 'checksum_sha256' => $computedChecksum];
        }

        if ($genAt->gt($nowUtc->addMinutes(5))) {
            return ['valid' => false, 'reason_code' => 'future_manifest', 'error' => 'Timestamp generated_at manifest berada di masa depan.', 'checksum_sha256' => $computedChecksum];
        }

        if ($nowUtc->gt($expAt)) {
            return ['valid' => false, 'reason_code' => 'expired_manifest', 'error' => 'Manifest keamanan DR telah kedaluwarsa (stale).', 'checksum_sha256' => $computedChecksum];
        }

        // Cek kompatibilitas APP_KEY (termasuk APP_PREVIOUS_KEYS untuk kolom 2FA terenkripsi tanpa pernah memutar APP_KEY)
        $validFingerprints = array_filter([
            self::appKeyFingerprint((string) config('app.key', '')),
            ...array_map(
                static fn ($k): string => self::appKeyFingerprint((string) $k),
                (array) config('app.previous_keys', [])
            ),
        ]);
        $manifestFp = (string) $manifest['app_key_fingerprint'];
        $matchedKey = false;
        foreach ($validFingerprints as $fp) {
            if ($fp !== '' && hash_equals($fp, $manifestFp)) {
                $matchedKey = true;
                break;
            }
        }
        if (! $matchedKey) {
            return ['valid' => false, 'reason_code' => 'app_key_incompatible', 'error' => 'Fingerprint APP_KEY tidak kompatibel; dekripsi secret 2FA pada backup berisiko gagal.', 'checksum_sha256' => $computedChecksum];
        }

        // Uji dekripsi multi-row kolom two_factor_secret & two_factor_recovery_codes terenkripsi pada database restore
        try {
            $secrets = DB::table('users')
                ->whereNotNull('two_factor_secret')
                ->where('two_factor_secret', '!=', '')
                ->limit(50)
                ->pluck('two_factor_secret');
            foreach ($secrets as $sampleCipher) {
                if (is_string($sampleCipher) && $sampleCipher !== '') {
                    $decrypted = Crypt::decryptString($sampleCipher);
                    if ($decrypted === '') {
                        return ['valid' => false, 'reason_code' => 'two_factor_decrypt_failed', 'error' => 'Hasil dekripsi two_factor_secret kosong.', 'checksum_sha256' => $computedChecksum];
                    }
                }
            }
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'two_factor_decrypt_failed', 'error' => 'APP_KEY runtime gagal mendekripsi two_factor_secret tersimpan di database restore.', 'checksum_sha256' => $computedChecksum];
        }

        try {
            $recoveryBatches = DB::table('users')
                ->whereNotNull('two_factor_recovery_codes')
                ->where('two_factor_recovery_codes', '!=', '')
                ->limit(50)
                ->pluck('two_factor_recovery_codes');
            foreach ($recoveryBatches as $codesCipher) {
                if (is_string($codesCipher) && $codesCipher !== '') {
                    $plainCodes = Crypt::decryptString($codesCipher);
                    $decodedCodes = json_decode($plainCodes, true);
                    if (! is_array($decodedCodes)) {
                        return ['valid' => false, 'reason_code' => 'two_factor_recovery_decrypt_failed', 'error' => 'Format dekripsi two_factor_recovery_codes tidak valid.', 'checksum_sha256' => $computedChecksum];
                    }
                }
            }
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'two_factor_recovery_decrypt_failed', 'error' => 'APP_KEY runtime gagal mendekripsi two_factor_recovery_codes tersimpan di database restore.', 'checksum_sha256' => $computedChecksum];
        }

        if ((string) ($manifest['completeness_status'] ?? '') !== 'COMPLETE') {
            return [
                'valid' => false,
                'reason_code' => 'manifest_incomplete_journal',
                'error' => sprintf('Manifest DR berstatus %s (wajib COMPLETE).', (string) ($manifest['completeness_status'] ?? 'UNKNOWN')),
                'checksum_sha256' => $computedChecksum,
            ];
        }

        $cutoffId = $manifest['authoritative_cutoff_id'] ?? null;
        $cutoffSeq = $manifest['authoritative_cutoff_seq'] ?? null;
        if (
            ! is_string($cutoffId)
            || trim($cutoffId) === ''
            || (! is_int($cutoffSeq) && ! (is_string($cutoffSeq) && ctype_digit($cutoffSeq)))
            || (int) $cutoffSeq < 0
        ) {
            return [
                'valid' => false,
                'reason_code' => 'missing_authoritative_cutoff_proof',
                'error' => 'Manifest DR wajib memuat authoritative_cutoff_id dan authoritative_cutoff_seq yang terverifikasi.',
                'checksum_sha256' => $computedChecksum,
            ];
        }

        if (isset($manifest['journal_to_seq']) && (int) $cutoffSeq < (int) $manifest['journal_to_seq']) {
            return [
                'valid' => false,
                'reason_code' => 'missing_authoritative_cutoff_proof',
                'error' => 'authoritative_cutoff_seq lebih kecil dari journal_to_seq.',
                'checksum_sha256' => $computedChecksum,
            ];
        }

        return ['valid' => true, 'reason_code' => null, 'error' => null, 'checksum_sha256' => $computedChecksum];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function writeState(array $data, ?string $explicitStateKey = null, bool $requireDbInterlock = false): void
    {
        $keyErr = self::validateStateHmacKey($explicitStateKey);
        if ($keyErr !== null) {
            throw new \RuntimeException("FAIL-CLOSED [{$keyErr}]: Kunci HMAC state DR (DRIVE_DR_STATE_HMAC_KEY) wajib valid & terpisah dari APP_KEY, manifest key, dan journal key.");
        }
        $stateKey = self::resolveStateHmacKey($explicitStateKey);

        $path = self::stateFilePath();
        unset($data['state_hmac_sha256'], $data['state_sha256']);
        $stateHmac = hash_hmac('sha256', self::encodeCanonical($data), $stateKey);
        $data['state_hmac_sha256'] = $stateHmac;

        $interlockPayload = [
            'status' => (string) ($data['status'] ?? 'RECOVERY_LOCKED'),
            'recovery_epoch' => (int) ($data['recovery_epoch'] ?? 0),
            'session_invalidated_before' => $data['session_invalidated_before'] ?? null,
            'last_sequence' => (int) ($data['last_sequence'] ?? 0),
            'last_manifest_id' => $data['last_manifest_id'] ?? null,
            'last_manifest_checksum' => $data['last_manifest_checksum'] ?? null,
            'state_hmac_sha256' => $stateHmac,
            'target_env' => $data['target_env'] ?? null,
            'target_db_identity' => $data['target_db_identity'] ?? null,
            'updated_at' => gmdate('c'),
        ];
        $interlockPayload['interlock_hmac_sha256'] = hash_hmac('sha256', self::encodeCanonical($interlockPayload), $stateKey);

        if (($data['status'] ?? 'RECOVERY_LOCKED') !== 'OPEN') {
            // Untuk penulisan LOCK, coba seluruh layer interlock secara independen agar stale OPEN tidak pernah bertahan.
            $errors = [];
            foreach ([[$path, $data], [self::interlockFilePath(), $interlockPayload]] as [$targetPath, $payload]) {
                try {
                    self::writeJsonFileAtomic($targetPath, $payload);
                } catch (\Throwable $e) {
                    $errors[] = $e->getMessage();
                }
            }
            self::syncInterlockDb($data, $stateHmac, $requireDbInterlock);
            if ($errors !== []) {
                throw new \RuntimeException(implode(' | ', $errors));
            }

            return;
        }

        self::syncInterlockDb($data, $stateHmac, $requireDbInterlock);
        self::writeJsonFileAtomic($path, $data);
        self::writeJsonFileAtomic(self::interlockFilePath(), $interlockPayload);
    }

    /**
     * @return array{data: array<string, mixed>, state_key: string, state_hmac: string}|null
     */
    private static function readVerifiedState(?string $explicitStateKey = null): ?array
    {
        $path = self::stateFilePath();
        if (! is_file($path)) {
            return null;
        }
        if (self::validateStateHmacKey($explicitStateKey) !== null) {
            return null;
        }
        $stateKey = self::resolveStateHmacKey($explicitStateKey);

        $raw = @file_get_contents($path);
        if (! is_string($raw) || trim($raw) === '') {
            return null;
        }
        $data = json_decode($raw, true);
        if (! is_array($data)) {
            return null;
        }

        $expectedHmac = (string) ($data['state_hmac_sha256'] ?? '');
        if ($expectedHmac === '') {
            return null;
        }
        $unsigned = $data;
        unset($unsigned['state_hmac_sha256'], $unsigned['state_sha256']);
        if (! hash_equals($expectedHmac, hash_hmac('sha256', self::encodeCanonical($unsigned), $stateKey))) {
            return null;
        }

        return [
            'data' => $data,
            'state_key' => $stateKey,
            'state_hmac' => $expectedHmac,
        ];
    }

    /**
     * @param  array<string, mixed>  $stateData
     */
    private static function verifyInterlockFile(string $stateKey, array $stateData, string $expectedStateHmac): bool
    {
        $path = self::interlockFilePath();
        if (! is_file($path)) {
            return false;
        }
        $raw = @file_get_contents($path);
        $interlock = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($interlock)) {
            return false;
        }

        $sig = (string) ($interlock['interlock_hmac_sha256'] ?? '');
        if ($sig === '') {
            return false;
        }
        $unsigned = $interlock;
        unset($unsigned['interlock_hmac_sha256']);
        if (! hash_equals($sig, hash_hmac('sha256', self::encodeCanonical($unsigned), $stateKey))) {
            return false;
        }

        return ($interlock['status'] ?? null) === 'OPEN'
            && (int) ($interlock['recovery_epoch'] ?? -1) === (int) ($stateData['recovery_epoch'] ?? 0)
            && is_string($interlock['state_hmac_sha256'] ?? null)
            && hash_equals($expectedStateHmac, (string) $interlock['state_hmac_sha256']);
    }

    /**
     * @param  array<string, mixed>  $stateData
     */
    private static function verifyDbInterlock(array $stateData, string $expectedStateHmac): bool
    {
        try {
            $row = DB::table('dr_recovery_interlocks')->where('id', 1)->first();
        } catch (\Throwable) {
            return false;
        }

        if (! $row) {
            return false;
        }

        return ($row->status ?? null) === 'OPEN'
            && (int) ($row->recovery_epoch ?? -1) === (int) ($stateData['recovery_epoch'] ?? 0)
            && is_string($row->state_hmac_sha256 ?? null)
            && hash_equals($expectedStateHmac, $row->state_hmac_sha256);
    }

    private static function readDbInterlockRow(): ?object
    {
        try {
            return DB::table('dr_recovery_interlocks')->where('id', 1)->first();
        } catch (\Throwable) {
            return null;
        }
    }

    private static function readDbInterlockEpoch(): int
    {
        $row = self::readDbInterlockRow();

        return $row ? max(0, (int) ($row->recovery_epoch ?? 0)) : 0;
    }

    private static function readInterlockEpoch(?string $explicitStateKey = null): int
    {
        $path = self::interlockFilePath();
        if (! is_file($path) || self::validateStateHmacKey($explicitStateKey) !== null) {
            return 0;
        }
        $stateKey = self::resolveStateHmacKey($explicitStateKey);
        $raw = @file_get_contents($path);
        $interlock = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($interlock)) {
            return 0;
        }
        $sig = (string) ($interlock['interlock_hmac_sha256'] ?? '');
        if ($sig === '') {
            return 0;
        }
        $unsigned = $interlock;
        unset($unsigned['interlock_hmac_sha256']);
        if (! hash_equals($sig, hash_hmac('sha256', self::encodeCanonical($unsigned), $stateKey))) {
            return 0;
        }

        return max(0, (int) ($interlock['recovery_epoch'] ?? 0));
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function syncInterlockDb(array $data, string $stateHmac, bool $required): void
    {
        try {
            if (! Schema::hasTable('dr_recovery_interlocks')) {
                if ($required) {
                    throw new \RuntimeException('FAIL-CLOSED: Tabel dr_recovery_interlocks tidak tersedia untuk dual-interlock reopen.');
                }

                return;
            }

            $cutoff = null;
            $rawCutoff = $data['session_invalidated_before'] ?? null;
            if (is_string($rawCutoff) && trim($rawCutoff) !== '') {
                $cutoff = DrTimestamp::toPgTimestamptzUtc($rawCutoff);
            }

            $now = DrTimestamp::toAppWallClock(null, false);
            $attrs = [
                'status' => (string) ($data['status'] ?? 'RECOVERY_LOCKED'),
                'recovery_epoch' => (int) ($data['recovery_epoch'] ?? 0),
                'session_cutoff_at' => $cutoff,
                'last_sequence' => (int) ($data['last_sequence'] ?? 0),
                'last_manifest_id' => $data['last_manifest_id'] ?? null,
                'last_manifest_checksum' => $data['last_manifest_checksum'] ?? null,
                'state_hmac_sha256' => $stateHmac,
                'updated_by' => trim((string) ($data['reopened_by'] ?? $data['entered_by'] ?? 'system')),
                'updated_at' => $now,
            ];

            $writeRow = static function () use ($attrs, $now): void {
                if (DB::getDriverName() === 'pgsql') {
                    DB::statement('SELECT pg_advisory_xact_lock(?)', [self::LOCK_ADVISORY_INTERLOCK_KEY]);
                }

                $exists = DB::table('dr_recovery_interlocks')->where('id', 1)->exists();
                if ($exists) {
                    DB::table('dr_recovery_interlocks')->where('id', 1)->update($attrs);
                } else {
                    DB::table('dr_recovery_interlocks')->insert(array_merge(['id' => 1, 'created_at' => $now], $attrs));
                }
            };

            if (DB::transactionLevel() > 0) {
                $writeRow();
            } else {
                DB::transaction($writeRow);
            }
        } catch (\Throwable $e) {
            if ($required) {
                throw new \RuntimeException('FAIL-CLOSED: Sinkronisasi dual-interlock database gagal: ' . $e->getMessage(), 0, $e);
            }
        }
    }

    /**
     * Eksekusi critical section di bawah cross-process file lock (flock).
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    private static function withStateLock(callable $callback, bool $exclusive = true): mixed
    {
        $lockPath = self::lockFilePath();
        $inTest = app()->runningUnitTests() || app()->environment(['testing', 'e2e']);
        if ($inTest && self::$testFaultMode === 'lock_fail') {
            throw new \RuntimeException('FAIL-CLOSED [state_lock_acquire_failed]: Simulasi kegagalan perolehan state lock.');
        }

        if (isset(self::$heldStateLocks[$lockPath])) {
            if ($exclusive && self::$heldStateLocks[$lockPath]['level'] === 'sh') {
                throw new \RuntimeException('FAIL-CLOSED [state_lock_upgrade_forbidden]: Upgrade lock shared ke exclusive ditolak.');
            }
            self::$heldStateLocks[$lockPath]['depth']++;
            try {
                return $callback();
            } finally {
                self::$heldStateLocks[$lockPath]['depth']--;
            }
        }

        self::ensureDirectory(dirname($lockPath), 'state_lock_dir_failed');

        if (is_link($lockPath)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_symlink_forbidden]: Symlink tidak diizinkan pada file lock {$lockPath}.");
        }

        $isNewLock = ! file_exists($lockPath);
        $fh = @fopen($lockPath, 'c+');
        if (! is_resource($fh)) {
            throw new \RuntimeException("FAIL-CLOSED [state_lock_open_failed]: Gagal membuka file lock {$lockPath}.");
        }
        if ($isNewLock || (function_exists('posix_geteuid') && posix_geteuid() === 0)) {
            try {
                self::alignRuntimeOwnership($lockPath, 0640);
            } catch (\Throwable $e) {
                @fclose($fh);
                throw $e;
            }
        }

        if (! @flock($fh, $exclusive ? LOCK_EX : LOCK_SH)) {
            @fclose($fh);
            throw new \RuntimeException("FAIL-CLOSED [state_lock_acquire_failed]: Gagal memperoleh flock pada {$lockPath}.");
        }

        self::$heldStateLocks[$lockPath] = [
            'level' => $exclusive ? 'ex' : 'sh',
            'depth' => 1,
            'handle' => $fh,
        ];

        try {
            return $callback();
        } finally {
            $remaining = (self::$heldStateLocks[$lockPath]['depth'] ?? 1) - 1;
            if ($remaining <= 0) {
                unset(self::$heldStateLocks[$lockPath]);
                @flock($fh, LOCK_UN);
                @fclose($fh);
            } else {
                self::$heldStateLocks[$lockPath]['depth'] = $remaining;
            }
        }
    }

    /**
     * Tulis file checkpoint rekonsiliasi secara atomik dengan permission 0640 dan ownership runtime.
     *
     * @param  array<string, mixed>  $payload
     */
    public static function writeCheckpointFile(string $path, array $payload): void
    {
        self::writeJsonFileAtomic($path, $payload);
    }

    /**
     * Selaraskan permission (0640/0750) dan UID/GID file/direktori DR secara fail-closed tanpa menyembunyikan kegagalan.
     */
    public static function alignRuntimeOwnership(string $path, int $expectedMode = 0640): void
    {
        if (! in_array($expectedMode, [0640, 0750], true)) {
            throw new \InvalidArgumentException('Mode DR gate tidak diizinkan: ' . decoct($expectedMode));
        }

        if (is_link($path)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_symlink_forbidden]: Symlink tidak diizinkan pada path DR {$path}.");
        }

        if (DIRECTORY_SEPARATOR !== '/') {
            return;
        }

        if (! file_exists($path)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_path_missing]: Path DR {$path} tidak ditemukan.");
        }

        $hasPosix = function_exists('posix_geteuid');
        $currentUid = $hasPosix ? posix_geteuid() : -1;
        $isRoot = $hasPosix && $currentUid === 0;
        $ownerUid = @fileowner($path);

        if ($isRoot || ($currentUid >= 0 && $ownerUid === $currentUid)) {
            if (! @chmod($path, $expectedMode)) {
                throw new \RuntimeException("FAIL-CLOSED [dr_state_chmod_failed]: Gagal mengatur permission " . decoct($expectedMode) . " pada {$path}.");
            }
        }

        $uid = 0;
        $gid = 0;

        if ($isRoot) {
            $envUser = $_ENV['DRIVE_DR_RUNTIME_USER']
                ?? $_SERVER['DRIVE_DR_RUNTIME_USER']
                ?? getenv('DRIVE_DR_RUNTIME_USER');
            if (is_string($envUser) && trim($envUser) !== '') {
                $cleanUser = trim($envUser);
                $pw = function_exists('posix_getpwnam') ? @posix_getpwnam($cleanUser) : false;
                if (! is_array($pw) || ! isset($pw['uid'], $pw['gid'])) {
                    throw new \RuntimeException("FAIL-CLOSED [dr_state_runtime_owner_invalid]: User runtime DR '{$cleanUser}' tidak valid.");
                }
                $uid = (int) $pw['uid'];
                $gid = (int) $pw['gid'];
            }

            $envGroup = $_ENV['DRIVE_DR_RUNTIME_GROUP']
                ?? $_SERVER['DRIVE_DR_RUNTIME_GROUP']
                ?? getenv('DRIVE_DR_RUNTIME_GROUP');
            if (is_string($envGroup) && trim($envGroup) !== '') {
                $cleanGroup = trim($envGroup);
                $gr = function_exists('posix_getgrnam') ? @posix_getgrnam($cleanGroup) : false;
                if (! is_array($gr) || ! isset($gr['gid'])) {
                    throw new \RuntimeException("FAIL-CLOSED [dr_state_runtime_owner_invalid]: Group runtime DR '{$cleanGroup}' tidak valid.");
                }
                $gid = (int) $gr['gid'];
            }

            $parentDir = dirname($path);
            if ($uid <= 0 && is_dir($parentDir)) {
                $parentUid = @fileowner($parentDir);
                if (is_int($parentUid) && $parentUid > 0) {
                    $uid = $parentUid;
                }
            }
            if ($gid <= 0 && is_dir($parentDir)) {
                $parentGid = @filegroup($parentDir);
                if (is_int($parentGid) && $parentGid > 0) {
                    $gid = $parentGid;
                }
            }

            if (($uid <= 0 || $gid <= 0) && function_exists('posix_getpwnam')) {
                $pw = @posix_getpwnam('www-data');
                if (is_array($pw)) {
                    if ($uid <= 0 && isset($pw['uid'])) {
                        $uid = (int) $pw['uid'];
                    }
                    if ($gid <= 0 && isset($pw['gid'])) {
                        $gid = (int) $pw['gid'];
                    }
                }
            }

            if ($uid <= 0 || $gid <= 0) {
                throw new \RuntimeException("FAIL-CLOSED [dr_state_runtime_owner_unresolved]: UID/GID runtime non-root tidak teresolusi untuk {$path}.");
            }

            if (! @chown($path, $uid)) {
                throw new \RuntimeException("FAIL-CLOSED [dr_state_ownership_failed]: Gagal chown({$uid}) pada {$path}.");
            }
            if (! @chgrp($path, $gid)) {
                throw new \RuntimeException("FAIL-CLOSED [dr_state_ownership_failed]: Gagal chgrp({$gid}) pada {$path}.");
            }
        }

        clearstatcache(true, $path);
        if (is_link($path)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_symlink_forbidden]: Symlink terdeteksi pasca alignment pada {$path}.");
        }
        $actualMode = @fileperms($path);
        if (! is_int($actualMode) || ($actualMode & 0777) !== $expectedMode) {
            $seen = is_int($actualMode) ? decoct($actualMode & 0777) : 'unknown';
            throw new \RuntimeException("FAIL-CLOSED [dr_state_mode_mismatch]: Mode {$path} adalah {$seen}, wajib " . decoct($expectedMode) . '.');
        }
        if ($isRoot && (@fileowner($path) !== $uid || @filegroup($path) !== $gid)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_ownership_mismatch]: Ownership akhir {$path} tidak sesuai UID={$uid} GID={$gid}.");
        }
    }

    private static function ensureDirectory(string $dir, string $errorCode = 'state_dir_failed'): void
    {
        if (is_link($dir)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_symlink_forbidden]: Symlink direktori tidak diizinkan pada {$dir}.");
        }
        if (is_dir($dir)) {
            return;
        }
        if (! @mkdir($dir, 0750, true) && ! is_dir($dir)) {
            throw new \RuntimeException("FAIL-CLOSED [{$errorCode}]: Gagal membuat direktori DR state {$dir}.");
        }
        self::alignRuntimeOwnership($dir, 0750);
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private static function writeJsonFileAtomic(string $path, array $payload): void
    {
        if (is_link($path)) {
            throw new \RuntimeException("FAIL-CLOSED [dr_state_symlink_forbidden]: Symlink target tidak diizinkan pada {$path}.");
        }

        $inTest = app()->runningUnitTests() || app()->environment(['testing', 'e2e']);
        if ($inTest && self::$testFaultMode === 'write_fail' && (self::$testFaultTarget === null || self::$testFaultTarget === $path)) {
            throw new \RuntimeException("FAIL-CLOSED: Simulasi kegagalan tulis file DR {$path}.");
        }

        self::ensureDirectory(dirname($path), 'state_dir_failed');

        $encoded = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n";
        $tmpPath = $path . '.tmp.' . getmypid() . '.' . bin2hex(random_bytes(4));

        $keepTempOnFault = false;
        try {
            $written = @file_put_contents($tmpPath, $encoded, LOCK_EX);
            if ($written !== strlen($encoded)) {
                throw new \RuntimeException("FAIL-CLOSED: Penulisan atomik file DR {$path} tidak lengkap.");
            }
            self::alignRuntimeOwnership($tmpPath, 0640);
            if ($inTest && self::$testFaultMode === 'rename_fail' && (self::$testFaultTarget === null || self::$testFaultTarget === $path)) {
                $keepTempOnFault = true;
                throw new \RuntimeException("FAIL-CLOSED: Simulasi kegagalan rename file DR {$path}.");
            }
            if (! @rename($tmpPath, $path)) {
                throw new \RuntimeException("FAIL-CLOSED: Gagal memindahkan file atomik DR {$path}.");
            }
            $verified = @file_get_contents($path);
            if (! is_string($verified) || $verified !== $encoded) {
                throw new \RuntimeException("FAIL-CLOSED: Verifikasi pasca-tulis file DR {$path} gagal.");
            }
        } finally {
            if (! $keepTempOnFault && is_file($tmpPath)) {
                @unlink($tmpPath);
            }
        }
    }

    private static function verifyInitMarker(string $path, string $stateKey): bool
    {
        $raw = @file_get_contents($path);
        $data = is_string($raw) ? json_decode($raw, true) : null;
        if (! is_array($data)) {
            return false;
        }
        $expectedHmac = (string) ($data['marker_hmac_sha256'] ?? '');
        if ($expectedHmac === '') {
            return false;
        }
        unset($data['marker_hmac_sha256']);

        return hash_equals($expectedHmac, hash_hmac('sha256', self::encodeCanonical($data), $stateKey));
    }

    /**
     * @param  array<mixed>  $data
     */
    private static function encodeCanonical(array $data): string
    {
        $normalized = self::sortRecursive($data);

        return (string) json_encode($normalized, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    private static function sortRecursive(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        if (! array_is_list($value)) {
            ksort($value);
        }
        foreach ($value as $k => $v) {
            $value[$k] = self::sortRecursive($v);
        }

        return $value;
    }
}
