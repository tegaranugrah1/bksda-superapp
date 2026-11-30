<?php

declare(strict_types=1);

namespace App\Support\Security;

use DateTimeImmutable;
use RuntimeException;

final class CorrectiveTrustRegistry
{
    private const MOUNT = '/run/bksda-dr-trust';

    /** The alternate directory is an injection point for synthetic tests only. */
    public function __construct(private ?string $fixtureDirectory = null) {}

    public function current(string $environment, string $database): array
    {
        $directory = $this->fixtureDirectory ?? self::MOUNT;
        if ($this->fixtureDirectory === null) {
            $mounts = @file('/proc/self/mountinfo', FILE_IGNORE_NEW_LINES) ?: [];
            $mountedReadOnly = false;
            foreach ($mounts as $mount) {
                $fields = explode(' ', $mount, 7);
                if (($fields[4] ?? null) === self::MOUNT) {
                    $mountedReadOnly = in_array('ro', explode(',', $fields[5] ?? ''), true);
                }
            }
            self::require($mountedReadOnly && ! is_link($directory)
                && @fileowner($directory) === 0 && (fileperms($directory) & 0022) === 0);
        } else {
            self::require(app()->runningInConsole() && (app()->environment('testing')
                || (app()->environment('e2e') && config('database.connections.pgsql.host') === '127.0.0.1'
                    && (int) config('database.connections.pgsql.port') === 5446
                    && $database === 'bksda_superapp_e2e_dr')));
        }

        $anchors = $this->read($directory, 'anchors.json');
        $registryKey = self::publicKey($anchors['registry_key'] ?? null);
        $timestampKey = self::publicKey($anchors['timestamp_key'] ?? null);
        self::require($registryKey !== $timestampKey);

        // This pin is published and maintained by the trust custodian outside restored state.
        $head = $this->read($directory, 'head.json');
        $registry = $this->read($directory, 'registry.json');
        $floor = $anchors['minimum_version'] ?? null;
        self::verifySignature($head, $registryKey, 'drive-dr-trust-head-v1');
        self::verifySignature($registry, $registryKey, 'drive-dr-trust-registry-v1');
        $now = new DateTimeImmutable('now');
        self::require(($head['source_env'] ?? null) === $environment && ($head['source_db_identity'] ?? null) === $database
            && ($registry['source_env'] ?? null) === $environment && ($registry['source_db_identity'] ?? null) === $database
            && is_int($floor) && $floor > 0 && is_int($head['version'] ?? null)
            && $head['version'] === $floor && ($registry['version'] ?? null) === $head['version']
            && ($head['registry_sha256'] ?? null) === self::digest($registry)
            && self::time($head['published_at'] ?? null) <= $now && self::time($head['expires_at'] ?? null) > $now
            && is_array($registry['keys'] ?? null));
        // A publication in progress must never combine a former pin with a replacement registry.
        self::require($head === $this->read($directory, 'head.json')
            && $anchors === $this->read($directory, 'anchors.json'));

        return ['keys' => $registry['keys'], 'timestamp_key' => $timestampKey, 'registry_key' => $registryKey];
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
