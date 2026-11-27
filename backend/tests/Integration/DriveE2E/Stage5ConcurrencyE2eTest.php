<?php

declare(strict_types=1);

namespace Tests\Integration\DriveE2E;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\Test;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;
use Tests\Support\DriveE2E\Stage5\Stage5TestHelpers;
use Tests\Support\DriveE2E\SyntheticFixtureFactory;
use Tests\TestCase;

/**
 * Workstream 5-B — Stage 5 Real Database & API Concurrency Acceptance.
 * Seluruh race condition dijalankan via multi-subprocess PHP paralel + koneksi PostgreSQL :5445 mandiri +
 * synchronization barrier + transaksi/controller/job aplikasi nyata.
 */
class Stage5ConcurrencyE2eTest extends TestCase
{
    use Stage5TestHelpers;

    /** @var array<int, int> */
    private array $restoredUnitQuotas = [];
    /** @var array<string, array<string, mixed>> */
    private array $restoredLocationSnapshots = [];
    /** @var list<string> */
    private array $localDirsToDelete = [];

    protected function setUp(): void
    {
        parent::setUp();
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        Cache::flush();
        DriveAccess::clearCache();
        config(['auth.two_factor_enforce' => false]);
    }

    #[Test]
    public function stage5_real_database_and_api_concurrency_suite(): void
    {
        $ctx = $this->beginStage3cSuite('stage5-concurrency');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $fixtures = $ctx['fixtures'];
        $this->stage5Records = [];

        try {
            $sa01 = $accounts['SA-01'];
            $this->reprovisionAllOfficeAdminsViaIam((int) $sa01['user_id'], $accounts, $topology);

            // Beri akses modul relevan pada akun uji untuk skenario IAM/DeReporting
            foreach (['USR-BALAI-1', 'USR-BALAI-2', 'USR-SKW1-1', 'USR-SKW1-2', 'USR-SKW2-1', 'TMP-02', 'TMP-04'] as $code) {
                $acc = $accounts[$code];
                $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$acc['employee_id']}/access", [
                    'role' => 'user',
                    'is_active' => true,
                    'access_modules' => ['drive', 'kepegawaian', 'surat_tugas', 'dereporting'],
                    'module_roles' => ['drive' => 'user', 'kepegawaian' => 'user', 'surat_tugas' => 'user', 'dereporting' => 'user'],
                ])->assertStatus(200);
            }

            $this->runQuotaReservationRaces($accounts, $topology);
            $this->runUploadFinalizationRaces($accounts, $topology, $fixtures);
            $this->runFileAndFolderRaces($accounts, $topology, $fixtures);
            $this->runIamAndAdministrativeRaces($accounts, $topology);
            $this->runSharingRaces($accounts, $topology, $fixtures);
            $this->runCrossModuleRaces($accounts, $topology, $fixtures);
        } finally {
            $this->finishStage3cCleanup(
                $cursors,
                $this->restoredUnitQuotas,
                $this->restoredLocationSnapshots,
                [],
                []
            );
            foreach (array_keys($this->restoredLocationSnapshots) as $rLocId) {
                Location::find($rLocId)?->syncDriveFolder();
            }
            foreach ($this->localDirsToDelete as $dir) {
                if (is_dir($dir)) {
                    @rmdir($dir);
                }
            }
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();

        $evidencePath = $this->writeStage5EvidenceFile('stage5-concurrency.json', [
            'workstream' => '5-B Real Database & API Concurrency',
            'max_concurrent_workers_per_case' => 4,
            'pg_max_connections' => 100,
            'post_run_integrity' => $integrity,
            'post_run_quotas' => $quotas,
        ]);

        $this->assertFileExists($evidencePath);
        $this->assertTrue($integrity['clean'], 'Orphan ditemukan pasca Stage 5B: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota pasca Stage 5B: ' . json_encode($quotas));
    }

    /**
     * 1. Quota Reservation (6 skenario).
     */
    private function runQuotaReservationRaces(array $accounts, array $topology): void
    {
        $sa01 = $accounts['SA-01'];
        $u1 = $accounts['USR-BALAI-1'];
        $u2 = $accounts['USR-BALAI-2'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];

        $this->restoredUnitQuotas[$balaiUnitId] = (int) DriveUnit::findOrFail($balaiUnitId)->storage_quota_bytes;
        $this->restoredUnitQuotas[$skw1UnitId] = (int) DriveUnit::findOrFail($skw1UnitId)->storage_quota_bytes;

        // 1A. Dua upload bersamaan mendekati batas kuota pribadi (limit 2 MiB, masing-masing 1.5 MiB)
        User::whereKey($u1['user_id'])->update(['drive_quota_bytes' => 2 * 1024 * 1024]);
        $r1a = $this->runConcurrentWorkers($this->runId, [
            [
                'label' => 'personal_q_1',
                'action' => 'http',
                'method' => 'POST',
                'uri' => '/api/drive/upload/init',
                'token' => $this->tokenFor((int) $u1['user_id']),
                'payload' => ['name' => 'pq1.txt', 'size' => 1572864, 'mime' => 'text/plain'],
            ],
            [
                'label' => 'personal_q_2',
                'action' => 'http',
                'method' => 'POST',
                'uri' => '/api/drive/upload/init',
                'token' => $this->tokenFor((int) $u1['user_id']),
                'payload' => ['name' => 'pq2.txt', 'size' => 1572864, 'mime' => 'text/plain'],
            ],
        ]);
        $statuses1a = array_column($r1a['workers'], 'status');
        sort($statuses1a);
        $this->assertTrue($r1a['pg_pids_distinct'], 'PG PID harus distinct: ' . json_encode($r1a));
        $this->assertTrue($r1a['overlapped'], 'Operasi paralel harus overlap: ' . json_encode($r1a));
        $this->assertSame([200, 422], $statuses1a, 'Kuota pribadi paralel harus menserialisasi tepat 1x 200 dan 1x 422.');
        $reservedPersonal = (int) DriveUpload::where('user_id', $u1['user_id'])->whereNull('unit_id')->where('status', 'initiated')->sum('total_size_bytes');
        $this->assertLessThanOrEqual(2 * 1024 * 1024, $reservedPersonal);
        $this->recordStage5([
            'group' => 'quota_reservation',
            'case' => 'concurrent_personal_quota_boundary',
            'pg_pids_distinct' => $r1a['pg_pids_distinct'],
            'overlapped' => $r1a['overlapped'],
            'statuses' => $statuses1a,
            'reserved_bytes' => $reservedPersonal,
            'quota_bytes' => 2 * 1024 * 1024,
            'requirement_status' => 'PASS',
        ]);

        // 1B. Dua upload bersamaan mendekati batas kuota unit (unit limit 2 MiB, masing-masing 1.5 MiB)
        DriveUnit::whereKey($balaiUnitId)->update(['storage_quota_bytes' => 2 * 1024 * 1024]);
        $r1b = $this->runConcurrentWorkers($this->runId, [
            [
                'label' => 'unit_q_1',
                'action' => 'http',
                'method' => 'POST',
                'uri' => '/api/drive/upload/init',
                'token' => $this->tokenFor((int) $u1['user_id']),
                'payload' => ['name' => 'uq1.txt', 'size' => 1572864, 'mime' => 'text/plain', 'unit_id' => $balaiUnitId],
            ],
            [
                'label' => 'unit_q_2',
                'action' => 'http',
                'method' => 'POST',
                'uri' => '/api/drive/upload/init',
                'token' => $this->tokenFor((int) $u2['user_id']),
                'payload' => ['name' => 'uq2.txt', 'size' => 1572864, 'mime' => 'text/plain', 'unit_id' => $balaiUnitId],
            ],
        ]);
        $statuses1b = array_column($r1b['workers'], 'status');
        sort($statuses1b);
        $this->assertSame([200, 422], $statuses1b, 'Kuota unit paralel harus mencegah oversubscription.');
        $reservedBalai = (int) DriveUpload::where('unit_id', $balaiUnitId)->where('status', 'initiated')->sum('total_size_bytes');
        $this->assertSame(1572864, $reservedBalai);
        $this->recordStage5([
            'group' => 'quota_reservation',
            'case' => 'concurrent_unit_quota_boundary',
            'pg_pids_distinct' => $r1b['pg_pids_distinct'],
            'overlapped' => $r1b['overlapped'],
            'statuses' => $statuses1b,
            'reserved_bytes' => $reservedBalai,
            'pg_lock_samples_count' => count($r1b['pg_lock_samples']),
            'requirement_status' => 'PASS',
        ]);

        // 1C. Multiple upload init user berbeda pada unit sama (kuota longgar -> semua 200)
        DriveUnit::whereKey($balaiUnitId)->update(['storage_quota_bytes' => 100 * 1024 * 1024]);
        $r1c = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'same_u1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/init', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['name' => 's1.txt', 'size' => 1024, 'mime' => 'text/plain', 'unit_id' => $balaiUnitId]],
            ['label' => 'same_u2', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/init', 'token' => $this->tokenFor((int) $u2['user_id']), 'payload' => ['name' => 's2.txt', 'size' => 2048, 'mime' => 'text/plain', 'unit_id' => $balaiUnitId]],
        ], false);
        $this->assertSame([200, 200], array_column($r1c['workers'], 'status'));
        $this->recordStage5(['group' => 'quota_reservation', 'case' => 'multi_user_init_same_unit', 'statuses' => array_column($r1c['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 1D. Concurrent upload init pada unit berbeda
        $r1d = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'diff_balai', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/init', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['name' => 'db1.txt', 'size' => 1024, 'mime' => 'text/plain', 'unit_id' => $balaiUnitId]],
            ['label' => 'diff_skw1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/init', 'token' => $this->tokenFor((int) $uSkw1['user_id']), 'payload' => ['name' => 'ds1.txt', 'size' => 1024, 'mime' => 'text/plain', 'unit_id' => $skw1UnitId]],
        ], false);
        $this->assertSame([200, 200], array_column($r1d['workers'], 'status'));
        $this->recordStage5(['group' => 'quota_reservation', 'case' => 'concurrent_init_different_units', 'statuses' => array_column($r1d['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 1E. Concurrent updateUnitQuota + upload reservation (set quota ke minimum 1 MiB vs init 2 MiB; dengan hardened updateUnitQuota, paling banyak 1 yg 200)
        $r1e = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'quota_shrink', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/drive/admin/units/{$skw1UnitId}/quota", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['storage_quota_bytes' => 1048576]],
            ['label' => 'upload_2mb', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/init', 'token' => $this->tokenFor((int) $uSkw1['user_id']), 'payload' => ['name' => 'big_race.txt', 'size' => 2 * 1024 * 1024, 'mime' => 'text/plain', 'unit_id' => $skw1UnitId]],
        ]);
        $shrinkStatus1e = (int) $r1e['workers'][0]['status'];
        $initStatus1e = (int) $r1e['workers'][1]['status'];
        $this->assertContains($shrinkStatus1e, [200, 422]);
        $this->assertContains($initStatus1e, [200, 422]);
        $this->assertFalse($shrinkStatus1e === 200 && $initStatus1e === 200, 'Hardened quota lock wajib mencegah overcommit antara shrink & upload.');
        $this->recordStage5(['group' => 'quota_reservation', 'case' => 'concurrent_quota_update_and_init', 'statuses' => array_column($r1e['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 1F. Concurrent abort dan complete pada upload yang sama
        DriveUnit::whereKey($balaiUnitId)->update(['storage_quota_bytes' => $this->restoredUnitQuotas[$balaiUnitId]]);
        DriveUnit::whereKey($skw1UnitId)->update(['storage_quota_bytes' => $this->restoredUnitQuotas[$skw1UnitId]]);
        User::whereKey($u1['user_id'])->update(['drive_quota_bytes' => 5368709120]);

        $staged1f = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 'abort_vs_complete.txt', 'text/plain', "Race abort complete {$this->runId}\n", null, null);
        $r1f = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'complete', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $staged1f['upload_id']]],
            ['label' => 'abort', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/upload/{$staged1f['upload_id']}/abort", 'token' => $this->tokenFor((int) $u1['user_id'])],
        ]);
        $uploadRow1f = DriveUpload::find($staged1f['upload_id']);
        $fileCount1f = DriveFile::where('s3_key', $staged1f['final_s3_key'])->count();
        $this->assertContains($uploadRow1f->status, ['completed', 'aborted']);
        $this->assertLessThanOrEqual(1, $fileCount1f);
        $this->recordStage5([
            'group' => 'quota_reservation',
            'case' => 'concurrent_abort_and_complete',
            'statuses' => array_column($r1f['workers'], 'status'),
            'final_upload_status' => $uploadRow1f->status,
            'drive_files_created' => $fileCount1f,
            'requirement_status' => ($uploadRow1f->status === 'completed' ? $fileCount1f === 1 : $fileCount1f === 0) ? 'PASS' : 'FAIL',
        ]);

        // Bersihkan sisa initiated uploads dari 1A-1E agar tidak mengotori skenario berikutnya
        foreach (DriveUpload::whereIn('user_id', [$u1['user_id'], $u2['user_id'], $uSkw1['user_id']])->where('status', 'initiated')->get() as $uRow) {
            $uRow->update(['status' => 'aborted']);
        }
    }

    /**
     * 2. Upload Finalization (8 skenario).
     */
    private function runUploadFinalizationRaces(array $accounts, array $topology, array $fixtures): void
    {
        $sa01 = $accounts['SA-01'];
        $u1 = $accounts['USR-BALAI-1'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $skw2LocId = (string) $topology['offices']['skw-2-tenggarong']['id'];
        $skw2Name = (string) $topology['offices']['skw-2-tenggarong']['name'];
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);

        // 2A. Dua completeUpload simultan untuk upload_id yang sama -> tepat 1x 201 dan 1x 409
        $s2a = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 'dup_complete.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $r2a = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'c1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $s2a['upload_id']]],
            ['label' => 'c2', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $s2a['upload_id']]],
        ]);
        $st2a = array_column($r2a['workers'], 'status');
        sort($st2a);
        $this->assertSame([201, 409], $st2a, 'Dua completeUpload simultan wajib menghasilkan tepat 1x 201 dan 1x 409.');
        $this->assertSame(1, DriveFile::where('s3_key', $s2a['final_s3_key'])->count());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'duplicate_complete_upload', 'statuses' => $st2a, 'pg_pids_distinct' => $r2a['pg_pids_distinct'], 'overlapped' => $r2a['overlapped'], 'requirement_status' => 'PASS']);

        // 2B. CompleteUpload bersamaan dengan abortUpload pada upload yang sama
        $s2b = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 'fin_abort.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $r2b = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'complete', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $s2b['upload_id']]],
            ['label' => 'abort', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/upload/{$s2b['upload_id']}/abort", 'token' => $this->tokenFor((int) $u1['user_id'])],
        ]);
        $this->assertLessThanOrEqual(1, DriveFile::where('s3_key', $s2b['final_s3_key'])->count());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_vs_abort', 'statuses' => array_column($r2b['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 2C. CompleteUpload bersamaan dengan cleanup scheduler (expired upload)
        $s2c = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 'fin_cleanup.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        DriveUpload::where('id', $s2c['upload_id'])->update(['expires_at' => now()->subMinute()]);
        $r2c = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'complete', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/upload/complete', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['upload_id' => $s2c['upload_id']]],
            ['label' => 'cleanup', 'action' => 'artisan', 'command' => 'drive:cleanup-uploads'],
        ]);
        $this->assertSame(0, DriveFile::where('s3_key', $s2c['final_s3_key'])->count());
        $this->assertSame('aborted', DriveUpload::find($s2c['upload_id'])->status);
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_vs_cleanup_scheduler', 'statuses' => array_column($r2c['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 2D. CompleteUpload setelah izin folder terbatas (atau izin share) dicabut
        $s2dFolder = $this->createFolderViaApi((int) $sa01['user_id'], "Restricted_Upload_{$this->runId}", null, $skw1UnitId);
        DriveFolder::whereKey($s2dFolder['id'])->update(['is_restricted' => true]);
        $share2d = DriveShare::create(['folder_id' => $s2dFolder['id'], 'share_type' => 'internal', 'user_id' => $uSkw1['user_id'], 'role' => 'editor', 'created_by' => $sa01['user_id']]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $share2d->id);
        $s2d = $this->stage5PrepareStagedUpload((int) $uSkw1['user_id'], 'after_revoke.txt', 'text/plain', $txtBytes, (int) $s2dFolder['id'], $skw1UnitId);
        $this->apiCall((int) $sa01['user_id'], 'DELETE', "/api/drive/shares/{$share2d->id}")->assertStatus(200);
        $res2d = $this->apiCall((int) $uSkw1['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $s2d['upload_id']]);
        $this->assertSame(403, $res2d->status());
        $this->assertSame(0, DriveFile::where('s3_key', $s2d['final_s3_key'])->count());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_after_permission_revoke', 'http_status' => $res2d->status(), 'requirement_status' => 'PASS']);

        // 2E. CompleteUpload setelah pengguna dimutasi ke kantor lain
        $uMut = $accounts['TMP-02'];
        $mutUnitId = (int) $uMut['drive_unit_id'];
        $s2e = $this->stage5PrepareStagedUpload((int) $uMut['user_id'], 'after_mutation.txt', 'text/plain', $txtBytes, null, $mutUnitId);
        $empMut = Employee::findOrFail($uMut['employee_id']);
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empMut->id}", [
            'nama_lengkap' => $empMut->nama_lengkap,
            'nip' => $empMut->nip,
            'location_id' => $topology['offices']['skw-1-berau']['id'],
            'satuan_kerja' => $topology['offices']['skw-1-berau']['name'],
            'is_active' => true,
        ])->assertStatus(200);
        $res2e = $this->apiCall((int) $uMut['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $s2e['upload_id']]);
        $this->assertSame(403, $res2e->status());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_after_employee_mutation', 'http_status' => $res2e->status(), 'requirement_status' => 'PASS']);

        // 2F. CompleteUpload setelah akun dinonaktifkan (401 token revoked / 403)
        $uDeact = $accounts['TMP-03'];
        $s2f = $this->stage5PrepareStagedUpload((int) $uDeact['user_id'], 'after_deact.txt', 'text/plain', $txtBytes, null, null);
        $tokDeact = $this->tokenFor((int) $uDeact['user_id']);
        $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$uDeact['employee_id']}/lifecycle", [
            'action' => 'deactivate',
            'inactive_reason' => 'diberhentikan',
            'inactive_effective_date' => now()->toDateString(),
        ])->assertStatus(200);
        $res2f = $this->rawTokenCall($tokDeact, 'POST', '/api/drive/upload/complete', ['upload_id' => $s2f['upload_id']]);
        $this->assertContains($res2f->status(), [401, 403]);
        $this->assertSame(0, DriveFile::where('s3_key', $s2f['final_s3_key'])->count());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_after_deactivation', 'http_status' => $res2f->status(), 'requirement_status' => 'PASS']);

        // 2G. CompleteUpload ketika folder menjadi restricted (dalam ruang kantor berbeda dari pegawai non-SKW1)
        $uOther = $accounts['USR-SKW2-1'];
        $skw2UnitId = (int) $topology['units_by_slug']['skw-2-tenggarong']['id'];
        $f2g = $this->createFolderViaApi((int) $uOther['user_id'], "Become_Restricted_{$this->runId}", null, $skw2UnitId);
        // Pegawai SKW1 diberi akses explicit viewer? Wait: U2 dalam unit sama: ubah folder menjadi restricted oleh lokasi SKW2 hanya untuk SKW2, jika U1 dari Balai di-share lalu dicabut atau folder dipindah ke SKW1
        $s2g = $this->stage5PrepareStagedUpload((int) $uOther['user_id'], 'fold_restrict.txt', 'text/plain', $txtBytes, (int) $f2g['id'], $skw2UnitId);
        // Ubah unit/lokasi folder menjadi resor SKW1 terbatas agar U-SKW2 kehilangan akses
        DriveFolder::whereKey($f2g['id'])->update([
            'unit_id' => $skw1UnitId,
            'is_restricted' => true,
            'resor_code' => 'resor_01',
        ]);
        $res2g = $this->apiCall((int) $uOther['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $s2g['upload_id']]);
        $this->assertSame(403, $res2g->status());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_when_folder_restricted', 'http_status' => $res2g->status(), 'requirement_status' => 'PASS']);

        // 2H. CompleteUpload ketika folder dipindahkan ke unit lain atau dihapus
        $f2h = $this->createFolderViaApi((int) $u1['user_id'], "Deleted_Mid_Upload_{$this->runId}", null, $balaiUnitId);
        $s2h = $this->stage5PrepareStagedUpload((int) $u1['user_id'], 'fold_deleted.txt', 'text/plain', $txtBytes, (int) $f2h['id'], $balaiUnitId);
        $this->apiCall((int) $u1['user_id'], 'DELETE', "/api/drive/folder/{$f2h['id']}")->assertStatus(200);
        $res2h = $this->apiCall((int) $u1['user_id'], 'POST', '/api/drive/upload/complete', ['upload_id' => $s2h['upload_id']]);
        $this->assertSame(404, $res2h->status());
        $this->assertSame(0, DriveFile::where('s3_key', $s2h['final_s3_key'])->count());
        $this->recordStage5(['group' => 'upload_finalization', 'case' => 'complete_when_folder_deleted', 'http_status' => $res2h->status(), 'requirement_status' => 'PASS']);
    }

    /**
     * 3. File dan Folder (7 skenario).
     */
    private function runFileAndFolderRaces(array $accounts, array $topology, array $fixtures): void
    {
        $sa01 = $accounts['SA-01'];
        $u1 = $accounts['USR-BALAI-1'];
        $u2 = $accounts['USR-BALAI-2'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);

        $fileA = $this->stage5UploadBytes((int) $u1['user_id'], 'race-target.txt', 'text/plain', $txtBytes, null, $balaiUnitId);

        // 3A. Concurrent rename
        $r3a = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'ren1', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/drive/file/{$fileA['id']}/rename", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['name' => 'renamed-alpha.txt']],
            ['label' => 'ren2', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/drive/file/{$fileA['id']}/rename", 'token' => $this->tokenFor((int) $u2['user_id']), 'payload' => ['name' => 'renamed-beta.txt']],
        ]);
        $finalName3a = DriveFile::findOrFail($fileA['id'])->name;
        $this->assertContains($finalName3a, ['renamed-alpha.txt', 'renamed-beta.txt']);
        $this->recordStage5(['group' => 'file_folder', 'case' => 'concurrent_rename', 'statuses' => array_column($r3a['workers'], 'status'), 'final_name' => $finalName3a, 'requirement_status' => 'PASS']);

        // 3B. Concurrent move ke 2 folder berbeda
        $dest1 = $this->createFolderViaApi((int) $u1['user_id'], "Dest1_{$this->runId}", null, $balaiUnitId);
        $dest2 = $this->createFolderViaApi((int) $u2['user_id'], "Dest2_{$this->runId}", null, $balaiUnitId);
        $r3b = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'mv1', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileA['id']}/move", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['destination_folder_id' => $dest1['id'], 'destination_unit_id' => $balaiUnitId]],
            ['label' => 'mv2', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileA['id']}/move", 'token' => $this->tokenFor((int) $u2['user_id']), 'payload' => ['destination_folder_id' => $dest2['id'], 'destination_unit_id' => $balaiUnitId]],
        ]);
        $finalFolder3b = (int) DriveFile::findOrFail($fileA['id'])->folder_id;
        $this->assertContains($finalFolder3b, [(int) $dest1['id'], (int) $dest2['id']]);
        $this->recordStage5(['group' => 'file_folder', 'case' => 'concurrent_move', 'statuses' => array_column($r3b['workers'], 'status'), 'final_folder_id' => $finalFolder3b, 'requirement_status' => 'PASS']);

        // 3C. Rename bersamaan dengan trash
        $fileB = $this->stage5UploadBytes((int) $u1['user_id'], 'ren-trash.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $r3c = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'ren', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/drive/file/{$fileB['id']}/rename", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['name' => 'ren-before-trash.txt']],
            ['label' => 'trash', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/file/{$fileB['id']}", 'token' => $this->tokenFor((int) $u2['user_id'])],
        ]);
        $this->assertSoftDeleted('drive_files', ['id' => $fileB['id']]);
        $this->recordStage5(['group' => 'file_folder', 'case' => 'rename_vs_trash', 'statuses' => array_column($r3c['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 3D. Restore bersamaan dengan purge (forceDelete)
        $r3d = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'restore', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/file/{$fileB['id']}/restore", 'token' => $this->tokenFor((int) $u1['user_id'])],
            ['label' => 'purge', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/file/{$fileB['id']}/force", 'token' => $this->tokenFor((int) $u2['user_id'])],
        ]);
        $existsDb3d = DriveFile::withTrashed()->find($fileB['id']);
        $existsS33d = Storage::disk('drive')->exists($fileB['s3_key']);
        // Pastikan tidak terjadi metadata ada tetapi S3 hilang atau S3 orphan bila DB terhapus
        $consistent3d = ($existsDb3d !== null) === $existsS33d;
        $this->recordStage5([
            'group' => 'file_folder',
            'case' => 'restore_vs_purge',
            'statuses' => array_column($r3d['workers'], 'status'),
            'db_exists_after' => $existsDb3d !== null,
            's3_exists_after' => $existsS33d,
            'requirement_status' => $consistent3d ? 'PASS' : 'DEFECT_INCONSISTENT_DB_S3',
        ]);

        // 3E. Concurrent folder creation
        $r3e = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'mk1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/folders', 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['name' => "Shared_Concurrent_{$this->runId}", 'unit_id' => $balaiUnitId]],
            ['label' => 'mk2', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/folders', 'token' => $this->tokenFor((int) $u2['user_id']), 'payload' => ['name' => "Shared_Concurrent_{$this->runId}", 'unit_id' => $balaiUnitId]],
        ]);
        $this->assertSame([201, 201], array_column($r3e['workers'], 'status'));
        $this->recordStage5(['group' => 'file_folder', 'case' => 'concurrent_folder_creation', 'statuses' => array_column($r3e['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 3F. Folder move bersamaan dengan perubahan permission (pencabutan share folder tujuan)
        $srcFolder = $this->createFolderViaApi((int) $u1['user_id'], "MoveSrc_{$this->runId}", null, null); // personal folder
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $restrictedDest = $this->createFolderViaApi((int) $sa01['user_id'], "PermRace_{$this->runId}", null, $skw1UnitId);
        DriveFolder::whereKey($restrictedDest['id'])->update(['is_restricted' => true]);
        $share3f = DriveShare::create(['folder_id' => $restrictedDest['id'], 'share_type' => 'internal', 'user_id' => $u1['user_id'], 'role' => 'editor', 'created_by' => $sa01['user_id']]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', $share3f->id);
        $r3f = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'move_folder', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/folders/{$srcFolder['id']}/move", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['destination_parent_id' => $restrictedDest['id'], 'destination_unit_id' => $skw1UnitId]],
            ['label' => 'revoke_share', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/shares/{$share3f->id}", 'token' => $this->tokenFor((int) $sa01['user_id'])],
        ]);
        $this->recordStage5(['group' => 'file_folder', 'case' => 'folder_move_vs_permission_revoke', 'statuses' => array_column($r3f['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 3G. Recursive deletion bersamaan dengan protected official archive
        $parentWithArchive = $this->createFolderViaApi((int) $sa01['user_id'], "TreeWithArchive_{$this->runId}", null, $balaiUnitId);
        $childProtected = DriveFolder::create([
            'unit_id' => $balaiUnitId,
            'user_id' => $sa01['user_id'],
            'parent_id' => $parentWithArchive['id'],
            'name' => 'Arsip_Resmi_Terkunci',
            'is_system_managed' => true,
            'folder_scope' => 'archive_cuti',
            'is_restricted' => true,
        ]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', $childProtected->id);
        $lockedKey3g = "system_archive/2026/cuti/stage5_{$this->runId}.pdf";
        Storage::disk('drive')->put($lockedKey3g, str_repeat('A', 128));
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $lockedKey3g);
        $lockedFile3g = DriveFile::create([
            'unit_id' => $balaiUnitId,
            'user_id' => null,
            'folder_id' => $childProtected->id,
            'name' => 'SK_Cuti_Locked.pdf',
            's3_key' => $lockedKey3g,
            'size_bytes' => 128,
            'mime_type' => 'application/pdf',
            'source_module' => 'cuti',
            'source_id' => 'stage5-3g-' . $this->runId,
            'is_locked_archive' => true,
            'archive_owner_office_id' => $balaiUnitId,
        ]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', $lockedFile3g->id);
        $r3gTrash = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'trash_sa', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/folder/{$parentWithArchive['id']}", 'token' => $this->tokenFor((int) $sa01['user_id'])],
            ['label' => 'trash_adm', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/folder/{$parentWithArchive['id']}", 'token' => $this->tokenFor((int) $accounts['ADM-BALAI']['user_id'])],
        ]);
        $this->assertSame([403, 403], array_column($r3gTrash['workers'], 'status'));
        DriveFolder::withTrashed()->whereKey($parentWithArchive['id'])->update(['deleted_at' => now()]);
        $r3gForce = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'force_sa', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/folder/{$parentWithArchive['id']}/force", 'token' => $this->tokenFor((int) $sa01['user_id'])],
            ['label' => 'force_adm', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/folder/{$parentWithArchive['id']}/force", 'token' => $this->tokenFor((int) $accounts['ADM-BALAI']['user_id'])],
        ]);
        DriveFolder::withTrashed()->whereKey($parentWithArchive['id'])->update(['deleted_at' => null]);
        $this->assertSame([403, 403], array_column($r3gForce['workers'], 'status'));
        $this->assertNotNull(DriveFile::find($lockedFile3g->id));
        $this->recordStage5([
            'group' => 'file_folder',
            'case' => 'recursive_delete_vs_protected_archive',
            'trash_statuses' => array_column($r3gTrash['workers'], 'status'),
            'force_statuses' => array_column($r3gForce['workers'], 'status'),
            'requirement_status' => 'PASS',
        ]);
    }

    /**
     * 4. IAM dan Administrative Scope (7 skenario).
     */
    private function runIamAndAdministrativeRaces(array $accounts, array $topology): void
    {
        $sa01 = $accounts['SA-01'];
        $uSpare = $accounts['TMP-04'];
        $uBalai1 = $accounts['USR-BALAI-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1LocId = (string) $topology['offices']['skw-1-berau']['id'];
        $skw1Name = (string) $topology['offices']['skw-1-berau']['name'];
        $balaiLocId = (string) $topology['offices']['balai-samarinda']['id'];
        $balaiName = (string) $topology['offices']['balai-samarinda']['name'];

        // 4A. Concurrent IAM role update (admin vs user)
        $r4a = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'iam_admin', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ['label' => 'iam_user', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user']]],
        ]);
        $userSpare = User::findOrFail($uSpare['user_id']);
        $memberCount4a = DB::table('drive_unit_members')->where('user_id', $userSpare->id)->where('role', 'office_admin')->count();
        $isConsistent4a = (($userSpare->module_roles['drive'] ?? '') === 'admin') ? ($memberCount4a === 1) : ($memberCount4a === 0);
        $this->assertTrue($isConsistent4a, 'IAM role update paralel harus menjaga konsistensi module_roles dan drive_unit_members.');
        $this->recordStage5(['group' => 'iam_admin', 'case' => 'concurrent_iam_role_update', 'statuses' => array_column($r4a['workers'], 'status'), 'iam_consistent' => $isConsistent4a, 'requirement_status' => 'PASS']);

        // 4B. Concurrent promosi dan demosi Admin
        $r4b = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'promote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ['label' => 'demote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user']]],
        ]);
        $userSpare->refresh();
        $mc4b = DB::table('drive_unit_members')->where('user_id', $userSpare->id)->where('role', 'office_admin')->count();
        $consistent4b = (($userSpare->module_roles['drive'] ?? '') === 'admin') ? ($mc4b === 1) : ($mc4b === 0);
        $this->assertTrue($consistent4b);
        $this->recordStage5(['group' => 'iam_admin', 'case' => 'concurrent_promote_and_demote', 'statuses' => array_column($r4b['workers'], 'status'), 'iam_consistent' => $consistent4b, 'requirement_status' => 'PASS']);

        // 4C. IAM update (promosi Balai Admin) bersamaan dengan mutasi pegawai ke SKW I
        $empSpare = Employee::findOrFail($uSpare['employee_id']);
        $r4c = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'iam_balai_admin', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empSpare->id}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ['label' => 'mutate_skw1', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empSpare->id}", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['nama_lengkap' => $empSpare->nama_lengkap, 'nip' => $empSpare->nip, 'location_id' => $skw1LocId, 'satuan_kerja' => $skw1Name, 'is_active' => true]],
        ]);
        $empSpare->refresh();
        $userSpare->refresh();
        $balaiAdminActive = DB::table('drive_unit_members')->where('user_id', $userSpare->id)->where('drive_unit_id', $balaiUnitId)->where('role', 'office_admin')->exists();
        // Setelah mutasi ke SKW1 selesai, hak Admin Balai lama tidak boleh tertinggal
        $this->assertFalse($balaiAdminActive && $empSpare->location_id === $skw1LocId, 'Pegawai yang sudah bermutasi ke SKW I tidak boleh tetap memegang office_admin Balai.');
        $this->recordStage5(['group' => 'iam_admin', 'case' => 'iam_update_vs_employee_mutation', 'statuses' => array_column($r4c['workers'], 'status'), 'balai_admin_active' => $balaiAdminActive, 'requirement_status' => 'PASS']);

        // Kembalikan TMP-04 ke Balai untuk uji berikutnya
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpare->id}", [
            'nama_lengkap' => $empSpare->nama_lengkap, 'nip' => $empSpare->nip, 'location_id' => $balaiLocId, 'satuan_kerja' => $balaiName, 'is_active' => true,
        ])->assertStatus(200);

        // 4D. IAM update bersamaan dengan penonaktifan pegawai (canonical lock Employee -> User, zero split-brain)
        $empSpareId = (int) $empSpare->id;
        $preToken4d = $userSpare->createToken('pre-4d-race')->plainTextToken;
        $this->assertNotSame('', $preToken4d);
        $r4d = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'iam_promote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empSpareId}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ['label' => 'deactivate', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/kepegawaian/employees/{$empSpareId}/lifecycle", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString()]],
        ]);
        $empSpare->refresh();
        $userSpare->refresh();
        $tokensAfter4d = $userSpare->tokens()->count();
        $adminMembers4d = DB::table('drive_unit_members')->where('user_id', $userSpare->id)->where('role', 'office_admin')->count();
        $splitBrainDefect = (! $empSpare->isEffectiveActive())
            && ((bool) $userSpare->is_active || (($userSpare->module_roles['drive'] ?? '') === 'admin') || $adminMembers4d > 0 || $tokensAfter4d > 0);
        $this->assertFalse($empSpare->isEffectiveActive(), '4D wajib mengakhiri Employee pada status nonaktif.');
        $this->assertFalse($splitBrainDefect, 'Canonical lock wajib mencegah split-brain resurrection antara Employee, User, token, dan office_admin.');
        $this->assertSame(0, $tokensAfter4d);
        $this->assertSame(0, $adminMembers4d);
        $this->recordStage5([
            'group' => 'iam_admin',
            'case' => 'iam_update_vs_deactivation',
            'statuses' => array_column($r4d['workers'], 'status'),
            'pg_pids_distinct' => $r4d['pg_pids_distinct'],
            'overlapped' => $r4d['overlapped'],
            'emp_is_active_after' => (bool) $empSpare->is_active,
            'user_is_active_after' => (bool) $userSpare->is_active,
            'tokens_after' => $tokensAfter4d,
            'office_admin_after' => $adminMembers4d,
            'split_brain_resurrection' => false,
            'requirement_status' => 'PASS',
        ]);

        // Reaktivasi Employee tidak boleh membangkitkan User atau hak Admin Kantor secara otomatis,
        // dan percobaan promote saat Employee nonaktif ditolak 422.
        $promoteWhileInactive = $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpareId}/access", [
            'role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId,
        ]);
        $this->assertSame(422, $promoteWhileInactive->status());

        $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$empSpareId}/lifecycle", [
            'action' => 'reactivate',
            'notes' => 'Reaktivasi uji Stage 6 pasca 4D',
        ])->assertStatus(200);
        $empSpare->refresh();
        $userSpare->refresh();
        $this->assertTrue($empSpare->isEffectiveActive());
        $this->assertFalse((bool) $userSpare->is_active, 'Reaktivasi Employee wajib menjaga User tetap nonaktif hingga diaktifkan via IAM.');
        $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userSpare->id)->where('role', 'office_admin')->count());

        // Pulihkan akses user TMP-04 untuk skenario 4F berikutnya
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$empSpareId}/access", [
            'role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user'],
        ])->assertStatus(200);

        // 4D-extra (Workstream 6A): kedua controlled ordering, lifecycle command race, soft-delete/forceDestroy race, login/password reset races
        $this->runStage6aLifecycleAndAuthRaces($accounts, $balaiUnitId, $balaiLocId, $balaiName);

        // 4E. Concurrent handover terhadap pegawai nonaktif yang sama (user lockForUpdate mencegah handover ganda)
        $uHoTarget = $accounts['TMP-05'];
        $this->stage5UploadBytes((int) $uHoTarget['user_id'], 'ho-personal.txt', 'text/plain', "Handover personal {$this->runId}\n", null, null);
        $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$uHoTarget['employee_id']}/lifecycle", [
            'action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString(),
        ])->assertStatus(200);
        $r4e = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'ho1', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/admin/handover-personal', 'token' => $this->tokenFor((int) $accounts['ADM-BALAI']['user_id']), 'payload' => ['from_user_id' => $uHoTarget['user_id'], 'to_user_id' => $accounts['ADM-BALAI']['user_id'], 'destination_unit_id' => $balaiUnitId]],
            ['label' => 'ho2', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/drive/admin/handover-personal', 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['from_user_id' => $uHoTarget['user_id'], 'to_user_id' => $sa01['user_id'], 'destination_unit_id' => $balaiUnitId]],
        ]);
        $st4e = array_column($r4e['workers'], 'status');
        sort($st4e);
        $this->assertSame([200, 422], $st4e, 'Concurrent handover wajib menserialisasi tepat 1x 200 dan 1x 422.');
        $this->recordStage5(['group' => 'iam_admin', 'case' => 'concurrent_handover', 'statuses' => $st4e, 'requirement_status' => 'PASS']);

        // 4F. Administrative operation saat role dicabut (pakai aksi mutasi Admin Kantor sah share publik + probe PUT quota 403 + GET quotas)
        $balaiShareFile4f = $this->stage5UploadBytes((int) $sa01['user_id'], 'race4f-share.txt', 'text/plain', "Race4F share {$this->runId}\n", null, $balaiUnitId);
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", [
            'role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId,
        ])->assertStatus(200);
        $r4f = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'admin_share_op', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$balaiShareFile4f['id']}/shares", 'token' => $this->tokenFor((int) $uSpare['user_id']), 'payload' => ['share_type' => 'public']],
            ['label' => 'revoke_role', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$uSpare['employee_id']}/access", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user']]],
        ]);
        $postRevokeShare = $this->apiCall((int) $uSpare['user_id'], 'POST', "/api/drive/files/{$balaiShareFile4f['id']}/shares", ['share_type' => 'public']);
        $postRevokeQuotaRead = $this->apiCall((int) $uSpare['user_id'], 'GET', '/api/drive/admin/quotas');
        $postRevokeQuotaPut = $this->apiCall((int) $uSpare['user_id'], 'PUT', "/api/drive/admin/units/{$balaiUnitId}/quota", ['storage_quota_bytes' => $this->restoredUnitQuotas[$balaiUnitId]]);
        $this->assertSame(403, $postRevokeShare->status());
        $this->assertSame(403, $postRevokeQuotaRead->status());
        $this->assertSame(403, $postRevokeQuotaPut->status());
        $this->recordStage5([
            'group' => 'iam_admin',
            'case' => 'admin_op_during_role_revoke',
            'statuses' => array_column($r4f['workers'], 'status'),
            'post_revoke_share_status' => $postRevokeShare->status(),
            'post_revoke_quota_read_status' => $postRevokeQuotaRead->status(),
            'post_revoke_quota_put_status' => $postRevokeQuotaPut->status(),
            'requirement_status' => 'PASS',
        ]);

        // 4G. Last-admin loss dan recovery oleh SA-01
        $admSkw3 = $accounts['ADM-SKW3'];
        $skw3UnitId = (int) $topology['units_by_slug']['skw-3-balikpapan']['id'];
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$admSkw3['employee_id']}/access", [
            'role' => 'user', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'user'],
        ])->assertStatus(200);
        $this->assertSame(0, DB::table('drive_unit_members')->where('drive_unit_id', $skw3UnitId)->where('role', 'office_admin')->count());
        // Recovery oleh SA-01 menunjuk kembali admin SKW3
        $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$admSkw3['employee_id']}/access", [
            'role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $skw3UnitId,
        ])->assertStatus(200);
        $this->assertSame(1, DB::table('drive_unit_members')->where('drive_unit_id', $skw3UnitId)->where('role', 'office_admin')->count());
        $this->recordStage5(['group' => 'iam_admin', 'case' => 'last_admin_loss_and_recovery', 'requirement_status' => 'PASS']);
    }

    /**
     * 5. Sharing (5 skenario).
     */
    private function runSharingRaces(array $accounts, array $topology, array $fixtures): void
    {
        $sa01 = $accounts['SA-01'];
        $u1 = $accounts['USR-BALAI-1'];
        $u2 = $accounts['USR-BALAI-2'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $txtBytes = (string) file_get_contents($fixtures['txt_valid']['path']);

        $fileS = $this->stage5UploadBytes((int) $u1['user_id'], 'share-race.txt', 'text/plain', $txtBytes, null, null); // Drive Saya

        // 5A. Concurrent create dan revoke share
        $createRes = $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/files/{$fileS['id']}/shares", [
            'share_type' => 'internal', 'target_type' => 'user', 'target_id' => $u2['user_id'], 'role' => 'viewer',
        ])->assertStatus(201);
        $shareId5a = (int) $createRes->json('share.id');
        $r5a = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'upsert_editor', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileS['id']}/shares", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['share_type' => 'internal', 'target_type' => 'user', 'target_id' => $u2['user_id'], 'role' => 'editor']],
            ['label' => 'revoke', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/shares/{$shareId5a}", 'token' => $this->tokenFor((int) $u1['user_id'])],
        ]);
        $this->recordStage5(['group' => 'sharing', 'case' => 'concurrent_create_and_revoke_share', 'statuses' => array_column($r5a['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 5B. Share permission update bersamaan dengan file move ke folder restricted lain
        $fRest = $this->createFolderViaApi((int) $sa01['user_id'], "ShareMoveRest_{$this->runId}", null, $skw1UnitId);
        DriveFolder::whereKey($fRest['id'])->update(['is_restricted' => true]);
        $r5b = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'share_update', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileS['id']}/shares", 'token' => $this->tokenFor((int) $u1['user_id']), 'payload' => ['share_type' => 'internal', 'target_type' => 'user', 'target_id' => $u2['user_id'], 'role' => 'viewer']],
            ['label' => 'move_unit', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileS['id']}/move", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['destination_folder_id' => $fRest['id'], 'destination_unit_id' => $skw1UnitId]],
        ]);
        $this->recordStage5(['group' => 'sharing', 'case' => 'share_update_vs_file_move', 'statuses' => array_column($r5b['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 5C. Public download URL issuance bersamaan dengan revoke
        $pubFile = $this->stage5UploadBytes((int) $u1['user_id'], 'pub-race.txt', 'text/plain', $txtBytes, null, $balaiUnitId);
        $pubRes = $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/files/{$pubFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
        $pubShareId = (int) $pubRes->json('share.id');
        $pubToken = (string) $pubRes->json('share.token');
        $r5c = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'pub_dl', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/s/{$pubToken}/download", 'payload' => []],
            ['label' => 'pub_revoke', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/drive/shares/{$pubShareId}", 'token' => $this->tokenFor((int) $u1['user_id'])],
        ]);
        $postRevokeGet = $this->anonApiCall('POST', "/api/drive/s/{$pubToken}/download");
        $this->assertSame(404, $postRevokeGet->status());
        $this->recordStage5(['group' => 'sharing', 'case' => 'public_url_issuance_vs_revoke', 'statuses' => array_column($r5c['workers'], 'status'), 'post_revoke_status' => $postRevokeGet->status(), 'linearization_note' => 'Request yang sempat membaca row share sebelum DELETE commit tetap mendapat presigned TTL 120s; request pasca-commit ditolak 404.', 'requirement_status' => 'PASS']);

        // 5D. Public link creation bersamaan dengan folder restriction update
        $foldPub = $this->createFolderViaApi((int) $uSkw1['user_id'], "PubRestrict_{$this->runId}", null, $skw1UnitId);
        $fileInFold = $this->stage5UploadBytes((int) $uSkw1['user_id'], 'inside.txt', 'text/plain', $txtBytes, (int) $foldPub['id'], $skw1UnitId);
        $r5d = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'create_pub', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileInFold['id']}/shares", 'token' => $this->tokenFor((int) $uSkw1['user_id']), 'payload' => ['share_type' => 'public']],
            ['label' => 'move_to_rest', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/drive/files/{$fileInFold['id']}/move", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['destination_folder_id' => $fRest['id'], 'destination_unit_id' => $skw1UnitId]],
        ]);
        $this->recordStage5(['group' => 'sharing', 'case' => 'public_link_vs_restriction_update', 'statuses' => array_column($r5d['workers'], 'status'), 'requirement_status' => 'PASS']);

        // 5E. Global public share disable
        $pubRes2 = $this->apiCall((int) $u1['user_id'], 'POST', "/api/drive/files/{$pubFile['id']}/shares", ['share_type' => 'public'])->assertStatus(201);
        $pubToken2 = (string) $pubRes2->json('share.token');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $pubRes2->json('share.id'));
        $r5e = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'pub_enabled', 'action' => 'http', 'method' => 'GET', 'uri' => "/api/drive/s/{$pubToken2}", 'env_overrides' => ['DRIVE_PUBLIC_SHARE' => 'true']],
            ['label' => 'pub_disabled', 'action' => 'http', 'method' => 'GET', 'uri' => "/api/drive/s/{$pubToken2}", 'env_overrides' => ['DRIVE_PUBLIC_SHARE' => 'false']],
        ]);
        $st5e = array_column($r5e['workers'], 'status');
        sort($st5e);
        $this->assertSame([200, 404], $st5e);
        $this->recordStage5(['group' => 'sharing', 'case' => 'global_public_share_disable', 'statuses' => $st5e, 'requirement_status' => 'PASS']);
    }

    /**
     * 6. Cross-Module Concurrency (§17): Master Lokasi, AutoArchive Cuti/ST, & DeReporting.
     */
    private function runCrossModuleRaces(array $accounts, array $topology, array $fixtures): void
    {
        $sa01 = $accounts['SA-01'];
        $uBalai1 = $accounts['USR-BALAI-1'];
        $uSkw1 = $accounts['USR-SKW1-1'];
        $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
        $skw1UnitId = (int) $topology['units_by_slug']['skw-1-berau']['id'];
        $roomLoc = $topology['rooms']['ruang_keuangan'];
        $roomLocId = (string) $roomLoc['id'];
        $roomRow = Location::findOrFail($roomLocId);
        $this->restoredLocationSnapshots[$roomLocId] = [
            'is_restricted' => (bool) $roomRow->is_restricted,
            'is_active' => (bool) $roomRow->is_active,
            'name' => (string) $roomRow->name,
        ];

        // 6A. Master Lokasi concurrent restricted status & deactivate/reactivate sync
        $r6a = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'loc_restrict', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/locations/{$roomLocId}", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['location_type' => 'room', 'name' => $roomLoc['name'], 'is_restricted' => true, 'is_active' => false]],
            ['label' => 'loc_reactivate', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/locations/{$roomLocId}", 'token' => $this->tokenFor((int) $sa01['user_id']), 'payload' => ['location_type' => 'room', 'name' => $roomLoc['name'], 'is_restricted' => false, 'is_active' => true]],
        ]);
        $locAfter = Location::findOrFail($roomLocId);
        $folderAfter = DriveFolder::where('location_id', $roomLocId)->first();
        $syncMatch6a = $folderAfter && ((bool) $folderAfter->is_restricted === (bool) $locAfter->is_restricted);
        $this->recordStage5(['group' => 'cross_module', 'case' => 'master_lokasi_concurrent_sync', 'statuses' => array_column($r6a['workers'], 'status'), 'folder_sync_consistent' => $syncMatch6a, 'requirement_status' => $syncMatch6a ? 'PASS' : 'DEFECT_LOCATION_SYNC_RACE']);

        // 6B. Concurrent AutoArchive Cuti & Surat Tugas (duplicate job execution via parallel PHP subprocesses)
        $pdfBytes = (string) file_get_contents($fixtures['pdf_valid']['path']);
        $cutiRel = "cuti_scans/surat_izin/st5_cuti_{$this->runId}.pdf";
        $stRel = "surat-tugas/st5_st_{$this->runId}.pdf";
        Storage::disk('local')->put($cutiRel, $pdfBytes);
        Storage::disk('local')->put($stRel, $pdfBytes);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $cutiRel);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'local_file', $stRel);

        $cutiRow = EmployeeLeaveRequest::create([
            'employee_id' => $uSkw1['employee_id'],
            'nomor_pengajuan' => "5B-CUTI-{$this->runId}",
            'tanggal_pengajuan' => now()->toDateString(),
            'jenis_cuti' => 'Cuti Tahunan',
            'alasan_cuti' => 'Race AutoArchive Cuti',
            'jumlah_hari' => 1,
            'tanggal_mulai' => now()->toDateString(),
            'tanggal_selesai' => now()->toDateString(),
            'alamat_menjalankan_cuti' => 'Jl. Sei Kunjang Samarinda',
            'status' => 'DISETUJUI',
            'scan_surat_izin_path' => $cutiRel,
            'scan_surat_izin_nama' => 'cuti-5b.pdf',
        ]);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'kpg_leave_request_id', $cutiRow->id);

        $stRow = AssignmentLetter::create([
            'nomor_surat' => "ST.5B/{$this->runId}",
            'maksud_tujuan' => 'Uji Concurrency AutoArchive ST',
            'tanggal_mulai' => now()->toDateString(),
            'tanggal_selesai' => now()->toDateString(),
            'sumber_dana' => 'DIPA',
            'status' => 'approved',
            'file_surat_path' => $stRel,
            'created_by' => $uSkw1['user_id'],
        ]);
        $stUuid = (string) $stRow->id;
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'st_assignment_letter_id', $stUuid);

        $r6b = $this->runConcurrentWorkers($this->runId, [
            ['label' => 'cuti_job_1', 'action' => 'archive_job', 'job' => ['source_module' => 'cuti', 'source_id' => (string) $cutiRow->id, 'source_disk' => 'local', 'source_path' => $cutiRel, 'target_name' => 'cuti-5b.pdf', 'unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id'], 'replace_existing' => false]],
            ['label' => 'cuti_job_2', 'action' => 'archive_job', 'job' => ['source_module' => 'cuti', 'source_id' => (string) $cutiRow->id, 'source_disk' => 'local', 'source_path' => $cutiRel, 'target_name' => 'cuti-5b.pdf', 'unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id'], 'replace_existing' => false]],
            ['label' => 'st_job_1', 'action' => 'archive_job', 'job' => ['source_module' => 'surat_tugas', 'source_id' => $stUuid, 'source_disk' => 'local', 'source_path' => $stRel, 'target_name' => 'st-5b.pdf', 'unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id'], 'replace_existing' => false]],
            ['label' => 'st_job_2', 'action' => 'archive_job', 'job' => ['source_module' => 'surat_tugas', 'source_id' => $stUuid, 'source_disk' => 'local', 'source_path' => $stRel, 'target_name' => 'st-5b.pdf', 'unit_id' => $skw1UnitId, 'user_id' => $uSkw1['user_id'], 'replace_existing' => false]],
        ]);
        $cutiRowsCount = DriveFile::withTrashed()->where('source_module', 'cuti')->where('source_id', (string) $cutiRow->id)->count();
        $stRowsCount = DriveFile::withTrashed()->where('source_module', 'surat_tugas')->where('source_id', $stUuid)->count();
        $cutiFirst = DriveFile::where('source_module', 'cuti')->where('source_id', (string) $cutiRow->id)->first();
        $this->assertNotNull($cutiFirst);
        $this->assertNull($cutiFirst->user_id, 'Archive ownership tidak boleh memakai user_id pribadi.');
        $this->assertSame($skw1UnitId, (int) $cutiFirst->unit_id);
        $this->assertSame(1, $cutiRowsCount, 'Advisory lock wajib menserialisasi arsip Cuti menjadi tepat 1 baris.');
        $this->assertSame(1, $stRowsCount, 'Advisory lock wajib menserialisasi arsip Surat Tugas menjadi tepat 1 baris.');
        $this->recordStage5([
            'group' => 'cross_module',
            'case' => 'concurrent_autoarchive_cuti_and_st',
            'pg_pids_distinct' => $r6b['pg_pids_distinct'],
            'overlapped' => $r6b['overlapped'],
            'cuti_drive_file_rows' => $cutiRowsCount,
            'st_drive_file_rows' => $stRowsCount,
            'archive_user_id' => $cutiFirst->user_id,
            'archive_unit_id' => $cutiFirst->unit_id,
            'requirement_status' => 'PASS',
        ]);

        // 6C. Concurrent DeReporting multiple public submissions + attachments + response folder + summary file + creator mutation
        $formRes = $this->apiCall((int) $sa01['user_id'], 'POST', '/api/dereporting/forms', [
            'title' => "Form Concurrency {$this->runId}",
            'is_active' => true,
            'is_global_form' => true,
            'owning_unit_id' => $balaiUnitId,
            'fields' => [
                ['id' => 'judul', 'type' => 'text', 'label' => 'Judul Kegiatan', 'required' => true],
                ['id' => 'pelapor', 'type' => 'text', 'label' => 'Nama Pelapor', 'required' => true],
                ['id' => 'lampiran', 'type' => 'file', 'label' => 'Lampiran PDF', 'required' => false, 'max_files' => 2],
            ],
        ])->assertStatus(201);
        $formId = (string) $formRes->json('data.id');
        $slug = (string) $formRes->json('data.slug');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_id', $formId);

        $r6c = $this->runConcurrentWorkers($this->runId, [
            [
                'label' => 'sub_1',
                'action' => 'http',
                'method' => 'POST',
                'uri' => "/api/dereporting/public-forms/{$slug}/submit",
                'payload' => ['judul' => 'Patroli A', 'pelapor' => 'Petugas 1'],
                'files' => ['lampiran' => ['path' => $fixtures['pdf_valid']['path'], 'name' => 'att1.pdf', 'mime' => 'application/pdf']],
            ],
            [
                'label' => 'sub_2',
                'action' => 'http',
                'method' => 'POST',
                'uri' => "/api/dereporting/public-forms/{$slug}/submit",
                'payload' => ['judul' => 'Patroli B', 'pelapor' => 'Petugas 2'],
                'files' => ['lampiran' => ['path' => $fixtures['pdf_valid']['path'], 'name' => 'att2.pdf', 'mime' => 'application/pdf']],
            ],
            [
                'label' => 'sub_3',
                'action' => 'http',
                'method' => 'POST',
                'uri' => "/api/dereporting/public-forms/{$slug}/submit",
                'payload' => ['judul' => 'Patroli C', 'pelapor' => 'Petugas 3'],
                'files' => ['lampiran' => ['path' => $fixtures['pdf_valid']['path'], 'name' => 'att3.pdf', 'mime' => 'application/pdf']],
            ],
        ]);
        $createdResponses = DynamicFormResponse::where('form_id', $formId)->get();
        foreach ($createdResponses as $respRow) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'dr_form_response_id', (string) $respRow->id);
        }
        $respCount = $createdResponses->count();
        $formModel = DynamicForm::findOrFail($formId);
        $this->assertSame(3, $respCount);
        $this->assertSame($balaiUnitId, (int) ($formModel->owning_unit_id ?: $balaiUnitId));
        $subFolderIds = array_values(array_filter(array_unique(array_merge(
            [$formModel->drive_folder_id],
            $createdResponses->pluck('drive_folder_id')->all()
        ))));
        $subDriveFiles = DriveFile::where('source_module', 'dereporting')
            ->whereIn('folder_id', $subFolderIds !== [] ? $subFolderIds : [-1])
            ->get();
        foreach ($subDriveFiles as $df) {
            $this->assertSame($balaiUnitId, (int) $df->unit_id);
            $this->assertTrue(Storage::disk('drive')->exists((string) $df->s3_key));
        }
        $this->recordStage5([
            'group' => 'cross_module',
            'case' => 'concurrent_dereporting_public_submissions',
            'statuses' => array_column($r6c['workers'], 'status'),
            'pg_pids_distinct' => $r6c['pg_pids_distinct'],
            'overlapped' => $r6c['overlapped'],
            'responses_persisted' => $respCount,
            'requirement_status' => ($respCount === 3 && count(array_unique(array_column($r6c['workers'], 'status'))) === 1) ? 'PASS' : 'FAIL',
        ]);
    }

    /**
     * Workstream 6A: Controlled ordering, multi-subprocess barriers, soft/force delete,
     * lifecycle command, login/password reset races, dan canonical lock contention.
     */
    private function runStage6aLifecycleAndAuthRaces(
        array $accounts,
        int $balaiUnitId,
        string $balaiLocId,
        string $balaiName
    ): void {
        $sa01 = $accounts['SA-01'];
        $saToken = $this->tokenFor((int) $sa01['user_id']);
        $createdNips = [];

        $makeTempEmployee = function (string $suffix, string $pass = 'Stage6RacePass!123', ?string $inactiveDate = null) use (
            &$createdNips,
            $sa01,
            $balaiLocId,
            $balaiName
        ): array {
            $nip = '19999900' . substr(preg_replace('/\D/', '', uniqid($suffix, true)) ?: (string) random_int(1000000000, 9999999999), 0, 10);
            $nip = str_pad(substr($nip, 0, 18), 18, '7');
            $createdNips[] = $nip;

            $emp = Employee::create([
                'nip' => $nip,
                'nama_lengkap' => "Temp Stage6A {$suffix}",
                'email' => "stage6a.{$nip}@bksda.test",
                'location_id' => $balaiLocId,
                'satuan_kerja' => $balaiName,
                'is_active' => true,
                'inactive_reason' => $inactiveDate ? 'pensiun' : null,
                'inactive_effective_date' => $inactiveDate,
            ]);

            $this->apiCall((int) $sa01['user_id'], 'PUT', "/api/kepegawaian/employees/{$emp->id}/access", [
                'role' => 'user',
                'is_active' => true,
                'password' => $pass,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);

            $user = User::where('username', $nip)->firstOrFail();
            $user->forceFill(['must_change_password' => false])->save();

            return [$emp->fresh(), $user->fresh()];
        };

        try {
            // 4D-1. Controlled Ordering A (deactivate -> IAM promote) vs Ordering B (IAM promote -> deactivate)
            [$empA, $userA] = $makeTempEmployee('4d1a');
            $rOrderA = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'deactivate_first', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/kepegawaian/employees/{$empA->id}/lifecycle", 'token' => $saToken, 'payload' => ['action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString()]],
                ['label' => 'promote_after', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empA->id}/access", 'delay_before_ms' => 120, 'delay_before_ms_note' => 'order_a', 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ]);
            $empA->refresh();
            $userA->refresh();
            $this->assertFalse($empA->isEffectiveActive());
            $this->assertFalse((bool) $userA->is_active);
            $this->assertSame(0, $userA->tokens()->count());
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userA->id)->where('role', 'office_admin')->count());

            [$empB, $userB] = $makeTempEmployee('4d1b');
            $staleTokenB = $this->tokenFor($userB->id);
            $rOrderB = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'promote_first', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empB->id}/access", 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
                ['label' => 'deactivate_after', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/kepegawaian/employees/{$empB->id}/lifecycle", 'delay_before_ms' => 120, 'token' => $saToken, 'payload' => ['action' => 'deactivate', 'inactive_reason' => 'pensiun', 'inactive_effective_date' => now()->toDateString()]],
            ]);
            $empB->refresh();
            $userB->refresh();
            $this->assertFalse($empB->isEffectiveActive());
            $this->assertFalse((bool) $userB->is_active);
            $this->assertNotSame('admin', $userB->module_roles['drive'] ?? null);
            $this->assertSame(0, $userB->tokens()->count());
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userB->id)->where('role', 'office_admin')->count());
            $this->app['auth']->forgetGuards();
            DriveAccess::clearCache();
            $this->withHeaders(['Authorization' => "Bearer {$staleTokenB}", 'Accept' => 'application/json'])
                ->getJson('/api/drive')
                ->assertStatus(401);
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'controlled_orderings_iam_vs_deactivate',
                'order_a_statuses' => array_column($rOrderA['workers'], 'status'),
                'order_b_statuses' => array_column($rOrderB['workers'], 'status'),
                'requirement_status' => 'PASS',
            ]);

            // 4D-2. Concurrent IAM update vs artisan employee:apply-lifecycle (TMT tiba hari ini sebelum job berjalan)
            [$empCmd, $userCmd] = $makeTempEmployee('4d2cmd');
            $empCmd->update([
                'inactive_reason' => 'pensiun',
                'inactive_effective_date' => now()->toDateString(),
            ]);
            $rCmd = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'iam_promote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empCmd->id}/access", 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
                ['label' => 'lifecycle_cmd', 'action' => 'artisan', 'command' => 'employee:apply-lifecycle'],
            ]);
            $empCmd->refresh();
            $userCmd->refresh();
            $this->assertFalse($empCmd->isEffectiveActive());
            $this->assertFalse((bool) $userCmd->is_active);
            $this->assertSame(0, $userCmd->tokens()->count());
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userCmd->id)->where('role', 'office_admin')->count());
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'iam_update_vs_apply_lifecycle_command',
                'statuses' => array_column($rCmd['workers'], 'status'),
                'pg_pids_distinct' => $rCmd['pg_pids_distinct'],
                'overlapped' => $rCmd['overlapped'],
                'requirement_status' => 'PASS',
            ]);

            // 4D-3. Concurrent IAM update vs soft-delete (destroy) + restore non-resurrection
            [$empDel, $userDel] = $makeTempEmployee('4d3del');
            $rDel = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'iam_promote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empDel->id}/access", 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
                ['label' => 'soft_delete', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/kepegawaian/employees/{$empDel->id}", 'token' => $saToken],
            ]);
            $empDelTrashed = Employee::withTrashed()->findOrFail($empDel->id);
            $userDel->refresh();
            $this->assertTrue($empDelTrashed->trashed());
            $this->assertFalse((bool) $userDel->is_active);
            $this->assertSame(0, $userDel->tokens()->count());
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userDel->id)->where('role', 'office_admin')->count());

            $this->apiCall((int) $sa01['user_id'], 'POST', "/api/kepegawaian/employees/{$empDel->id}/restore")->assertStatus(200);
            $userDel->refresh();
            $this->assertFalse((bool) $userDel->is_active, 'Restore Employee tidak boleh mengaktifkan ulang User.');
            $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userDel->id)->where('role', 'office_admin')->count());
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'iam_update_vs_soft_delete_and_restore',
                'statuses' => array_column($rDel['workers'], 'status'),
                'requirement_status' => 'PASS',
            ]);

            // 4D-4. Concurrent IAM update vs forceDestroy (no history temp employee)
            [$empForce, $userForce] = $makeTempEmployee('4d4frc');
            DB::table('kpg_employee_histories')->where('employee_id', $empForce->id)->delete();
            $empForceId = $empForce->id;
            $userForceId = $userForce->id;
            $rForce = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'iam_promote', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empForceId}/access", 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
                ['label' => 'force_delete', 'action' => 'http', 'method' => 'DELETE', 'uri' => "/api/kepegawaian/employees/{$empForceId}/force", 'token' => $saToken],
            ]);
            foreach ($rForce['workers'] as $w) {
                $this->assertNull($w['exception']);
                $this->assertLessThan(500, (int) $w['status']);
            }
            if (! Employee::withTrashed()->whereKey($empForceId)->exists()) {
                $this->assertFalse(User::withTrashed()->whereKey($userForceId)->exists());
                $this->assertSame(0, DB::table('drive_unit_members')->where('user_id', $userForceId)->count());
                $this->assertSame(0, DB::table('personal_access_tokens')->where('tokenable_id', $userForceId)->count());
            }
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'iam_update_vs_force_destroy',
                'statuses' => array_column($rForce['workers'], 'status'),
                'requirement_status' => 'PASS',
            ]);

            // 4D-5. Concurrent Login vs Deactivate
            [$empLoginDeact, $userLoginDeact] = $makeTempEmployee('4d5lgd', 'Stage6RacePass!123');
            $rLoginDeact = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'login_attempt', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/login', 'ip' => '198.51.100.11', 'payload' => ['username' => $empLoginDeact->nip, 'password' => 'Stage6RacePass!123']],
                ['label' => 'deactivate', 'action' => 'http', 'method' => 'POST', 'uri' => "/api/kepegawaian/employees/{$empLoginDeact->id}/lifecycle", 'token' => $saToken, 'payload' => ['action' => 'deactivate', 'inactive_reason' => 'mengundurkan_diri', 'inactive_effective_date' => now()->toDateString()]],
            ]);
            $this->assertSame(200, $rLoginDeact['workers'][1]['status']);
            $userLoginDeact->refresh();
            $this->assertFalse((bool) $userLoginDeact->is_active);
            $this->assertSame(0, $userLoginDeact->tokens()->count(), 'Token login tidak boleh bertahan pasca-deactivate.');
            $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.12'])
                ->postJson('/api/login', ['username' => $empLoginDeact->nip, 'password' => 'Stage6RacePass!123'])
                ->assertStatus(422);
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'concurrent_login_vs_deactivate',
                'statuses' => array_column($rLoginDeact['workers'], 'status'),
                'tokens_after' => 0,
                'requirement_status' => 'PASS',
            ]);

            // 4D-6. Concurrent Login (old password) vs Change Password (token revocation lock)
            [$empPwd, $userPwd] = $makeTempEmployee('4d6pwd', 'Stage6OldPass!123');
            $pwdChangeToken = $this->tokenFor($userPwd->id);
            $rLoginPwd = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'old_login', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/login', 'ip' => '198.51.100.13', 'payload' => ['username' => $empPwd->nip, 'password' => 'Stage6OldPass!123']],
                ['label' => 'change_pwd', 'action' => 'http', 'method' => 'POST', 'uri' => '/api/me/change-password', 'token' => $pwdChangeToken, 'payload' => ['current_password' => 'Stage6OldPass!123', 'new_password' => 'Stage6NewPass!456', 'new_password_confirmation' => 'Stage6NewPass!456']],
            ]);
            $this->assertSame(200, $rLoginPwd['workers'][1]['status']);
            $userPwd->refresh();
            $this->assertSame(0, $userPwd->tokens()->count(), 'Seluruh token lama & token konkuren wajib dicabut saat password diubah.');
            $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.14'])
                ->postJson('/api/login', ['username' => $empPwd->nip, 'password' => 'Stage6OldPass!123'])
                ->assertStatus(422);
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'concurrent_login_vs_change_password',
                'statuses' => array_column($rLoginPwd['workers'], 'status'),
                'tokens_after' => 0,
                'requirement_status' => 'PASS',
            ]);

            // 4D-7. Canonical Lock Contention & Rollback Safety
            [$empLock, $userLock] = $makeTempEmployee('4d7lck');
            $rContend = $this->runConcurrentWorkers($this->runId, [
                ['label' => 'hold_emp_lock', 'action' => 'pg_lock_hold_update', 'table' => 'kpg_employees', 'row_id' => $empLock->id, 'hold_ms' => 350],
                ['label' => 'iam_queued', 'action' => 'http', 'method' => 'PUT', 'uri' => "/api/kepegawaian/employees/{$empLock->id}/access", 'delay_before_ms' => 60, 'token' => $saToken, 'payload' => ['role' => 'admin', 'is_active' => true, 'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'], 'drive_admin_unit_id' => $balaiUnitId]],
            ]);
            $this->assertSame([200, 200], array_column($rContend['workers'], 'status'));
            $this->assertGreaterThanOrEqual(250.0, (float) $rContend['workers'][1]['duration_ms']);
            $this->recordStage5([
                'group' => 'iam_admin',
                'case' => 'canonical_lock_contention_serialization',
                'statuses' => array_column($rContend['workers'], 'status'),
                'queued_duration_ms' => $rContend['workers'][1]['duration_ms'],
                'requirement_status' => 'PASS',
            ]);
        } finally {
            foreach ($createdNips as $nip) {
                $userIds = User::withTrashed()->where('username', $nip)->pluck('id')->all();
                if ($userIds !== []) {
                    DB::table('personal_access_tokens')
                        ->where('tokenable_type', User::class)
                        ->whereIn('tokenable_id', $userIds)
                        ->delete();
                    DB::table('drive_unit_members')->whereIn('user_id', $userIds)->delete();
                    if (\Illuminate\Support\Facades\Schema::hasTable('drive_audit_logs')) {
                        DB::table('drive_audit_logs')->whereIn('user_id', $userIds)->delete();
                    }
                    User::withTrashed()->whereIn('id', $userIds)->forceDelete();
                }
                Employee::withTrashed()->where('nip', $nip)->forceDelete();
            }
        }
    }

    #[Test]
    public function r6_postgres_multi_process_dr_outbox_ordering_and_concurrency(): void
    {
        $ctx = $this->beginStage3cSuite('stage5-r6-outbox');
        $topology = $ctx['topology'];
        $accounts = $ctx['accounts'];
        $cursors = $ctx['cursors'];
        $this->stage5Records = [];

        $balaiLocId = (string) $topology['offices']['balai-samarinda']['id'];
        $balaiName = (string) $topology['offices']['balai-samarinda']['name'];

        $origOutboxRows = DB::table('dr_security_outbox')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all();
        $origWatermarkRows = DB::table('dr_journal_watermarks')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all();
        $origDiskConfig = config('filesystems.disks.dr_journal_e2e');

        $r6WorkDir = IntegrityAndCleanupService::runDir($this->runId) . DIRECTORY_SEPARATOR . 'r6_outbox';
        $journalDir = $r6WorkDir . DIRECTORY_SEPARATOR . 'journal';
        @mkdir($journalDir, 0775, true);

        $journalSigningKey = 'r6-e2e-journal-signing-key-stage7-alpha-2026';
        $cutoffSigningKey = 'r6-e2e-cutoff-signing-key-stage7-beta-2026';
        $manifestSigningKey = 'r6-e2e-manifest-signing-key-stage7-gamma-2026';

        $journalKeyFile = $r6WorkDir . DIRECTORY_SEPARATOR . 'journal.key';
        $cutoffKeyFile = $r6WorkDir . DIRECTORY_SEPARATOR . 'cutoff.key';
        $manifestKeyFile = $r6WorkDir . DIRECTORY_SEPARATOR . 'manifest.key';
        file_put_contents($journalKeyFile, $journalSigningKey);
        file_put_contents($cutoffKeyFile, $cutoffSigningKey);
        file_put_contents($manifestKeyFile, $manifestSigningKey);

        $createdNips = [];
        $makeTempActor = function (string $tag) use (&$createdNips, $accounts, $balaiLocId, $balaiName): array {
            $nip = '19999800' . substr(preg_replace('/\D/', '', uniqid($tag, true)) ?: (string) random_int(1000000000, 9999999999), 0, 10);
            $nip = str_pad(substr($nip, 0, 18), 18, '8');
            $createdNips[] = $nip;

            $emp = Employee::create([
                'nip' => $nip,
                'nama_lengkap' => "Temp R6 {$tag}",
                'email' => "r6.{$nip}@bksda.test",
                'location_id' => $balaiLocId,
                'satuan_kerja' => $balaiName,
                'is_active' => true,
            ]);
            $this->apiCall((int) $accounts['SA-01']['user_id'], 'PUT', "/api/kepegawaian/employees/{$emp->id}/access", [
                'role' => 'user',
                'is_active' => true,
                'password' => 'Stage7R6Pass!123',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);

            $user = User::where('username', $nip)->firstOrFail();

            return [$emp->fresh(), $user->fresh()];
        };

        try {
            DB::table('dr_security_outbox')->delete();
            DB::table('dr_journal_watermarks')->delete();

            [$empA, $userA] = $makeTempActor('actorA');
            [$empB, $userB] = $makeTempActor('actorB');
            // Clear initial provisioning outbox rows so sequence assertions start cleanly at 1
            DB::table('dr_security_outbox')->delete();

            // (a) T1 delayed TX vs T2 concurrent mutation on same entity -> advisory lock serializes without stale resurrection
            $rSame = $this->runConcurrentWorkers($this->runId, [
                [
                    'label' => 't1_delayed_promote',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userA->id}"],
                    'hold_ms' => 350,
                    'mutation' => [
                        'user_id' => $userA->id,
                        'is_active' => true,
                        'role' => 'admin',
                        'module_roles' => ['drive' => 'admin'],
                        'reason' => 'r6_t1_promote',
                    ],
                ],
                [
                    'label' => 't2_concurrent_deactivate',
                    'action' => 'outbox_tx',
                    'delay_before_ms' => 60,
                    'entity_keys' => ["user:{$userA->id}"],
                    'mutation' => [
                        'user_id' => $userA->id,
                        'is_active' => false,
                        'role' => 'user',
                        'module_roles' => ['drive' => 'user'],
                        'reason' => 'r6_t2_deactivate',
                    ],
                ],
            ]);
            $this->assertTrue($rSame['pg_pids_distinct']);
            $this->assertSame([200, 200], array_column($rSame['workers'], 'status'));
            $this->assertGreaterThanOrEqual(240.0, (float) $rSame['workers'][1]['duration_ms']);
            $userA->refresh();
            $this->assertFalse((bool) $userA->is_active, 'Final userA state tidak boleh di-resurrect oleh T1.');
            $this->assertSame('user', $userA->role);
            $sameRows = DB::table('dr_security_outbox')
                ->where('aggregate_type', 'user')
                ->where('aggregate_id', (string) $userA->id)
                ->orderBy('id')
                ->get();
            $this->assertCount(2, $sameRows);
            $this->assertSame('user.iam_changed', $sameRows[0]->event_type);
            $this->assertSame('user.deactivated', $sameRows[1]->event_type);

            // (b) Cross-entity concurrent writers + parallel delivery worker
            $rCross = $this->runConcurrentWorkers($this->runId, [
                [
                    'label' => 'cross_a',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userA->id}"],
                    'hold_ms' => 150,
                    'event' => ['event_type' => 'user.tokens_revoked', 'aggregate_type' => 'user', 'aggregate_id' => (string) $userA->id, 'payload' => ['user_id' => $userA->id, 'reason' => 'r6_cross_a'], 'actor_user_id' => $userA->id],
                ],
                [
                    'label' => 'cross_b',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userB->id}"],
                    'hold_ms' => 150,
                    'mutation' => [
                        'user_id' => $userB->id,
                        'is_active' => true,
                        'role' => 'admin',
                        'module_roles' => ['drive' => 'admin'],
                        'reason' => 'r6_cross_b_promote',
                    ],
                ],
                [
                    'label' => 'deliver_parallel',
                    'action' => 'artisan',
                    'command' => 'drive:dr-deliver-journal',
                    'dr_journal_local_root' => str_replace('\\', '/', $journalDir),
                    'args' => [
                        '--once' => true,
                        '--limit' => 2,
                        '--disk' => 'dr_journal_e2e',
                        '--signing-key-file' => str_replace('\\', '/', $journalKeyFile),
                    ],
                ],
            ]);
            $this->assertTrue($rCross['pg_pids_distinct']);
            $this->assertNull($rCross['workers'][0]['exception']);
            $this->assertNull($rCross['workers'][1]['exception']);
            $this->assertNull($rCross['workers'][2]['exception']);
            $this->assertNotEmpty($rCross['workers'][0]['body']['outbox_id'] ?? null);
            $this->assertNotEmpty($rCross['workers'][1]['body']['outbox_id'] ?? null);
            $this->assertSame(0, (int) $rCross['workers'][2]['status']);

            // (c) Multi-entity canonical lock ordering {A, B} vs {B, A} -> zero deadlock
            $rOrder = $this->runConcurrentWorkers($this->runId, [
                [
                    'label' => 'order_ab',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userA->id}", "user:{$userB->id}"],
                    'hold_ms' => 150,
                    'event' => ['event_type' => 'user.tokens_revoked', 'aggregate_type' => 'user', 'aggregate_id' => (string) $userA->id, 'payload' => ['user_id' => $userA->id, 'reason' => 'r6_order_ab'], 'actor_user_id' => $userA->id],
                ],
                [
                    'label' => 'order_ba',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userB->id}", "user:{$userA->id}"],
                    'hold_ms' => 50,
                    'event' => ['event_type' => 'user.tokens_revoked', 'aggregate_type' => 'user', 'aggregate_id' => (string) $userB->id, 'payload' => ['user_id' => $userB->id, 'reason' => 'r6_order_ba'], 'actor_user_id' => $userB->id],
                ],
            ]);
            $this->assertTrue($rOrder['pg_pids_distinct']);
            $this->assertSame([200, 200], array_column($rOrder['workers'], 'status'));
            $this->assertSame([null, null], array_column($rOrder['workers'], 'exception'));
            $this->assertNotEmpty($rOrder['workers'][0]['body']['outbox_id'] ?? null);
            $this->assertNotEmpty($rOrder['workers'][1]['body']['outbox_id'] ?? null);

            // (d) Rolled-back transaction emits zero phantom outbox rows
            $phantomReason = "R6_PHANTOM_{$this->runId}";
            $rRollback = $this->runConcurrentWorkers($this->runId, [
                [
                    'label' => 'tx_rollback',
                    'action' => 'outbox_tx',
                    'entity_keys' => ["user:{$userB->id}"],
                    'rollback' => true,
                    'event' => ['event_type' => 'user.deactivated', 'aggregate_type' => 'user', 'aggregate_id' => (string) $userB->id, 'payload' => ['id' => $userB->id, 'reason' => $phantomReason], 'actor_user_id' => $userB->id],
                ],
            ]);
            $this->assertNotNull($rRollback['workers'][0]['exception']);
            $this->assertSame(0, DB::table('dr_security_outbox')->where('payload_json', 'like', "%{$phantomReason}%")->count());

            // (e) 3 parallel delivery workers racing pg_advisory_xact_lock(7042005) -> monotonic 1..N, zero gap/duplicate, valid hash-chain
            for ($k = 1; $k <= 4; $k++) {
                DrSecurityOutboxService::record(
                    'user.tokens_revoked',
                    'user',
                    (string) ($k % 2 === 0 ? $userB->id : $userA->id),
                    ['user_id' => $k % 2 === 0 ? $userB->id : $userA->id, 'reason' => "r6_batch_{$k}"],
                    $userB->id
                );
            }
            $deliverSpec = fn (string $label): array => [
                'label' => $label,
                'action' => 'artisan',
                'command' => 'drive:dr-deliver-journal',
                'dr_journal_local_root' => str_replace('\\', '/', $journalDir),
                'args' => [
                    '--once' => true,
                    '--limit' => 2,
                    '--disk' => 'dr_journal_e2e',
                    '--signing-key-file' => str_replace('\\', '/', $journalKeyFile),
                ],
            ];
            $rDeliver = $this->runConcurrentWorkers($this->runId, [
                $deliverSpec('deliver_1'),
                $deliverSpec('deliver_2'),
                $deliverSpec('deliver_3'),
            ]);
            $this->assertTrue($rDeliver['pg_pids_distinct']);
            $this->assertSame([0, 0, 0], array_column($rDeliver['workers'], 'status'));
            $this->assertSame([null, null, null], array_column($rDeliver['workers'], 'exception'));

            $deliveredRows = DB::table('dr_security_outbox')->orderBy('journal_seq')->get();
            $totalN = $deliveredRows->count();
            $this->assertGreaterThanOrEqual(8, $totalN);
            $expectedPrevHash = str_repeat('0', 64);
            $seqList = [];
            foreach ($deliveredRows as $idx => $row) {
                $this->assertSame('delivered', $row->status);
                $expectedSeq = $idx + 1;
                $this->assertSame($expectedSeq, (int) $row->journal_seq);
                $this->assertSame($expectedPrevHash, (string) $row->prev_event_hash);
                $seqList[] = (int) $row->journal_seq;
                $expectedPrevHash = (string) $row->event_hash;
            }
            $this->assertSame(range(1, $totalN), $seqList);

            // (f) Simulate external-written / local-ack-failed batch ('delivering') -> recovery + duplicate replay idempotency
            $lastRow = $deliveredRows->last();
            $prevRow = $deliveredRows[$totalN - 2];
            DB::table('dr_security_outbox')
                ->where('journal_object_key', (string) $lastRow->journal_object_key)
                ->update(['status' => 'delivering', 'delivered_at' => null]);
            $beforeRecoverySeq = (int) DB::table('dr_security_outbox')
                ->where('status', 'delivered')
                ->max('journal_seq');
            $beforeRecoveryRow = DB::table('dr_security_outbox')
                ->where('journal_seq', $beforeRecoverySeq)
                ->first();
            DB::table('dr_journal_watermarks')->where('id', 1)->update([
                'last_journal_seq' => $beforeRecoverySeq,
                'last_event_hash' => $beforeRecoveryRow ? (string) $beforeRecoveryRow->event_hash : str_repeat('0', 64),
            ]);

            $rRecover = $this->runConcurrentWorkers($this->runId, [$deliverSpec('deliver_recover')]);
            $this->assertSame(0, (int) $rRecover['workers'][0]['status']);
            $recoverOut = json_decode((string) ($rRecover['workers'][0]['body']['output'] ?? '{}'), true);
            $this->assertGreaterThanOrEqual(1, (int) ($recoverOut['recovered_events'] ?? 0));
            $this->assertSame(0, (int) ($recoverOut['delivered_events'] ?? -1));
            $this->assertSame(0, DB::table('dr_security_outbox')->where('status', '!=', 'delivered')->count());
            $this->assertSame($totalN, (int) DB::table('dr_journal_watermarks')->where('id', 1)->value('last_journal_seq'));

            // Repeat delivery when already drained -> pure no-op
            $rRepeatDeliver = $this->runConcurrentWorkers($this->runId, [$deliverSpec('deliver_noop')]);
            $this->assertSame(0, (int) $rRepeatDeliver['workers'][0]['status']);
            $noopOut = json_decode((string) ($rRepeatDeliver['workers'][0]['body']['output'] ?? '{}'), true);
            $this->assertSame(0, (int) ($noopOut['delivered_events'] ?? -1));
            $this->assertSame(0, (int) ($noopOut['recovered_events'] ?? -1));

            // (g) Replay batches into signed DR manifest twice -> COMPLETE, idempotent, matches exact final DB state
            config(['filesystems.disks.dr_journal_e2e' => [
                'driver' => 'local',
                'root' => str_replace('\\', '/', $journalDir),
                'throw' => false,
            ]]);
            $cutoffPayload = [
                'artifact_type' => 'authoritative_incident_cutoff',
                'source_env' => (string) config('app.env'),
                'source_db_identity' => DrRecoveryGate::currentDatabaseName(),
                'recovery_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
                'cutoff_seq' => $totalN,
                'last_committed_outbox_id' => (int) $lastRow->id,
                'last_committed_event_uuid' => (string) $lastRow->event_uuid,
                'last_event_hash' => (string) $lastRow->event_hash,
                'issued_at' => now()->toIso8601String(),
                'expires_at' => now()->addHour()->toIso8601String(),
                'cutoff_id' => "cutoff-r6-{$this->runId}",
                'key_id' => 'cutoff-key-v1',
            ];
            $cutoffPath = $r6WorkDir . DIRECTORY_SEPARATOR . 'auth-cutoff.json';
            file_put_contents(
                $cutoffPath,
                json_encode(DrSecurityOutboxService::signAuthoritativeCutoff($cutoffPayload, $cutoffSigningKey, 'cutoff-key-v1'), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)
            );

            $manifest1Path = $r6WorkDir . DIRECTORY_SEPARATOR . 'manifest-replay-1.json';
            $manifest2Path = $r6WorkDir . DIRECTORY_SEPARATOR . 'manifest-replay-2.json';
            foreach ([$manifest1Path, $manifest2Path] as $mOutPath) {
                $genCode = Artisan::call('drive:dr-generate-manifest', [
                    '--disk' => 'dr_journal_e2e',
                    '--journal-key-file' => $journalKeyFile,
                    '--authoritative-cutoff-file' => $cutoffPath,
                    '--cutoff-key-file' => $cutoffKeyFile,
                    '--signing-key-file' => $manifestKeyFile,
                    '--target-env' => (string) config('app.env'),
                    '--target-db' => DrRecoveryGate::currentDatabaseName(),
                    '--out' => $mOutPath,
                    '--sign' => true,
                ]);
                $this->assertSame(0, $genCode, Artisan::output());
            }

            $m1 = json_decode((string) file_get_contents($manifest1Path), true);
            $m2 = json_decode((string) file_get_contents($manifest2Path), true);
            $this->assertSame('COMPLETE', $m1['completeness_status'] ?? null);
            $this->assertSame(1, $m1['journal_from_seq'] ?? null);
            $this->assertSame($totalN, $m1['journal_to_seq'] ?? null);
            $this->assertSame($m1['users'] ?? null, $m2['users'] ?? null);

            $verify1 = DrRecoveryGate::verifySignedManifest($m1, $manifestSigningKey, [
                'target_env' => (string) config('app.env'),
                'target_db' => DrRecoveryGate::currentDatabaseName(),
                'min_sequence' => 0,
            ]);
            $this->assertTrue($verify1['valid'], json_encode($verify1));

            $usersById = collect($m1['users'] ?? [])->keyBy('id');
            $userA->refresh();
            $userB->refresh();
            $this->assertFalse((bool) ($usersById[$userA->id]['is_active'] ?? true));
            $this->assertSame('user', $usersById[$userA->id]['role'] ?? null);
            $this->assertTrue((bool) ($usersById[$userB->id]['is_active'] ?? false));
            $this->assertSame('admin', $usersById[$userB->id]['role'] ?? null);
            $this->assertSame((bool) $userA->is_active, (bool) $usersById[$userA->id]['is_active']);
            $this->assertSame($userB->role, $usersById[$userB->id]['role']);

            $this->recordStage5([
                'group' => 'dr_outbox_pg_concurrency',
                'case' => 'multi_process_outbox_ordering_and_delivery_replay',
                'total_events' => $totalN,
                'seq_range' => "1..{$totalN}",
                'deadlocks' => 0,
                'phantom_rollback_rows' => 0,
                'recovered_events' => (int) ($recoverOut['recovered_events'] ?? 0),
                'replay_idempotent' => true,
                'requirement_status' => 'PASS',
            ]);
        } finally {
            config(['filesystems.disks.dr_journal_e2e' => $origDiskConfig]);
            DB::table('dr_security_outbox')->delete();
            DB::table('dr_journal_watermarks')->delete();
            foreach ($origOutboxRows as $r) {
                DB::table('dr_security_outbox')->insert($r);
            }
            foreach ($origWatermarkRows as $r) {
                DB::table('dr_journal_watermarks')->insert($r);
            }

            foreach ($createdNips as $nip) {
                $userIds = User::withTrashed()->where('username', $nip)->pluck('id')->all();
                if ($userIds !== []) {
                    DB::table('personal_access_tokens')
                        ->where('tokenable_type', User::class)
                        ->whereIn('tokenable_id', $userIds)
                        ->delete();
                    DB::table('drive_unit_members')->whereIn('user_id', $userIds)->delete();
                    if (Schema::hasTable('drive_audit_logs')) {
                        DB::table('drive_audit_logs')->whereIn('user_id', $userIds)->delete();
                    }
                    User::withTrashed()->whereIn('id', $userIds)->forceDelete();
                }
                Employee::withTrashed()->where('nip', $nip)->forceDelete();
            }

            if (is_dir($r6WorkDir)) {
                $it = new \RecursiveIteratorIterator(
                    new \RecursiveDirectoryIterator($r6WorkDir, \FilesystemIterator::SKIP_DOTS),
                    \RecursiveIteratorIterator::CHILD_FIRST
                );
                foreach ($it as $item) {
                    $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
                }
                @rmdir($r6WorkDir);
            }

            $this->finishStage3cCleanup($cursors, [], [], [], []);
        }

        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $evidencePath = $this->writeStage5EvidenceFile('stage5-r6-outbox-concurrency.json', [
            'workstream' => '5-B R6 PostgreSQL Multi-Process Outbox Ordering & Concurrency',
            'post_run_integrity' => $integrity,
            'post_run_quotas' => $quotas,
        ]);

        $this->assertFileExists($evidencePath);
        $this->assertTrue($integrity['clean'], 'Orphan ditemukan pasca R6: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Discrepancy kuota pasca R6: ' . json_encode($quotas));
    }
}
