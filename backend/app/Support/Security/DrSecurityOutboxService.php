<?php

declare(strict_types=1);

namespace App\Support\Security;

use App\Models\DrSecurityOutbox;
use App\Models\DriveUnit;
use App\Models\DriveShare;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Transactional DR Security Outbox recorder & canonical hash-chain helper (DEC-04a).
 */
final class DrSecurityOutboxService
{
    public const LOCK_NAMESPACE_DELIVERY_BARRIER = 7042005;
    public const LOCK_NAMESPACE_ENTITY = 7042100;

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
     * Peroleh shared delivery-barrier & per-entity advisory locks (PostgreSQL) secara deterministik
     * SEBELUM mutasi entitas atau alokasi outbox untuk mencegah visibility gap & lock inversion.
     *
     * @param  list<string>  $entityKeys
     */
    public static function acquireWriterLocks(array $entityKeys): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        // Urutan lock selalu: shared barrier 7042005 -> sorted entity keys (7042100, hashtext).
        DB::statement('SELECT pg_advisory_xact_lock_shared(?)', [self::LOCK_NAMESPACE_DELIVERY_BARRIER]);

        $normalized = [];
        foreach ($entityKeys as $rawKey) {
            $k = trim((string) $rawKey);
            if ($k !== '') {
                $normalized[$k] = $k;
            }
        }
        if ($normalized === []) {
            return;
        }

        $sorted = array_values($normalized);
        sort($sorted, SORT_STRING);

