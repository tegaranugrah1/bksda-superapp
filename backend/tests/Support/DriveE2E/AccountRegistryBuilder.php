<?php

namespace Tests\Support\DriveE2E;

use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use Illuminate\Support\Facades\DB;

/**
 * Registry pembuat 41 akun baseline + 6 akun sementara (total 47 akun sintetis)
 * berbasis OrganizationDiscovery, pending-resource pre-registration, dan atomic registry JSON
 * tanpa pernah menulis password plaintext ke disk/output.
 */
class AccountRegistryBuilder
{
    /**
     * Susun spesifikasi 41 akun baseline + 6 akun sementara berdasarkan topologi lokasi aktual.
     *
     * @param  array<string, mixed>  $topology
     * @return array{baseline: list<array<string, mixed>>, temporary: list<array<string, mixed>>}
     */
    public static function buildSpecifications(array $topology): array
    {
        $baseline = [
            [
                'code' => 'SA-01',
                'group' => 'baseline',
                'label' => 'Super Admin Organisasi',
                'role' => 'super_admin',
                'access_modules' => ['drive', 'kepegawaian', 'bmn'],
                'module_roles' => ['drive' => 'admin', 'kepegawaian' => 'admin'],
                'unit_role' => null,
                'location_code' => 'balai-samarinda',
                'jabatan' => 'Kepala Balai / Super Admin E2E',
            ],
            [
                'code' => 'ADM-BALAI',
                'group' => 'baseline',
                'label' => 'Admin Kantor Balai Samarinda',
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'unit_role' => 'office_admin',
                'location_code' => 'balai-samarinda',
                'jabatan' => 'Admin Kantor Balai E2E',
            ],
            [
                'code' => 'ADM-SKW1',
                'group' => 'baseline',
                'label' => 'Admin Kantor SKW I Berau',
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'unit_role' => 'office_admin',
                'location_code' => 'skw-1-berau',
                'jabatan' => 'Admin Kantor SKW I E2E',
            ],
            [
                'code' => 'ADM-SKW2',
                'group' => 'baseline',
                'label' => 'Admin Kantor SKW II Tenggarong',
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'unit_role' => 'office_admin',
                'location_code' => 'skw-2-tenggarong',
                'jabatan' => 'Admin Kantor SKW II E2E',
            ],
            [
                'code' => 'ADM-SKW3',
                'group' => 'baseline',
                'label' => 'Admin Kantor SKW III Balikpapan',
                'role' => 'admin',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'admin'],
                'unit_role' => 'office_admin',
                'location_code' => 'skw-3-balikpapan',
                'jabatan' => 'Admin Kantor SKW III E2E',
            ],
            [
                'code' => 'USR-BALAI-1',
                'group' => 'baseline',
                'label' => 'Pegawai Balai Urusan Kepegawaian (TU)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'ruang_tu',
                'jabatan' => 'Analis Kepegawaian Balai E2E',
            ],
            [
                'code' => 'USR-BALAI-2',
                'group' => 'baseline',
                'label' => 'Pegawai Balai Urusan Keuangan',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'ruang_keuangan',
                'jabatan' => 'Bendahara Balai E2E',
            ],
            [
                'code' => 'USR-SKW1-1',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW I Berau 1',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-1-berau',
                'jabatan' => 'Staf SKW I Berau E2E',
            ],
            [
                'code' => 'USR-SKW1-2',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW I Berau 2',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-1-berau',
                'jabatan' => 'Staf SKW I Berau E2E',
            ],
            [
                'code' => 'USR-SKW2-1',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW II Tenggarong 1',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-2-tenggarong',
                'jabatan' => 'Staf SKW II Tenggarong E2E',
            ],
            [
                'code' => 'USR-SKW2-2',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW II Tenggarong 2',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-2-tenggarong',
                'jabatan' => 'Staf SKW II Tenggarong E2E',
            ],
            [
                'code' => 'USR-SKW3-1',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW III Balikpapan 1',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-3-balikpapan',
                'jabatan' => 'Staf SKW III Balikpapan E2E',
            ],
            [
                'code' => 'USR-SKW3-2',
                'group' => 'baseline',
                'label' => 'Pegawai Kantor SKW III Balikpapan 2',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'skw-3-balikpapan',
                'jabatan' => 'Staf SKW III Balikpapan E2E',
            ],
        ];

        $resortCodes = array_keys($topology['resorts'] ?? []);
        sort($resortCodes, SORT_NATURAL);
        foreach ($resortCodes as $idx => $resorCode) {
            $num = str_pad((string) ($idx + 1), 2, '0', STR_PAD_LEFT);
            $resorName = (string) ($topology['resorts'][$resorCode]['name'] ?? $resorCode);
            foreach (['A', 'B'] as $slot) {
                $baseline[] = [
                    'code' => "USR-R{$num}-{$slot}",
                    'group' => 'baseline',
                    'label' => "Polhut {$resorName} ({$slot})",
                    'role' => 'pegawai',
                    'access_modules' => ['drive'],
                    'module_roles' => ['drive' => 'user'],
                    'unit_role' => 'editor',
                    'location_code' => $resorCode,
                    'jabatan' => "Polisi Kehutanan {$resorCode} E2E",
                ];
            }
        }

