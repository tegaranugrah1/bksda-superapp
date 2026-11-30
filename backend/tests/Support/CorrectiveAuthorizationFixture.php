<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Support\Security\CorrectiveTrustRegistry as Trust;
use App\Support\Security\DrSecurityOutboxService as Journal;
use App\Support\Security\DrTimestamp;
use Illuminate\Support\Str;

final class CorrectiveAuthorizationFixture
{
    private array $keys;
    private array $timestampHistory = [];

    public function __construct(private string $directory, private string $env, private string $db, private ?string $external = null)
    {
        $keyFile = $external === null ? null : $external.'/synthetic-private-fixture.json';
        if ($keyFile !== null && is_file($keyFile)) {
            $this->keys = array_map('base64_decode', json_decode(file_get_contents($keyFile), true, flags: JSON_THROW_ON_ERROR));

            return;
        }
        $this->keys = array_map(static fn ($role) => sodium_crypto_sign_keypair(),
            array_flip(['registry', 'timestamp', 'reviewer', 'signer', 'replacement']));
        if ($keyFile !== null) {
            file_put_contents($keyFile, json_encode(array_map('base64_encode', $this->keys), JSON_THROW_ON_ERROR));
            chmod($keyFile, 0600);
        }
    }

    public function publish(int $version = 1, array $lifecycle = [], bool $raiseFloor = true, array $headOverrides = []): void
    {
        $context = ['source_env' => $this->env, 'source_db_identity' => $this->db, 'version' => $version];
        $entries = [];
        foreach (['signer', 'replacement'] as $role) {
            $key = $this->publicKey($role);
            $base = [
                'public_key' => $key, 'status' => 'ACTIVE',
                'valid_from' => '2020-01-01T00:00:00.000000Z', 'valid_until' => '2080-01-01T00:00:00.000000Z',
                'retired_at' => null, 'revoked_at' => null, 'revocation_reason' => null,
            ];
            $entries[hash('sha256', base64_decode($key, true))] = $role === 'signer' ? $lifecycle + $base : $base;
        }
        $registry = $this->sign($context + ['purpose' => 'drive-dr-trust-registry-v1', 'keys' => $entries,
            'timestamp_history' => $this->timestampHistory], 'registry');
        $head = $this->sign($headOverrides + $context + [
            'purpose' => 'drive-dr-trust-head-v1', 'registry_sha256' => Trust::digest($registry),
            'published_at' => '2020-01-01T00:00:00.000000Z', 'expires_at' => '2080-01-01T00:00:00.000000Z',
        ], 'registry');
        $this->write('registry.json', $registry);
        $this->write('head.json', $head);
        if ($raiseFloor) {
            $this->write('anchors.json', [
                'registry_key' => $this->publicKey('registry'), 'timestamp_key' => $this->publicKey('timestamp'),
                'reviewer_key' => $this->publicKey('reviewer'), 'minimum_version' => $version,
            ], external: true);
            $this->refreshPin();
        }
    }

    public function rotateTimestampAuthority(int $version, string $status = 'RETIRED'): void
    {
        $previous = $this->publicKey('timestamp');
        $this->timestampHistory[hash('sha256', base64_decode($previous, true))] = [
            'public_key' => $previous, 'status' => $status, 'valid_from' => '2020-01-01T00:00:00.000000Z',
            'valid_until' => DrTimestamp::toUtcIso8601(withMicroseconds: true),
        ];
        $this->keys['timestamp'] = sodium_crypto_sign_keypair();
        $this->publish($version);
    }

    public function refreshPin(?string $observed = null): void
    {
        $registry = json_decode(file_get_contents($this->directory.'/registry.json'), true, flags: JSON_THROW_ON_ERROR);
        $observed ??= DrTimestamp::toUtcIso8601(withMicroseconds: true);
        $this->write('pin.json', $this->sign([
            'purpose' => 'drive-dr-external-freshness-v1', 'source_env' => $this->env, 'source_db_identity' => $this->db,
            'version' => $registry['version'], 'registry_sha256' => Trust::digest($registry), 'observed_at' => $observed,
            'expires_at' => Trust::time($observed)->modify('+60 seconds')->format('Y-m-d\TH:i:s.u\Z'),
        ], 'timestamp'), external: true);
    }

