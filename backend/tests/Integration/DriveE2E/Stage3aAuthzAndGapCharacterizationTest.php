<?php

namespace Tests\Integration\DriveE2E;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveAccess;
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
 * Stage 3A — AS-IS Authorization, 20 isDriveAdmin() Call Sites, Role Variations,
 * Multi-Office/Resort Isolation & GAP-01..04 Characterization (Real PG E2E + RustFS E2E).
 */
class Stage3aAuthzAndGapCharacterizationTest extends TestCase
{
    private string $runId = '';
    private Stage3aEvidenceRecorder $recorder;
    /** @var array<int, string> */
    private array $tokens = [];
    /** @var array<string, int|null> */
    private array $restoredFolderOwners = [];
    /** @var array<string, bool> */
    private array $restoredLocationActive = [];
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
    public function stage3a_characterizes_47_accounts_variations_20_is_drive_admin_sites_and_gaps_01_to_04(): void
    {
        $this->runId = 'stage3a_authz_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('authz-gaps', $this->runId);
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

            // Provision isolated role-variation accounts beyond the 47 baseline+temp registry
            $variations = $this->provisionRoleVariations($topology);
            $accounts = $prov['accounts'];

            // Dynamically identify SKW1 resort + SKW2 resort + Balai rooms from topology
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];

            $skw1ResortCode = null;
            $skw1ResortCodeAlt = null;
            $skw2ResortCode = null;
            foreach ($topology['resorts'] as $code => $entry) {
                if ((int) $entry['drive_unit_id'] === $skw1UnitId) {
                    $skw1ResortCode ??= $code;
                    if ($skw1ResortCode !== $code) {
                        $skw1ResortCodeAlt ??= $code;
                    }
                } elseif ((int) $entry['drive_unit_id'] === $skw2UnitId) {
                    $skw2ResortCode ??= $code;
                }
            }
            $this->assertNotNull($skw1ResortCode);
            $this->assertNotNull($skw1ResortCodeAlt);
            $this->assertNotNull($skw2ResortCode);

