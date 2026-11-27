<?php

namespace App\Support\Security;

use App\Models\AuditLog;
use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeHistory;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Pengatur Hak Akses (RBAC) & Privasi BKSDA Drive.
 *
 * Model Organisasi Final (3 Role — IAM Kepegawaian Single Source of Truth):
 *   1. Super Admin (`users.role = 'super_admin'`) — Administrasi global seluruh organisasi.
 *   2. Admin Kantor (IAM `access_modules` memuat `'drive'` + eksplisit `module_roles['drive'] === 'admin'` + tepat 1 binding teknis `drive_unit_members.role = 'office_admin'` pada kantor induk yang layak).
 *   3. User (`user`/`pegawai`) — Akses Drive Saya pribadi, Drive Bersama penempatan aktif, & explicit share (`viewer`/`editor`).
 *
 * Resource Permission (`drive_shares.role` / `drive_unit_members.role`): `owner`, `editor`, `viewer`.
 * TIDAK ADA Manager Resort, Admin Resort, atau delegated administrative role tingkat resort/ruangan.
 */
class DriveAccess
{
    public const ROLE_SUPER_ADMIN = 'super_admin';
    public const ROLE_OFFICE_ADMIN = 'office_admin';
    public const ROLE_USER = 'user';

    public const OFFICIAL_ARCHIVE_MODULES = ['cuti', 'surat_tugas'];
    public const ARCHIVE_FOLDER_SCOPES = ['archive', 'archive_cuti', 'archive_st'];

    private static ?\WeakMap $employeeCache = null;
    private static ?\WeakMap $employeeAnyCache = null;
    private static ?\WeakMap $unitIdsCache = null;
    private static ?\WeakMap $managedUnitIdsCache = null;

    private static ?int $batchUserId = null;
    /** @var array<int, string>|null */
    private static ?array $batchUnitRoles = null;
    /** @var array<int, DriveUnit>|null */
    private static ?array $batchUnits = null;
    /** @var array<int, list<string>>|null */
    private static ?array $batchFolderShares = null;
    /** @var array<int, list<string>>|null */
    private static ?array $batchFileShares = null;
    /** @var array<int, bool>|null */
    private static ?array $batchEmployeeExists = null;
    /** @var array<string, Location>|null */
    private static ?array $batchLocations = null;
    /** @var array<int, Location>|null */
    private static ?array $batchRootLocationsByUnit = null;
    /** @var array<int, DriveFolder>|null */
    private static ?array $batchFoldersById = null;
    /** @var array<string, bool>|null */
    private static ?array $batchTableExists = null;
    /** @var array<int, array<string, mixed>>|null */
    private static ?array $batchFolderStates = null;

    private static function hasTableCached(string $table): bool
    {
        if (self::$batchTableExists !== null) {
            if (! array_key_exists($table, self::$batchTableExists)) {
                self::$batchTableExists[$table] = Schema::hasTable($table);
            }

            return self::$batchTableExists[$table];
        }

        return Schema::hasTable($table);
    }

    public static function clearCache(?User $user = null): void
    {
        if ($user) {
            if (self::$employeeCache !== null) {
                unset(self::$employeeCache[$user]);
            }
            if (self::$employeeAnyCache !== null) {
                unset(self::$employeeAnyCache[$user]);
            }
            if (self::$unitIdsCache !== null) {
                unset(self::$unitIdsCache[$user]);
            }
            if (self::$managedUnitIdsCache !== null) {
                unset(self::$managedUnitIdsCache[$user]);
            }
            if (self::$batchUserId === (int) $user->id) {
                self::resetBatchCache();
            }
        } else {
            self::$employeeCache = new \WeakMap();
            self::$employeeAnyCache = new \WeakMap();
            self::$unitIdsCache = new \WeakMap();
            self::$managedUnitIdsCache = new \WeakMap();
            self::resetBatchCache();
        }
    }

    private static function resetBatchCache(): void
    {
        self::$batchUserId = null;
        self::$batchUnitRoles = null;
        self::$batchUnits = null;
        self::$batchFolderShares = null;
        self::$batchFileShares = null;
        self::$batchEmployeeExists = null;
        self::$batchLocations = null;
        self::$batchRootLocationsByUnit = null;
        self::$batchFoldersById = null;
        self::$batchTableExists = null;
        self::$batchFolderStates = null;
    }

    /**
     * Preload keanggotaan unit, Master Lokasi & internal share user sekali per request listing agar N+1 tetap terkendali.
     */
    public static function withRequestCache(User $user, callable $callback): mixed
    {
        $prev = [
            self::$batchUserId,
            self::$batchUnitRoles,
            self::$batchUnits,
            self::$batchFolderShares,
            self::$batchFileShares,
            self::$batchEmployeeExists,
            self::$batchLocations,
            self::$batchRootLocationsByUnit,
            self::$batchFoldersById,
            self::$batchTableExists,
            self::$batchFolderStates,
        ];

        self::$batchUserId = (int) $user->id;
        self::$batchTableExists = [];
        self::$batchFolderStates = [];
        self::$batchUnits = DriveUnit::all()->keyBy('id')->all();
        self::$batchUnitRoles = DB::table('drive_unit_members')
            ->where('user_id', $user->id)
            ->pluck('role', 'drive_unit_id')
            ->map(fn ($r) => (string) $r)
            ->all();

        $empAny = self::getEmployeeRecordAny($user);
        self::$batchEmployeeExists = [
            (int) $user->id => $empAny !== null,
        ];

        if (self::hasTableCached('bmn_locations')) {
            $locs = Location::query()
                ->select(['id', 'parent_id', 'drive_unit_id', 'location_type', 'is_active', 'is_restricted', 'code'])
                ->get();
            $byId = [];
            $rootByUnit = [];
            foreach ($locs as $loc) {
                $byId[(string) $loc->id] = $loc;
                if ($loc->drive_unit_id && $loc->parent_id === null) {
                    $rootByUnit[(int) $loc->drive_unit_id] = $loc;
                }
            }
            self::$batchLocations = $byId;
            self::$batchRootLocationsByUnit = $rootByUnit;
        }

        self::$batchFoldersById = [];
        if (self::hasTableCached('drive_folders')) {
            self::$batchFoldersById = DriveFolder::withTrashed()
                ->select(['id', 'unit_id', 'location_id', 'user_id', 'parent_id', 'is_restricted', 'is_system_managed', 'folder_scope', 'resor_code', 'room_code', 'deleted_at'])
                ->get()
                ->keyBy('id')
                ->all();
        }

        $userUnitIds = self::getUserUnitIds($user)->all();
        $shares = DriveShare::query()
            ->where('share_type', 'internal')
            ->where(function ($q) use ($user, $userUnitIds) {
                $q->where('user_id', $user->id);
                if (! empty($userUnitIds)) {
                    $q->orWhereIn('unit_id', $userUnitIds);
                }
            })
            ->get(['folder_id', 'file_id', 'role']);

        $folderShares = [];
        $fileShares = [];
        foreach ($shares as $share) {
            $role = (string) $share->role;
            // Resource permission hanya mengenal editor/viewer; tolak 'manager'/'office_admin' legacy.
            if (! in_array($role, ['viewer', 'editor'], true)) {
                continue;
            }
            if ($share->folder_id !== null) {
                $folderShares[(int) $share->folder_id][] = $role;
            }
            if ($share->file_id !== null) {
                $fileShares[(int) $share->file_id][] = $role;
            }
        }
        self::$batchFolderShares = $folderShares;
        self::$batchFileShares = $fileShares;

        try {
            return $callback();
        } finally {
            [
                self::$batchUserId,
                self::$batchUnitRoles,
                self::$batchUnits,
                self::$batchFolderShares,
                self::$batchFileShares,
                self::$batchEmployeeExists,
                self::$batchLocations,
                self::$batchRootLocationsByUnit,
                self::$batchFoldersById,
                self::$batchTableExists,
                self::$batchFolderStates,
            ] = $prev;
        }
    }

    private static function getEmployeeRecordAny(User $user): ?Employee
    {
        if (self::$employeeAnyCache === null) {
            self::$employeeAnyCache = new \WeakMap();
        }
        if (! isset(self::$employeeAnyCache[$user])) {
            $nip = trim((string) $user->username);
            self::$employeeAnyCache[$user] = ($nip !== '' && self::hasTableCached('kpg_employees'))
                ? Employee::withTrashed()->with('location.parent')->where('nip', $nip)->first()
                : null;
        }

        return self::$employeeAnyCache[$user];
    }

    /**
     * Memoize profil pegawai efektif aktif per instance user.
     */
    public static function getEmployee(User $user): ?Employee
    {
        if (self::$employeeCache === null) {
            self::$employeeCache = new \WeakMap();
        }
        if (! isset(self::$employeeCache[$user])) {
            $emp = self::getEmployeeRecordAny($user);
            self::$employeeCache[$user] = ($emp && ! $emp->trashed() && $emp->isEffectiveActive())
                ? $emp
                : null;
        }

        return self::$employeeCache[$user];
    }

    /**
     * Verifikasi fail-closed bahwa akun IAM dan status pegawai (jika terhubung NIP) sama-sama efektif aktif.
     */
    public static function isEffectiveActiveUser(?User $user): bool
    {
        if (! $user || ! $user->is_active || $user->deleted_at !== null) {
            return false;
        }
        $emp = self::getEmployeeRecordAny($user);
        if ($emp !== null && ($emp->trashed() || ! $emp->isEffectiveActive())) {
            return false;
        }

        return true;
    }

    /**
     * Hanya Super Admin eksplisit & aktif yang berwenang melakukan administrasi global.
     */
    public static function isGlobalDriveAdmin(User $user): bool
    {
        return self::isEffectiveActiveUser($user) && $user->role === self::ROLE_SUPER_ADMIN;
    }

    /**
     * @deprecated Gunakan isGlobalDriveAdmin() atau canAdministerUnit().
     *             Tidak ada lagi fallback `empty($moduleRoles)` atau `module_roles['drive'] === 'admin'` sebagai global admin.
     */
    public static function isDriveAdmin(User $user): bool
    {
        return self::isGlobalDriveAdmin($user);
    }

    /**
     * IAM Single Source of Truth check: Admin Kantor Drive WAJIB eksplisit memiliki
     * `'drive'` pada `access_modules` DAN `module_roles['drive'] === 'admin'` pada akun & pegawai aktif.
     * Menolak keras fallback global `users.role === 'admin'`, `module_roles` kosong/null, maupun admin modul lain.
     */
    public static function hasExplicitIamDriveAdminGrant(User $user): bool
    {
        if (! self::isEffectiveActiveUser($user) || $user->role === self::ROLE_SUPER_ADMIN) {
            return false;
        }

        $modules = is_array($user->access_modules) ? $user->access_modules : [];
        if (! in_array('drive', $modules, true)) {
            return false;
        }

        $moduleRoles = is_array($user->module_roles) ? $user->module_roles : null;

        return $moduleRoles !== null && (($moduleRoles['drive'] ?? null) === 'admin');
    }