        foreach ($sorted as $entityKey) {
            DB::statement('SELECT pg_advisory_xact_lock(?, hashtext(?))', [self::LOCK_NAMESPACE_ENTITY, $entityKey]);
        }
    }

    /**
     * Jalankan mutasi security-critical dalam transaksi atomik dengan advisory lock sebelum menulis baris.
     *
     * @template T
     *
     * @param  list<string>  $entityKeys
     * @param  callable(): T  $callback
     * @return T
     */
    public static function transactionalMutation(array $entityKeys, callable $callback): mixed
    {
        return DB::transaction(static function () use ($entityKeys, $callback) {
            self::acquireWriterLocks($entityKeys);

            return $callback();
        }, 3);
    }

    /**
     * Daftarkan hook Eloquent pre-mutasi untuk memastikan advisory lock diperoleh sebelum SQL write dalam TX.
     *
     * @param  class-string<\Illuminate\Database\Eloquent\Model>  $modelClass
     */
    public static function registerAdvisoryLockHooks(string $modelClass, string $aggregateType): void
    {
        $lockModel = static function ($model) use ($aggregateType): void {
            if (self::isSuppressed() || DB::getDriverName() !== 'pgsql' || DB::transactionLevel() === 0) {
                return;
            }

            $keys = [];
            $id = $model->getKey();
            if ($id !== null && $id !== '') {
                $keys[] = "{$aggregateType}:{$id}";
                if ($aggregateType === 'user') {
                    $keys[] = "drive_unit_member:{$id}";
                }
            }
            if ($aggregateType === 'drive_share') {
                if (! empty($model->file_id)) {
                    $keys[] = "drive_file:{$model->file_id}";
                }
                if (! empty($model->folder_id)) {
                    $keys[] = "drive_folder:{$model->folder_id}";
                }
            }

            self::acquireWriterLocks($keys);
        };

        foreach (['creating', 'updating', 'deleting'] as $event) {
            $modelClass::$event($lockModel);
        }
        if (method_exists($modelClass, 'restoring')) {
            $modelClass::restoring($lockModel);
        }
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
        if (in_array(trim($eventType), CorrectiveAuthorization::EVENTS, true)) {
            throw new \DomainException('Corrective events require independently signed authorization.');
        }

        return self::writeEvent($eventType, $aggregateType, $aggregateId, $payload, $actorUserId);
    }

    private static function writeEvent(
        string $eventType,
        string $aggregateType,
        string|int $aggregateId,
        array $payload,
        ?int $actorUserId = null,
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

        // Pastikan writer dalam transaksi Postgres tetap memegang shared delivery barrier.
        if (DB::getDriverName() === 'pgsql' && DB::transactionLevel() > 0) {
            DB::statement('SELECT pg_advisory_xact_lock_shared(?)', [self::LOCK_NAMESPACE_DELIVERY_BARRIER]);
        }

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

    public static function replayIdentity(string $identifier, ?\DateTimeInterface $createdAt = null): array
    {
        return [
            'identifier_sha256' => $identifier !== '' ? hash('sha256', $identifier) : null,
            'created_at' => $createdAt ? DrTimestamp::toUtcIso8601($createdAt, withMicroseconds: true) : null,
        ];
    }

    public static function recordUserSnapshot(User $user, string $reason, ?int $actorUserId = null): ?DrSecurityOutbox
    {
        return self::record(
            $reason === 'deleted' ? 'user.deleted' : ($user->is_active ? 'user.iam_changed' : 'user.deactivated'),
            'user',
            (int) $user->getKey(),
            [
                'id' => (int) $user->getKey(),
                'identity' => self::replayIdentity((string) $user->username, $user->created_at),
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
                'identity' => self::replayIdentity((string) $user->username, $user->created_at),
                'reason' => $reason,
            ],
            $actorUserId
        );
    }

    /** Append an independently authorized action without rewriting an earlier journal event. */
    public static function recordCorrectiveUserDeletion(array $proof): ?DrSecurityOutbox
    {
        return self::recordAuthorizedAction(CorrectiveAuthorization::CORRECTION, $proof);
    }

    public static function recordAuthorizedAction(string $eventType, array $proof): ?DrSecurityOutbox
    {
        CorrectiveTrustRegistry::require(app()->runningInConsole());
        $environment = app()->environment();
        $database = DrRecoveryGate::currentDatabaseName();
        $envelope = CorrectiveAuthorization::verify($proof, $environment, $database);
        $requiredType = isset($envelope['predecessor'])
            ? CorrectiveAuthorization::REAUTHORIZATION : CorrectiveAuthorization::authorizedAction($envelope);
        CorrectiveTrustRegistry::require($eventType === $requiredType);
        $authorizationId = $envelope['authorization_id'];
        $userId = $envelope['subject']['id'];
        $keys = ["corrective_authorization:{$authorizationId}", "user:{$userId}", "drive_unit_member:{$userId}"];

        return self::transactionalMutation($keys, static function () use (
            $userId, $proof, $authorizationId, $environment, $database, $eventType
        ): ?DrSecurityOutbox {
            $authorizationField = DB::getDriverName() === 'pgsql'
                ? "payload_json::jsonb->>'authorization_id'" : "json_extract(payload_json, '$.authorization_id')";
            $prior = DrSecurityOutbox::whereIn('event_type', CorrectiveAuthorization::EVENTS)
                ->whereRaw("{$authorizationField} = ?", [$authorizationId])->first();
            $envelope = CorrectiveAuthorization::verify($proof, $environment, $database, recording: ! $prior);
            $payload = ['id' => $userId, 'authorization_id' => $authorizationId, 'proof' => $proof];
            if ($prior) {
                CorrectiveTrustRegistry::require($prior->payload_sha256 === CorrectiveTrustRegistry::digest($payload));

                return $prior;
            }

            $binding = DrSecurityOutbox::where('event_uuid', $envelope['anchor']['event_uuid'])->where('status', 'delivered')->first();
            CorrectiveTrustRegistry::require($binding !== null);
            $source = $binding->toArray();
            $source['payload'] = json_decode($binding->payload_json, true, flags: JSON_THROW_ON_ERROR);
            CorrectiveAuthorization::verifyAnchor($envelope, $source);
            if ($eventType === CorrectiveAuthorization::REAUTHORIZATION) {
                $predecessor = $envelope['predecessor'];
                $previous = DrSecurityOutbox::where('event_uuid', $predecessor['event_uuid'])
                    ->whereIn('event_type', CorrectiveAuthorization::EVENTS)->where('status', 'delivered')->first();
                CorrectiveTrustRegistry::require($previous !== null);
                $priorPayload = json_decode($previous->payload_json, true, flags: JSON_THROW_ON_ERROR);
                $priorEnvelope = CorrectiveAuthorization::verify($priorPayload['proof'], $environment, $database, historical: true);
                $registry = app(CorrectiveTrustRegistry::class)->current($environment, $database);
                $retiredKey = $registry['keys'][$priorEnvelope['key_fingerprint']] ?? [];
                $predecessorField = DB::getDriverName() === 'pgsql'
                    ? "payload_json::jsonb #>> '{proof,envelope,predecessor,authorization_id}'"
                    : "json_extract(payload_json, '$.proof.envelope.predecessor.authorization_id')";
                CorrectiveTrustRegistry::require(! DrSecurityOutbox::where('event_type', CorrectiveAuthorization::REAUTHORIZATION)
                    ->whereRaw("{$predecessorField} = ?", [$predecessor['authorization_id']])->exists()
                    && in_array($retiredKey['status'] ?? null, ['COMPROMISED', 'REVOKED'], true)
                    && $envelope['issued_at'] >= ($retiredKey['revoked_at'] ?? '') && $envelope['issued_at'] > $priorEnvelope['issued_at']
                    && $previous->journal_seq === $predecessor['journal_seq'] && $previous->event_hash === $predecessor['event_hash']
                    && $previous->payload_sha256 === CorrectiveTrustRegistry::digest($priorPayload)
                    && $priorEnvelope['authorization_id'] === $predecessor['authorization_id']
                    && CorrectiveTrustRegistry::digest($priorEnvelope) === $predecessor['envelope_sha256']
                    && CorrectiveAuthorization::authorizedAction($priorEnvelope) === $envelope['action']
                    && CorrectiveTrustRegistry::digest($priorEnvelope['subject']) === CorrectiveTrustRegistry::digest($envelope['subject'])
                    && CorrectiveTrustRegistry::digest($priorEnvelope['anchor']) === CorrectiveTrustRegistry::digest($envelope['anchor']));
            } elseif ($eventType === CorrectiveAuthorization::CORRECTION) {
                CorrectiveTrustRegistry::require(! User::withTrashed()->whereKey($userId)->exists());
            }

            return self::writeEvent($eventType, 'user', $userId, $payload);
        });
    }

    /**
     * @param  list<int|string>  $shareIds
     */
    public static function revokeSharesByIds(array $shareIds, string $reason, ?int $actorUserId = null): int
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $shareIds), static fn (int $id): bool => $id > 0)));
        if ($ids === []) {
            return 0;
        }

        $entityKeys = array_map(static fn (int $id): string => "drive_share:{$id}", $ids);

        return self::transactionalMutation($entityKeys, static function () use ($ids, $reason, $actorUserId): int {
            $shares = DriveShare::whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get();
            if ($shares->isEmpty()) {
                return 0;
            }
            $identities = $shares->mapWithKeys(static fn (DriveShare $share): array => [
                $share->id => self::shareFingerprint($share),
            ])->all();
            $ids = $shares->modelKeys();
            $count = DriveShare::whereIn('id', $ids)->delete();
            self::record('drive_share.bulk_revoked', 'drive_share_batch', (string) $ids[0], [
                'deleted_share_ids' => $ids,
                'share_bindings' => $identities,
                'reason' => $reason,
            ], $actorUserId);

            return $count;
        });
    }

    public static function shareFingerprint(DriveShare $share): string
    {
        return hash('sha256', self::canonicalJson([
            'id' => (int) $share->id,
            'file_id' => $share->file_id,
            'folder_id' => $share->folder_id,
            'user_id' => $share->user_id,
            'unit_id' => $share->unit_id,
            'share_type' => $share->share_type,
            'created_by' => $share->created_by,
            'created_at' => $share->created_at ? DrTimestamp::toUtcIso8601($share->created_at, withMicroseconds: true) : null,
        ]));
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
        $user = User::withTrashed()->find($userId);
        $unitSlugs = DriveUnit::whereIn('id', $unitIds)->pluck('slug', 'id')->all();

        return self::record('drive_unit_member.changed', 'drive_unit_member', (string) $userId, [
            'user_id' => $userId,
            'unit_ids' => array_values(array_unique(array_map('intval', $unitIds))),
            'user_identity' => $user ? self::replayIdentity((string) $user->username, $user->created_at) : null,
            'unit_slugs' => $unitSlugs,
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
     * Resolusi & validasi kunci HMAC jurnal online (terpisah dari APP_KEY, state key, manifest key, dan cutoff key).
     *
     * @param  array<string, string>  $otherKeyOverrides
     * @return array{key: string, key_id: string}
     */
    public static function resolveAndValidateJournalSigningKey(
        ?string $keyFile = null,
        ?string $explicitKeyId = null,
        array $otherKeyOverrides = []
    ): array {
        $rawKey = self::readKeyFromFileOrEnv($keyFile, 'DRIVE_DR_JOURNAL_SIGNING_KEY', 'journal signing');

        if ($rawKey === '' || strlen($rawKey) < 16) {
            throw new \RuntimeException('FAIL-CLOSED [journal_key_missing]: DRIVE_DR_JOURNAL_SIGNING_KEY wajib >= 16 karakter.');
        }

        self::assertDistinctFromOtherKeys('DRIVE_DR_JOURNAL_SIGNING_KEY', 'journal_key', $rawKey, $otherKeyOverrides);

        $keyId = trim((string) ($explicitKeyId ?: ($_ENV['DRIVE_DR_JOURNAL_KEY_ID'] ?? $_SERVER['DRIVE_DR_JOURNAL_KEY_ID'] ?? getenv('DRIVE_DR_JOURNAL_KEY_ID') ?: 'journal-key-v1')));

        return [
            'key' => $rawKey,
            'key_id' => $keyId !== '' ? $keyId : 'journal-key-v1',
        ];
    }

    /**
     * Resolusi & validasi kunci HMAC otoritas authoritative incident cutoff (independen dari ke-4 kunci lainnya).
     *
     * @param  array<string, string>  $otherKeyOverrides
     * @return array{key: string, key_id: string}
     */
    public static function resolveAndValidateCutoffSigningKey(
        ?string $keyFile = null,
        ?string $explicitKeyId = null,
        array $otherKeyOverrides = []
    ): array {
        $rawKey = self::readKeyFromFileOrEnv($keyFile, 'DRIVE_DR_CUTOFF_SIGNING_KEY', 'cutoff signing');

        if ($rawKey === '' || strlen($rawKey) < 16) {
            throw new \RuntimeException('FAIL-CLOSED [cutoff_key_missing]: DRIVE_DR_CUTOFF_SIGNING_KEY wajib >= 16 karakter.');
        }

        self::assertDistinctFromOtherKeys('DRIVE_DR_CUTOFF_SIGNING_KEY', 'cutoff_key', $rawKey, $otherKeyOverrides);

        $keyId = trim((string) ($explicitKeyId ?: ($_ENV['DRIVE_DR_CUTOFF_KEY_ID'] ?? $_SERVER['DRIVE_DR_CUTOFF_KEY_ID'] ?? getenv('DRIVE_DR_CUTOFF_KEY_ID') ?: 'cutoff-key-v1')));

        return [
            'key' => $rawKey,
            'key_id' => $keyId !== '' ? $keyId : 'cutoff-key-v1',
        ];
    }

    /**
     * Tandatangani artifact authoritative_incident_cutoff dengan kunci otoritas independen.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function signAuthoritativeCutoff(array $payload, string $cutoffKey, string $keyId = 'cutoff-key-v1'): array
    {
        if (strlen($cutoffKey) < 16) {
            throw new \InvalidArgumentException('DRIVE_DR_CUTOFF_SIGNING_KEY minimal 16 karakter.');
        }

        unset($payload['signature_hmac_sha256']);
        $normalized = array_merge([
            'artifact_type' => 'authoritative_incident_cutoff',
            'key_id' => $keyId,
        ], $payload);
        $normalized['key_id'] = trim((string) ($normalized['key_id'] ?? $keyId)) ?: 'cutoff-key-v1';
        $normalized['signature_hmac_sha256'] = hash_hmac('sha256', self::canonicalJson($normalized), $cutoffKey);

        return $normalized;
    }

    /**
     * Verifikasi ketat artifact authoritative_incident_cutoff terhadap key map, identitas source, epoch, expiry, & anti-rollback.
     *
     * @param  array<string, mixed>  $cutoff
     * @param  array<string, string>  $cutoffKeyMap
     * @param  array{source_env: string, source_db_identity: string, recovery_epoch: int, last_verified_cutoff_seq?: int, consumed_cutoff_ids?: list<string>}  $expected
     * @return array{valid: bool, reason_code: ?string, error: ?string}
     */
    public static function verifyAuthoritativeCutoff(array $cutoff, array $cutoffKeyMap, array $expected): array
    {
        if (($cutoff['artifact_type'] ?? null) !== 'authoritative_incident_cutoff') {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_invalid_type', 'error' => 'artifact_type wajib authoritative_incident_cutoff.'];
        }

        foreach (['source_env', 'source_db_identity', 'last_event_hash', 'issued_at', 'expires_at', 'cutoff_id', 'key_id', 'signature_hmac_sha256'] as $reqStr) {
            if (! is_string($cutoff[$reqStr] ?? null) || trim((string) $cutoff[$reqStr]) === '') {
                return ['valid' => false, 'reason_code' => 'authoritative_cutoff_missing_field', 'error' => "Field wajib cutoff hilang/kosong: {$reqStr}."];
            }
        }

        foreach (['recovery_epoch', 'cutoff_seq', 'last_committed_outbox_id'] as $reqInt) {
            $val = $cutoff[$reqInt] ?? null;
            if (! is_int($val) && ! (is_string($val) && ctype_digit($val))) {
                return ['valid' => false, 'reason_code' => 'authoritative_cutoff_missing_field', 'error' => "Field integer wajib cutoff tidak valid: {$reqInt}."];
            }
            if ((int) $val < 0) {
                return ['valid' => false, 'reason_code' => 'authoritative_cutoff_invalid_range', 'error' => "Field {$reqInt} tidak boleh negatif."];
            }
        }

        $committedOutboxId = (int) $cutoff['last_committed_outbox_id'];
        if ($committedOutboxId > 0 && (! is_string($cutoff['last_committed_event_uuid'] ?? null) || trim((string) $cutoff['last_committed_event_uuid']) === '')) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_missing_committed_event_uuid', 'error' => 'last_committed_event_uuid wajib diisi bila last_committed_outbox_id > 0.'];
        }

        $keyId = trim((string) $cutoff['key_id']);
        $sig = (string) $cutoff['signature_hmac_sha256'];
        if (! isset($cutoffKeyMap[$keyId])) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_signature_invalid', 'error' => "key_id cutoff '{$keyId}' tidak dikenali."];
        }

        $forSig = $cutoff;
        unset($forSig['signature_hmac_sha256']);
        if (! hash_equals($sig, hash_hmac('sha256', self::canonicalJson($forSig), $cutoffKeyMap[$keyId]))) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_signature_invalid', 'error' => 'Signature HMAC-SHA256 authoritative cutoff tidak valid.'];
        }

        if (strcasecmp((string) $cutoff['source_env'], (string) $expected['source_env']) !== 0) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_source_env_mismatch', 'error' => 'source_env cutoff tidak cocok dengan sumber pemulihan.'];
        }

        if ((string) $cutoff['source_db_identity'] !== (string) $expected['source_db_identity']) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_source_db_mismatch', 'error' => 'source_db_identity cutoff tidak cocok.'];
        }

        if ((int) $cutoff['recovery_epoch'] !== (int) $expected['recovery_epoch']) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_epoch_mismatch', 'error' => 'recovery_epoch cutoff tidak cocok dengan epoch recovery aktif.'];
        }

        try {
            $issuedAt = DrTimestamp::parseToUtc((string) $cutoff['issued_at']);
            $expiresAt = DrTimestamp::parseToUtc((string) $cutoff['expires_at']);
        } catch (\Throwable) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_invalid_timestamp', 'error' => 'Format timestamp cutoff tidak valid.'];
        }

        $nowUtc = CarbonImmutable::now('UTC');
        if ($issuedAt->gt($nowUtc->addMinutes(5))) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_future_issued', 'error' => 'issued_at cutoff berada di masa depan.'];
        }
        if ($expiresAt->lte($issuedAt) || $nowUtc->gt($expiresAt)) {
            return ['valid' => false, 'reason_code' => 'authoritative_cutoff_expired', 'error' => 'Authoritative incident cutoff sudah kedaluwarsa.'];
        }

        $lastVerifiedSeq = (int) ($expected['last_verified_cutoff_seq'] ?? 0);
        if ((int) $cutoff['cutoff_seq'] < $lastVerifiedSeq) {
            return ['valid' => false, 'reason_code' => 'stale_authoritative_cutoff', 'error' => 'cutoff_seq lebih kecil dari cutoff yang telah terpasang sebelumnya (rollback ditolak).'];
        }

        $consumedIds = array_map('strval', (array) ($expected['consumed_cutoff_ids'] ?? []));
        if (in_array((string) $cutoff['cutoff_id'], $consumedIds, true)) {
            return ['valid' => false, 'reason_code' => 'replayed_authoritative_cutoff', 'error' => 'cutoff_id sudah pernah dikonsumsi pada rekonsiliasi sebelumnya (replay ditolak).'];
        }

        return ['valid' => true, 'reason_code' => null, 'error' => null];
    }

    /**
     * @param  array<string, string>  $otherOverrides
     */
    public static function assertDistinctFromOtherKeys(string $envName, string $codePrefix, string $candidateKey, array $otherOverrides = []): void
    {
        $appKey = trim((string) ($otherOverrides['APP_KEY'] ?? config('app.key', '')));
        if ($appKey !== '') {
            if (hash_equals($appKey, $candidateKey)) {
                throw new \RuntimeException("FAIL-CLOSED [{$codePrefix}_equals_app_key]: {$envName} wajib terpisah dari APP_KEY.");
            }
            if (str_starts_with($appKey, 'base64:')) {
                $decoded = base64_decode(substr($appKey, 7), true);
                if (is_string($decoded) && $decoded !== '' && hash_equals($decoded, $candidateKey)) {
                    throw new \RuntimeException("FAIL-CLOSED [{$codePrefix}_equals_app_key]: {$envName} wajib terpisah dari APP_KEY.");
                }
            }
        }

        $peers = [
            'DRIVE_DR_STATE_HMAC_KEY' => [$codePrefix . '_equals_state_key', trim((string) ($otherOverrides['DRIVE_DR_STATE_HMAC_KEY'] ?? DrRecoveryGate::resolveStateHmacKey()))],
            'DRIVE_DR_JOURNAL_SIGNING_KEY' => [$codePrefix . '_equals_journal_key', trim((string) ($otherOverrides['DRIVE_DR_JOURNAL_SIGNING_KEY'] ?? ($_ENV['DRIVE_DR_JOURNAL_SIGNING_KEY'] ?? $_SERVER['DRIVE_DR_JOURNAL_SIGNING_KEY'] ?? getenv('DRIVE_DR_JOURNAL_SIGNING_KEY') ?: '')))],
            'DRIVE_DR_MANIFEST_HMAC_KEY' => [$codePrefix . '_equals_manifest_key', trim((string) ($otherOverrides['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? ($_ENV['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY') ?: '')))],
            'DRIVE_DR_CUTOFF_SIGNING_KEY' => [$codePrefix . '_equals_cutoff_key', trim((string) ($otherOverrides['DRIVE_DR_CUTOFF_SIGNING_KEY'] ?? ($_ENV['DRIVE_DR_CUTOFF_SIGNING_KEY'] ?? $_SERVER['DRIVE_DR_CUTOFF_SIGNING_KEY'] ?? getenv('DRIVE_DR_CUTOFF_SIGNING_KEY') ?: '')))],
        ];

        foreach ($peers as $peerName => [$errCode, $peerVal]) {
            if ($peerName === $envName || $peerVal === '') {
                continue;
            }
            if (hash_equals($peerVal, $candidateKey)) {
                throw new \RuntimeException("FAIL-CLOSED [{$errCode}]: {$envName} wajib terpisah dari {$peerName}.");
            }
        }
    }

    private static function readKeyFromFileOrEnv(?string $keyFile, string $envName, string $label): string
    {
        if ($keyFile !== null && trim($keyFile) !== '') {
            $path = trim($keyFile);
            if (! is_file($path)) {
                throw new \RuntimeException("FAIL-CLOSED: File kunci {$label} tidak ditemukan: {$path}.");
            }

            return trim((string) @file_get_contents($path));
        }

        $envKey = $_ENV[$envName]
            ?? $_SERVER[$envName]
            ?? getenv($envName);

        return is_string($envKey) ? trim($envKey) : '';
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
