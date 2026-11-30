<?php

declare(strict_types=1);

namespace App\Support\Security;

use Illuminate\Support\Str;

final class CorrectiveAuthorization
{
    public const CORRECTION = 'user.deletion_corrected';
    public const REAUTHORIZATION = 'user.access_decision_reauthorized';
    public const EVENTS = [self::CORRECTION, DrAccountRetirement::EVENT, self::REAUTHORIZATION];

    public static function verify(
        array $proof, string $environment, string $database, bool $recording = false, bool $historical = false,
    ): array {
        $envelope = $proof['envelope'] ?? [];
        $purpose = $envelope['purpose'] ?? null;
        $retirement = $purpose === DrAccountRetirement::PURPOSE
            || ($purpose === 'drive-dr-reauthorization-v1' && ($envelope['action'] ?? null) === DrAccountRetirement::EVENT);
        $replacement = $purpose === 'drive-dr-reauthorization-v1';
        $action = $retirement ? DrAccountRetirement::EVENT : self::CORRECTION;
        CorrectiveTrustRegistry::require(in_array($purpose, [
            'drive-dr-corrective-user-deletion-v2', DrAccountRetirement::PURPOSE, 'drive-dr-reauthorization-v1',
        ], true));
        self::fields($proof, $retirement || $replacement ? ['envelope', 'timestamp', 'review'] : ['envelope', 'timestamp']);
        $fields = ['purpose', 'source_env', 'source_db_identity', 'authorization_id', 'anchor', 'subject',
            'evidence', 'evidence_sha256', 'key_fingerprint', 'issued_at', 'ed25519_sig'];
        self::fields($envelope, $replacement ? [...$fields, 'action', 'predecessor', 'reason_code'] : $fields);
        $timestamp = self::fields($proof['timestamp'] ?? null, ['purpose', 'envelope_sha256', 'issued_at', 'ed25519_sig']);
        $anchor = self::fields($envelope['anchor'], ['journal_seq', 'event_uuid', 'event_hash', 'payload_sha256']);
        $subject = self::fields($envelope['subject'], $retirement
            ? ['id', 'identity', 'employee', 'backup_instance_sha256'] : ['id', 'identity']);
        $identity = self::fields($subject['identity'], ['identifier_sha256', 'created_at']);
        $evidence = self::fields($envelope['evidence'], $retirement
            ? ['identity_sha256', 'provisioning_sha256', 'continuity_sha256', 'checkpoint_sha256']
            : ['identity_sha256', 'creation_sha256', 'deletion_sha256']);
        $digest = CorrectiveTrustRegistry::digest($envelope);

        CorrectiveTrustRegistry::require(
            $envelope['source_env'] === $environment && $envelope['source_db_identity'] === $database
            && is_string($envelope['authorization_id']) && Str::isUuid($envelope['authorization_id'])
            && strtolower($envelope['authorization_id']) === $envelope['authorization_id']
            && is_int($subject['id']) && $subject['id'] > 0
            && is_int($anchor['journal_seq']) && $anchor['journal_seq'] > 0
            && is_string($anchor['event_uuid']) && Str::isUuid($anchor['event_uuid'])
            && $envelope['evidence_sha256'] === CorrectiveTrustRegistry::digest($evidence)
            && $timestamp['envelope_sha256'] === $digest && $timestamp['issued_at'] === $envelope['issued_at']
        );
        foreach ([$identity['identifier_sha256'], $anchor['event_hash'], $anchor['payload_sha256'],
            $envelope['key_fingerprint'], ...array_values($evidence)] as $hash) {
            self::requireDigest($hash);
        }
        if ($retirement) {
            // Retain the 47-account scope and require an exact matched backup instance when creation is unknown.
            CorrectiveTrustRegistry::require($anchor['journal_seq'] <= 529);
            self::requireDigest($subject['backup_instance_sha256']);
            if ($subject['employee'] !== null) {
                $employee = self::fields($subject['employee'], ['id', 'identifier_sha256', 'created_at']);
                CorrectiveTrustRegistry::require(is_int($employee['id']) && $employee['id'] > 0);
                self::requireDigest($employee['identifier_sha256']);
                CorrectiveTrustRegistry::time($employee['created_at']);
            }
        }
        if ($replacement) {
            $prior = self::fields($envelope['predecessor'], ['authorization_id', 'envelope_sha256', 'event_uuid', 'event_hash', 'journal_seq']);
            CorrectiveTrustRegistry::require($envelope['action'] === $action && $envelope['reason_code'] === 'key_revoked'
                && is_string($prior['authorization_id']) && Str::isUuid($prior['authorization_id'])
                && $prior['authorization_id'] !== $envelope['authorization_id']
                && is_string($prior['event_uuid']) && Str::isUuid($prior['event_uuid'])
                && is_int($prior['journal_seq']) && $prior['journal_seq'] > 0);
            self::requireDigest($prior['envelope_sha256']);
            self::requireDigest($prior['event_hash']);
        }

        $issued = CorrectiveTrustRegistry::time($timestamp['issued_at']);
        $trust = app(CorrectiveTrustRegistry::class);
        $registry = $trust->current($environment, $database);
        if ($retirement) {
            $trust->verifyRetirementCohort($registry, $envelope);
        }
        $now = $registry['now'];
        CorrectiveTrustRegistry::require($issued <= $now && (($retirement && $identity['created_at'] === null)
            || CorrectiveTrustRegistry::time($identity['created_at']) <= $issued));
        $timeKeys = CorrectiveTrustRegistry::verifyTimestampReceipt($timestamp, $registry, $issued);
        if ($retirement || $replacement) {
            $review = self::fields($proof['review'] ?? null, ['purpose', 'envelope_sha256', 'cohort', 'ed25519_sig']);
            CorrectiveTrustRegistry::verifySignature($review, $registry['reviewer_key'], 'drive-dr-independent-action-review-v1');
            CorrectiveTrustRegistry::require($review['envelope_sha256'] === $digest
                && $review['cohort'] === ($retirement ? DrAccountRetirement::COHORT : null));
        }

        $entry = $registry['keys'][$envelope['key_fingerprint']] ?? [];
        $key = CorrectiveTrustRegistry::publicKey($entry['public_key'] ?? null);
        CorrectiveTrustRegistry::require(! in_array($key, [...$timeKeys, $registry['registry_key'], $registry['reviewer_key']], true) && hash('sha256', $key) === $envelope['key_fingerprint']);
        CorrectiveTrustRegistry::verifySignature($envelope, $key, $purpose);

        $status = $entry['status'] ?? null;
        $revoked = in_array($status, ['REVOKED', 'COMPROMISED'], true);
        CorrectiveTrustRegistry::require(array_key_exists('retired_at', $entry) && array_key_exists('revoked_at', $entry)
            && array_key_exists('revocation_reason', $entry)
            && ($revoked ? ($historical && ! $recording && is_string($entry['revocation_reason'])
                && trim($entry['revocation_reason']) !== '' && $issued < CorrectiveTrustRegistry::time($entry['revoked_at'])
                && CorrectiveTrustRegistry::time($entry['revoked_at']) <= $now)
                : (in_array($status, ['ACTIVE', 'RETIRED', 'EXPIRED'], true)
                    && $entry['revoked_at'] === null && $entry['revocation_reason'] === null)));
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

    private static function requireDigest(mixed $digest): void
    {
        CorrectiveTrustRegistry::require(is_string($digest) && preg_match('/^[a-f0-9]{64}$/D', $digest) === 1);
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

    /** Build a transcript only from events in the already verified journal prefix. */
    public static function journalDependencies(array $events, string $environment, string $database): array
    {
        $anchors = [];
        $dependencies = [];
        foreach ($events as $event) {
            $type = $event['event_type'] ?? null;
            if (in_array($type, ['user.iam_changed', 'user.deactivated', 'user.deleted'], true)) {
                CorrectiveTrustRegistry::require(! isset($anchors[$event['event_uuid']]));
                $anchors[$event['event_uuid']] = $event;
            }
            if (! in_array($type, self::EVENTS, true)) {
                continue;
            }
            $payload = $event['payload'];
            self::fields($payload, ['id', 'authorization_id', 'proof']);
            $proof = $payload['proof'];
            $envelope = self::verify($proof, $environment, $database, historical: true);
            $anchor = $anchors[$envelope['anchor']['event_uuid']] ?? [];
            self::verifyAnchor($envelope, $anchor);
            $dependencies[] = [
                'proof' => $proof, 'anchor_receipt' => self::anchorReceipt($anchor), 'action_receipt' => self::anchorReceipt($event),
            ];
        }

        return $dependencies;
    }

    public static function resolveJournal(array $dependencies, string $environment, string $database, int $cutoff): array
    {
        CorrectiveTrustRegistry::require(array_is_list($dependencies));
        $byId = [];
        $headByEvent = [];
        $origins = [];
        $lastSeq = 0;
        foreach ($dependencies as $dependency) {
            self::fields($dependency, ['proof', 'anchor_receipt', 'action_receipt']);
            $proof = $dependency['proof'];
            $envelope = self::verify($proof, $environment, $database, historical: true);
            $anchor = $envelope['anchor'];
            $id = $envelope['authorization_id'];
            $subject = $envelope['subject'];
            $action = self::authorizedAction($envelope);
            $receipt = $dependency['action_receipt'];
            self::verifyReceipt($dependency['anchor_receipt'], $anchor, $subject['id'], ['user.iam_changed', 'user.deactivated', 'user.deleted']);
            self::verifyReceipt($receipt, array_intersect_key($receipt, $anchor), $subject['id'],
                [isset($envelope['predecessor']) ? self::REAUTHORIZATION : $action]);
            CorrectiveTrustRegistry::require(! isset($byId[$id]) && $receipt['journal_seq'] > max($anchor['journal_seq'], $lastSeq)
                && $receipt['journal_seq'] <= $cutoff
                && $receipt['payload_sha256'] === CorrectiveTrustRegistry::digest(['id' => $subject['id'],
                    'authorization_id' => $id, 'proof' => $proof]));
            $lastSeq = $receipt['journal_seq'];

            if (isset($envelope['predecessor'])) {
                $predecessor = $envelope['predecessor'];
                $previous = $byId[$predecessor['authorization_id']] ?? null;
                CorrectiveTrustRegistry::require($previous !== null && $headByEvent[$previous['root']] === $predecessor['authorization_id']);
                $prior = $previous['envelope'];
                $priorReceipt = $previous['receipt'];
                $registry = app(CorrectiveTrustRegistry::class)->current($environment, $database);
                $key = $registry['keys'][$prior['key_fingerprint']] ?? [];
                CorrectiveTrustRegistry::require(in_array($key['status'] ?? null, ['REVOKED', 'COMPROMISED'], true)
                    && $envelope['issued_at'] > $prior['issued_at'] && $envelope['issued_at'] >= ($key['revoked_at'] ?? '')
                    && $predecessor['envelope_sha256'] === CorrectiveTrustRegistry::digest($prior)
                    && $predecessor['event_uuid'] === $priorReceipt['event_uuid']
                    && $predecessor['event_hash'] === $priorReceipt['event_hash']
                    && $predecessor['journal_seq'] === $priorReceipt['journal_seq']
                    && $action === self::authorizedAction($prior)
                    && CorrectiveTrustRegistry::digest($subject) === CorrectiveTrustRegistry::digest($prior['subject'])
                    && CorrectiveTrustRegistry::digest($anchor) === CorrectiveTrustRegistry::digest($prior['anchor']));
                $root = $previous['root'];
            } else {
                $root = $receipt['event_uuid'];
                CorrectiveTrustRegistry::require(! isset($headByEvent[$root]));
                $origins[$root] = $envelope;
            }
            $headByEvent[$root] = $id;
            $byId[$id] = ['root' => $root, 'envelope' => $envelope, 'receipt' => $receipt, 'proof' => $proof];
        }

        $retirements = [];
        foreach ($headByEvent as $event => $id) {
            $approved = self::verify($byId[$id]['proof'], $environment, $database);
            $origin = $origins[$event];
            if (self::authorizedAction($approved) === DrAccountRetirement::EVENT) {
                $uid = $approved['subject']['id'];
                CorrectiveTrustRegistry::require(! isset($retirements[$uid]) && count($retirements) < 47);
                $retirements[$uid] = ['subject' => $approved['subject'], 'effective_at' => $origin['issued_at']];
            }
        }

        return ['origins' => $origins, 'retirements' => $retirements];
    }

    public static function authorizedAction(array $envelope): string
    {
        return $envelope['action'] ?? ($envelope['purpose'] === DrAccountRetirement::PURPOSE ? DrAccountRetirement::EVENT : self::CORRECTION);
    }

    private static function verifyReceipt(array $receipt, array $expected, int $subject, array $allowedTypes): void
    {
        self::fields($receipt, ['journal_seq', 'event_uuid', 'event_hash', 'payload_sha256', 'prev_event_hash',
            'event_type', 'aggregate_type', 'aggregate_id']);
        CorrectiveTrustRegistry::require(
            CorrectiveTrustRegistry::digest(array_intersect_key($receipt, $expected)) === CorrectiveTrustRegistry::digest($expected)
            && is_int($receipt['journal_seq']) && $receipt['journal_seq'] > 0
            && is_string($receipt['event_uuid']) && Str::isUuid($receipt['event_uuid'])
            && $receipt['aggregate_type'] === 'user' && (string) $receipt['aggregate_id'] === (string) $subject
            && in_array($receipt['event_type'], $allowedTypes, true));
        foreach (['event_hash', 'payload_sha256', 'prev_event_hash'] as $field) {
            self::requireDigest($receipt[$field]);
        }
        CorrectiveTrustRegistry::require(DrSecurityOutboxService::computeEventHash($receipt['journal_seq'], $receipt['event_uuid'],
            $receipt['event_type'], $receipt['payload_sha256'], $receipt['prev_event_hash']) === $receipt['event_hash']);
    }

    /** Verify all dependencies afresh. Only non-journal documents may omit them. */
    public static function verifyReplay(array $document): void
    {
        if (array_key_exists('authorization_journal', $document)) {
            $verified = self::resolveJournal($document['authorization_journal'], $document['source_env'],
                $document['source_db_identity'], $document['journal_to_seq']);
            CorrectiveTrustRegistry::require(CorrectiveTrustRegistry::digest($verified['retirements'])
                === CorrectiveTrustRegistry::digest($document['retired_users'] ?? []));
            $tombstones = array_fill_keys($document['user_tombstones'] ?? [], true);
            $users = array_column($document['users'] ?? [], null, 'id');
            foreach ($verified['origins'] as $envelope) {
                $uid = $envelope['subject']['id'];
                $identity = $document['user_bindings'][$uid] ?? [];
                $subjectIdentity = $envelope['subject']['identity'];
                $backupBinding = self::authorizedAction($envelope) === DrAccountRetirement::EVENT
                    && $subjectIdentity['created_at'] === null;
                CorrectiveTrustRegistry::require(isset($tombstones[$uid]) && isset($users[$uid])
                    && $users[$uid]['is_active'] === false
                    && ($backupBinding ? ($identity['identifier_sha256'] ?? null) === $subjectIdentity['identifier_sha256']
                        : self::sameIdentity($identity, $subjectIdentity)));
            }

            return;
        }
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
