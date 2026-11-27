<?php

declare(strict_types=1);

/**
 * Provisioning isolated Production-Like Stack (Stage 7.3) tanpa menyentuh dev (:5435/:9002)
 * dan tanpa menulis plaintext secrets ke output/log.
 */

$backendRoot = realpath(dirname(__DIR__, 3));
$repoRoot = $backendRoot !== false ? realpath(dirname($backendRoot)) : false;
if ($backendRoot === false || $repoRoot === false) {
    fwrite(STDERR, "Gagal mendeteksi root proyek.\n");
    exit(1);
}

$envFile = $repoRoot . '/docker/e2e/.env.prodlike.docker';
$mode = $argv[1] ?? '--init-env';

if ($mode === '--init-env') {
    if (! is_file($envFile)) {
        $lines = [
            'PRODLIKE_PG_BOOT_USER=bksda_pl_boot',
            'PRODLIKE_PG_BOOT_PASSWORD=' . bin2hex(random_bytes(20)),
            'PRODLIKE_PG_APP_PASSWORD=' . bin2hex(random_bytes(20)),
            'PRODLIKE_RUSTFS_BOOT_USER=bksda_pl_rfs_boot',
            'PRODLIKE_RUSTFS_BOOT_PASSWORD=' . bin2hex(random_bytes(20)),
            'PRODLIKE_S3_APP_SECRET=' . bin2hex(random_bytes(24)),
            'PRODLIKE_APP_KEY=base64:' . base64_encode(random_bytes(32)),
            'PRODLIKE_REVERB_APP_ID=9' . random_int(10000, 99999),
            'PRODLIKE_REVERB_APP_KEY=pl_key_' . bin2hex(random_bytes(12)),
            'PRODLIKE_REVERB_APP_SECRET=' . bin2hex(random_bytes(24)),
            'PRODLIKE_DR_STATE_KEY=' . bin2hex(random_bytes(24)),
            'PRODLIKE_DR_MANIFEST_KEY=' . bin2hex(random_bytes(24)),
        ];
        file_put_contents($envFile, implode("\n", $lines) . "\n");
        @chmod($envFile, 0600);
        echo json_encode(['status' => 'created', 'keys' => count($lines)], JSON_UNESCAPED_SLASHES) . "\n";
    } else {
        echo json_encode(['status' => 'exists'], JSON_UNESCAPED_SLASHES) . "\n";
    }
    exit(0);
}

require $backendRoot . '/vendor/autoload.php';

$parseEnv = static function (string $path): array {
    if (! is_file($path)) {
        throw new \RuntimeException("Env file tidak ditemukan: {$path}");
    }
    $vars = [];
    foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
        $t = trim($line);
        if ($t === '' || str_starts_with($t, '#') || ! str_contains($t, '=')) {
            continue;
        }
        [$k, $v] = explode('=', $t, 2);
        $vars[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
    }

    return $vars;
};

