<?php

/**
 * CLI bridge untuk Stage 4 Playwright Browser E2E (hanya berjalan di environment E2E terisolasi).
 * Membaca payload JSON dari STDIN dan mengeluarkan JSON terstruktur ke STDOUT tanpa pernah menulis secret plaintext ke disk.
 */

require_once __DIR__ . DIRECTORY_SEPARATOR . 'phpunit-e2e-bootstrap.php';

use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Support\Security\DriveAccess;
use Aws\S3\S3Client;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;

$rawInput = stream_get_contents(STDIN);
$input = json_decode($rawInput !== false && $rawInput !== '' ? $rawInput : '{}', true);
if (! is_array($input)) {
    fwrite(STDERR, "Invalid JSON input\n");
    exit(2);
}

$action = (string) ($input['action'] ?? '');

$respond = static function (array $payload, int $code = 0): never {
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit($code);
};

$cursorsPath = static fn (string $runId): string => IntegrityAndCleanupService::runDir($runId)
    . DIRECTORY_SEPARATOR . 'stage4-cursors.json';

$requireRunUserIds = static function (string $runId, array $userIds): void {
    $manifest = IntegrityAndCleanupService::readManifest($runId);
    $allowed = array_map('intval', $manifest['resources']['user_ids'] ?? []);
    foreach ($userIds as $uid) {
        if (! in_array((int) $uid, $allowed, true)) {
            throw new \RuntimeException("FAIL-CLOSED: user_id {$uid} bukan milik run {$runId}.");
        }
    }
};

