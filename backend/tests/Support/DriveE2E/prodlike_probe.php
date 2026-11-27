<?php

declare(strict_types=1);

use App\Events\AdminInboxChanged;
use App\Events\PortalNotificationCreated;
use App\Events\UserAccessChanged;
use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\PortalNotification;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use Illuminate\Broadcasting\BroadcastEvent;
use Illuminate\Contracts\Broadcasting\Factory as BroadcastingFactory;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\Support\DriveE2E\AccountRegistryBuilder;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\OrganizationDiscovery;

$backendRoot = '/var/www';
require $backendRoot . '/vendor/autoload.php';
$app = require $backendRoot . '/bootstrap/app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

require_once $backendRoot . '/tests/Support/DriveE2E/E2eSafetyGuard.php';
require_once $backendRoot . '/tests/Support/DriveE2E/OrganizationDiscovery.php';
require_once $backendRoot . '/tests/Support/DriveE2E/AccountRegistryBuilder.php';

E2eSafetyGuard::enforceOrFail('PRODUCTION_LIKE_E2E', [], true);

$mode = $argv[1] ?? '--seed';

function signedManifestFile(int $sequence, string $manifestId, string $path): string
{
    $signingKey = (string) ($_ENV['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY'] ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY') ?: '');
    $now = gmdate('c');
    $payload = [
        'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
        'manifest_id' => $manifestId,
        'sequence' => $sequence,
        'previous_sequence' => max(0, $sequence - 1),
        'source_env' => 'e2e_primary',
        'target_env' => (string) config('app.env', 'e2e'),
        'target_db_identity' => DrRecoveryGate::currentDatabaseName(),
        'generated_at' => $now,
        'expires_at' => gmdate('c', time() + 3600),
        'token_revocation_cutoff' => $now,
        'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint((string) config('app.key')),
        'completeness_status' => 'COMPLETE',
        'authoritative_cutoff_id' => 'prodlike-cutoff-' . $manifestId,
        'authoritative_cutoff_seq' => max(1, $sequence),
        'users' => [],
        'unit_members' => [],
        'unit_member_user_ids' => [],
        'unit_member_removals' => [],
        'employees' => [],
        'deleted_share_ids' => [],
        'restricted_folder_ids' => [],
        'deactivated_location_ids' => [],
        'handed_over_folders' => [],
        'handed_over_files' => [],
        'force_deleted_files' => [],
    ];
    $signed = DrRecoveryGate::signManifest($payload, $signingKey);
    $dir = dirname($path);
    if (! is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    file_put_contents($path, json_encode($signed, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);

    return $path;
}

function applyManifestAndReopen(?int $sequence, string $manifestId): array
{
    $locksDir = '/var/www/storage/prodlike/locks';
    if ($sequence === null) {
        $state = DrRecoveryGate::readState();
        $sequence = ((int) ($state['last_sequence'] ?? 0)) + 1;
    }
    $manifestPath = signedManifestFile($sequence, $manifestId, "{$locksDir}/manifest-seq{$sequence}.json");
    $checkpointPath = "{$locksDir}/dr-checkpoint.json";
    $targetDb = DrRecoveryGate::currentDatabaseName();
    $targetEnv = (string) config('app.env', 'e2e');

    $dryCode = Artisan::call('drive:dr-reconcile', [
        '--dry-run' => true,
        '--manifest' => $manifestPath,
        '--target-env' => $targetEnv,
        '--target-host' => 'db-prodlike',
        '--target-port' => '5432',
        '--target-db' => $targetDb,
        '--operator' => 'stage7-op',
    ]);
    $dryOut = trim(Artisan::output());
    $dryJson = json_decode($dryOut, true);
    if ($dryCode !== 0 || ! is_array($dryJson) || empty($dryJson['plan_checksum'])) {
        throw new \RuntimeException("Dry-run manifest seq{$sequence} gagal ({$dryCode}): {$dryOut}");
    }

    $applyCode = Artisan::call('drive:dr-reconcile', [
        '--apply' => true,
        '--manifest' => $manifestPath,
        '--target-env' => $targetEnv,
        '--target-host' => 'db-prodlike',
        '--target-port' => '5432',
        '--target-db' => $targetDb,
        '--plan-checksum' => $dryJson['plan_checksum'],
        '--checkpoint' => $checkpointPath,
        '--operator' => 'stage7-op',
    ]);
    $applyOut = trim(Artisan::output());
    if ($applyCode !== 0) {
        throw new \RuntimeException("Apply manifest seq{$sequence} gagal ({$applyCode}): {$applyOut}");
    }

    $lockedBeforeReopen = DrRecoveryGate::isLocked();

    $reopenCode = Artisan::call('drive:dr-reconcile', [
        '--reopen' => true,
        '--require-dual-control' => true,
        '--operator' => 'stage7-op',
        '--reviewer' => 'stage7-reviewer',
        '--target-env' => $targetEnv,
        '--target-host' => 'db-prodlike',
        '--target-port' => '5432',
        '--target-db' => $targetDb,
        '--checkpoint' => $checkpointPath,
        '--storage-isolated' => true,
        '--confirm-manual-review' => true,
    ]);
    $reopenOut = trim(Artisan::output());
    if ($reopenCode !== 0) {
        throw new \RuntimeException("Reopen gate seq{$sequence} gagal ({$reopenCode}): {$reopenOut}");
    }

    return [
        'sequence' => $sequence,
        'plan_checksum' => $dryJson['plan_checksum'],
        'locked_before_reopen' => $lockedBeforeReopen,
        'locked_after_reopen' => DrRecoveryGate::isLocked(),
    ];
}

if ($mode === '--bootstrap-open') {
    if (! is_file(DrRecoveryGate::initMarkerPath())) {
        $initCode = Artisan::call('drive:dr-reconcile', [
            '--init-bootstrap' => 'fresh_install',
            '--operator' => 'stage7-op',
            '--target-env' => (string) config('app.env', 'e2e'),
            '--target-host' => 'db-prodlike',
            '--target-port' => '5432',
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
        ]);
        $initOut = trim(Artisan::output());
        if ($initCode !== 0) {
            throw new \RuntimeException("Init bootstrap gagal ({$initCode}): {$initOut}");
        }
    }
    $lockedAfterInit = DrRecoveryGate::isLocked();
    $res = applyManifestAndReopen(1, 'prodlike-bootstrap-seq1-' . bin2hex(random_bytes(3)));
    echo json_encode(array_merge(['ok' => true, 'locked_after_init' => $lockedAfterInit], $res), JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

if ($mode === '--seed') {
    $bootSaPass = bin2hex(random_bytes(8)) . '!Pl#7';
    $sa = User::where('username', 'PL_SA-01')->first();
    if (! $sa) {
        $sa = User::create([
            'name' => 'Super Admin Prodlike Bootstrap',
            'username' => 'PL_SA-01',
            'email' => 'pl.sa01@e2e.bksda.invalid',
            'password' => $bootSaPass,
            'must_change_password' => false,
            'role' => 'super_admin',
            'access_modules' => ['bmn', 'kepegawaian', 'drive', 'dereporting', 'surat'],
            'module_roles' => ['drive' => 'super_admin'],
            'permissions' => [],
            'is_active' => true,
        ]);
    }

    foreach ([
        1 => ['name' => 'Balai BKSDA Kalimantan Timur', 'slug' => 'balai-samarinda'],
        2 => ['name' => 'Seksi Konservasi Wilayah I Berau', 'slug' => 'skw-1-berau'],
        3 => ['name' => 'Seksi Konservasi Wilayah II Tenggarong', 'slug' => 'skw-2-tenggarong'],
        4 => ['name' => 'Seksi Konservasi Wilayah III Balikpapan', 'slug' => 'skw-3-balikpapan'],
    ] as $unitId => $meta) {
        DriveUnit::updateOrCreate(['id' => $unitId], $meta);
    }

    DriveFolder::withTrashed()
        ->whereNull('location_id')
        ->where('folder_scope', 'ruangan')
        ->forceDelete();

    Artisan::call('db:seed', ['--class' => \Database\Seeders\BmnMasterDataSeeder::class, '--force' => true]);
    Location::syncHierarchyAndBackfill();

    foreach (Location::whereIn('location_type', [Location::TYPE_BALAI, Location::TYPE_SEKSI])->get() as $officeLoc) {
        if ($officeLoc->drive_unit_id && ! DriveFolder::where('location_id', $officeLoc->id)->exists()) {
            $label = match ($officeLoc->code) {
                'balai-samarinda' => 'Berkas Umum & Koordinasi Balai',
                'skw-1-berau' => 'Berkas Umum & Koordinasi SKW I',
                'skw-2-tenggarong' => 'Berkas Umum & Koordinasi SKW II',
                default => 'Berkas Umum & Koordinasi SKW III',
            };
            DriveFolder::create([
                'unit_id' => $officeLoc->drive_unit_id,
                'location_id' => $officeLoc->id,
                'user_id' => $sa->id,
                'parent_id' => null,
                'name' => $label,
                'is_restricted' => false,
                'folder_scope' => 'general',
                'color' => '#64748B',
            ]);
        }
    }

    $reconcileCode = Artisan::call('drive:reconcile-org-folders', ['--apply' => true]);
    if ($reconcileCode !== 0) {
        throw new \RuntimeException('drive:reconcile-org-folders --apply gagal: ' . Artisan::output());
    }
    DriveAccess::clearCache();

    $topology = OrganizationDiscovery::discoverAndValidate();
    $balaiUnitId = (int) $topology['units_by_slug']['balai-samarinda']['id'];
    DriveUnit::whereKey($balaiUnitId)->update([
        'storage_quota_bytes' => 10 * 1024 * 1024 * 1024,
    ]);

    $specsMap = AccountRegistryBuilder::buildSpecifications($topology);
    $specs = array_merge($specsMap['baseline'], $specsMap['temporary']);
    $accounts = [];

    foreach ($specs as $spec) {
        $locMeta = $topology['locations_by_code'][$spec['location_code']] ?? null;
        if (! $locMeta) {
            throw new \RuntimeException("Lokasi {$spec['location_code']} tidak ditemukan.");
        }
        $location = Location::with('parent')->findOrFail($locMeta['id']);
        $codeSlug = strtolower(preg_replace('/[^a-zA-Z0-9]/', '', $spec['code']) ?: 'usr');
        $username = 'PL_' . $spec['code'];
        $email = "pl.{$codeSlug}@e2e.bksda.invalid";
        $plainPass = bin2hex(random_bytes(8)) . '!Pl#7';

        $user = User::where('username', $username)->first();
        if (! $user) {
            $user = User::create([
                'name' => "{$spec['label']} [{$spec['code']}]",
                'username' => $username,
                'email' => $email,
                'password' => $plainPass,
                'must_change_password' => false,
                'role' => $spec['role'],
                'access_modules' => $spec['access_modules'],
                'module_roles' => $spec['module_roles'],
                'permissions' => [],
                'is_active' => true,
            ]);
        } else {
            $user->forceFill([
                'password' => $plainPass,
                'is_active' => true,
                'role' => $spec['role'],
                'access_modules' => $spec['access_modules'],
                'module_roles' => $spec['module_roles'],
                'must_change_password' => false,
            ])->save();
        }

        $emp = Employee::where('nip', $username)->first();
        if (! $emp) {
            $emp = Employee::create([
                'nip' => $username,
                'nama_lengkap' => $spec['label'],
                'jabatan' => $spec['jabatan'],
                'satuan_kerja' => $location->effectiveUnitKerja(),
                'resor' => $location->derivedResorCode(),
                'location_id' => $location->id,
                'email' => $email,
                'is_active' => true,
            ]);
        }

        if (! empty($spec['unit_role']) && ! empty($locMeta['drive_unit_id'])) {
            $existsMem = DB::table('drive_unit_members')
                ->where('drive_unit_id', (int) $locMeta['drive_unit_id'])
                ->where('user_id', (int) $user->id)
                ->exists();
            if (! $existsMem) {
                DB::table('drive_unit_members')->insert([
                    'drive_unit_id' => (int) $locMeta['drive_unit_id'],
                    'user_id' => (int) $user->id,
                    'role' => (string) $spec['unit_role'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        }

        $user->tokens()->delete();
        $token = $user->createToken('prodlike')->plainTextToken;

        $accounts[] = [
            'code' => $spec['code'],
            'group' => $spec['group'],
            'user_id' => (int) $user->id,
            'employee_id' => (int) $emp->id,
            'username' => $username,
            'password' => $plainPass,
            'role' => $spec['role'],
            'access_modules' => $spec['access_modules'],
            'drive_unit_id' => $locMeta['drive_unit_id'],
            'unit_slug' => $locMeta['unit_slug'],
            'token' => $token,
        ];
    }

    $balaiGeneralFolder = DriveFolder::where('unit_id', $balaiUnitId)
        ->whereNull('parent_id')
        ->where('is_restricted', false)
        ->orderBy('id')
        ->first();

    $sessionDir = '/var/www/storage/prodlike/runs';
    if (! is_dir($sessionDir)) {
        @mkdir($sessionDir, 0750, true);
    }
    $sessionFile = $sessionDir . '/prodlike-session.json';
    file_put_contents($sessionFile, json_encode([
        'topology' => $topology['summary'],
        'units_by_slug' => $topology['units_by_slug'],
        'balai_unit_id' => $balaiUnitId,
        'balai_general_folder_id' => $balaiGeneralFolder ? (int) $balaiGeneralFolder->id : null,
        'accounts' => $accounts,
    ], JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);
    @chmod($sessionFile, 0600);

    echo json_encode([
        'ok' => true,
        'topology' => $topology['summary'],
        'seeded_accounts' => count($accounts),
        'balai_unit_id' => $balaiUnitId,
        'balai_general_folder_id' => $balaiGeneralFolder ? (int) $balaiGeneralFolder->id : null,
        'session_file' => $sessionFile,
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

function runAdvisoryLockCheck(): array
{
    DB::table('jobs')->delete();
    $uBalai1 = User::where('username', 'PL_USR-BALAI-1')->firstOrFail();
    $emp1 = Employee::where('nip', 'PL_USR-BALAI-1')->firstOrFail();
    $balaiUnitId = (int) DriveUnit::where('slug', 'balai-samarinda')->value('id');
    $tag = bin2hex(random_bytes(4));
    $failedBefore = (int) DB::table('failed_jobs')->count();
    $pdfHeader = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";

    $rel1 = "cuti_scans/surat_izin/pl_adv_{$tag}.pdf";
    Storage::disk('local')->put($rel1, $pdfHeader . str_repeat('A', 128));
    $leave1 = EmployeeLeaveRequest::create([
        'employee_id' => $emp1->id,
        'nomor_pengajuan' => "PL-CUTI-{$tag}-1",
        'tanggal_pengajuan' => now()->toDateString(),
        'jenis_cuti' => 'Cuti Tahunan',
        'alasan_cuti' => 'Uji queue advisory lock',
        'jumlah_hari' => 1,
        'tanggal_mulai' => now()->toDateString(),
        'tanggal_selesai' => now()->toDateString(),
        'alamat_menjalankan_cuti' => 'Samarinda',
        'status' => 'DISETUJUI',
        'scan_surat_izin_path' => $rel1,
        'scan_surat_izin_nama' => "pl-adv-{$tag}.pdf",
    ]);

    $needle1 = "pl-adv-{$tag}.pdf";
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave1->id, 'local', $rel1, $needle1, $balaiUnitId, (int) $uBalai1->id, true);
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave1->id, 'local', $rel1, $needle1, $balaiUnitId, (int) $uBalai1->id, true);

    $deadline = microtime(true) + 20.0;
    $advJobsRemaining = 1;
    while (microtime(true) < $deadline) {
        $advJobsRemaining = (int) DB::table('jobs')->where('payload', 'like', "%{$needle1}%")->count();
        if ($advJobsRemaining === 0) {
            break;
        }
        usleep(250000);
    }

    $currentArchivesCount = (int) DriveFile::where('source_module', 'cuti')
        ->where('source_id', (string) $leave1->id)
        ->where('is_current_archive', true)
        ->count();
    $failedAfterAdv = (int) DB::table('failed_jobs')->count();

    return [
        'ok' => $advJobsRemaining === 0 && $currentArchivesCount === 1 && $failedAfterAdv === $failedBefore,
        'jobs_remaining' => $advJobsRemaining,
        'current_archive_count' => $currentArchivesCount,
        'failed_delta' => $failedAfterAdv - $failedBefore,
    ];
}

function drPauseProbeFile(): string
{
    return '/var/www/storage/prodlike/runs/dr-pause-probe.json';
}

function readDrPauseProbe(): array
{
    $raw = @file_get_contents(drPauseProbeFile());
    $data = is_string($raw) ? json_decode($raw, true) : null;
    if (! is_array($data) || empty($data['needle']) || empty($data['leave_id'])) {
        throw new \RuntimeException('dr-pause-probe.json belum ada atau tidak valid.');
    }

    return $data;
}

function sampleTrackedPauseJobs(array $meta): array
{
    $needle = (string) $meta['needle'];
    $leaveId = (string) $meta['leave_id'];
    $failedBefore = (int) ($meta['failed_before'] ?? 0);
    $rows = DB::table('jobs')
        ->where('payload', 'like', "%{$needle}%")
        ->orderBy('id')
        ->get(['id', 'attempts', 'reserved_at', 'available_at', 'created_at']);

    $jobs = [];
    $delays = [];
    $attemptsValues = [];
    $jobIds = [];
    foreach ($rows as $row) {
        $delay = (int) $row->available_at - (int) $row->created_at;
        $delays[] = $delay;
        $attemptsValues[] = (int) $row->attempts;
        $jobIds[] = (int) $row->id;
        $jobs[] = [
            'id' => (int) $row->id,
            'attempts' => (int) $row->attempts,
            'reserved_at' => $row->reserved_at !== null ? (int) $row->reserved_at : null,
            'available_at' => (int) $row->available_at,
            'created_at' => (int) $row->created_at,
            'delay_sec' => $delay,
        ];
    }

    $failedNow = (int) DB::table('failed_jobs')->count();
    $archivedCount = (int) DriveFile::where('source_module', 'cuti')
        ->where('source_id', $leaveId)
        ->where('is_current_archive', true)
        ->count();
    $httpHealth = null;
    try {
        $httpHealth = Http::timeout(5)->get('http://nginx-backend-prodlike:80/api/health')->status();
    } catch (\Throwable) {
        $httpHealth = 0;
    }

    return [
        'ok' => true,
        'locked' => DrRecoveryGate::isLocked(),
        'db_now' => time(),
        'jobs_count' => count($jobs),
        'job_ids' => $jobIds,
        'min_job_id' => $jobIds !== [] ? min($jobIds) : null,
        'max_job_id' => $jobIds !== [] ? max($jobIds) : null,
        'attempts_values' => $attemptsValues,
        'max_attempts' => $attemptsValues !== [] ? max($attemptsValues) : -1,
        'min_delay_sec' => $delays !== [] ? min($delays) : 0,
        'max_delay_sec' => $delays !== [] ? max($delays) : 0,
        'jobs' => $jobs,
        'failed_jobs_count' => $failedNow,
        'failed_delta' => $failedNow - $failedBefore,
        'archived_count' => $archivedCount,
        'http_health_status' => $httpHealth,
    ];
}

if ($mode === '--advisory-lock') {
    $adv = runAdvisoryLockCheck();
    echo json_encode($adv, JSON_UNESCAPED_SLASHES) . "\n";
    exit($adv['ok'] ? 0 : 1);
}

if ($mode === '--dr-pause-begin') {
    $uBalai1 = User::where('username', 'PL_USR-BALAI-1')->firstOrFail();
    $emp1 = Employee::where('nip', 'PL_USR-BALAI-1')->firstOrFail();
    $balaiUnitId = (int) DriveUnit::where('slug', 'balai-samarinda')->value('id');
    $tag = bin2hex(random_bytes(4));
    $failedBefore = (int) DB::table('failed_jobs')->count();
    $pdfHeader = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";

    $enterCode = Artisan::call('drive:dr-reconcile', [
        '--enter-recovery' => true,
        '--operator' => 'stage7-op',
        '--target-env' => (string) config('app.env', 'e2e'),
        '--target-host' => 'db-prodlike',
        '--target-port' => '5432',
        '--target-db' => DrRecoveryGate::currentDatabaseName(),
    ]);
    if ($enterCode !== 0 || ! DrRecoveryGate::isLocked()) {
        throw new \RuntimeException('Gagal enter-recovery pada probe DR pause.');
    }
    $lockEnteredAtMs = (int) round(microtime(true) * 1000);

    $rel2 = "cuti_scans/surat_izin/pl_pause_{$tag}.pdf";
    Storage::disk('local')->put($rel2, $pdfHeader . str_repeat('B', 128));
    $leave2 = EmployeeLeaveRequest::create([
        'employee_id' => $emp1->id,
        'nomor_pengajuan' => "PL-CUTI-{$tag}-2",
        'tanggal_pengajuan' => now()->toDateString(),
        'jenis_cuti' => 'Cuti Tahunan',
        'alasan_cuti' => 'Uji DR pause >90s worker cycles',
        'jumlah_hari' => 1,
        'tanggal_mulai' => now()->toDateString(),
        'tanggal_selesai' => now()->toDateString(),
        'alamat_menjalankan_cuti' => 'Samarinda',
        'status' => 'DISETUJUI',
        'scan_surat_izin_path' => $rel2,
        'scan_surat_izin_nama' => "pl-pause-{$tag}.pdf",
    ]);

    $needle2 = "pl-pause-{$tag}.pdf";
    $maxIdBefore = (int) (DB::table('jobs')->max('id') ?? 0);
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave2->id, 'local', $rel2, $needle2, $balaiUnitId, (int) $uBalai1->id, true);
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave2->id, 'local', $rel2, $needle2, $balaiUnitId, (int) $uBalai1->id, true);
    $initialIds = DB::table('jobs')
        ->where('id', '>', $maxIdBefore)
        ->where('payload', 'like', "%{$needle2}%")
        ->orderBy('id')
        ->pluck('id')
        ->map(static fn ($v): int => (int) $v)
        ->all();

    $meta = [
        'tag' => $tag,
        'leave_id' => (int) $leave2->id,
        'needle' => $needle2,
        'failed_before' => $failedBefore,
        'max_job_id_before_dispatch' => $maxIdBefore,
        'initial_job_ids' => $initialIds,
        'lock_entered_at_ms' => $lockEnteredAtMs,
    ];
    file_put_contents(drPauseProbeFile(), json_encode($meta, JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);

    echo json_encode(array_merge(['ok' => true, 'locked' => DrRecoveryGate::isLocked()], $meta), JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

if ($mode === '--dr-pause-broadcast-check') {
    if (! DrRecoveryGate::isLocked()) {
        throw new \RuntimeException('DR Gate wajib LOCKED saat --dr-pause-broadcast-check.');
    }
    $uBalai1 = User::where('username', 'PL_USR-BALAI-1')->firstOrFail();
    $notif = PortalNotification::create([
        'user_id' => $uBalai1->id,
        'title' => 'Stage7 DR Lock Probe',
        'message' => 'Broadcast suppression verification while DR gate LOCKED.',
        'type' => 'system',
    ]);

    $broadcaster = app(BroadcastingFactory::class);
    $events = [
        'PortalNotificationCreated' => new PortalNotificationCreated($notif),
        'UserAccessChanged' => new UserAccessChanged((int) $uBalai1->id),
        'AdminInboxChanged' => new AdminInboxChanged('surat_tugas', 'updated', 'dr-lock-probe'),
    ];

    $failedBefore = (int) DB::table('failed_jobs')->count();
    $results = [];
    $allPassed = true;
    foreach ($events as $name => $ev) {
        $jobsBefore = (int) DB::table('jobs')->count();
        $broadcastWhenFalse = $ev->broadcastWhen() === false;
        $broadcastOnEmpty = $ev->broadcastOn() === [];

        $directFactoryErr = null;
        try {
            $broadcaster->event($ev);
        } catch (\Throwable $e) {
            $directFactoryErr = $e->getMessage();
        }

        $dispatchErr = null;
        try {
            app('events')->dispatch($ev);
        } catch (\Throwable $e) {
            $dispatchErr = $e->getMessage();
        }

        $broadcastEventErr = null;
        try {
            (new BroadcastEvent($ev))->handle($broadcaster);
        } catch (\Throwable $e) {
            $broadcastEventErr = $e->getMessage();
        }

        $jobsAfter = (int) DB::table('jobs')->count();
        $queuedAdded = $jobsAfter - $jobsBefore;

        $passed = $broadcastWhenFalse
            && $broadcastOnEmpty
            && $directFactoryErr === null
            && $dispatchErr === null
            && $broadcastEventErr === null
            && $queuedAdded === 0;
        if (! $passed) {
            $allPassed = false;
        }
        $results[$name] = [
            'broadcast_when_false' => $broadcastWhenFalse,
            'broadcast_on_empty' => $broadcastOnEmpty,
            'queued_jobs_added' => $queuedAdded,
            'direct_factory_error' => $directFactoryErr,
            'dispatcher_error' => $dispatchErr,
            'broadcast_event_handler_error' => $broadcastEventErr,
            'passed' => $passed,
        ];
    }

    $notif->delete();
    $failedAfter = (int) DB::table('failed_jobs')->count();
    $allPassed = $allPassed && ($failedAfter === $failedBefore);

    echo json_encode([
        'ok' => $allPassed,
        'locked' => DrRecoveryGate::isLocked(),
        'failed_jobs_delta' => $failedAfter - $failedBefore,
        'events' => $results,
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit($allPassed ? 0 : 1);
}

if ($mode === '--dr-pause-sample') {
    $meta = readDrPauseProbe();
    $sample = sampleTrackedPauseJobs($meta);
    echo json_encode($sample, JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

if ($mode === '--dr-pause-resume') {
    $meta = readDrPauseProbe();
    $tag = (string) $meta['tag'];
    $needle2 = (string) $meta['needle'];
    $leaveId = (string) $meta['leave_id'];
    $failedBefore = (int) $meta['failed_before'];

    $resumeRes = applyManifestAndReopen(null, "prodlike-resume-{$tag}");

    // Wait up to 95s so a released job scheduled at +60s drains safely post-reopen
    $deadline2 = microtime(true) + 95.0;
    $pauseJobsRemaining = 1;
    while (microtime(true) < $deadline2) {
        $pauseJobsRemaining = (int) DB::table('jobs')->where('payload', 'like', "%{$needle2}%")->count();
        if ($pauseJobsRemaining === 0) {
            break;
        }
        usleep(250000);
    }

    $currentAfterResume = (int) DriveFile::where('source_module', 'cuti')
        ->where('source_id', $leaveId)
        ->where('is_current_archive', true)
        ->count();
    $failedFinal = (int) DB::table('failed_jobs')->count();
    $httpAfterResume = Http::timeout(5)->get('http://nginx-backend-prodlike:80/api/health');

    @unlink(drPauseProbeFile());

    $ok = $pauseJobsRemaining === 0
        && $currentAfterResume === 1
        && $failedFinal === $failedBefore
        && $httpAfterResume->status() === 200;

    echo json_encode([
        'ok' => $ok,
        'resume_reconcile' => $resumeRes,
        'jobs_remaining_after_resume' => $pauseJobsRemaining,
        'current_archive_after_resume' => $currentAfterResume,
        'failed_final_delta' => $failedFinal - $failedBefore,
        'http_status_after_resume' => $httpAfterResume->status(),
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit($ok ? 0 : 1);
}

if ($mode === '--queue-and-dr-pause') {
    $adv = runAdvisoryLockCheck();
    $uBalai1 = User::where('username', 'PL_USR-BALAI-1')->firstOrFail();
    $emp1 = Employee::where('nip', 'PL_USR-BALAI-1')->firstOrFail();
    $balaiUnitId = (int) DriveUnit::where('slug', 'balai-samarinda')->value('id');
    $tag = bin2hex(random_bytes(4));

    $failedBefore = (int) DB::table('failed_jobs')->count();
    $pdfHeader = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";

    // 2. Uji pause DR Gate panjang (>3 siklus worker --sleep=1 / --tries=3), HTTP 503 konsisten, lalu resume seq=2
    $enterCode = Artisan::call('drive:dr-reconcile', [
        '--enter-recovery' => true,
        '--operator' => 'stage7-op',
        '--target-env' => (string) config('app.env', 'e2e'),
        '--target-host' => 'db-prodlike',
        '--target-port' => '5432',
        '--target-db' => DrRecoveryGate::currentDatabaseName(),
    ]);
    if ($enterCode !== 0) {
        throw new \RuntimeException('Gagal enter-recovery pada probe DR queue.');
    }

    $rel2 = "cuti_scans/surat_izin/pl_pause_{$tag}.pdf";
    Storage::disk('local')->put($rel2, $pdfHeader . str_repeat("B", 128));
    $leave2 = EmployeeLeaveRequest::create([
        'employee_id' => $emp1->id,
        'nomor_pengajuan' => "PL-CUTI-{$tag}-2",
        'tanggal_pengajuan' => now()->toDateString(),
        'jenis_cuti' => 'Cuti Tahunan',
        'alasan_cuti' => 'Uji DR pause >3 worker cycles',
        'jumlah_hari' => 1,
        'tanggal_mulai' => now()->toDateString(),
        'tanggal_selesai' => now()->toDateString(),
        'alamat_menjalankan_cuti' => 'Samarinda',
        'status' => 'DISETUJUI',
        'scan_surat_izin_path' => $rel2,
        'scan_surat_izin_nama' => "pl-pause-{$tag}.pdf",
    ]);

    $needle2 = "pl-pause-{$tag}.pdf";
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave2->id, 'local', $rel2, $needle2, $balaiUnitId, (int) $uBalai1->id, true);
    ArchiveOfficialDocument::dispatch('cuti', (string) $leave2->id, 'local', $rel2, $needle2, $balaiUnitId, (int) $uBalai1->id, true);

    sleep(5);

    $pausedRows = DB::table('jobs')->where('payload', 'like', "%{$needle2}%")->get(['id', 'attempts', 'reserved_at', 'available_at', 'created_at']);
    $failedDuringPause = (int) DB::table('failed_jobs')->count();
    $httpDuringPause = Http::timeout(5)->get('http://nginx-backend-prodlike:80/api/health');

    $resumeRes = applyManifestAndReopen(null, "prodlike-resume-{$tag}");

    // Queue::before menahan job paused dengan release(60), tunggu maksimal 85s hingga worker mengeksekusi pasca reopen
    $deadline2 = microtime(true) + 85.0;
    $pauseJobsRemaining = 1;
    while (microtime(true) < $deadline2) {
        $pauseJobsRemaining = (int) DB::table('jobs')->where('payload', 'like', "%{$needle2}%")->count();
        if ($pauseJobsRemaining === 0) {
            break;
        }
        usleep(250000);
    }

    $currentAfterResume = (int) DriveFile::where('source_module', 'cuti')
        ->where('source_id', (string) $leave2->id)
        ->where('is_current_archive', true)
        ->count();
    $failedFinal = (int) DB::table('failed_jobs')->count();
    $httpAfterResume = Http::timeout(5)->get('http://nginx-backend-prodlike:80/api/health');

    $maxAttemptsDuringPause = $pausedRows->isEmpty() ? -1 : (int) $pausedRows->max('attempts');

    echo json_encode([
        'ok' => $adv['ok']
            && $pausedRows->count() === 2
            && $maxAttemptsDuringPause === 0
            && $httpDuringPause->status() === 503
            && $pauseJobsRemaining === 0
            && $currentAfterResume === 1
            && $failedFinal === $failedBefore
            && $httpAfterResume->status() === 200,
        'advisory_lock_test' => [
            'jobs_remaining' => $adv['jobs_remaining'],
            'current_archive_count' => $adv['current_archive_count'],
            'failed_delta' => $adv['failed_delta'],
        ],
        'dr_pause_resume_test' => [
            'paused_jobs_count' => $pausedRows->count(),
            'max_attempts_during_pause' => $maxAttemptsDuringPause,
            'min_release_delay_sec' => $pausedRows->isEmpty() ? 0 : (int) $pausedRows->min(fn ($r) => (int) $r->available_at - (int) $r->created_at),
            'failed_during_pause_delta' => $failedDuringPause - $failedBefore,
            'http_status_during_pause' => $httpDuringPause->status(),
            'resume_reconcile' => $resumeRes,
            'jobs_remaining_after_resume' => $pauseJobsRemaining,
            'current_archive_after_resume' => $currentAfterResume,
            'failed_final_delta' => $failedFinal - $failedBefore,
            'http_status_after_resume' => $httpAfterResume->status(),
        ],
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

if ($mode === '--scheduler-and-org') {
    $schedCode = Artisan::call('schedule:run', ['--verbose' => true]);
    $schedOut = trim(Artisan::output());
    $orgCode = Artisan::call('drive:reconcile-org-folders', ['--dry-run' => true]);
    $orgOut = trim(Artisan::output());
    echo json_encode([
        'ok' => $schedCode === 0 && $orgCode === 0,
        'schedule_run_exit' => $schedCode,
        'schedule_output_excerpt' => substr($schedOut, 0, 500),
        'reconcile_org_dry_run_exit' => $orgCode,
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

if ($mode === '--integrity-and-metrics') {
    require_once $backendRoot . '/tests/Support/DriveE2E/IntegrityAndCleanupService.php';
    $pgStats = DB::selectOne("
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE state = 'active') AS active,
            COUNT(*) FILTER (WHERE state = 'idle') AS idle,
            COUNT(*) FILTER (WHERE wait_event_type IS NOT NULL) AS waiting
        FROM pg_stat_activity
        WHERE datname = current_database()
    ");
    $pgLocks = DB::selectOne("
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE NOT granted) AS waiting_ungranted
        FROM pg_locks
        WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
    ");
    $pendingJobs = (int) DB::table('jobs')->count();
    $failedJobs = (int) DB::table('failed_jobs')->count();
    $oldestJobCreated = DB::table('jobs')->min('created_at');
    $pendingArchives = (int) DB::table('drive_archive_pending')->where('status', 'pending_quota')->count();
    $integrity = \Tests\Support\DriveE2E\IntegrityAndCleanupService::scanIntegrity();
    $quotas = \Tests\Support\DriveE2E\IntegrityAndCleanupService::reconcileQuotas();
    $exts = get_loaded_extensions();
    sort($exts);

    echo json_encode([
        'ok' => true,
        'captured_at' => gmdate('c'),
        'pg_connections' => [
            'total' => (int) ($pgStats->total ?? 0),
            'active' => (int) ($pgStats->active ?? 0),
            'idle' => (int) ($pgStats->idle ?? 0),
            'waiting' => (int) ($pgStats->waiting ?? 0),
        ],
        'pg_locks' => [
            'total' => (int) ($pgLocks->total ?? 0),
            'waiting_ungranted' => (int) ($pgLocks->waiting_ungranted ?? 0),
        ],
        'queue_lag' => [
            'pending_jobs' => $pendingJobs,
            'failed_jobs' => $failedJobs,
            'oldest_job_age_sec' => $oldestJobCreated !== null ? max(0, time() - (int) $oldestJobCreated) : 0,
        ],
        'pending_archive_count' => $pendingArchives,
        'integrity_clean' => (bool) ($integrity['clean'] ?? false),
        'integrity' => $integrity,
        'quotas_consistent' => (bool) ($quotas['consistent'] ?? false),
        'quotas_discrepancies' => $quotas['discrepancies'] ?? [],
        'php_memory_peak_bytes' => memory_get_peak_usage(true),
        'php_extensions_count' => count($exts),
    ], JSON_UNESCAPED_SLASHES) . "\n";
    exit(0);
}

fwrite(STDERR, "Mode tidak dikenal: {$mode}\n");
exit(1);
