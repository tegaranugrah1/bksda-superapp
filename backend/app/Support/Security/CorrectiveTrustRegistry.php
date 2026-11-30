<?php

declare(strict_types=1);

namespace App\Support\Security;

use DateTimeImmutable;
use RuntimeException;

final class CorrectiveTrustRegistry
{
    private const MOUNT = '/run/bksda-dr-trust';

    /** Both alternate paths are for guarded synthetic environments. */
    public function __construct(private ?string $fixtureDirectory = null, private ?string $fixtureExternalDirectory = null) {}

    public function current(string $environment, string $database): array
    {
        $directory = $this->fixtureDirectory ?? self::MOUNT;
        $external = $this->fixtureExternalDirectory ?? ($this->fixtureDirectory ?? self::MOUNT.'/external');
        if ($this->fixtureDirectory === null) {
            $mounts = @file('/proc/self/mountinfo', FILE_IGNORE_NEW_LINES) ?: [];
            $readOnly = [];
            foreach ($mounts as $mount) {
                $fields = explode(' ', $mount, 7);
                $readOnly[$fields[4] ?? ''] = in_array('ro', explode(',', $fields[5] ?? ''), true);
            }
            foreach ([$directory, $external] as $path) {
                self::require(! empty($readOnly[$path]) && ! is_link($path)
                    && @fileowner($path) === 0 && (fileperms($path) & 0022) === 0);
            }
        } else {
            self::require(app()->runningInConsole() && (app()->environment('testing')
                || (app()->environment('e2e') && config('database.connections.pgsql.host') === '127.0.0.1'
                    && (int) config('database.connections.pgsql.port') === 5446
                    && $database === 'bksda_superapp_e2e_dr')));
        }

        $anchors = $this->read($external, 'anchors.json');
        $registryKey = self::publicKey($anchors['registry_key'] ?? null);
        $timestampKey = self::publicKey($anchors['timestamp_key'] ?? null);
        $reviewerKey = self::publicKey($anchors['reviewer_key'] ?? null);
        self::require(count(array_unique([$registryKey, $timestampKey, $reviewerKey])) === 3);

        $pin = $this->read($external, 'pin.json');
        $head = $this->read($directory, 'head.json');
        $registry = $this->read($directory, 'registry.json');
        self::verifySignature($pin, $timestampKey, 'drive-dr-external-freshness-v1');
        self::verifySignature($head, $registryKey, 'drive-dr-trust-head-v1');
        self::verifySignature($registry, $registryKey, 'drive-dr-trust-registry-v1');
        $observed = self::time($pin['observed_at'] ?? null);
        $local = new DateTimeImmutable('now');
        self::require($local >= $observed->modify('-5 seconds') && $local <= $observed->modify('+60 seconds'));
        $now = max($local, $observed);
        $digest = self::digest($registry);
        $version = $head['version'] ?? null;
        foreach ([$head, $registry, $pin] as $document) {
            self::require(($document['source_env'] ?? null) === $environment
                && ($document['source_db_identity'] ?? null) === $database && ($document['version'] ?? null) === $version);
        }
        self::require(is_int($version) && $version > 0 && $version === ($anchors['minimum_version'] ?? null)
            && $digest === ($head['registry_sha256'] ?? null) && $digest === ($pin['registry_sha256'] ?? null)
            && self::time($head['published_at'] ?? null) <= $now && self::time($head['expires_at'] ?? null) > $now
            && self::time($pin['expires_at'] ?? null) > $now && self::time($pin['expires_at']) <= $observed->modify('+60 seconds')
            && is_array($registry['keys'] ?? null));

        // Inconsistent or changing publications can be retried with a complete snapshot.
        self::require($head === $this->read($directory, 'head.json') && $anchors === $this->read($external, 'anchors.json')
            && $pin === $this->read($external, 'pin.json'));

        $timeHistory = $registry['timestamp_history'] ?? [];
        self::require(is_array($timeHistory) && count($timeHistory) <= 32);

        return ['keys' => $registry['keys'], 'timestamp_key' => $timestampKey, 'registry_key' => $registryKey,
            'timestamp_history' => $timeHistory, 'reviewer_key' => $reviewerKey, 'external_path' => $external, 'version' => $version, 'registry_sha256' => $digest, 'now' => $now];
    }

