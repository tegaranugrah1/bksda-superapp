<?php

declare(strict_types=1);

namespace App\Support\Security;

use DateTimeImmutable;
use Illuminate\Support\Str;

final class CorrectiveAuthorization
{
    public static function verify(array $proof, string $environment, string $database, bool $recording = false): array
    {
        self::fields($proof, ['envelope', 'timestamp']);
        $envelope = self::fields($proof['envelope'] ?? null, [
            'purpose', 'source_env', 'source_db_identity', 'authorization_id', 'anchor', 'subject',
            'evidence', 'evidence_sha256', 'key_fingerprint', 'issued_at', 'ed25519_sig',
        ]);
        $timestamp = self::fields($proof['timestamp'] ?? null, ['purpose', 'envelope_sha256', 'issued_at', 'ed25519_sig']);
        $anchor = self::fields($envelope['anchor'], ['journal_seq', 'event_uuid', 'event_hash', 'payload_sha256']);
        $subject = self::fields($envelope['subject'], ['id', 'identity']);
        $identity = self::fields($subject['identity'], ['identifier_sha256', 'created_at']);
        $evidence = self::fields($envelope['evidence'], ['identity_sha256', 'creation_sha256', 'deletion_sha256']);

        CorrectiveTrustRegistry::require(
            ($envelope['source_env'] === $environment) && $envelope['source_db_identity'] === $database
            && is_string($envelope['authorization_id']) && Str::isUuid($envelope['authorization_id'])
            && strtolower($envelope['authorization_id']) === $envelope['authorization_id']
            && is_int($subject['id']) && $subject['id'] > 0
            && is_int($anchor['journal_seq']) && $anchor['journal_seq'] > 0
            && is_string($anchor['event_uuid']) && Str::isUuid($anchor['event_uuid'])
            && $envelope['evidence_sha256'] === CorrectiveTrustRegistry::digest($evidence)
            && $timestamp['envelope_sha256'] === CorrectiveTrustRegistry::digest($envelope)
            && $timestamp['issued_at'] === $envelope['issued_at']
        );
        foreach ([$identity['identifier_sha256'], $anchor['event_hash'], $anchor['payload_sha256'],
            $envelope['key_fingerprint'], ...array_values($evidence)] as $digest) {
            CorrectiveTrustRegistry::require(is_string($digest) && preg_match('/^[a-f0-9]{64}$/D', $digest) === 1);
        }

        $issued = CorrectiveTrustRegistry::time($timestamp['issued_at']);
        $now = new DateTimeImmutable('now');
        CorrectiveTrustRegistry::require($issued <= $now && CorrectiveTrustRegistry::time($identity['created_at']) <= $issued);
        $registry = app(CorrectiveTrustRegistry::class)->current($environment, $database);
        CorrectiveTrustRegistry::verifySignature($timestamp, $registry['timestamp_key'], 'drive-dr-corrective-time-v1');

        $entry = $registry['keys'][$envelope['key_fingerprint']] ?? [];
        $key = CorrectiveTrustRegistry::publicKey($entry['public_key'] ?? null);
        CorrectiveTrustRegistry::require($key !== $registry['timestamp_key'] && $key !== $registry['registry_key']
            && hash('sha256', $key) === $envelope['key_fingerprint']);
        CorrectiveTrustRegistry::verifySignature($envelope, $key, 'drive-dr-corrective-user-deletion-v2');

        $status = $entry['status'] ?? null;
        CorrectiveTrustRegistry::require(in_array($status, ['ACTIVE', 'RETIRED', 'EXPIRED'], true)
            && array_key_exists('retired_at', $entry) && array_key_exists('revoked_at', $entry)
            && array_key_exists('revocation_reason', $entry)
            && $entry['revoked_at'] === null && $entry['revocation_reason'] === null);
        $from = CorrectiveTrustRegistry::time($entry['valid_from'] ?? null);
        $until = CorrectiveTrustRegistry::time($entry['valid_until'] ?? null);
        $retirement = $entry['retired_at'] === null ? null : CorrectiveTrustRegistry::time($entry['retired_at']);
        CorrectiveTrustRegistry::require($issued >= $from && $issued < $until
            && ($retirement === null || ($retirement >= $from && $retirement <= $now && $issued < $retirement))
            && ($status !== 'ACTIVE' || $retirement === null)
            && ($status !== 'RETIRED' || $retirement !== null)
            && ($status !== 'EXPIRED' || $until <= $now)
            && (! $recording || ($status === 'ACTIVE' && $now < $until)));

        return $envelope;
    }

