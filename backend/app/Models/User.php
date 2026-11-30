<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use App\Events\UserAccessChanged;
use App\Modules\DeReporting\Models\Bidang;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\PersonalAccessToken;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

    protected static function booted(): void
    {
        static::creating(function (User $user) {
            if (empty($user->email)) {
                $base = strtolower(preg_replace('/[^a-zA-Z0-9._-]/', '', (string) $user->username));
                $user->email = ($base !== '' ? $base : Str::uuid()->toString()).'@bksda.local';
            }
        });

        static::saving(static function (User $user): void {
            if ($user->getRawOriginal('dr_retired_at') !== null && ($user->is_active || $user->isDirty('dr_retired_at'))) {
                throw new \DomainException('DR-retired account cannot be reactivated.');
            }
        });

        static::restoring(static function (User $user): bool {
            return $user->dr_retired_at === null;
        });

        static::created(function (User $user) {
            DrSecurityOutboxService::recordUserSnapshot($user, 'created');
        });

        static::updated(function (User $user) {
            if ($user->wasChanged(['role', 'access_modules', 'module_roles', 'permissions', 'is_active'])) {
                event(new UserAccessChanged((int) $user->getKey()));
            }

            if ($user->wasChanged('is_active') && ! $user->is_active) {
                \App\Support\Security\DriveAccess::revokeInactiveUserAccess($user);
            }

            if ($user->wasChanged('email')) {
                $previous = clone $user;
                $previous->email = $user->getRawOriginal('email');
                Password::deleteToken($previous);
                Password::deleteToken($user);
            }

            if ($user->wasChanged(['username', 'email', 'password', 'must_change_password', 'two_factor_confirmed_at', 'role', 'access_modules', 'module_roles', 'permissions', 'is_active', 'deleted_at'])) {
                DrSecurityOutboxService::recordUserSnapshot($user, 'updated');
            }
        });

        static::deleted(function (User $user) {
            DrSecurityOutboxService::recordUserSnapshot($user, 'deleted');
        });

        static::restored(function (User $user) {
            DrSecurityOutboxService::recordUserSnapshot($user, 'restored');
        });

        DrSecurityOutboxService::registerAdvisoryLockHooks(static::class, 'user');
    }

    /**
     * The attributes that are mass assignable.
     * Sesuai Rule 1.3: Dilarang menggunakan $guarded = []
     *
     * @var list<string>
     */
    protected $attributes = ['is_active' => true];

    protected $fillable = [
        'name',
        'username',
        'email',
        'email_verified_at',
        'password',
        'must_change_password',
        'two_factor_secret',
        'two_factor_recovery_codes',
        'two_factor_confirmed_at',
        'drive_quota_bytes',
        'role',
        'access_modules',
        'module_roles',
        'permissions',
        'is_active',
        'dereporting_role',
        'dereporting_bidang_id',
    ];

    /**
     * The attributes that should be hidden for serialization.
     * Sesuai Rule 5.5: Jangan return data sensitif ke response API.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
        'two_factor_secret',
        'two_factor_recovery_codes',
    ];

    /**
     * Get the attributes that should be cast.
     * Rule 1.5: Password wajib di-hash otomatis
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'must_change_password' => 'boolean',
            'two_factor_secret' => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted:array',
            'two_factor_confirmed_at' => 'datetime',
            'access_modules' => 'array', // Mengubah JSON DB menjadi Array PHP
            'module_roles' => 'array',
            'permissions' => 'array',
            'is_active' => 'boolean',
        ];
    }

    /**
     * Relasi ke Bidang DeReporting (Operator)
     */
    public function dereportingBidang()
    {
        return $this->belongsTo(Bidang::class, 'dereporting_bidang_id');
    }

    /**
     * @return list<string> Current persistent credentials that may receive private events.
     */
    public function broadcastTokenIds(): array
    {
        // A queued event or retained model may predate the owner's deactivation.
        if (! static::query()->whereKey($this->getKey())->where('is_active', true)->exists()) {
            return [];
        }

        $now = now();
        $expiration = (int) config('sanctum.expiration');

        return $this->tokens()
            ->where(function ($query) use ($now) {
                $query->whereNull('expires_at')->orWhere('expires_at', '>', $now);
            })
            ->when($expiration, fn ($query) => $query->where('created_at', '>', $now->copy()->subMinutes($expiration)))
            ->pluck('id')
            ->map(fn ($id) => (string) $id)
            ->all();
    }

    public function canUseBroadcastToken(string $tokenId): bool
    {
        $bearer = request()->bearerToken();
        if (! $bearer) {
            return false;
        }

        // Verify the actual secret even when Sanctum selected a cookie session.
        $token = PersonalAccessToken::findToken($bearer);

        return $token !== null
            && (string) $token->getKey() === $tokenId
            && $token->tokenable_type === $this->getMorphClass()
            && (string) $token->tokenable_id === (string) $this->getKey()
            && in_array($tokenId, $this->broadcastTokenIds(), true);
    }

    public const ALLOWED_MODULE_ROLES = ['user', 'admin'];

    /**
     * Resolve effective role for a module (`super_admin`, `admin`, `user`).
     * Falls back to global `users.role` for backward compatibility when `module_roles` is unset.
     */
    public function roleFor(string $module): string
    {
        if ($this->role === 'super_admin') {
            return 'super_admin';
        }

        $accessModules = is_array($this->access_modules) ? $this->access_modules : [];
        $allowedModules = $module === 'surat_tugas' ? ['surat_tugas', 'kepegawaian'] : [$module];
        if (empty(array_intersect($allowedModules, $accessModules))) {
            return 'user';
        }

        $moduleRoles = is_array($this->module_roles) ? $this->module_roles : [];
        $aliases = $module === 'surat_tugas' ? ['surat_tugas', 'kepegawaian', 'surat-tugas'] : [$module];

        foreach ($aliases as $key) {
            if (isset($moduleRoles[$key]) && in_array($moduleRoles[$key], self::ALLOWED_MODULE_ROLES, true)) {
                return $moduleRoles[$key];
            }
        }

        // Explicitly configured module_roles prevents unrelated modules from inheriting global 'admin'.
        if (! empty(array_filter($moduleRoles, fn ($role) => in_array($role, self::ALLOWED_MODULE_ROLES, true)))) {
            return 'user';
        }

        return $this->role === 'pegawai' ? 'user' : ($this->role ?: 'user');
    }

    public function isAdminFor(string $module): bool
    {
        return in_array($this->roleFor($module), ['admin', 'super_admin'], true);
    }

    public function moduleRolesPayload(): \stdClass
    {
        $roles = is_array($this->module_roles) ? $this->module_roles : [];

        return (object) $roles;
    }

    public function canAccessAdminInbox(string $module): bool
    {
        if (! in_array($module, ['surat_tugas', 'kepegawaian', 'bmn'], true)) {
            return false;
        }

        $user = static::query()->select(['id', 'role', 'access_modules', 'module_roles', 'permissions', 'is_active'])->find($this->getKey());
        if (! $user || ! $user->is_active || ! $user->isAdminFor($module)) {
            return false;
        }

        $modules = $user->access_modules ?? [];
        $hasModule = $user->role === 'super_admin'
            || in_array($module, $modules, true)
            || ($module === 'surat_tugas' && in_array('kepegawaian', $modules, true));

        return $hasModule && $user->hasPermission("{$module}.view");
    }

    /**
     * Mengecek apakah user memiliki permission tertentu secara granular
     */
    public function hasPermission(string $permission): bool
    {
        // 1. Super Admin bypass (selalu diizinkan)
        if ($this->role === 'super_admin') {
            return true;
        }

        // bmn.asset.force_delete, bmn.manage, surat.manage, dan kepegawaian.manage HANYA untuk super_admin
        if (in_array($permission, ['bmn.asset.force_delete', 'bmn.manage', 'surat.manage', 'kepegawaian.manage'], true)) {
            return false;
        }

        // 2. Jika kolom permissions bernilai null atau kosong (empty array), gunakan fallback backward compatibility:
        // Izinkan aksi BMN jika user memiliki akses modul BMN. Aksi operasional/penulisan memerlukan role admin modul.
        if (is_null($this->permissions) || empty($this->permissions)) {
            if (str_starts_with($permission, 'bmn.')) {
                if ($permission === 'bmn.view') {
                    return in_array('bmn', $this->access_modules ?? []);
                }

                return $this->isAdminFor('bmn') && in_array('bmn', $this->access_modules ?? []);
            }

            if (str_starts_with($permission, 'kepegawaian.')) {
                $isReadPermission = in_array($permission, ['kepegawaian.view']);
                if ($isReadPermission) {
                    return in_array('kepegawaian', $this->access_modules ?? []);
                }

                return $this->isAdminFor('kepegawaian') && in_array('kepegawaian', $this->access_modules ?? []);
            }

            if (str_starts_with($permission, 'surat_tugas.')) {
                $isReadPermission = in_array($permission, ['surat_tugas.view']);
                $hasModuleAccess = in_array('surat_tugas', $this->access_modules ?? [])
                    || in_array('kepegawaian', $this->access_modules ?? []);
                if ($isReadPermission) {
                    return $hasModuleAccess;
                }

                return $this->isAdminFor('surat_tugas') && $hasModuleAccess;
            }

            if (str_starts_with($permission, 'surat.')) {
                if (! in_array('surat', $this->access_modules ?? [])) {
                    return false;
                }
                if ($this->isAdminFor('surat')) {
                    return true;
                }

                return ! str_starts_with($permission, 'surat.masuk.') && $permission !== 'surat.export';
            }

            return false;
        }

        // 3. Cek apakah permission terdaftar di array permissions user (tetap ikat pada modul aktif)
        $prefix = strstr($permission, '.', true);
        if ($prefix !== false && in_array($prefix, ['bmn', 'kepegawaian', 'surat', 'surat_tugas'], true)) {
            $accessModules = is_array($this->access_modules) ? $this->access_modules : [];
            $requiredModules = $prefix === 'surat_tugas' ? ['surat_tugas', 'kepegawaian'] : [$prefix];
            if (empty(array_intersect($requiredModules, $accessModules))) {
                return false;
            }
        }

        return in_array($permission, $this->permissions);
    }

    /**
     * Mengecek apakah user memiliki email asli yang sudah terverifikasi dan dapat dikirimi email.
     * Mengikuti security trust boundary: domain internal (.local) atau belum diverifikasi tidak boleh dikirimi email publik.
     */
    public function hasDeliverableEmail(): bool
    {
        return $this->email_verified_at !== null
            && ! empty($this->email)
            && ! str_ends_with(strtolower((string) $this->email), '.local');
    }

    public function employee(): HasOne
    {
        return $this->hasOne(Employee::class, 'nip', 'username');
    }
}