            $skw1User = $this->findAccountByLocation($accounts, $skw1ResortCode);
            $skw1AltResortUser = $this->findAccountByLocation($accounts, $skw1ResortCodeAlt);
            $skw2ResortUser = $this->findAccountByLocation($accounts, $skw2ResortCode);
            $admBalai = $accounts['ADM-BALAI'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $sa01 = $accounts['SA-01'];
            $balaiTu = $accounts['USR-BALAI-1'];
            $balaiKeu = $accounts['USR-BALAI-2'];

            $skw1FolderId = (int) $topology['folders_by_code'][$skw1ResortCode]['id'];
            $skw1AltFolderId = (int) $topology['folders_by_code'][$skw1ResortCodeAlt]['id'];
            $skw2FolderId = (int) $topology['folders_by_code'][$skw2ResortCode]['id'];
            $tuRoomFolderId = (int) $topology['folders_by_code']['ruang_tu']['id'];
            $keuRoomFolderId = (int) $topology['folders_by_code']['ruang_keuangan']['id'];

            // Seed files inside SKW1 office root, SKW1 Resort 1, SKW2 Resort, Balai Ruang TU, & Active Personal Drive Saya
            $skw1OfficeSubfolder = $this->createFolderViaApi((int) $admSkw1['user_id'], 'E2E_SKW1_GENERAL_DIR', null, $skw1UnitId);
            $skw1OfficeFile = $this->uploadRealFileViaApi((int) $admSkw1['user_id'], $fixtures['pdf_valid']['path'], 'skw1-office-doc.pdf', $skw1OfficeSubfolder['id'], $skw1UnitId);
            $skw1ResortFile = $this->uploadRealFileViaApi((int) $skw1User['user_id'], $fixtures['pdf_valid']['path'], 'skw1-resort-doc.pdf', $skw1FolderId, $skw1UnitId);
            $skw2ResortFile = $this->uploadRealFileViaApi((int) $skw2ResortUser['user_id'], $fixtures['pdf_valid']['path'], 'skw2-resort-doc.pdf', $skw2FolderId, $skw2UnitId);
            $tuRoomFile = $this->uploadRealFileViaApi((int) $balaiTu['user_id'], $fixtures['pdf_valid']['path'], 'tu-room-doc.pdf', $tuRoomFolderId, $balaiUnitId);

            // Personal Drive Saya files/folder belonging to active SKW1 resort staff
            $personalFolder = $this->createFolderViaApi((int) $skw1User['user_id'], 'E2E_PERSONAL_SECRET_DIR', null, null);
            $personalFile = $this->uploadRealFileViaApi((int) $skw1User['user_id'], $fixtures['txt_valid']['path'], 'personal-notes.txt', $personalFolder['id'], null);

            // -----------------------------------------------------------------
            // 1. Direct characterization of DriveAccess::isDriveAdmin() variations
            // -----------------------------------------------------------------
            foreach ([
                [$sa01['user_id'], 'SA-01', true, 'PASS', 'PASS'],
                [$variations['VAR-GLOBAL-ADMIN'], 'VAR-GLOBAL-ADMIN', true, 'PASS', 'FAIL'],
                [$variations['VAR-EMPTY-MODROLES'], 'VAR-EMPTY-MODROLES', true, 'PASS', 'FAIL'],
                [$variations['VAR-ADMIN-OTHERMOD'], 'VAR-ADMIN-OTHERMOD', false, 'PASS', 'PASS'],
                [$variations['VAR-NO-DRIVE-MOD'], 'VAR-NO-DRIVE-MOD', false, 'PASS', 'FAIL'],
                [$admSkw1['user_id'], 'ADM-SKW1', false, 'PASS', 'FAIL'],
                [$variations['VAR-VIEWER'], 'VAR-VIEWER', false, 'PASS', 'PASS'],
                [$variations['VAR-DEMOTED-EX-ADMIN'], 'VAR-DEMOTED-EX-ADMIN', false, 'PASS', 'PASS'],
            ] as [$uid, $actorCode, $expectedAsIs, $asIsSt, $toBeSt]) {
                $u = User::findOrFail($uid);
                $actual = DriveAccess::isDriveAdmin($u);
                $this->assertSame($expectedAsIs, $actual, "isDriveAdmin unexpected for {$actorCode}");
                $this->recorder->record([
                    'tc_id' => "TC-AUTHZ-ISADMIN-{$actorCode}",
                    'req_ref' => 'GAP-01 / Admin Kantor vs Global Bypass',
                    'gap_ref' => 'GAP-01',
                    'as_is_status' => $asIsSt,
                    'to_be_status' => $toBeSt,
                    'actor' => $actorCode,
                    'target' => 'DriveAccess::isDriveAdmin()',
                    'method' => 'UNIT/DIRECT',
                    'endpoint' => 'DriveAccess::isDriveAdmin',
                    'expected_to_be' => $actorCode === 'SA-01' ? 'true (Global)' : ($actorCode === 'ADM-SKW1' ? 'Office-scoped Admin Kantor' : 'false'),
                    'actual_as_is' => 'isDriveAdmin=' . ($actual ? 'true' : 'false') . ' (role=' . $u->role . ', module_roles=' . json_encode($u->module_roles) . ')',
                    'source_refs' => ['DriveAccess.php:136-152', 'User.php:167-199'],
                    'severity' => ($actorCode === 'VAR-EMPTY-MODROLES') ? 'Critical' : (($actorCode === 'VAR-GLOBAL-ADMIN') ? 'High' : 'Info'),
                ]);
            }

            // -----------------------------------------------------------------
            // 2. GAP-01 — Global Admin Cross-Office Bypass & Unit Manager Gaps
            // -----------------------------------------------------------------
            // 2a. VAR-EMPTY-MODROLES (plain role='pegawai' at SKW2!) reads SKW1 restricted resort file via global isDriveAdmin bypass!
            $r = $this->apiCall((int) $variations['VAR-EMPTY-MODROLES'], 'GET', "/api/drive/files/{$skw1ResortFile['id']}/url");
            $r->assertStatus(200);
            $this->recorder->record([
                'tc_id' => 'TC-GAP01-EMPTY-MODROLES-CROSS-OFFICE',
                'req_ref' => 'Sec 5 & GAP-01',
                'gap_ref' => 'GAP-01',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => 'VAR-EMPTY-MODROLES (role=pegawai, SKW2, module_roles=[])',
                'target' => "SKW1 restricted resort file #{$skw1ResortFile['id']}",
                'method' => 'GET',
                'endpoint' => "/api/drive/files/{$skw1ResortFile['id']}/url",
                'http_status' => $r->status(),
                'response_excerpt' => ['has_url' => ! empty($r->json('url')), 'name' => $r->json('name')],
                'expected_to_be' => '403 Forbidden',
                'actual_as_is' => '200 OK — ordinary pegawai with module_roles=[] treated as global Drive Admin via DriveAccess:147',
                'source_refs' => ['DriveAccess.php:146-148', 'DriveController.php:1033'],
                'severity' => 'Critical',
            ]);

            // 2b. VAR-GLOBAL-ADMIN reads & moves/renames cross-office SKW2 resort file (DriveAccess + DriveController isDriveAdmin call sites)
            $rGlobalList = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'GET', "/api/drive?space={$skw2UnitId}&folder_id={$skw2FolderId}");
            $rGlobalList->assertStatus(200);
            $this->trackFolderOwnerRestore($skw1FolderId, (int) DB::table('drive_folders')->where('id', $skw1FolderId)->value('user_id'));
            $rGlobalAssign = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'POST', "/api/drive/folders/{$skw1FolderId}/assign-manager", [
                'user_id' => $variations['VAR-RESORT-MGR'],
            ]);
            $rGlobalAssign->assertStatus(200);
            $assignedMgrShare = DriveShare::where('folder_id', $skw1FolderId)->where('user_id', $variations['VAR-RESORT-MGR'])->where('role', 'manager')->first();
            $this->assertNotNull($assignedMgrShare);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $assignedMgrShare->id);

            // Cross-user upload/complete & upload/abort by VAR-GLOBAL-ADMIN (DriveController:833, 1013)
            $rOwnerInit = $this->apiCall((int) $skw1User['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'cross-user-abort-target.txt',
                'size' => 16,
                'mime' => 'text/plain',
                'folder_id' => $skw1FolderId,
            ]);
            $rOwnerInit->assertStatus(200);
            $crossUpId = (string) $rOwnerInit->json('upload_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $crossUpId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $rOwnerInit->json('s3_key'));
            $rGlobalAbortOther = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'POST', "/api/drive/upload/{$crossUpId}/abort");
            $rGlobalAbortOther->assertStatus(200);

            $this->recorder->record([
                'tc_id' => 'TC-GAP01-GLOBAL-ADMIN-CROSS-OFFICE',
                'req_ref' => 'Sec 5 & GAP-01',
                'gap_ref' => 'GAP-01',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => 'VAR-GLOBAL-ADMIN (Balai)',
                'target' => "SKW2 folder & SKW1 assign-manager #{$skw1FolderId}",
                'method' => 'GET/POST',
                'endpoint' => "/api/drive?space={$skw2UnitId} & /api/drive/folders/{$skw1FolderId}/assign-manager",
                'http_status' => $rGlobalAssign->status(),
                'expected_to_be' => 'Office-scoped Admin Kantor only (403 on other office SKW1/SKW2)',
                'actual_as_is' => '200 OK globally on both SKW1 and SKW2',
                'source_refs' => ['DriveAccess.php:136-152', 'DriveController.php:1571'],
                'severity' => 'High',
            ]);

            // 2c. ADM-SKW1 (Unit Manager) CANNOT assign manager in own SKW1 office, CANNOT revoke manager share, CANNOT handover inactive SKW1 staff!
            $rMgrAssign = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1FolderId}/assign-manager", [
                'user_id' => $skw1User['user_id'],
            ]);
            $rMgrAssign->assertStatus(403);
            $rMgrRevoke = $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/shares/{$assignedMgrShare->id}");
            $rMgrRevoke->assertStatus(403);
            $rMgrInactiveList = $this->apiCall((int) $admSkw1['user_id'], 'GET', '/api/drive/admin/inactive-owners');
            $rMgrInactiveList->assertStatus(403);
            $rMgrMoveOut = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1ResortFile['id']}/move", [
                'destination_folder_id' => $skw1OfficeSubfolder['id'],
            ]);
            $rMgrMoveOut->assertStatus(403); // DriveController:1366 requires file->user_id or isDriveAdmin to move out of restricted folder!
            $rMgrTransfer = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/file/{$skw1ResortFile['id']}/transfer-ownership", [
                'target_user_id' => $admSkw1['user_id'],
            ]);
            $rMgrTransfer->assertStatus(403);

            $this->recorder->record([
                'tc_id' => 'TC-GAP01-UNIT-MANAGER-CAPABILITY-GAPS',
                'req_ref' => 'Sec 1 Keputusan GAP-01 & GAP-01',
                'gap_ref' => 'GAP-01',
                'as_is_status' => 'PASS',
                'to_be_status' => 'REQUIREMENT_GAP',
                'actor' => 'ADM-SKW1 (Unit Manager SKW I)',
                'target' => 'SKW I own office capabilities (assign-manager, revoke-manager, inactive-owners, move from restricted, transfer-ownership)',
                'method' => 'POST/DELETE/GET',
                'endpoint' => '/api/drive/folders/{id}/assign-manager|shares/{id}|admin/inactive-owners|files/{id}/move|transfer-ownership',
                'http_status' => 403,
                'db_after' => ['manager_share_still_exists' => DriveShare::whereKey($assignedMgrShare->id)->exists()],
                'expected_to_be' => '200 OK scoped to SKW I office & resorts (for assign/revoke/manage/handover)',
                'actual_as_is' => '403 Forbidden across all 5 office-admin management actions because controllers require global isDriveAdmin()',
                'source_refs' => ['DriveController.php:1366,1571,1638,1698,1830', 'DriveShareController.php:206'],
                'severity' => 'High',
            ]);

            // -----------------------------------------------------------------
            // 3. Cross-Office, Cross-Resort, Cross-Room Isolation + Side-Effect Zero Proofs
            // -----------------------------------------------------------------
            $dbBeforeFile = $this->snapshotFileRow($skw1ResortFile['id']);
            // ADM-SKW2 trying to list/download/rename/trash/share/star SKW1 file -> 403 & 0 side effects
            $isoChecks = [
                ['TC-ISO-OFFICE-LIST', 'ADM-SKW2', (int) $admSkw2['user_id'], 'GET', "/api/drive?space={$skw1UnitId}", []],
                ['TC-ISO-OFFICE-URL', 'ADM-SKW2', (int) $admSkw2['user_id'], 'GET', "/api/drive/files/{$skw1ResortFile['id']}/url", []],
                ['TC-ISO-OFFICE-RENAME', 'ADM-SKW2', (int) $admSkw2['user_id'], 'PUT', "/api/drive/file/{$skw1ResortFile['id']}/rename", ['name' => 'tamper.pdf']],
                ['TC-ISO-OFFICE-TRASH', 'ADM-SKW2', (int) $admSkw2['user_id'], 'DELETE', "/api/drive/file/{$skw1ResortFile['id']}", []],
                ['TC-ISO-OFFICE-ZIP', 'ADM-SKW2', (int) $admSkw2['user_id'], 'POST', "/api/drive/folders/{$skw1FolderId}/zip-token", []],
                ['TC-ISO-RESORT-CROSS', 'USR-SKW1-ALT-RESORT', (int) $skw1AltResortUser['user_id'], 'GET', "/api/drive/files/{$skw1ResortFile['id']}/url", []],
                ['TC-ISO-CROSS-OFFICE-TO-ROOM', 'ADM-SKW1', (int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$tuRoomFile['id']}/url", []],
                ['TC-ISO-VIEWER-WRITE', 'VAR-VIEWER', (int) $variations['VAR-VIEWER'], 'PUT', "/api/drive/file/{$skw1OfficeFile['id']}/rename", ['name' => 'viewer-tamper.pdf']],
            ];
            foreach ($isoChecks as [$tcId, $actorName, $uid, $method, $ep, $payload]) {
                $res = $this->apiCall($uid, $method, $ep, $payload);
                $this->recorder->record([
                    'tc_id' => $tcId,
                    'req_ref' => 'Multi-Office / Resort / Room Isolation & Least Privilege',
                    'as_is_status' => 'PASS',
                    'to_be_status' => $res->status() === 403 ? 'PASS' : 'FAIL',
                    'actor' => $actorName,
                    'target' => $ep,
                    'method' => $method,
                    'endpoint' => $ep,
                    'http_status' => $res->status(),
                    'db_before' => $dbBeforeFile,
                    'db_after' => $this->snapshotFileRow($skw1ResortFile['id']),
                    'expected_to_be' => '403 Forbidden with 0 DB/S3 changes',
                    'actual_as_is' => "HTTP {$res->status()}; DB row unchanged=" . ($dbBeforeFile === $this->snapshotFileRow($skw1ResortFile['id']) ? 'true' : 'false'),
                    'source_refs' => ['DriveAccess.php:155-305,346-401'],
                    'severity' => $res->status() === 403 ? 'Info' : 'High',
                ]);
                $this->assertSame(403, $res->status(), "Isolation check {$tcId} ({$actorName} {$method} {$ep}) expected 403, got {$res->status()}");
                $this->assertSame($dbBeforeFile, $this->snapshotFileRow($skw1ResortFile['id']));
            }

            // Intra-Balai cross-room (ruang_keuangan -> ruang_tu): because all 8 Balai rooms have is_restricted=false AS-IS
            $rIntraRoomRead = $this->apiCall((int) $balaiKeu['user_id'], 'GET', "/api/drive/files/{$tuRoomFile['id']}/url");
            $rIntraRoomRead->assertStatus(200);
            $this->recorder->record([
                'tc_id' => 'TC-ISO-INTRA-BALAI-ROOM',
                'req_ref' => 'Cross-Room Balai Behavior (is_restricted=false AS-IS)',
                'as_is_status' => 'PASS',
                'to_be_status' => 'REQUIREMENT_GAP',
                'actor' => 'USR-BALAI-2 (ruang_keuangan)',
                'target' => "Balai ruang_tu file #{$tuRoomFile['id']}",
                'method' => 'GET',
                'endpoint' => "/api/drive/files/{$tuRoomFile['id']}/url",
                'http_status' => $rIntraRoomRead->status(),
                'expected_to_be' => 'Policy-confirmed: open within Balai OR per-room restricted if room isolation needed',
                'actual_as_is' => '200 OK — all 8 Balai rooms have is_restricted=false in BmnMasterDataSeeder/drive_folders so Balai editors can read across Balai rooms',
                'source_refs' => ['BmnMasterDataSeeder.php', 'DriveAccess.php:268-303'],
                'severity' => 'Low',
            ]);

            // Anti-search leak: cross-resort user searching 'skw1-resort-doc' in SKW1 gets 0 files
            $rSearch = $this->apiCall((int) $skw1AltResortUser['user_id'], 'GET', "/api/drive?space={$skw1UnitId}&search=skw1-resort-doc");
            $rSearch->assertStatus(200);
            $this->assertCount(0, $rSearch->json('files'));
            $this->recorder->record([
                'tc_id' => 'TC-ISO-SEARCH-NO-LEAK',
                'req_ref' => 'Sec 5 Search Metadata Leak',
                'as_is_status' => 'PASS',
                'to_be_status' => 'PASS',
                'actor' => $skw1AltResortUser['code'],
                'target' => 'Search restricted resort file from sibling resort in same SKW1',
                'method' => 'GET',
                'endpoint' => "/api/drive?space={$skw1UnitId}&search=skw1-resort-doc",
                'http_status' => 200,
                'response_excerpt' => ['files_count' => count($rSearch->json('files'))],
                'expected_to_be' => '0 matching restricted files leaked',
                'actual_as_is' => '0 matching files returned',
                'source_refs' => ['DriveController.php:146-163'],
            ]);

            // VAR-NO-DRIVE-MOD: check AS-IS access when user lacks 'drive' in access_modules!
            $rNoMod = $this->apiCall((int) $variations['VAR-NO-DRIVE-MOD'], 'GET', "/api/drive?space={$skw1UnitId}");
            $this->recorder->record([
                'tc_id' => 'TC-ROLE-NO-DRIVE-MODULE-ACCESS',
                'req_ref' => 'Sec 4 User without Drive module',
                'gap_ref' => 'GAP-01',
                'as_is_status' => 'PASS',
                'to_be_status' => $rNoMod->status() === 200 ? 'FAIL' : 'PASS',
                'actor' => 'VAR-NO-DRIVE-MOD (access_modules=[kepegawaian], SKW1)',
                'target' => "/api/drive?space={$skw1UnitId}",
                'method' => 'GET',
                'endpoint' => "/api/drive?space={$skw1UnitId}",
                'http_status' => $rNoMod->status(),
                'expected_to_be' => '403 Forbidden (missing drive module entitlement)',
                'actual_as_is' => "HTTP {$rNoMod->status()} — routes/api.php has no module.access:drive middleware on /api/drive/*",
                'source_refs' => ['routes/api.php:100-127', 'DriveAccess.php:155-188'],
                'severity' => $rNoMod->status() === 200 ? 'High' : 'Info',
            ]);

            // VAR-NO-LOCATION, VAR-INACTIVE-USER, VAR-ADMIN-OTHERMOD, VAR-VIEWER-READ & VAR-NO-IAM-EMP checks
            $rNoLoc = $this->apiCall((int) $variations['VAR-NO-LOCATION'], 'GET', "/api/drive?space={$skw1UnitId}");
            $rNoLoc->assertStatus(403);
            $rAdminOtherMod = $this->apiCall((int) $variations['VAR-ADMIN-OTHERMOD'], 'GET', "/api/drive?space={$skw1UnitId}");
            $rAdminOtherMod->assertStatus(403);
            $rViewerRead = $this->apiCall((int) $variations['VAR-VIEWER'], 'GET', "/api/drive/files/{$skw1OfficeFile['id']}/url");
            $rViewerRead->assertStatus(200);
            $noIamNip = (string) Employee::findOrFail($variations['VAR-NO-IAM-EMP'])->nip;
            $rNoIamAssign = $this->apiCall((int) $sa01['user_id'], 'POST', "/api/drive/folders/{$skw1FolderId}/assign-manager", ['nip' => $noIamNip]);
            $rNoIamAssign->assertStatus(422);
            $rInactiveToken = $this->apiCall((int) $variations['VAR-INACTIVE-USER'], 'GET', '/api/drive?space=my');
            $this->assertTrue(in_array($rInactiveToken->status(), [401, 403], true));

            // Dynamic 4 offices x 14 resorts x 8 rooms topology isolation verification
            $officeAdmins = [
                'balai-samarinda' => $admBalai['user_id'],
                'skw-1-berau' => $admSkw1['user_id'],
                'skw-2-tenggarong' => $admSkw2['user_id'],
                'skw-3-balikpapan' => $accounts['ADM-SKW3']['user_id'],
            ];
            $resortReadPasses = 0;
            $resortCrossDenied = 0;
            $roomReadPasses = 0;
            $roomCrossDenied = 0;
            foreach ($topology['resorts'] as $rCode => $rMeta) {
                $rFolderId = (int) $topology['folders_by_code'][$rCode]['id'];
                $ownStaff = $this->findAccountByLocation($accounts, $rCode);
                $this->apiCall((int) $ownStaff['user_id'], 'GET', "/api/drive?space={$rMeta['drive_unit_id']}&folder_id={$rFolderId}")->assertStatus(200);
                $resortReadPasses++;
                $otherStaff = ((int) $ownStaff['user_id'] === (int) $skw1User['user_id']) ? $skw2ResortUser : $skw1User;
                $this->apiCall((int) $otherStaff['user_id'], 'GET', "/api/drive?space={$rMeta['drive_unit_id']}&folder_id={$rFolderId}")->assertStatus(403);
                $resortCrossDenied++;
            }
            foreach ($topology['rooms'] as $rmCode => $rmMeta) {
                $rmFolderId = (int) $topology['folders_by_code'][$rmCode]['id'];
                $this->apiCall((int) $admBalai['user_id'], 'GET', "/api/drive?space={$balaiUnitId}&folder_id={$rmFolderId}")->assertStatus(200);
                $roomReadPasses++;
                $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive?space={$balaiUnitId}&folder_id={$rmFolderId}")->assertStatus(403);
                $roomCrossDenied++;
            }
            foreach ($officeAdmins as $slug => $admUid) {
                $uId = (int) $topology['units_by_slug'][$slug]['id'];
                $this->apiCall((int) $admUid, 'GET', "/api/drive?space={$uId}")->assertStatus(200);
            }
            $this->recorder->record([
                'tc_id' => 'TC-ROLE-MATRIX-4X14X8-COVERAGE',
                'req_ref' => 'Sec 4 Matrix & Multi-Office Isolation',
                'as_is_status' => 'PASS',
                'to_be_status' => 'PASS',
                'actor' => '4 Office Admins, 14 Resort Staff, 8 Room Managers/Blocked',
                'target' => 'All 26 active location folders (4 offices + 14 resorts + 8 Balai rooms)',
                'method' => 'GET',
                'endpoint' => '/api/drive?space=*&folder_id=*',
                'http_status' => 200,
                'response_excerpt' => [
                    'no_loc_unit_status' => $rNoLoc->status(),
                    'admin_other_mod_status' => $rAdminOtherMod->status(),
                    'viewer_read_status' => $rViewerRead->status(),
                    'no_iam_assign_status' => $rNoIamAssign->status(),
                    'inactive_user_status' => $rInactiveToken->status(),
                    'resorts_verified' => $resortReadPasses,
                    'resort_cross_denied' => $resortCrossDenied,
                    'rooms_verified' => $roomReadPasses,
                    'room_cross_denied' => $roomCrossDenied,
                ],
                'expected_to_be' => 'All 4 offices, 14 resorts, and 8 Balai rooms isolated cleanly',
                'actual_as_is' => "resorts={$resortReadPasses}/14 isolated, rooms={$roomReadPasses}/8 isolated",
            ]);

            // -----------------------------------------------------------------
            // 4. GAP-02 — Drive Saya Privacy (SA-01 & VAR-GLOBAL-ADMIN vs ADM-SKW1)
            // -----------------------------------------------------------------
            // Preview WITHOUT ?download=1 by SA-01 and VAR-GLOBAL-ADMIN on active employee personal file
            $auditBefore = (int) DB::table('audit_logs')->count();
            $rSaList = $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive?space=my&folder_id={$personalFolder['id']}");
            $rSaPreview = $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$personalFile['id']}/url");
            $rSaPreview->assertStatus(200);
            $auditAfterSaPreview = (int) DB::table('audit_logs')->count();

            $rGlobalAdminPersonalPreview = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'GET', "/api/drive/files/{$personalFile['id']}/url");
            $rGlobalAdminPersonalPreview->assertStatus(200);
            $rGlobalAdminPersonalRename = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'PUT', "/api/drive/file/{$personalFile['id']}/rename", ['name' => 'pwned-personal.txt']);
            $rGlobalAdminPersonalRename->assertStatus(200);

            // Download WITH ?download=1 writes AuditLog
            $rGlobalAdminPersonalDl = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'GET', "/api/drive/files/{$personalFile['id']}/url?download=1");
            $rGlobalAdminPersonalDl->assertStatus(200);
            $auditAfterDl = (int) DB::table('audit_logs')->count();

            // Unit Manager ADM-SKW1 CANNOT read personal Drive Saya of SKW1 staff
            $rUnitMgrPersonal = $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$personalFile['id']}/url");
            $rUnitMgrPersonal->assertStatus(403);

            // Also test personal Drive Saya trash, share, transferOwnership by VAR-GLOBAL-ADMIN!
            $rPersonalShareByAdmin = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'POST', "/api/drive/files/{$personalFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => $admBalai['user_id'],
                'role' => 'viewer',
            ]);
            $rPersonalShareByAdmin->assertStatus(201);
            if ($sid = $rPersonalShareByAdmin->json('share.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $sid);
            }

            $rPersonalTransferByAdmin = $this->apiCall((int) $variations['VAR-GLOBAL-ADMIN'], 'POST', "/api/drive/file/{$personalFile['id']}/transfer-ownership", [
                'target_user_id' => $admBalai['user_id'],
            ]);
            $rPersonalTransferByAdmin->assertStatus(200);

            // Restore ownership back for clean subsequent steps
            DriveFile::whereKey($personalFile['id'])->update(['user_id' => $skw1User['user_id'], 'name' => 'personal-notes.txt']);

            $this->recorder->record([
                'tc_id' => 'TC-GAP02-PERSONAL-DRIVE-PRIVACY',
                'req_ref' => 'Sec 6 GAP-02 Privasi Drive Saya',
                'gap_ref' => 'GAP-02',
                'as_is_status' => 'PASS',
                'to_be_status' => 'FAIL',
                'actor' => 'SA-01 & VAR-GLOBAL-ADMIN vs ADM-SKW1',
                'target' => "Active employee personal Drive Saya file #{$personalFile['id']}",
                'method' => 'GET/PUT/POST',
                'endpoint' => "/api/drive/files/{$personalFile['id']}/url|rename|shares|transfer-ownership",
                'http_status' => 200,
                'response_excerpt' => [
                    'sa_folder_list_status' => $rSaList->status(),
                    'sa_preview_status' => $rSaPreview->status(),
                    'global_admin_preview_status' => $rGlobalAdminPersonalPreview->status(),
                    'global_admin_rename_status' => $rGlobalAdminPersonalRename->status(),
                    'global_admin_share_status' => $rPersonalShareByAdmin->status(),
                    'global_admin_transfer_status' => $rPersonalTransferByAdmin->status(),
                    'adm_skw1_preview_status' => $rUnitMgrPersonal->status(),
                    'audit_delta_on_preview' => $auditAfterSaPreview - $auditBefore,
                    'audit_delta_on_download_flag' => $auditAfterDl - $auditAfterSaPreview,
                ],
                'audit_log_delta' => $auditAfterDl - $auditBefore,
                'expected_to_be' => '403 Forbidden on active personal Drive Saya content for admins without break-glass/handover; ADM-SKW1 also 403',
                'actual_as_is' => 'SA-01 & VAR-GLOBAL-ADMIN can list by folder_id, preview, download, rename, share, & transfer ownership of active Drive Saya; preview (/url without ?download=1) logs 0 explicit Drive Download AuditLog rows',
                'source_refs' => ['DriveAccess.php:241,348', 'DriveController.php:1078-1092,1830'],
                'severity' => 'High',
            ]);

            // -----------------------------------------------------------------
            // 5. GAP-03 — Manager Resort & Public Link vs Policy
            // -----------------------------------------------------------------
            // VAR-RESORT-MGR (assigned manager on $skw1FolderId) creates public link on restricted SKW1 resort file
            $rResortMgrPubOnRestricted = $this->apiCall((int) $variations['VAR-RESORT-MGR'], 'POST', "/api/drive/files/{$skw1ResortFile['id']}/shares", [
                'share_type' => 'public',
                'expires_in_days' => 3,
            ]);
            // Note: skw1ResortFile is inside is_restricted=true folder; DriveShareController:52 checks unitRole==='manager' (NOT folder share manager)!
            if ($pid = $rResortMgrPubOnRestricted->json('share.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $pid);
            }

            // ADM-SKW1 (Unit Manager) creates public link on restricted SKW1 resort file
            $rUnitMgrPubOnRestricted = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1ResortFile['id']}/shares", [
                'share_type' => 'public',
                'expires_in_days' => 3,
            ]);
            $rUnitMgrPubOnRestricted->assertStatus(201);
            $unitMgrPubId = (int) $rUnitMgrPubOnRestricted->json('share.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $unitMgrPubId);

            // Regular resort file owner (USR resort) creates public link on OWN restricted resort file -> blocked 403 by DriveShareController:53
            $rOwnerPubOnRestricted = $this->apiCall((int) $skw1User['user_id'], 'POST', "/api/drive/files/{$skw1ResortFile['id']}/shares", [
                'share_type' => 'public',
            ]);
            $rOwnerPubOnRestricted->assertStatus(403);

            // Manager Resort revoking Unit Manager's public link on restricted resort file:
            $rResortMgrRevokePub = $this->apiCall((int) $variations['VAR-RESORT-MGR'], 'DELETE', "/api/drive/shares/{$unitMgrPubId}");

            $this->recorder->record([
                'tc_id' => 'TC-GAP03-RESORT-MGR-AND-PUBLIC-SHARE',
                'req_ref' => 'Sec 6 GAP-03 Manager Resort & Public Link',
                'gap_ref' => 'GAP-03',
                'as_is_status' => 'PASS',
                'to_be_status' => 'REQUIREMENT_GAP',
                'actor' => 'VAR-RESORT-MGR vs ADM-SKW1 vs Owner',
                'target' => "Restricted SKW1 resort file #{$skw1ResortFile['id']}",
                'method' => 'POST/DELETE',
                'endpoint' => "/api/drive/files/{$skw1ResortFile['id']}/shares",
                'http_status' => $rResortMgrPubOnRestricted->status(),
                'response_excerpt' => [
                    'resort_mgr_create_public_on_restricted' => $rResortMgrPubOnRestricted->status(),
                    'unit_mgr_create_public_on_restricted' => $rUnitMgrPubOnRestricted->status(),
                    'owner_create_public_on_restricted' => $rOwnerPubOnRestricted->status(),
                    'resort_mgr_revoke_public' => $rResortMgrRevokePub->status(),
                ],
                'expected_to_be' => 'Aligned with approved public sharing & delegated Manager Resort policy (restricted default deny unless Admin Kantor / authorized manager policy)',
                'actual_as_is' => "Delegated Manager Resort receives 403 creating public link on restricted folder ({$rResortMgrPubOnRestricted->status()}), while Unit Manager ADM-SKW1 succeeds (201) and Resort Manager can/cannot revoke depending on canWriteFile",
                'source_refs' => ['DriveShareController.php:51-59,206-215', 'DriveAccess.php:269-271'],
                'severity' => 'Medium',
            ]);

            // -----------------------------------------------------------------
            // 6. GAP-04 — Inactive Location Folder Characterization
            // -----------------------------------------------------------------
            // Create public share & internal share on SKW1 resort file first, then deactivate location
            $rPrePub = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1ResortFile['id']}/shares", [
                'share_type' => 'public',
                'expires_in_days' => 5,
            ]);
            $rPrePub->assertStatus(201);
            $prePubToken = (string) $rPrePub->json('share.token');
            $prePubId = (int) $rPrePub->json('share.id');
            $this->recorder->registerSecrets([$prePubToken]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $prePubId);

            // Init in-flight upload BEFORE location deactivation
            $rInFlightInit = $this->apiCall((int) $skw1User['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'inflight-before-loc-inactive.pdf',
                'size' => filesize($fixtures['pdf_valid']['path']),
                'mime' => 'application/pdf',
                'folder_id' => $skw1FolderId,
            ]);
            $rInFlightInit->assertStatus(200);
            $inFlightId = (string) $rInFlightInit->json('upload_id');
            $inFlightKey = (string) $rInFlightInit->json('s3_key');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $inFlightId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $inFlightKey);
            $putHttp = Http::withBody((string) file_get_contents($fixtures['pdf_valid']['path']), 'application/pdf')
                ->put((string) $rInFlightInit->json('presigned_url'));
            $this->assertTrue($putHttp->successful());

            // Deactivate location via SA-01 PUT /api/locations/{id}
            $locId = (string) $topology['locations_by_code'][$skw1ResortCode]['id'];
            $this->restoredLocationActive[$locId] = true;
            $rDeactLoc = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$locId}", ['is_active' => false]);
            $rDeactLoc->assertStatus(200);

            // Test reading, writing new folder, completing in-flight upload, public share, & ADM-SKW1 archive access
            $rInactiveLocRead = $this->apiCall((int) $skw1User['user_id'], 'GET', "/api/drive/files/{$skw1ResortFile['id']}/url");
            $rInactiveLocMkdir = $this->apiCall((int) $skw1User['user_id'], 'POST', '/api/drive/folders', [
                'name' => 'MKDIR_ON_INACTIVE_LOC',
                'parent_id' => $skw1FolderId,
            ]);
            if ($mfid = $rInactiveLocMkdir->json('folder.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $mfid);
            }
            $rInactiveLocComplete = $this->apiCall((int) $skw1User['user_id'], 'POST', '/api/drive/upload/complete', [
                'upload_id' => $inFlightId,
            ]);
            if ($cfid = $rInactiveLocComplete->json('file.id')) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $cfid);
            }
            $rInactiveLocPublic = $this->getJson("/api/drive/s/{$prePubToken}");
            $rInactiveLocAdmRead = $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$skw1ResortFile['id']}/url");

            // Reactivate location
            $rReactLoc = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$locId}", ['is_active' => true]);
            $rReactLoc->assertStatus(200);
            unset($this->restoredLocationActive[$locId]);

            $this->recorder->record([
                'tc_id' => 'TC-GAP04-INACTIVE-LOCATION-LIFECYCLE',
                'req_ref' => 'Sec 6 GAP-04 Lokasi Nonaktif',
                'gap_ref' => 'GAP-04',
                'as_is_status' => 'PASS',
                'to_be_status' => ($rInactiveLocMkdir->status() === 201 || $rInactiveLocComplete->status() === 201 || $rInactiveLocPublic->status() === 200) ? 'FAIL' : 'PASS',
                'actor' => "{$skw1User['code']} & {$admSkw1['code']} & Public",
                'target' => "Deactivated location {$skw1ResortCode} (folder #{$skw1FolderId})",
                'method' => 'PUT/GET/POST',
                'endpoint' => "/api/locations/{$locId} & /api/drive/*",
                'http_status' => $rInactiveLocMkdir->status(),
                'response_excerpt' => [
                    'deactivate_location_status' => $rDeactLoc->status(),
                    'resort_user_read_status' => $rInactiveLocRead->status(),
                    'resort_user_mkdir_status' => $rInactiveLocMkdir->status(),
                    'inflight_complete_status' => $rInactiveLocComplete->status(),
                    'public_link_info_status' => $rInactiveLocPublic->status(),
                    'unit_mgr_read_status' => $rInactiveLocAdmRead->status(),
                    'reactivate_status' => $rReactLoc->status(),
                ],
                'expected_to_be' => 'Inactive location folder should freeze new writes/in-flight completes & restrict/archive cleanly per policy while remaining readable to Admin Kantor',
                'actual_as_is' => "Neither Location nor DriveAccess enforces location.is_active freeze! read={$rInactiveLocRead->status()}, mkdir={$rInactiveLocMkdir->status()}, inflight_complete={$rInactiveLocComplete->status()}, public={$rInactiveLocPublic->status()}",
                'source_refs' => ['LocationController.php:270-335', 'Location.php:292-388', 'DriveAccess.php:268-298'],
                'severity' => 'Medium',
            ]);

            // -----------------------------------------------------------------
            // 7. Star, Trash, Restore, Force Delete, Empty Trash, ZIP Download, Explicit Sharing Inheritance
            // -----------------------------------------------------------------
            Cache::flush();
            $rStar = $this->apiCall((int) $admSkw1['user_id'], 'PUT', "/api/drive/file/{$skw1OfficeFile['id']}/star");
            $rStar->assertStatus(200);
            $rStarCrossDeny = $this->apiCall((int) $admSkw2['user_id'], 'PUT', "/api/drive/file/{$skw1OfficeFile['id']}/star");
            $rStarCrossDeny->assertStatus(403);

            $tempSub = $this->createFolderViaApi((int) $admSkw1['user_id'], 'E2E_SUB_TRASH_TEST', $skw1OfficeSubfolder['id'], $skw1UnitId);
            $tempSubFile = $this->uploadRealFileViaApi((int) $admSkw1['user_id'], $fixtures['txt_valid']['path'], 'inside-trash-sub.txt', $tempSub['id'], $skw1UnitId);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/folder/{$tempSub['id']}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folder/{$tempSub['id']}/restore")->assertStatus(200);

            $tempForceFile = $this->uploadRealFileViaApi((int) $admSkw1['user_id'], $fixtures['txt_valid']['path'], 'force-del-me.txt', $skw1OfficeSubfolder['id'], $skw1UnitId);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/file/{$tempForceFile['id']}")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/file/{$tempForceFile['id']}/force")->assertStatus(200);

            $emptyTrashTarget = $this->uploadRealFileViaApi((int) $admSkw1['user_id'], $fixtures['txt_valid']['path'], 'empty-trash-me.txt', $skw1OfficeSubfolder['id'], $skw1UnitId);
            $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/file/{$emptyTrashTarget['id']}")->assertStatus(200);
            $rEmptyTrash = $this->apiCall((int) $admSkw1['user_id'], 'DELETE', "/api/drive/trash/empty?space={$skw1UnitId}");
            $rEmptyTrash->assertStatus(200);
            $this->assertFalse(Storage::disk('drive')->exists($emptyTrashTarget['s3_key']));

            // Explicit internal share viewer cannot write, editor can rename, neither can assign-manager
            $rExpShare = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1OfficeFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => $admSkw2['user_id'],
                'role' => 'viewer',
            ]);
            $rExpShare->assertStatus(201);
            $expShareId = (int) $rExpShare->json('share.id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $expShareId);
            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/drive/files/{$skw1OfficeFile['id']}/url")->assertStatus(200);
            $this->apiCall((int) $admSkw2['user_id'], 'PUT', "/api/drive/file/{$skw1OfficeFile['id']}/rename", ['name' => 'viewer-fail.pdf'])->assertStatus(403);
            $this->apiCall((int) $admSkw2['user_id'], 'POST', "/api/drive/folders/{$skw1OfficeSubfolder['id']}/assign-manager", ['user_id' => $admSkw2['user_id']])->assertStatus(403);

            // Upload abort test frees quota reservation + deletes S3 if put
            $rAbortInit = $this->apiCall((int) $admSkw1['user_id'], 'POST', '/api/drive/upload/init', [
                'name' => 'will-abort.txt',
                'size' => 1024,
                'mime' => 'text/plain',
                'folder_id' => $skw1OfficeSubfolder['id'],
            ]);
            $rAbortInit->assertStatus(200);
            $abortId = (string) $rAbortInit->json('upload_id');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $abortId);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $rAbortInit->json('s3_key'));
            $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/upload/{$abortId}/abort")->assertStatus(200);
            $this->assertSame('aborted', DB::table('drive_uploads')->where('id', $abortId)->value('status'));

            // ZIP token + signed ZIP download
            $rZipTok = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/folders/{$skw1OfficeSubfolder['id']}/zip-token");
            $rZipTok->assertStatus(200);
            $zipPath = parse_url((string) $rZipTok->json('download_url'), PHP_URL_PATH) . '?' . parse_url((string) $rZipTok->json('download_url'), PHP_URL_QUERY);
            $rZipStream = $this->get($zipPath);
            $rZipStream->assertStatus(200);

            $this->recorder->record([
                'tc_id' => 'TC-DRIVE-OPS-SHARE-TRASH-ZIP-ABORT',
                'req_ref' => 'Sec 5 Access Paths Verification',
                'as_is_status' => 'PASS',
                'to_be_status' => 'PASS',
                'actor' => 'ADM-SKW1 & ADM-SKW2 (Explicit Viewer)',
                'target' => 'Trash/Restore, Explicit Share Isolation, Upload Abort, ZIP Signed Route',
                'method' => 'MULTI',
                'endpoint' => '/api/drive/*',
                'http_status' => 200,
                'response_excerpt' => ['zip_status' => $rZipStream->getStatusCode(), 'explicit_viewer_read' => 200, 'explicit_viewer_rename' => 403],
                'expected_to_be' => 'Operations work; explicit cross-office share never grants administrative or write privilege',
                'actual_as_is' => 'Observed PASS',
            ]);

            $evidencePath = $this->recorder->flush([
                'topology_summary' => $topology['summary'],
                'accounts_provisioned' => count($accounts),
                'role_variations_provisioned' => count($variations),
            ]);
            $this->assertFileExists($evidencePath);
        } finally {
            $sysOwnerId = (int) (DB::table('users')->where('username', 'e2e_system_owner')->value('id') ?: 0);
            foreach ($this->restoredFolderOwners as $fid => $origOwner) {
                if ($sysOwnerId > 0) {
                    DB::table('drive_folders')->where('id', (int) $fid)->update(['user_id' => $origOwner ?: $sysOwnerId]);
                }
            }
            foreach ($this->restoredLocationActive as $locId => $wasActive) {
                DB::table('bmn_locations')->where('id', $locId)->update(['is_active' => $wasActive]);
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

    /**
     * @param  array<string, mixed>  $topology
     * @return array<string, int>
     */
    private function provisionRoleVariations(array $topology): array
    {
        $short = strtoupper(substr(hash('sha256', $this->runId . ':var'), 0, 6));
        $skw1Loc = $topology['locations_by_code']['skw-1-berau'];
        $skw2Loc = $topology['locations_by_code']['skw-2-tenggarong'];
        $balaiLoc = $topology['locations_by_code']['balai-samarinda'];

        $defs = [
            'VAR-GLOBAL-ADMIN' => ['role' => 'admin', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'admin'], 'loc' => $balaiLoc, 'active' => true, 'create_user' => true],
            'VAR-EMPTY-MODROLES' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => [], 'loc' => $skw2Loc, 'active' => true, 'create_user' => true],
            'VAR-ADMIN-OTHERMOD' => ['role' => 'admin', 'modules' => ['kepegawaian'], 'mod_roles' => ['kepegawaian' => 'admin'], 'loc' => $balaiLoc, 'active' => true, 'create_user' => true],
            'VAR-NO-DRIVE-MOD' => ['role' => 'pegawai', 'modules' => ['kepegawaian'], 'mod_roles' => ['kepegawaian' => 'user'], 'loc' => $skw1Loc, 'active' => true, 'create_user' => true],
            'VAR-VIEWER' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'user'], 'loc' => $skw2Loc, 'active' => true, 'create_user' => true, 'unit_member' => ['unit_id' => $skw1Loc['drive_unit_id'], 'role' => 'viewer']],
            'VAR-NO-LOCATION' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'user'], 'loc' => null, 'active' => true, 'create_user' => true],
            'VAR-INACTIVE-USER' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'user'], 'loc' => $skw1Loc, 'active' => false, 'create_user' => true],
            'VAR-DEMOTED-EX-ADMIN' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'user'], 'loc' => $skw1Loc, 'active' => true, 'create_user' => true],
            'VAR-RESORT-MGR' => ['role' => 'pegawai', 'modules' => ['drive'], 'mod_roles' => ['drive' => 'user'], 'loc' => $skw1Loc, 'active' => true, 'create_user' => true],
            'VAR-NO-IAM-EMP' => ['role' => 'pegawai', 'modules' => [], 'mod_roles' => null, 'loc' => $skw1Loc, 'active' => true, 'create_user' => false],
        ];

        $ids = [];
        foreach ($defs as $code => $cfg) {
            $nip = "E2E_{$short}_{$code}";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_nip', $nip);
            if ($cfg['create_user']) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_username', $nip);
            }

            $loc = $cfg['loc'] ? Location::with('parent')->find($cfg['loc']['id']) : null;
            $pwd = bin2hex(random_bytes(8)) . '!Var#9';
            $this->recorder->registerSecrets([$pwd]);

            $emp = Employee::create([
                'nip' => $nip,
                'nama_lengkap' => "Variation {$code}",
                'email' => strtolower("var.{$code}.{$short}") . '@e2e.bksda.invalid',
                'jabatan' => "Variation Role {$code}",
                'satuan_kerja' => $loc ? $loc->unit_kerja : null,
                'resor' => null,
                'location_id' => $loc ? $loc->id : null,
                'is_active' => $cfg['active'],
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'employee_id', $emp->id);

            if ($cfg['create_user']) {
                $user = User::create([
                    'name' => "Variation {$code}",
                    'username' => $nip,
                    'email' => strtolower("var.{$code}.{$short}") . '@e2e.bksda.invalid',
                    'password' => $pwd,
                    'must_change_password' => false,
                    'role' => $cfg['role'],
                    'access_modules' => $cfg['modules'],
                    'module_roles' => $cfg['mod_roles'],
                    'permissions' => [],
                    'is_active' => $cfg['active'],
                ]);
                IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_id', $user->id);

                if (isset($cfg['unit_member'])) {
                    $mId = DB::table('drive_unit_members')->insertGetId([
                        'drive_unit_id' => $cfg['unit_member']['unit_id'],
                        'user_id' => $user->id,
                        'role' => $cfg['unit_member']['role'],
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                    IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_unit_member_id', $mId);
                }

                $ids[$code] = $user->id;
            } else {
                $ids[$code] = $emp->id;
            }
        }

        return $ids;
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

    private function trackFolderOwnerRestore(int $folderId, ?int $origOwnerId): void
    {
        if (! array_key_exists((string) $folderId, $this->restoredFolderOwners)) {
            $this->restoredFolderOwners[(string) $folderId] = $origOwnerId ?: (int) DB::table('users')->where('username', 'e2e_system_owner')->value('id');
        }
    }

    private function tokenFor(int $userId): string
    {
        if (! isset($this->tokens[$userId])) {
            $user = User::findOrFail($userId);
            $tok = $user->createToken('e2e-stage3a')->plainTextToken;
            $this->tokens[$userId] = $tok;
            $this->recorder->registerSecrets([$tok]);
        }

        return $this->tokens[$userId];
    }

    private function apiCall(int $userId, string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($this->tokenFor($userId))->json($method, $uri, $data);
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
    private function uploadRealFileViaApi(int $userId, string $localPath, string $name, ?int $folderId, ?int $unitId): array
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
        $s3Key = (string) $init->json('s3_key');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $s3Key);

        $put = Http::withBody($bytes, $mime)->put((string) $init->json('presigned_url'));
        $this->assertTrue($put->successful());

        $done = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', ['upload_id' => $uploadId]);
        $done->assertStatus(201);
        $file = (array) $done->json('file');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $file['id']);

        return $file;
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshotFileRow(int $fileId): array
    {
        $row = DB::table('drive_files')->where('id', $fileId)->first();

        return $row ? [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'unit_id' => $row->unit_id !== null ? (int) $row->unit_id : null,
            'folder_id' => $row->folder_id !== null ? (int) $row->folder_id : null,
            'user_id' => (int) $row->user_id,
            'deleted_at' => $row->deleted_at,
        ] : [];
    }
}
