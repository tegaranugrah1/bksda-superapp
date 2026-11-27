<?php

declare(strict_types=1);

/**
 * Disposable RustFS S3 Object Lock (WORM) 11-Scenario Probe (Stage 7 Phase 2D).
 * Target: dedicated isolated compose project `bksda-stage7-worm-probe` ONLY.
 */

require __DIR__ . '/../vendor/autoload.php';

use Aws\S3\Exception\S3Exception;
use Aws\S3\S3Client;
use GuzzleHttp\Client as HttpClient;

$opts = getopt('', ['endpoint::', 'user::', 'password::', 'bucket::', 'out::']);
$endpoint = rtrim((string) ($opts['endpoint'] ?? getenv('STAGE7_WORM_PROBE_ENDPOINT') ?: 'http://127.0.0.1:9032'), '/');
$user = (string) ($opts['user'] ?? getenv('STAGE7_WORM_PROBE_USER') ?: 'stage7wormprobe');
$password = (string) ($opts['password'] ?? getenv('STAGE7_WORM_PROBE_PASSWORD') ?: 'Stage7WormProbeOnly2026');
$bucket = (string) ($opts['bucket'] ?? ('stage7-worm-probe-' . gmdate('YmdHis') . '-' . bin2hex(random_bytes(3))));
$outFile = isset($opts['out']) ? (string) $opts['out'] : '';

// Safety fence: refuse targeting persistent E2E (:9012), dev (:9002), or non-loopback endpoints.
$parsed = parse_url($endpoint);
$host = strtolower((string) ($parsed['host'] ?? ''));
$port = (int) ($parsed['port'] ?? 80);
if (! in_array($host, ['127.0.0.1', 'localhost'], true) || in_array($port, [9000, 9002, 9012, 9022], true)) {
    fwrite(STDERR, "FAIL-CLOSED: Endpoint {$endpoint} bukan isolated disposable WORM probe endpoint.\n");
    exit(2);
}

$makeClient = static function (string $key, string $secret) use ($endpoint): S3Client {
    return new S3Client([
        'version' => 'latest',
        'region' => 'us-east-1',
        'endpoint' => $endpoint,
        'use_path_style_endpoint' => true,
        'credentials' => [
            'key' => $key,
            'secret' => $secret,
        ],
        'http' => [
            'connect_timeout' => 3,
            'timeout' => 10,
        ],
    ]);
};

$s3 = $makeClient($user, $password);
$wrongS3 = $makeClient('unauthorized-probe-user', 'WrongSecretKeyForWormProbeOnly!');
$http = new HttpClient(['timeout' => 5, 'http_errors' => false]);

$results = [];
$record = static function (string $name, bool $passed, array $meta = []) use (&$results): void {
    $results[] = array_merge([
        'scenario' => $name,
        'status' => $passed ? 'PASS' : 'FAIL',
    ], $meta);
};

$extractS3Error = static function (\Throwable $e): array {
    if ($e instanceof S3Exception) {
        return [
            'http_code' => $e->getStatusCode(),
            's3_error_code' => $e->getAwsErrorCode(),
            'message' => $e->getAwsErrorMessage() ?: $e->getMessage(),
        ];
    }

    return [
        'http_code' => null,
        's3_error_code' => get_class($e),
        'message' => $e->getMessage(),
    ];
};

