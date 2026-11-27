<?php

declare(strict_types=1);

namespace App\Support\Security;

use App\Models\DrSecurityOutbox;
use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Transactional DR Security Outbox recorder & canonical hash-chain helper (DEC-04a).
 */
final class DrSecurityOutboxService
{
    private const BLOCKED_EXACT_KEYS = [
        'password',
        'password_hash',
        'remember_token',
        'token',
        'plain_text_token',
        'bearer',
        'secret',
        'two_factor_secret',
        'two_factor_recovery_codes',
        'signing_key',
        'hmac_key',
        'signature',
        'presigned_url',
        'access_key',
        'secret_key',
    ];

    private static int $suppressionDepth = 0;

    /** @var array<string, bool> */
    private static array $tableExistsCache = [];

    public static function clearCache(): void
    {
        self::$tableExistsCache = [];
    }

    /**
     * Jalankan callback tanpa merekam outbox (khusus replay DriveDrReconcileCommand).
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public static function withoutRecording(callable $callback): mixed
    {
        self::$suppressionDepth++;
        try {
            return $callback();
        } finally {
            self::$suppressionDepth = max(0, self::$suppressionDepth - 1);
        }
    }

    public static function isSuppressed(): bool
    {
        return self::$suppressionDepth > 0;
    }

    /**
     * Rekam event mutasi keamanan secara atomik di dalam transaksi DB caller.
     *
     * @param  array<string, mixed>  $payload
     */
    public static function record(
        string $eventType,
        string $aggregateType,
        string|int $aggregateId,
        array $payload = [],
        ?int $actorUserId = null
    ): ?DrSecurityOutbox {
        if (self::$suppressionDepth > 0) {
            return null;
        }

        $dbName = (string) DB::connection()->getDatabaseName();
        $cacheKey = DB::getDefaultConnection().'|'.$dbName;
        if ($dbName === ':memory:' || app()->runningUnitTests()) {
            if (! Schema::hasTable('dr_security_outbox')) {
                return null;
            }
        } elseif (! isset(self::$tableExistsCache[$cacheKey])) {
            if (! Schema::hasTable('dr_security_outbox')) {
                return null;
            }
            self::$tableExistsCache[$cacheKey] = true;
        }

        $actorId = $actorUserId;
        if ($actorId === null) {
            try {
                $authId = Auth::id();
                $actorId = is_numeric($authId) ? (int) $authId : null;
            } catch (\Throwable) {
                $actorId = null;
            }
        }

        $sanitized = self::sanitizePayload($payload);
        $canonicalPayload = self::canonicalJson($sanitized);
        $payloadSha = hash('sha256', $canonicalPayload);

        return DrSecurityOutbox::create([
            'event_uuid' => (string) Str::uuid(),
            'event_type' => substr(trim($eventType), 0, 80),
            'aggregate_type' => substr(trim($aggregateType), 0, 64),
            'aggregate_id' => substr((string) $aggregateId, 0, 64),
            'actor_user_id' => $actorId,
            'payload_json' => $canonicalPayload,
            'payload_sha256' => $payloadSha,
            'status' => 'pending',
            'delivery_attempts' => 0,
        ]);
    }

    public static function recordUserSnapshot(User $user, string $reason, ?int $actorUserId = null): ?DrSecurityOutbox
    {
        return self::record(
            $reason === 'deleted' ? 'user.deleted' : ($user->is_active ? 'user.iam_changed' : 'user.deactivated'),
            'user',
            (int) $user->getKey(),
            [
                'id' => (int) $user->getKey(),
                'username' => (string) $user->username,
                'name' => (string) $user->name,
                'email' => (string) $user->email,
                'is_active' => (bool) $user->is_active && ! $user->trashed(),
                'role' => (string) $user->role,
                'access_modules' => array_values(array_map('strval', (array) ($user->access_modules ?? []))),
                'module_roles' => (array) ($user->module_roles ?? []),
                'permissions' => array_values(array_map('strval', (array) ($user->permissions ?? []))),
                'must_change_password' => (bool) $user->must_change_password,
                'two_factor_enabled' => $user->two_factor_confirmed_at !== null,
                'deleted_at' => $user->deleted_at?->toIso8601String(),
                'reason' => $reason,
            ],
            $actorUserId
        );
    }

    public static function recordTokensRevoked(User $user, string $reason, ?int $actorUserId = null): ?DrSecurityOutbox
    {
        return self::record(
            'user.tokens_revoked',
            'user',
            (int) $user->getKey(),
            [
                'user_id' => (int) $user->getKey(),
                'username' => (string) $user->username,
                'reason' => $reason,
            ],
            $actorUserId
        );
    }