    public function approveCohortMember(array $proof): void
    {
        $envelope = $proof['envelope'];
        $this->write('cohort.json', $this->sign([
            'purpose' => 'drive-dr-e2e-cohort-v1', 'source_env' => $this->env, 'source_db_identity' => $this->db,
            'cohort' => \App\Support\Security\DrAccountRetirement::COHORT,
            'checkpoint_sha256' => $envelope['evidence']['checkpoint_sha256'],
            'members' => [$envelope['anchor']['event_uuid'] => Trust::digest([
                'anchor' => $envelope['anchor'], 'subject' => $envelope['subject'],
            ])],
        ], 'reviewer'), external: true);
    }

    public function certificate(array $projection): array
    {
        $registry = json_decode(file_get_contents($this->directory.'/registry.json'), true, flags: JSON_THROW_ON_ERROR);

        return $this->sign([
            'purpose' => \App\Support\Security\DrReplayCompleteness::PURPOSE,
            'source_env' => $this->env, 'source_db_identity' => $this->db, 'registry_version' => $registry['version'],
            'registry_sha256' => Trust::digest($registry), 'cutoff_id' => $projection['authoritative_cutoff_id'],
            'cutoff_seq' => $projection['authoritative_cutoff_seq'], 'cutoff_hash' => $projection['authoritative_cutoff_hash'],
            'projection_sha256' => Trust::digest(\App\Support\Security\DrReplayCompleteness::projection($projection)),
            'expires_at' => DrTimestamp::toUtcIso8601(now()->addMinutes(15), true),
        ], 'reviewer');
    }

    public function proof(array $event, array $identity, array $envelopeChanges = [], ?string $timestamp = null, bool $wrongSigner = false, string $role = 'signer'): array
    {
        $evidence = [
            'identity_sha256' => hash('sha256', 'synthetic roster binding'),
            'creation_sha256' => hash('sha256', 'synthetic creation receipt'),
            'deletion_sha256' => hash('sha256', 'synthetic deletion receipt'),
        ];
        $envelope = $this->sign($envelopeChanges + [
            'purpose' => 'drive-dr-corrective-user-deletion-v2',
            'source_env' => $this->env,
            'source_db_identity' => $this->db,
            'authorization_id' => (string) Str::uuid(),
            'anchor' => array_intersect_key($event, array_flip(['journal_seq', 'event_uuid', 'payload_sha256', 'event_hash'])),
            'subject' => ['id' => (int) $event['aggregate_id'], 'identity' => $identity],
            'evidence' => $evidence,
            'evidence_sha256' => Trust::digest($evidence),
            'key_fingerprint' => hash('sha256', base64_decode($this->publicKey($role), true)),
            'issued_at' => DrTimestamp::toUtcIso8601(withMicroseconds: true),
        ], $wrongSigner ? 'timestamp' : $role);

        $proof = ['envelope' => $envelope, 'timestamp' => $this->sign([
            'purpose' => 'drive-dr-corrective-time-v1', 'envelope_sha256' => Trust::digest($envelope),
            'issued_at' => $timestamp ?? $envelope['issued_at'],
        ], 'timestamp')];
        if ($envelope['purpose'] !== 'drive-dr-corrective-user-deletion-v2') {
            $retirement = $envelope['purpose'] === \App\Support\Security\DrAccountRetirement::PURPOSE
                || ($envelope['action'] ?? null) === \App\Support\Security\DrAccountRetirement::EVENT;
            $proof['review'] = $this->sign(['purpose' => 'drive-dr-independent-action-review-v1',
                'envelope_sha256' => Trust::digest($envelope),
                'cohort' => $retirement ? \App\Support\Security\DrAccountRetirement::COHORT : null,
            ], 'reviewer');
        }

        return $proof;
    }

    private function publicKey(string $role): string
    {
        return base64_encode(sodium_crypto_sign_publickey($this->keys[$role]));
    }

    private function sign(array $body, string $role): array
    {
        $body['ed25519_sig'] = base64_encode(sodium_crypto_sign_detached(
            Journal::canonicalJson($body), sodium_crypto_sign_secretkey($this->keys[$role])
        ));

        return $body;
    }

    private function write(string $name, array $body, bool $external = false): void
    {
        file_put_contents(($external ? ($this->external ?? $this->directory) : $this->directory).'/'.$name, Journal::canonicalJson($body));
    }
}
