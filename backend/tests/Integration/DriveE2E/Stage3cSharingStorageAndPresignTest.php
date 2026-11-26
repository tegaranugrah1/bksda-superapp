<?php

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\TestCase;

/**
 * Stage 3C Suite 4:
 * Sharing (Folder Internal-Only + FILE-Only Public Link Policy + Lifecycle)
 * & Real RustFS :9012 Storage Acceptance (5 TTLs, Multipart Put/Complete/Abort, Over-Quota/409,
 * In-Flight Abort, Post-Finalization Staging Tamper Defense, Range 206, ZIP Revalidation, Empirical Residual URL Audit).
 */
class Stage3cSharingStorageAndPresignTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var array<int, int> */
    private array $restoredUnitQuotas = [];
    /** @var array<string, array<string, mixed>> */
    private array $restoredLocationSnapshots = [];
    /** @var list<string> */
    private array $tempStagingKeysToDelete = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage3c_sharing_file_only_public_links_and_real_rustfs_presigned_acceptance(): void
    {
        $ctx = $this->beginStage3cSuite('sharing-storage-presign');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];

        try {
            $sa01 = $accounts['SA-01'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw2 = $accounts['USR-SKW2-1'];
            $uNonaktif = $accounts['TMP-03'];
            $uRotator = $accounts['TMP-06'];

            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $skw1RestrFolderId = (int) $topology['folders_by_code']['resor_01']['id'];
            $skw2LocId = (string) $topology['offices']['skw-2-tenggarong']['id'];
            $skw1LocId = (string) $topology['offices']['skw-1-berau']['id'];

            // -----------------------------------------------------------------
            // 1. Policy Link Publik: Folder Internal-Only, File Public Only, Lifecycle & Non-Escalation
            // -----------------------------------------------------------------
            $skw1GenDir = $this->createFolderViaApi((int) $admSkw1['user_id'], "E2E_3C_PUB_{$this->runId}", null, $skw1UnitId);
            $skw1SiblingDir = $this->createFolderViaApi((int) $admSkw1['user_id'], "E2E_3C_SIBLING_{$this->runId}", null, $skw1UnitId);

            // Folder sharing: public ditolak (422), internal user/unit viewer/editor diterima (201)
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1GenDir['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(422);
            $this->assertFalse(DriveShare::where('share_type', 'public')->whereNotNull('folder_id')->exists());

            // Share folder general ke uSkw2 sebagai editor lintas kantor -> dapat upload di folder terbagikan, namun DILARANG akses sibling/admin SKW I
            $crossShare = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1GenDir['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => (int) $uSkw2['user_id'],
                'role' => 'editor',
            ])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $crossShare->json('share.id'));

            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive?space={$skw1UnitId}&folder_id={$skw1SiblingDir['id']}")->assertStatus(403);
            $this->apiCall((int) $uSkw2['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", ['storage_quota_bytes' => 104857600])->assertStatus(403);

            // Unit target share (seluruh SKW II viewer)
            $unitShare = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1GenDir['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'unit',
                'target_id' => $skw2UnitId,
                'role' => 'viewer',
            ])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $unitShare->json('share.id'));

            // File public sharing matrix: personal (201), general org (201), restricted org (SA/Admin 201, User/Other-Admin 403), locked archive (403), trashed (404/403)
            $persDir = $this->createFolderViaApi((int) $uSkw1['user_id'], "E2E_3C_PERS_PUB_{$this->runId}", null, null);
            $persFile = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'pers-pub.txt', $persDir['id'], null);
            $persPub = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$persFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $persPub->json('share.id'));

            $genFile = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['pdf_valid']['path'], 'gen-pub.pdf', $skw1GenDir['id'], $skw1UnitId);
            $genPub = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$genFile['id']}/shares", [
                'share_type' => 'public',
                'password' => 'Stage3c#Pass123',
                'expires_in_days' => 2,
            ])->assertStatus(201);
            $genShareId = (int) $genPub->json('share.id');
            $genToken = (string) $genPub->json('share.token');
            $this->recorder->registerSecrets([$genToken]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $genShareId);

            // Wrong password -> 401; right password -> 200 + URL; expired -> 404
            $this->anonApiCall('POST', "/api/drive/s/{$genToken}/download", ['password' => 'WrongPass99'])->assertStatus(401);
            $okPubDl = $this->anonApiCall('POST', "/api/drive/s/{$genToken}/download", ['password' => 'Stage3c#Pass123'])->assertStatus(200);
            $this->recorder->registerSecrets([(string) $okPubDl->json('url')]);
            $this->assertSame(120, $this->extractAmzExpires((string) $okPubDl->json('url')));

            DriveShare::whereKey($genShareId)->update(['expires_at' => now()->subMinute()]);
            $this->anonApiCall('GET', "/api/drive/s/{$genToken}")->assertStatus(404);
            DriveShare::whereKey($genShareId)->update(['expires_at' => now()->addDays(2)]);

            // Ancestor toggled restricted -> existing public link becomes invalid (404), then revert restricted
            DriveFolder::whereKey($skw1GenDir['id'])->update(['is_restricted' => true]);
            DriveAccess::clearCache();
            $this->anonApiCall('GET', "/api/drive/s/{$genToken}")->assertStatus(404);
            DriveFolder::whereKey($skw1GenDir['id'])->update(['is_restricted' => false]);
            DriveAccess::clearCache();
            $this->anonApiCall('GET', "/api/drive/s/{$genToken}")->assertStatus(200);

            // Restricted org folder file: User (termasuk penghuni resor_01) & Cross-Office Admin -> 403; Owning Admin Kantor & SA -> 201
            $uResor01 = $this->findAccountByLocation($accounts, 'resor_01');
            $restrFile = $this->uploadRealFileViaApi((int) $uResor01['user_id'], $fixtures['txt_valid']['path'], 'restr-pub.txt', $skw1RestrFolderId, $skw1UnitId);
            $this->apiCall((int) $uResor01['user_id'], 'POST', "/api/drive/files/{$restrFile['id']}/shares", ['share_type' => 'public'])->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$restrFile['id']}/shares", ['share_type' => 'public'])->assertStatus(403);
            $this->apiCall((int) $admSkw2['user_id'], 'POST', "/api/drive/files/{$restrFile['id']}/shares", ['share_type' => 'public'])->assertStatus(403);
            $admRestrPub = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$restrFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $admRestrPub->json('share.id'));
            $saRestrPub = $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/files/{$restrFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $saRestrPub->json('share.id'));

            // Locked archive -> 403
            Storage::disk('local')->put("cuti_scans/surat_izin/3c-pub-lock-{$this->runId}.pdf", "%PDF-1.4\n%3C PubLock\n");
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', "cuti_scans/surat_izin/3c-pub-lock-{$this->runId}.pdf");
            $lr = EmployeeLeaveRequest::create([
                'employee_id' => $uSkw1['employee_id'],
                'nomor_pengajuan' => '3C-LOCK-' . random_int(100, 999),
                'tanggal_pengajuan' => date('Y-m-d'),
                'jenis_cuti' => 'Cuti Sakit',
                'alasan_cuti' => 'Lock Share Guard',
                'jumlah_hari' => 1,
                'tanggal_mulai' => date('Y-m-d'),
                'tanggal_selesai' => date('Y-m-d'),
                'alamat_menjalankan_cuti' => 'Berau',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => "cuti_scans/surat_izin/3c-pub-lock-{$this->runId}.pdf",
                'scan_surat_izin_nama' => 'LOCK.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $lr->id);
            ArchiveOfficialDocument::dispatchSync('cuti', $lr->id, 'local', "cuti_scans/surat_izin/3c-pub-lock-{$this->runId}.pdf", 'LOCK.pdf', $skw1UnitId, (int) $admSkw1['user_id'], true);
            $lockedFile = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $lr->id)->firstOrFail();
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/files/{$lockedFile->id}/shares", ['share_type' => 'public'])->assertStatus(403);

            // Inactive location folder -> 403 pada create share & public share invalid
            $skw1Loc = Location::findOrFail($skw1LocId);
            $this->restoredLocationSnapshots[$skw1LocId] = ['is_active' => (bool) $skw1Loc->is_active];
            $skw1Loc->update(['is_active' => false]);
            DriveAccess::clearCache();
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/files/{$genFile['id']}/shares", ['share_type' => 'public'])->assertStatus(403);
            $this->anonApiCall('GET', "/api/drive/s/{$genToken}")->assertStatus(404);
            $skw1Loc->update(['is_active' => true]);
            DriveAccess::clearCache();

            // Trashed file -> 403/404 saat create public share
            $trashCandidate = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'trash-pub.txt', $skw1GenDir['id'], $skw1UnitId);
            $this->apiCall((int) $uSkw1['user_id'], 'DELETE', "/api/drive/file/{$trashCandidate['id']}")->assertStatus(200);
            $trashShareAttempt = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/files/{$trashCandidate['id']}/shares", ['share_type' => 'public']);
            $this->assertTrue(in_array($trashShareAttempt->status(), [403, 404], true));

            // -----------------------------------------------------------------
            // 2. Real RustFS :9012 Storage, 5 TTLs, Multipart, Abort, Quota, Tamper, Range 206, ZIP & Residual Window
            // -----------------------------------------------------------------
            $this->assertSame(3, (int) config('filesystems.drive_presign_download_ttl_minutes'));
            $this->assertSame(5, (int) config('filesystems.drive_presign_preview_ttl_minutes'));
            $this->assertSame(2, (int) config('filesystems.drive_presign_public_ttl_minutes'));
            $this->assertSame(15, (int) config('filesystems.drive_presign_upload_ttl_minutes'));
            $this->assertSame(15, (int) config('filesystems.drive_zip_signed_ttl_minutes'));

            // Download TTL (180s), Preview TTL (300s), Range 206
            $dlUrl = (string) $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?download=1")->assertStatus(200)->json('url');
            $pvUrl = (string) $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?preview=1")->assertStatus(200)->json('url');
            $this->recorder->registerSecrets([$dlUrl, $pvUrl]);
            $this->assertSame(180, $this->extractAmzExpires($dlUrl));
            $this->assertSame(300, $this->extractAmzExpires($pvUrl));

            $rangeResp = Http::withHeaders(['Range' => 'bytes=0-15'])->get($dlUrl);
            $this->assertSame(206, $rangeResp->status(), 'RustFS presigned GET wajib mendukung HTTP Range 206 Partial Content.');
            $this->assertSame(16, strlen((string) $rangeResp->body()));

            // Tampered signature & expired timestamp -> 403 langsung dari RustFS
            $tamperedUrl = preg_replace('/X-Amz-Signature=([0-9a-f]+)$/i', 'X-Amz-Signature=' . str_repeat('0', 64), $dlUrl);
            $this->assertSame(403, Http::get((string) $tamperedUrl)->status());
            $expiredUrl = preg_replace('/X-Amz-Date=\d{8}T\d{6}Z/', 'X-Amz-Date=20200101T000000Z', $dlUrl);
            $this->assertSame(403, Http::get((string) $expiredUrl)->status());

            // Real Multipart Upload (`is_multipart: true`) -> PUT Part 1 -> completeUpload with Parts ETag -> Duplicate complete -> 409 -> Post-finalization staging overwrite guard
            $multiBytes = str_repeat("BKSDA-MULTIPART-STAGE3C-{$this->runId}-", 64);
            $multiSha = hash('sha256', $multiBytes);
            $mpInit = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'multipart-3c.txt',
                'size' => strlen($multiBytes),
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
                'is_multipart' => true,
            ])->assertStatus(200);
            $this->assertSame(900, $this->extractAmzExpires((string) $mpInit->json('parts.0.url')));
            $mpUploadId = (string) $mpInit->json('upload_id');
            $mpStagingKey = (string) $mpInit->json('staging_s3_key');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $mpUploadId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $mpStagingKey);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_multipart', (string) $mpInit->json('s3_upload_id'), ['s3_key' => $mpStagingKey]);

            $partUrl = (string) $mpInit->json('parts.0.url');
            $this->recorder->registerSecrets([$partUrl]);
            $putPart = Http::withBody($multiBytes, 'application/octet-stream')->put($partUrl);
            $this->assertTrue($putPart->successful(), 'PUT part multipart ke RustFS harus berhasil.');
            $etag = trim((string) $putPart->header('ETag'), '"');
            $this->assertNotSame('', $etag);

            $mpDone = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => $mpUploadId,
                'parts' => [['PartNumber' => 1, 'ETag' => $etag]],
            ])->assertStatus(201);
            $mpFile = (array) $mpDone->json('file');
            $this->assertSame($multiSha, $mpFile['content_sha256']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $mpFile['id']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $mpFile['s3_key']);

            // Duplicate completeUpload -> 409
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => $mpUploadId,
                'parts' => [['PartNumber' => 1, 'ETag' => $etag]],
            ])->assertStatus(409);

            // Post-finalization overwrite test pada single-part upload: menimpa URL upload lama TIDAK memengaruhi objek final yg sudah terkomit
            $singleInit = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'post-finalize-guard.txt',
                'size' => 16,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(200);
            $singleUploadId = (string) $singleInit->json('upload_id');
            $singlePutUrl = (string) $singleInit->json('presigned_url');
            $singleStgKey = (string) $singleInit->json('staging_s3_key');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $singleUploadId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $singleStgKey);
            $this->recorder->registerSecrets([$singlePutUrl]);
            $origBody = 'SAFE_FINAL_12345';
            $origSha = hash('sha256', $origBody);
            $this->assertTrue(Http::withBody($origBody, 'text/plain')->put($singlePutUrl)->successful());
            $singleDone = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $singleUploadId])->assertStatus(201);
            $singleFile = (array) $singleDone->json('file');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $singleFile['id']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $singleFile['s3_key']);

            Http::withBody('TAMPERED_AFTER!!', 'text/plain')->put($singlePutUrl);
            $this->tempStagingKeysToDelete[] = $singleStgKey;
            $this->assertSame($origSha, hash('sha256', (string) Storage::disk('drive')->get((string) $singleFile['s3_key'])));

            // Over-quota + reservation + multipart abort
            $origSkw1Quota = (int) DriveUnit::whereKey($skw1UnitId)->value('storage_quota_bytes');
            $this->restoredUnitQuotas[$skw1UnitId] = $origSkw1Quota;
            $currentUsed = (int) DriveUnit::findOrFail($skw1UnitId)->usedStorageBytes();
            $tightQuota = max(1048576, $currentUsed + 2000);
            $remainingQuota = $tightQuota - $currentUsed;
            $resv1Size = (int) floor($remainingQuota * 0.7);
            $resv2Size = (int) floor($remainingQuota * 0.6);

            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $tightQuota,
            ])->assertStatus(200);

            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'over-quota.txt',
                'size' => $remainingQuota + 500,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(422);

            $resvInit = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'mp-abort.txt',
                'size' => $resv1Size,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
                'is_multipart' => true,
            ])->assertStatus(200);
            $resvId = (string) $resvInit->json('upload_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $resvId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_multipart', (string) $resvInit->json('s3_upload_id'), ['s3_key' => (string) $resvInit->json('staging_s3_key')]);

            // 70% terpakai dari sisa -> minta 60% lagi ditolak -> abort -> minta 60% diizinkan!
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'blocked-by-reservation.txt',
                'size' => $resv2Size,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(422);
            $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/upload/{$resvId}/abort")->assertStatus(200);
            $afterAbort = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'released.txt',
                'size' => $resv2Size,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(200);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $afterAbort->json('upload_id'));
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/' . $afterAbort->json('upload_id') . '/abort')->assertStatus(200);

            // Naikkan kembali kuota agar tes in-flight & ZIP lancar
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/admin/units/{$skw1UnitId}/quota", [
                'storage_quota_bytes' => $origSkw1Quota,
            ])->assertStatus(200);

            // In-flight checks: (a) revoke share -> 403; (b) folder toggled restricted -> 403; (c) user mutation -> 403; (d) deactivation -> 401
            $infA = $this->apiCall((int) $uSkw2['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'inf-a.txt',
                'size' => 10,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(200);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $infA->json('upload_id'));
            Http::withBody('0123456789', 'text/plain')->put((string) $infA->json('presigned_url'));
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/shares/{$crossShare->json('share.id')}")->assertStatus(200);
            $this->apiCall((int) $uSkw2['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $infA->json('upload_id')])->assertStatus(403);
            $this->assertFalse(Storage::disk('drive')->exists((string) $infA->json('staging_s3_key')));

            $infB = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'inf-b.txt',
                'size' => 10,
                'mime' => 'text/plain',
                'folder_id' => $skw1GenDir['id'],
                'unit_id' => $skw1UnitId,
            ])->assertStatus(200);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $infB->json('upload_id'));
            Http::withBody('0123456789', 'text/plain')->put((string) $infB->json('presigned_url'));
            DriveFolder::whereKey($skw1GenDir['id'])->update(['is_restricted' => true]);
            DriveAccess::clearCache();
            $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $infB->json('upload_id')])->assertStatus(403);
            DriveFolder::whereKey($skw1GenDir['id'])->update(['is_restricted' => false]);
            DriveAccess::clearCache();

            // ZIP token revalidation -> revoke access -> 403; & Residual Presigned URL Window Audit
            $skw1Tok = $this->tokenFor((int) $uSkw1['user_id']);
            $zipRes = $this->apiCall((int) $uSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1GenDir['id']}/zip-token")->assertStatus(200);
            $zipPath = (string) parse_url((string) $zipRes->json('download_url'), PHP_URL_PATH) . '?' . (string) parse_url((string) $zipRes->json('download_url'), PHP_URL_QUERY);

            // Mint pre-revoke download, preview, and public URLs
            $preRevDl = (string) $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?download=1")->assertStatus(200)->json('url');
            $preRevPv = (string) $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?preview=1")->assertStatus(200)->json('url');
            $preRevPub = (string) $this->anonApiCall('POST', "/api/drive/s/{$genToken}/download", ['password' => 'Stage3c#Pass123'])->assertStatus(200)->json('url');
            $this->recorder->registerSecrets([$preRevDl, $preRevPv, $preRevPub]);

            // Mutasikan uSkw1 ke SKW II -> otomatis mencabut public share SKW I milik uSkw1; uji juga DELETE manual pada share milik ADM-SKW1
            $empRot = Employee::findOrFail($uSkw1['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empRot->id}", [
                'nama_lengkap' => $empRot->nama_lengkap,
                'nip' => $empRot->nip,
                'location_id' => $skw2LocId,
                'satuan_kerja' => $topology['offices']['skw-2-tenggarong']['name'],
                'is_active' => true,
            ])->assertStatus(200);
            $this->assertDatabaseMissing('drive_shares', ['id' => $genShareId]);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', '/api/drive/shares/' . $unitShare->json('share.id'))->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', '/api/drive/shares/' . $admRestrPub->json('share.id'))->assertStatus(200);
            $this->anonApiCall('GET', '/api/drive/s/' . $admRestrPub->json('share.token'))->assertStatus(404);

            // Re-test ZIP + Laravel URLs pasca-pencabutan hak
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $this->withToken($skw1Tok)->get($zipPath)->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?download=1")->assertStatus(403);
            $this->apiCall((int) $uSkw1['user_id'], 'GET', "/api/drive/files/{$genFile['id']}/url?preview=1")->assertStatus(403);
            $this->anonApiCall('POST', "/api/drive/s/{$genToken}/download", ['password' => 'Stage3c#Pass123'])->assertStatus(404);

            // In-flight user deactivation -> 401 pada completeUpload
            $infDeact = $this->apiCall((int) $uNonaktif['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'inf-deact.txt',
                'size' => 10,
                'mime' => 'text/plain',
            ])->assertStatus(200);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $infDeact->json('upload_id'));
            $nonaktifTok = $this->tokenFor((int) $uNonaktif['user_id']);
            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$uNonaktif['employee_id']}/lifecycle", [
                'action' => 'deactivate',
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->toDateString(),
            ])->assertStatus(200);
            $this->rawTokenCall($nonaktifTok, 'POST', '/api/drive/upload/complete', ['upload_id' => $infDeact->json('upload_id')])->assertStatus(401);

            // Ukur residual window presigned URL langsung ke RustFS setelah hak dicabut di Laravel
            $residualAudit = [
                'laravel_download_after_revoke' => 403,
                'laravel_preview_after_revoke' => 403,
                'laravel_public_after_revoke' => 404,
                'rustfs_direct_download_status' => Http::get($preRevDl)->status(),
                'rustfs_direct_preview_status' => Http::get($preRevPv)->status(),
                'rustfs_direct_public_status' => Http::get($preRevPub)->status(),
                'max_residual_ttl_seconds' => ['public' => 120, 'download' => 180, 'preview' => 300],
            ];

            $this->recorder->record([
                'tc_id' => 'TC-3C-SHARING-RUSTFS-PRESIGN',
                'req_ref' => 'FILE-only Public Sharing + Real RustFS Multipart/Presign/Range/Quota + Residual Window Audit',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / Admin Kantor / User / Anon Public',
                'endpoint' => '/api/drive/shares + /api/drive/s/* + /api/drive/upload/* + RustFS :9012',
                'http_status' => 200,
                'side_effects' => [
                    'residual_presigned_window_audit' => $residualAudit,
                ],
                'notes' => 'FILE-only public share, seluruh policy matrix, multipart RustFS, quota reservation, Range 206, ZIP revalidation, & pengukuran empiris jendela residual lulus.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach ($this->tempStagingKeysToDelete as $stgKey) {
                if (Storage::disk('drive')->exists($stgKey)) {
                    Storage::disk('drive')->delete($stgKey);
                }
            }
            $this->finishStage3cCleanup($cursors, $this->restoredUnitQuotas, $this->restoredLocationSnapshots);
        }

        $this->assertStage3cClean();
    }

    private function extractAmzExpires(string $url): int
    {
        $query = (string) parse_url($url, PHP_URL_QUERY);
        parse_str($query, $params);

        return isset($params['X-Amz-Expires']) ? (int) $params['X-Amz-Expires'] : -1;
    }
}
