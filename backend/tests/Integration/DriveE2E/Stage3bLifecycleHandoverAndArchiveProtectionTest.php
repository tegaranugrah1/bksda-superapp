<?php

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeHistory;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\OrganizationDiscovery;
use Tests\Support\DriveE2E\Stage3aEvidenceRecorder;
use Tests\Support\DriveE2E\Stage3bTestHelpers;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Stage 3B TO-BE Suite 2:
 * - Mutasi pegawai mencabut privilege lama & role `office_admin` saat pindah unit / pindah ke resor
 * - Penonaktifan pegawai fail-closed seketika (tokens, unit members, public shares)
 * - Handover ter-scope per kantor (tidak lintas kantor, kecualikan arsip resmi terkunci, anti-hijack lokasi pasca-nonaktif, MANUAL_REVIEW_REQUIRED ambigu)
 * - Kebijakan Lokasi Nonaktif (bekukan write termasuk admin, baca historis hanya admin kantor terkait/Super Admin, cabut public share, evakuasi admin)
 * - Proteksi Arsip Resmi Kedinasan (Cuti & Surat Tugas terkunci mutlak, SHA-256, kerahasiaan Cuti vs ST)
 */
class Stage3bLifecycleHandoverAndArchiveProtectionTest extends TestCase
{
    use Stage3bTestHelpers;

