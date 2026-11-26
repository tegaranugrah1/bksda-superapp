<?php

declare(strict_types=1);

/**
 * Provisioning environment Disaster Recovery E2E terisolasi (:5446 PG DR & :9022 RustFS DR).
 * Membuat bucket private DR, scoped IAM user `bksda_e2e_dr_app_s3`, CORS, marker identitas,
 * file gitignored `backend/.env.e2e.dr`, dan verifikasi negative scope + 22-check E2eSafetyGuard.
 * Dilarang mencetak secret/password/APP_KEY ke stdout/stderr/log.
 */

$backendRoot = realpath(dirname(__DIR__, 4));
$repoRoot = realpath(dirname($backendRoot));
if ($backendRoot === false || $repoRoot === false) {
    fwrite(STDERR, "Gagal mendeteksi root proyek.\n");
    exit(1);
}

require $backendRoot . DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR . 'autoload.php';
require_once dirname(__DIR__) . DIRECTORY_SEPARATOR . 'E2eSafetyGuard.php';

$parseEnv = static function (string $path): array {
    if (! is_file($path)) {
        throw new \RuntimeException("File env tidak ditemukan: {$path}");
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

$dockerEnv = $parseEnv($repoRoot . DIRECTORY_SEPARATOR . 'docker' . DIRECTORY_SEPARATOR . 'e2e' . DIRECTORY_SEPARATOR . '.env.e2e.docker');
$primaryEnv = $parseEnv($backendRoot . DIRECTORY_SEPARATOR . '.env.e2e');

$appKey = (string) ($primaryEnv['APP_KEY'] ?? '');
$pgDrAppPassword = (string) ($dockerEnv['E2E_PG_DR_APP_PASSWORD'] ?? '');
$rustfsDrBootUser = (string) ($dockerEnv['E2E_RUSTFS_DR_USER'] ?? '');
$rustfsDrBootPass = (string) ($dockerEnv['E2E_RUSTFS_DR_PASSWORD'] ?? '');

if ($appKey === '' || $pgDrAppPassword === '' || $rustfsDrBootUser === '' || $rustfsDrBootPass === '') {
    fwrite(STDERR, "FAIL-CLOSED: Variabel bootstrap DR tidak lengkap.\n");
    exit(1);
}

$drEndpoint = 'http://127.0.0.1:9022';
$drDriveBucket = 'bksda-drive-e2e-dr';
$drLegacyBucket = 'bksda-e2e-legacy-dr';
$drAppS3Key = 'bksda_e2e_dr_app_s3';

$drEnvPath = $backendRoot . DIRECTORY_SEPARATOR . '.env.e2e.dr';
$existingDrEnv = is_file($drEnvPath) ? $parseEnv($drEnvPath) : [];
$drAppS3Secret = (string) ($existingDrEnv['AWS_SECRET_ACCESS_KEY'] ?? '');
if ($drAppS3Secret === '' || strlen($drAppS3Secret) < 24) {
    $drAppS3Secret = bin2hex(random_bytes(24));
}

$rootS3 = new \Aws\S3\S3Client([
    'version' => 'latest',
    'region' => 'us-east-1',
    'endpoint' => $drEndpoint,
    'use_path_style_endpoint' => true,
    'http' => ['connect_timeout' => 5, 'timeout' => 15],
    'credentials' => [
        'key' => $rustfsDrBootUser,
        'secret' => $rustfsDrBootPass,
    ],
]);

foreach ([$drDriveBucket, $drLegacyBucket] as $bucket) {
    if (! $rootS3->doesBucketExist($bucket)) {
        $rootS3->createBucket(['Bucket' => $bucket]);
    }
}

$rootS3->putObject([
    'Bucket' => $drDriveBucket,
    'Key' => '.e2e-service-identity.json',
    'ContentType' => 'application/json',
    'Body' => (string) json_encode([
        'E2E_SERVICE_IDENTITY' => 'bksda-drive-e2e-dr-s3-v1',
        'profile' => 'DISASTER_RECOVERY_E2E',
        'bucket' => $drDriveBucket,
    ], JSON_UNESCAPED_SLASHES),
]);

$rootS3->putObject([
    'Bucket' => $drLegacyBucket,
    'Key' => '.e2e-service-identity.json',
    'ContentType' => 'application/json',
    'Body' => (string) json_encode([
        'E2E_SERVICE_IDENTITY' => 'bksda-drive-e2e-dr-legacy-s3-v1',
        'profile' => 'DISASTER_RECOVERY_E2E',
        'bucket' => $drLegacyBucket,
    ], JSON_UNESCAPED_SLASHES),
]);

$rootS3->putBucketCors([
    'Bucket' => $drDriveBucket,
    'CORSConfiguration' => [
        'CORSRules' => [[
            'AllowedOrigins' => ['http://127.0.0.1:3001', 'http://localhost:3001'],
            'AllowedMethods' => ['GET', 'HEAD', 'PUT'],
            'AllowedHeaders' => ['*'],
            'ExposeHeaders' => ['ETag'],
            'MaxAgeSeconds' => 3600,
        ]],
    ],
]);

// RustFS Admin v3 API via SigV4
$adminCall = static function (string $method, string $pathAndQuery, ?array $jsonBody = null) use ($drEndpoint, $rustfsDrBootUser, $rustfsDrBootPass): array {
    $body = $jsonBody === null ? '' : (string) json_encode($jsonBody, JSON_UNESCAPED_SLASHES);
    $headers = [
        'X-Amz-Content-Sha256' => hash('sha256', $body),
    ];
    if ($body !== '') {
        $headers['Content-Type'] = 'application/json';
    }
    $req = new \GuzzleHttp\Psr7\Request($method, $drEndpoint . $pathAndQuery, $headers, $body);
    $signer = new \Aws\Signature\SignatureV4('s3', 'us-east-1');
    $creds = new \Aws\Credentials\Credentials($rustfsDrBootUser, $rustfsDrBootPass);
    $signed = $signer->signRequest($req, $creds);
    $http = new \GuzzleHttp\Client(['http_errors' => false, 'timeout' => 10]);
    $res = $http->send($signed);

    return ['status' => $res->getStatusCode(), 'body' => (string) $res->getBody()];
};

$policyDoc = [
    'Version' => '2012-10-17',
    'Statement' => [[
        'Effect' => 'Allow',
        'Action' => [
            's3:GetObject',
            's3:ListBucket',
            's3:GetBucketLocation',
            's3:PutObject',
            's3:ListBucketMultipartUploads',
            's3:DeleteObject',
            's3:AbortMultipartUpload',
            's3:ListMultipartUploadParts',
        ],
        'Resource' => [
            "arn:aws:s3:::{$drDriveBucket}",
            "arn:aws:s3:::{$drDriveBucket}/*",
            "arn:aws:s3:::{$drLegacyBucket}",
            "arn:aws:s3:::{$drLegacyBucket}/*",
        ],
    ]],
];

$rPol = $adminCall('PUT', '/rustfs/admin/v3/add-canned-policy?name=e2e-drive-dr-scoped', $policyDoc);
if ($rPol['status'] < 200 || $rPol['status'] >= 300) {
    throw new \RuntimeException("Gagal add-canned-policy DR ({$rPol['status']}): {$rPol['body']}");
}

$rUser = $adminCall('PUT', '/rustfs/admin/v3/add-user?accessKey=' . rawurlencode($drAppS3Key), [
    'secretKey' => $drAppS3Secret,
    'status' => 'enabled',
]);
if ($rUser['status'] < 200 || $rUser['status'] >= 300) {
    throw new \RuntimeException("Gagal add-user DR ({$rUser['status']}): {$rUser['body']}");
}

$rBind = $adminCall(
    'PUT',
    '/rustfs/admin/v3/set-user-or-group-policy?userOrGroup=' . rawurlencode($drAppS3Key) . '&policyName=e2e-drive-dr-scoped&isGroup=false'
);
if ($rBind['status'] < 200 || $rBind['status'] >= 300) {
    throw new \RuntimeException("Gagal bind policy DR ({$rBind['status']}): {$rBind['body']}");
}

// Tulis backend/.env.e2e.dr (ter-gitignore)
$drEnvLines = [
    'APP_NAME="BKSDA-SuperApp-E2E-DR"',
    'APP_ENV=e2e',
    "APP_KEY={$appKey}",
    'APP_DEBUG=false',
    'APP_TIMEZONE=Asia/Makassar',
    'APP_LOCALE=id',
    'APP_FALLBACK_LOCALE=en',
    'APP_FAKER_LOCALE=id_ID',
    'APP_MAINTENANCE_DRIVER=file',
    '',
    'E2E_SERVICE_IDENTITY=bksda-drive-e2e-dr-v1',
    'E2E_PROFILE=DISASTER_RECOVERY_E2E',
    'E2E_EXPECTED_DB_IDENTITY=bksda-drive-e2e-db-dr-v1',
    '',
    'APP_URL=http://127.0.0.1:8002',
    'PUBLIC_APP_URL=http://127.0.0.1:8002',
    'FRONTEND_URL=http://127.0.0.1:3001',
    'CORS_ALLOW_PRIVATE_NETWORK=false',
    'CORS_ALLOWED_ORIGINS=http://127.0.0.1:3001,http://localhost:3001,http://127.0.0.1:8002,http://localhost:8002',
    'SANCTUM_STATEFUL_DOMAINS=127.0.0.1:3001,localhost:3001,127.0.0.1:8002,localhost:8002',
    'BCRYPT_ROUNDS=4',
    'TWO_FACTOR_ENFORCE=false',
    '',
    'DB_CONNECTION=pgsql',
    'DB_HOST=127.0.0.1',
    'DB_PORT=5446',
    'DB_DATABASE=bksda_superapp_e2e_dr',
    'DB_USERNAME=bksda_e2e_dr',
    "DB_PASSWORD={$pgDrAppPassword}",
    '',
    'FILESYSTEM_DISK=s3',
    "DRIVE_BUCKET={$drDriveBucket}",
    'DRIVE_PUBLIC_SHARE=true',
    "AWS_ACCESS_KEY_ID={$drAppS3Key}",
    "AWS_SECRET_ACCESS_KEY={$drAppS3Secret}",
    'AWS_DEFAULT_REGION=us-east-1',
    "AWS_BUCKET={$drLegacyBucket}",
    "AWS_ENDPOINT={$drEndpoint}",
    "STORAGE_PUBLIC_ENDPOINT={$drEndpoint}",
    "AWS_URL={$drEndpoint}/{$drLegacyBucket}",
    'AWS_USE_PATH_STYLE_ENDPOINT=true',
    '',
    'MAIL_MAILER=array',
    'MAIL_FROM_ADDRESS=noreply-e2e-dr@bksda.invalid',
    'MAIL_FROM_NAME="BKSDA E2E DR"',
    'RESEND_API_KEY=',
    'RESEND_WEBHOOK_SECRET=',
    'BREVO_SMTP_KEY=',
    'BREVO_SMTP_USER=',
    '',
    'SUPABASE_PROJECT_URL=',
    'SUPABASE_SERVICE_ROLE_KEY=',
    'SUPABASE_BUCKET=',
    'SUPABASE_ACCESS_KEY_ID=',
    'SUPABASE_SECRET_ACCESS_KEY=',
    'SUPABASE_URL=',
    'SUPABASE_ENDPOINT=',
    '',
    'QUEUE_CONNECTION=sync',
    'DB_QUEUE=e2e_dr_jobs',
    'CACHE_STORE=file',
    'CACHE_PREFIX=bksda_e2e_dr_cache_',
    'SESSION_DRIVER=file',
    'SESSION_COOKIE=bksda_e2e_dr_session',
    '',
    'BROADCAST_CONNECTION=null',
    'REVERB_APP_ID=',
    'REVERB_APP_KEY=',
    'REVERB_APP_SECRET=',
    'REVERB_HOST=',
    'REVERB_PORT=',
    'REVERB_SCHEME=',
    '',
    'LOG_CHANNEL=single',
    'LOG_LEVEL=warning',
];

file_put_contents($drEnvPath . '.tmp', implode("\n", $drEnvLines) . "\n", LOCK_EX);
rename($drEnvPath . '.tmp', $drEnvPath);

// Probe negative security DR RustFS menggunakan scoped credential
$scopedS3 = new \Aws\S3\S3Client([
    'version' => 'latest',
    'region' => 'us-east-1',
    'endpoint' => $drEndpoint,
    'use_path_style_endpoint' => true,
    'http' => ['connect_timeout' => 5, 'timeout' => 10],
    'credentials' => [
        'key' => $drAppS3Key,
        'secret' => $drAppS3Secret,
    ],
]);

$http = new \GuzzleHttp\Client(['http_errors' => false, 'timeout' => 5]);
$anonRes = $http->get("{$drEndpoint}/{$drDriveBucket}/.e2e-service-identity.json");
$anonStatus = $anonRes->getStatusCode();

$markerObj = $scopedS3->getObject(['Bucket' => $drDriveBucket, 'Key' => '.e2e-service-identity.json']);
$markerData = json_decode((string) $markerObj['Body'], true);

$expectDenied = static function (callable $fn): bool {
    try {
        $fn();

        return false;
    } catch (\Aws\S3\Exception\S3Exception $e) {
        return in_array($e->getStatusCode(), [403, 404], true) || str_contains((string) $e->getAwsErrorCode(), 'AccessDenied');
    }
};

$crossBucketDenied = $expectDenied(fn () => $scopedS3->listObjectsV2(['Bucket' => 'bksda-drive-e2e']));
$createBucketDenied = $expectDenied(fn () => $scopedS3->createBucket(['Bucket' => 'probe-dr-unauth']));
$deleteBucketDenied = $expectDenied(fn () => $scopedS3->deleteBucket(['Bucket' => $drDriveBucket]));
$putPolicyDenied = $expectDenied(fn () => $scopedS3->putBucketPolicy(['Bucket' => $drDriveBucket, 'Policy' => '{}']));
$getCorsDenied = $expectDenied(fn () => $scopedS3->getBucketCors(['Bucket' => $drDriveBucket]));

// Scoped key memanggil admin list-users harus 403
$signer = new \Aws\Signature\SignatureV4('s3', 'us-east-1');
$adminProbeReq = $signer->signRequest(
    new \GuzzleHttp\Psr7\Request('GET', "{$drEndpoint}/rustfs/admin/v3/list-users", ['X-Amz-Content-Sha256' => hash('sha256', '')]),
    new \Aws\Credentials\Credentials($drAppS3Key, $drAppS3Secret)
);
$adminProbeStatus = $http->send($adminProbeReq)->getStatusCode();

// Jalankan verifikasi penuh E2eSafetyGuard pada DISASTER_RECOVERY_E2E via subprocess terisolasi
$backendRootNorm = str_replace('\\', '/', $backendRoot);
$guardScript = <<<PHP
<?php
require '{$backendRootNorm}/tests/Support/DriveE2E/E2eSafetyGuard.php';
\\Tests\\Support\\DriveE2E\\E2eSafetyGuard::loadE2eEnvOrFail('{$backendRootNorm}', 'DISASTER_RECOVERY_E2E');
require '{$backendRootNorm}/vendor/autoload.php';
\$app = require '{$backendRootNorm}/bootstrap/app.php';
\$app->make(\\Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();
\$report = \\Tests\\Support\\DriveE2E\\E2eSafetyGuard::enforceOrFail('DISASTER_RECOVERY_E2E', [], true);
echo json_encode(['passed' => \$report['passed'], 'failed_count' => \$report['failed_count'], 'total' => count(\$report['checks'])]);
PHP;

$proc = proc_open([PHP_BINARY, '-d', 'variables_order=EGPCS'], [
    0 => ['pipe', 'r'],
    1 => ['pipe', 'w'],
    2 => ['pipe', 'w'],
], $pipes, $backendRoot, ['PATH' => getenv('PATH') ?: '']);
fwrite($pipes[0], $guardScript);
fclose($pipes[0]);
$guardOut = stream_get_contents($pipes[1]);
$guardErr = stream_get_contents($pipes[2]);
fclose($pipes[1]);
fclose($pipes[2]);
$guardCode = proc_close($proc);

echo json_encode([
    'dr_env_written' => is_file($drEnvPath),
    'dr_buckets' => [$drDriveBucket, $drLegacyBucket],
    'dr_app_s3_key' => $drAppS3Key,
    'anon_get_status' => $anonStatus,
    'marker_identity' => $markerData['E2E_SERVICE_IDENTITY'] ?? null,
    'negative_probes' => [
        'cross_bucket_denied' => $crossBucketDenied,
        'create_bucket_denied' => $createBucketDenied,
        'delete_bucket_denied' => $deleteBucketDenied,
        'put_policy_denied' => $putPolicyDenied,
        'get_cors_denied' => $getCorsDenied,
        'admin_api_status' => $adminProbeStatus,
    ],
    'safety_guard_dr' => [
        'exit_code' => $guardCode,
        'stdout' => json_decode(trim((string) $guardOut), true),
        'stderr' => trim((string) $guardErr),
    ],
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
