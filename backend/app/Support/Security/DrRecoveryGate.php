<?php

declare(strict_types=1);

namespace App\Support\Security;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/**
 * Fail-closed Disaster Recovery Gate & signed-manifest verification store (Workstream 6D Opsi B).
 * State disimpan DI LUAR database hasil restore sehingga pg_restore atau restart runtime tidak membuka akses.
 */
final class DrRecoveryGate
{
    public const MANIFEST_VERSION = '1.0';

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

    public static function isLocked(): bool
    {
        $envRaw = $_ENV['DRIVE_DR_RECOVERY_MODE']
            ?? $_SERVER['DRIVE_DR_RECOVERY_MODE']
            ?? getenv('DRIVE_DR_RECOVERY_MODE');

        if ($envRaw !== false && $envRaw !== null && trim((string) $envRaw) !== '') {
            if (filter_var($envRaw, FILTER_VALIDATE_BOOLEAN)) {
                return true;
            }
        }

        $path = self::stateFilePath();
        if (! is_file($path)) {
            $requireRaw = $_ENV['DRIVE_REQUIRE_RECOVERY_STATE_FILE']
                ?? $_SERVER['DRIVE_REQUIRE_RECOVERY_STATE_FILE']
                ?? getenv('DRIVE_REQUIRE_RECOVERY_STATE_FILE');

            return $requireRaw !== false && $requireRaw !== null && filter_var($requireRaw, FILTER_VALIDATE_BOOLEAN);
        }

        $raw = @file_get_contents($path);
        if (! is_string($raw) || trim($raw) === '') {
            return true;
        }

        $data = json_decode($raw, true);
        if (! is_array($data)) {
            return true;
        }

        $expectedHash = (string) ($data['state_sha256'] ?? '');
        unset($data['state_sha256']);
        if ($expectedHash === '' || ! hash_equals($expectedHash, hash('sha256', self::encodeCanonical($data)))) {
            return true;
        }

        if (($data['status'] ?? null) !== 'OPEN') {
            return true;
        }

        return ($data['reconcile_status'] ?? null) !== 'completed'
            || ($data['storage_isolated'] ?? false) !== true
            || ($data['manual_review_confirmed'] ?? false) !== true
            || trim((string) ($data['reopened_by'] ?? '')) === '';
    }

    /**
     * @return array<string, mixed>
     */
    public static function readState(): array
    {
        $path = self::stateFilePath();
        if (! is_file($path)) {
            return [
                'status' => self::isLocked() ? 'RECOVERY_LOCKED' : 'UNINITIALIZED',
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
     * @return array<string, mixed>
     */
    public static function enterRecovery(
        string $reason,
        ?string $operator = null,
        ?string $targetEnv = null,
        ?string $targetDb = null
    ): array {
        $prev = self::readState();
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
            'entered_at' => gmdate('c'),
            'entered_by' => trim((string) ($operator ?: 'system')),
            'reason' => $reason,
            'target_env' => $targetEnv ?: (string) config('app.env'),
            'target_db_identity' => $targetDb ?: self::currentDatabaseName(),
            'last_manifest_id' => $prev['last_manifest_id'] ?? null,
            'last_manifest_checksum' => $prev['last_manifest_checksum'] ?? null,
            'last_sequence' => (int) ($prev['last_sequence'] ?? 0),
            'checkpoint_path' => $prev['checkpoint_path'] ?? null,
            'storage_isolated' => false,
            'manual_review_confirmed' => false,
            'reopened_at' => null,
            'reopened_by' => null,
            'last_error' => null,
            'history' => array_slice($history, -20),
        ];

        self::writeState($state);

        return $state;
    }

    /**
     * @param  array<string, mixed>  $updates
     * @return array<string, mixed>
     */
    public static function updateRecoveryState(array $updates, string $eventName, ?string $operator = null): array
    {
        $prev = self::readState();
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
            'last_sequence' => 0,
            'storage_isolated' => false,
            'manual_review_confirmed' => false,
        ], $prev, $updates, [
            'status' => 'RECOVERY_LOCKED',
            'reopened_at' => null,
            'reopened_by' => null,
            'history' => array_slice($history, -20),
        ]);

        self::writeState($merged);

        return $merged;
    }