    /** @var array<string, bool> */
    private array $restoredLocationActive = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
    }

    #[Test]
    public function stage3b_enforces_mutation_deactivation_scoped_handover_inactive_location_and_archive_locks(): void
    {
        $this->runId = 'stage3b_life_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder('lifecycle-handover-archive', $this->runId, 'stage3b');
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        $auditCursor = (int) (DB::table('audit_logs')->max('id') ?? 0);
        $folderCursor = (int) (DB::table('drive_folders')->max('id') ?? 0);
        $fileCursor = (int) (DB::table('drive_files')->max('id') ?? 0);
        $shareCursor = (int) (DB::table('drive_shares')->max('id') ?? 0);
        $historyCursor = (int) (DB::table('kpg_employee_histories')->max('id') ?? 0);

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
            $admBalai = $accounts['ADM-BALAI'];
            $admSkw1 = $accounts['ADM-SKW1'];
            $admSkw2 = $accounts['ADM-SKW2'];
            $uBalai1 = $accounts['USR-BALAI-1'];
            $uSkw1 = $accounts['USR-SKW1-1'];
            $uSkw1Spare = $accounts['USR-SKW1-2'];
            $uSkw2 = $accounts['USR-SKW2-1'];
            $uNonaktif = $accounts['TMP-03'];

            $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
            $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
            $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
            $nonaktifUnitId = (int) $topology['resorts'][$uNonaktif['location_code']]['drive_unit_id'];

            // -----------------------------------------------------------------
            // 1. Mutasi pegawai SKW I -> Resor mencabut `office_admin` & IAM `module_roles.drive`, mutasi antar unit mencabut share & ownership
            // -----------------------------------------------------------------
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ])->assertStatus(200);

            $skw1MutDir = $this->createFolderViaApi((int) $uSkw1['user_id'], "E2E_MUT_{$this->runId}", null, $skw1UnitId);
            $skw1MutFile = $this->uploadRealFileViaApi((int) $uSkw1['user_id'], $fixtures['txt_valid']['path'], 'skw1-mut.txt', $skw1MutDir['id'], $skw1UnitId);

            // Mutasi uSkw1 dari kantor SKW I ke Resor 01 -> office_admin & IAM module_roles.drive SKW I WAJIB tercabut
            $skw1ResortCode = null;
            foreach ($topology['resorts'] as $code => $entry) {
                if ((int) $entry['drive_unit_id'] === $skw1UnitId) {
                    $skw1ResortCode = $code;
                    break;
                }
            }
            $this->assertNotNull($skw1ResortCode);

            $empSkw1 = Employee::findOrFail($uSkw1['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSkw1->id}", [
                'nama_lengkap' => $empSkw1->nama_lengkap,
                'nip' => $empSkw1->nip,
                'satuan_kerja' => 'Seksi KSDA Wilayah I Berau',
                'resor' => $skw1ResortCode,
                'is_active' => true,
            ])->assertStatus(200);

            DriveAccess::clearCache();
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSkw1['user_id']), $skw1UnitId));
            $this->assertNotSame('admin', User::findOrFail($uSkw1['user_id'])->module_roles['drive'] ?? 'user');
            $this->assertDatabaseMissing('drive_unit_members', [
                'drive_unit_id' => $skw1UnitId,
                'user_id' => $uSkw1['user_id'],
                'role' => DriveAccess::ROLE_OFFICE_ADMIN,
            ]);

            // Tunjuk uSkw1Spare sebagai Admin Kantor SKW I via IAM lalu mutasi ke SKW II -> office_admin, IAM drive=admin & share SKW I tercabut (tanpa auto-promosi di SKW II)
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSkw1Spare['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $skw1UnitId,
            ])->assertStatus(200);

            $shareIdRes = $this->apiCall((int) $admSkw1['user_id'], 'POST', "/api/drive/files/{$skw1MutFile['id']}/shares", [
                'share_type' => 'internal',
                'target_type' => 'user',
                'target_id' => (int) $uSkw1Spare['user_id'],
                'role' => 'editor',
            ])->assertStatus(201);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $shareIdRes->json('share.id'));

            $empSpare = Employee::findOrFail($uSkw1Spare['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpare->id}", [
                'nama_lengkap' => $empSpare->nama_lengkap,
                'nip' => $empSpare->nip,
                'satuan_kerja' => 'Seksi KSDA Wilayah II Tenggarong',
                'resor' => null,
                'is_active' => true,
            ])->assertStatus(200);

            DriveAccess::clearCache();
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSkw1Spare['user_id']), $skw1UnitId));
            $this->assertFalse(DriveAccess::isOfficeAdministrator(User::findOrFail($uSkw1Spare['user_id']), $skw2UnitId));
            $this->assertNotSame('admin', User::findOrFail($uSkw1Spare['user_id'])->module_roles['drive'] ?? 'user');
            $this->assertDatabaseMissing('drive_shares', ['id' => (int) $shareIdRes->json('share.id')]);
            $this->apiCall((int) $uSkw1Spare['user_id'], 'GET', "/api/drive?space={$skw1UnitId}")->assertStatus(403);
            $this->apiCall((int) $uSkw1Spare['user_id'], 'GET', "/api/drive?space={$skw2UnitId}")->assertStatus(200);

            // -----------------------------------------------------------------
            // 2. Penonaktifan pegawai & Handover Scoped per Kantor + Arsip Cuti/ST Terkunci
            // -----------------------------------------------------------------
            $personalFolder = $this->createFolderViaApi((int) $uNonaktif['user_id'], "E2E_PRIV_HO_{$this->runId}", null, null);
            $personalFile = $this->uploadRealFileViaApi((int) $uNonaktif['user_id'], $fixtures['txt_valid']['path'], 'personal-ho.txt', $personalFolder['id'], null);

            $pubBeforeDeact = $this->apiCall((int) $uNonaktif['user_id'], 'POST', "/api/drive/files/{$personalFile['id']}/shares", [
                'share_type' => 'public',
            ])->assertStatus(201);
            $pubHoToken = (string) $pubBeforeDeact->json('share.token');
            $this->recorder->registerSecrets([$pubHoToken]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $pubBeforeDeact->json('share.id'));

            // Terbitkan juga token Sanctum aktif & dokumen Cuti resmi milik TMP-03
            $staleTok = User::findOrFail($uNonaktif['user_id'])->createToken('stale-before-deact')->plainTextToken;
            $this->recorder->registerSecrets([$staleTok]);

            $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
            $pdfSha = hash('sha256', $pdfBytes);
            $cutiRelNonaktif = "cuti_scans/surat_izin/e2e-ho-{$this->runId}.pdf";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $cutiRelNonaktif);
            Storage::disk('local')->put($cutiRelNonaktif, $pdfBytes);

            $leaveNonaktif = EmployeeLeaveRequest::create([
                'employee_id' => $uNonaktif['employee_id'],
                'nomor_pengajuan' => 'E2E-CUTI-HO-' . random_int(100, 999),
                'tanggal_pengajuan' => date('Y-m-d'),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'Uji Stage 3B Archive Lock',
                'jumlah_hari' => 1,
                'tanggal_mulai' => date('Y-m-d'),
                'tanggal_selesai' => date('Y-m-d'),
                'alamat_menjalankan_cuti' => 'Samarinda',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $cutiRelNonaktif,
                'scan_surat_izin_nama' => 'SK-Cuti-Nonaktif.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $leaveNonaktif->id);
            ArchiveOfficialDocument::dispatchSync('cuti', $leaveNonaktif->id, 'local', $cutiRelNonaktif, 'SK-Cuti-Nonaktif.pdf', null, (int) $uNonaktif['user_id'], true);

            $cutiArchiveFile = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leaveNonaktif->id)->firstOrFail();
            $this->assertTrue((bool) $cutiArchiveFile->is_locked_archive);
            $this->assertNull($cutiArchiveFile->user_id);
            $this->assertSame($nonaktifUnitId, (int) $cutiArchiveFile->archive_owner_office_id);
            $this->assertSame($pdfSha, $cutiArchiveFile->content_sha256);

            // Nonaktifkan TMP-03 via API Kepegawaian -> token & share publik wajib dicabut seketika
            $empNonaktif = Employee::findOrFail($uNonaktif['employee_id']);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empNonaktif->id}", [
                'nama_lengkap' => $empNonaktif->nama_lengkap,
                'nip' => $empNonaktif->nip,
                'satuan_kerja' => $empNonaktif->satuan_kerja,
                'resor' => $empNonaktif->resor,
                'is_active' => false,
            ])->assertStatus(200);

            $this->assertSame(0, DB::table('personal_access_tokens')->where('tokenable_id', $uNonaktif['user_id'])->count());
            $this->anonApiCall('GET', "/api/drive/s/{$pubHoToken}")->assertStatus(404);
            $this->app['auth']->forgetGuards();
            $this->withToken($staleTok)->getJson('/api/drive?space=my')->assertStatus(401);

            // Uji anti-hijack: jika ada history edit location_id ke kantor lain SETELAH nonaktif, scope tetap nonaktifUnitId
            EmployeeHistory::create([
                'employee_id' => $empNonaktif->id,
                'user_id' => $sa01['user_id'],
                'action' => 'UPDATE_BIODATA',
                'changes' => [
                    'location_id' => [
                        'old' => $empNonaktif->location_id,
                        'new' => $topology['offices']['balai-samarinda']['id'],
                    ],
                ],
                'created_at' => now()->addMinute(),
            ]);
            Employee::whereKey($empNonaktif->id)->update(['location_id' => $topology['offices']['balai-samarinda']['id']]);

            // Tentukan admin kantor pemilik sah vs admin kantor lain (nonaktifUnitId umumnya SKW II untuk resor_10)
            $owningAdmin = collect([$admBalai, $admSkw1, $admSkw2, $accounts['ADM-SKW3']])
                ->first(fn ($a) => (int) $topology['offices'][$a['location_code']]['drive_unit_id'] === $nonaktifUnitId);
            $wrongAdmin = ((int) $admBalai['user_id'] === (int) $owningAdmin['user_id']) ? $admSkw1 : $admBalai;
            $this->assertNotNull($owningAdmin);

            // Admin kantor yang tidak berhak melihat daftar nonaktif -> tidak muncul & handover -> 403
            $wrongList = $this->apiCall((int) $wrongAdmin['user_id'], 'GET', '/api/drive/admin/inactive-owners')->assertStatus(200);
            $this->assertFalse(collect($wrongList->json('data'))->contains('id', $uNonaktif['user_id']));
            $this->apiCall((int) $wrongAdmin['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uNonaktif['user_id'],
                'to_user_id' => (int) $wrongAdmin['user_id'],
                'destination_unit_id' => (int) $topology['offices'][$wrongAdmin['location_code']]['drive_unit_id'],
            ])->assertStatus(403);

            // Admin kantor pemilik sah mencoba handover lintas unit ke wrong unit -> 403
            $this->apiCall((int) $owningAdmin['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uNonaktif['user_id'],
                'to_user_id' => (int) $owningAdmin['user_id'],
                'destination_unit_id' => (int) $topology['offices'][$wrongAdmin['location_code']]['drive_unit_id'],
            ])->assertStatus(403);

            // Handover sah ke unit yang dikelola owningAdmin -> 200 & arsip cuti resmi tidak ikut terbawa
            $hoRes = $this->apiCall((int) $owningAdmin['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => (int) $uNonaktif['user_id'],
                'to_user_id' => (int) $owningAdmin['user_id'],
                'destination_unit_id' => $nonaktifUnitId,
            ]);
            $hoRes->assertStatus(200);
            $this->assertSame(1, (int) $hoRes->json('moved.files'));
            $this->assertSame($nonaktifUnitId, (int) DriveFile::findOrFail($personalFile['id'])->unit_id);
            $this->assertNull(DriveFile::findOrFail($cutiArchiveFile->id)->user_id);
            $this->assertTrue((bool) DriveFile::findOrFail($cutiArchiveFile->id)->is_locked_archive);

            // Owner nonaktif ambigu tanpa riwayat lokasi -> 422 MANUAL_REVIEW_REQUIRED bagi Admin Kantor
            $ambigUser = User::create([
                'name' => 'Ambiguous Inactive User E2E',
                'username' => 'ambig_' . bin2hex(random_bytes(3)),
                'email' => 'ambig_' . bin2hex(random_bytes(3)) . '@e2e.bksda.invalid',
                'password' => Hash::make(bin2hex(random_bytes(16))),
                'role' => 'pegawai',
                'is_active' => false,
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'user_id', $ambigUser->id);
            $ambigFile = DriveFile::create([
                'unit_id' => null,
                'user_id' => $ambigUser->id,
                'name' => 'ambig.txt',
                's3_key' => "personal/{$ambigUser->id}/ambig.txt",
                'size_bytes' => 12,
                'mime_type' => 'text/plain',
            ]);
            Storage::disk('drive')->put($ambigFile->s3_key, 'ambig-sample');
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $ambigFile->id);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $ambigFile->s3_key);

            $ambigHo = $this->apiCall((int) $admBalai['user_id'], 'POST', '/api/drive/admin/handover-personal', [
                'from_user_id' => $ambigUser->id,
                'to_user_id' => (int) $admBalai['user_id'],
                'destination_unit_id' => $balaiUnitId,
            ]);
            $ambigHo->assertStatus(422);
            $this->assertStringContainsString('MANUAL_REVIEW_REQUIRED', (string) $ambigHo->json('message'));

            // -----------------------------------------------------------------
            // 3. Kebijakan Lokasi Nonaktif: Freeze Write, Revoke Public Share, Historical Read, Evacuation
            // -----------------------------------------------------------------
            $tuLocId = (string) $topology['rooms']['ruang_tu']['id'];
            $tuFolderId = (int) $topology['folders_by_code']['ruang_tu']['id'];
            $this->restoredLocationActive[$tuLocId] = true;

            $tuFile = $this->uploadRealFileViaApi((int) $uBalai1['user_id'], $fixtures['txt_valid']['path'], 'dok-tu.txt', $tuFolderId, $balaiUnitId);
            $balaiActiveDir = $this->createFolderViaApi((int) $admBalai['user_id'], "E2E_BALAI_EVAC_{$this->runId}", null, $balaiUnitId);

            // Buat public share saat lokasi masih aktif & non-restricted
            $tuPubRes = $this->apiCall((int) $uBalai1['user_id'], 'POST', "/api/drive/files/{$tuFile['id']}/shares", [
                'share_type' => 'public',
            ]);
            $tuPubRes->assertStatus(201);
            $tuPubToken = (string) $tuPubRes->json('share.token');
            $this->recorder->registerSecrets([$tuPubToken]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $tuPubRes->json('share.id'));

            // Nonaktifkan ruang_tu via Master Lokasi API -> public share tercabut, write beku termasuk untuk Admin & Super Admin
            $tuLoc = Location::findOrFail($tuLocId);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$tuLoc->id}", [
                'parent_id' => $tuLoc->parent_id,
                'location_type' => $tuLoc->location_type,
                'name' => $tuLoc->name,
                'code' => $tuLoc->code,
                'is_restricted' => $tuLoc->is_restricted,
                'is_active' => false,
            ])->assertStatus(200);

            $this->anonApiCall('GET', "/api/drive/s/{$tuPubToken}")->assertStatus(404);
            $this->apiCall((int) $uBalai1['user_id'], 'GET', "/api/drive?space={$balaiUnitId}&folder_id={$tuFolderId}")->assertStatus(403);
            $this->apiCall((int) $uBalai1['user_id'], 'GET', "/api/drive/files/{$tuFile['id']}/url")->assertStatus(403);

            // Write diblokir bahkan untuk Super Admin & Admin Kantor Balai; Read historis tetap 200
            $this->apiCall((int) $admBalai['user_id'], 'GET', "/api/drive/files/{$tuFile['id']}/url")->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$tuFile['id']}/url")->assertStatus(200);
            $this->apiCall((int) $admBalai['user_id'], 'PUT', "/api/drive/file/{$tuFile['id']}/rename", ['name' => 'ubah.txt'])->assertStatus(403);
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/drive/file/{$tuFile['id']}/rename", ['name' => 'ubah.txt'])->assertStatus(403);

            // Prosedur evakuasi sah: Admin Kantor Balai memindahkan berkas dari lokasi nonaktif ke folder aktif Balai -> 200
            $this->apiCall((int) $admBalai['user_id'], 'POST', "/api/drive/files/{$tuFile['id']}/move", [
                'destination_folder_id' => $balaiActiveDir['id'],
            ])->assertStatus(200);
            $this->assertSame($balaiActiveDir['id'], (int) DriveFile::findOrFail($tuFile['id'])->folder_id);

            // Aktifkan kembali ruang_tu -> pulih normal
            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/locations/{$tuLoc->id}", [
                'parent_id' => $tuLoc->parent_id,
                'location_type' => $tuLoc->location_type,
                'name' => $tuLoc->name,
                'code' => $tuLoc->code,
                'is_restricted' => $tuLoc->is_restricted,
                'is_active' => true,
            ])->assertStatus(200);

            // -----------------------------------------------------------------
            // 4. Proteksi Mutlak Arsip Resmi + Kerahasiaan Cuti vs Surat Tugas
            // -----------------------------------------------------------------
            // Cuti milik SKW I pegawai kantor (non-Kepegawaian ADM-SKW1 ditolak 403; Kepegawaian admin & pemilik & SA-01 200)
            $cutiSkw2Rel = "cuti_scans/surat_izin/e2e-skw2-{$this->runId}.pdf";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $cutiSkw2Rel);
            Storage::disk('local')->put($cutiSkw2Rel, $pdfBytes);
            $leaveSkw2 = EmployeeLeaveRequest::create([
                'employee_id' => $uSkw2['employee_id'],
                'nomor_pengajuan' => 'E2E-CUTI-SKW2-' . random_int(100, 999),
                'tanggal_pengajuan' => date('Y-m-d'),
                'jenis_cuti' => 'Cuti Tahunan',
                'alasan_cuti' => 'Uji Kerahasiaan Cuti',
                'jumlah_hari' => 1,
                'tanggal_mulai' => date('Y-m-d'),
                'tanggal_selesai' => date('Y-m-d'),
                'alamat_menjalankan_cuti' => 'Tenggarong',
                'status' => 'DISETUJUI',
                'scan_surat_izin_path' => $cutiSkw2Rel,
                'scan_surat_izin_nama' => 'SK-Cuti-SKW2.pdf',
            ]);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $leaveSkw2->id);
            ArchiveOfficialDocument::dispatchSync('cuti', $leaveSkw2->id, 'local', $cutiSkw2Rel, 'SK-Cuti-SKW2.pdf', null, (int) $uSkw2['user_id'], true);
            $cutiSkw2File = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $leaveSkw2->id)->firstOrFail();

            // Admin Kantor SKW II non-Kepegawaian TIDAK dapat membaca Cuti pegawai SKW II (403)
            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/drive/files/{$cutiSkw2File->id}/url")->assertStatus(403);
            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive/files/{$cutiSkw2File->id}/url")->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$cutiSkw2File->id}/url")->assertStatus(200);

            // Surat Tugas milik SKW II (disetujui & ditugaskan ke uSkw2)
            $stRel = "surat_tugas/e2e-st-{$this->runId}.pdf";
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $stRel);
            Storage::disk('local')->put($stRel, $pdfBytes);
            $letter = AssignmentLetter::create([
                'nomor_surat' => 'ST-E2E-' . random_int(100, 999),
                'maksud_tujuan' => 'Patroli Hutan E2E',
                'tanggal_mulai' => date('Y-m-d'),
                'tanggal_selesai' => date('Y-m-d'),
                'tempat_tujuan' => 'Tenggarong',
                'sumber_dana' => 'dipa',
                'status' => 'approved',
                'file_surat_path' => $stRel,
                'created_by' => (int) $admSkw2['user_id'],
            ]);
            $letter->employees()->attach($uSkw2['employee_id']);
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', $letter->id);
            ArchiveOfficialDocument::dispatchSync('surat_tugas', $letter->id, 'local', $stRel, "ST-{$letter->nomor_surat}.pdf", null, (int) $admSkw2['user_id'], true);

            $stArchiveFile = DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $letter->id)->firstOrFail();
            $stFolder = DriveFolder::findOrFail($stArchiveFile->folder_id);
            $this->assertTrue((bool) $stArchiveFile->is_locked_archive);
            $this->assertSame($skw2UnitId, (int) $stArchiveFile->archive_owner_office_id);

            // Visibilitas ST: ditugaskan (uSkw2), Admin Kantor SKW II, & SA-01 boleh baca; Admin SKW I ditolak
            $this->apiCall((int) $uSkw2['user_id'], 'GET', "/api/drive/files/{$stArchiveFile->id}/url")->assertStatus(200);
            $this->apiCall((int) $admSkw2['user_id'], 'GET', "/api/drive/files/{$stArchiveFile->id}/url")->assertStatus(200);
            $this->apiCall((int) $sa01['user_id'], 'GET', "/api/drive/files/{$stArchiveFile->id}/url")->assertStatus(200);
            $this->apiCall((int) $admSkw1['user_id'], 'GET', "/api/drive/files/{$stArchiveFile->id}/url")->assertStatus(403);

            // Mutlak terkunci terhadap rename, move, trash, transfer, share, bahkan bagi Super Admin & Admin Kantor
            foreach ([$sa01['user_id'], $admSkw2['user_id'], $uSkw2['user_id']] as $actorId) {
                $this->apiCall((int) $actorId, 'PUT', "/api/drive/file/{$stArchiveFile->id}/rename", ['name' => 'tamper.pdf'])->assertStatus(403);
                $this->apiCall((int) $actorId, 'DELETE', "/api/drive/file/{$stArchiveFile->id}")->assertStatus(403);
                $this->apiCall((int) $actorId, 'DELETE', "/api/drive/folder/{$stFolder->id}")->assertStatus(403);
                $this->apiCall((int) $actorId, 'POST', "/api/drive/files/{$stArchiveFile->id}/shares", ['share_type' => 'public'])->assertStatus(403);
                $this->apiCall((int) $actorId, 'POST', "/api/drive/file/{$stArchiveFile->id}/transfer-ownership", ['target_user_id' => (int) $sa01['user_id']])->assertStatus(403);
            }

            // Simulasikan soft-delete DB langsung -> purge-trash wajib tetap melindungi arsip resmi
            $stArchiveFile->update(['deleted_at' => now()->subDays(60)]);
            Artisan::call('drive:purge-trash', ['--days' => 30]);
            $this->assertNotNull(DriveFile::withTrashed()->find($stArchiveFile->id));
            $stArchiveFile->update(['deleted_at' => null]);

            $this->recorder->record([
                'tc_id' => 'TC-3B-LIFECYCLE-ARCHIVE-LOCK',
                'req_ref' => 'Mutation + Deactivation + Scoped Handover + Inactive Location + Official Archives',
                'to_be_status' => 'PASS',
                'actor' => 'SA-01 / Admin Kantor / Pegawai',
                'endpoint' => 'Employees / Locations / Handover / AutoArchive / Drive',
                'http_status' => 200,
                'notes' => 'Seluruh kontrol lifecycle, handover, lokasi nonaktif, dan arsip resmi kedinasan terverifikasi.',
            ]);

            $this->recorder->flush(['suite_status' => 'PASSED']);
        } finally {
            foreach ($this->restoredLocationActive as $locId => $wasActive) {
                Location::whereKey($locId)->update(['is_active' => $wasActive]);
                Location::find($locId)?->syncDriveFolder();
            }
            if ($historyCursor > 0) {
                DB::table('kpg_employee_histories')->where('id', '>', $historyCursor)->delete();
            }
            if ($this->runId !== '') {
                $this->registerPostCursorResources($auditCursor, $folderCursor, $fileCursor, $shareCursor);
                IntegrityAndCleanupService::cleanupRun($this->runId, true);
                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($integrity['clean'], 'Post-run integrity harus clean: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Post-run quotas harus consistent: ' . json_encode($quotas));
    }
}
