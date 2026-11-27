<?php

namespace App\Modules\Kepegawaian\Controllers;

use App\Events\UserAccessChanged;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeHistory;
use App\Modules\Kepegawaian\Requests\EmployeeAccessRequest;
use App\Support\Security\DriveAccess;
use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class EmployeeAccessController extends Controller
{
    /**
     * Mengecek status hak akses pegawai saat ini
     */
    public function show($id): JsonResponse
    {
        // Panggil pegawai bersama relasi lokasi untuk informasi scope Admin Kantor Drive read-only
        $employee = Employee::with('location.parent')->findOrFail($id);

        $nip = trim((string) $employee->nip);
        if ($nip === '') {
            return response()->json([
                'message' => 'Pegawai tidak memiliki NIP yang valid.',
                'data' => null,
            ], 422);
        }

        // Find user by NIP (trim whitespace for safety)
        $user = User::where('username', $nip)->first();
        $driveScope = DriveAccess::inspectIamDriveAdminState($user, $employee);

        // Jika pegawai ini belum punya akun untuk login
        if (! $user) {
            return response()->json([
                'message' => 'Pegawai ini belum memiliki akses ke aplikasi.',
                'data' => null,
                'drive_admin_scope' => $driveScope,
            ]);
        }

        // Jika sudah punya
        return response()->json([
            'message' => 'Data akses pegawai ditemukan.',
            'data' => [
                'username' => $user->username,
                'role' => $user->role,
                'is_active' => $user->is_active,
                'access_modules' => $user->access_modules,
                'module_roles' => $user->moduleRolesPayload(),
                'permissions' => $user->permissions,
                'drive_admin_scope' => $driveScope,
            ],
        ]);
    }

    /**
     * Membuka blokir pintu / Mengubah wewenang Modul
     */
    public function update(EmployeeAccessRequest $request, $id): JsonResponse
    {
        $employee = Employee::withTrashed()->find($id);
        if (! $employee) {
            return response()->json(['message' => 'Data pegawai tidak ditemukan.'], 404);
        }

        try {
            $validated = $request->validated();
            if (array_key_exists('is_active', $validated)) {
                $validated['is_active'] = (bool) $validated['is_active'];
            }

            $selectedModules = array_values(array_unique(array_filter(
                array_map('strval', $validated['access_modules'] ?? []),
                fn (string $m) => $m !== ''
            )));

            $requestedModuleRoles = $validated['module_roles'] ?? null;
            $sanitizedModuleRoles = null;
            $effectiveRole = $validated['role'] === 'pegawai' ? 'user' : $validated['role'];

            if ($effectiveRole !== 'super_admin' && is_array($requestedModuleRoles)) {
                $filtered = [];
                foreach ($selectedModules as $moduleKey) {
                    if (isset($requestedModuleRoles[$moduleKey]) && in_array($requestedModuleRoles[$moduleKey], User::ALLOWED_MODULE_ROLES, true)) {
                        $filtered[$moduleKey] = $requestedModuleRoles[$moduleKey];
                    }
                }
                if (! empty($filtered)) {
                    $sanitizedModuleRoles = $filtered;
                    $allAdmin = count($filtered) === count($selectedModules)
                        && count(array_unique(array_values($filtered))) === 1
                        && reset($filtered) === 'admin';
                    $effectiveRole = $allAdmin ? 'admin' : 'user';
                }
            } elseif ($effectiveRole === 'super_admin') {
                $sanitizedModuleRoles = null;
            }
            $validated['role'] = $effectiveRole;

            $requestedDriveUnitId = isset($validated['drive_admin_unit_id']) ? (int) $validated['drive_admin_unit_id'] : null;

            $txOutcome = DB::transaction(function () use (
                $employee,
                $validated,
                $effectiveRole,
                $selectedModules,
                $sanitizedModuleRoles,
                $requestedDriveUnitId,
                $request
            ): array {
                // Canonical deadlock-free lock order: Employee (1) -> User (2). Re-validate all invariants under lock.
                [$lockedEmployee, $user] = Employee::lockEmployeeAndUser((int) $employee->id, withTrashedUser: true);

                if (! $lockedEmployee || $lockedEmployee->trashed()) {
                    return ['error' => response()->json(['message' => 'Data pegawai sudah dihapus atau tidak ditemukan.'], 422)];
                }

                $nip = trim((string) $lockedEmployee->nip);
                if ($nip === '') {
                    return ['error' => response()->json([
                        'error' => 'Bad Request',
                        'message' => 'Pegawai tidak memiliki NIP yang valid untuk dibuatkan akun akses.',
                    ], 422)];
                }

                if ($user && $user->trashed()) {
                    throw ValidationException::withMessages([
                        'is_active' => ['Akun pengguna telah dihapus permanen atau dinonaktifkan.'],
                    ]);
                }

                $effectiveActive = array_key_exists('is_active', $validated)
                    ? (bool) $validated['is_active']
                    : ($user ? (bool) $user->is_active : true);

                // Prevent self-demotion / lockout under locked user state
                if ($user && $user->id === $request->user()?->id
                    && ($effectiveRole !== 'super_admin' || $effectiveActive === false)) {
                    return ['error' => response()->json([
                        'error' => 'Forbidden',
                        'message' => 'Anda tidak dapat menurunkan peran atau menonaktifkan akun Anda sendiri.',
                    ], 403)];
                }

                if (! $lockedEmployee->isEffectiveActive() && $effectiveActive) {
                    throw ValidationException::withMessages([
                        'is_active' => ['Tidak dapat mengaktifkan akun untuk pegawai yang berstatus nonaktif atau telah melewati TMT.'],
                    ]);
                }

                if (! $user && empty($validated['password'])) {
                    throw ValidationException::withMessages([
                        'password' => ['Password wajib diisi saat membuat akun baru (minimal 8 karakter).'],
                    ]);
                }

                $requestedExplicitDriveAdmin = ($effectiveRole !== 'super_admin')
                    && in_array('drive', $selectedModules, true)
                    && is_array($sanitizedModuleRoles)
                    && (($sanitizedModuleRoles['drive'] ?? null) === 'admin');

                $oldActive = $user ? (bool) $user->is_active : false;
                $oldWasDriveAdmin = $user && is_array($user->module_roles) && (($user->module_roles['drive'] ?? null) === 'admin');

                if (! $effectiveActive && $requestedExplicitDriveAdmin) {
                    if ($user && $oldActive && $oldWasDriveAdmin) {
                        // Saat menonaktifkan Admin Kantor melalui IAM, turunkan otomatis hak Drive Admin ke User agar tidak bangkit saat reaktivasi.
                        $sanitizedModuleRoles['drive'] = 'user';
                        $filtered = array_intersect_key($sanitizedModuleRoles, array_flip($selectedModules));
                        $allAdmin = $selectedModules !== []
                            && count($filtered) === count($selectedModules)
                            && count(array_unique(array_values($filtered))) === 1
                            && reset($filtered) === 'admin';
                        $effectiveRole = $allAdmin ? 'admin' : 'user';
                    } else {
                        throw ValidationException::withMessages([
                            'module_roles.drive' => ['Akun pengguna harus berstatus aktif sebelum dapat ditugaskan sebagai Admin Kantor BKSDA Drive.'],
                        ]);
                    }
                }

                if (! $user) {
                    // Rule 6.1: Hubungkan NIP Pegawai menjadi Username Aplikasi
                    $user = User::create([
                        'username' => $nip,
                        'name' => $lockedEmployee->nama_lengkap,
                        'password' => $validated['password'],
                        'role' => $effectiveRole,
                        'is_active' => $effectiveActive,
                        'access_modules' => $selectedModules,
                        'module_roles' => $sanitizedModuleRoles,
                        'permissions' => $validated['permissions'] ?? [],
                    ]);

                    $driveSync = DriveAccess::syncIamDriveAdminAssignment(
                        $user->fresh(),
                        $lockedEmployee,
                        $requestedDriveUnitId,
                        $request->user(),
                        $request
                    );

                    EmployeeHistory::create([
                        'employee_id' => $lockedEmployee->id,
                        'user_id' => $request->user()?->id,
                        'action' => 'CREATE_IAM_ACCOUNT',
                        'changes' => [
                            'role' => ['old' => null, 'new' => $effectiveRole],
                            'is_active' => ['old' => null, 'new' => $user->is_active],
                            'access_modules' => ['old' => [], 'new' => $selectedModules],
                            'module_roles' => ['old' => (object) [], 'new' => $sanitizedModuleRoles ?? (object) []],
                            'drive_admin_unit_id' => ['old' => null, 'new' => $driveSync['after_unit_id']],
                        ],
                        'notes' => 'Penerbitan akun akses aplikasi (IAM) oleh Super Admin',
                        'created_at' => now(),
                    ]);

                    UserAccessChanged::dispatch((int) $user->id);

                    return ['user' => $user, 'employee' => $lockedEmployee, 'message' => 'Akun akses berhasil diterbitkan.', 'driveSync' => $driveSync];
                }

                $oldRole = $user->role;
                $oldModules = $user->access_modules ?? [];
                $oldModuleRoles = $user->module_roles ?? [];
                $oldPerms = $user->permissions ?? [];

                $updateData = [
                    'role' => $effectiveRole,
                    'is_active' => $effectiveActive,
                    'access_modules' => $selectedModules,
                    'module_roles' => $sanitizedModuleRoles,
                    'permissions' => $validated['permissions'] ?? [],
                ];

                if (! empty($validated['password'])) {
                    $updateData['password'] = $validated['password'];
                    $user->tokens()->delete();
                    DrSecurityOutboxService::recordTokensRevoked($user, 'iam_password_reset', $request->user()?->id);
                }

                if (! $updateData['is_active']) {
                    $user->tokens()->delete();
                    DrSecurityOutboxService::recordTokensRevoked($user, 'iam_deactivated', $request->user()?->id);
                }

                $user->update($updateData);

                $driveSync = DriveAccess::syncIamDriveAdminAssignment(
                    $user->fresh(),
                    $lockedEmployee,
                    $requestedDriveUnitId,
                    $request->user(),
                    $request
                );

                if (! $updateData['is_active']) {
                    DriveAccess::revokeInactiveUserAccess($user->fresh(), downgradeIam: true, actor: $request->user(), request: $request);
                }

                $oldDriveUnitId = count($driveSync['before_unit_ids']) === 1 ? $driveSync['before_unit_ids'][0] : ($driveSync['before_unit_ids'] ?: null);
                EmployeeHistory::create([
                    'employee_id' => $lockedEmployee->id,
                    'user_id' => $request->user()?->id,
                    'action' => 'UPDATE_IAM_ACCESS',
                    'changes' => [
                        'role' => ['old' => $oldRole, 'new' => $effectiveRole],
                        'is_active' => ['old' => $oldActive, 'new' => $user->is_active],
                        'access_modules' => ['old' => $oldModules, 'new' => $selectedModules],
                        'module_roles' => ['old' => $oldModuleRoles ?: (object) [], 'new' => $sanitizedModuleRoles ?? (object) []],
                        'permissions' => ['old' => $oldPerms, 'new' => $validated['permissions'] ?? []],
                        'drive_admin_unit_id' => ['old' => $oldDriveUnitId, 'new' => $driveSync['after_unit_id']],
                    ],
                    'notes' => 'Pembaruan hak akses wewenang modul (IAM) oleh Super Admin',
                    'created_at' => now(),
                ]);

                UserAccessChanged::dispatch((int) $user->id);

                return ['user' => $user, 'employee' => $lockedEmployee, 'message' => 'Data hak akses berhasil diperbarui.', 'driveSync' => $driveSync];
            });

            if (isset($txOutcome['error'])) {
                return $txOutcome['error'];
            }

            $freshUser = $txOutcome['user']->fresh();
            $freshEmployee = $txOutcome['employee']->fresh(['location.parent']);
            $driveSync = $txOutcome['driveSync'];

            return response()->json([
                'message' => $txOutcome['message'],
                'data' => [
                    'username' => $freshUser->username,
                    'role' => $freshUser->role,
                    'is_active' => $freshUser->is_active,
                    'access_modules' => $freshUser->access_modules,
                    'module_roles' => $freshUser->moduleRolesPayload(),
                    'permissions' => $freshUser->permissions,
                    'drive_admin_scope' => DriveAccess::inspectIamDriveAdminState($freshUser, $freshEmployee),
                    'last_admin_warning' => ! empty($driveSync['last_admin_warning_unit_ids']),
                ],
            ]);
        } catch (ValidationException $e) {
            return response()->json([
                'error' => 'Unprocessable Entity',
                'message' => $e->validator->errors()->first() ?: 'Validasi hak akses gagal.',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'error' => 'Server Error',
                'message' => config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan sistem saat memperbarui hak akses.',
            ], 500);
        }
    }
}