    /**
     * Tentukan kelayakan & scope unit kantor tunggal pegawai berdasarkan Master Lokasi secara dinamis.
     *
     * @return array{
     *     eligible: bool,
     *     eligible_unit_id: ?int,
     *     eligible_unit_name: ?string,
     *     eligible_unit_slug: ?string,
     *     ineligible_reason: ?string
     * }
     */
    public static function resolveEligibleOfficeAdminScope(Employee $employee): array
    {
        $fail = static fn (string $reason): array => [
            'eligible' => false,
            'eligible_unit_id' => null,
            'eligible_unit_name' => null,
            'eligible_unit_slug' => null,
            'ineligible_reason' => $reason,
        ];

        if ($employee->trashed() || ! $employee->isEffectiveActive()) {
            return $fail('employee_inactive');
        }

        $units = self::cachedUnits();

        if ($employee->location_id) {
            $loc = self::findLocation((string) $employee->location_id) ?: $employee->location;
            if (! $loc) {
                return $fail('no_office_location_mapping');
            }
            if ($loc->location_type === Location::TYPE_RESOR) {
                return $fail('resort_placement_not_eligible');
            }

            $parentLoc = $loc->parent_id ? self::findLocation((string) $loc->parent_id) : null;
            $unitId = $loc->drive_unit_id
                ? (int) $loc->drive_unit_id
                : ($parentLoc?->drive_unit_id ? (int) $parentLoc->drive_unit_id : null);

            if (! $unitId) {
                return $fail('no_office_location_mapping');
            }

            $unit = $units->firstWhere('id', $unitId);
            if (! $unit) {
                return $fail('no_office_location_mapping');
            }

            if (self::isLocationHierarchyInactive((string) $loc->id, $unitId)) {
                return $fail('location_inactive');
            }

            return [
                'eligible' => true,
                'eligible_unit_id' => (int) $unit->id,
                'eligible_unit_name' => (string) $unit->name,
                'eligible_unit_slug' => (string) $unit->slug,
                'ineligible_reason' => null,
            ];
        }

        // Legacy fallback saat employee belum punya location_id namun punya string satuan_kerja tanpa resor
        if (Location::extractResorCode($employee->resor) !== null) {
            return $fail('resort_placement_not_eligible');
        }

        $empSlug = self::resolveEmployeeUnitSlug($employee);
        $unit = $empSlug !== null
            ? $units->first(fn ($u) => strtolower((string) $u->slug) === $empSlug)
            : null;
        if (! $unit) {
            return $fail('no_office_location_mapping');
        }

        if (self::isUnitRootLocationInactive((int) $unit->id)) {
            return $fail('location_inactive');
        }

        return [
            'eligible' => true,
            'eligible_unit_id' => (int) $unit->id,
            'eligible_unit_name' => (string) $unit->name,
            'eligible_unit_slug' => (string) $unit->slug,
            'ineligible_reason' => null,
        ];
    }

    public static function ineligibleOfficeAdminMessage(?string $reason): string
    {
        return match ($reason) {
            'employee_inactive' => 'Pegawai berstatus nonaktif atau telah melewati TMT sehingga tidak dapat ditunjuk sebagai Admin Kantor BKSDA Drive.',
            'resort_placement_not_eligible' => 'Pegawai dengan penempatan pada Resor tidak memiliki peran Admin Kantor BKSDA Drive. Hanya staf kantor/ruangan induk aktif yang layak ditunjuk.',
            'location_inactive' => 'Lokasi atau unit kantor induk pegawai sedang dinonaktifkan pada Master Lokasi.',
            default => 'Pegawai belum memiliki penempatan kantor induk yang valid pada Master Lokasi untuk ruang lingkup Admin Kantor BKSDA Drive.',
        };
    }

    /**
     * Ringkasan status konsistensi IAM vs scope teknis `drive_unit_members` untuk read-only UI/API Kepegawaian & Audit.
     *
     * @return array<string, mixed>
     */
    public static function inspectIamDriveAdminState(?User $user, Employee $employee): array
    {
        $scope = self::resolveEligibleOfficeAdminScope($employee);
        $isSuperAdmin = $user && $user->role === self::ROLE_SUPER_ADMIN;
        $isIamGrant = $user ? self::hasExplicitIamDriveAdminGrant($user) : false;

        $assignedRows = collect();
        if ($user && self::hasTableCached('drive_unit_members') && self::hasTableCached('drive_units')) {
            $assignedRows = DB::table('drive_unit_members as m')
                ->join('drive_units as du', 'du.id', '=', 'm.drive_unit_id')
                ->where('m.user_id', $user->id)
                ->where('m.role', self::ROLE_OFFICE_ADMIN)
                ->orderBy('m.drive_unit_id')
                ->get(['m.drive_unit_id', 'du.name', 'du.slug']);
        }

        $assignedIds = $assignedRows->pluck('drive_unit_id')->map(fn ($id) => (int) $id)->unique()->values()->all();
        $singleRow = $assignedRows->count() === 1 ? $assignedRows->first() : null;
        $isEffectiveOfficeAdmin = $user ? self::isOfficeAdministrator($user) : false;

        $consistent = $isSuperAdmin
            ? count($assignedIds) === 0
            : ($isIamGrant
                ? (count($assignedIds) === 1 && $scope['eligible'] && $assignedIds[0] === (int) $scope['eligible_unit_id'] && $isEffectiveOfficeAdmin)
                : count($assignedIds) === 0);

        return [
            'eligible' => $scope['eligible'],
            'eligible_unit_id' => $scope['eligible_unit_id'],
            'eligible_unit_name' => $scope['eligible_unit_name'],
            'eligible_unit_slug' => $scope['eligible_unit_slug'],
            'ineligible_reason' => $scope['ineligible_reason'],
            'ineligible_message' => $scope['eligible'] ? null : self::ineligibleOfficeAdminMessage($scope['ineligible_reason']),
            'is_iam_drive_admin' => $isIamGrant,
            'is_effective_office_admin' => $isEffectiveOfficeAdmin,
            'assigned_unit_id' => $singleRow ? (int) $singleRow->drive_unit_id : null,
            'assigned_unit_name' => $singleRow ? (string) $singleRow->name : null,
            'assigned_unit_ids' => $assignedIds,
            'consistent' => $consistent,
            'managed_via' => 'iam_kepegawaian',
        ];
    }

    /**
     * Periksa apakah akun layak menjadi Admin Kantor pada unit tertentu berdasarkan penempatan Master Lokasi.
     * Menolak jika pegawai tidak aktif, berada di kantor lain, atau ditempatkan pada resor.
     */
    public static function isEligibleOfficeAdminForUnit(User $user, int $unitId): bool
    {
        if (! self::isEffectiveActiveUser($user) || $user->role === self::ROLE_SUPER_ADMIN) {
            return false;
        }

        $emp = self::getEmployee($user);
        if (! $emp) {
            return false;
        }

        $scope = self::resolveEligibleOfficeAdminScope($emp);

        return $scope['eligible'] && (int) $scope['eligible_unit_id'] === $unitId;
    }

    /**
     * Daftar ID DriveUnit tempat user memegang penugasan Admin Kantor yang sah secara fail-closed:
     * wajib memiliki grant eksplisit IAM (`module_roles['drive'] === 'admin'`) DAN tepat 1 binding teknis `office_admin` yang layak.
     *
     * @return list<int>
     */
    public static function managedUnitIds(User $user): array
    {
        if (! self::isEffectiveActiveUser($user)) {
            return [];
        }

        if (self::isGlobalDriveAdmin($user)) {
            $units = (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                ? array_keys(self::$batchUnits)
                : DriveUnit::orderBy('id')->pluck('id')->all();

            $ids = array_values(array_map('intval', $units));
            sort($ids);

            return $ids;
        }

        if (self::$managedUnitIdsCache === null) {
            self::$managedUnitIdsCache = new \WeakMap();
        }
        if (isset(self::$managedUnitIdsCache[$user])) {
            return self::$managedUnitIdsCache[$user];
        }

        if (! self::hasExplicitIamDriveAdminGrant($user)) {
            self::$managedUnitIdsCache[$user] = [];

            return [];
        }

        if (self::$batchUserId === (int) $user->id && self::$batchUnitRoles !== null) {
            $candidateIds = [];
            foreach (self::$batchUnitRoles as $uId => $role) {
                if ($role === self::ROLE_OFFICE_ADMIN) {
                    $candidateIds[] = (int) $uId;
                }
            }
        } elseif (self::hasTableCached('drive_unit_members')) {
            $candidateIds = DB::table('drive_unit_members')
                ->where('user_id', $user->id)
                ->where('role', self::ROLE_OFFICE_ADMIN)
                ->pluck('drive_unit_id')
                ->map(fn ($id) => (int) $id)
                ->all();
        } else {
            $candidateIds = [];
        }

        $candidateIds = array_values(array_unique($candidateIds));

        // Fail-closed: Admin Kantor WAJIB memiliki tepat 1 scope kantor induk (0 atau >1 unit ditolak).
        if (count($candidateIds) !== 1) {
            self::$managedUnitIdsCache[$user] = [];

            return [];
        }

        $singleUnitId = $candidateIds[0];
        $eligible = self::isEligibleOfficeAdminForUnit($user, $singleUnitId) ? [$singleUnitId] : [];
        self::$managedUnitIdsCache[$user] = $eligible;

        return $eligible;
    }

    public static function isOfficeAdministrator(User $user, ?int $unitId = null): bool
    {
        if (self::isGlobalDriveAdmin($user)) {
            return false;
        }
        $managed = self::managedUnitIds($user);
        if ($unitId === null) {
            return $managed !== [];
        }

        return in_array($unitId, $managed, true);
    }

    public static function canAdministerUnit(User $user, int $unitId): bool
    {
        return self::isGlobalDriveAdmin($user) || self::isOfficeAdministrator($user, $unitId);
    }

    public static function organizationRole(User $user): string
    {
        if (self::isGlobalDriveAdmin($user)) {
            return self::ROLE_SUPER_ADMIN;
        }
        if (self::isOfficeAdministrator($user)) {
            return self::ROLE_OFFICE_ADMIN;
        }

        return self::ROLE_USER;
    }

    /**
     * @return array<string, mixed>
     */
    public static function capabilitiesFor(User $user, ?DriveUnit $unit = null): array
    {
        $isGlobal = self::isGlobalDriveAdmin($user);
        $managed = self::managedUnitIds($user);
        $inManagedUnit = $unit ? in_array((int) $unit->id, $managed, true) : ($managed !== []);
        $canAdminScope = $isGlobal || $inManagedUnit;

        return [
            'organization_role' => self::organizationRole($user),
            'managed_unit_ids' => $managed,
            'can_assign_office_admin' => false,
            'can_view_office_admins' => $isGlobal,
            'office_admin_managed_via' => 'iam_kepegawaian',
            'can_manage_unit' => $canAdminScope,
            'can_manage_permissions' => $canAdminScope,
            'can_manage_sharing' => $canAdminScope,
            'can_manage_quota' => $isGlobal,
            'can_view_office_quota' => $isGlobal || $inManagedUnit,
            'can_view_audit' => $canAdminScope,
            'can_handover' => $isGlobal || $managed !== [],
            'can_publish_public_link' => $canAdminScope,
            'can_manage_archive' => $isGlobal,
        ];
    }

    public static function canManageOfficeQuota(User $user, int $unitId): bool
    {
        return self::isGlobalDriveAdmin($user);
    }

    public static function canViewOfficeQuota(User $user, ?int $unitId = null): bool
    {
        if (self::isGlobalDriveAdmin($user)) {
            return true;
        }

        return $unitId !== null
            ? self::isOfficeAdministrator($user, $unitId)
            : self::managedUnitIds($user) !== [];
    }

    /**
     * SSoT perhitungan kuota unit (`[$usedBytes, $reservedBytes, $quotaBytes]`).
     *
     * @return array{0: int, 1: int, 2: int}
     */
    public static function resolveUnitQuotaState(int $unitId, bool $lockForUpdate = false, ?string $excludeUploadId = null): array
    {
        $unitQuery = DriveUnit::where('id', $unitId);
        if ($lockForUpdate) {
            $unitQuery->lockForUpdate();
        }
        $unit = $unitQuery->first();
        if (! $unit) {
            return [0, 0, -1];
        }

        $used = (int) DriveFile::withTrashed()
            ->where('unit_id', $unitId)
            ->sum('size_bytes');

        $reservedQuery = DriveUpload::where('unit_id', $unitId)
            ->whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '>', now());
        if ($excludeUploadId !== null && $excludeUploadId !== '') {
            $reservedQuery->where('id', '!=', $excludeUploadId);
        }
        $reserved = (int) $reservedQuery->sum('total_size_bytes');

        return [$used, $reserved, (int) $unit->storage_quota_bytes];
    }

