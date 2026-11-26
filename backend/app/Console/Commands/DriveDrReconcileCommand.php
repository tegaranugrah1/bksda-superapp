<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Perintah resmi rekonsiliasi keamanan Disaster Recovery berbasis signed manifest (Workstream 6D Opsi B).
 */
class DriveDrReconcileCommand extends Command
{
    protected $signature = 'drive:dr-reconcile
                            {--enter-recovery : Aktifkan DR Recovery Gate fail-closed (menutup seluruh endpoint HTTP & job mutasi)}
                            {--dry-run : Verifikasi signed manifest dan rencanakan rekonsiliasi tanpa mengubah DB/storage}
                            {--apply : Terapkan rekonsiliasi DR secara atomik, idempoten, dan simpan checkpoint}
                            {--reopen : Buka kembali layanan secara manual setelah checkpoint, isolasi storage, & review manual terverifikasi}
                            {--manifest= : Path file signed security manifest JSON}
                            {--signing-key= : Kunci HMAC-SHA256 eksternal (alternatif DRIVE_DR_MANIFEST_HMAC_KEY env, bukan dari DB restore)}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--checkpoint= : Path file checkpoint JSON idempoten}
                            {--operator= : Identitas operator yang menjalankan pemulihan}
                            {--storage-isolated : Konfirmasi prosedur isolasi credential/presigned object storage selama recovery}
                            {--confirm-manual-review : Konfirmasi hasil review manual sebelum membuka gate}';

    protected $description = 'Kelola fail-closed DR Recovery Gate dan rekonsiliasi keamanan pasca-pg_restore menggunakan signed manifest.';

    public function handle(): int
    {
        if ($this->isDevDatabaseTarget()) {
            $this->error('FAIL-CLOSED: drive:dr-reconcile dilarang dijalankan pada database development (:5435 / bksda_superapp).');

            return self::FAILURE;
        }

        $enter = (bool) $this->option('enter-recovery');
        $apply = (bool) $this->option('apply');
        $dryRun = (bool) $this->option('dry-run');
        $reopen = (bool) $this->option('reopen');

        $modeCount = (int) $enter + (int) $apply + (int) $dryRun + (int) $reopen;
        if ($modeCount !== 1) {
            $this->error('Pilih tepat satu aksi: --enter-recovery, --dry-run, --apply, atau --reopen.');

            return self::FAILURE;
        }

        $operator = trim((string) ($this->option('operator') ?? 'operator'));
        $targetEnv = trim((string) ($this->option('target-env') ?: config('app.env')));
        $targetDb = trim((string) ($this->option('target-db') ?: DrRecoveryGate::currentDatabaseName()));

        if ($enter) {
            $state = DrRecoveryGate::enterRecovery(
                'Manual / post-restore DR recovery lock activation',
                $operator,
                $targetEnv,
                $targetDb
            );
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
            return $this->handleReopen($operator, $targetEnv, $targetDb);
        }

        return $this->handleManifestExecution($apply, $operator, $targetEnv, $targetDb);
    }

    private function handleManifestExecution(bool $apply, string $operator, string $targetEnv, string $targetDb): int
    {
        // Selalu pastikan mode recovery terkunci sebelum memproses atau jika manifest gagal
        if (! DrRecoveryGate::isLocked() && $apply) {
            DrRecoveryGate::enterRecovery('Auto-locked on --apply reconciliation', $operator, $targetEnv, $targetDb);
        }

        $manifestPath = trim((string) ($this->option('manifest') ?? ''));
        if ($manifestPath === '' || ! is_file($manifestPath)) {
            $this->recordFailure('manifest_missing', 'File manifest DR tidak ditemukan.');

            return self::FAILURE;
        }

        $manifest = json_decode((string) file_get_contents($manifestPath), true);
        if (! is_array($manifest)) {
            $this->recordFailure('manifest_corrupt_json', 'Manifest DR bukan JSON yang valid.');

            return self::FAILURE;
        }

        $signingKey = $this->resolveExternalSigningKey();
        $state = DrRecoveryGate::readState();
        $minSeq = (int) ($state['last_sequence'] ?? 0);

        $check = DrRecoveryGate::verifySignedManifest($manifest, $signingKey, [
            'target_env' => $targetEnv,
            'target_db' => $targetDb,
            'min_sequence' => $minSeq,
            'last_manifest_id' => $state['last_manifest_id'] ?? null,
            'last_manifest_checksum' => $state['last_manifest_checksum'] ?? null,
        ]);

        if (! $check['valid']) {
            $this->recordFailure((string) $check['reason_code'], (string) $check['error']);

            return self::FAILURE;
        }

        if (! $apply) {
            $plan = [
                'action' => 'dry_run',
                'manifest_id' => $manifest['manifest_id'],
                'sequence' => (int) $manifest['sequence'],
                'checksum_sha256' => $check['checksum_sha256'],
                'target_env' => $targetEnv,
                'target_db' => $targetDb,
                'counts' => [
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
                ],
                'gate_remains_locked' => true,
            ];
            $this->line(json_encode($plan, JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $t0 = microtime(true);
        $checkpointPath = $this->resolveCheckpointPath();
        $counts = [
            'users' => 0,
            'tokens_revoked' => 0,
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

            DB::transaction(function () use ($manifest, &$counts, &$s3ObjectsToDelete): void {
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
                foreach ((array) ($manifest['deactivated_employee_ids'] ?? []) as $empId) {
                    [$emp, $usr] = Employee::lockEmployeeAndUser((int) $empId, withTrashedUser: true);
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
                    $cutoff = \Illuminate\Support\Carbon::parse((string) $manifest['token_revocation_cutoff']);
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

                // 2. DriveUnitMemberships
                $unitMemberUserIds = array_values(array_unique(array_map('intval', (array) ($manifest['unit_member_user_ids'] ?? []))));
                if ($unitMemberUserIds !== []) {
                    DB::table('drive_unit_members')->whereIn('user_id', $unitMemberUserIds)->delete();
                    foreach ((array) ($manifest['unit_members'] ?? []) as $m) {
                        DB::table('drive_unit_members')->updateOrInsert(
                            ['drive_unit_id' => (int) $m['drive_unit_id'], 'user_id' => (int) $m['user_id']],
                            ['role' => (string) $m['role'], 'created_at' => now(), 'updated_at' => now()]
                        );
                        $counts['unit_members']++;
                    }
                }
                foreach ((array) ($manifest['unit_member_removals'] ?? []) as $rem) {
                    $counts['unit_members'] += DB::table('drive_unit_members')
                        ->where('user_id', (int) $rem['user_id'])
                        ->where('role', (string) $rem['role'])
                        ->delete();
                }

                // 3. Employees placements & lifecycle
                foreach ((array) ($manifest['employees'] ?? []) as $emp) {
                    [$lockedEmp] = Employee::lockEmployeeAndUser((int) ($emp['id'] ?? 0), withTrashedUser: true);
                    if ($lockedEmp) {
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

                // 4. Shares
                $delShareIds = array_values(array_unique(array_map('intval', (array) ($manifest['deleted_share_ids'] ?? []))));
                if ($delShareIds !== []) {
                    $counts['shares_revoked'] += DB::table('drive_shares')->whereIn('id', $delShareIds)->delete();
                }

                // 5. Folder restrictions & deactivated locations
                $restFolderIds = array_values(array_unique(array_map('intval', (array) ($manifest['restricted_folder_ids'] ?? []))));
                if ($restFolderIds !== []) {
                    $counts['folders_restricted'] += DB::table('drive_folders')->whereIn('id', $restFolderIds)->update(['is_restricted' => true, 'updated_at' => now()]);
                }
                foreach ((array) ($manifest['deactivated_location_ids'] ?? []) as $lid) {
                    $counts['locations_deactivated'] += DB::table('bmn_locations')->where('id', (string) $lid)->update(['is_active' => false, 'updated_at' => now()]);
                    $counts['folders_restricted'] += DB::table('drive_folders')->where('location_id', (string) $lid)->update(['is_restricted' => true, 'updated_at' => now()]);
                }

                // 6. Personal handover folders & files (idempotent upsert + least-privilege pg sequence align)
                $maxInsertedFolderId = 0;
                foreach ((array) ($manifest['handed_over_folders'] ?? []) as $folder) {
                    $fid = (int) $folder['id'];
                    $alreadyExists = DB::table('drive_folders')->where('id', $fid)->exists();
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
                            'created_at' => now(),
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
            });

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
            $this->recordFailure('reconcile_apply_exception', $e->getMessage());

            return self::FAILURE;
        }

        $postCheck = $this->runPostReconcileInvariantCheck();
        if (! $postCheck['clean']) {
            $this->recordFailure('post_reconcile_invariant_failed', json_encode($postCheck, JSON_UNESCAPED_SLASHES) ?: 'invariant failed');

            return self::FAILURE;
        }

        $checkpointData = [
            'manifest_id' => $manifest['manifest_id'],
            'sequence' => (int) $manifest['sequence'],
            'checksum_sha256' => $check['checksum_sha256'],
            'target_env' => $targetEnv,
            'target_db_identity' => $targetDb,
            'applied_counts' => $counts,
            'invariants_clean' => true,
            'operator' => $operator,
            'completed_at' => gmdate('c'),
            'duration_ms' => round((microtime(true) - $t0) * 1000, 2),
        ];
        $cpDir = dirname($checkpointPath);
        if (! is_dir($cpDir)) {
            @mkdir($cpDir, 0775, true);
        }
        file_put_contents($checkpointPath, json_encode($checkpointData, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n", LOCK_EX);

        // Recovery gate TETAP LOCKED hingga operator menjalankan --reopen teraudit!
        DrRecoveryGate::updateRecoveryState([
            'reconcile_status' => 'completed',
            'last_manifest_id' => $manifest['manifest_id'],
            'last_manifest_checksum' => $check['checksum_sha256'],
            'last_sequence' => (int) $manifest['sequence'],
            'checkpoint_path' => $checkpointPath,
            'last_error' => null,
        ], 'RECONCILE_APPLIED', $operator);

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

    private function handleReopen(string $operator, string $targetEnv, string $targetDb): int
    {
        if (trim((string) ($this->option('operator') ?? '')) === ''
            || ! (bool) $this->option('storage-isolated')
            || ! (bool) $this->option('confirm-manual-review')) {
            $this->error('FAIL-CLOSED: --reopen wajib menyertakan --operator, --storage-isolated, dan --confirm-manual-review.');

            return self::FAILURE;
        }

        $state = DrRecoveryGate::readState();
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
            || ($cp['manifest_id'] ?? null) !== ($state['last_manifest_id'] ?? null)
            || ($cp['checksum_sha256'] ?? null) !== ($state['last_manifest_checksum'] ?? null)
            || strcasecmp((string) ($cp['target_env'] ?? ''), $targetEnv) !== 0
            || ($cp['target_db_identity'] ?? null) !== $targetDb
            || empty($cp['invariants_clean'])) {
            $this->error('FAIL-CLOSED: Checkpoint rekonsiliasi DR tidak cocok dengan state/target manifest terpasang.');

            return self::FAILURE;
        }

        $postCheck = $this->runPostReconcileInvariantCheck();
        if (! $postCheck['clean']) {
            $this->error('FAIL-CLOSED: Post-reconcile invariant check gagal: ' . json_encode($postCheck));

            return self::FAILURE;
        }

        $opened = DrRecoveryGate::reopen($operator, true, true, [
            'verified_at' => gmdate('c'),
            'target_env' => $targetEnv,
            'target_db' => $targetDb,
            'checkpoint_path' => $cpPath,
            'invariants' => $postCheck,
        ]);

        $this->line(json_encode([
            'action' => 'reopen',
            'status' => $opened['status'],
            'reopened_by' => $opened['reopened_by'],
            'reopened_at' => $opened['reopened_at'],
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    /**
     * @return array{clean: bool, active_users_with_inactive_employee: int, stale_office_admin_members: int}
     */
    private function runPostReconcileInvariantCheck(): array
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

        return [
            'clean' => $inactiveEmpActiveUsers === 0 && $staleAdmins === 0,
            'active_users_with_inactive_employee' => $inactiveEmpActiveUsers,
            'stale_office_admin_members' => $staleAdmins,
        ];
    }

    private function resolveExternalSigningKey(): string
    {
        $opt = $this->option('signing-key');
        if (is_string($opt) && trim($opt) !== '') {
            return trim($opt);
        }

        $envKey = $_ENV['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY');

        return is_string($envKey) ? trim($envKey) : '';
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

    private function recordFailure(string $code, string $message): void
    {
        DrRecoveryGate::updateRecoveryState([
            'reconcile_status' => 'failed',
            'last_error' => ['code' => $code, 'message' => $message, 'at' => gmdate('c')],
        ], 'RECONCILE_FAILED', (string) ($this->option('operator') ?: 'system'));

        $this->error("FAIL-CLOSED [{$code}]: {$message}");
    }

    private function isDevDatabaseTarget(): bool
    {
        $conn = (string) config('database.default');
        if ($conn !== 'pgsql') {
            return false;
        }
        $port = (int) (config('database.connections.pgsql.port') ?? 0);
        $db = strtolower((string) (config('database.connections.pgsql.database') ?? ''));

        return $port === 5435 || ($db === 'bksda_superapp' && ! app()->environment(['testing', 'e2e']));
    }
}
