<?php

namespace Tests\Support\DriveE2E;

use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Support\Security\DriveAccess;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;

/**
 * Helper bersama untuk 3 suite TO-BE Stage 3B E2E tanpa duplikasi boilerplate HTTP/cleanup.
 */
trait Stage3bTestHelpers
{
    private string $runId = '';
    private Stage3aEvidenceRecorder $recorder;
    /** @var array<int, string> */
    private array $tokens = [];

    protected function findAccountByLocation(array $accounts, string $locationCode): array
    {
        foreach ($accounts as $acc) {
            if (($acc['location_code'] ?? '') === $locationCode) {
                return $acc;
            }
        }

        throw new \RuntimeException("Account for location {$locationCode} not found");
    }

    protected function tokenFor(int $userId): string
    {
        if (! isset($this->tokens[$userId])) {
            $user = User::findOrFail($userId);
            $tok = $user->createToken('e2e-stage3b')->plainTextToken;
            $this->tokens[$userId] = $tok;
            $this->recorder->registerSecrets([$tok]);
        }

        return $this->tokens[$userId];
    }

    protected function apiCall(int $userId, string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($this->tokenFor($userId))->json($method, $uri, $data);
    }

    protected function anonApiCall(string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withoutToken()->withHeaders(['Accept' => 'application/json'])->json($method, $uri, $data);
    }

    protected function rawTokenCall(string $token, string $method, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        DriveAccess::clearCache();

        return $this->withToken($token)->json($method, $uri, $data);
    }

    /**
     * @return array<string, mixed>
     */
    protected function createFolderViaApi(int $userId, string $name, ?int $parentId, ?int $unitId): array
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
    protected function uploadRealFileViaApi(int $userId, string $localPath, string $name, ?int $folderId, ?int $unitId): array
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
        $stagingKey = (string) ($init->json('staging_s3_key') ?: $init->json('s3_key'));
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', $uploadId);
        IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', $stagingKey);

        $put = Http::withBody($bytes, $mime)->put((string) $init->json('presigned_url'));
        $this->assertTrue($put->successful());

