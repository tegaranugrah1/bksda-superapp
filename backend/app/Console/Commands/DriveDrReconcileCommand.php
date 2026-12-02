<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\User;
use App\Models\DriveShare;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DrReplayCompleteness;
use App\Support\Security\DrAccountRetirement;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DrTimestamp;
use App\Support\Security\TargetEnvironmentGuard;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

/**
 * Perintah resmi rekonsiliasi keamanan Disaster Recovery berbasis signed manifest (Workstream 6D Opsi B).
 */
class DriveDrReconcileCommand extends Command
{
    protected $signature = 'drive:dr-reconcile
                            {--status : Tampilkan status DR Recovery Gate saat ini (exit non-zero bila LOCKED)}
                            {--init-bootstrap= : Inisialisasi trusted DR gate & marker LOCKED-first (fresh_install|existing_adoption)}
                            {--enter-recovery : Aktifkan DR Recovery Gate fail-closed (menutup seluruh endpoint HTTP & job mutasi)}
                            {--dry-run : Verifikasi signed manifest dan rencanakan rekonsiliasi tanpa mengubah DB/storage}
                            {--apply : Terapkan rekonsiliasi DR secara atomik, idempoten, dan simpan checkpoint}
                            {--reopen : Buka kembali layanan secara manual setelah checkpoint, isolasi storage, & review manual terverifikasi}
                            {--manifest= : Path file signed security manifest JSON}
                            {--signing-key-file= : Path file berisi kunci HMAC-SHA256 manifest eksternal (alternatif DRIVE_DR_MANIFEST_HMAC_KEY env)}
                            {--state-key-file= : Path file berisi kunci HMAC-SHA256 state file DR terpisah (alternatif DRIVE_DR_STATE_HMAC_KEY env)}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Konfirmasi target eksplisit untuk target production}
                            {--plan-checksum= : Checksum SHA-256 rencana --dry-run (wajib untuk --apply pada production)}
                            {--checkpoint= : Path file checkpoint JSON idempoten}
                            {--backup-manifest-file= : Path file backup-manifest.json untuk verifikasi inventaris pending & staging lokal}
                            {--backup-manifest-key-file= : Path file kunci HMAC backup manifest (opsional)}
                            {--operator= : Identitas operator yang menjalankan pemulihan}
                            {--reviewer= : Identitas reviewer kedua berbeda dari operator (wajib pada production/--require-dual-control)}
                            {--require-dual-control : Paksa verifikasi dual-control reviewer berbeda saat --reopen}
                            {--storage-isolated : Konfirmasi prosedur isolasi credential/presigned object storage selama recovery}
                            {--confirm-manual-review : Konfirmasi hasil review manual sebelum membuka gate}';

    protected $description = 'Kelola fail-closed DR Recovery Gate dan rekonsiliasi keamanan pasca-pg_restore menggunakan signed manifest.';

    public function handle(): int
    {
        $statusOnly = (bool) $this->option('status');
        $initBootstrap = trim((string) ($this->option('init-bootstrap') ?? ''));
        $enter = (bool) $this->option('enter-recovery');
        $apply = (bool) $this->option('apply');
        $dryRun = (bool) $this->option('dry-run');
        $reopen = (bool) $this->option('reopen');

        $modeCount = (int) $statusOnly + (int) ($initBootstrap !== '') + (int) $enter + (int) $apply + (int) $dryRun + (int) $reopen;
        if ($modeCount !== 1) {
            $this->error('Pilih tepat satu aksi: --status, --init-bootstrap, --enter-recovery, --dry-run, --apply, atau --reopen.');

            return self::FAILURE;
        }

        $stateKey = $this->resolveStateHmacKey();
        $signingKey = $this->resolveExternalSigningKey();

        // --status bersifat read-only lokal tanpa koneksi DB dan dipakai skrip boot container; jalankan sebelum TargetEnvironmentGuard.
        if ($statusOnly) {
            $locked = DrRecoveryGate::isLocked($stateKey !== '' ? $stateKey : null);
            $state = DrRecoveryGate::readState($stateKey !== '' ? $stateKey : null);
            $this->line(json_encode([
                'action' => 'status',
                'locked' => $locked,
                'status' => $state['status'] ?? ($locked ? 'RECOVERY_LOCKED' : 'UNINITIALIZED'),
                'reconcile_status' => $state['reconcile_status'] ?? 'none',
                'recovery_epoch' => DrRecoveryGate::currentRecoveryEpoch($stateKey !== '' ? $stateKey : null),
                'is_production' => DrRecoveryGate::isProductionEnvironment(),
                'state_file_exists' => is_file(DrRecoveryGate::stateFilePath()),
                'interlock_file_exists' => is_file(DrRecoveryGate::interlockFilePath()),
                'init_marker_exists' => is_file(DrRecoveryGate::initMarkerPath()),
                'state_key_error' => DrRecoveryGate::validateStateHmacKey($stateKey !== '' ? $stateKey : null, $signingKey !== '' ? $signingKey : null),
            ], JSON_UNESCAPED_SLASHES));

            return $locked ? self::FAILURE : self::SUCCESS;
        }

        try {
            $verifiedTarget = TargetEnvironmentGuard::assertPreConnection('drive:dr-reconcile', $this->options(), $apply);
            TargetEnvironmentGuard::assertRuntimeIdentity('drive:dr-reconcile', $verifiedTarget);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $operator = trim((string) ($this->option('operator') ?? 'operator'));
        $targetEnv = trim((string) ($this->option('target-env') ?: config('app.env')));
        $targetDb = trim((string) ($this->option('target-db') ?: DrRecoveryGate::currentDatabaseName()));

        if ($initBootstrap !== '') {
            try {
                $state = DrRecoveryGate::initBootstrap(
                    $initBootstrap,
                    trim((string) ($this->option('operator') ?? '')),
                    $targetEnv,
                    $targetDb,
                    $stateKey !== '' ? $stateKey : null,
                    $signingKey !== '' ? $signingKey : null
                );
                $this->line(json_encode([
                    'action' => 'init_bootstrap',
                    'bootstrap_mode' => $initBootstrap,
                    'status' => $state['status'],
                    'state_file' => DrRecoveryGate::stateFilePath(),
                    'init_marker' => DrRecoveryGate::initMarkerPath(),
                ], JSON_UNESCAPED_SLASHES));

                return self::SUCCESS;
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
        }

        if ($enter) {
            try {
                $state = DrRecoveryGate::enterRecovery(
                    'Manual / post-restore DR recovery lock activation',
                    $operator,
                    $targetEnv,
                    $targetDb,
                    $stateKey !== '' ? $stateKey : null
                );
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
            $this->line(json_encode([
                'action' => 'enter_recovery',
                'status' => $state['status'],
                'state_file' => DrRecoveryGate::stateFilePath(),
                'target_env' => $state['target_env'],
                'target_db_identity' => $state['target_db_identity'],
            ], JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        if ($reopen) {
            return $this->handleReopen($operator, $targetEnv, $targetDb, $stateKey);
        }

        return $this->handleManifestExecution($apply, $operator, $targetEnv, $targetDb, $stateKey, $signingKey, $verifiedTarget);
    }

    /**
     * @param  array<string, mixed>  $verifiedTarget
     */
    private function handleManifestExecution(bool $apply, string $operator, string $targetEnv, string $targetDb, string $stateKey = '', string $signingKey = '', array $verifiedTarget = []): int
    {
        if ($apply) {
            $keyErr = DrRecoveryGate::validateStateHmacKey($stateKey !== '' ? $stateKey : null, $signingKey !== '' ? $signingKey : null);
            if ($keyErr !== null) {
                $this->error("FAIL-CLOSED [{$keyErr}]: Kunci HMAC state DR (DRIVE_DR_STATE_HMAC_KEY) wajib terpisah dari APP_KEY & manifest key.");

                return self::FAILURE;
            }
        }

        // Selalu pastikan mode recovery terkunci sebelum memproses atau jika manifest gagal
        if (! DrRecoveryGate::isLocked($stateKey !== '' ? $stateKey : null) && $apply) {
            DrRecoveryGate::enterRecovery('Auto-locked on --apply reconciliation', $operator, $targetEnv, $targetDb, $stateKey !== '' ? $stateKey : null);
        }

        $manifestPath = trim((string) ($this->option('manifest') ?? ''));
        if ($manifestPath === '' || ! is_file($manifestPath)) {
            $this->reportOrRecordFailure($apply, 'manifest_missing', 'File manifest DR tidak ditemukan.', $stateKey);

            return self::FAILURE;
        }

        $manifest = json_decode((string) file_get_contents($manifestPath), true);
        if (! is_array($manifest)) {
            $this->reportOrRecordFailure($apply, 'manifest_corrupt_json', 'Manifest DR bukan JSON yang valid.', $stateKey);

            return self::FAILURE;
        }

        if ($signingKey === '') {
            $signingKey = $this->resolveExternalSigningKey();
        }
        $state = DrRecoveryGate::readState($stateKey !== '' ? $stateKey : null);
        $minSeq = (int) ($state['last_sequence'] ?? 0);

        $check = DrRecoveryGate::verifySignedManifest($manifest, $signingKey, [
            'target_env' => $targetEnv,
            'target_db' => $targetDb,
            'min_sequence' => $minSeq,
            'last_manifest_id' => $state['last_manifest_id'] ?? null,
            'last_manifest_checksum' => $state['last_manifest_checksum'] ?? null,
        ]);

        if (! $check['valid']) {
            $this->reportOrRecordFailure($apply, (string) $check['reason_code'], (string) $check['error'], $stateKey);

            return self::FAILURE;
        }

        try {
            DrReplayCompleteness::verify($manifest);
        } catch (\RuntimeException | \TypeError) {
            $this->reportOrRecordFailure($apply, 'corrective_authorization_invalid',
                'Otorisasi korektif atau bukti kepercayaan independen tidak valid.', $stateKey);

            return self::FAILURE;
        }

        $sameManifestIdentity = $minSeq > 0
            && (int) $manifest['sequence'] === $minSeq
            && ($manifest['manifest_id'] === ($state['last_manifest_id'] ?? null))
            && hash_equals((string) ($state['last_manifest_checksum'] ?? ''), $check['checksum_sha256']);

        $cutoffId = trim((string) ($manifest['authoritative_cutoff_id'] ?? ''));
        $cutoffSeq = (int) ($manifest['authoritative_cutoff_seq'] ?? 0);
        if (! $sameManifestIdentity) {
            $consumedCutoffs = array_values(array_map('strval', (array) ($state['consumed_cutoff_ids'] ?? [])));
            $lastVerifiedCutoffSeq = (int) ($state['last_verified_cutoff_seq'] ?? 0);
            if ($cutoffId !== '' && in_array($cutoffId, $consumedCutoffs, true)) {
                $this->reportOrRecordFailure($apply, 'replayed_authoritative_cutoff', "authoritative_cutoff_id '{$cutoffId}' sudah pernah dikonsumsi pada rekonsiliasi sebelumnya.", $stateKey);

                return self::FAILURE;
            }
            if ($cutoffSeq < $lastVerifiedCutoffSeq) {
                $this->reportOrRecordFailure($apply, 'stale_authoritative_cutoff', "authoritative_cutoff_seq ({$cutoffSeq}) lebih kecil daripada cutoff sebelumnya ({$lastVerifiedCutoffSeq}).", $stateKey);

                return self::FAILURE;
            }
            if (isset($manifest['authoritative_cutoff_epoch']) && (int) $manifest['authoritative_cutoff_epoch'] !== (int) ($state['recovery_epoch'] ?? 0)) {
                $this->reportOrRecordFailure($apply, 'authoritative_cutoff_epoch_mismatch', 'authoritative_cutoff_epoch manifest tidak cocok dengan recovery_epoch aktif.', $stateKey);

                return self::FAILURE;
            }
        }

        $dryCounts = [
            'users' => count((array) ($manifest['users'] ?? [])),
            'employees' => count((array) ($manifest['employees'] ?? [])),
            'deactivated_employee_ids' => count((array) ($manifest['deactivated_employee_ids'] ?? [])),
            'demoted_admin_user_ids' => count((array) ($manifest['demoted_admin_user_ids'] ?? [])),
            'deleted_share_ids' => count((array) ($manifest['deleted_share_ids'] ?? [])),
            'restricted_folder_ids' => count((array) ($manifest['restricted_folder_ids'] ?? [])),
            'deactivated_location_ids' => count((array) ($manifest['deactivated_location_ids'] ?? [])),
            'handed_over_files' => count((array) ($manifest['handed_over_files'] ?? [])),
            'force_deleted_files' => count((array) ($manifest['force_deleted_files'] ?? [])),
            'quarantined_objects' => count((array) ($manifest['quarantined_objects'] ?? [])),
        ];

        $canonicalPlan = TargetEnvironmentGuard::buildCanonicalPlan(
            'drive:dr-reconcile',
            'dr_reconcile',
            $verifiedTarget,
            [
                'counts' => $dryCounts,
                'users' => array_values((array) ($manifest['users'] ?? [])),
                'employees' => array_values((array) ($manifest['employees'] ?? [])),
                'deactivated_employee_ids' => array_values((array) ($manifest['deactivated_employee_ids'] ?? [])),
                'demoted_admin_user_ids' => array_values((array) ($manifest['demoted_admin_user_ids'] ?? [])),
                'deleted_share_ids' => array_values((array) ($manifest['deleted_share_ids'] ?? [])),
                'restricted_folder_ids' => array_values((array) ($manifest['restricted_folder_ids'] ?? [])),
                'deactivated_location_ids' => array_values((array) ($manifest['deactivated_location_ids'] ?? [])),
                'handed_over_files' => array_values((array) ($manifest['handed_over_files'] ?? [])),
                'force_deleted_files' => array_values((array) ($manifest['force_deleted_files'] ?? [])),
                'quarantined_objects' => array_values((array) ($manifest['quarantined_objects'] ?? [])),
            ],
            [
                'manifest_id' => $manifest['manifest_id'],
                'sequence' => (int) $manifest['sequence'],
                'checksum_sha256' => $check['checksum_sha256'],
                'target_env' => $targetEnv,
                'target_db' => $targetDb,
            ],
            (string) $manifest['manifest_id']
        );

        if (! $apply) {
            $plan = [
                'action' => 'dry_run',
                'manifest_id' => $manifest['manifest_id'],
                'sequence' => (int) $manifest['sequence'],
                'checksum_sha256' => $check['checksum_sha256'],
                'plan_checksum' => TargetEnvironmentGuard::computePlanChecksum($canonicalPlan),
                'target_env' => $targetEnv,
                'target_db' => $targetDb,
                'counts' => $dryCounts,
                'gate_remains_locked' => true,
            ];
            $this->line(json_encode($plan, JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        try {
            TargetEnvironmentGuard::verifyPlanChecksumIfRequired('drive:dr-reconcile', $canonicalPlan, (string) ($this->option('plan-checksum') ?? ''));
        } catch (\Throwable $e) {
            $this->recordFailure('plan_checksum_mismatch', $e->getMessage(), $stateKey);

            return self::FAILURE;
        }

        $t0 = microtime(true);
        $checkpointPath = $this->resolveCheckpointPath();
        $counts = [
            'users' => 0,
            'user_tombstone_already_absent' => 0,
            'employee_tombstone_already_absent' => 0,
            'tokens_revoked' => 0,
            'sessions_wiped' => 0,
            'session_files_wiped' => 0,
            'redis_sessions_wiped' => 0,
            'remember_tokens_cleared' => 0,
            'employees' => 0,
            'unit_members' => 0,
            'shares_revoked' => 0,
            'folders_restricted' => 0,
            'locations_deactivated' => 0,
            'handovers_applied' => 0,
            'objects_purged' => 0,
        ];

        try {
            $s3ObjectsToDelete = [];

            DrSecurityOutboxService::withoutRecording(function () use ($manifest, &$counts, &$s3ObjectsToDelete): void {
                DB::transaction(function () use ($manifest, &$counts, &$s3ObjectsToDelete): void {
                DrReplayCompleteness::verify($manifest);
                $this->verifyReplayBindings($manifest);
                $journalReplay = ($manifest['replay_identity_version'] ?? null) === 1;
                $userTombstones = array_fill_keys((array) ($manifest['user_tombstones'] ?? []), true);
                $employeeTombstones = array_fill_keys((array) ($manifest['employee_tombstones'] ?? []), true);

                // 1. Reconcile User IAM states & revoke stale tokens under canonical lock
                foreach ((array) ($manifest['users'] ?? []) as $u) {
                    $uid = (int) ($u['id'] ?? 0);
                    $username = DB::table('users')->where('id', $uid)->value('username');
                    [$lockedEmp, $lockedUser] = $username
                        ? Employee::lockEmployeeAndUser(null, (string) $username, withTrashedUser: true)
                        : [null, User::withTrashed()->lockForUpdate()->find($uid)];

                    $updates = [];
                    foreach (['is_active', 'role', 'access_modules', 'module_roles', 'password'] as $col) {
                        if (array_key_exists($col, $u)) {
                            $updates[$col] = in_array($col, ['access_modules', 'module_roles'], true) && $u[$col] !== null
                                ? json_encode($u[$col])
                                : $u[$col];
                        }
                    }
                    if ($lockedUser && (int) $lockedUser->getKey() !== $uid) {
                        throw new \RuntimeException('Replay user lock resolved a different account.');
                    }
                    if ($journalReplay && ! $lockedUser) {
                        if (! isset($userTombstones[$uid])) {
                            throw new \DomainException('dr_user_missing_without_tombstone');
                        }
                        $counts['user_tombstone_already_absent']++;
                    }
                    if ($lockedUser?->trashed() && ! empty($updates['is_active'])) {
                        throw new \DomainException('dr_active_user_is_deleted');
                    }
                    if ($lockedUser && isset($manifest['retired_users'][$uid])) {
                        $retirement = $manifest['retired_users'][$uid];
                        DrAccountRetirement::verifyRestoredSubject($lockedUser, $retirement['subject'], $lockedEmp);
                        DrAccountRetirement::apply($lockedUser, $retirement['effective_at']);
                        $counts['users']++;
                        continue;
                    }
                    if ($updates !== [] && $lockedUser) {
                        DB::table('users')->where('id', $lockedUser->id)->update(array_merge($updates, ['updated_at' => now()]));
                        $counts['users']++;
                    }
                    if ($lockedUser && (
                        (array_key_exists('is_active', $u) && empty($u['is_active']))
                        || (! array_key_exists('is_active', $u) && ! $lockedUser->is_active)
                        || ! empty($u['revoke_tokens'])
                    )) {
                        $counts['tokens_revoked'] += DB::table('personal_access_tokens')
                            ->where('tokenable_type', User::class)
                            ->where('tokenable_id', $lockedUser->id)
                            ->delete();
                    }
                }

                // Explicit deactivated employees & demoted admins (canonical Employee -> User lock)
                $employeeBindings = array_column((array) ($manifest['employees'] ?? []), 'identity', 'id');
                foreach ((array) ($manifest['deactivated_employee_ids'] ?? []) as $empId) {
                    [$emp, $usr] = Employee::lockEmployeeAndUser((int) $empId, withTrashedUser: true);
                    if ($journalReplay && $emp) {
                        $this->requireReplayIdentity($employeeBindings[$emp->id] ?? null, (string) $emp->nip, $emp->created_at);
                        if ($usr) {
                            $this->requireReplayIdentity($manifest['user_bindings'][$usr->id] ?? null, (string) $usr->username, $usr->created_at);
                        }
                    }
                    if ($emp) {
                        DB::table('kpg_employees')->where('id', $emp->id)->update(['is_active' => false, 'updated_at' => now()]);
                        $counts['employees']++;
                    }
                    if ($usr) {
                        DB::table('users')->where('id', $usr->id)->update(['is_active' => false, 'updated_at' => now()]);
                        $counts['tokens_revoked'] += DB::table('personal_access_tokens')
                            ->where('tokenable_type', User::class)
                            ->where('tokenable_id', $usr->id)
                            ->delete();
                        $reloadedUser = User::withTrashed()->find($usr->id);
                        if ($reloadedUser) {
                            DriveAccess::downgradeIamDriveAdminRole($reloadedUser, 'dr_reconcile_deactivated');
                        }
                    }
                }

                foreach ((array) ($manifest['demoted_admin_user_ids'] ?? []) as $demUid) {
                    $uname = DB::table('users')->where('id', (int) $demUid)->value('username');
                    if ($uname) {
                        [, $usr] = Employee::lockEmployeeAndUser(null, (string) $uname, withTrashedUser: true);
                        if ($usr) {
                            DriveAccess::downgradeIamDriveAdminRole($usr, 'dr_reconcile_demoted');
                            DB::table('drive_unit_members')
                                ->where('user_id', $usr->id)
                                ->where('role', DriveAccess::ROLE_OFFICE_ADMIN)
                                ->delete();
                            $counts['unit_members']++;
                        }
                    }
                }

                if (! empty($manifest['revoke_all_tokens_before_cutoff'])) {
                    $cutoff = DrTimestamp::toAppWallClock((string) $manifest['token_revocation_cutoff']);
                    $counts['tokens_revoked'] += DB::table('personal_access_tokens')
                        ->where('created_at', '<=', $cutoff)
                        ->delete();
                }

                foreach ((array) ($manifest['revoke_token_user_ids'] ?? []) as $rtUid) {
                    $counts['tokens_revoked'] += DB::table('personal_access_tokens')
                        ->where('tokenable_type', User::class)
                        ->where('tokenable_id', (int) $rtUid)
                        ->delete();
                }

                // 3. Employees placements & lifecycle
                foreach ((array) ($manifest['employees'] ?? []) as $emp) {
                    $employeeId = (int) ($emp['id'] ?? 0);
                    [$lockedEmp] = Employee::lockEmployeeAndUser($employeeId, withTrashedUser: true);
                    if ($journalReplay && ! $lockedEmp) {
                        if (! isset($employeeTombstones[$employeeId])) {
                            throw new \DomainException('dr_employee_missing_without_tombstone');
                        }
                        $counts['employee_tombstone_already_absent']++;
                    }
                    if ($lockedEmp) {
                        if ($journalReplay) {
                            $this->requireReplayIdentity($emp['identity'] ?? null, (string) $lockedEmp->nip, $lockedEmp->created_at);
                        }
                        DB::table('kpg_employees')->where('id', $lockedEmp->id)->update([
                            'location_id' => $emp['location_id'],
                            'satuan_kerja' => $emp['satuan_kerja'],
                            'resor' => $emp['resor'] ?? null,
                            'is_active' => ! empty($emp['is_active']),
                            'inactive_reason' => $emp['inactive_reason'] ?? null,
                            'inactive_effective_date' => $emp['inactive_effective_date'] ?? null,
                            'deleted_at' => $emp['deleted_at'] ?? null,
                            'updated_at' => now(),
                        ]);
                        $counts['employees']++;
                    }
                }

                // Replay scoped revocations first. Remaining projected grants are later assignments.
                $scopedReplay = ($manifest['replay_identity_version'] ?? null) === 1;
                if (! $scopedReplay && ! empty($manifest['unit_members'])) {
                    throw new \RuntimeException('Membership grants require a journal identity binding.');
                }
                $unitMemberUserIds = array_values(array_unique(array_map('intval', (array) ($manifest['unit_member_user_ids'] ?? []))));
                if ($unitMemberUserIds !== []) {
                    $counts['unit_members'] += DB::table('drive_unit_members')->whereIn('user_id', $unitMemberUserIds)->delete();
                }
                foreach ((array) ($manifest['unit_member_removals'] ?? []) as $rem) {
                    $query = DB::table('drive_unit_members')->where('user_id', (int) $rem['user_id']);
                    if (isset($rem['drive_unit_id'])) {
                        $query->where('drive_unit_id', (int) $rem['drive_unit_id']);
                        if ($journalReplay && $query->exists()) {
                            $this->verifyUnitBinding($manifest, (int) $rem['drive_unit_id']);
                        }
                    }
                    if (isset($rem['role'])) {
                        $query->where('role', (string) $rem['role']);
                    }
                    $counts['unit_members'] += $query->delete();
                }
                foreach ((array) ($manifest['office_admin_assignments'] ?? []) as $uid => $unitId) {
                    $this->verifyUnitBinding($manifest, (int) $unitId);
                    $user = User::whereKey((int) $uid)->where('is_active', true)->first();
                    $employee = $user ? DriveAccess::getEmployee($user) : null;
                    $eligible = $employee ? DriveAccess::resolveEligibleOfficeAdminScope($employee) : [];
                    if (! $user || ! DriveAccess::hasExplicitIamDriveAdminGrant($user)
                        || (int) ($eligible['eligible_unit_id'] ?? 0) !== (int) $unitId) {
                        throw new \DomainException('dr_office_admin_iam_scope_mismatch');
                    }
                    $counts['unit_members'] += DB::table('drive_unit_members')->where('user_id', (int) $uid)
                        ->where('role', DriveAccess::ROLE_OFFICE_ADMIN)->where('drive_unit_id', '<>', (int) $unitId)->delete();
                }
                foreach ((array) ($manifest['unit_members'] ?? []) as $member) {
                    $uid = (int) $member['user_id'];
                    $unitId = (int) $member['drive_unit_id'];
                    $user = User::whereKey($uid)->where('is_active', true)->lockForUpdate()->first();
                    if (! $user) {
                        throw new \DomainException('dr_membership_user_missing_or_inactive');
                    }
                    if (empty($member['bound_at_event'])) {
                        throw new \DomainException('dr_membership_user_binding_missing');
                    }
                    $this->verifyUnitBinding($manifest, $unitId);
                    if (($member['role'] ?? '') === DriveAccess::ROLE_OFFICE_ADMIN
                        && (int) ($manifest['office_admin_assignments'][$uid] ?? 0) !== $unitId) {
                        throw new \DomainException('dr_office_admin_assignment_unverified');
                    }
                    DB::table('drive_unit_members')->updateOrInsert(
                        ['drive_unit_id' => $unitId, 'user_id' => $uid],
                        ['role' => (string) $member['role'], 'created_at' => now(), 'updated_at' => now()]
                    );
                    $counts['unit_members']++;
                }

                // 4. Shares
                $delShareIds = array_values(array_unique(array_map('intval', (array) ($manifest['deleted_share_ids'] ?? []))));
                if ($delShareIds !== []) {
                    if ($journalReplay) {
                        foreach (DriveShare::whereIn('id', $delShareIds)->lockForUpdate()->get() as $share) {
                            $binding = $manifest['share_bindings'][$share->id] ?? null;
                            if ($binding !== DrSecurityOutboxService::shareFingerprint($share)) {
                                throw new \DomainException($binding === null ? 'dr_share_binding_missing' : 'dr_share_identity_mismatch');
                            }
                        }
                    }
                    $counts['shares_revoked'] += DB::table('drive_shares')->whereIn('id', $delShareIds)->delete();
                }

                // 5. Folder restrictions & deactivated locations
                $restFolderIds = array_values(array_unique(array_map('intval', (array) ($manifest['restricted_folder_ids'] ?? []))));
                if ($restFolderIds !== []) {
                    if ($journalReplay) {
                        foreach (DB::table('drive_folders')->whereIn('id', $restFolderIds)->lockForUpdate()->get(['id', 'created_at']) as $folder) {
                            $binding = $manifest['folder_bindings'][$folder->id] ?? null;
                            if (! $binding || ! $folder->created_at
                                || $binding !== DrTimestamp::toUtcIso8601($folder->created_at, withMicroseconds: true)) {
                                throw new \DomainException($binding === null ? 'dr_folder_binding_missing' : 'dr_folder_identity_mismatch');
                            }
                        }
                    }
                    $counts['folders_restricted'] += DB::table('drive_folders')->whereIn('id', $restFolderIds)->update(['is_restricted' => true, 'updated_at' => now()]);
                }
                foreach ((array) ($manifest['deactivated_location_ids'] ?? []) as $lid) {
                    $counts['locations_deactivated'] += DB::table('bmn_locations')->where('id', (string) $lid)->update(['is_active' => false, 'updated_at' => now()]);
                    $counts['folders_restricted'] += DB::table('drive_folders')->where('location_id', (string) $lid)->update(['is_restricted' => true, 'updated_at' => now()]);
                }

                foreach ((array) ($manifest['folder_tombstones'] ?? []) as $entry) {
                    $folder = DB::table('drive_folders')->where('id', (int) $entry['id'])->lockForUpdate()->first();
                    if ($folder) {
                        $binding = $manifest['folder_bindings'][$folder->id] ?? null;
                        if (! $binding || ! $folder->created_at
                            || $binding !== DrTimestamp::toUtcIso8601($folder->created_at, withMicroseconds: true)) {
                            throw new \DomainException('dr_folder_tombstone_identity_mismatch');
                        }
                        DB::table('drive_folders')->where('id', $folder->id)->update([
                            'deleted_at' => DrTimestamp::toAppWallClock($entry['deleted_at']),
                            'is_restricted' => true,
                        ]);
                    }
                }
                foreach ((array) ($manifest['file_tombstones'] ?? []) as $entry) {
                    $file = DB::table('drive_files')->where('id', (int) $entry['id'])->lockForUpdate()->first();
                    if ($file) {
                        if (empty($entry['s3_key']) || $entry['s3_key'] !== $file->s3_key) {
                            throw new \DomainException('dr_file_tombstone_identity_mismatch');
                        }
                        DB::table('drive_files')->where('id', $file->id)->update([
                            'deleted_at' => DrTimestamp::toAppWallClock($entry['deleted_at']),
                        ]);
                    }
                }

                // 6. Personal handover folders & files (idempotent upsert + least-privilege pg sequence align)
                $maxInsertedFolderId = 0;
                $folders = $this->orderHandoverFolders((array) ($manifest['handed_over_folders'] ?? []));
                foreach ($folders as $folder) {
                    $fid = (int) $folder['id'];
                    $current = DB::table('drive_folders')->where('id', $fid)->lockForUpdate()->first();
                    $alreadyExists = $current !== null;
                    if (! $alreadyExists && (empty($folder['archive_root']) || empty($folder['origin_created_at']))) {
                        throw new \DomainException('dr_handover_folder_missing');
                    }
                    if (empty($folder['origin_created_at'])) {
                        throw new \DomainException('dr_handover_folder_binding_missing');
                    }
                    $this->verifyHandoverReferences($manifest, $folder, $current, 'parent_id');
                    if ($current && ($current->name !== $folder['name'] || $current->deleted_at !== null
                        || (isset($folder['origin_created_at']) && (! $current->created_at
                            || DrTimestamp::toUtcIso8601($current->created_at, withMicroseconds: true) !== $folder['origin_created_at'])))) {
                        throw new \DomainException('dr_handover_folder_identity_mismatch');
                    }
                    DB::table('drive_folders')->updateOrInsert(
                        ['id' => $fid],
                        [
                            'unit_id' => $folder['unit_id'] ?? null,
                            'user_id' => (int) $folder['user_id'],
                            'parent_id' => $folder['parent_id'] ?? null,
                            'name' => (string) $folder['name'],
                            'is_restricted' => ! empty($folder['is_restricted']),
                            'is_system_managed' => ! empty($folder['is_system_managed']),
                            'folder_scope' => $folder['folder_scope'] ?? 'general',
                            'updated_at' => now(),
                            'created_at' => $current?->created_at ?? (isset($folder['origin_created_at'])
                                ? DrTimestamp::toAppWallClock($folder['origin_created_at']) : now()),
                        ]
                    );
                    if (! $alreadyExists && $fid > $maxInsertedFolderId) {
                        $maxInsertedFolderId = $fid;
                    }
                }
                if ($maxInsertedFolderId > 0 && DB::getDriverName() === 'pgsql') {
                    // ponytail: least-privilege app roles only hold USAGE, SELECT on sequences (no UPDATE for setval());
                    // advance with nextval() only for newly restored explicit IDs above current sequence position.
                    $lastVal = (int) (DB::selectOne('SELECT last_value FROM drive_folders_id_seq')->last_value ?? 0);
                    $steps = min(500, max(0, $maxInsertedFolderId - $lastVal));
                    for ($i = 0; $i < $steps; $i++) {
                        $cur = (int) (DB::selectOne("SELECT nextval(pg_get_serial_sequence('drive_folders', 'id')) AS val")->val ?? 0);
                        if ($cur >= $maxInsertedFolderId) {
                            break;
                        }
                    }
                }
                foreach ((array) ($manifest['handed_over_files'] ?? []) as $hf) {
                    $current = DB::table('drive_files')->where('id', (int) $hf['id'])->lockForUpdate()->first();
                    if (! $current) {
                        throw new \DomainException('dr_handover_file_missing');
                    }
                    $this->verifyHandoverReferences($manifest, $hf, $current, 'folder_id');
                    if (empty($hf['storage_key_sha256']) || hash('sha256', (string) $current->s3_key) !== $hf['storage_key_sha256']) {
                        throw new \DomainException('dr_handover_file_identity_mismatch');
                    }
                    $counts['handovers_applied'] += DB::table('drive_files')->where('id', (int) $hf['id'])->update([
                        'user_id' => $hf['user_id'],
                        'unit_id' => $hf['unit_id'],
                        'folder_id' => $hf['folder_id'],
                        'updated_at' => now(),
                    ]);
                }

                // 7. Force-deleted sensitive files & quarantined objects
                foreach ((array) ($manifest['force_deleted_files'] ?? []) as $fdf) {
                    $fid = (int) ($fdf['id'] ?? 0);
                    if ($fid > 0) {
                        $file = DB::table('drive_files')->where('id', $fid)->lockForUpdate()->first();
                        if ($journalReplay && (($file && (empty($fdf['s3_key']) || $file->s3_key !== $fdf['s3_key']))
                            || (! empty($fdf['s3_key']) && DB::table('drive_files')->where('s3_key', $fdf['s3_key'])
                                ->where('id', '<>', $fid)->exists()))) {
                            throw new \DomainException('dr_deleted_file_identity_mismatch');
                        }
                        DB::table('drive_shares')->where('file_id', $fid)->delete();
                        $counts['objects_purged'] += DB::table('drive_files')->where('id', $fid)->delete();
                    }
                    if (! empty($fdf['s3_key'])) {
                        $s3ObjectsToDelete[] = (string) $fdf['s3_key'];
                    }
                }
                foreach ((array) ($manifest['quarantined_objects'] ?? []) as $qObj) {
                    $key = is_array($qObj) ? (string) ($qObj['s3_key'] ?? '') : (string) $qObj;
                    if ($key !== '') {
                        DB::table('drive_files')->where('s3_key', $key)->delete();
                        $s3ObjectsToDelete[] = $key;
                    }
                }

                // 8. Wipe DB sessions and persistent remember_token credentials atomically on DR reconciliation
                if (Schema::hasTable('sessions')) {
                    $counts['sessions_wiped'] += DB::table('sessions')->delete();
                }
                if (Schema::hasColumn('users', 'remember_token')) {
                    $counts['remember_tokens_cleared'] += DB::table('users')
                        ->whereNotNull('remember_token')
                        ->update(['remember_token' => null]);
                }
                DrAccountRetirement::verifyApplied($manifest);
                DrReplayCompleteness::verify($manifest);
                });
            });

            DrReplayCompleteness::verify($manifest);
            $counts['session_files_wiped'] = $this->wipeSessionFiles();
            $counts['redis_sessions_wiped'] = $this->wipeRedisSessions();

            // Delete S3 objects strictly AFTER DB commit; idempotent on missing keys
            $s3ObjectsToDelete = array_values(array_unique(array_filter($s3ObjectsToDelete)));
            if ($s3ObjectsToDelete !== []) {
                $disk = Storage::disk('drive');
                foreach ($s3ObjectsToDelete as $key) {
                    try {
                        if ($disk->exists($key)) {
                            $disk->delete($key);
                        }
                    } catch (\Throwable $e) {
                        $this->warn("S3 purge skipped for {$key}: {$e->getMessage()}");
                    }
                }
            }

            DriveAccess::clearCache();
        } catch (\Throwable $e) {
            if ($e instanceof \DomainException && preg_match('/^dr_[a-z_]+$/D', $e->getMessage())) {
                $this->recordFailure($e->getMessage(), 'Replay reference could not be verified. No changes were applied.', $stateKey);
            } else {
                $this->recordFailure('reconcile_apply_exception', $e->getMessage(), $stateKey);
            }

            return self::FAILURE;
        }

        $backupManifestOpt = trim((string) ($this->option('backup-manifest-file') ?? ''));
        $backupManifestSha = $backupManifestOpt !== '' && is_file($backupManifestOpt)
            ? (hash_file('sha256', $backupManifestOpt) ?: null)
            : null;

        $postCheck = $this->runPostReconcileInvariantCheck([
            'token_revocation_cutoff' => $manifest['token_revocation_cutoff'],
            'revoke_all_tokens_before_cutoff' => ! empty($manifest['revoke_all_tokens_before_cutoff']),
            'revoke_token_user_ids' => array_values(array_map('intval', (array) ($manifest['revoke_token_user_ids'] ?? []))),
            'backup_manifest_path' => $backupManifestOpt !== '' ? $backupManifestOpt : null,
            'backup_manifest_sha256' => $backupManifestSha,
        ]);
        if (! $postCheck['clean']) {
            $this->recordFailure('post_reconcile_invariant_failed', json_encode($postCheck, JSON_UNESCAPED_SLASHES) ?: 'invariant failed', $stateKey);

            return self::FAILURE;
        }

        $sessionCutoffAt = DrTimestamp::toUtcIso8601(null, true);

        $checkpointData = DrRecoveryGate::signCheckpoint(DrReplayCompleteness::checkpoint($manifest) + [
            'manifest_id' => $manifest['manifest_id'],
            'sequence' => (int) $manifest['sequence'],
            'checksum_sha256' => $check['checksum_sha256'],
            'authoritative_cutoff_id' => $cutoffId,
            'authoritative_cutoff_seq' => $cutoffSeq,
            'backup_manifest_path' => $backupManifestOpt !== '' ? $backupManifestOpt : null,
            'backup_manifest_sha256' => $backupManifestSha,
            'target_env' => $targetEnv,
            'target_db_identity' => $targetDb,
            'session_invalidated_before' => $sessionCutoffAt,
            'applied_counts' => $counts,
            'invariants_clean' => true,
            'operator' => $operator,
            'completed_at' => DrTimestamp::toUtcIso8601(),
            'duration_ms' => round((microtime(true) - $t0) * 1000, 2),
        ], $stateKey !== '' ? $stateKey : null);
        DrRecoveryGate::writeCheckpointFile($checkpointPath, $checkpointData);

        $prevConsumed = array_values(array_map('strval', (array) ($state['consumed_cutoff_ids'] ?? [])));
        if ($cutoffId !== '' && ! in_array($cutoffId, $prevConsumed, true)) {
            $prevConsumed[] = $cutoffId;
        }
        $prevConsumed = array_slice($prevConsumed, -100);
        $newVerifiedCutoffSeq = max((int) ($state['last_verified_cutoff_seq'] ?? 0), $cutoffSeq);

        // Recovery gate TETAP LOCKED hingga operator menjalankan --reopen teraudit!
        DrRecoveryGate::updateRecoveryState([
            'reconcile_status' => 'completed',
            'last_manifest_id' => $manifest['manifest_id'],
            'last_manifest_checksum' => $check['checksum_sha256'],
            'last_sequence' => (int) $manifest['sequence'],
            'last_verified_cutoff_seq' => $newVerifiedCutoffSeq,
            'last_journal_to_seq' => (int) ($manifest['journal_to_seq'] ?? 0),
            'consumed_cutoff_ids' => $prevConsumed,
            'backup_manifest_path' => $backupManifestOpt !== '' ? $backupManifestOpt : ($state['backup_manifest_path'] ?? null),
            'backup_manifest_sha256' => $backupManifestSha ?? ($state['backup_manifest_sha256'] ?? null),
            'token_revocation_cutoff' => $manifest['token_revocation_cutoff'],
            'session_invalidated_before' => $sessionCutoffAt,
            'revoke_all_tokens_before_cutoff' => ! empty($manifest['revoke_all_tokens_before_cutoff']),
            'revoke_token_user_ids' => array_values(array_map('intval', (array) ($manifest['revoke_token_user_ids'] ?? []))),
            'checkpoint_path' => $checkpointPath,
            'last_error' => null,
        ], 'RECONCILE_APPLIED', $operator, $stateKey !== '' ? $stateKey : null);

        $this->line(json_encode([
            'action' => 'apply',
            'reconciled' => true,
            'gate_status' => 'RECOVERY_LOCKED',
            'checkpoint_path' => $checkpointPath,
            'duration_ms' => $checkpointData['duration_ms'],
            'counts' => $counts,
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function handleReopen(string $operator, string $targetEnv, string $targetDb, string $stateKey = ''): int
    {
        if (trim((string) ($this->option('operator') ?? '')) === ''
            || ! (bool) $this->option('storage-isolated')
            || ! (bool) $this->option('confirm-manual-review')) {
            $this->error('FAIL-CLOSED: --reopen wajib menyertakan --operator, --storage-isolated, dan --confirm-manual-review.');

            return self::FAILURE;
        }

        $requireDual = DrRecoveryGate::isProductionEnvironment() || (bool) $this->option('require-dual-control');
        $reviewer = trim((string) ($this->option('reviewer') ?? ''));
        if ($requireDual && ($reviewer === '' || strcasecmp($reviewer, $operator) === 0)) {
            $this->error('FAIL-CLOSED: Dual-control wajib menyertakan --reviewer berbeda dari --operator.');

            return self::FAILURE;
        }

        if (DrRecoveryGate::validateStateHmacKey($stateKey !== '' ? $stateKey : null) !== null) {
            $this->error('FAIL-CLOSED: Kunci HMAC state DR (DRIVE_DR_STATE_HMAC_KEY) tidak valid atau tidak terpisah.');

            return self::FAILURE;
        }

        $state = DrRecoveryGate::readState($stateKey !== '' ? $stateKey : null);
        if (($state['reconcile_status'] ?? null) !== 'completed') {
            $this->error('FAIL-CLOSED: Rekonsiliasi DR belum selesai dengan status completed.');

            return self::FAILURE;
        }

        $cpPath = trim((string) ($this->option('checkpoint') ?: ($state['checkpoint_path'] ?? '')));
        if ($cpPath === '' || ! is_file($cpPath)) {
            $this->error('FAIL-CLOSED: File checkpoint rekonsiliasi DR tidak ditemukan.');

            return self::FAILURE;
        }

        $cp = json_decode((string) file_get_contents($cpPath), true);
        if (! is_array($cp)
            || ! DrRecoveryGate::verifyCheckpoint($cp, $stateKey !== '' ? $stateKey : null)
            || ($cp['manifest_id'] ?? null) !== ($state['last_manifest_id'] ?? null)
            || ($cp['checksum_sha256'] ?? null) !== ($state['last_manifest_checksum'] ?? null)
            || strcasecmp((string) ($cp['target_env'] ?? ''), $targetEnv) !== 0
            || ($cp['target_db_identity'] ?? null) !== $targetDb
            || empty($cp['invariants_clean'])) {
            $this->error('FAIL-CLOSED: Checkpoint rekonsiliasi DR tidak valid, signature HMAC rusak, atau tidak cocok.');

            return self::FAILURE;
        }

        $postCheck = $this->runPostReconcileInvariantCheck($state);
        if (! $postCheck['clean']) {
            $this->error('FAIL-CLOSED: Post-reconcile invariant check gagal: ' . json_encode($postCheck));

            return self::FAILURE;
        }

        try {
            // Checkpoints from the former projector cannot prove whether they included a correction.
            if (! array_key_exists('last_journal_to_seq', $state) && ! empty($state['last_verified_cutoff_seq'])) {
                throw new \RuntimeException('Checkpoint must be regenerated under independent corrective verification.');
            }
            $verifyCurrentCheckpoint = static function (array $lockedState) use ($cp): void {
                if (($cp['manifest_id'] ?? null) !== ($lockedState['last_manifest_id'] ?? null)
                    || ($cp['checksum_sha256'] ?? null) !== ($lockedState['last_manifest_checksum'] ?? null)) {
                    throw new \RuntimeException('Recovery checkpoint changed before reopen.');
                }
                DrAccountRetirement::verifyApplied(DrReplayCompleteness::verifyCheckpoint($cp, $lockedState));
            };
            $opened = DrRecoveryGate::reopen(
                $operator,
                true,
                true,
                [
                    'verified_at' => gmdate('c'),
                    'target_env' => $targetEnv,
                    'target_db' => $targetDb,
                    'checkpoint_path' => $cpPath,
                    'invariants' => $postCheck,
                ],
                $reviewer !== '' ? $reviewer : null,
                $requireDual,
                $stateKey !== '' ? $stateKey : null,
                verifyBeforeOpen: $verifyCurrentCheckpoint,
            );
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->line(json_encode([
            'action' => 'reopen',
            'status' => $opened['status'],
            'reopened_by' => $opened['reopened_by'],
            'reviewed_by' => $opened['reviewed_by'] ?? null,
            'reopened_at' => $opened['reopened_at'],
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function verifyReplayBindings(array $manifest): void
    {
        if (($manifest['replay_identity_version'] ?? null) !== 1) {
            if ((int) ($manifest['journal_to_seq'] ?? 0) > 0) {
                throw new \RuntimeException('Journal manifest must be regenerated with replay identity bindings.');
            }

            return;
        }

        $bindings = (array) ($manifest['user_bindings'] ?? []);
        $ids = array_merge(
            array_keys($bindings),
            array_column((array) ($manifest['users'] ?? []), 'id'),
            (array) ($manifest['revoke_token_user_ids'] ?? []),
            (array) ($manifest['demoted_admin_user_ids'] ?? []),
            (array) ($manifest['unit_member_user_ids'] ?? []),
            array_column((array) ($manifest['unit_members'] ?? []), 'user_id'),
            array_column((array) ($manifest['unit_member_removals'] ?? []), 'user_id')
        );
        foreach (User::withTrashed()->whereIn('id', array_unique($ids))->orderBy('id')->get() as $user) {
            if (isset($manifest['retired_users'][$user->id])) {
                // Verified under the canonical employee/user lock immediately before retirement.
                continue;
            }
            $this->requireReplayIdentity($bindings[$user->id] ?? null, (string) $user->username, $user->created_at);
        }

        foreach ((array) ($manifest['employees'] ?? []) as $entry) {
            $employee = Employee::withoutGlobalScope('excludeAdminPusat')->withTrashed()->find((int) $entry['id']);
            if ($employee) {
                $this->requireReplayIdentity($entry['identity'] ?? null, (string) $employee->nip, $employee->created_at);
            }
        }
        foreach ((array) ($manifest['unit_bindings'] ?? []) as $id => $slug) {
            $actual = DB::table('drive_units')->where('id', (int) $id)->value('slug');
            if ($actual !== null && $actual !== $slug) {
                throw new \DomainException('dr_unit_identity_mismatch');
            }
        }
    }

    private function requireReplayIdentity(?array $expected, string $identifier, ?\DateTimeInterface $createdAt): void
    {
        $actual = DrSecurityOutboxService::replayIdentity($identifier, $createdAt);
        if (! isset($expected['identifier_sha256']) || $expected['identifier_sha256'] !== $actual['identifier_sha256']
            || ! isset($expected['created_at']) || $expected['created_at'] !== $actual['created_at']) {
            throw new \DomainException(empty($expected['identifier_sha256']) ? 'dr_identity_binding_missing' : 'dr_identity_mismatch');
        }
    }

    private function orderHandoverFolders(array $folders): array
    {
        $remaining = array_column($folders, null, 'id');
        $ordered = [];
        while ($remaining !== []) {
            $count = count($remaining);
            foreach ($remaining as $id => $folder) {
                if (! isset($remaining[$folder['parent_id'] ?? 0])) {
                    $ordered[] = $folder;
                    unset($remaining[$id]);
                }
            }
            if (count($remaining) === $count) {
                throw new \RuntimeException('Handover folder parent cycle.');
            }
        }

        return $ordered;
    }

    private function verifyUnitBinding(array $manifest, int $unitId): void
    {
        $expected = $manifest['unit_bindings'][$unitId] ?? null;
        $actual = DB::table('drive_units')->where('id', $unitId)->value('slug');
        if (! is_string($expected) || $expected === '') {
            throw new \DomainException('dr_unit_identity_binding_missing');
        }
        if ($actual !== $expected) {
            throw new \DomainException($actual === null ? 'dr_unit_missing' : 'dr_unit_identity_mismatch');
        }
    }

    private function verifyHandoverReferences(array $manifest, array $entry, ?object $current, string $parentField): void
    {
        $ownerId = (int) $entry['user_id'];
        $fromId = (int) ($entry['from_user_id'] ?? 0);
        if (($manifest['replay_identity_version'] ?? null) !== 1 || empty($entry['bound_at_event'])
            || (int) ($entry['to_user_id'] ?? 0) !== $ownerId
            || ($entry['handover_unit_id'] ?? null) !== ($entry['unit_id'] ?? null)
            || ($current && ! in_array((int) $current->user_id, [$fromId, $ownerId], true))) {
            throw new \DomainException('dr_handover_party_mismatch');
        }
        if (! User::whereKey($ownerId)->where('is_active', true)->exists()) {
            throw new \DomainException('dr_handover_owner_missing_or_inactive');
        }
        if (isset($entry['unit_id'])) {
            $this->verifyUnitBinding($manifest, (int) $entry['unit_id']);
        }
        if (isset($entry[$parentField])) {
            $parentId = (int) $entry[$parentField];
            $parent = DB::table('drive_folders')->where('id', $parentId)
                ->where('user_id', $ownerId)->where('unit_id', $entry['unit_id'] ?? null)->whereNull('deleted_at')->lockForUpdate()->first();
            $binding = $manifest['folder_bindings'][$parentId] ?? null;
            if (! $parent || ! $parent->created_at || ! $binding
                || $binding !== DrTimestamp::toUtcIso8601($parent->created_at, withMicroseconds: true)) {
                throw new \DomainException('dr_handover_parent_mismatch');
            }
        }
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array{clean: bool, active_users_with_inactive_employee: int, stale_office_admin_members: int, unrevoked_cutoff_tokens: int, stale_inactive_or_targeted_tokens: int, storage_config_valid: bool}
     */
    private function runPostReconcileInvariantCheck(array $state = []): array
    {
        $inactiveEmpActiveUsers = DB::table('users as u')
            ->join('kpg_employees as e', 'e.nip', '=', 'u.username')
            ->where('u.is_active', true)
            ->whereNull('u.deleted_at')
            ->where(function ($q): void {
                $q->where('e.is_active', false)
                    ->orWhereNotNull('e.deleted_at')
                    ->orWhere(function ($q2): void {
                        $q2->whereNotNull('e.inactive_effective_date')
                            ->where('e.inactive_effective_date', '<=', now()->toDateString());
                    });
            })
            ->count();

        $staleAdmins = DB::table('drive_unit_members as m')
            ->leftJoin('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.role', DriveAccess::ROLE_OFFICE_ADMIN)
            ->where(function ($q): void {
                $q->whereNull('u.id')
                    ->orWhere('u.is_active', false)
                    ->orWhereNotNull('u.deleted_at');
            })
            ->count();

        $nowWallClock = DrTimestamp::toAppWallClock();

        $unrevokedCutoffTokens = 0;
        $tokenCutoff = (string) ($state['token_revocation_cutoff'] ?? '');
        if (! empty($state['revoke_all_tokens_before_cutoff']) && $tokenCutoff !== '') {
            try {
                $cutoffAt = DrTimestamp::toAppWallClock($tokenCutoff);
                $unrevokedCutoffTokens = DB::table('personal_access_tokens')
                    ->where('created_at', '<=', $cutoffAt)
                    ->where(function ($q) use ($nowWallClock): void {
                        $q->whereNull('expires_at')->orWhere('expires_at', '>', $nowWallClock);
                    })
                    ->count();
            } catch (\Throwable) {
                $unrevokedCutoffTokens = 1;
            }
        }

        $targetedUserIds = array_values(array_unique(array_filter(array_map('intval', (array) ($state['revoke_token_user_ids'] ?? [])))));
        $staleInactiveOrTargetedTokens = DB::table('personal_access_tokens as pat')
            ->join('users as u', 'u.id', '=', 'pat.tokenable_id')
            ->where('pat.tokenable_type', User::class)
            ->where(function ($q) use ($nowWallClock): void {
                $q->whereNull('pat.expires_at')->orWhere('pat.expires_at', '>', $nowWallClock);
            })
            ->where(function ($q) use ($targetedUserIds): void {
                $q->where('u.is_active', false)->orWhereNotNull('u.deleted_at');
                if ($targetedUserIds !== []) {
                    $q->orWhereIn('u.id', $targetedUserIds);
                }
            })
            ->count();

        $staleRememberTokens = Schema::hasColumn('users', 'remember_token')
            ? DB::table('users')->whereNotNull('remember_token')->count()
            : 0;
        $staleDbSessions = Schema::hasTable('sessions')
            ? DB::table('sessions')->count()
            : 0;
        $staleSessionFiles = $this->countSessionFiles();
        $redisSessionCheck = $this->inspectRedisSessions();

        $driveDriver = (string) config('filesystems.disks.drive.driver', '');
        $storageConfigValid = match ($driveDriver) {
            's3' => trim((string) config('filesystems.disks.drive.bucket', '')) !== ''
                && trim((string) config('filesystems.disks.drive.endpoint', '')) !== '',
            'local' => trim((string) config('filesystems.disks.drive.root', '')) !== '',
            default => false,
        };

        $stagingCheck = $this->verifyPendingArchiveStagingCompleteness($state);

        return [
            'clean' => $inactiveEmpActiveUsers === 0
                && $staleAdmins === 0
                && $unrevokedCutoffTokens === 0
                && $staleInactiveOrTargetedTokens === 0
                && $staleRememberTokens === 0
                && $staleDbSessions === 0
                && $staleSessionFiles === 0
                && $redisSessionCheck['ok'] === true
                && $redisSessionCheck['count'] === 0
                && $storageConfigValid
                && ($stagingCheck['clean'] ?? false) === true,
            'active_users_with_inactive_employee' => $inactiveEmpActiveUsers,
            'stale_office_admin_members' => $staleAdmins,
            'unrevoked_cutoff_tokens' => $unrevokedCutoffTokens,
            'stale_inactive_or_targeted_tokens' => $staleInactiveOrTargetedTokens,
            'stale_remember_tokens' => $staleRememberTokens,
            'stale_db_sessions' => $staleDbSessions,
            'stale_session_files' => $staleSessionFiles,
            'stale_redis_sessions' => $redisSessionCheck['count'],
            'redis_session_check_ok' => $redisSessionCheck['ok'],
            'storage_config_valid' => $storageConfigValid,
            'pending_archive_staging' => $stagingCheck,
        ];
    }

    /**
     * Validasi kelengkapan & integritas persistent local staging, reservation, op manifest, & backup inventory (R4).
     * Tidak pernah menghapus file sumber atau staging sebelum verifikasi selesai.
     *
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    private function verifyPendingArchiveStagingCompleteness(array $state = []): array
    {
        $issues = [];
        $checkedPending = 0;
        $checkedStagingFiles = 0;

        if (! Schema::hasTable('drive_archive_pending')) {
            return ['clean' => true, 'checked_pending' => 0, 'checked_staging_files' => 0, 'issues' => []];
        }

        $hasSeqCol = Schema::hasColumn('drive_archive_pending', 'source_revision_seq');
        $hasReservationsTable = Schema::hasTable('drive_archive_staging_reservations');

        $opsDir = \App\Support\Archive\PendingArchiveStagingService::operationManifestDir();
        $stagingOpsByPath = [];
        if (is_dir($opsDir)) {
            foreach (glob($opsDir . DIRECTORY_SEPARATOR . '*.json') ?: [] as $opFile) {
                $base = basename($opFile);
                $rawOp = @file_get_contents($opFile);
                $decodedOp = is_string($rawOp) ? json_decode($rawOp, true) : null;
                if (! is_array($decodedOp)) {
                    $issues[] = "corrupt_operation_manifest:{$base}";

                    continue;
                }

                $opStatus = (string) ($decodedOp['status'] ?? '');
                if (str_starts_with($base, 'staging_')) {
                    $stgRel = trim((string) ($decodedOp['staging_path'] ?? ''));
                    if ($stgRel === '' || $opStatus !== 'staged') {
                        $issues[] = "incomplete_staging_op_manifest:{$base}";

                        continue;
                    }
                    $stagingOpsByPath[$stgRel] = $decodedOp;
                } elseif (in_array($opStatus, ['staging', 'incomplete', 'reserved'], true)) {
                    $issues[] = "incomplete_archive_op_manifest:{$base}:{$opStatus}";
                }
            }
        }

        $pendingRows = DB::table('drive_archive_pending')
            ->whereIn('status', \App\Models\DriveArchivePending::RECOVERABLE_STATUSES)
            ->orderBy('source_module')
            ->orderBy('source_id')
            ->orderBy('id')
            ->get();

        foreach ($pendingRows as $row) {
            $checkedPending++;
            $label = "{$row->source_module}:{$row->source_id}#" . ($hasSeqCol ? (int) ($row->source_revision_seq ?? 0) : (int) $row->id);

            $owningOffice = $hasSeqCol ? ($row->owning_office_unit_id ?? $row->unit_id ?? null) : ($row->unit_id ?? null);
            if ($owningOffice === null || (int) $owningOffice <= 0) {
                $issues[] = "pending_missing_owning_office:{$label}";
            }

            $expectedSourceSha = strtolower(trim((string) ($row->expected_source_sha256 ?? '')));
            if ($hasSeqCol && ((int) ($row->source_revision_seq ?? 0) < 1 || $expectedSourceSha === '')) {
                $issues[] = "pending_missing_revision_or_sha:{$label}";
            }

            $srcDisk = trim((string) ($row->source_disk ?? 'local'));
            $srcPath = trim((string) ($row->source_path ?? ''));
            $sourceValid = false;
            if ($srcDisk !== '' && $srcPath !== '' && $expectedSourceSha !== '') {
                try {
                    $srcMeasured = PendingArchiveStagingService::measureLocalFile($srcDisk, $srcPath);
                    $sourceValid = hash_equals($expectedSourceSha, $srcMeasured['sha256']);
                } catch (\Throwable) {
                    $sourceValid = false;
                }
            }

            $stagingPath = $hasSeqCol ? trim((string) ($row->staging_path ?? '')) : '';
            if ($stagingPath === '') {
                if (! $sourceValid) {
                    $issues[] = "pending_source_missing_or_corrupt:{$label}";
                }

                continue;
            }

            // Revisi bergantung pada persistent staging -> file, streaming SHA-256, op manifest, & reservation wajib utuh.
            $checkedStagingFiles++;
            $expectedStgSha = strtolower(trim((string) ($row->staging_sha256 ?? $expectedSourceSha)));
            $expectedStgSize = (int) ($row->staging_size_bytes ?? 0);

            try {
                $stgMeasured = PendingArchiveStagingService::measureLocalFile('local', $stagingPath);
                if ($expectedStgSize > 0 && $stgMeasured['size_bytes'] !== $expectedStgSize) {
                    $issues[] = "staging_size_mismatch:{$label}";
                }
                if ($expectedStgSha === '' || ! hash_equals($expectedStgSha, $stgMeasured['sha256'])) {
                    $issues[] = "staging_checksum_mismatch:{$label}";
                }
            } catch (\Throwable) {
                $issues[] = "staging_file_missing:{$label}";
            }

            $opManifest = $stagingOpsByPath[$stagingPath] ?? null;
            if (! is_array($opManifest)) {
                $issues[] = "staging_op_manifest_missing:{$label}";
            } else {
                $opSha = strtolower(trim((string) ($opManifest['staging_sha256'] ?? '')));
                $opSize = (int) ($opManifest['size_bytes'] ?? -1);
                $opSeq = (int) ($opManifest['source_revision_seq'] ?? -1);
                $opUnit = (int) ($opManifest['owning_office_unit_id'] ?? -1);
                if (
                    ($expectedStgSha !== '' && ! hash_equals($expectedStgSha, $opSha))
                    || ($expectedStgSize > 0 && $opSize !== $expectedStgSize)
                    || ($hasSeqCol && $opSeq !== (int) ($row->source_revision_seq ?? 0))
                    || ($owningOffice !== null && $opUnit !== (int) $owningOffice)
                ) {
                    $issues[] = "staging_op_manifest_mismatch:{$label}";
                }
            }

            if ($hasReservationsTable) {
                $resRow = DB::table('drive_archive_staging_reservations')
                    ->where('staging_path', $stagingPath)
                    ->where('status', 'staged')
                    ->first();
                if (! $resRow || ($expectedStgSize > 0 && (int) $resRow->size_bytes !== $expectedStgSize)) {
                    $issues[] = "staging_reservation_inconsistent:{$label}";
                }
            }
        }

        // Cek inventaris terhadap trusted backup manifest (mendeteksi hilangnya metadata DB maupun file staging pasca-restore)
        $optBackupPath = trim((string) ($this->option('backup-manifest-file') ?? ''));
        $backupPath = $optBackupPath !== '' ? $optBackupPath : trim((string) ($state['backup_manifest_path'] ?? ''));
        $expectedBackupSha = $optBackupPath === '' ? trim((string) ($state['backup_manifest_sha256'] ?? '')) : '';

        if ($backupPath !== '') {
            if (! is_file($backupPath)) {
                $issues[] = 'backup_manifest_missing';
            } else {
                $actualBackupSha = hash_file('sha256', $backupPath) ?: '';
                if ($expectedBackupSha !== '' && ! hash_equals($expectedBackupSha, $actualBackupSha)) {
                    $issues[] = 'backup_manifest_changed_since_apply';
                }

                $bm = json_decode((string) @file_get_contents($backupPath), true);
                if (! is_array($bm)) {
                    $issues[] = 'backup_manifest_corrupt_json';
                } else {
                    $bmKey = $this->resolveBackupManifestKey();
                    $hasSig = is_string($bm['signature_hmac_sha256'] ?? null) && trim((string) $bm['signature_hmac_sha256']) !== '';
                    if ($hasSig || $bmKey !== '' || DrRecoveryGate::isProductionEnvironment()) {
                        if ($bmKey === '' || ! $hasSig) {
                            $issues[] = 'backup_manifest_signature_missing';
                        } else {
                            $unsignedBm = $bm;
                            unset($unsignedBm['signature_hmac_sha256']);
                            $expectedSig = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($unsignedBm), $bmKey);
                            if (! hash_equals($expectedSig, (string) $bm['signature_hmac_sha256'])) {
                                $issues[] = 'backup_manifest_signature_invalid';
                            }
                        }
                    }

                    foreach ((array) ($bm['expected_pending_records'] ?? []) as $expRec) {
                        if (! is_array($expRec)) {
                            $issues[] = 'backup_manifest_invalid_pending_entry';

                            continue;
                        }
                        $q = DB::table('drive_archive_pending')
                            ->where('source_module', (string) ($expRec['source_module'] ?? ''))
                            ->where('source_id', (string) ($expRec['source_id'] ?? ''))
                            ->whereIn('status', \App\Models\DriveArchivePending::RECOVERABLE_STATUSES);
                        if ($hasSeqCol && isset($expRec['source_revision_seq'])) {
                            $q->where('source_revision_seq', (int) $expRec['source_revision_seq']);
                        }
                        $found = $q->first();
                        $expLabel = ($expRec['source_module'] ?? '?') . ':' . ($expRec['source_id'] ?? '?') . '#' . ($expRec['source_revision_seq'] ?? '?');
                        if (! $found) {
                            $issues[] = "backup_pending_metadata_missing:{$expLabel}";

                            continue;
                        }
                        if ($hasSeqCol) {
                            if ((int) ($found->owning_office_unit_id ?? 0) !== (int) ($expRec['owning_office_unit_id'] ?? 0)) {
                                $issues[] = "backup_pending_office_mismatch:{$expLabel}";
                            }
                            if (! hash_equals(strtolower((string) ($expRec['expected_source_sha256'] ?? '')), strtolower((string) ($found->expected_source_sha256 ?? '')))) {
                                $issues[] = "backup_pending_sha_mismatch:{$expLabel}";
                            }
                            if ((string) ($found->staging_path ?? '') !== (string) ($expRec['staging_path'] ?? '')) {
                                $issues[] = "backup_pending_staging_path_mismatch:{$expLabel}";
                            }
                        }
                    }

                    foreach ((array) ($bm['local_staging_files'] ?? []) as $stgFile) {
                        if (! is_array($stgFile)) {
                            continue;
                        }
                        $rel = ltrim(str_replace('\\', '/', (string) ($stgFile['storage_rel_path'] ?? '')), '/');
                        if ($rel === '' || str_contains($rel, '..')) {
                            $issues[] = 'backup_invalid_staging_rel_path';

                            continue;
                        }
                        $abs = storage_path($rel);
                        if (! is_file($abs)) {
                            $issues[] = "backup_staging_file_missing:{$rel}";

                            continue;
                        }
                        $checkedStagingFiles++;
                        $actualSize = (int) @filesize($abs);
                        $actualSha = @hash_file('sha256', $abs) ?: '';
                        if (isset($stgFile['size_bytes']) && $actualSize !== (int) $stgFile['size_bytes']) {
                            $issues[] = "backup_staging_file_size_mismatch:{$rel}";
                        }
                        if (! hash_equals(strtolower((string) ($stgFile['sha256'] ?? '')), strtolower($actualSha))) {
                            $issues[] = "backup_staging_file_sha_mismatch:{$rel}";
                        }
                    }
                }
            }
        }

        return [
            'clean' => $issues === [],
            'checked_pending' => $checkedPending,
            'checked_staging_files' => $checkedStagingFiles,
            'issues' => array_slice($issues, 0, 25),
        ];
    }

    private function resolveBackupManifestKey(): string
    {
        $keyFile = trim((string) ($this->option('backup-manifest-key-file') ?? ''));
        if ($keyFile !== '' && is_file($keyFile)) {
            $raw = trim((string) @file_get_contents($keyFile));
            if ($raw !== '') {
                return $raw;
            }
        }

        return $this->resolveExternalSigningKey();
    }

    private function wipeSessionFiles(): int
    {
        $dir = (string) config('session.files', '');
        if ($dir === '' || ! is_dir($dir)) {
            return 0;
        }

        $removed = 0;
        foreach (scandir($dir) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..' || str_starts_with($entry, '.')) {
                continue;
            }
            $full = $dir . DIRECTORY_SEPARATOR . $entry;
            if (is_file($full) && @unlink($full)) {
                $removed++;
            }
        }

        return $removed;
    }

    private function countSessionFiles(): int
    {
        $dir = (string) config('session.files', '');
        if ($dir === '' || ! is_dir($dir)) {
            return 0;
        }

        $count = 0;
        foreach (scandir($dir) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..' || str_starts_with($entry, '.')) {
                continue;
            }
            if (is_file($dir . DIRECTORY_SEPARATOR . $entry)) {
                $count++;
            }
        }

        return $count;
    }

    private function wipeRedisSessions(): int
    {
        if (config('session.driver') !== 'redis') {
            return 0;
        }

        $connectionName = (string) (config('session.connection') ?: 'session');
        $conn = Redis::connection($connectionName);
        $before = (int) $conn->command('dbsize');
        $conn->command('flushdb');
        $after = (int) $conn->command('dbsize');

        if ($after !== 0) {
            throw new \RuntimeException(
                "FAIL-CLOSED: Redis session DB '{$connectionName}' masih menyisakan {$after} kunci pasca-flush."
            );
        }

        return $before;
    }

    /**
     * @return array{count: int, ok: bool, error: ?string}
     */
    private function inspectRedisSessions(): array
    {
        if (config('session.driver') !== 'redis') {
            return ['count' => 0, 'ok' => true, 'error' => null];
        }

        $connectionName = (string) (config('session.connection') ?: 'session');

        try {
            $count = (int) Redis::connection($connectionName)->command('dbsize');

            return ['count' => $count, 'ok' => true, 'error' => null];
        } catch (\Throwable $e) {
            return ['count' => -1, 'ok' => false, 'error' => $e->getMessage()];
        }
    }

    private function reportOrRecordFailure(bool $apply, string $code, string $message, string $stateKey = ''): void
    {
        if ($apply) {
            $this->recordFailure($code, $message, $stateKey);

            return;
        }

        $this->error("FAIL-CLOSED [{$code}]: {$message}");
    }

    private function resolveExternalSigningKey(): string
    {
        $keyFile = trim((string) ($this->option('signing-key-file') ?? ''));
        if ($keyFile !== '' && is_file($keyFile)) {
            $raw = trim((string) @file_get_contents($keyFile));
            if ($raw !== '') {
                return $raw;
            }
        }

        $envKey = $_ENV['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY');

        return is_string($envKey) ? trim($envKey) : '';
    }

    private function resolveStateHmacKey(): string
    {
        $keyFile = trim((string) ($this->option('state-key-file') ?? ''));
        if ($keyFile !== '' && is_file($keyFile)) {
            $raw = trim((string) @file_get_contents($keyFile));
            if ($raw !== '') {
                return $raw;
            }
        }

        return DrRecoveryGate::resolveStateHmacKey();
    }

    private function resolveCheckpointPath(): string
    {
        $opt = trim((string) ($this->option('checkpoint') ?? ''));
        if ($opt !== '') {
            return $opt;
        }

        $gatePath = DrRecoveryGate::stateFilePath();

        return dirname($gatePath) . DIRECTORY_SEPARATOR . basename($gatePath, '.json') . '.checkpoint.json';
    }

    private function recordFailure(string $code, string $message, string $stateKey = ''): void
    {
        try {
            DrRecoveryGate::updateRecoveryState([
                'reconcile_status' => 'failed',
                'last_error' => ['code' => $code, 'message' => $message, 'at' => gmdate('c')],
            ], 'RECONCILE_FAILED', (string) ($this->option('operator') ?: 'system'), $stateKey !== '' ? $stateKey : null);
        } catch (\Throwable $e) {
            $this->warn("State failure write skipped: {$e->getMessage()}");
        }

        $this->error("FAIL-CLOSED [{$code}]: {$message}");
    }
}
