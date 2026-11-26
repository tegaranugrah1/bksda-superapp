<?php

namespace Tests\Integration\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\Stage3aEvidenceRecorder;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Stage 3A — GAP-06 (Real RustFS Presigned URLs, TTL, Tamper, Replay & Residual Window)
 * & Section 7 (Employee & Admin Lifecycle Baseline using Pre-Issued Tokens).
 */
class Stage3aPresignedUrlAndLifecycleTest extends TestCase
{
    private string $runId = '';
    private Stage3aEvidenceRecorder $recorder;
    /** @var array<int, string> */
    private array $tokens = [];
    /** @var array<string, int|null> */
    private array $restoredFolderOwners = [];
    /** @var array<int, bool> */
    private array $restoredFolderRestricted = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
    }

    #[Test]
    public function stage3a_measures_presigned_url_contract_residual_windows_and_employee_admin_lifecycles(): void
    {
        $this->runId = 'stage3a_life_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('presigned-lifecycle', $this->runId);
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        try {
            $topology = OrganizationDiscovery::discoverAndValidate();
            $prov = AccountRegistryBuilder::provision($this->runId, true);
            $this->assertCount(47, $prov['accounts']);
            foreach ($prov['credentials'] as $cred) {
                $this->recorder->registerSecrets([$cred['password']]);
            }

            IntegrityAndCleanupService::writeManifestAtomic($this->runId, [
                'status' => 'running',
                'pid' => getmypid(),
                'profile' => 'INTEGRATION_E2E',
                'resources' => [
                    'user_ids' => array_values(array_column($prov['accounts'], 'user_id')),
                    'employee_ids' => array_values(array_column($prov['accounts'], 'employee_id')),
                ],
            ]);

            $fixturesDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'fixtures';
            $fixtures = SyntheticFixtureFactory::createStandardSuite($this->runId, $fixturesDir);
            $accounts = $prov['accounts'];

            $sa01 = $accounts['SA-01'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $admSkw3 = $accounts['ADM-SKW3'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];
            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];

            // Find 2 SKW1 resorts, 1 SKW2 resort, 1 SKW3 resort
            $skw1Resorts = [];
            $skw2Resorts = [];
            foreach ($topology['resorts'] as $code => $entry) {
                if ((int) $entry['drive_unit_id'] === $skw1UnitId) {
                    $skw1Resorts[] = $code;
                } elseif ((int) $entry['drive_unit_id'] === $skw2UnitId) {
                    $skw2Resorts[] = $code;
                }
            }
            sort($skw1Resorts, SORT_NATURAL);
            sort($skw2Resorts, SORT_NATURAL);
            $r1Code = $skw1Resorts[0];
            $r2Code = $skw1Resorts[1];
            $r3Code = $skw1Resorts[2];
            $skw2RCode = $skw2Resorts[0];

            $uR1 = $this->findAccountByLocation($accounts, $r1Code);
            $uR2 = $this->findAccountByLocation($accounts, $r2Code);
            $uR3 = $this->findAccountByLocation($accounts, $r3Code);
            $uSkw1Office = $accounts['USR-SKW1-1'];
            $uSkw2Office = $accounts['USR-SKW2-1'];
            $uSkw3Office = $accounts['USR-SKW3-1'];
            $tmp01 = $accounts['TMP-01'];
            $tmp02 = $accounts['TMP-02'];
            $tmp03 = $accounts['TMP-03'];
            $tmp04 = $accounts['TMP-04'];

            $r1FolderId = (int) $topology['folders_by_code'][$r1Code]['id'];
            $r2FolderId = (int) $topology['folders_by_code'][$r2Code]['id'];
            $skw2RFolderId = (int) $topology['folders_by_code'][$skw2RCode]['id'];

            // =================================================================
            // PART A: GAP-06 — Presigned URLs, Multipart, Signature Tamper, Expiry & Residual Access Window
            // =================================================================
            $skw1General = $this->createFolderViaApi((int) $admSkw1['user_id'], 'E2E_GAP06_GENERAL', null, $skw1UnitId);
            $generalFile = $this->uploadSingleViaApi((int) $uSkw1Office['user_id'], $fixtures['pdf_valid']['path'], 'gap06-general.pdf', $skw1General['id'], $skw1UnitId);

            // A1. Internal GET URL TTL (60m = 3600s) + Replay
            $rIntUrl = $this->apiCall((int) $uSkw1Office['user_id'], 'GET', "/api/drive/files/{$generalFile['id']}/url");
            $rIntUrl->assertStatus(200);
            $intGetUrl = (string) $rIntUrl->json('url');
            $intExpires = $this->parseQueryParam($intGetUrl, 'X-Amz-Expires');
            $this->assertSame('3600', $intExpires);
            $rGet1 = Http::timeout(10)->get($intGetUrl);
            $rGet2 = Http::timeout(10)->get($intGetUrl);
            $this->assertSame(200, $rGet1->status());
            $this->assertSame(200, $rGet2->status());

            // A2. Tamper X-Amz-Signature + Explicit Past-TTL Presigned URL -> RustFS 403
            $tamperedUrl = $this->tamperSignature($intGetUrl);
            $rTamper = Http::timeout(10)->get($tamperedUrl);
            $this->assertSame(403, $rTamper->status());

            $expiredUrl = Storage::disk('drive_signer')->temporaryUrl($generalFile['s3_key'], now()->subSeconds(10));
            $rExpired = Http::timeout(10)->get($expiredUrl);
            $this->assertTrue(in_array($rExpired->status(), [400, 403], true), 'Expired URL expected 400/403 from RustFS, got ' . $rExpired->status());

            // A3. Public GET URL TTL (15m = 900s)
            $rPubCreate = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', "/api/drive/files/{$generalFile['id']}/shares", [
                'share_type' => 'public',
                'expires_in_days' => 2,
            ]);
            $rPubCreate->assertStatus(201);
            $pubId = (int) $rPubCreate->json('share.id');
            $pubTok = (string) $rPubCreate->json('share.token');
            $this->recorder->registerSecrets([$pubTok]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $pubId);

            $rPubDl = $this->postJson("/api/drive/s/{$pubTok}/download");
            $rPubDl->assertStatus(200);
            $pubGetUrl = (string) $rPubDl->json('url');
            $pubExpires = $this->parseQueryParam($pubGetUrl, 'X-Amz-Expires');
            $this->assertSame('900', $pubExpires);
            $this->assertSame(200, Http::timeout(10)->get($pubGetUrl)->status());

            // A4. Single-part PUT TTL (120m = 7200s) + Multipart UploadPart TTL (7200s) + Multipart Complete & Abort
            $rInitSingle = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'ttl-probe.txt',
                'size' => 64,
                'mime' => 'text/plain',
                'folder_id' => $skw1General['id'],
            ]);
            $rInitSingle->assertStatus(200);
            $putExpires = $this->parseQueryParam((string) $rInitSingle->json('presigned_url'), 'X-Amz-Expires');
            $this->assertSame('7200', $putExpires);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $rInitSingle->json('upload_id'));
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $rInitSingle->json('s3_key'));
            $this->apiCall((int) $uSkw1Office['user_id'], 'POST', '/api/drive/upload/' . $rInitSingle->json('upload_id') . '/abort')->assertStatus(200);

            $mpBytes = SyntheticFixtureFactory::makeDeterministicBuffer(65536, $this->runId . ':mp1');
            $rInitMp = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'multipart-contract.bin',
                'size' => strlen($mpBytes),
                'mime' => 'application/octet-stream',
                'folder_id' => $skw1General['id'],
                'is_multipart' => true,
            ]);
            $rInitMp->assertStatus(200);
            $this->assertTrue((bool) $rInitMp->json('is_multipart'));
            $mpUpId = (string) $rInitMp->json('upload_id');
            $mpS3Key = (string) $rInitMp->json('s3_key');
            $mpPartUrl = (string) $rInitMp->json('parts.0.url');
            $this->assertSame('7200', $this->parseQueryParam($mpPartUrl, 'X-Amz-Expires'));
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $mpUpId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $mpS3Key);

            $rMpPut = Http::withBody($mpBytes, 'application/octet-stream')->timeout(10)->put($mpPartUrl);
            $this->assertTrue($rMpPut->successful());
            $mpEtag = $rMpPut->header('ETag');
            $this->assertNotEmpty($mpEtag);
            $rMpDone = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => $mpUpId,
                'parts' => [['PartNumber' => 1, 'ETag' => $mpEtag]],
            ]);
            $rMpDone->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $rMpDone->json('file.id'));

            // Multipart Abort test leaves 0 incomplete multipart uploads
            $rInitMpAbort = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'multipart-abort.bin',
                'size' => 65536,
                'mime' => 'application/octet-stream',
                'folder_id' => $skw1General['id'],
                'is_multipart' => true,
            ]);
            $rInitMpAbort->assertStatus(200);
            $mpAbortId = (string) $rInitMpAbort->json('upload_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $mpAbortId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $rInitMpAbort->json('s3_key'));
            $this->assertTrue(Http::withBody($mpBytes, 'application/octet-stream')->put((string) $rInitMpAbort->json('parts.0.url'))->successful());
            $this->apiCall((int) $uSkw1Office['user_id'], 'POST', "/api/drive/upload/{$mpAbortId}/abort")->assertStatus(200);

            // A5. ZIP Signed Token (15m) + tamper -> 403
            $rZipTok = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', "/api/drive/folders/{$skw1General['id']}/zip-token");
            $rZipTok->assertStatus(200);
            $this->assertSame(15, $rZipTok->json('expires_in_minutes'));
            $zipPath = $this->extractPathAndQuery((string) $rZipTok->json('download_url'));
            $this->assertSame(200, $this->get($zipPath)->getStatusCode());
            $tamperedZipPath = preg_replace('/signature=([a-f0-9]+)/i', 'signature=' . str_repeat('0', 64), $zipPath);
            $this->get($tamperedZipPath)->assertStatus(403);

            $this->recorder->record([
                'tc_id' => 'TC-GAP06-URL-CONTRACT-TTL-TAMPER-REPLAY',
                'req_ref' => 'Sec 6 GAP-06 Presigned URL Contract',
                'gap_ref' => 'GAP-06',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => $uSkw1Office['code'],
                'target' => 'Internal GET, Public GET, Single PUT, Multipart UploadPart, ZIP Signed URL',
                'method' => 'GET/POST/PUT',
                'endpoint' => '/api/drive/* + RustFS :9012',
                'http_status' => 200,
                'response_excerpt' => [
                    'internal_get_ttl_sec' => $intExpires,
                    'public_get_ttl_sec' => $pubExpires,
                    'upload_put_ttl_sec' => $putExpires,
                    'zip_ttl_min' => 15,
                    'replay_get_statuses' => [$rGet1->status(), $rGet2->status()],
                    'tamper_s3_status' => $rTamper->status(),
                    'expired_s3_status' => $rExpired->status(),
                    'tamper_zip_status' => 403,
                ],
                'expected_to_be' => 'Internal GET TTL significantly reduced (e.g., 5m preview / 1-2m download); replay/tamper/expired fail closed',
                'actual_as_is' => "Internal GET TTL={$intExpires}s (60m), Upload PUT/Part TTL={$putExpires}s (120m), Public GET TTL={$pubExpires}s (15m); S3 tamper & past-TTL return 403; replay succeeds 200",
                'source_refs' => ['DriveController.php:696,741,787,1068,1125', 'DriveShareController.php:297'],
                'severity' => 'Medium',
            ]);

            // A6. Residual Access Window on Real RustFS:
            // (i) Explicit share revoke (file & folder) -> API 403, ZIP 403, pre-issued RustFS GET 200
            Cache::flush();
            $rExpShare = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', "/api/drive/files/{$generalFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => $uSkw2Office['user_id'],
                'role' => 'viewer',
            ]);
            $rExpShare->assertStatus(201);
            $expShareId = (int) $rExpShare->json('share.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $expShareId);

            $rExpFolderShare = $this->apiCall((int) $uSkw1Office['user_id'], 'POST', "/api/drive/folders/{$skw1General['id']}/shares", [
                'target_type' => 'user',
                'target_id' => $uSkw2Office['user_id'],
                'role' => 'viewer',
            ]);
            $rExpFolderShare->assertStatus(201);
            $expFolderShareId = (int) $rExpFolderShare->json('share.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $expFolderShareId);

            $rPreShareGet = $this->apiCall((int) $uSkw2Office['user_id'], 'GET', "/api/drive/files/{$generalFile['id']}/url");
            $rPreShareGet->assertStatus(200);
            $preShareS3Url = (string) $rPreShareGet->json('url');
            $rPreShareZip = $this->apiCall((int) $uSkw2Office['user_id'], 'POST', "/api/drive/folders/{$skw1General['id']}/zip-token");
            $rPreShareZip->assertStatus(200);
            $preShareZipPath = $this->extractPathAndQuery((string) $rPreShareZip->json('download_url'));

            $this->apiCall((int) $uSkw1Office['user_id'], 'DELETE', "/api/drive/shares/{$expShareId}")->assertStatus(200);
            $this->apiCall((int) $uSkw1Office['user_id'], 'DELETE', "/api/drive/shares/{$expFolderShareId}")->assertStatus(200);
            $afterRevokeApi = $this->apiCall((int) $uSkw2Office['user_id'], 'GET', "/api/drive/files/{$generalFile['id']}/url")->status();
            $afterRevokeZip = $this->get($preShareZipPath)->getStatusCode();
            $afterRevokeS3 = Http::timeout(10)->get($preShareS3Url)->status();
            $this->assertSame(403, $afterRevokeApi);
            $this->assertSame(403, $afterRevokeZip);
            $this->assertSame(200, $afterRevokeS3);

            // (ii) Folder restricted toggle -> check resolveActivePublicShare & pre-issued public S3 URL
            $this->restoredFolderRestricted[$skw1General['id']] = (bool) DriveFolder::whereKey($skw1General['id'])->value('is_restricted');
            DriveFolder::whereKey($skw1General['id'])->update(['is_restricted' => true]);
            $afterRestrictPubApi = $this->getJson("/api/drive/s/{$pubTok}")->status();
            $afterRestrictS3 = Http::timeout(10)->get($pubGetUrl)->status();
            DriveFolder::whereKey($skw1General['id'])->update(['is_restricted' => $this->restoredFolderRestricted[$skw1General['id']]]);
            unset($this->restoredFolderRestricted[$skw1General['id']]);

            // (iii) Cross-office mutation + In-flight PUT TOCTOU check + Employee deactivation residual window
            $preMutateUrl = (string) $this->apiCall((int) $uR1['user_id'], 'GET', "/api/drive/files/{$generalFile['id']}/url")->json('url');
            $preInFlightInit = $this->apiCall((int) $uR1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'toctou-after-mutate.txt',
                'size' => 12,
                'mime' => 'text/plain',
                'folder_id' => $skw1General['id'],
            ]);
            $preInFlightInit->assertStatus(200);
            $toctouId = (string) $preInFlightInit->json('upload_id');
            $toctouKey = (string) $preInFlightInit->json('s3_key');
            $toctouPutUrl = (string) $preInFlightInit->json('presigned_url');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $toctouId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $toctouKey);

            // Mutate $uR1 from SKW1 to SKW2
            $this->mutateEmployee((int) $sa01['user_id'], (int) $uR1['employee_id'], $topology['locations_by_code'][$skw2RCode]['id']);
            $afterMutateApi = $this->apiCall((int) $uR1['user_id'], 'GET', "/api/drive/files/{$generalFile['id']}/url")->status();
            $afterMutateS3 = Http::timeout(10)->get($preMutateUrl)->status();
            $this->assertSame(403, $afterMutateApi);
            $this->assertSame(200, $afterMutateS3);

            // Put bytes directly to RustFS using pre-issued PUT URL AFTER write revoke -> complete rejects 403 & deletes S3 object!
            $rPutAfterRevoke = Http::withBody('hello-toctou', 'text/plain')->timeout(10)->put($toctouPutUrl);
            $this->assertTrue($rPutAfterRevoke->successful());
            $rCompleteToctou = $this->apiCall((int) $uR1['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $toctouId]);
            $rCompleteToctou->assertStatus(403);
            $this->assertFalse(Storage::disk('drive')->exists($toctouKey));

            // Pre-issue personal & public URL for TMP-02 BEFORE deactivating TMP-02
            $tmp02File = $this->uploadSingleViaApi((int) $tmp02['user_id'], $fixtures['txt_valid']['path'], 'tmp02-secret.txt', null, null);
            $tmp02PreUrl = (string) $this->apiCall((int) $tmp02['user_id'], 'GET', "/api/drive/files/{$tmp02File['id']}/url")->json('url');
            $tmp02PreBearer = $this->tokenFor((int) $tmp02['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$tmp02['employee_id']}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'diberhentikan',
                'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            $afterDeactBearerApi = $this->apiCallWithToken($tmp02PreBearer, 'GET', '/api/drive?space=my')->status();
            $afterDeactS3 = Http::timeout(10)->get($tmp02PreUrl)->status();
            $this->assertTrue(in_array($afterDeactBearerApi, [401, 403], true));
            $this->assertSame(200, $afterDeactS3);

            $this->recorder->record([
                'tc_id' => 'TC-GAP06-RESIDUAL-ACCESS-WINDOWS',
                'req_ref' => 'Sec 6 GAP-06 Residual Window After Revoke/Mutation/Deactivation/Restrict',
                'gap_ref' => 'GAP-06',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => 'Pre-authorized actor / S3 bearer URL holder',
                'target' => 'Real RustFS presigned GET/PUT + Laravel ZIP vs state revocation',
                'method' => 'GET/PUT/POST',
                'endpoint' => 'RustFS :9012 + /api/drive/*',
                'http_status' => 200,
                'response_excerpt' => [
                    'after_share_revoke' => ['api' => $afterRevokeApi, 'zip' => $afterRevokeZip, 'rustfs_get' => $afterRevokeS3],
                    'after_folder_restricted' => ['public_info' => $afterRestrictPubApi, 'rustfs_pub_get' => $afterRestrictS3],
                    'after_cross_office_mutate' => ['api' => $afterMutateApi, 'rustfs_get' => $afterMutateS3],
                    'inflight_put_after_revoke' => ['rustfs_put' => $rPutAfterRevoke->status(), 'complete_api' => $rCompleteToctou->status(), 's3_exists_after_complete' => false],
                    'after_deactivation' => ['bearer_api' => $afterDeactBearerApi, 'rustfs_get' => $afterDeactS3],
                ],
                'expected_to_be' => 'Laravel endpoints revoke immediately (401/403/404); RustFS residual window capped via shorter TTL (e.g. 5m/120s) + proxy option if strict revoke required',
                'actual_as_is' => 'Pre-issued RustFS presigned GET URLs remain HTTP 200 until full TTL expiry (up to 60m) after share revoke, mutation, deactivation, or restrict toggle; TOCTOU complete rejects 403 and deletes uploaded S3 object',
                'source_refs' => ['DriveController.php:866,1068', 'DriveShareController.php:297,329'],
                'severity' => 'Medium',
            ]);

            // =================================================================
            // PART B: Section 7 — Employee & Admin Lifecycle Matrix with Pre-Issued Tokens
            // =================================================================
            Cache::flush();

            // B1. Intra-office resort-to-resort mutation (uR2: R2 -> R3 inside SKW1)
            $uR2PreTok = $this->tokenFor((int) $uR2['user_id']);
            $this->apiCallWithToken($uR2PreTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r2FolderId}")->assertStatus(200);
            $r3FolderId = (int) $topology['folders_by_code'][$r3Code]['id'];
            $this->mutateEmployee((int) $sa01['user_id'], (int) $uR2['employee_id'], $topology['locations_by_code'][$r3Code]['id']);
            $rR2OldAfter = $this->apiCallWithToken($uR2PreTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r2FolderId}")->status();
            $rR2NewAfter = $this->apiCallWithToken($uR2PreTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r3FolderId}")->status();
            $this->assertSame(403, $rR2OldAfter);
            $this->assertSame(200, $rR2NewAfter);

            // B2. Office-to-resort (USR-SKW1-1 -> R1) & Resort-to-office (uR3 -> SKW1 Office)
            $offToResTok = $this->tokenFor((int) $uSkw1Office['user_id']);
            $this->assertSame(403, $this->apiCallWithToken($offToResTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r1FolderId}")->status());
            $this->mutateEmployee((int) $sa01['user_id'], (int) $uSkw1Office['employee_id'], $topology['locations_by_code'][$r1Code]['id']);
            $this->assertSame(200, $this->apiCallWithToken($offToResTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r1FolderId}")->status());

            $resToOffTok = $this->tokenFor((int) $uR3['user_id']);
            $this->assertSame(200, $this->apiCallWithToken($resToOffTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r3FolderId}")->status());
            $this->mutateEmployee((int) $sa01['user_id'], (int) $uR3['employee_id'], $topology['locations_by_code']['skw-1-berau']['id']);
            $this->assertSame(403, $this->apiCallWithToken($resToOffTok, 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$r3FolderId}")->status());

            // B3. Unit Manager mutation (ADM-SKW2 moved SKW2 -> SKW3) & Manager Resort mutation
            $admSkw2Tok = $this->tokenFor((int) $admSkw2['user_id']);
            $this->assertSame(1, DB::table('drive_unit_members')->where('user_id', $admSkw2['user_id'])->where('drive_unit_id', $skw2UnitId)->where('role', 'manager')->count());
            $this->mutateEmployee((int) $sa01['user_id'], (int) $admSkw2['employee_id'], $topology['locations_by_code']['skw-3-balikpapan']['id']);
            $admSkw2OldAccess = $this->apiCallWithToken($admSkw2Tok, 'GET', "/api/drive?space={$skw2UnitId}")->status();
            $admSkw2NewList = $this->apiCallWithToken($admSkw2Tok, 'GET', "/api/drive?space={$skw3UnitId}");
            $this->assertSame(403, $admSkw2OldAccess);
            $this->assertSame(200, $admSkw2NewList->status());
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $admSkw2['user_id'])->where('drive_unit_id', $skw2UnitId)->count());
            $this->assertSame('editor', $admSkw2NewList->json('unit.role'));

            // Manager Resort mutation: assign USR-R02-B (currently placed at r2Code) as manager of $r2FolderId, then mutate cross-office -> verify share & ownership revoked
            $uR2Alt = null;
            foreach ($accounts as $acc) {
                if (($acc['location_code'] ?? '') === $r2Code && (int) $acc['user_id'] !== (int) $uR2['user_id']) {
                    $uR2Alt = $acc;
                    break;
                }
            }
            $this->assertNotNull($uR2Alt);
            $r2OrigOwner = (int) DB::table('drive_folders')->where('id', $r2FolderId)->value('user_id');
            $this->restoredFolderOwners[(string) $r2FolderId] = $r2OrigOwner;
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/folders/{$r2FolderId}/assign-manager", ['user_id' => $uR2Alt['user_id']])->assertStatus(200);
            $this->mutateEmployee((int) $sa01['user_id'], (int) $uR2Alt['employee_id'], $topology['locations_by_code'][$skw2RCode]['id']);
            $this->assertSame(0, DriveShare::where('folder_id', $r2FolderId)->where('user_id', $uR2Alt['user_id'])->count());
            $this->assertNotSame((int) $uR2Alt['user_id'], (int) DB::table('drive_folders')->where('id', $r2FolderId)->value('user_id'));

            // B4. Promotion, Demotion & Last Admin Loss / Recovery using pre-issued Bearer Token
            Cache::flush();
            $promoTarget = $uSkw3Office;
            $promoPreTok = $this->tokenFor((int) $promoTarget['user_id']);
            $this->assertSame(403, $this->apiCallWithToken($promoPreTok, 'GET', "/api/drive?space={$skw1UnitId}")->status());

            // Promote to Drive Admin
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$promoTarget['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
            ])->assertStatus(200);
            $this->assertSame(200, $this->apiCallWithToken($promoPreTok, 'GET', "/api/drive?space={$skw1UnitId}")->status());

            // Verify SA-01 self-demotion is blocked 403
            $rSelfDemote = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$sa01['employee_id']}/access", [
                'role' => 'pegawai',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ]);
            $rSelfDemote->assertStatus(403);

            // Demote sole non-super Drive Admin back to 'user' -> succeeds (no last-drive-admin floor) and pre-issued token loses access immediately!
            $rDemote = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$promoTarget['employee_id']}/access", [
                'role' => 'pegawai',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ]);
            $rDemote->assertStatus(200);
            $this->assertSame(403, $this->apiCallWithToken($promoPreTok, 'GET', "/api/drive?space={$skw1UnitId}")->status());

            // B5. Retirement, Scheduled TMT Lifecycle Command, IAM Deactivation, Soft Delete, Force Delete Guard, Handover & Reactivation
            Cache::flush();
            // TMP-03 retired with personal Drive file -> forceDelete blocked 422 -> inactive-owners lists TMP-03 -> handoverPersonalDrive -> reactivate
            $tmp03File = $this->uploadSingleViaApi((int) $tmp03['user_id'], $fixtures['pdf_valid']['path'], 'arsip-pensiun.pdf', null, null);
            $tmp03PreTok = $this->tokenFor((int) $tmp03['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$tmp03['employee_id']}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            $this->assertSame(401, $this->apiCallWithToken($tmp03PreTok, 'GET', '/api/drive?space=my')->status()); // tokens revoked

            // Force delete blocked 422 due to inactive_reason='pensiun'
            $rForceBlocked = $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/kepegawaian/employees/{$tmp03['employee_id']}/force");
            $rForceBlocked->assertStatus(422);

            // List inactive owners & handover TMP-03 files into Balai unit under ADM-BALAI
            $rInactiveOwners = $this->apiCall((int) $sa01['user_id'], 'GET', '/api/drive/admin/inactive-owners');
            $rInactiveOwners->assertStatus(200);
            $ownerIds = array_column((array) $rInactiveOwners->json('data'), 'id');
            $this->assertContains((int) $tmp03['user_id'], $ownerIds);

            $rHandover = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => $tmp03['user_id'],
                'to_user_id' => $admBalaiId = $accounts['ADM-BALAI']['user_id'],
                'destination_unit_id' => $balaiUnitId,
            ]);
            $rHandover->assertStatus(200);
            if ($afId = $rHandover->json('archive_folder.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $afId);
            }
            $this->assertSame((int) $balaiUnitId, (int) DriveFile::whereKey($tmp03File['id'])->value('unit_id'));
            $this->assertSame((int) $admBalaiId, (int) DriveFile::whereKey($tmp03File['id'])->value('user_id'));

            // Reactivate TMP-03 employee -> employee is_active becomes true, User stays inactive!
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$tmp03['employee_id']}/lifecycle", [
                'action' => 'reactivate',
                'notes' => 'Diaktifkan kembali untuk uji Stage 3A',
            ])->assertStatus(200);
            $this->assertTrue((bool) Employee::findOrFail($tmp03['employee_id'])->is_active);
            $this->assertFalse((bool) User::findOrFail($tmp03['user_id'])->is_active);

            // Scheduled TMT lifecycle: schedule future then set TMT=today -> Artisan employee:apply-lifecycle
            $tmp04PreTok = $this->tokenFor((int) $tmp04['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$tmp04['employee_id']}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'mutasi',
                'inactive_effective_date' => now()->addDays(5)->toDateString(),
            ])->assertStatus(200);
            $this->assertTrue((bool) Employee::findOrFail($tmp04['employee_id'])->is_active);
            DB::table('kpg_employees')->where('id', $tmp04['employee_id'])->update(['inactive_effective_date' => now()->toDateString()]);
            Artisan::call('employee:apply-lifecycle');
            $this->assertFalse((bool) Employee::findOrFail($tmp04['employee_id'])->is_active);
            $this->assertFalse((bool) User::findOrFail($tmp04['user_id'])->is_active);
            $this->assertSame(401, $this->apiCallWithToken($tmp04PreTok, 'GET', '/api/drive?space=my')->status());

            // IAM deactivation (TMP-01) + soft delete + restore + fresh zero-history employee force delete (200)
            $tmp01Tok = $this->tokenFor((int) $tmp01['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$tmp01['employee_id']}/access", [
                'role' => 'pegawai',
                'is_active' => false,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);
            $this->assertSame(401, $this->apiCallWithToken($tmp01Tok, 'GET', '/api/drive?space=my')->status());
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/kepegawaian/employees/{$tmp01['employee_id']}")->assertStatus(200);
            $this->assertNotNull(Employee::withTrashed()->findOrFail($tmp01['employee_id'])->deleted_at);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$tmp01['employee_id']}/restore")->assertStatus(200);

            $freshNip = 'E2E_FRESH_FD_' . strtoupper(bin2hex(random_bytes(3)));
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_nip', $freshNip);
            $freshEmp = Employee::create([
                'nip' => $freshNip,
                'nama_lengkap' => 'Zero History Force Delete Target',
                'location_id' => $topology['locations_by_code']['skw-1-berau']['id'],
                'satuan_kerja' => $topology['locations_by_code']['skw-1-berau']['unit_kerja'],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $freshEmp->id);
            $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/kepegawaian/employees/{$freshEmp->id}/force")->assertStatus(200);

            $this->recorder->record([
                'tc_id' => 'TC-LIFECYCLE-FULL-MATRIX-SECTION7',
                'req_ref' => 'Sec 7 Employee & Admin Lifecycle Baseline',
                'gap_ref' => 'GAP-01 / GAP-02',
                'as_is_status' => 'PASS',
                'to_be_status' => 'REQUIREMENT_GAP',
                'actor' => 'SA-01 + Lifecycle Actors (Pre-Issued Tokens)',
                'target' => 'Intra/Cross-Office Mutations, Admin/Manager Mutation, Promote/Demote/LastAdmin, Deactivate, Pensiun, TMT, Soft/ForceDelete, Handover, Reactivate',
                'method' => 'MULTI',
                'endpoint' => '/api/kepegawaian/employees/* & /api/drive/admin/*',
                'http_status' => 200,
                'response_excerpt' => [
                    'intra_office_old_403_new_200' => [$rR2OldAfter, $rR2NewAfter],
                    'unit_manager_mutated_old_403_old_members_0_new_role' => [$admSkw2OldAccess, $admSkw2NewList->json('unit.role')],
                    'self_demote_status' => $rSelfDemote->status(),
                    'demote_sole_drive_admin_status' => $rDemote->status(),
                    'force_delete_pensiun_guard' => $rForceBlocked->status(),
                    'handover_dest_unit_id' => (int) DriveFile::whereKey($tmp03File['id'])->value('unit_id'),
                    'tmt_scheduler_emp_active' => false,
                    'reactivate_user_stays_inactive' => true,
                    'fresh_force_delete_status' => 200,
                ],
                'expected_to_be' => 'Office-scoped handover & admin lifecycle; last Admin Kantor protection per office + break-glass rules',
                'actual_as_is' => 'Mutations revoke old shares/unit_members cleanly; handover & inactive-owners restricted to global isDriveAdmin (office admin blocked); sole Drive Admin demotion permitted with no last-admin floor',
                'source_refs' => ['DriveAccess.php:470-628', 'EmployeeController.php:467-617,802-884', 'ApplyEmployeeLifecycleCommand.php:27-88', 'DriveController.php:1636-1805'],
                'severity' => 'Medium',
            ]);

            $evidencePath = $this->recorder->flush([
                'topology_summary' => $topology['summary'],
            ]);
            $this->assertFileExists($evidencePath);
        } finally {
            $sysOwnerId = (int) (DB::table('users')->where('username', 'e2e_system_owner')->value('id') ?: 0);
            foreach ($this->restoredFolderOwners as $fid => $origOwner) {
                if ($sysOwnerId > 0) {
                    DB::table('drive_folders')->where('id', (int) $fid)->update(['user_id' => $origOwner ?: $sysOwnerId]);
                }
            }
            foreach ($this->restoredFolderRestricted as $fid => $wasRestricted) {
                DB::table('drive_folders')->where('id', (int) $fid)->update(['is_restricted' => $wasRestricted]);
            }
            if ($this->runId !== '') {
                @IntegrityAndCleanupService::cleanupRun($this->runId, true);
                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $this->assertTrue($integrity['clean'], 'Scan integritas menemukan sisa orphan: ' . json_encode($integrity));
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($quotas['consistent'], 'Quota tidak konsisten: ' . json_encode($quotas));
    }

    private function mutateEmployee(int $actorUserId, int $employeeId, string $newLocationId): void
    {
        $emp = Employee::findOrFail($employeeId);
        $this->apiCall($actorUserId, 'PUT', "/api/kepegawaian/employees/{$employeeId}", [
            'nip' => $emp->nip,
            'nama_lengkap' => $emp->nama_lengkap,
            'location_id' => $newLocationId,
        ])->assertStatus(200);
    }

    private function findAccountByLocation(array $accounts, string $locationCode): array
    {
        foreach ($accounts as $acc) {
            if (($acc['location_code'] ?? '') === $locationCode) {
                return $acc;
            }
        }
        throw new \RuntimeException("Account for location {$locationCode} not found");
    }

    private function tokenFor(int $userId): string
    {
        if (! isset($this->tokens[$userId])) {
            $user = User::findOrFail($userId);
            $tok = $user->createToken('e2e-stage3a-life')->plainTextToken;
            $this->tokens[$userId] = $tok;
            $this->recorder->registerSecrets([$tok]);
        }

        return $this->tokens[$userId];
    }

    private function apiCall(int $userId, string $method, string $uri, array $data = []): TestResponse
    {
        return $this->apiCallWithToken($this->tokenFor($userId), $method, $uri, $data);
    }

    private function apiCallWithToken(string $token, string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($token)->json($method, $uri, $data);
    }

    /**
     * @return array<string, mixed>
     */
    private function createFolderViaApi(int $userId, string $name, ?int $parentId, ?int $unitId): array
    {
        $payload = ['name' => $name];
        if ($parentId !== null) {
            $payload['parent_id'] = $parentId;
        }
        if ($unitId !== null) {
            $payload['unit_id'] = $unitId;
        }
        $res = $this->apiCall($userId, 'POST', '/api/drive/folders', $payload);
        $res->assertStatus(201);
        $folder = (array) $res->json('folder');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $folder['id']);

        return $folder;
    }

    /**
     * @return array<string, mixed>
     */
    private function uploadSingleViaApi(int $userId, string $localPath, string $name, ?int $folderId, ?int $unitId): array
    {
        $bytes = (string) file_get_contents($localPath);
        $mime = str_ends_with($name, '.pdf') ? 'application/pdf' : 'text/plain';
        $init = $this->apiCall($userId, 'POST', '/api/drive/upload/init', [
            'name' => $name,
            'size' => strlen($bytes),
            'mime' => $mime,
            'folder_id' => $folderId,
            'unit_id' => $unitId,
        ]);
        $init->assertStatus(200);
        $uploadId = (string) $init->json('upload_id');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $init->json('s3_key'));

        $this->assertTrue(Http::withBody($bytes, $mime)->timeout(10)->put((string) $init->json('presigned_url'))->successful());

        $done = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', ['upload_id' => $uploadId]);
        $done->assertStatus(201);
        $file = (array) $done->json('file');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $file['id']);

        return $file;
    }

    private function parseQueryParam(string $url, string $key): string
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $q);

        return (string) ($q[$key] ?? '');
    }

    private function tamperSignature(string $url): string
    {
        return (string) preg_replace_callback('/(X-Amz-Signature=)([0-9a-f]+)/i', static function (array $m): string {
            $hex = $m[2];
            $flipped = (strtolower(substr($hex, -1)) === '0' ? '1' : '0');

            return $m[1] . substr($hex, 0, -1) . $flipped;
        }, $url);
    }

    private function extractPathAndQuery(string $url): string
    {
        return (string) parse_url($url, PHP_URL_PATH) . '?' . (string) parse_url($url, PHP_URL_QUERY);
    }
}