    /**
     * Matriks otorisasi endpoint riwayat revisi arsip resmi berbasis kerahasiaan modul sumber.
     *
     * @return array{authorized: bool, is_global: bool, cuti_scope: 'global'|'none', st_scope: 'global'|'office'|'none', managed_unit_ids: list<int>, allowed_modules: list<string>}
     */
    public static function archiveHistoryAccessFor(User $user): array
    {
        if (! self::isEffectiveActiveUser($user)) {
            return [
                'authorized' => false,
                'is_global' => false,
                'cuti_scope' => 'none',
                'st_scope' => 'none',
                'managed_unit_ids' => [],
                'allowed_modules' => [],
            ];
        }

        $isGlobal = self::isGlobalDriveAdmin($user);
        $managedUnitIds = $isGlobal ? [] : self::managedUnitIds($user);
        $canCutiGlobal = $isGlobal || ($user->isAdminFor('kepegawaian') && $user->hasPermission('kepegawaian.view'));
        $canStGlobal = $isGlobal || ($user->isAdminFor('surat_tugas') && $user->hasPermission('surat_tugas.view'));
        $canStOffice = ! $canStGlobal && $managedUnitIds !== [];

        $allowedModules = [];
        if ($canCutiGlobal) {
            $allowedModules[] = 'cuti';
        }
        if ($canStGlobal || $canStOffice) {
            $allowedModules[] = 'surat_tugas';
        }

        return [
            'authorized' => $allowedModules !== [],
            'is_global' => $isGlobal,
            'cuti_scope' => $canCutiGlobal ? 'global' : 'none',
            'st_scope' => $canStGlobal ? 'global' : ($canStOffice ? 'office' : 'none'),
            'managed_unit_ids' => $managedUnitIds,
            'allowed_modules' => $allowedModules,
        ];
    }

    public static function unitRole(User $user, DriveUnit $unit): ?string
    {
        if (! self::isEffectiveActiveUser($user)) {
            return null;
        }

        if (self::isGlobalDriveAdmin($user)) {
            return self::ROLE_SUPER_ADMIN;
        }

        $explicitRole = null;
        if (self::$batchUserId === (int) $user->id && self::$batchUnitRoles !== null) {
            $explicitRole = self::$batchUnitRoles[(int) $unit->id] ?? null;
        } else {
            $member = $unit->members()->where('user_id', $user->id)->first();
            $explicitRole = $member?->pivot?->role ? (string) $member->pivot->role : null;
        }

        $unitInactive = self::isUnitRootLocationInactive((int) $unit->id);

        if ($explicitRole === self::ROLE_OFFICE_ADMIN && self::isOfficeAdministrator($user, (int) $unit->id)) {
            return self::ROLE_OFFICE_ADMIN;
        }

        if (! $unitInactive && in_array($explicitRole, ['editor', 'viewer'], true)) {
            return $explicitRole;
        }

        // Legacy `manager` NEVER grants administrative privileges; downgrade safely to `editor` if active & valid.
        if (! $unitInactive && $explicitRole === 'manager') {
            return 'editor';
        }

        if (self::hasActiveStandardPlacementInUnit($user, $unit)) {
            return 'editor';
        }

        return null;
    }

    public static function hasActiveStandardPlacementInUnit(User $user, DriveUnit $unit): bool
    {
        if (! self::isEffectiveActiveUser($user) || self::isUnitRootLocationInactive((int) $unit->id)) {
            return false;
        }

        $employee = self::getEmployee($user);
        if (! $employee || self::isEmployeePlacementLocationInactive($employee)) {
            return false;
        }

        $empUnitId = self::resolveEmployeeDriveUnitId($employee);
        if ($empUnitId && (int) $empUnitId === (int) $unit->id) {
            return true;
        }

        $empSlug = self::resolveEmployeeUnitSlug($employee);

        return $empSlug !== null && strtolower((string) $unit->slug) === $empSlug;
    }

    public static function canRead(User $user, DriveUnit $unit): bool
    {
        if (self::isUnitRootLocationInactive((int) $unit->id)) {
            return self::canAdministerUnit($user, (int) $unit->id);
        }

        return self::unitRole($user, $unit) !== null;
    }

    public static function canWrite(User $user, DriveUnit $unit): bool
    {
        if (self::isUnitRootLocationInactive((int) $unit->id)) {
            return false;
        }

        $role = self::unitRole($user, $unit);

        return in_array($role, [self::ROLE_SUPER_ADMIN, self::ROLE_OFFICE_ADMIN, 'editor'], true);
    }

    public static function canManage(User $user, DriveUnit $unit): bool
    {
        return self::canAdministerUnit($user, (int) $unit->id);
    }