    /** Compare the attested identity with the exact historic payload and chain data. */
    public static function verifyAnchor(array $envelope, array $event): void
    {
        $payload = $event['payload'] ?? [];
        CorrectiveTrustRegistry::require(is_array($payload));
        $subject = $envelope['subject'];
        $anchor = $envelope['anchor'];
        $type = $event['event_type'] ?? null;
        CorrectiveTrustRegistry::require(in_array($type, ['user.iam_changed', 'user.deactivated', 'user.deleted'], true)
            && ($event['aggregate_type'] ?? null) === 'user'
            && (string) ($event['aggregate_id'] ?? '') === (string) $subject['id']
            && ($payload['id'] ?? null) === $subject['id']
            && ($event['journal_seq'] ?? null) === $anchor['journal_seq']
            && ($event['event_uuid'] ?? null) === $anchor['event_uuid']
            && ($event['payload_sha256'] ?? null) === $anchor['payload_sha256']
            && CorrectiveTrustRegistry::digest($payload) === $anchor['payload_sha256']
            && ($event['event_hash'] ?? null) === $anchor['event_hash']
            && is_string($event['prev_event_hash'] ?? null)
            && DrSecurityOutboxService::computeEventHash($anchor['journal_seq'], $anchor['event_uuid'], $type,
                $anchor['payload_sha256'], $event['prev_event_hash']) === $anchor['event_hash']);

        if (array_key_exists('identity', $payload)) {
            CorrectiveTrustRegistry::require(is_array($payload['identity'])
                && self::sameIdentity($payload['identity'], $subject['identity']));

            return;
        }

        CorrectiveTrustRegistry::require(is_string($payload['username'] ?? null) && $payload['username'] !== ''
            && DrSecurityOutboxService::replayIdentity($payload['username'])['identifier_sha256']
                === $subject['identity']['identifier_sha256']);
    }

    /** Record only the chain fields needed to verify the anchor again, without its historical identifier. */
    public static function anchorReceipt(array $event): array
    {
        return array_intersect_key($event, array_flip([
            'journal_seq', 'event_uuid', 'event_hash', 'payload_sha256', 'prev_event_hash', 'event_type',
            'aggregate_type', 'aggregate_id',
        ]));
    }

    /** Verify all dependencies afresh. Only non-journal documents may omit them. */
    public static function verifyReplay(array $document): void
    {
        if (! array_key_exists('corrective_authorizations', $document)
            && ! array_key_exists('corrective_authorizations_sha256', $document)) {
            CorrectiveTrustRegistry::require((int) ($document['journal_to_seq'] ?? 0) === 0);

            return;
        }

        $proofs = $document['corrective_authorizations'] ?? null;
        CorrectiveTrustRegistry::require(is_array($proofs) && array_is_list($proofs)
            && CorrectiveTrustRegistry::digest($proofs) === ($document['corrective_authorizations_sha256'] ?? null));
        $seen = [];
        foreach ($proofs as $dependency) {
            $dependency = self::fields($dependency, ['proof', 'anchor_receipt']);
            $envelope = self::verify($dependency['proof'], $document['source_env'] ?? '', $document['source_db_identity'] ?? '');
            $anchor = $envelope['anchor'];
            $receipt = self::fields($dependency['anchor_receipt'], [
                'journal_seq', 'event_uuid', 'event_hash', 'payload_sha256', 'prev_event_hash', 'event_type',
                'aggregate_type', 'aggregate_id',
            ]);
            $id = $envelope['authorization_id'];
            CorrectiveTrustRegistry::require(! isset($seen[$id]) && CorrectiveTrustRegistry::digest(array_intersect_key($receipt, $anchor))
                === CorrectiveTrustRegistry::digest($anchor)
                && $receipt['aggregate_type'] === 'user' && (string) $receipt['aggregate_id'] === (string) $envelope['subject']['id']
                && in_array($receipt['event_type'], ['user.iam_changed', 'user.deactivated', 'user.deleted'], true)
                && is_string($receipt['prev_event_hash'])
                && $anchor['journal_seq'] < (int) ($document['journal_to_seq'] ?? 0)
                && DrSecurityOutboxService::computeEventHash($anchor['journal_seq'], $anchor['event_uuid'],
                    $receipt['event_type'], $anchor['payload_sha256'], $receipt['prev_event_hash']) === $anchor['event_hash']);
            $seen[$id] = true;
            if (isset($document['user_bindings'])) {
                $subject = $envelope['subject'];
                CorrectiveTrustRegistry::require(is_array($document['user_bindings'][$subject['id']] ?? null)
                    && self::sameIdentity($document['user_bindings'][$subject['id']], $subject['identity']));
            }
        }
    }

    private static function sameIdentity(array $left, array $right): bool
    {
        return ($left['identifier_sha256'] ?? null) === $right['identifier_sha256']
            && ($left['created_at'] ?? null) === $right['created_at'];
    }

    private static function fields(mixed $object, array $keys): array
    {
        CorrectiveTrustRegistry::require(is_array($object) && count($object) === count($keys)
            && array_diff_key(array_flip($keys), $object) === []);

        return $object;
    }
}
