<?php

declare(strict_types=1);

namespace App\Support\Security;

/**
 * Guard pra-koneksi terpusat untuk perintah migrasi, backfill, & rekonsiliasi DR.
 * Memblokir target DB dev (:5435 / lokal) secara permanen termasuk skenario APP_ENV=production spoofed,
 * sambil mengizinkan target production sah yang terverifikasi multi-faktor.
 */
final class TargetEnvironmentGuard
{
    public const SIGNATURE_OPTIONS = <<<'SIG'
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Token konfirmasi production (<env>:<host>:<port>:<db>)}
                            {--plan-checksum= : SHA-256 rencana dari output --dry-run (wajib saat --apply di production)}
SIG;

    /**
     * @param  array<string, mixed>  $cliOptions
     * @return array{env:string,connection:string,host:string,port:string,database:string,username:string,storage_driver:string,storage_endpoint:string,storage_bucket:string}
     */
    public static function assertPreConnection(
        string $commandName,
        array $cliOptions = [],
        bool $isMutatingApply = false,
        ?string $expectedPlanChecksum = null
    ): array {
        $env = strtolower(trim((string) config('app.env', '')));
        $conn = strtolower(trim((string) config('database.default', 'pgsql')));
        $host = strtolower(trim((string) (config("database.connections.{$conn}.host") ?? '')));
        $port = strtolower(trim((string) (config("database.connections.{$conn}.port") ?? '')));
        $db = strtolower(trim((string) (config("database.connections.{$conn}.database") ?? '')));
        $username = strtolower(trim((string) (config("database.connections.{$conn}.username") ?? '')));

        $driveDriver = strtolower(trim((string) config('filesystems.disks.drive.driver', '')));
        $driveEndpoint = strtolower(trim((string) config('filesystems.disks.drive.endpoint', '')));
        $driveBucket = strtolower(trim((string) config('filesystems.disks.drive.bucket', '')));
        $driveRoot = strtolower(str_replace('\\', '/', trim((string) config('filesystems.disks.drive.root', ''))));

        // 1. Blokir permanen port Dev DB :5435 dalam kondisi apa pun.
        if ($conn === 'pgsql' && $port === '5435') {
            throw new \RuntimeException(
                "FAIL-CLOSED [{$commandName}]: Port database development :5435 ditolak permanen pada guard pra-koneksi."
            );
        }

        // 2. Blokir bksda_superapp di non-production atau jika endpoint/host/port masih mengarah ke lokal/dev/E2E.
        $isLocalHost = in_array($host, ['', '127.0.0.1', 'localhost', '::1', 'host.docker.internal'], true);
        $isDevOrE2ePort = in_array($port, ['', '5435', '5445', '5446'], true);
        $isLocalOrDevStorage = $driveDriver !== 's3'
            || $driveEndpoint === ''
            || str_contains($driveEndpoint, '127.0.0.1')
            || str_contains($driveEndpoint, 'localhost')
            || str_contains($driveEndpoint, ':9002')
            || str_contains($driveEndpoint, ':9012')
            || str_contains($driveEndpoint, ':9022')
            || $driveBucket === ''
            || str_contains($driveBucket, 'e2e')
            || str_contains($driveBucket, 'dev');

        if ($conn === 'pgsql' && $db === 'bksda_superapp') {
            if ($env !== 'production') {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Database bksda_superapp ditolak saat APP_ENV={$env} (bukan production terverifikasi)."
                );
            }
            if ($isLocalHost || $isDevOrE2ePort) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: SPOOFED APP_ENV=production terdeteksi (host={$host}, port={$port}); target lokal/dev ditolak."
                );
            }
            if ($isLocalOrDevStorage) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: SPOOFED APP_ENV=production terdeteksi pada konfigurasi object storage ({$driveDriver} {$driveEndpoint}/{$driveBucket})."
                );
            }
        }

        // 3. Validasi ketat khusus environment production (termasuk anti-spoofing saat unit test/E2E memakai nama DB lain).
        if ($env === 'production') {
            if ($conn !== 'pgsql' || $isLocalHost || $isDevOrE2ePort || str_starts_with($db, 'bksda_superapp_e2e')) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Konfigurasi DB tidak sah untuk APP_ENV=production ({$conn}://{$host}:{$port}/{$db})."
                );
            }
            if ($isLocalOrDevStorage || str_contains($driveRoot, '/tests/') || str_contains($driveRoot, '/storage/e2e')) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Konfigurasi storage tidak sah untuk APP_ENV=production."
                );
            }
            $e2eProfile = trim((string) ($_ENV['E2E_PROFILE'] ?? getenv('E2E_PROFILE') ?: ''));
            if ($e2eProfile !== '') {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Kontradiksi environment — E2E_PROFILE aktif di dalam APP_ENV=production."
                );
            }
            if ($username === '' || str_contains($username, 'e2e')) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Kredensial username DB tidak sah untuk production ({$username})."
                );
            }

            foreach ([
                'target-env' => $env,
                'target-host' => $host,
                'target-port' => $port,
                'target-db' => $db,
            ] as $optName => $actualVal) {
                $provided = strtolower(trim((string) ($cliOptions[$optName] ?? '')));
                if ($provided === '' || ! hash_equals($actualVal, $provided)) {
                    throw new \RuntimeException(
                        "FAIL-CLOSED [{$commandName}]: Opsi --{$optName} wajib cocok persis dengan target production."
                    );
                }
            }

            $expectedConfirm = "{$env}:{$host}:{$port}:{$db}";
            $confirm = strtolower(trim((string) ($cliOptions['confirm-target'] ?? '')));
            if ($confirm === '' || ! hash_equals($expectedConfirm, $confirm)) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Opsi --confirm-target wajib diisi persis '{$expectedConfirm}' untuk production."
                );
            }

            if ($isMutatingApply) {
                $planChecksum = strtolower(trim((string) ($cliOptions['plan-checksum'] ?? '')));
                if (preg_match('/^[a-f0-9]{64}$/', $planChecksum) !== 1) {
                    throw new \RuntimeException(
                        "FAIL-CLOSED [{$commandName}]: Eksekusi --apply di production wajib menyertakan --plan-checksum SHA-256 (64 hex) dari hasil --dry-run."
                    );
                }
                if ($expectedPlanChecksum !== null && ! hash_equals(strtolower($expectedPlanChecksum), $planChecksum)) {
                    throw new \RuntimeException(
                        "FAIL-CLOSED [{$commandName}]: --plan-checksum tidak cocok dengan rencana eksekusi aktual."
                    );
                }
            }
        } else {
            // Pada non-production: tolak target-mismatch jika opsi eksplisit diberikan.
            foreach ([
                'target-env' => $env,
                'target-host' => $host,
                'target-port' => $port,
                'target-db' => $db,
            ] as $optName => $actualVal) {
                $provided = strtolower(trim((string) ($cliOptions[$optName] ?? '')));
                if ($provided !== '' && ! hash_equals($actualVal, $provided)) {
                    throw new \RuntimeException(
                        "FAIL-CLOSED [{$commandName}]: Opsi --{$optName}='{$provided}' tidak cocok dengan target runtime '{$actualVal}'."
                    );
                }
            }
        }

        return [
            'env' => $env,
            'connection' => $conn,
            'host' => $host,
            'port' => $port,
            'database' => $db,
            'username' => $username,
            'storage_driver' => $driveDriver,
            'storage_endpoint' => $driveEndpoint,
            'storage_bucket' => $driveBucket,
        ];
    }

    /**
     * @param  array<string, mixed>  $planSummary
     */
    public static function computePlanChecksum(array $planSummary): string
    {
        $sorted = self::sortRecursive($planSummary);

        return hash('sha256', (string) json_encode($sorted, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    /**
     * @param  array<string, mixed>  $planSummary
     */
    public static function verifyPlanChecksumIfRequired(string $commandName, array $planSummary, ?string $providedChecksum): string
    {
        $computed = self::computePlanChecksum($planSummary);
        $env = strtolower(trim((string) config('app.env', '')));
        $provided = strtolower(trim((string) $providedChecksum));

        if ($env === 'production' || $provided !== '') {
            if ($provided === '' || ! hash_equals($computed, $provided)) {
                throw new \RuntimeException(
                    "FAIL-CLOSED [{$commandName}]: Checksum rencana eksekusi tidak cocok dengan --dry-run (expected {$computed})."
                );
            }
        }

        return $computed;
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