    /**
     * Memoize ID unit kerja yang dapat diakses pengguna.
     */
    public static function getUserUnitIds(User $user): \Illuminate\Support\Collection
    {
        if (self::$unitIdsCache === null) {
            self::$unitIdsCache = new \WeakMap();
        }
        if (! isset(self::$unitIdsCache[$user])) {
            $units = (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                ? collect(self::$batchUnits)
                : DriveUnit::all();
            self::$unitIdsCache[$user] = $units->filter(fn ($u) => self::unitRole($user, $u) !== null)->pluck('id');
        }

        return self::$unitIdsCache[$user];
    }

    public static function canReadFolder(User $user, DriveFolder $folder): bool
    {
        return self::checkFolderAccess($user, $folder, write: false);
    }

    public static function canWriteFolder(User $user, DriveFolder $folder): bool
    {
        return self::checkFolderAccess($user, $folder, write: true);
    }

    private static function findLocation(?string $locationId): ?Location
    {
        if ($locationId === null || $locationId === '') {
            return null;
        }
        if (self::$batchLocations !== null) {
            return self::$batchLocations[$locationId] ?? null;
        }
        if (! self::hasTableCached('bmn_locations')) {
            return null;
        }

        return Location::select(['id', 'parent_id', 'drive_unit_id', 'location_type', 'is_active', 'is_restricted', 'code'])->find($locationId);
    }

    private static function findFolderCached(int $folderId): ?DriveFolder
    {
        if (self::$batchFoldersById !== null) {
            return self::$batchFoldersById[$folderId] ?? null;
        }

        return DriveFolder::withTrashed()
            ->select(['id', 'unit_id', 'location_id', 'user_id', 'parent_id', 'is_restricted', 'is_system_managed', 'folder_scope', 'resor_code', 'room_code', 'deleted_at'])
            ->find($folderId);
    }

    /**
     * @return \Illuminate\Support\Collection<int, DriveUnit>
     */
    public static function cachedUnits(): \Illuminate\Support\Collection
    {
        if (self::$batchUnits !== null) {
            return collect(self::$batchUnits)->values();
        }

        return DriveUnit::all();
    }

    public static function isUnitRootLocationInactive(int $unitId): bool
    {
        $rootLoc = null;
        if (self::$batchRootLocationsByUnit !== null) {
            $rootLoc = self::$batchRootLocationsByUnit[$unitId] ?? null;
        } else {
            if (! self::hasTableCached('bmn_locations')) {
                return false;
            }
            $rootLoc = Location::where('drive_unit_id', $unitId)
                ->whereNull('parent_id')
                ->select(['id', 'is_active'])
                ->first();
        }

        return $rootLoc !== null && ! $rootLoc->is_active;
    }

    private static function isEmployeePlacementLocationInactive(Employee $employee): bool
    {
        if (! $employee->location_id) {
            return false;
        }

        return self::isLocationHierarchyInactive((string) $employee->location_id);
    }

    public static function isLocationHierarchyInactive(?string $locationId, ?int $unitId = null): bool
    {
        if ($unitId !== null && self::isUnitRootLocationInactive($unitId)) {
            return true;
        }
        if ($locationId === null || $locationId === '') {
            return false;
        }

        $currId = $locationId;
        $visited = [];
        while ($currId !== null && $currId !== '' && ! isset($visited[$currId])) {
            $visited[$currId] = true;
            $loc = self::findLocation($currId);
            if (! $loc) {
                break;
            }
            if (! $loc->is_active) {
                return true;
            }
            $currId = $loc->parent_id ? (string) $loc->parent_id : null;
        }

        return false;
    }

    /**
     * Telusuri rantai ancestor folder sekali untuk mengevaluasi restriksi, status lokasi nonaktif, dan arsip system-managed.
     *
     * @return array{restricted: bool, inactive: bool, archive_scope: ?string, system_managed: bool, trashed: bool, location_id: ?string, resor_code: ?string, room_code: ?string}
     */
    public static function resolveFolderHierarchyState(DriveFolder $folder): array
    {
        $folderId = (int) $folder->id;
        if (self::$batchFolderStates !== null && isset(self::$batchFolderStates[$folderId])) {
            return self::$batchFolderStates[$folderId];
        }

        $restricted = (bool) $folder->is_restricted;
        $systemManaged = (bool) ($folder->is_system_managed ?? false);
        $archiveScope = in_array((string) $folder->folder_scope, self::ARCHIVE_FOLDER_SCOPES, true)
            ? (string) $folder->folder_scope
            : null;
        $trashed = $folder->trashed();
        $locationId = $folder->location_id ? (string) $folder->location_id : null;
        $resorCode = $folder->resor_code ? (string) $folder->resor_code : null;
        $roomCode = $folder->room_code ? (string) $folder->room_code : null;
        $unitId = $folder->unit_id ? (int) $folder->unit_id : null;
        $inactive = $unitId !== null && self::isUnitRootLocationInactive($unitId);

        if ($locationId !== null && self::isLocationHierarchyInactive($locationId)) {
            $inactive = true;
        }

        $currParentId = $folder->parent_id ? (int) $folder->parent_id : null;
        $visited = [(int) $folder->id => true];
        while ($currParentId !== null && ! isset($visited[$currParentId])) {
            $visited[$currParentId] = true;
            $anc = self::findFolderCached($currParentId);
            if (! $anc) {
                break;
            }
            if ($anc->trashed()) {
                $trashed = true;
            }
            if ($anc->is_restricted) {
                $restricted = true;
            }
            if ($anc->is_system_managed) {
                $systemManaged = true;
            }
            if ($archiveScope === null && in_array((string) $anc->folder_scope, self::ARCHIVE_FOLDER_SCOPES, true)) {
                $archiveScope = (string) $anc->folder_scope;
            }
            if ($locationId === null && $anc->location_id) {
                $locationId = (string) $anc->location_id;
            }
            if ($resorCode === null && $anc->resor_code) {
                $resorCode = (string) $anc->resor_code;
            }
            if ($roomCode === null && $anc->room_code) {
                $roomCode = (string) $anc->room_code;
            }
            if ($anc->location_id && self::isLocationHierarchyInactive((string) $anc->location_id)) {
                $inactive = true;
            }
            $currParentId = $anc->parent_id ? (int) $anc->parent_id : null;
        }

        $state = [
            'restricted' => $restricted,
            'inactive' => $inactive,
            'archive_scope' => $archiveScope,
            'system_managed' => $systemManaged,
            'trashed' => $trashed,
            'location_id' => $locationId,
            'resor_code' => $resorCode,
            'room_code' => $roomCode,
        ];
        if (self::$batchFolderStates !== null && $folderId > 0) {
            self::$batchFolderStates[$folderId] = $state;
        }

        return $state;
    }

    public static function isHistoricalArchive(DriveFile $file): bool
    {
        return $file->is_current_archive === false;
    }

    public static function isProtectedOfficialArchive(DriveFile|DriveFolder $item): bool
    {
        if ($item instanceof DriveFolder) {
            return (bool) ($item->is_system_managed ?? false)
                || in_array((string) $item->folder_scope, self::ARCHIVE_FOLDER_SCOPES, true);
        }

        return (bool) ($item->is_locked_archive ?? false)
            || in_array((string) $item->source_module, self::OFFICIAL_ARCHIVE_MODULES, true);
    }

    public static function folderTreeContainsProtectedArchive(int $folderId): bool
    {
        $folder = self::findFolderCached($folderId);
        if ($folder && self::isProtectedOfficialArchive($folder)) {
            return true;
        }
        $allIds = array_merge([$folderId], DriveFolder::collectDescendantIds($folderId, withTrashed: true));
        if (DriveFolder::withTrashed()->whereIn('id', $allIds)->where(function ($q): void {
            $q->where('is_system_managed', true)->orWhereIn('folder_scope', self::ARCHIVE_FOLDER_SCOPES);
        })->exists()) {
            return true;
        }

        return DriveFile::withTrashed()
            ->whereIn('folder_id', $allIds)
            ->where(function ($q): void {
                $q->where('is_locked_archive', true)
                    ->orWhereIn('source_module', self::OFFICIAL_ARCHIVE_MODULES);
            })
            ->exists();
    }

    private static function checkFolderAccess(User $user, DriveFolder $folder, bool $write): bool
    {
        if (! self::isEffectiveActiveUser($user)) {
            return false;
        }

        $state = self::resolveFolderHierarchyState($folder);

        // Arsip Kedinasan / folder system-managed tidak pernah dapat ditulis/ubah/hapus melalui API Drive biasa.
        if (self::isProtectedOfficialArchive($folder) || $state['system_managed'] || $state['archive_scope'] !== null) {
            if ($write) {
                return false;
            }
            if (self::isGlobalDriveAdmin($user)) {
                return true;
            }
            $scope = $state['archive_scope'];
            $unitId = $folder->unit_id ? (int) $folder->unit_id : null;
            if ($scope === 'archive_cuti') {
                if ($user->isAdminFor('kepegawaian') && $user->hasPermission('kepegawaian.view')) {
                    return true;
                }
                if ($unitId === null) {
                    return false;
                }

                // Izinkan pegawai yang memiliki minimal 1 arsip cuti pada unit ini membuka folder navigasi
                return self::userHasReadableCutiInUnit($user, $unitId);
            }
            if ($unitId !== null && self::canAdministerUnit($user, $unitId)) {
                return true;
            }
            if ($scope === 'archive_st') {
                return $unitId !== null && self::userHasReadableSuratTugasInUnit($user, $unitId);
            }

            // Root `Arsip Kedinasan`: terbuka untuk pembacaan navigasi anggota aktif unit atau pemilik arsip
            return $unitId !== null && (self::userHasReadableCutiInUnit($user, $unitId) || self::userHasReadableSuratTugasInUnit($user, $unitId));
        }

        // Privasi Mutlak Drive Saya (unit_id IS NULL):
        // Super Admin dan Admin Kantor TIDAK mendapat bypass otomatis terhadap Drive Saya pegawai aktif.
        if ($folder->unit_id === null) {
            if ((int) $folder->user_id === (int) $user->id) {
                return true;
            }

            return self::hasInternalFolderShareWithAncestors($user, $folder, $write);
        }

        $unitId = (int) $folder->unit_id;

        // Kebijakan Lokasi Nonaktif:
        // - Operasi tulis dibekukan mutlak (termasuk untuk Admin Kantor & Super Admin) kecuali prosedur evakuasi khusus.
        // - Baca historis hanya diizinkan bagi Admin Kantor terkait & Super Admin; User biasa ditolak.
        if ($state['inactive']) {
            if ($write) {
                return false;
            }

            return self::canAdministerUnit($user, $unitId);
        }

        if (self::canAdministerUnit($user, $unitId)) {
            return true;
        }

        if (self::canUseCreatorOwnershipBypass($user, (int) $folder->user_id, $unitId, $folder, null, $state)) {
            return true;
        }

        if ($state['restricted']) {
            if (self::hasInternalFolderShareWithAncestors($user, $folder, $write)) {
                return true;
            }

            $employee = self::getEmployee($user);
            if (! $employee || self::isEmployeePlacementLocationInactive($employee)) {
                return false;
            }

            $empUnitId = self::resolveEmployeeDriveUnitId($employee);
            if ($empUnitId !== null && $empUnitId !== $unitId) {
                return false;
            }

            if ($state['location_id'] && $employee->location_id) {
                return (string) $employee->location_id === (string) $state['location_id'];
            }

            if ($state['resor_code']) {
                $empResorCode = Location::extractResorCode($employee->resor) ?? trim((string) $employee->resor);

                return $empResorCode !== '' && strcasecmp($empResorCode, (string) $state['resor_code']) === 0;
            }

            if ($state['room_code']) {
                $empRoomCode = $employee->location?->code;

                return $empRoomCode !== null && strcasecmp((string) $empRoomCode, (string) $state['room_code']) === 0;
            }

            return false;
        }

        $unit = $folder->unit ?? (
            (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                ? (self::$batchUnits[$unitId] ?? null)
                : DriveUnit::find($unitId)
        );
        if ($unit && ($write ? self::canWrite($user, $unit) : self::canRead($user, $unit))) {
            return true;
        }

        return self::hasInternalFolderShareWithAncestors($user, $folder, $write);
    }

    private static function hasInternalFolderShare(User $user, DriveFolder $folder, bool $write): bool
    {
        if (self::$batchUserId === (int) $user->id && self::$batchFolderShares !== null) {
            $roles = self::$batchFolderShares[(int) $folder->id] ?? [];

            return $write
                ? in_array('editor', $roles, true)
                : ! empty(array_intersect($roles, ['editor', 'viewer']));
        }

        $userUnitIds = self::getUserUnitIds($user);

        return DriveShare::where('folder_id', $folder->id)
            ->where('share_type', 'internal')
            ->when($write, fn ($q) => $q->where('role', 'editor'), fn ($q) => $q->whereIn('role', ['editor', 'viewer']))
            ->where(function ($q) use ($user, $userUnitIds) {
                $q->where('user_id', $user->id);
                if ($userUnitIds->isNotEmpty()) {
                    $q->orWhereIn('unit_id', $userUnitIds);
                }
            })
            ->exists();
    }

    private static function hasInternalFolderShareWithAncestors(User $user, DriveFolder $folder, bool $write): bool
    {
        $curr = $folder;
        $visited = [];
        while ($curr && ! isset($visited[(int) $curr->id])) {
            $visited[(int) $curr->id] = true;
            if (self::hasInternalFolderShare($user, $curr, $write)) {
                return true;
            }
            if ((int) $curr->id !== (int) $folder->id && $curr->unit_id === null && (int) $curr->user_id === (int) $user->id) {
                return true;
            }
            $curr = $curr->parent_id ? self::findFolderCached((int) $curr->parent_id) : null;
        }

        return false;
    }

    private static function userHasReadableCutiInUnit(User $user, int $unitId): bool
    {
        $emp = self::getEmployee($user);
        if (! $emp || ! self::hasTableCached('kpg_employee_leave_requests')) {
            return false;
        }

        return DriveFile::query()
            ->where('unit_id', $unitId)
            ->where('source_module', 'cuti')
            ->whereNull('deleted_at')
            ->get(['id', 'source_id'])
            ->contains(function (DriveFile $f) use ($emp): bool {
                $leave = EmployeeLeaveRequest::withTrashed()->select(['id', 'employee_id'])->find($f->source_id);

                return $leave && (int) $leave->employee_id === (int) $emp->id;
            });
    }

    private static function userHasReadableSuratTugasInUnit(User $user, int $unitId): bool
    {
        return DriveFile::query()
            ->where('unit_id', $unitId)
            ->where('source_module', 'surat_tugas')
            ->whereNull('deleted_at')
            ->get(['id', 'source_id', 'unit_id', 'archive_owner_office_id', 'is_locked_archive', 'source_module', 'user_id', 'folder_id'])
            ->contains(fn (DriveFile $f): bool => self::canReadOfficialArchiveFile($user, $f));
    }

    private static function canReadOfficialArchiveFile(User $user, DriveFile $file): bool
    {
        if (self::isGlobalDriveAdmin($user)) {
            return true;
        }

        if ($file->source_module === 'cuti') {
            if ($user->isAdminFor('kepegawaian') && $user->hasPermission('kepegawaian.view')) {
                return true;
            }
            $emp = self::getEmployee($user);
            if ($emp && $file->source_id && self::hasTableCached('kpg_employee_leave_requests')) {
                $leave = EmployeeLeaveRequest::withTrashed()->select(['id', 'employee_id'])->find($file->source_id);
                if ($leave && (int) $leave->employee_id === (int) $emp->id) {
                    return true;
                }
            }

            // Admin Kantor tanpa kewenangan Kepegawaian TIDAK otomatis membaca dokumen Cuti pegawai.
            return false;
        }

        if ($file->source_module === 'surat_tugas') {
            $officeId = $file->archive_owner_office_id ?: $file->unit_id;
            if ($officeId && self::isOfficeAdministrator($user, (int) $officeId)) {
                return true;
            }
            if ($user->isAdminFor('surat_tugas') && $user->hasPermission('surat_tugas.view')) {
                return true;
            }
            if ($file->source_id && self::hasTableCached('st_assignment_letters')) {
                $letter = AssignmentLetter::withTrashed()->with('employees:id,nip')->find($file->source_id);
                if ($letter) {
                    if ((int) $letter->created_by === (int) $user->id || (int) $letter->approved_by === (int) $user->id) {
                        return true;
                    }
                    $nip = trim((string) $user->username);
                    if ($nip !== '' && $letter->employees->contains(fn ($e) => strcasecmp(trim((string) $e->nip), $nip) === 0)) {
                        return true;
                    }
                }
            }

            return false;
        }

        $officeId = $file->archive_owner_office_id ?: $file->unit_id;

        return $officeId !== null && self::canAdministerUnit($user, (int) $officeId);
    }

    public static function canReadFile(User $user, DriveFile $file): bool
    {
        return self::checkFileAccess($user, $file, write: false);
    }

    public static function canWriteFile(User $user, DriveFile $file): bool
    {
        return self::checkFileAccess($user, $file, write: true);
    }

    private static function checkFileAccess(User $user, DriveFile $file, bool $write): bool
    {
        if (! self::isEffectiveActiveUser($user)) {
            return false;
        }

        if ($write && self::isHistoricalArchive($file)) {
            return false;
        }

        // Arsip resmi dinas terkunci mutlak terhadap penulisan/perubahan/hapus melalui Drive API biasa.
        if (self::isProtectedOfficialArchive($file)) {
            if ($write) {
                return false;
            }

            return self::canReadOfficialArchiveFile($user, $file);
        }

        $folder = $file->folder_id ? ($file->folder ?? self::findFolderCached((int) $file->folder_id)) : null;
        $effectiveUnitId = $file->unit_id ? (int) $file->unit_id : ($folder?->unit_id ? (int) $folder->unit_id : null);

        // Privasi Drive Saya (unit_id IS NULL): NO admin bypass bagi Super Admin maupun Admin Kantor.
        if ($effectiveUnitId === null) {
            if ((int) $file->user_id === (int) $user->id) {
                return true;
            }

            if (self::hasDirectInternalFileShare($user, $file, $write)) {
                return true;
            }

            return $folder ? self::checkFolderAccess($user, $folder, $write) : false;
        }

        $folderState = $folder ? self::resolveFolderHierarchyState($folder) : [
            'restricted' => false,
            'inactive' => self::isUnitRootLocationInactive($effectiveUnitId),
            'archive_scope' => null,
            'system_managed' => false,
            'trashed' => false,
            'location_id' => null,
            'resor_code' => null,
            'room_code' => null,
        ];

        if ($folderState['inactive']) {
            if ($write) {
                return false;
            }

            return self::canAdministerUnit($user, $effectiveUnitId);
        }

        if (self::canAdministerUnit($user, $effectiveUnitId)) {
            return true;
        }

        if (self::canUseCreatorOwnershipBypass(
            $user,
            (int) $file->user_id,
            $effectiveUnitId,
            $folder,
            $file->source_module,
            $folderState
        )) {
            return true;
        }

        if (self::hasDirectInternalFileShare($user, $file, $write)) {
            return true;
        }

        if ($folder) {
            return self::checkFolderAccess($user, $folder, $write);
        }

        $unit = $file->unit ?? (
            (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                ? (self::$batchUnits[$effectiveUnitId] ?? null)
                : DriveUnit::find($effectiveUnitId)
        );

        return $unit ? ($write ? self::canWrite($user, $unit) : self::canRead($user, $unit)) : false;
    }

    private static function hasDirectInternalFileShare(User $user, DriveFile $file, bool $write): bool
    {
        if (self::$batchUserId === (int) $user->id && self::$batchFileShares !== null) {
            $roles = self::$batchFileShares[(int) $file->id] ?? [];

            return $write
                ? in_array('editor', $roles, true)
                : ! empty(array_intersect($roles, ['editor', 'viewer']));
        }

        $userUnitIds = self::getUserUnitIds($user);

        return $file->shares()
            ->where('share_type', 'internal')
            ->when($write, fn ($q) => $q->where('role', 'editor'), fn ($q) => $q->whereIn('role', ['editor', 'viewer']))
            ->where(function ($q) use ($user, $userUnitIds) {
                $q->where('user_id', $user->id);
                if ($userUnitIds->isNotEmpty()) {
                    $q->orWhereIn('unit_id', $userUnitIds);
                }
            })
            ->exists();
    }

    /**
     * Kepemilikan user_id berlaku hanya pada Drive Saya milik user aktif, serta untuk folder/file organisasi umum
     * saat pemilik masih pegawai aktif pada unit yang sama (bukan pada folder restricted atau lokasi nonaktif).
     *
     * @param  array<string, mixed>|null  $folderState
     */
    private static function canUseCreatorOwnershipBypass(
        User $user,
        int $ownerUserId,
        ?int $unitId,
        ?DriveFolder $scopeFolder = null,
        ?string $sourceModule = null,
        ?array $folderState = null
    ): bool {
        if ($ownerUserId !== (int) $user->id || ! self::isEffectiveActiveUser($user)) {
            return false;
        }

        if ($unitId === null && $scopeFolder === null) {
            return true;
        }

        if ($folderState && ($folderState['inactive'] ?? false)) {
            return false;
        }

        $isRestrictedScope = $folderState
            ? (bool) ($folderState['restricted'] ?? false)
            : ($scopeFolder && $scopeFolder->is_restricted);

        if ($isRestrictedScope
            && ($scopeFolder?->location_id || $scopeFolder?->resor_code || $scopeFolder?->room_code || ! empty($folderState['location_id']))) {
            return false;
        }

        $employeeExists = (self::$batchUserId === (int) $user->id && self::$batchEmployeeExists !== null && array_key_exists((int) $user->id, self::$batchEmployeeExists))
            ? self::$batchEmployeeExists[(int) $user->id]
            : (self::getEmployeeRecordAny($user) !== null);
        if (! $employeeExists) {
            if ($unitId !== null && $sourceModule !== 'dereporting') {
                $unit = (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                    ? (self::$batchUnits[$unitId] ?? null)
                    : DriveUnit::find($unitId);

                return $unit ? self::unitRole($user, $unit) !== null : false;
            }

            return true;
        }

        $activeEmployee = self::getEmployee($user);
        if (! $activeEmployee || self::isEmployeePlacementLocationInactive($activeEmployee)) {
            return false;
        }

        if ($unitId !== null) {
            $empUnitId = self::resolveEmployeeDriveUnitId($activeEmployee);
            if ($empUnitId !== null && $empUnitId !== $unitId) {
                return false;
            }

            $empSlug = self::resolveEmployeeUnitSlug($activeEmployee);
            $unitSlugRaw = (self::$batchUserId === (int) $user->id && self::$batchUnits !== null)
                ? (self::$batchUnits[$unitId]?->slug ?? '')
                : DriveUnit::where('id', $unitId)->value('slug');
            $unitSlug = strtolower((string) $unitSlugRaw);
            if ($empSlug !== null && $unitSlug !== '' && $empSlug !== $unitSlug) {
                return false;
            }
        }

        return true;
    }

    /**
     * Kebijakan tunggal (create & resolve/download) untuk tautan berbagi publik.
     *
     * @return array{allowed: bool, reason: string, is_restricted: bool}
     */
    public static function evaluatePublicSharePolicy(DriveFile $file, ?User $actor = null, bool $isCreating = true): array
    {
        if (! config('filesystems.drive_public_share_enabled', true)) {
            return ['allowed' => false, 'reason' => 'Fitur berbagi link publik dinonaktifkan oleh kebijakan kantor.', 'is_restricted' => true];
        }

        if ($file->trashed()) {
            return ['allowed' => false, 'reason' => 'Berkas berada di Tempat Sampah.', 'is_restricted' => true];
        }

        if (self::isProtectedOfficialArchive($file)) {
            return ['allowed' => false, 'reason' => 'Arsip resmi kedinasan tidak dapat dibagikan melalui tautan publik.', 'is_restricted' => true];
        }

        $folder = $file->folder_id ? DriveFolder::withTrashed()->find($file->folder_id) : null;
        if ($file->folder_id && ! $folder) {
            return ['allowed' => false, 'reason' => 'Folder berkas tidak ditemukan.', 'is_restricted' => true];
        }

        $state = $folder ? self::resolveFolderHierarchyState($folder) : [
            'restricted' => false,
            'inactive' => $file->unit_id ? self::isUnitRootLocationInactive((int) $file->unit_id) : false,
            'archive_scope' => null,
            'system_managed' => false,
            'trashed' => false,
        ];

        if ($state['trashed']) {
            return ['allowed' => false, 'reason' => 'Folder berada di Tempat Sampah.', 'is_restricted' => true];
        }

        if ($state['system_managed'] || $state['archive_scope'] !== null) {
            return ['allowed' => false, 'reason' => 'Folder arsip kedinasan tidak mengizinkan tautan publik.', 'is_restricted' => true];
        }

        if ($state['inactive']) {
            return ['allowed' => false, 'reason' => 'Lokasi folder telah dinonaktifkan.', 'is_restricted' => true];
        }

        $effectiveUnitId = $file->unit_id ? (int) $file->unit_id : ($folder?->unit_id ? (int) $folder->unit_id : null);

        if ($effectiveUnitId === null) {
            if (! $actor || ! self::isEffectiveActiveUser($actor)) {
                return ['allowed' => false, 'reason' => 'Pemilik atau pembuat tautan tidak aktif.', 'is_restricted' => false];
            }
            if ((int) $file->user_id !== (int) $actor->id) {
                return ['allowed' => false, 'reason' => 'Hanya pemilik berkas yang dapat membuat tautan publik pada Drive Saya.', 'is_restricted' => false];
            }

            return ['allowed' => true, 'reason' => 'ok', 'is_restricted' => false];
        }

        if (! $actor || ! self::isEffectiveActiveUser($actor)) {
            return ['allowed' => false, 'reason' => 'Pembuat tautan tidak aktif.', 'is_restricted' => $state['restricted']];
        }

        if ($state['restricted']) {
            if (! self::canAdministerUnit($actor, $effectiveUnitId)) {
                return ['allowed' => false, 'reason' => 'Hanya Super Admin atau Admin Kantor unit induk yang dapat mempublikasikan berkas di folder terbatas.', 'is_restricted' => true];
            }

            return ['allowed' => true, 'reason' => 'ok', 'is_restricted' => true];
        }

        if (self::canAdministerUnit($actor, $effectiveUnitId)) {
            return ['allowed' => true, 'reason' => 'ok', 'is_restricted' => false];
        }

        if ((int) $file->user_id === (int) $actor->id && self::canWriteFile($actor, $file)) {
            return ['allowed' => true, 'reason' => 'ok', 'is_restricted' => false];
        }

        if (! $isCreating && self::canReadFile($actor, $file)) {
            return ['allowed' => true, 'reason' => 'ok', 'is_restricted' => false];
        }

        return ['allowed' => false, 'reason' => 'Anda tidak memiliki izin publikasi pada berkas unit ini.', 'is_restricted' => false];
    }

    /**
     * Tentukan unit kantor pemilik terakhir yang valid untuk keperluan handover akun nonaktif.
     * Mencegah manipulasi lokasi pasca-penonaktifan menggeser scope handover antar kantor.
     */
    public static function resolveLastValidOfficeUnitId(User $sourceUser): ?int
    {
        $emp = self::getEmployeeRecordAny($sourceUser);
        if (! $emp) {
            return null;
        }

        $locationId = $emp->location_id ? (string) $emp->location_id : null;

        // Jika ada mutasi lokasi SETELAH tanggal nonaktif efektif / event DEACTIVATE, pulihkan ke location_id sebelumnya.
        if (self::hasTableCached('kpg_employee_histories')) {
            $cutoff = $emp->inactive_effective_date
                ? Carbon::parse($emp->inactive_effective_date)->startOfDay()
                : $emp->deleted_at;
            $cutoffHistoryId = 0;

            if ($cutoff === null) {
                $deactivateEvent = EmployeeHistory::where('employee_id', $emp->id)
                    ->orderByDesc('created_at')
                    ->orderByDesc('id')
                    ->get()
                    ->first(function (EmployeeHistory $h): bool {
                        if (in_array($h->action, ['DEACTIVATE', 'SCHEDULE_DEACTIVATE', 'SOFT_DELETE'], true)) {
                            return true;
                        }

                        return is_array($h->changes)
                            && array_key_exists('is_active', $h->changes)
                            && ! (bool) ($h->changes['is_active']['new'] ?? true);
                    });
                if ($deactivateEvent) {
                    $cutoff = Carbon::parse($deactivateEvent->created_at);
                    $cutoffHistoryId = (int) $deactivateEvent->id;
                }
            }

            if ($cutoff !== null) {
                $postInactiveLocEdit = EmployeeHistory::where('employee_id', $emp->id)
                    ->where('action', 'UPDATE_BIODATA')
                    ->where('created_at', '>=', $cutoff)
                    ->orderBy('created_at')
                    ->orderBy('id')
                    ->get()
                    ->first(function (EmployeeHistory $h) use ($cutoffHistoryId): bool {
                        if ($cutoffHistoryId > 0 && (int) $h->id < $cutoffHistoryId) {
                            return false;
                        }

                        return is_array($h->changes) && array_key_exists('location_id', $h->changes);
                    });

                if ($postInactiveLocEdit && isset($postInactiveLocEdit->changes['location_id']['old'])) {
                    $locationId = (string) $postInactiveLocEdit->changes['location_id']['old'];
                }
            }
        }

        if ($locationId) {
            $loc = Location::with('parent')->find($locationId);
            if ($loc) {
                $unitId = $loc->effectiveDriveUnitId();
                if ($unitId) {
                    return (int) $unitId;
                }
            }
        }

        $slug = Location::resolveUnitSlug($emp->resor, $emp->satuan_kerja);
        if ($slug) {
            $unitId = DriveUnit::where('slug', $slug)->value('id');

            return $unitId ? (int) $unitId : null;
        }

        return null;
    }

    /**
     * Tentukan unit organisasi stabil pemilik arsip kedinasan saat pengarsipan (Cuti & Surat Tugas).
     */
    public static function resolveArchiveOfficeUnitId(string $sourceModule, string|int $sourceId, ?int $fallbackUserId = null): ?int
    {
        if (! self::hasTableCached('drive_units')) {
            return null;
        }

        if ($sourceModule === 'cuti' && self::hasTableCached('kpg_employee_leave_requests')) {
            $leave = EmployeeLeaveRequest::withTrashed()->with('employee.location.parent')->find($sourceId);
            $emp = $leave?->employee;
            if (! $emp && $fallbackUserId) {
                $fallbackUser = User::withTrashed()->find($fallbackUserId);
                $emp = $fallbackUser ? self::getEmployeeRecordAny($fallbackUser) : null;
            }
            if ($emp) {
                return self::resolveEmployeeOrHistoricalUnitId($emp);
            }

            return null;
        }

        if ($sourceModule === 'surat_tugas' && self::hasTableCached('st_assignment_letters')) {
            $letter = AssignmentLetter::withTrashed()
                ->with(['creator.employee.location.parent', 'employees.location.parent'])
                ->find($sourceId);

            if ($letter) {
                $creatorEmp = $letter->creator?->username
                    ? Employee::withTrashed()->with('location.parent')->where('nip', $letter->creator->username)->first()
                    : null;
                $creatorUnitId = $creatorEmp ? self::resolveEmployeeOrHistoricalUnitId($creatorEmp) : null;
                $creatorUnitSlug = $creatorUnitId ? DriveUnit::where('id', $creatorUnitId)->value('slug') : null;

                $empUnitIds = $letter->employees
                    ->map(fn (Employee $e) => self::resolveEmployeeOrHistoricalUnitId($e))
                    ->filter()
                    ->unique()
                    ->values();

                if ($creatorUnitSlug && $creatorUnitSlug !== 'balai-samarinda') {
                    return $creatorUnitId;
                }
                if ($empUnitIds->count() === 1) {
                    return (int) $empUnitIds->first();
                }
                if ($creatorUnitId !== null) {
                    return $creatorUnitId;
                }
                if ($empUnitIds->count() > 1) {
                    return null;
                }
            }
        }

        if ($fallbackUserId) {
            $fallbackUser = User::withTrashed()->find($fallbackUserId);
            if ($fallbackUser) {
                return self::resolveLastValidOfficeUnitId($fallbackUser);
            }
        }

        return null;
    }

    private static function resolveEmployeeOrHistoricalUnitId(Employee $emp): ?int
    {
        if ($emp->location_id) {
            $loc = $emp->relationLoaded('location')
                ? $emp->location
                : Location::with('parent')->find($emp->location_id);
            if ($loc && ($uId = $loc->effectiveDriveUnitId())) {
                return (int) $uId;
            }
        }
        $slug = Location::resolveUnitSlug($emp->resor, $emp->satuan_kerja);
        if ($slug) {
            $uId = DriveUnit::where('slug', $slug)->value('id');

            return $uId ? (int) $uId : null;
        }

        return null;
    }

    /**
     * Pastikan hierarki folder arsip kedinasan per unit & tahun tersedia secara idempoten.
     */
    public static function ensureArchiveFolder(int $unitId, string $sourceModule, string $year): DriveFolder
    {
        $ownerId = Location::resolveSystemOwnerId() ?? 1;

        $root = DriveFolder::withTrashed()->firstOrCreate([
            'unit_id' => $unitId,
            'parent_id' => null,
            'folder_scope' => 'archive',
            'name' => 'Arsip Kedinasan',
        ], [
            'user_id' => $ownerId,
            'is_restricted' => true,
            'is_system_managed' => true,
        ]);
        if ($root->trashed()) {
            $root->restore();
        }
        if (! $root->is_system_managed || ! $root->is_restricted) {
            $root->update(['is_system_managed' => true, 'is_restricted' => true]);
        }

        $isCuti = $sourceModule === 'cuti';
        $moduleScope = $isCuti ? 'archive_cuti' : 'archive_st';
        $moduleName = $isCuti ? 'Cuti' : 'Surat Tugas';

        $modFolder = DriveFolder::withTrashed()->firstOrCreate([
            'unit_id' => $unitId,
            'parent_id' => $root->id,
            'folder_scope' => $moduleScope,
            'name' => $moduleName,
        ], [
            'user_id' => $ownerId,
            'is_restricted' => true,
            'is_system_managed' => true,
        ]);
        if ($modFolder->trashed()) {
            $modFolder->restore();
        }
        if (! $modFolder->is_system_managed || ! $modFolder->is_restricted) {
            $modFolder->update(['is_system_managed' => true, 'is_restricted' => true]);
        }

        $yearFolder = DriveFolder::withTrashed()->firstOrCreate([
            'unit_id' => $unitId,
            'parent_id' => $modFolder->id,
            'folder_scope' => $moduleScope,
            'name' => $year,
        ], [
            'user_id' => $ownerId,
            'is_restricted' => true,
            'is_system_managed' => true,
        ]);
        if ($yearFolder->trashed()) {
            $yearFolder->restore();
        }
        if (! $yearFolder->is_system_managed || ! $yearFolder->is_restricted) {
            $yearFolder->update(['is_system_managed' => true, 'is_restricted' => true]);
        }

        return $yearFolder;
    }

    /**
     * Sinkronkan hak teknis `drive_unit_members.role = 'office_admin'` berdasarkan keputusan IAM Kepegawaian (Single Source of Truth).
     * Wajib dijalankan di dalam DB::transaction().
     *
     * @return array{before_unit_ids: list<int>, after_unit_id: ?int, last_admin_warning_unit_ids: list<int>}
     */
    public static function syncIamDriveAdminAssignment(
        User $user,
        Employee $employee,
        ?int $requestedUnitId = null,
        ?User $actor = null,
        ?Request $request = null
    ): array {
        self::clearCache($user);

        if (! self::hasTableCached('drive_unit_members')) {
            return [
                'before_unit_ids' => [],
                'after_unit_id' => null,
                'last_admin_warning_unit_ids' => [],
            ];
        }

        DrSecurityOutboxService::acquireWriterLocks(["drive_unit_member:{$user->id}", "user:{$user->id}"]);

        $beforeUnitIds = DB::table('drive_unit_members')
            ->where('user_id', $user->id)
            ->where('role', self::ROLE_OFFICE_ADMIN)
            ->lockForUpdate()
            ->pluck('drive_unit_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        $wantsOfficeAdmin = self::hasExplicitIamDriveAdminGrant($user);
        $warningUnitIds = [];

        if ($wantsOfficeAdmin) {
            $scope = self::resolveEligibleOfficeAdminScope($employee);
            if (! $scope['eligible'] || ! $scope['eligible_unit_id']) {
                throw ValidationException::withMessages([
                    'module_roles.drive' => [self::ineligibleOfficeAdminMessage($scope['ineligible_reason'])],
                ]);
            }

            $targetUnitId = (int) $scope['eligible_unit_id'];
            if ($requestedUnitId !== null && $requestedUnitId !== $targetUnitId) {
                throw ValidationException::withMessages([
                    'drive_admin_unit_id' => ['Scope Admin Kantor tidak sesuai dengan penempatan kantor induk pegawai pada Master Lokasi.'],
                ]);
            }

            $removedUnitIds = [];
            foreach ($beforeUnitIds as $oldUnitId) {
                if ($oldUnitId !== $targetUnitId) {
                    $removedUnitIds[] = $oldUnitId;
                }
            }

            if ($removedUnitIds !== []) {
                DB::table('drive_unit_members')
                    ->where('user_id', $user->id)
                    ->whereIn('drive_unit_id', $removedUnitIds)
                    ->where('role', self::ROLE_OFFICE_ADMIN)
                    ->delete();
                DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, $removedUnitIds, 'revoked', 'reassigned_via_iam', self::ROLE_OFFICE_ADMIN, $actor?->id);

                foreach ($removedUnitIds as $oldUnitId) {
                    if (self::emitOfficeAdminRevocationAudit($request, $actor, $user, $oldUnitId, 'reassigned_via_iam')) {
                        $warningUnitIds[] = $oldUnitId;
                    }
                }
            }

            $existingTarget = DB::table('drive_unit_members')
                ->where('drive_unit_id', $targetUnitId)
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->first();

            if ($existingTarget) {
                if ((string) $existingTarget->role !== self::ROLE_OFFICE_ADMIN) {
                    DB::table('drive_unit_members')
                        ->where('id', $existingTarget->id)
                        ->update(['role' => self::ROLE_OFFICE_ADMIN, 'updated_at' => now()]);
                    DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, [$targetUnitId], 'assigned', 'iam_kepegawaian', self::ROLE_OFFICE_ADMIN, $actor?->id);
                }
            } else {
                DB::table('drive_unit_members')->insert([
                    'drive_unit_id' => $targetUnitId,
                    'user_id' => $user->id,
                    'role' => self::ROLE_OFFICE_ADMIN,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, [$targetUnitId], 'assigned', 'iam_kepegawaian', self::ROLE_OFFICE_ADMIN, $actor?->id);
            }

            self::clearCache();

            if (! in_array($targetUnitId, $beforeUnitIds, true)) {
                self::recordAudit($request, $actor ?: $user, 'Drive Office Admin Assigned', [
                    'target_user_id' => (int) $user->id,
                    'office_scope' => $targetUnitId,
                    'unit_slug' => $scope['eligible_unit_slug'],
                    'source' => 'iam_kepegawaian',
                    'result' => 'assigned',
                ], 200);
            }

            return [
                'before_unit_ids' => $beforeUnitIds,
                'after_unit_id' => $targetUnitId,
                'last_admin_warning_unit_ids' => $warningUnitIds,
            ];
        }

        // Revokasi / demosi Admin Kantor via IAM
        if (! $user->is_active) {
            self::revokeInactiveUserAccess($user, downgradeIam: false, actor: $actor, request: $request);
            foreach ($beforeUnitIds as $oldUnitId) {
                $remaining = DB::table('drive_unit_members')
                    ->where('drive_unit_id', $oldUnitId)
                    ->where('role', self::ROLE_OFFICE_ADMIN)
                    ->count();
                if ($remaining === 0) {
                    $warningUnitIds[] = $oldUnitId;
                }
            }
        } elseif ($beforeUnitIds !== []) {
            DB::table('drive_unit_members')
                ->where('user_id', $user->id)
                ->where('role', self::ROLE_OFFICE_ADMIN)
                ->delete();
            DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, $beforeUnitIds, 'revoked', 'revoked_via_iam', self::ROLE_OFFICE_ADMIN, $actor?->id);

            self::clearCache();

            foreach ($beforeUnitIds as $oldUnitId) {
                if (self::emitOfficeAdminRevocationAudit($request, $actor, $user, $oldUnitId, 'revoked_via_iam')) {
                    $warningUnitIds[] = $oldUnitId;
                }
            }
        }

        self::clearCache();

        return [
            'before_unit_ids' => $beforeUnitIds,
            'after_unit_id' => null,
            'last_admin_warning_unit_ids' => array_values(array_unique($warningUnitIds)),
        ];
    }

    /**
     * Turunkan grant IAM `module_roles['drive']` dari `'admin'` menjadi `'user'` ketika terjadi
     * penonaktifan, mutasi lintas kantor, pemindahan ke resor, lokasi nonaktif, atau rollback migrasi,
     * tanpa mengubah hak admin modul lain.
     */
    public static function downgradeIamDriveAdminRole(User $user, string $reason, ?User $actor = null): bool
    {
        if ($user->role === self::ROLE_SUPER_ADMIN) {
            return false;
        }

        $moduleRoles = is_array($user->module_roles) ? $user->module_roles : [];
        if (($moduleRoles['drive'] ?? null) !== 'admin') {
            return false;
        }

        $oldRole = (string) $user->role;
        $newModuleRoles = $moduleRoles;
        $newModuleRoles['drive'] = 'user';

        $selectedModules = is_array($user->access_modules) ? array_map('strval', $user->access_modules) : [];
        $filtered = [];
        foreach ($selectedModules as $moduleKey) {
            if (isset($newModuleRoles[$moduleKey]) && in_array($newModuleRoles[$moduleKey], User::ALLOWED_MODULE_ROLES, true)) {
                $filtered[$moduleKey] = $newModuleRoles[$moduleKey];
            }
        }

        $allAdmin = $selectedModules !== []
            && count($filtered) === count($selectedModules)
            && count(array_unique(array_values($filtered))) === 1
            && reset($filtered) === 'admin';
        $newGlobalRole = $oldRole === 'admin' ? ($allAdmin ? 'admin' : 'user') : $oldRole;

        $user->update([
            'role' => $newGlobalRole,
            'module_roles' => $newModuleRoles,
        ]);

        self::recordAudit(null, $actor ?: $user, 'Drive Office Admin IAM Downgraded', [
            'target_user_id' => (int) $user->id,
            'reason' => $reason,
            'old_role' => $oldRole,
            'new_role' => $newGlobalRole,
            'result' => 'iam_downgraded',
        ]);

        self::clearCache($user);

        return true;
    }

    /**
     * Cabut seluruh akses unit (termasuk `office_admin`), tautan berbagi, dan alihkan kepemilikan folder/berkas organisasi milik user nonaktif.
     */
    public static function revokeInactiveUserAccess(
        User $user,
        bool $downgradeIam = true,
        ?User $actor = null,
        ?Request $request = null
    ): void {
        if (! self::hasTableCached('drive_unit_members')) {
            // Hanya test unit SQLite non-Drive terisolasi tanpa schema Drive sama sekali yang boleh melewati hook Drive.
            if (app()->runningUnitTests() && DB::getDriverName() === 'sqlite' && ! self::hasTableCached('drive_units') && ! self::hasTableCached('drive_files')) {
                self::clearCache($user);

                return;
            }

            throw new \RuntimeException('Fail-closed: Tabel otorisasi Drive (drive_unit_members) tidak ditemukan saat mencabut akses user nonaktif.');
        }

        if (DB::transactionLevel() === 0) {
            DrSecurityOutboxService::transactionalMutation(
                ["drive_unit_member:{$user->id}", "user:{$user->id}"],
                static function () use ($user, $downgradeIam, $actor, $request): void {
                    self::revokeInactiveUserAccess($user, $downgradeIam, $actor, $request);
                }
            );

            return;
        }

        DrSecurityOutboxService::acquireWriterLocks(["drive_unit_member:{$user->id}", "user:{$user->id}"]);

        $previousManagedUnits = DB::table('drive_unit_members')
            ->where('user_id', $user->id)
            ->where('role', self::ROLE_OFFICE_ADMIN)
            ->pluck('drive_unit_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $deletedUnitMembers = DB::table('drive_unit_members')->where('user_id', $user->id)->delete();
        if ($deletedUnitMembers > 0 || $previousManagedUnits !== []) {
            DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, $previousManagedUnits, 'revoked_all', 'user_inactive_or_deleted', null, $actor?->id);
        }

        if ($downgradeIam) {
            self::downgradeIamDriveAdminRole($user, 'user_inactive_or_deleted', $actor);
        }

        if (self::hasTableCached('drive_shares')) {
            $shareIdsToRevoke = DriveShare::where('user_id', $user->id)
                ->orWhere(fn ($q) => $q->where('created_by', $user->id)->where('share_type', 'public'))
                ->pluck('id')
                ->all();
            if ($shareIdsToRevoke !== []) {
                DriveShare::whereIn('id', $shareIdsToRevoke)->delete();
                DrSecurityOutboxService::recordBulkSharesRevoked($shareIdsToRevoke, 'user_inactive_or_deleted', $actor?->id);
            }
        }

        if (self::hasTableCached('drive_folders') && self::hasTableCached('drive_files')) {
            self::revokeUserOrgSharesAndFolderOwnership((int) $user->id, null, null);
        }

        foreach ($previousManagedUnits as $unitId) {
            self::emitOfficeAdminRevocationAudit($request, $actor, $user, $unitId, 'user_inactive_or_deleted');
        }

        self::clearCache($user);
    }

    /**
     * Sinkronkan hak akses & cabut privilege lama secara atomik saat pegawai dimutasi/dinonaktifkan.
     */
    public static function syncEmployeePlacement(Employee $employee, array $oldPlacement = [], ?User $explicitUser = null): void
    {
        $employee->loadMissing('location.parent');
        $nip = trim((string) $employee->nip);
        $user = $explicitUser ?? ($nip !== '' ? User::where('username', $nip)->first() : null);

        self::clearCache();

        if (! $user) {
            return;
        }

        if (DB::transactionLevel() === 0) {
            DrSecurityOutboxService::transactionalMutation(
                ["drive_unit_member:{$user->id}", "employee:{$employee->id}", "user:{$user->id}"],
                static function () use ($employee, $oldPlacement, $user): void {
                    self::syncEmployeePlacement($employee, $oldPlacement, $user);
                }
            );

            return;
        }

        DrSecurityOutboxService::acquireWriterLocks(["drive_unit_member:{$user->id}", "employee:{$employee->id}", "user:{$user->id}"]);

        $isActive = $employee->isEffectiveActive();
        $newUnitId = $isActive ? self::resolveEmployeeDriveUnitId($employee) : null;
        if ($isActive && ! $newUnitId && ($slug = self::resolveEmployeeUnitSlug($employee))) {
            $newUnitId = DriveUnit::where('slug', $slug)->value('id');
        }
        $newLocationId = $isActive ? $employee->location_id : null;
        $newLocation = ($isActive && $newLocationId) ? Location::with('parent')->find($newLocationId) : null;

        $oldLocationId = $oldPlacement['location_id'] ?? null;
        $oldResor = $oldPlacement['resor'] ?? null;
        $oldSatker = $oldPlacement['satuan_kerja'] ?? null;
        $oldUnitId = $oldPlacement['drive_unit_id'] ?? null;
        if (! $oldUnitId && $oldLocationId) {
            $oldUnitId = Location::with('parent')->find($oldLocationId)?->effectiveDriveUnitId();
        }
        if (! $oldUnitId && ($oldSlug = Location::resolveUnitSlug($oldResor, $oldSatker))) {
            $oldUnitId = DriveUnit::where('slug', $oldSlug)->value('id');
        }

        if (! $isActive) {
            self::revokeInactiveUserAccess($user);
            self::clearCache();

            return;
        }

        $unitChanged = $oldUnitId && (int) $oldUnitId !== (int) $newUnitId;
        $locChanged = ($oldLocationId && (string) $oldLocationId !== (string) $newLocationId)
            || ($oldResor && strcasecmp((string) $oldResor, (string) $employee->resor) !== 0);
        $movedToResort = ($newLocation !== null && $newLocation->location_type === Location::TYPE_RESOR)
            || ($newLocation === null && Location::extractResorCode($employee->resor) !== null);
        $movedToInactiveLocation = $newLocation !== null && self::isLocationHierarchyInactive((string) $newLocation->id);
        $hadIamDriveAdmin = is_array($user->module_roles) && (($user->module_roles['drive'] ?? null) === 'admin');

        if ($unitChanged && self::hasTableCached('drive_unit_members')) {
            $wasOfficeAdmin = DB::table('drive_unit_members')
                ->where('user_id', $user->id)
                ->where('drive_unit_id', (int) $oldUnitId)
                ->where('role', self::ROLE_OFFICE_ADMIN)
                ->exists();

            DB::table('drive_unit_members')
                ->where('user_id', $user->id)
                ->where('drive_unit_id', (int) $oldUnitId)
                ->delete();
            DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, [(int) $oldUnitId], 'revoked', 'employee_transferred_unit');

            if ($wasOfficeAdmin || $hadIamDriveAdmin) {
                self::downgradeIamDriveAdminRole($user, 'employee_transferred_unit');
                $hadIamDriveAdmin = false;
            }
            if ($wasOfficeAdmin) {
                self::emitOfficeAdminRevocationAudit(null, null, $user, (int) $oldUnitId, 'employee_transferred_unit');
            }
        }

        // Jika Admin Kantor dipindahkan ke resor (di unit yang sama sekalipun) atau lokasi nonaktif,
        // cabut role `office_admin` dan turunkan IAM `module_roles['drive']` ke `user` tanpa auto-promosi.
        if (($movedToResort || $movedToInactiveLocation || $newUnitId === null) && self::hasTableCached('drive_unit_members')) {
            $revokedUnits = DB::table('drive_unit_members')
                ->where('user_id', $user->id)
                ->where('role', self::ROLE_OFFICE_ADMIN)
                ->pluck('drive_unit_id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $reason = $movedToResort
                ? 'transferred_to_resort'
                : ($movedToInactiveLocation ? 'location_inactive' : 'no_office_location_mapping');

            if ($revokedUnits !== []) {
                DB::table('drive_unit_members')
                    ->where('user_id', $user->id)
                    ->where('role', self::ROLE_OFFICE_ADMIN)
                    ->delete();
                DrSecurityOutboxService::recordUnitMemberMutation((int) $user->id, $revokedUnits, 'revoked', $reason, self::ROLE_OFFICE_ADMIN);

                self::downgradeIamDriveAdminRole($user, $reason);
                foreach ($revokedUnits as $uId) {
                    self::emitOfficeAdminRevocationAudit(null, null, $user, $uId, $reason);
                }
            } elseif ($hadIamDriveAdmin) {
                self::downgradeIamDriveAdminRole($user, $reason);
            }
        }

        if ($unitChanged || $locChanged) {
            self::revokeUserOrgSharesAndFolderOwnership(
                $user->id,
                $unitChanged ? (int) $oldUnitId : null,
                $oldLocationId ? (string) $oldLocationId : null,
                $oldResor ? (string) $oldResor : null
            );
        }

        self::clearCache();
    }

    public static function emitOfficeAdminRevocationAudit(?Request $request, ?User $actor, User $targetUser, int $unitId, string $reason): bool
    {
        self::recordAudit($request, $actor ?: $targetUser, 'Drive Office Admin Revoked', [
            'target_user_id' => (int) $targetUser->id,
            'office_scope' => $unitId,
            'reason' => $reason,
            'result' => 'revoked',
        ]);

        $zeroRemaining = false;
        if (self::hasTableCached('drive_unit_members')) {
            $remainingAdmins = DB::table('drive_unit_members')
                ->where('drive_unit_id', $unitId)
                ->where('role', self::ROLE_OFFICE_ADMIN)
                ->count();

            if ($remainingAdmins === 0) {
                $zeroRemaining = true;
                self::recordAudit($request, $actor ?: $targetUser, 'Drive Office Last Admin Warning', [
                    'office_scope' => $unitId,
                    'last_admin_user_id' => (int) $targetUser->id,
                    'reason' => $reason,
                    'result' => 'warning_zero_office_admins',
                ]);
                Log::warning("BKSDA Drive: Unit #{$unitId} kehilangan Admin Kantor terakhir ({$reason}). Super Admin tetap dapat mengelola dan menunjuk pengganti.");
            }
        }

        return $zeroRemaining;
    }

    /**
     * Catat audit log terstruktur secara aman tanpa pernah menyimpan kredensial, password, token mentah, atau signature S3.
     *
     * @param  array<string, mixed>  $context
     */
    public static function recordAudit(?Request $request, ?User $actor, string $action, array $context = [], int $statusCode = 200): void
    {
        if (! self::hasTableCached('audit_logs')) {
            return;
        }

        $blockedKeys = ['password', 'password_hash', 'token', 'bearer', 'signature', 'presigned_url', 'url', 'secret', 'two_factor_secret'];
        $sanitized = [];
        foreach ($context as $k => $v) {
            if (in_array(strtolower((string) $k), $blockedKeys, true)) {
                continue;
            }
            $sanitized[$k] = $v;
        }

        try {
            AuditLog::create([
                'user_id' => $actor?->id,
                'method' => $request?->method() ?: 'SYSTEM',
                'url' => $request?->fullUrlWithoutQuery(['password', 'token', 'signature', 'X-Amz-Signature']) ?? 'drive://system',
                'ip_address' => $request?->ip() ?: '127.0.0.1',
                'status_code' => $statusCode,
                'payload' => array_merge([
                    '_action' => $action,
                    'actor_id' => $actor?->id,
                    'actor_role' => $actor ? self::organizationRole($actor) : 'anonymous',
                    'correlation_id' => $request?->header('X-Request-Id') ?: (string) Str::uuid(),
                ], $sanitized),
            ]);
        } catch (\Throwable $e) {
            Log::warning("Drive audit write failed ({$action}): {$e->getMessage()}");
        }
    }

    private static function revokeUserOrgSharesAndFolderOwnership(
        int $userId,
        ?int $oldUnitId,
        ?string $oldLocationId,
        ?string $oldResor = null
    ): void {
        $ownerId = Location::resolveSystemOwnerId($userId);

        if ($oldUnitId === null && $oldLocationId === null && $oldResor === null) {
            if (self::hasTableCached('drive_shares')) {
                $orgFolderSubquery = DriveFolder::withTrashed()->whereNotNull('unit_id')->select('id');
                $orgFolderShareIds = DriveShare::where('user_id', $userId)->whereIn('folder_id', $orgFolderSubquery)->pluck('id')->all();

                $orgFileSubquery = DriveFile::withTrashed()->whereNotNull('unit_id')->select('id');
                $orgFileShareIds = DriveShare::where('user_id', $userId)->whereIn('file_id', $orgFileSubquery)->pluck('id')->all();

                $allOrgShareIds = array_values(array_unique(array_merge($orgFolderShareIds, $orgFileShareIds)));
                if ($allOrgShareIds !== []) {
                    DriveShare::whereIn('id', $allOrgShareIds)->delete();
                    DrSecurityOutboxService::recordBulkSharesRevoked($allOrgShareIds, 'revoke_user_org_shares');
                }
            }

            if ($ownerId) {
                $movedFolders = DriveFolder::withTrashed()
                    ->whereNotNull('unit_id')
                    ->where('user_id', $userId)
                    ->update(['user_id' => $ownerId]);
                $movedFiles = DriveFile::withTrashed()
                    ->whereNotNull('unit_id')
                    ->where('user_id', $userId)
                    ->update(['user_id' => $ownerId]);
                if ($movedFolders > 0 || $movedFiles > 0) {
                    DrSecurityOutboxService::record('drive.org_ownership_reassigned', 'user', $userId, [
                        'from_user_id' => $userId,
                        'to_user_id' => $ownerId,
                        'folders_updated' => $movedFolders,
                        'files_updated' => $movedFiles,
                    ]);
                }
            }

            return;
        }

        $oldResorCode = $oldResor ? Location::extractResorCode($oldResor) : null;

        $rootQuery = DriveFolder::withTrashed()->whereNotNull('unit_id');
        $rootQuery->where(function ($q) use ($oldUnitId, $oldLocationId, $oldResor, $oldResorCode) {
            if ($oldUnitId) {
                $q->orWhere('unit_id', $oldUnitId);
            }
            if ($oldLocationId) {
                $q->orWhere('location_id', $oldLocationId);
            }
            if ($oldResor) {
                $q->orWhere('resor_code', $oldResor);
            }
            if ($oldResorCode && $oldResorCode !== $oldResor) {
                $q->orWhere('resor_code', $oldResorCode);
            }
        });

        $rootIds = $rootQuery->pluck('id')->all();
        $descendantIds = ! empty($rootIds) ? DriveFolder::collectDescendantIds($rootIds, withTrashed: true) : [];
        $targetFolderIds = array_values(array_unique(array_merge($rootIds, $descendantIds)));

        if (! empty($targetFolderIds)) {
            if (self::hasTableCached('drive_shares')) {
                $fShareIds = DriveShare::where('user_id', $userId)->whereIn('folder_id', $targetFolderIds)->pluck('id')->all();
                if ($fShareIds !== []) {
                    DriveShare::whereIn('id', $fShareIds)->delete();
                    DrSecurityOutboxService::recordBulkSharesRevoked($fShareIds, 'revoke_user_unit_folder_shares');
                }
            }
            if ($ownerId) {
                DriveFolder::withTrashed()
                    ->whereIn('id', $targetFolderIds)
                    ->where('user_id', $userId)
                    ->update(['user_id' => $ownerId]);
            }
        }

        $fileIds = [];
        if (! empty($targetFolderIds)) {
            $fileIds = DriveFile::withTrashed()->whereIn('folder_id', $targetFolderIds)->pluck('id')->all();
        }
        if ($oldUnitId) {
            $unitRootFileIds = DriveFile::withTrashed()
                ->where('unit_id', $oldUnitId)
                ->whereNull('folder_id')
                ->pluck('id')
                ->all();
            $fileIds = array_values(array_unique(array_merge($fileIds, $unitRootFileIds)));
        }

        if (! empty($fileIds)) {
            if (self::hasTableCached('drive_shares')) {
                $fileShareIds = DriveShare::whereIn('file_id', $fileIds)
                    ->where(fn ($q) => $q->where('user_id', $userId)->orWhere(fn ($q2) => $q2->where('created_by', $userId)->where('share_type', 'public')))
                    ->pluck('id')
                    ->all();
                if ($fileShareIds !== []) {
                    DriveShare::whereIn('id', $fileShareIds)->delete();
                    DrSecurityOutboxService::recordBulkSharesRevoked($fileShareIds, 'revoke_user_unit_file_shares');
                }
            }
            if ($ownerId) {
                DriveFile::withTrashed()
                    ->whereIn('id', $fileIds)
                    ->where('user_id', $userId)
                    ->update(['user_id' => $ownerId]);
            }
        }
    }

    private static function resolveEmployeeDriveUnitId(Employee $employee): ?int
    {
        if ($employee->location_id) {
            $loc = $employee->relationLoaded('location')
                ? $employee->location
                : Location::with('parent')->find($employee->location_id);
            if ($loc) {
                return $loc->effectiveDriveUnitId();
            }
        }

        return null;
    }

    private static function resolveEmployeeUnitSlug(Employee $employee): ?string
    {
        return Location::resolveUnitSlug($employee->resor, $employee->satuan_kerja);
    }
}