        $done = $this->apiCall($userId, 'POST', '/api/drive/upload/complete', ['upload_id' => $uploadId]);
        $done->assertStatus(201);
        $file = (array) $done->json('file');
        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $file['id']);
        if (! empty($file['s3_key'])) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $file['s3_key']);
        }

        return $file;
    }

    protected function registerPostCursorResources(
        int $auditCursorId,
        int $folderCursorId,
        int $fileCursorId,
        int $shareCursorId = 0
    ): void {
        if ($this->runId === '') {
            return;
        }

        $folderIds = DB::table('drive_folders')->where('id', '>', $folderCursorId)->pluck('id');
        foreach ($folderIds as $id) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_folder_id', (int) $id);
        }

        $files = DB::table('drive_files')->where('id', '>', $fileCursorId)->get(['id', 's3_key']);
        foreach ($files as $f) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_file_id', (int) $f->id);
            if (! empty($f->s3_key)) {
                IntegrityAndCleanupService::appendPendingResource($this->runId, 's3_key', (string) $f->s3_key);
            }
        }

        $shareIds = DB::table('drive_shares')->where('id', '>', $shareCursorId)->pluck('id');
        foreach ($shareIds as $id) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_share_id', (int) $id);
        }

        $auditIds = DB::table('audit_logs')->where('id', '>', $auditCursorId)->pluck('id');
        foreach ($auditIds as $id) {
            IntegrityAndCleanupService::appendPendingResource($this->runId, 'audit_log_id', (int) $id);
        }
    }

    /**
     * Inisialisasi terpusat untuk setiap suite Stage 3C agar terisolasi independen & teraudit.
     *
     * @return array{
     *     topology: array<string, mixed>,
     *     prov: array<string, mixed>,
     *     accounts: array<string, array<string, mixed>>,
     *     cursors: array<string, int>,
     *     fixtures: array<string, mixed>
     * }
     */
    protected function beginStage3cSuite(string $suiteSlug): array
    {
        $this->tokens = [];
        $this->runId = 'stage3c_' . preg_replace('/[^a-z0-9_]/i', '_', $suiteSlug) . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(3));
        $this->recorder = new Stage3aEvidenceRecorder($suiteSlug, $this->runId, 'stage3c');
        IntegrityAndCleanupService::acquireRunLock($this->runId, 'INTEGRATION_E2E');

        $cursors = [
            'audit_logs' => (int) (DB::table('audit_logs')->max('id') ?? 0),
            'drive_folders' => (int) (DB::table('drive_folders')->max('id') ?? 0),
            'drive_files' => (int) (DB::table('drive_files')->max('id') ?? 0),
            'drive_shares' => (int) (DB::table('drive_shares')->max('id') ?? 0),
            'drive_uploads' => (string) (DB::table('drive_uploads')->orderByDesc('created_at')->value('id') ?? ''),
            'kpg_employee_histories' => (int) (DB::table('kpg_employee_histories')->max('id') ?? 0),
            'drive_units' => (int) (DB::table('drive_units')->max('id') ?? 0),
        ];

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

        return [
            'topology' => $topology,
            'prov' => $prov,
            'accounts' => $prov['accounts'],
            'cursors' => $cursors,
            'fixtures' => $fixtures,
        ];
    }

    /**
     * Provision/re-provision ke-4 Admin Kantor (Balai, SKW I, SKW II, SKW III) melalui endpoint IAM nyata.
     */
    protected function reprovisionAllOfficeAdminsViaIam(int $superAdminUserId, array $accounts, array $topology): void
    {
        $map = [
            'ADM-BALAI' => (int) $topology['units_by_slug']['balai-samarinda']['id'],
            'ADM-SKW1' => (int) $topology['units_by_slug']['skw-1-berau']['id'],
            'ADM-SKW2' => (int) $topology['units_by_slug']['skw-2-tenggarong']['id'],
            'ADM-SKW3' => (int) $topology['units_by_slug']['skw-3-balikpapan']['id'],
        ];

        foreach ($map as $code => $unitId) {
            $acc = $accounts[$code];
            $this->apiCall($superAdminUserId, 'PUT', "/api/kepegawaian/employees/{$acc['employee_id']}/access", [
                'role' => 'user',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
            ])->assertStatus(200);

            $grant = $this->apiCall($superAdminUserId, 'PUT', "/api/kepegawaian/employees/{$acc['employee_id']}/access", [
                'role' => 'admin',
                'is_active' => true,
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'drive_admin_unit_id' => $unitId,
            ]);
            $grant->assertStatus(200);
            $this->assertTrue((bool) $grant->json('data.drive_admin_scope.consistent'));
            $this->assertSame($unitId, (int) $grant->json('data.drive_admin_scope.assigned_unit_id'));
        }
    }

    /**
     * Cleanup terpusat + pemulihan metadata unit/lokasi untuk Stage 3C agar DB & RustFS kembali bersih.
     *
     * @param  array<string, int|string>  $cursors
     * @param  array<int, int>  $restoredUnitQuotas
     * @param  array<string, array<string, mixed>>  $restoredLocationSnapshots
     * @param  list<string>  $tempLocationIds
     * @param  list<int>  $tempUnitIds
     */
    protected function finishStage3cCleanup(
        array $cursors,
        array $restoredUnitQuotas = [],
        array $restoredLocationSnapshots = [],
        array $tempLocationIds = [],
        array $tempUnitIds = []
    ): void {
        try {
            foreach ($restoredUnitQuotas as $uId => $origQuota) {
                DB::table('drive_units')->where('id', $uId)->update(['storage_quota_bytes' => $origQuota]);
            }

            foreach ($restoredLocationSnapshots as $locId => $attrs) {
                Location::where('id', $locId)->update($attrs);
            }

            if ($this->runId !== '') {
                if ($tempLocationIds !== []) {
                    DB::table('bmn_locations')->whereIn('id', $tempLocationIds)->update(['parent_id' => null]);
                }
                foreach ($tempLocationIds as $locId) {
                    IntegrityAndCleanupService::appendPendingResource($this->runId, 'temp_location_id', (string) $locId);
                }
                foreach (DB::table('drive_uploads')->where('created_at', '>=', now()->subHours(2))->pluck('id') as $uid) {
                    if ((string) $uid !== (string) ($cursors['drive_uploads'] ?? '')) {
                        IntegrityAndCleanupService::appendPendingResource($this->runId, 'drive_upload_id', (string) $uid);
                    }
                }
                if (! empty($cursors['kpg_employee_histories'])) {
                    DB::table('kpg_employee_histories')->where('id', '>', (int) $cursors['kpg_employee_histories'])->delete();
                }

                $this->registerPostCursorResources(
                    (int) ($cursors['audit_logs'] ?? 0),
                    (int) ($cursors['drive_folders'] ?? 0),
                    (int) ($cursors['drive_files'] ?? 0),
                    (int) ($cursors['drive_shares'] ?? 0)
                );

                IntegrityAndCleanupService::cleanupRun($this->runId, true);

                if ($tempUnitIds !== []) {
                    DB::table('drive_folders')->whereIn('unit_id', $tempUnitIds)->update(['parent_id' => null]);
                    DB::table('drive_folders')->whereIn('unit_id', $tempUnitIds)->delete();
                    DB::table('drive_unit_members')->whereIn('drive_unit_id', $tempUnitIds)->delete();
                    DB::table('drive_units')->whereIn('id', $tempUnitIds)->delete();
                }

                if (! empty($cursors['drive_units'])) {
                    $extraUnits = DB::table('drive_units')->where('id', '>', (int) $cursors['drive_units'])->pluck('id')->all();
                    if ($extraUnits !== []) {
                        DB::table('drive_folders')->whereIn('unit_id', $extraUnits)->update(['parent_id' => null]);
                        DB::table('drive_folders')->whereIn('unit_id', $extraUnits)->delete();
                        DB::table('drive_unit_members')->whereIn('drive_unit_id', $extraUnits)->delete();
                        DB::table('drive_units')->whereIn('id', $extraUnits)->delete();
                    }
                }

                IntegrityAndCleanupService::releaseRunLock($this->runId);
            }
        } finally {
            config(['auth.two_factor_enforce' => false]);
            DriveAccess::clearCache();
        }
    }

    protected function assertStage3cClean(): void
    {
        $integrity = IntegrityAndCleanupService::scanIntegrity();
        $quotas = IntegrityAndCleanupService::reconcileQuotas();
        $this->assertTrue($integrity['clean'], 'Post-run Stage 3C integrity harus clean: ' . json_encode($integrity));
        $this->assertTrue($quotas['consistent'], 'Post-run Stage 3C quotas harus consistent: ' . json_encode($quotas));
    }
}