try {
    // 1. Versioning + Object Lock enabled bucket + 90-day GOVERNANCE baseline config check
    $s3->createBucket([
        'Bucket' => $bucket,
        'ObjectLockEnabledForBucket' => true,
    ]);
    $ver = $s3->getBucketVersioning(['Bucket' => $bucket]);
    $lockCfgBefore = $s3->getObjectLockConfiguration(['Bucket' => $bucket]);
    $s3->putObjectLockConfiguration([
        'Bucket' => $bucket,
        'ObjectLockConfiguration' => [
            'ObjectLockEnabled' => 'Enabled',
            'Rule' => [
                'DefaultRetention' => [
                    'Mode' => 'GOVERNANCE',
                    'Days' => 90,
                ],
            ],
        ],
    ]);
    $lockCfgAfter = $s3->getObjectLockConfiguration(['Bucket' => $bucket]);
    $defaultDays = (int) ($lockCfgAfter['ObjectLockConfiguration']['Rule']['DefaultRetention']['Days'] ?? 0);
    $defaultMode = (string) ($lockCfgAfter['ObjectLockConfiguration']['Rule']['DefaultRetention']['Mode'] ?? '');
    $record('1_versioning', ($ver['Status'] ?? '') === 'Enabled' && ($lockCfgBefore['ObjectLockConfiguration']['ObjectLockEnabled'] ?? '') === 'Enabled', [
        'versioning_status' => $ver['Status'] ?? null,
        'object_lock_enabled' => $lockCfgBefore['ObjectLockConfiguration']['ObjectLockEnabled'] ?? null,
        'configured_default_retention' => ['mode' => $defaultMode, 'days' => $defaultDays],
    ]);

    // 2. Retention enforcement (explicit short GOVERNANCE retention override + Head/GetObjectRetention)
    $govKey = 'batches/seq-000001-gov.json';
    $govPut = $s3->putObject([
        'Bucket' => $bucket,
        'Key' => $govKey,
        'Body' => '{"seq":1,"mode":"governance"}',
        'ContentType' => 'application/json',
        'ObjectLockMode' => 'GOVERNANCE',
        'ObjectLockRetainUntilDate' => gmdate('c', time() + 120),
    ]);
    $govVid = (string) ($govPut['VersionId'] ?? '');
    $govRet = $s3->getObjectRetention(['Bucket' => $bucket, 'Key' => $govKey, 'VersionId' => $govVid]);
    $record('2_retention_enforcement', $govVid !== '' && ($govRet['Retention']['Mode'] ?? '') === 'GOVERNANCE' && $defaultDays === 90, [
        'version_id' => $govVid,
        'mode' => $govRet['Retention']['Mode'] ?? null,
        'retain_until' => isset($govRet['Retention']['RetainUntilDate']) ? (string) $govRet['Retention']['RetainUntilDate'] : null,
        'bucket_default_90d_governance' => $defaultDays === 90 && $defaultMode === 'GOVERNANCE',
    ]);

    // 3. Governance tanpa Legal Hold -> delete version tanpa bypass wajib ditolak
    $govBlocked = false;
    $govBlockedMeta = [];
    try {
        $s3->deleteObject(['Bucket' => $bucket, 'Key' => $govKey, 'VersionId' => $govVid]);
    } catch (\Throwable $e) {
        $govBlockedMeta = $extractS3Error($e);
        $govBlocked = ($govBlockedMeta['http_code'] === 403);
    }
    $record('3_governance_without_legal_hold', $govBlocked, $govBlockedMeta);

    // 4. Governance bypass permission -> root/authorized actor dengan BypassGovernanceRetention=true berhasil
    $govBypassKey = 'batches/seq-000002-gov-bypass.json';
    $govBypassPut = $s3->putObject([
        'Bucket' => $bucket,
        'Key' => $govBypassKey,
        'Body' => '{"seq":2,"mode":"governance_bypass"}',
        'ObjectLockMode' => 'GOVERNANCE',
        'ObjectLockRetainUntilDate' => gmdate('c', time() + 120),
    ]);
    $govBypassVid = (string) ($govBypassPut['VersionId'] ?? '');
    $bypassOk = false;
    $bypassMeta = [];
    try {
        $s3->deleteObject([
            'Bucket' => $bucket,
            'Key' => $govBypassKey,
            'VersionId' => $govBypassVid,
            'BypassGovernanceRetention' => true,
        ]);
        $bypassOk = true;
    } catch (\Throwable $e) {
        $bypassMeta = $extractS3Error($e);
    }
    $record('4_governance_bypass_permission', $bypassOk, $bypassMeta + ['version_id' => $govBypassVid]);

    // 5. Compliance Mode -> tetap memblokir DeleteObjectVersion walau BypassGovernanceRetention=true
    $compKey = 'batches/seq-000003-compliance.json';
    $compPut = $s3->putObject([
        'Bucket' => $bucket,
        'Key' => $compKey,
        'Body' => '{"seq":3,"mode":"compliance"}',
        'ObjectLockMode' => 'COMPLIANCE',
        'ObjectLockRetainUntilDate' => gmdate('c', time() + 60),
    ]);
    $compVid = (string) ($compPut['VersionId'] ?? '');
    $compBlocked = false;
    $compMeta = [];
    try {
        $s3->deleteObject([
            'Bucket' => $bucket,
            'Key' => $compKey,
            'VersionId' => $compVid,
            'BypassGovernanceRetention' => true,
        ]);
    } catch (\Throwable $e) {
        $compMeta = $extractS3Error($e);
        $compBlocked = ($compMeta['http_code'] === 403);
    }
    $record('5_compliance_mode', $compBlocked, $compMeta + ['version_id' => $compVid]);

    // 6. Legal Hold -> ON memblokir delete walau BypassGovernanceRetention=true; OFF mengizinkan hapus (pada object tanpa COMPLIANCE)
    $lhKey = 'batches/seq-000004-legal-hold.json';
    $lhPut = $s3->putObject([
        'Bucket' => $bucket,
        'Key' => $lhKey,
        'Body' => '{"seq":4,"mode":"legal_hold"}',
        'ObjectLockMode' => 'GOVERNANCE',
        'ObjectLockRetainUntilDate' => gmdate('c', time() + 120),
        'ObjectLockLegalHoldStatus' => 'ON',
    ]);
    $lhVid = (string) ($lhPut['VersionId'] ?? '');
    $lhBlocked = false;
    $lhBlockedMeta = [];
    try {
        $s3->deleteObject([
            'Bucket' => $bucket,
            'Key' => $lhKey,
            'VersionId' => $lhVid,
            'BypassGovernanceRetention' => true,
        ]);
    } catch (\Throwable $e) {
        $lhBlockedMeta = $extractS3Error($e);
        $lhBlocked = ($lhBlockedMeta['http_code'] === 403);
    }
    $s3->putObjectLegalHold([
        'Bucket' => $bucket,
        'Key' => $lhKey,
        'VersionId' => $lhVid,
        'LegalHold' => ['Status' => 'OFF'],
    ]);
    $lhAfterOff = $s3->getObjectLegalHold(['Bucket' => $bucket, 'Key' => $lhKey, 'VersionId' => $lhVid]);
    $s3->deleteObject([
        'Bucket' => $bucket,
        'Key' => $lhKey,
        'VersionId' => $lhVid,
        'BypassGovernanceRetention' => true,
    ]);
    $record('6_legal_hold', $lhBlocked && (($lhAfterOff['LegalHold']['Status'] ?? '') === 'OFF'), $lhBlockedMeta + [
        'after_off_status' => $lhAfterOff['LegalHold']['Status'] ?? null,
    ]);

    // 7. DeleteObject (unversioned) pada objek terkunci -> membuat DeleteMarker, versi terkunci tetap ada & terbaca
    $dmKey = 'batches/seq-000005-delete-marker.json';
    $dmPut = $s3->putObject([
        'Bucket' => $bucket,
        'Key' => $dmKey,
        'Body' => '{"seq":5,"immutable":true}',
        'ObjectLockMode' => 'GOVERNANCE',
        'ObjectLockRetainUntilDate' => gmdate('c', time() + 120),
    ]);
    $dmVid = (string) ($dmPut['VersionId'] ?? '');
    $delObjRes = $s3->deleteObject(['Bucket' => $bucket, 'Key' => $dmKey]);
    $delMarkerVid = (string) ($delObjRes['VersionId'] ?? '');
    $isDeleteMarker = (bool) ($delObjRes['DeleteMarker'] ?? false);
    $readableByVid = (string) $s3->getObject(['Bucket' => $bucket, 'Key' => $dmKey, 'VersionId' => $dmVid])['Body'];
    $record('7_delete_object', $isDeleteMarker && $delMarkerVid !== '' && $readableByVid === '{"seq":5,"immutable":true}', [
        'locked_version_id' => $dmVid,
        'delete_marker_version_id' => $delMarkerVid,
        'delete_marker_flag' => $isDeleteMarker,
    ]);

    // 8. DeleteObjectVersion -> eksplisit menghapus versi terkunci tetap ditolak 403
    $delVerBlocked = false;
    $delVerMeta = [];
    try {
        $s3->deleteObject(['Bucket' => $bucket, 'Key' => $dmKey, 'VersionId' => $dmVid]);
    } catch (\Throwable $e) {
        $delVerMeta = $extractS3Error($e);
        $delVerBlocked = ($delVerMeta['http_code'] === 403);
    }
    $record('8_delete_object_version', $delVerBlocked, $delVerMeta + ['locked_version_id' => $dmVid]);

    // 9. Delete marker -> unversioned GetObject 404, ListObjectVersions memuat delete marker, hapus delete marker memulihkan GetObject
    $unversionedMissing = false;
    try {
        $s3->getObject(['Bucket' => $bucket, 'Key' => $dmKey]);
    } catch (S3Exception $e) {
        $unversionedMissing = ($e->getStatusCode() === 404);
    }
    $versions = $s3->listObjectVersions(['Bucket' => $bucket, 'Prefix' => $dmKey]);
    $hasDmInList = count((array) ($versions['DeleteMarkers'] ?? [])) >= 1;
    $hasVerInList = count((array) ($versions['Versions'] ?? [])) >= 1;
    $s3->deleteObject(['Bucket' => $bucket, 'Key' => $dmKey, 'VersionId' => $delMarkerVid]);
    $restoredBody = (string) $s3->getObject(['Bucket' => $bucket, 'Key' => $dmKey])['Body'];
    $record('9_delete_marker', $unversionedMissing && $hasDmInList && $hasVerInList && $restoredBody === '{"seq":5,"immutable":true}', [
        'unversioned_get_after_delete_404' => $unversionedMissing,
        'delete_markers_count' => count((array) ($versions['DeleteMarkers'] ?? [])),
        'versions_count' => count((array) ($versions['Versions'] ?? [])),
        'restored_after_marker_removal' => $restoredBody === '{"seq":5,"immutable":true}',
    ]);

    // 10. Credential separation -> probe honest behavior of bucket policy / restricted IAM vs root
    $policySupported = false;
    $policyNote = '';
    try {
        $s3->putBucketPolicy([
            'Bucket' => $bucket,
            'Policy' => json_encode([
                'Version' => '2012-10-17',
                'Statement' => [[
                    'Sid' => 'DenyBypassAndDelete',
                    'Effect' => 'Deny',
                    'Principal' => ['AWS' => '*'],
                    'Action' => ['s3:DeleteObjectVersion', 's3:BypassGovernanceRetention'],
                    'Resource' => ["arn:aws:s3:::{$bucket}/*"],
                ]],
            ]),
        ]);
        $policySupported = true;
        $policyNote = 'Bucket policy accepted by RustFS; testing whether explicit Deny blocks root or only non-root IAM.';
        // Verify whether bucket policy blocks root bypass on $dmKey
        $policyBlockedRoot = false;
        try {
            $s3->deleteObject([
                'Bucket' => $bucket,
                'Key' => $dmKey,
                'VersionId' => $dmVid,
                'BypassGovernanceRetention' => true,
            ]);
        } catch (\Throwable $e) {
            $err = $extractS3Error($e);
            $policyBlockedRoot = ($err['http_code'] === 403);
        }
        $policyNote .= ' policy_blocks_root=' . ($policyBlockedRoot ? 'true' : 'false');
    } catch (\Throwable $e) {
        $err = $extractS3Error($e);
        $policyNote = 'PutBucketPolicy result: ' . ($err['http_code'] ?? 'err') . ' ' . ($err['s3_error_code'] ?? '') . ' - ' . $err['message'];
    }
    // Verify non-privileged / wrong credentials cannot read/write/delete
    $wrongCredWriteDenied = false;
    try {
        $wrongS3->putObject(['Bucket' => $bucket, 'Key' => 'batches/unauth.json', 'Body' => 'nope']);
    } catch (\Throwable $e) {
        $err = $extractS3Error($e);
        $wrongCredWriteDenied = ($err['http_code'] === 403);
    }
    $record('10_credential_separation', $wrongCredWriteDenied, [
        'bucket_policy_supported' => $policySupported,
        'wrong_credential_write_denied_403' => $wrongCredWriteDenied,
        'note' => $policyNote . '; NOTE: Full per-role IAM/STS credential separation (append-only writer vs root without s3:BypassGovernanceRetention) requires dedicated IAM sub-user provisioning verified in Phase 5/DR infra.',
    ]);

    // 11. Unauthorized delete -> unsigned HTTP DELETE and wrong-credential DeleteObjectVersion blocked 403
    $unsignedResp = $http->request('DELETE', "{$endpoint}/{$bucket}/{$compKey}?versionId=" . urlencode($compVid));
    $unsignedCode = $unsignedResp->getStatusCode();
    $wrongDelBlocked = false;
    $wrongDelMeta = [];
    try {
        $wrongS3->deleteObject(['Bucket' => $bucket, 'Key' => $compKey, 'VersionId' => $compVid]);
    } catch (\Throwable $e) {
        $wrongDelMeta = $extractS3Error($e);
        $wrongDelBlocked = ($wrongDelMeta['http_code'] === 403);
    }
    $compStillReadable = (string) $s3->getObject(['Bucket' => $bucket, 'Key' => $compKey, 'VersionId' => $compVid])['Body'] === '{"seq":3,"mode":"compliance"}';
    $record('11_unauthorized_delete', $unsignedCode === 403 && $wrongDelBlocked && $compStillReadable, [
        'unsigned_http_status' => $unsignedCode,
        'wrong_cred_delete' => $wrongDelMeta,
        'compliance_object_intact' => $compStillReadable,
    ]);
} catch (\Throwable $fatal) {
    $record('fatal_probe_error', false, $extractS3Error($fatal));
}

$passedCount = count(array_filter($results, static fn (array $r): bool => $r['status'] === 'PASS'));
$failedCount = count($results) - $passedCount;

$report = [
    'probe' => 'stage7_disposable_rustfs_worm_probe',
    'timestamp_utc' => gmdate('c'),
    'endpoint' => $endpoint,
    'bucket' => $bucket,
    'compose_project' => 'bksda-stage7-worm-probe',
    'image_digest' => 'rustfs/rustfs@sha256:378642b05b7dcb4849fb77ebe6aca4ced1c3f66e7e504247df95a5c9018d3358',
    'total_scenarios' => count($results),
    'passed' => $passedCount,
    'failed' => $failedCount,
    'threat_model_boundary' => 'Disposable container/volume proves S3 Object Lock protocol enforcement against S3 API callers only; it does NOT defend against a privileged physical host administrator destroying underlying disks/volumes (DR_INFRA_PENDING: OPEN until isolated A1/A2/A3 off-host WORM storage).',
    'scenarios' => $results,
];

$json = json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
if ($outFile !== '') {
    $dir = dirname($outFile);
    if (! is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    file_put_contents($outFile, $json, LOCK_EX);
}
echo $json;

exit($failedCount === 0 && count($results) === 11 ? 0 : 1);