    /**
     * @param  array<string, mixed>  $verificationSummary
     * @return array<string, mixed>
     */
    public static function reopen(
        string $operator,
        bool $storageIsolated,
        bool $manualReviewConfirmed,
        array $verificationSummary = []
    ): array {
        $prev = self::readState();
        if (($prev['reconcile_status'] ?? null) !== 'completed') {
            throw new \RuntimeException('FAIL-CLOSED: Layanan tidak dapat dibuka sebelum rekonsiliasi DR berstatus completed.');
        }
        if (! $storageIsolated || ! $manualReviewConfirmed || trim($operator) === '') {
            throw new \RuntimeException('FAIL-CLOSED: Buka layanan memerlukan --operator, --storage-isolated, dan --confirm-manual-review.');
        }

        $history = is_array($prev['history'] ?? null) ? $prev['history'] : [];
        $history[] = [
            'event' => 'REOPEN_SERVICE',
            'at' => gmdate('c'),
            'by' => trim($operator),
        ];

        $state = array_merge($prev, [
            'status' => 'OPEN',
            'storage_isolated' => true,
            'manual_review_confirmed' => true,
            'reopened_at' => gmdate('c'),
            'reopened_by' => trim($operator),
            'verification' => $verificationSummary,
            'last_error' => null,
            'history' => array_slice($history, -20),
        ]);

        self::writeState($state);

        return $state;
    }

    public static function clearForTests(): void
    {
        if (! app()->runningUnitTests() && ! app()->environment(['testing', 'e2e'])) {
            throw new \RuntimeException('clearForTests hanya boleh dijalankan pada environment uji.');
        }

        $path = self::stateFilePath();
        if (is_file($path)) {
            @unlink($path);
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
        if ($seqInt === $minSeq && $minSeq > 0) {
            $sameIdentity = ($manifest['manifest_id'] === ($expected['last_manifest_id'] ?? null))
                && hash_equals((string) ($expected['last_manifest_checksum'] ?? ''), $computedChecksum);
            if (! $sameIdentity) {
                return ['valid' => false, 'reason_code' => 'sequence_conflict', 'error' => "Sequence manifest ({$seqInt}) sudah terpakai oleh manifest berbeda.", 'checksum_sha256' => $computedChecksum];
            }
        }

        try {
            $genAt = Carbon::parse((string) $manifest['generated_at']);
            $expAt = Carbon::parse((string) $manifest['expires_at']);
            Carbon::parse((string) $manifest['token_revocation_cutoff']);
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'invalid_timestamp', 'error' => 'Format timestamp manifest tidak valid.', 'checksum_sha256' => $computedChecksum];
        }

        if ($genAt->gt(now()->addMinutes(5))) {
            return ['valid' => false, 'reason_code' => 'future_manifest', 'error' => 'Timestamp generated_at manifest berada di masa depan.', 'checksum_sha256' => $computedChecksum];
        }

        if (now()->gt($expAt)) {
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

        // Uji dekripsi kolom two_factor_secret terenkripsi jika ada baris 2FA di DB
        try {
            $sampleCipher = DB::table('users')
                ->whereNotNull('two_factor_secret')
                ->where('two_factor_secret', '!=', '')
                ->value('two_factor_secret');
            if (is_string($sampleCipher) && $sampleCipher !== '') {
                Crypt::decryptString($sampleCipher);
            }
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'two_factor_decrypt_failed', 'error' => 'APP_KEY runtime gagal mendekripsi two_factor_secret tersimpan di database restore.', 'checksum_sha256' => $computedChecksum];
        }

        return ['valid' => true, 'reason_code' => null, 'error' => null, 'checksum_sha256' => $computedChecksum];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function writeState(array $data): void
    {
        $path = self::stateFilePath();
        $dir = dirname($path);
        if (! is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }

        unset($data['state_sha256']);
        $data['state_sha256'] = hash('sha256', self::encodeCanonical($data));
        file_put_contents($path, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n", LOCK_EX);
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