    public static function verifyTimestampReceipt(array $receipt, array $registry, DateTimeImmutable $issued): array
    {
        $eligible = [$registry['timestamp_key']];
        $custodyKeys = [$registry['timestamp_key']];
        foreach ($registry['timestamp_history'] as $fingerprint => $entry) {
            $key = self::publicKey($entry['public_key'] ?? null);
            self::require(hash('sha256', $key) === $fingerprint && ! in_array($key, [
                $registry['registry_key'], $registry['reviewer_key'], $registry['timestamp_key'],
            ], true));
            $custodyKeys[] = $key;
            $from = self::time($entry['valid_from'] ?? null);
            $until = self::time($entry['valid_until'] ?? null);
            self::require($from < $until && $until <= $registry['now']
                && in_array($entry['status'] ?? null, ['RETIRED', 'REVOKED', 'COMPROMISED'], true));
            if ($entry['status'] === 'RETIRED' && $issued >= $from && $issued < $until) {
                $eligible[] = $key;
            }
        }
        foreach ($eligible as $key) {
            try {
                self::verifySignature($receipt, $key, 'drive-dr-corrective-time-v1');

                return $custodyKeys;
            } catch (RuntimeException) {
                // A pre-rotation receipt has no key ID. Try only independently certified eligible keys.
            }
        }
        self::require(false);

        return [];
    }

    public function verifyRetirementCohort(array $registry, array $envelope): void
    {
        $cohort = $this->read($registry['external_path'], 'cohort.json');
        self::verifySignature($cohort, $registry['reviewer_key'], 'drive-dr-e2e-cohort-v1');
        $members = $cohort['members'] ?? null;
        self::require(($cohort['source_env'] ?? null) === $envelope['source_env']
            && ($cohort['source_db_identity'] ?? null) === $envelope['source_db_identity']
            && ($cohort['cohort'] ?? null) === DrAccountRetirement::COHORT
            && ($cohort['checkpoint_sha256'] ?? null) === $envelope['evidence']['checkpoint_sha256']
            && is_array($members) && count($members) <= 47
            && ($members[$envelope['anchor']['event_uuid']] ?? null) === self::digest([
                'anchor' => $envelope['anchor'], 'subject' => $envelope['subject'],
            ]));
    }

    private function read(string $directory, string $name): array
    {
        $path = $directory . '/' . $name;
        clearstatcache(true, $path);
        self::require(! is_link($path) && is_file($path) && ($this->fixtureDirectory !== null
            || (@fileowner($path) === 0 && (fileperms($path) & 0022) === 0)));
        $data = @file_get_contents($path, length: 262145);
        self::require(is_string($data) && strlen($data) <= 262144);
        $decoded = json_decode($data, true, 24);
        self::require(is_array($decoded));

        return $decoded;
    }

    public static function verifySignature(array $signed, string $key, string $purpose): void
    {
        $signature = is_string($signed['ed25519_sig'] ?? null) ? base64_decode($signed['ed25519_sig'], true) : false;
        unset($signed['ed25519_sig']);
        self::require(function_exists('sodium_crypto_sign_verify_detached')
            && is_string($signature) && strlen($signature) === SODIUM_CRYPTO_SIGN_BYTES
            && ($signed['purpose'] ?? null) === $purpose
            && sodium_crypto_sign_verify_detached($signature, DrSecurityOutboxService::canonicalJson($signed), $key));
    }

    public static function publicKey(mixed $encoded): string
    {
        $key = is_string($encoded) ? base64_decode($encoded, true) : false;
        self::require(function_exists('sodium_crypto_sign_verify_detached')
            && is_string($key) && strlen($key) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES);

        return $key;
    }

    public static function digest(array $data): string
    {
        return hash('sha256', DrSecurityOutboxService::canonicalJson($data));
    }

    public static function time(mixed $value): DateTimeImmutable
    {
        self::require(is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/D', $value) === 1);
        $time = DateTimeImmutable::createFromFormat('!Y-m-d\\TH:i:s.u\\Z', $value, new \DateTimeZone('UTC'));
        self::require($time !== false && $time->format('Y-m-d\TH:i:s.u\Z') === $value);

        return $time;
    }

    public static function require(bool $valid): void
    {
        if (! $valid) {
            throw new RuntimeException('Corrective authorization or independent trust evidence is invalid.');
        }
    }
}
