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

    public function __construct(private string $directory, private string $env, private string $db)
    {
        $this->keys = array_map(static fn ($role) => sodium_crypto_sign_keypair(), array_flip(['registry', 'timestamp', 'signer']));
    }

    public function publish(int $version = 1, array $lifecycle = [], bool $raiseFloor = true): void
    {
        $key = $this->publicKey('signer');
        $context = ['source_env' => $this->env, 'source_db_identity' => $this->db, 'version' => $version];
        $entries = [
            hash('sha256', base64_decode($key, true)) => $lifecycle + [
                'public_key' => $key,
                'status' => 'ACTIVE',
                'valid_from' => '2020-01-01T00:00:00.000000Z',
                'valid_until' => '2080-01-01T00:00:00.000000Z',
                'retired_at' => null,
                'revoked_at' => null,
                'revocation_reason' => null,
            ],
        ];
        $registry = $this->sign($context + ['purpose' => 'drive-dr-trust-registry-v1', 'keys' => $entries], 'registry');
        $head = $this->sign($context + [
            'purpose' => 'drive-dr-trust-head-v1',
            'registry_sha256' => Trust::digest($registry),
            'published_at' => '2020-01-01T00:00:00.000000Z',
            'expires_at' => '2080-01-01T00:00:00.000000Z',
        ], 'registry');
        if ($raiseFloor) {
            $this->write('anchors.json', [
                'registry_key' => $this->publicKey('registry'), 'timestamp_key' => $this->publicKey('timestamp'),
                'minimum_version' => $version,
            ]);
        }
        $this->write('registry.json', $registry);
        $this->write('head.json', $head);
    }

    public function proof(array $event, array $identity, array $envelopeChanges = [], ?string $timestamp = null, bool $wrongSigner = false): array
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
            'key_fingerprint' => hash('sha256', base64_decode($this->publicKey('signer'), true)),
            'issued_at' => DrTimestamp::toUtcIso8601(withMicroseconds: true),
        ], $wrongSigner ? 'timestamp' : 'signer');

        return ['envelope' => $envelope, 'timestamp' => $this->sign([
            'purpose' => 'drive-dr-corrective-time-v1', 'envelope_sha256' => Trust::digest($envelope),
            'issued_at' => $timestamp ?? $envelope['issued_at'],
        ], 'timestamp')];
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

    private function write(string $name, array $body): void
    {
        file_put_contents($this->directory.'/'.$name, Journal::canonicalJson($body));
    }
}