try {
    match ($action) {
        'recover_interrupted' => (function () use ($input, $respond): void {
            $exclude = isset($input['exclude_run_id']) ? (string) $input['exclude_run_id'] : null;
            $recovered = IntegrityAndCleanupService::recoverInterruptedRuns($exclude);
            Cache::flush();
            DriveAccess::clearCache();
            $respond([
                'ok' => true,
                'recovered' => $recovered,
                'integrity' => IntegrityAndCleanupService::scanIntegrity($exclude),
                'quotas' => IntegrityAndCleanupService::reconcileQuotas(),
            ]);
        })(),

        'clear_throttle' => (function () use ($respond): void {
            Cache::flush();
            DriveAccess::clearCache();
            $respond(['ok' => true]);
        })(),

        'provision_stage4' => (function () use ($input, $cursorsPath, $respond): void {
            $runId = IntegrityAndCleanupService::validateRunId((string) ($input['run_id'] ?? ''));
            $pid = (int) ($input['pid'] ?? getmypid());
            $with51Mb = ! empty($input['with_51mb']);

            IntegrityAndCleanupService::acquireRunLock($runId, 'BROWSER_E2E');
            try {

            $cursors = [
                'audit_logs' => (int) (DB::table('audit_logs')->max('id') ?? 0),
                'drive_folders' => (int) (DB::table('drive_folders')->max('id') ?? 0),
                'drive_files' => (int) (DB::table('drive_files')->max('id') ?? 0),
                'drive_shares' => (int) (DB::table('drive_shares')->max('id') ?? 0),
                'drive_stars' => (int) (DB::table('drive_stars')->max('id') ?? 0),
                'drive_units' => (int) (DB::table('drive_units')->max('id') ?? 0),
                'drive_unit_members' => (int) (DB::table('drive_unit_members')->max('id') ?? 0),
                'kpg_employee_leave_requests' => (int) (DB::table('kpg_employee_leave_requests')->max('id') ?? 0),
                'kpg_employee_histories' => (int) (DB::table('kpg_employee_histories')->max('id') ?? 0),
                'portal_notifications' => DB::table('portal_notifications')->count(),
                'existing_bmn_asset_ids' => DB::table('bmn_assets')->pluck('id')->all(),
                'existing_st_ids' => DB::table('st_assignment_letters')->pluck('id')->all(),
                'existing_dr_form_ids' => DB::table('dr_forms')->pluck('id')->all(),
                'existing_dr_response_ids' => DB::table('dr_form_responses')->pluck('id')->all(),
                'existing_upload_ids' => DB::table('drive_uploads')->pluck('id')->all(),
                'existing_location_ids' => DB::table('bmn_locations')->pluck('id')->all(),
                'unit_quotas' => DB::table('drive_units')->pluck('storage_quota_bytes', 'id')->map(static fn ($v) => (int) $v)->all(),
            ];

            $cursorTmp = $cursorsPath($runId) . '.tmp';
            file_put_contents($cursorTmp, json_encode($cursors, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
            rename($cursorTmp, $cursorsPath($runId));

            $topology = OrganizationDiscovery::discoverAndValidate();
            $prov = AccountRegistryBuilder::provision($runId, true);

            IntegrityAndCleanupService::writeManifestAtomic($runId, [
                'status' => 'running',
                'pid' => $pid,
                'profile' => 'BROWSER_E2E',
                'resources' => [
                    'user_ids' => array_values(array_column($prov['accounts'], 'user_id')),
                    'employee_ids' => array_values(array_column($prov['accounts'], 'employee_id')),
                ],
            ]);

            $fixturesDir = IntegrityAndCleanupService::runDir($runId) . DIRECTORY_SEPARATOR . 'fixtures';
            $fixtures = SyntheticFixtureFactory::createStandardSuite($runId, $fixturesDir);

            if ($with51Mb) {
                $targetBytes = 51 * 1024 * 1024; // 53,477,376 bytes exact (> 50 MiB threshold)
                $filename51 = 'paket_multipart_51mib_e2e.txt';
                $path51 = $fixturesDir . DIRECTORY_SEPARATOR . $filename51;
                $line = "BKSDA-E2E-MULTIPART-51MIB-SYNTHETIC-STREAM-0123456789ABCDEF\n"; // 60 bytes
                $block = str_repeat($line, 1024 * 16); // ~983 KiB chunk
                $fh = fopen($path51, 'wb');
                $ctx = hash_init('sha256');
                $written = 0;
                while ($written < $targetBytes) {
                    $slice = ($targetBytes - $written) >= strlen($block) ? $block : substr($block, 0, $targetBytes - $written);
                    fwrite($fh, $slice);
                    hash_update($ctx, $slice);
                    $written += strlen($slice);
                }
                fclose($fh);
                IntegrityAndCleanupService::appendPendingResource($runId, 'local_file', $path51);
                $fixtures['txt_51mb_multipart'] = [
                    'key' => 'txt_51mb_multipart',
                    'filename' => $filename51,
                    'path' => $path51,
                    'mime' => 'text/plain',
                    'size_bytes' => $written,
                    'sha256' => hash_final($ctx),
                    'category' => 'valid_multipart',
                ];
            }

            $saUser = User::findOrFail((int) $prov['accounts']['SA-01']['user_id']);
            $saToken = $saUser->createToken('e2e-stage4-sa')->plainTextToken;

            Cache::flush();
            DriveAccess::clearCache();

            $respond([
                'ok' => true,
                'run_id' => $runId,
                'topology' => $topology,
                'accounts' => $prov['accounts'],
                'credentials' => $prov['credentials'],
                'sa_token' => $saToken,
                'fixtures' => $fixtures,
            ]);
            } catch (\Throwable $e) {
                IntegrityAndCleanupService::releaseRunLock($runId);
                throw $e;
            }
        })(),

        'issue_tokens' => (function () use ($input, $requireRunUserIds, $respond): void {
            $runId = IntegrityAndCleanupService::validateRunId((string) ($input['run_id'] ?? ''));
            $userIds = array_map('intval', $input['user_ids'] ?? []);
            $requireRunUserIds($runId, $userIds);

            $tokens = [];
            foreach ($userIds as $uid) {
                $user = User::findOrFail($uid);
                $tokens[(string) $uid] = $user->createToken('e2e-stage4')->plainTextToken;
            }
            $respond(['ok' => true, 'tokens' => $tokens]);
        })(),

        'query_state' => (function () use ($input, $respond): void {
            $kind = (string) ($input['kind'] ?? '');
            $result = match ($kind) {
                'user' => User::with('employee')->find((int) ($input['user_id'] ?? 0))?->toArray(),
                'file' => DB::table('drive_files')->where('id', (int) ($input['file_id'] ?? 0))->first(),
                'files_by_name' => DB::table('drive_files')->where('name', (string) ($input['name'] ?? ''))->orderByDesc('id')->get()->all(),
                'folder' => DB::table('drive_folders')->where('id', (int) ($input['folder_id'] ?? 0))->first(),
                'folders_by_scope' => DB::table('drive_folders')
                    ->when(isset($input['unit_id']), static fn ($q) => $q->where('unit_id', (int) $input['unit_id']))
                    ->when(isset($input['folder_scope']), static fn ($q) => $q->where('folder_scope', (string) $input['folder_scope']))
                    ->whereNull('deleted_at')
                    ->orderBy('id')
                    ->get()->all(),
                'shares_for_file' => DB::table('drive_shares')->where('file_id', (int) ($input['file_id'] ?? 0))->get()->all(),
                'shares_for_folder' => DB::table('drive_shares')->where('folder_id', (int) ($input['folder_id'] ?? 0))->get()->all(),
                'unit' => DB::table('drive_units')->where('id', (int) ($input['unit_id'] ?? 0))->first(),
                'uploads_by_filename' => DB::table('drive_uploads')->where('filename', (string) ($input['filename'] ?? ''))->orderByDesc('created_at')->get()->all(),
                'audit_logs' => DB::table('audit_logs')
                    ->where('id', '>', (int) ($input['after_id'] ?? 0))
                    ->orderByDesc('id')
                    ->limit((int) ($input['limit'] ?? 30))
                    ->get()->all(),
                'leave_request' => DB::table('kpg_employee_leave_requests')->where('id', (int) ($input['id'] ?? 0))->first(),
                'assignment_letter' => DB::table('st_assignment_letters')->where('id', (string) ($input['id'] ?? ''))->first(),
                'dynamic_form' => DB::table('dr_forms')->where('id', (string) ($input['id'] ?? ''))->first(),
                'responses_for_form' => DB::table('dr_form_responses')->where('form_id', (string) ($input['form_id'] ?? ''))->get()->all(),
                'archive_for_source' => DB::table('drive_files')
                    ->where('source_module', (string) ($input['source_module'] ?? ''))
                    ->where('source_id', (string) ($input['source_id'] ?? ''))
                    ->get()->all(),
                'locations' => DB::table('bmn_locations')->orderBy('code')->get()->all(),
                default => throw new \InvalidArgumentException("Unknown query_state kind: {$kind}"),
            };
            $respond(['ok' => true, 'data' => $result]);
        })(),

        'inspect_rustfs_object' => (function () use ($input, $respond): void {
            $s3Key = (string) ($input['s3_key'] ?? '');
            $bucket = (string) config('filesystems.disks.drive.bucket');
            $endpoint = rtrim((string) config('filesystems.disks.drive.endpoint'), '/');
            $publicEndpoint = rtrim((string) config('filesystems.disks.drive_signer.endpoint', $endpoint), '/');

            $client = new S3Client([
                'version' => 'latest',
                'region' => (string) config('filesystems.disks.drive.region', 'us-east-1'),
                'endpoint' => $endpoint,
                'use_path_style_endpoint' => true,
                'http' => ['connect_timeout' => 3, 'timeout' => 15],
                'credentials' => [
                    'key' => (string) config('filesystems.disks.drive.key'),
                    'secret' => (string) config('filesystems.disks.drive.secret'),
                ],
            ]);

            $exists = $s3Key !== '' && $client->doesObjectExist($bucket, $s3Key);
            $size = null;
            $etag = null;
            $sha256 = null;
            if ($exists) {
                $head = $client->headObject(['Bucket' => $bucket, 'Key' => $s3Key]);
                $size = (int) ($head['ContentLength'] ?? 0);
                $etag = trim((string) ($head['ETag'] ?? ''), '"');
                $stream = Storage::disk('drive')->readStream($s3Key);
                if (is_resource($stream)) {
                    $ctx = hash_init('sha256');
                    while (! feof($stream)) {
                        $buf = fread($stream, 1024 * 1024);
                        if ($buf === false || $buf === '') {
                            break;
                        }
                        hash_update($ctx, $buf);
                    }
                    fclose($stream);
                    $sha256 = hash_final($ctx);
                }
            }

            $multiparts = $client->listMultipartUploads(['Bucket' => $bucket]);
            $activeUploads = is_array($multiparts['Uploads'] ?? null) ? count($multiparts['Uploads']) : 0;

            $anonStatus = null;
            if ($s3Key !== '') {
                $ch = curl_init("{$publicEndpoint}/{$bucket}/" . ltrim($s3Key, '/'));
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_NOBODY => false,
                    CURLOPT_TIMEOUT => 5,
                    CURLOPT_CONNECTTIMEOUT => 2,
                ]);
                curl_exec($ch);
                $anonStatus = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
                curl_close($ch);
            }

            $respond([
                'ok' => true,
                'exists' => $exists,
                'size_bytes' => $size,
                'etag' => $etag,
                'sha256' => $sha256,
                'active_multipart_uploads' => $activeUploads,
                'anonymous_direct_http_status' => $anonStatus,
            ]);
        })(),

        'mutate_e2e_test_state' => (function () use ($input, $requireRunUserIds, $respond): void {
            $runId = IntegrityAndCleanupService::validateRunId((string) ($input['run_id'] ?? ''));
            $op = (string) ($input['op'] ?? '');
            $result = match ($op) {
                'set_must_change_password' => (function () use ($input, $runId, $requireRunUserIds): array {
                    $uid = (int) ($input['user_id'] ?? 0);
                    $requireRunUserIds($runId, [$uid]);
                    User::whereKey($uid)->update(['must_change_password' => (bool) ($input['value'] ?? true)]);
                    return ['user_id' => $uid, 'must_change_password' => (bool) ($input['value'] ?? true)];
                })(),
                'register_pending' => (function () use ($input, $runId): array {
                    IntegrityAndCleanupService::appendPendingResource(
                        $runId,
                        (string) $input['type'],
                        $input['id'],
                        is_array($input['meta'] ?? null) ? $input['meta'] : []
                    );
                    return ['registered' => true];
                })(),
                default => throw new \InvalidArgumentException("Unknown mutate_e2e_test_state op: {$op}"),
            };
            $respond(['ok' => true, 'data' => $result]);
        })(),

        'cleanup_stage4' => (function () use ($input, $cursorsPath, $respond): void {
            $runId = IntegrityAndCleanupService::validateRunId((string) ($input['run_id'] ?? ''));
            $finalStatus = (string) ($input['final_status'] ?? 'cleaned');
            $executionStatus = isset($input['execution_status']) ? (string) $input['execution_status'] : null;
            $cursors = [];
            if (is_file($cursorsPath($runId))) {
                $decoded = json_decode((string) file_get_contents($cursorsPath($runId)), true);
                if (is_array($decoded)) {
                    $cursors = $decoded;
                }
            }

            // Restore baseline drive unit quotas + any location snapshots
            foreach (($cursors['unit_quotas'] ?? []) as $uId => $origQuota) {
                DB::table('drive_units')->where('id', (int) $uId)->update(['storage_quota_bytes' => (int) $origQuota]);
            }
            foreach (($input['restored_locations'] ?? []) as $loc) {
                if (is_array($loc) && ! empty($loc['id'])) {
                    Location::where('id', (string) $loc['id'])->update($loc['attrs'] ?? []);
                }
            }

            // Clean post-cursor local cross-module directories strictly under storage/e2e
            $existingSt = array_map('strval', $cursors['existing_st_ids'] ?? []);
            foreach (DB::table('st_assignment_letters')->pluck('id') as $stId) {
                if (! in_array((string) $stId, $existingSt, true)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 'st_assignment_letter_id', (string) $stId);
                    Storage::disk('local')->deleteDirectory("surat-tugas/{$stId}");
                    Storage::disk('public')->deleteDirectory("surat-tugas/{$stId}");
                }
            }

            $cutiCursor = (int) ($cursors['kpg_employee_leave_requests'] ?? 0);
            foreach (DB::table('kpg_employee_leave_requests')->where('id', '>', $cutiCursor)->get(['id', 'scan_surat_izin_path', 'scan_formulir_path']) as $lr) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'kpg_leave_request_id', (int) $lr->id);
                foreach (['scan_surat_izin_path', 'scan_formulir_path'] as $col) {
                    if (! empty($lr->$col)) {
                        Storage::disk('local')->delete((string) $lr->$col);
                        Storage::disk('public')->delete((string) $lr->$col);
                    }
                }
            }

            $existingForms = array_map('strval', $cursors['existing_dr_form_ids'] ?? []);
            foreach (DB::table('dr_forms')->pluck('id') as $fid) {
                if (! in_array((string) $fid, $existingForms, true)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 'dr_form_id', (string) $fid);
                }
            }
            $existingResps = array_map('strval', $cursors['existing_dr_response_ids'] ?? []);
            foreach (DB::table('dr_form_responses')->pluck('id') as $rid) {
                if (! in_array((string) $rid, $existingResps, true)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 'dr_form_response_id', (string) $rid);
                }
            }

            $existingLocs = array_map('strval', $cursors['existing_location_ids'] ?? []);
            $extraLocIds = [];
            foreach (DB::table('bmn_locations')->pluck('id') as $lid) {
                if (! in_array((string) $lid, $existingLocs, true)) {
                    $extraLocIds[] = (string) $lid;
                    IntegrityAndCleanupService::appendPendingResource($runId, 'temp_location_id', (string) $lid);
                }
            }
            if ($extraLocIds !== []) {
                DB::table('bmn_locations')->whereIn('id', $extraLocIds)->update(['parent_id' => null]);
            }

            $existingUploads = array_map('strval', $cursors['existing_upload_ids'] ?? []);
            foreach (DB::table('drive_uploads')->get(['id', 's3_key', 'staging_s3_key', 'upload_id']) as $up) {
                if (! in_array((string) $up->id, $existingUploads, true)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 'drive_upload_id', (string) $up->id);
                    if (! empty($up->s3_key)) {
                        IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', (string) $up->s3_key);
                    }
                    if (! empty($up->staging_s3_key)) {
                        IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', (string) $up->staging_s3_key);
                    }
                    $mpKey = (string) ($up->staging_s3_key ?: $up->s3_key);
                    if ($mpKey !== '' && ! empty($up->upload_id)) {
                        IntegrityAndCleanupService::appendPendingResource($runId, 's3_multipart', (string) $up->upload_id, ['s3_key' => $mpKey]);
                    }
                }
            }

            foreach (DB::table('drive_folders')->where('id', '>', (int) ($cursors['drive_folders'] ?? 0))->pluck('id') as $id) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_folder_id', (int) $id);
            }
            foreach (DB::table('drive_files')->where('id', '>', (int) ($cursors['drive_files'] ?? 0))->get(['id', 's3_key']) as $f) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_file_id', (int) $f->id);
                if (! empty($f->s3_key)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', (string) $f->s3_key);
                }
            }
            foreach (DB::table('drive_shares')->where('id', '>', (int) ($cursors['drive_shares'] ?? 0))->pluck('id') as $id) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_share_id', (int) $id);
            }
            foreach (DB::table('drive_stars')->where('id', '>', (int) ($cursors['drive_stars'] ?? 0))->pluck('id') as $id) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_star_id', (int) $id);
            }
            foreach (DB::table('drive_unit_members')->where('id', '>', (int) ($cursors['drive_unit_members'] ?? 0))->pluck('id') as $id) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_unit_member_id', (int) $id);
            }
            $existingAssets = array_map('strval', $cursors['existing_bmn_asset_ids'] ?? []);
            foreach (DB::table('bmn_assets')->pluck('id') as $aid) {
                if (! in_array((string) $aid, $existingAssets, true)) {
                    IntegrityAndCleanupService::appendPendingResource($runId, 'bmn_asset_id', (string) $aid);
                }
            }
            foreach (DB::table('audit_logs')->where('id', '>', (int) ($cursors['audit_logs'] ?? 0))->pluck('id') as $id) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'audit_log_id', (int) $id);
            }
            foreach (($input['extra_s3_keys'] ?? []) as $key) {
                IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', (string) $key);
            }
            foreach (($input['extra_local_files'] ?? []) as $lf) {
                IntegrityAndCleanupService::appendPendingResource($runId, 'local_file', (string) $lf);
            }

            if (isset($cursors['kpg_employee_histories'])) {
                DB::table('kpg_employee_histories')->where('id', '>', (int) $cursors['kpg_employee_histories'])->delete();
            }

            $manifest = IntegrityAndCleanupService::readManifest($runId);
            $userIds = array_map('intval', $manifest['resources']['user_ids'] ?? []);
            if ($userIds !== []) {
                DB::table('portal_notifications')->whereIn('user_id', $userIds)->delete();
            }

            $receipt = IntegrityAndCleanupService::cleanupRun($runId, true, $finalStatus, $executionStatus);

            if (isset($cursors['drive_units'])) {
                $extraUnits = DB::table('drive_units')->where('id', '>', (int) $cursors['drive_units'])->pluck('id')->all();
                if ($extraUnits !== []) {
                    DB::table('drive_folders')->whereIn('unit_id', $extraUnits)->update(['parent_id' => null]);
                    DB::table('drive_folders')->whereIn('unit_id', $extraUnits)->delete();
                    DB::table('drive_unit_members')->whereIn('drive_unit_id', $extraUnits)->delete();
                    DB::table('drive_units')->whereIn('id', $extraUnits)->delete();
                }
            }

            IntegrityAndCleanupService::releaseRunLock($runId);
            Cache::flush();
            DriveAccess::clearCache();

            $respond([
                'ok' => true,
                'receipt' => $receipt,
                'integrity' => IntegrityAndCleanupService::scanIntegrity(),
                'quotas' => IntegrityAndCleanupService::reconcileQuotas(),
            ]);
        })(),

        default => $respond(['ok' => false, 'error' => "Unknown stage4 action: {$action}"], 2),
    };
} catch (\Throwable $e) {
    fwrite(STDERR, $e->getMessage() . "\n" . $e->getTraceAsString() . "\n");
    exit(1);
}