    /**
     * @param  list<int|string>  $shareIds
     */
    public static function recordBulkSharesRevoked(array $shareIds, string $reason, ?int $actorUserId = null): ?DrSecurityOutbox
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $shareIds), static fn (int $id): bool => $id > 0)));
        if ($ids === []) {
            return null;
        }

        return self::record('drive_share.bulk_revoked', 'drive_share_batch', (string) $ids[0], [
            'deleted_share_ids' => $ids,
            'reason' => $reason,
        ], $actorUserId);
    }

    /**
     * @param  list<int>  $unitIds
     */
    public static function recordUnitMemberMutation(
        int $userId,
        array $unitIds,
        string $action,
        string $reason,
        ?string $role = null,
        ?int $actorUserId = null
    ): ?DrSecurityOutbox {
        return self::record('drive_unit_member.changed', 'drive_unit_member', (string) $userId, [
            'user_id' => $userId,
            'unit_ids' => array_values(array_unique(array_map('intval', $unitIds))),
            'action' => $action,
            'role' => $role,
            'reason' => $reason,
        ], $actorUserId);
    }

    /**
     * @param  array<mixed>  $value
     */
    public static function canonicalJson(array $value): string
    {
        $sorted = self::sortRecursive($value);

        return (string) json_encode($sorted, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    public static function computeEventHash(
        int $journalSeq,
        string $eventUuid,
        string $eventType,
        string $payloadSha256,
        string $prevEventHash
    ): string {
        return hash('sha256', self::canonicalJson([
            'journal_seq' => $journalSeq,
            'event_uuid' => $eventUuid,
            'event_type' => $eventType,
            'payload_sha256' => $payloadSha256,
            'prev_event_hash' => $prevEventHash,
        ]));
    }

    /**
     * Resolusi & validasi kunci HMAC jurnal online (terpisah dari APP_KEY, state key, dan manifest key).
     *
     * @return array{key: string, key_id: string}
     */
    public static function resolveAndValidateJournalSigningKey(?string $keyFile = null, ?string $explicitKeyId = null): array
    {
        $rawKey = '';
        if ($keyFile !== null && trim($keyFile) !== '') {
            $path = trim($keyFile);
            if (! is_file($path)) {
                throw new \RuntimeException("FAIL-CLOSED: File kunci journal signing tidak ditemukan: {$path}.");
            }
            $rawKey = trim((string) @file_get_contents($path));
        } else {
            $envKey = $_ENV['DRIVE_DR_JOURNAL_SIGNING_KEY']
                ?? $_SERVER['DRIVE_DR_JOURNAL_SIGNING_KEY']
                ?? getenv('DRIVE_DR_JOURNAL_SIGNING_KEY');
            $rawKey = is_string($envKey) ? trim($envKey) : '';
        }

        if ($rawKey === '' || strlen($rawKey) < 16) {
            throw new \RuntimeException('FAIL-CLOSED [journal_key_missing]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib >= 16 karakter.');
        }

        $appKey = trim((string) config('app.key', ''));
        if ($appKey !== '') {
            if (hash_equals($appKey, $rawKey)) {
                throw new \RuntimeException('FAIL-CLOSED [journal_key_equals_app_key]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib terpisah dari APP_KEY.');
            }
            if (str_starts_with($appKey, 'base64:')) {
                $decoded = base64_decode(substr($appKey, 7), true);
                if (is_string($decoded) && $decoded !== '' && hash_equals($decoded, $rawKey)) {
                    throw new \RuntimeException('FAIL-CLOSED [journal_key_equals_app_key]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib terpisah dari APP_KEY.');
                }
            }
        }

        $stateKey = DrRecoveryGate::resolveStateHmacKey();
        if ($stateKey !== '' && hash_equals($stateKey, $rawKey)) {
            throw new \RuntimeException('FAIL-CLOSED [journal_key_equals_state_key]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib terpisah dari DRIVE_DR_STATE_HMAC_KEY.');
        }

        $manifestKey = trim((string) ($_ENV['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY') ?: ''));
        if ($manifestKey !== '' && hash_equals($manifestKey, $rawKey)) {
            throw new \RuntimeException('FAIL-CLOSED [journal_key_equals_manifest_key]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib terpisah dari DRIVE_DR_MANIFEST_HMAC_KEY.');
        }

        $keyId = trim((string) ($explicitKeyId ?: ($_ENV['DRIVE_DR_JOURNAL_KEY_ID'] ?? $_SERVER['DRIVE_DR_JOURNAL_KEY_ID'] ?? getenv('DRIVE_DR_JOURNAL_KEY_ID') ?: 'journal-key-v1')));

        return [
            'key' => $rawKey,
            'key_id' => $keyId !== '' ? $keyId : 'journal-key-v1',
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private static function sanitizePayload(array $data): array
    {
        $out = [];
        foreach ($data as $key => $val) {
            $keyStr = strtolower((string) $key);
            if ($keyStr !== 'must_change_password'
                && $keyStr !== 'two_factor_enabled'
                && $keyStr !== 'has_password'
                && (in_array($keyStr, self::BLOCKED_EXACT_KEYS, true)
                    || str_ends_with($keyStr, '_secret')
                    || str_ends_with($keyStr, '_password')
                    || str_ends_with($keyStr, '_token')
                    || str_contains($keyStr, 'signing_key')
                    || str_contains($keyStr, 'hmac_key'))) {
                continue;
            }

            $out[$key] = is_array($val) ? self::sanitizePayload($val) : $val;
        }

        return $out;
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