        $temporary = [
            [
                'code' => 'TMP-01',
                'group' => 'temporary',
                'label' => 'Pegawai Baru Lifecycle (USR-BARU)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'resor_01',
                'jabatan' => 'CPNS / PPPK Baru E2E',
            ],
            [
                'code' => 'TMP-02',
                'group' => 'temporary',
                'label' => 'Pegawai Mutasi Lifecycle (USR-MUTASI)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'resor_05',
                'jabatan' => 'Staf Mutasi E2E',
            ],
            [
                'code' => 'TMP-03',
                'group' => 'temporary',
                'label' => 'Pegawai Nonaktif & Handover (USR-NONAKTIF)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'resor_10',
                'jabatan' => 'Staf Target Handover E2E',
            ],
            [
                'code' => 'TMP-04',
                'group' => 'temporary',
                'label' => 'Kandidat Pengganti Admin Kantor (ADM-PENGGANTI)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'balai-samarinda',
                'jabatan' => 'Kandidat Admin Kantor E2E',
            ],
            [
                'code' => 'TMP-05',
                'group' => 'temporary',
                'label' => 'User IAM Non-Drive (IAM-NONDRIVE)',
                'role' => 'pegawai',
                'access_modules' => ['kepegawaian'],
                'module_roles' => ['kepegawaian' => 'user'],
                'unit_role' => null,
                'location_code' => 'balai-samarinda',
                'jabatan' => 'Pegawai Tanpa Modul Drive E2E',
            ],
            [
                'code' => 'TMP-06',
                'group' => 'temporary',
                'label' => 'User Uji Keamanan & 2FA (USR-SEC-2FA)',
                'role' => 'pegawai',
                'access_modules' => ['drive'],
                'module_roles' => ['drive' => 'user'],
                'unit_role' => 'editor',
                'location_code' => 'balai-samarinda',
                'jabatan' => 'Subjek Uji Keamanan E2E',
            ],
        ];