if ($mode === '--init-rustfs') {
    $cfg = $parseEnv($envFile);
    $endpoint = 'http://127.0.0.1:9032';
    $bootUser = (string) ($cfg['PRODLIKE_RUSTFS_BOOT_USER'] ?? '');
    $bootPass = (string) ($cfg['PRODLIKE_RUSTFS_BOOT_PASSWORD'] ?? '');
    $appKey = 'bksda_prodlike_app_s3';
    $appSecret = (string) ($cfg['PRODLIKE_S3_APP_SECRET'] ?? '');
    $driveBucket = 'bksda-drive-prodlike';
    $legacyBucket = 'bksda-prodlike-legacy';

    $rootS3 = new \Aws\S3\S3Client([
        'version' => 'latest',
        'region' => 'us-east-1',
        'endpoint' => $endpoint,
        'use_path_style_endpoint' => true,
        'http' => ['connect_timeout' => 5, 'timeout' => 15],
        'credentials' => ['key' => $bootUser, 'secret' => $bootPass],
    ]);

    foreach ([$driveBucket, $legacyBucket] as $bucket) {
        if (! $rootS3->doesBucketExist($bucket)) {
            $rootS3->createBucket(['Bucket' => $bucket]);
        }
    }

    $rootS3->putObject([
        'Bucket' => $driveBucket,
        'Key' => '.e2e-service-identity.json',
        'ContentType' => 'application/json',
        'Body' => (string) json_encode([
            'E2E_SERVICE_IDENTITY' => 'bksda-drive-stage7-prodlike-s3-v1',
            'profile' => 'PRODUCTION_LIKE_E2E',
            'bucket' => $driveBucket,
        ], JSON_UNESCAPED_SLASHES),
    ]);
    $rootS3->putObject([
        'Bucket' => $legacyBucket,
        'Key' => '.e2e-service-identity.json',
        'ContentType' => 'application/json',
        'Body' => (string) json_encode([
            'E2E_SERVICE_IDENTITY' => 'bksda-drive-stage7-prodlike-legacy-s3-v1',
            'profile' => 'PRODUCTION_LIKE_E2E',
            'bucket' => $legacyBucket,
        ], JSON_UNESCAPED_SLASHES),
    ]);

    $rootS3->putBucketCors([
        'Bucket' => $driveBucket,
        'CORSConfiguration' => [
            'CORSRules' => [[
                'AllowedOrigins' => ['http://127.0.0.1:3002', 'http://localhost:3002'],
                'AllowedMethods' => ['GET', 'HEAD', 'PUT'],
                'AllowedHeaders' => ['*'],
                'ExposeHeaders' => ['ETag'],
                'MaxAgeSeconds' => 3600,
            ]],
        ],
    ]);

    $adminCall = static function (string $method, string $pathAndQuery, ?array $jsonBody = null) use ($endpoint, $bootUser, $bootPass): array {
        $body = $jsonBody === null ? '' : (string) json_encode($jsonBody, JSON_UNESCAPED_SLASHES);
        $headers = ['X-Amz-Content-Sha256' => hash('sha256', $body)];
        if ($body !== '') {
            $headers['Content-Type'] = 'application/json';
        }
        $req = new \GuzzleHttp\Psr7\Request($method, $endpoint . $pathAndQuery, $headers, $body);
        $signed = (new \Aws\Signature\SignatureV4('s3', 'us-east-1'))
            ->signRequest($req, new \Aws\Credentials\Credentials($bootUser, $bootPass));
        $res = (new \GuzzleHttp\Client(['http_errors' => false, 'timeout' => 10]))->send($signed);

        return ['status' => $res->getStatusCode(), 'body' => (string) $res->getBody()];
    };

    $policyDoc = [
        'Version' => '2012-10-17',
        'Statement' => [[
            'Effect' => 'Allow',
            'Action' => [
                's3:GetObject', 's3:ListBucket', 's3:GetBucketLocation',
                's3:PutObject', 's3:ListBucketMultipartUploads', 's3:DeleteObject',
                's3:AbortMultipartUpload', 's3:ListMultipartUploadParts',
            ],
            'Resource' => [
                "arn:aws:s3:::{$driveBucket}",
                "arn:aws:s3:::{$driveBucket}/*",
                "arn:aws:s3:::{$legacyBucket}",
                "arn:aws:s3:::{$legacyBucket}/*",
            ],
        ]],
    ];

    foreach ([
        ['/rustfs/admin/v3/add-canned-policy?name=prodlike-drive-scoped', $policyDoc],
        ['/rustfs/admin/v3/add-user?accessKey=' . rawurlencode($appKey), ['secretKey' => $appSecret, 'status' => 'enabled']],
        ['/rustfs/admin/v3/set-user-or-group-policy?userOrGroup=' . rawurlencode($appKey) . '&policyName=prodlike-drive-scoped&isGroup=false', null],
    ] as [$pathQ, $body]) {
        $r = $adminCall('PUT', $pathQ, $body);
        if ($r['status'] < 200 || $r['status'] >= 300) {
            throw new \RuntimeException("RustFS admin gagal pada {$pathQ} ({$r['status']}): {$r['body']}");
        }
    }

    echo json_encode(['status' => 'rustfs_prodlike_provisioned', 'bucket' => $driveBucket, 'key' => $appKey], JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

fwrite(STDERR, "Unknown mode: {$mode}\n");
exit(2);