        return [
            'baseline' => $baseline,
            'temporary' => $temporary,
        ];
    }

    /**
     * Provision akun E2E ke bksda_superapp_e2e dengan pre-registrasi pending resource
     * dan tulis account-registry.json ter-redaksi (zero password plaintext).
     *
     * @return array{
     *     run_id: string,
     *     topology_summary: array<string, int>,
     *     accounts: array<string, array<string, mixed>>,
     *     credentials: array<string, array{username: string, email: string, password: string}>,
     *     registry_path: string
     * }
     */
    public static function provision(string $runId, bool $includeTemporary = true): array
    {
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        IntegrityAndCleanupService::validateRunId($runId);

        $topology = OrganizationDiscovery::discoverAndValidate();
        $specsMap = self::buildSpecifications($topology);
        $specs = $includeTemporary
            ? array_merge($specsMap['baseline'], $specsMap['temporary'])
            : $specsMap['baseline'];

        $shortTag = strtoupper(substr(hash('sha256', $runId), 0, 8));
        $accounts = [];
        $credentials = [];

        foreach ($specs as $spec) {
            $created = self::insertAccountFromSpec($runId, $shortTag, $spec, $topology);
            $code = $spec['code'];
            $credentials[$code] = [
                'username' => $created['username'],
                'email' => $created['email'],
                'password' => $created['_plain_password'],
            ];
            unset($created['_plain_password']);
            $accounts[$code] = $created;
        }

        $dir = IntegrityAndCleanupService::runDir($runId);
        $registryPath = $dir . DIRECTORY_SEPARATOR . 'account-registry.json';
        $tmpPath = $registryPath . '.tmp';
        file_put_contents($tmpPath, json_encode([
            'run_id' => $runId,
            'created_at' => gmdate('c'),
            'baseline_count' => count(array_filter($accounts, static fn (array $a): bool => $a['group'] === 'baseline')),
            'temporary_count' => count(array_filter($accounts, static fn (array $a): bool => $a['group'] === 'temporary')),
            'total_count' => count($accounts),
            'topology_summary' => $topology['summary'],
            'accounts' => array_values($accounts),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        rename($tmpPath, $registryPath);

        return [
            'run_id' => $runId,
            'topology_summary' => $topology['summary'],
            'accounts' => $accounts,
            'credentials' => $credentials,
            'registry_path' => $registryPath,
        ];
    }

    /**
     * Provision 1 akun smoke minimal untuk Stage 2 browser smoke.
     *
     * @return array{account: array<string, mixed>, credentials: array{username: string, email: string, password: string}}
     */
    public static function provisionSingleSmokeAccount(string $runId, string $locationCode = 'balai-samarinda', string $unitRole = 'editor'): array
    {
        E2eSafetyGuard::enforceOrFail('INTEGRATION_E2E', [], true);
        IntegrityAndCleanupService::validateRunId($runId);
        $topology = OrganizationDiscovery::discoverAndValidate();
        $shortTag = strtoupper(substr(hash('sha256', $runId), 0, 8));

        $spec = [
            'code' => 'SMOKE-01',
            'group' => 'smoke',
            'label' => 'Akun Smoke Stage 2 E2E',
            'role' => 'pegawai',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'unit_role' => $unitRole,
            'location_code' => $locationCode,
            'jabatan' => 'Pegawai Smoke E2E',
        ];

        $created = self::insertAccountFromSpec($runId, $shortTag, $spec, $topology);
        $creds = [
            'username' => $created['username'],
            'email' => $created['email'],
            'password' => $created['_plain_password'],
        ];
        unset($created['_plain_password']);

        return [
            'account' => $created,
            'credentials' => $creds,
        ];
    }

    /**
     * @param  array<string, mixed>  $spec
     * @param  array<string, mixed>  $topology
     * @return array<string, mixed>
     */
    private static function insertAccountFromSpec(string $runId, string $shortTag, array $spec, array $topology): array
    {
        $locMeta = $topology['locations_by_code'][$spec['location_code']] ?? null;
        if (! $locMeta) {
            throw new \RuntimeException("Lokasi '{$spec['location_code']}' tidak ditemukan dalam OrganizationDiscovery.");
        }

        $location = Location::with('parent')->findOrFail($locMeta['id']);
        $codeSlug = strtolower(preg_replace('/[^a-zA-Z0-9]/', '', $spec['code']) ?: 'usr');
        $username = "E2E_{$shortTag}_{$spec['code']}";
        $email = "e2e.{$codeSlug}.{$shortTag}@e2e.bksda.invalid";
        $plainPassword = bin2hex(random_bytes(8)) . '!E2e#9';

        // Pre-registrasi SEBELUM DB insert agar interrupted crash tetap terlacak untuk cleanup.
        IntegrityAndCleanupService::appendPendingResource($runId, 'user_username', $username);
        IntegrityAndCleanupService::appendPendingResource($runId, 'employee_nip', $username);

        return DB::transaction(function () use ($runId, $spec, $location, $locMeta, $username, $email, $plainPassword): array {
            $user = User::create([
                'name' => "{$spec['label']} [{$spec['code']}]",
                'username' => $username,
                'email' => $email,
                'password' => $plainPassword,
                'must_change_password' => false,
                'role' => $spec['role'],
                'access_modules' => $spec['access_modules'],
                'module_roles' => $spec['module_roles'],
                'permissions' => [],
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($runId, 'user_id', (int) $user->id, ['code' => $spec['code']]);

            $employee = Employee::create([
                'nip' => $username,
                'nama_lengkap' => $spec['label'],
                'jabatan' => $spec['jabatan'],
                'satuan_kerja' => $location->effectiveUnitKerja(),
                'resor' => $location->derivedResorCode(),
                'location_id' => $location->id,
                'email' => $email,
                'is_active' => true,
            ]);
            IntegrityAndCleanupService::appendPendingResource($runId, 'employee_id', (int) $employee->id, ['code' => $spec['code']]);

            $memberId = null;
            if (! empty($spec['unit_role']) && ! empty($locMeta['drive_unit_id'])) {
                $memberId = (int) DB::table('drive_unit_members')->insertGetId([
                    'drive_unit_id' => (int) $locMeta['drive_unit_id'],
                    'user_id' => (int) $user->id,
                    'role' => (string) $spec['unit_role'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                IntegrityAndCleanupService::appendPendingResource($runId, 'drive_unit_member_id', $memberId, ['code' => $spec['code']]);
            }

            return [
                'code' => $spec['code'],
                'group' => $spec['group'],
                'label' => $spec['label'],
                'user_id' => (int) $user->id,
                'employee_id' => (int) $employee->id,
                'drive_unit_member_id' => $memberId,
                'username' => $username,
                'email' => $email,
                'role' => $spec['role'],
                'access_modules' => $spec['access_modules'],
                'module_roles' => $spec['module_roles'],
                'unit_role' => $spec['unit_role'],
                'drive_unit_id' => $locMeta['drive_unit_id'],
                'unit_slug' => $locMeta['unit_slug'],
                'location_code' => $locMeta['code'],
                'location_id' => $locMeta['id'],
                'satuan_kerja' => $employee->satuan_kerja,
                'resor' => $employee->resor,
                '_plain_password' => $plainPassword,
            ];
        });
    }
}
