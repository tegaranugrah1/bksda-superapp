<?php

namespace App\Http\Controllers\Api;

use App\Events\UserAccessChanged;
use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\ChangePasswordRequest;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Resources\UserResource;
use App\Models\EmailLog;
use App\Models\NotificationSetting;
use App\Models\User;
use App\Modules\Agent\Services\PhoneSanitizerService;
use App\Modules\Bmn\Models\AssetLoan;
use App\Modules\Bmn\Resources\AssetResource;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\LikePattern;
use App\Support\Security\UploadValidationRules;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;
use Laravel\Sanctum\TransientToken;

class AuthController extends Controller
{
    /**
     * Endpoint: POST /api/login
     */
    public function login(LoginRequest $request): JsonResponse
    {
        $user = User::where('username', $request->username)->first();

        // Cek user ada, password cocok, dan akun masih aktif (Rule 6.1)
        if (! $user || ! Hash::check($request->password, $user->password)) {
            throw ValidationException::withMessages([
                'username' => ['Username atau password salah.'],
            ]);
        }

        $outcome = DB::transaction(function () use ($request, $user): array {
            [$employee, $lockedUser] = Employee::lockEmployeeAndUser(null, $request->username);

            // Re-verify active state and credential stability under canonical lock.
            if (! $lockedUser || ! hash_equals((string) $user->password, (string) $lockedUser->password)) {
                return ['invalid_credentials' => true];
            }

            $isInactiveByEmployee = $employee && (! $employee->isEffectiveActive() || $employee->trashed());

            if ($lockedUser->dr_retired_at !== null || ! $lockedUser->is_active || $isInactiveByEmployee) {
                if ($lockedUser->is_active && $isInactiveByEmployee) {
                    $lockedUser->update(['is_active' => false]);
                    $lockedUser->tokens()->delete();
                    DrSecurityOutboxService::recordTokensRevoked($lockedUser, 'login_inactive_employee');
                    \App\Support\Security\DriveAccess::revokeInactiveUserAccess($lockedUser);
                    UserAccessChanged::dispatch((int) $lockedUser->id);
                }

                return ['inactive' => true];
            }

            // Jika 2FA aktif, berikan challenge token (design §5.5)
            if ($lockedUser->two_factor_confirmed_at !== null) {
                $challengeToken = Str::random(64);
                \Illuminate\Support\Facades\Cache::put("2fa_challenge:{$challengeToken}", [
                    'user_id' => $lockedUser->id,
                    'ip' => $request->ip(),
                    'credentials' => hash('sha256', $lockedUser->password.$lockedUser->two_factor_secret),
                ], now()->addMinutes(5));

                return [
                    'requires_2fa' => true,
                    'challenge_token' => $challengeToken,
                ];
            }

            $token = $this->createBoundedAuthToken($lockedUser);

            return [
                'user' => $lockedUser->fresh(),
                'token' => $token,
            ];
        });

        if (! empty($outcome['invalid_credentials'])) {
            throw ValidationException::withMessages([
                'username' => ['Username atau password salah.'],
            ]);
        }

        if (! empty($outcome['inactive'])) {
            throw ValidationException::withMessages([
                'username' => ['Akun Anda sudah dinonaktifkan.'],
            ]);
        }

        if (! empty($outcome['requires_2fa'])) {
            return response()->json([
                'requires_2fa' => true,
                'challenge_token' => $outcome['challenge_token'],
                'message' => 'Silakan masukkan kode 6-digit dari aplikasi authenticator Anda.',
            ]);
        }

        $authenticatedUser = $outcome['user'];

        // Login user secara session-based (HttpOnly Cookie)
        \Illuminate\Support\Facades\Auth::guard('web')->login($authenticatedUser, true);
        if ($request->hasSession()) {
            $request->session()->regenerate();
            $this->stampDrSessionMetadata($request);
        }

        // Return sesuai format Rule 5.1
        return response()->json([
            'data' => new UserResource($authenticatedUser),
            'token' => $outcome['token'],
            'message' => 'Login berhasil',
        ]);
    }

    /**
     * Issue a personal access token while pruning expired or excess older sessions.
     */
    private function createBoundedAuthToken(User $user): string
    {
        $now = now();
        $expiration = (int) config('sanctum.expiration');

        $user->tokens()
            ->where(function ($query) use ($now, $expiration) {
                $query->where(fn ($q) => $q->whereNotNull('expires_at')->where('expires_at', '<=', $now));
                if ($expiration > 0) {
                    $query->orWhere('created_at', '<=', $now->copy()->subMinutes($expiration));
                }
            })
            ->delete();

        // Keep up to 4 prior active sessions so web portal and mobile stay signed in concurrently.
        $staleIds = $user->tokens()->orderByDesc('id')->pluck('id')->slice(4);
        if ($staleIds->isNotEmpty()) {
            $user->tokens()->whereIn('id', $staleIds)->delete();
        }

        return $user->createToken('auth_token')->plainTextToken;
    }

    /**
     * Endpoint: GET /api/user
     */
    public function me(Request $request): JsonResponse
    {
        $user = $request->user();
        $payload = [
            'data' => new UserResource($user),
        ];

        $isMobileSession = $request->header('X-Establish-Mobile-Session') === '1';
        // Exchange a valid legacy mobile bearer for the first-party HttpOnly session.
        if ($isMobileSession
            && $request->hasSession()
            && $user->currentAccessToken() instanceof PersonalAccessToken
            && ! Auth::guard('web')->check()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
            $this->stampDrSessionMetadata($request);
            $request->session()->put('mobile_realtime_credential', encrypt($request->bearerToken()));
        }

        $needs2faSetup = config('auth.two_factor_enforce', false)
            && (in_array($user->role, ['admin', 'super_admin'], true)
                || in_array('admin', array_values($user->module_roles ?? []), true))
            && $user->two_factor_confirmed_at === null;

        // Recover missing/revoked frontend bearer token for active stateful web cookie sessions.
        if (
            ($request->boolean('sync_realtime_token') || $request->header('X-Sync-Realtime-Token') === '1')
            && $request->hasSession()
            && Auth::guard('web')->check()
            && $user->currentAccessToken() instanceof TransientToken
            && $user->is_active
            && empty($user->must_change_password)
            && ! $needs2faSetup
        ) {
            $bearer = $request->bearerToken();
            $tokenIds = $user->broadcastTokenIds();
            $validCredential = static function (?string $credential) use ($user, $tokenIds): bool {
                $model = $credential ? PersonalAccessToken::findToken($credential) : null;
                return $model !== null
                    && $model->tokenable_type === $user->getMorphClass()
                    && (string) $model->tokenable_id === (string) $user->getKey()
                    && in_array((string) $model->getKey(), $tokenIds, true);
            };
            $hasValidBearer = $validCredential($bearer);
            if (! $hasValidBearer) {
                // Reuse the encrypted server-session credential on browser reloads;
                // do not consume another device slot for every page refresh.
                $cached = null;
                if ($isMobileSession && $request->session()->has('mobile_realtime_credential')) {
                    try {
                        $value = decrypt($request->session()->get('mobile_realtime_credential'));
                        $cached = is_string($value) ? $value : null;
                    } catch (\Illuminate\Contracts\Encryption\DecryptException) {
                        $request->session()->forget('mobile_realtime_credential');
                    }
                }
                $payload['realtime_token'] = $validCredential($cached) ? $cached : $this->createBoundedAuthToken($user);
            }
            if ($isMobileSession) {
                $request->session()->put('mobile_realtime_credential', encrypt($hasValidBearer ? $bearer : $payload['realtime_token']));
            }
        }

        return response()->json($payload);
    }

    /**
     * Endpoint: GET /api/me/dashboard
     * Returns dashboard data for the authenticated user including employee info and my_assets
     */
    public function dashboard(Request $request): JsonResponse
    {
        $user = $request->user();

        // Load employee via username = nip
        $employee = Employee::where('nip', $user->username)->first();

        // Load active loans for this employee
        $loans = collect();
        if ($employee) {
            try {
                $loans = AssetLoan::where('employee_id', $employee->id)
                    ->whereIn('status', ['dipinjam', 'terlambat', 'DIPINJAM', 'TERLAMBAT'])
                    ->with('asset')
                    ->orderByDesc('tanggal_pinjam')
                    ->limit(20)
                    ->get();
            } catch (\Exception $e) {
                // Table might not exist yet - return empty collection
                $loans = collect();
            }
        }

        $cooldownExpiry = Cache::get('email_verify_cooldown:'.$user->id);
        $remainingCooldown = ($cooldownExpiry && $cooldownExpiry > now()->timestamp) ? (int) ($cooldownExpiry - now()->timestamp) : 0;

        // Create a dashboard data object instead of using resource with relations
        $dashboardData = [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'username' => $user->username,
                'email' => $user->email,
                'role' => $user->role,
                'access_modules' => $user->access_modules ?? [],
                'module_roles' => $user->moduleRolesPayload(),
                'permissions' => $user->permissions,
                'email_verified_at' => $user->email_verified_at?->toISOString(),
                'email_cooldown_remaining' => $remainingCooldown,
            ],
            'employee' => $employee ? [
                'id' => $employee->id,
                'nip' => $employee->nip,
                'name' => $employee->nama_lengkap,
                'position' => $employee->jabatan,
                'department' => $employee->satuan_kerja,
                'email' => $employee->email,
                'phone' => $employee->no_telepon ?? null,
                'photo' => $employee->foto_profil ? (str_starts_with($employee->foto_profil, 'http') ? $employee->foto_profil : \Illuminate\Support\Facades\Storage::url($employee->foto_profil)) : null,
                'rank' => $employee->pangkat_golongan,
                'rank_level' => 0,
                'is_active' => $employee->is_active,
            ] : null,
            'my_assets' => $loans->filter(fn($loan) => $loan->asset !== null)->map(function ($loan) {
                $asset = $loan->asset;
                $v = $asset->updated_at?->timestamp ?: time();

                return [
                    'id' => $asset->id,
                    'loan_id' => $loan->id,
                    'nama_barang' => $asset->nama_barang,
                    'kode_barang' => $asset->kode_barang,
                    'nup' => $asset->nup,
                    'nup_lama' => $asset->nup_lama,
                    'loan_date' => $loan->tanggal_pinjam?->toIso8601String(),
                    'due_date' => ($loan->due_date ?? $loan->tanggal_kembali)?->toIso8601String(),
                    'status' => $loan->status,
                    'kondisi' => $asset->kondisi,
                    'merk' => $asset->merk,
                    'tipe' => $asset->tipe,
                    'merk_tipe' => $asset->merk_tipe ?? $asset->merk,
                    'jenis_bmn' => $asset->jenis_bmn,
                    'no_polisi' => $asset->no_polisi,
                    'lokasi_ruang' => $asset->lokasi_ruang,
                    'foto_geotag_url' => $asset->foto_geotag_path ? "/api/bmn/assets/{$asset->id}/photo/geotag/view?v={$v}" : AssetResource::stripQueryTokens($asset->foto_geotag_url),
                    'foto_geotag_path' => $asset->foto_geotag_path && str_starts_with($asset->foto_geotag_path, 'http') ? AssetResource::stripQueryTokens($asset->foto_geotag_path) : null,
                    'foto_depan_url' => $asset->foto_depan_path ? "/api/bmn/assets/{$asset->id}/photo/depan/view?v={$v}" : null,
                    'foto_belakang_url' => $asset->foto_belakang_path ? "/api/bmn/assets/{$asset->id}/photo/belakang/view?v={$v}" : null,
                    'foto_kiri_url' => $asset->foto_kiri_path ? "/api/bmn/assets/{$asset->id}/photo/kiri/view?v={$v}" : null,
                    'foto_kanan_url' => $asset->foto_kanan_path ? "/api/bmn/assets/{$asset->id}/photo/kanan/view?v={$v}" : null,
                    'foto_lokasi_url' => $asset->foto_lokasi_path ? "/api/bmn/assets/{$asset->id}/photo/lokasi/view?v={$v}" : null,
                    'foto_url' => AssetResource::stripQueryTokens($asset->foto_url),
                ];
            })->values(),
        ];

        return response()->json([
            ...$dashboardData,
            'data' => $dashboardData,
            'message' => 'Dashboard berhasil dimuat.',
        ]);
    }

    /**
     * Endpoint: POST /api/logout
     */
    public function logout(Request $request): JsonResponse
    {
        // Revoke persistent bearers even when Sanctum selected a cookie session.
        $user = $request->user();
        if ($user) {
            DrSecurityOutboxService::transactionalMutation(["user:{$user->id}"], function () use ($user): void {
                if ($user->tokens()->delete() > 0) {
                    DrSecurityOutboxService::recordTokensRevoked($user, 'user_logout', (int) $user->getKey());
                }
                $user->forceFill(['remember_token' => null])->save();
            });
        }

        // Logout dari guard session dan invalidate session cookie
        \Illuminate\Support\Facades\Auth::guard('web')->logout();
        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json([
            'message' => 'Logout berhasil',
        ]);
    }

    /**
     * Endpoint: POST /api/change-password
     */
    public function changePassword(ChangePasswordRequest $request): JsonResponse
    {
        $authUser = $request->user();

        DB::transaction(function () use ($authUser, $request): void {
            [, $lockedUser] = Employee::lockEmployeeAndUser(null, $authUser->username);
            $targetUser = $lockedUser ?? $authUser;

            $targetUser->forceFill([
                'password' => Hash::make($request->new_password),
                'must_change_password' => false,
                'remember_token' => null,
            ])->save();

            // Password change is a credential reset event; revoke every issued token under canonical lock.
            $targetUser->tokens()->delete();
            DrSecurityOutboxService::recordTokensRevoked($targetUser, 'change_password', (int) $targetUser->id);
            UserAccessChanged::dispatch((int) $targetUser->id);
        });

        // Invalidate session cookie for web guard if active
        \Illuminate\Support\Facades\Auth::guard('web')->logout();
        if ($authUser) {
            $authUser->forceFill(['remember_token' => null])->save();
        }
        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json([
            'message' => 'Password berhasil diubah',
        ]);
    }

    /**
     * Endpoint: POST /api/me/update-photo
     */
    public function updatePhoto(Request $request): JsonResponse
    {
        $request->validate([
            'foto' => UploadValidationRules::image(maxKilobytes: 10240),
        ]);

        $user = $request->user();
        $employee = Employee::where('nip', $user->username)->first();

        if (!$employee) {
            return response()->json(['message' => 'Data pegawai tidak ditemukan.'], 404);
        }

        $path = $employee->replaceProfilePhoto($request->file('foto'));

        return response()->json([
            'message' => 'Foto profil berhasil diperbarui.',
            'photo' => Storage::url($path),
        ]);
    }

    /**
     * Endpoint: POST /api/me/update-profile
     */
    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();
        $request->validate([
            'email' => ['nullable', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'phone' => ['nullable', 'string', 'max:20', 'regex:/^[0-9+\-\s()]+$/'],
            'current_password' => ['nullable', 'string'],
        ]);

        $employee = Employee::where('nip', $user->username)->first();

        $emailChanged = false;
        $shouldClearEmployeeEmail = false;
        $cleanEmail = null;

        if ($request->has('email')) {
            $cleanEmail = $request->filled('email') ? trim(strtolower((string) $request->input('email'))) : null;
            if ($cleanEmail === null && $employee && $employee->email !== null) {
                $shouldClearEmployeeEmail = true;
            } elseif ($cleanEmail !== null && $cleanEmail !== strtolower((string) $user->email)) {
                if (str_ends_with($cleanEmail, '.local')) {
                    throw ValidationException::withMessages([
                        'email' => ['Alamat email tidak boleh menggunakan domain .local.'],
                    ]);
                }

                if (User::whereRaw('LOWER(email) = ?', [$cleanEmail])->where('id', '!=', $user->id)->exists()) {
                    throw ValidationException::withMessages([
                        'email' => ['Alamat email sudah digunakan oleh akun lain.'],
                    ]);
                }

                if (! $request->filled('current_password') || ! Hash::check($request->input('current_password'), $user->password)) {
                    throw ValidationException::withMessages([
                        'current_password' => ['Kata sandi saat ini wajib diisi dengan benar untuk mengubah alamat email.'],
                    ]);
                }

                $emailChanged = true;
            }
        }

        $cleanPhone = null;
        if ($request->has('phone')) {
            $cleanPhone = $request->filled('phone') ? trim((string) $request->input('phone')) : null;
            if ($employee && $cleanPhone !== null) {
                $canonical = PhoneSanitizerService::toCanonicalE164($cleanPhone);
                if (preg_match('/^\+[1-9][0-9]{7,14}$/', $canonical) === 1) {
                    foreach (Employee::effectiveActive()->where('id', '!=', $employee->id)->whereNotNull('telepon')->cursor() as $otherEmployee) {
                        if (PhoneSanitizerService::toCanonicalE164((string) $otherEmployee->telepon) === $canonical) {
                            throw ValidationException::withMessages([
                                'phone' => ['Nomor telepon/WhatsApp tersebut sudah terdaftar pada pegawai lain.'],
                            ]);
                        }
                    }
                }
            }
        }

        if ($shouldClearEmployeeEmail && $employee) {
            $employee->update(['email' => null]);
        } elseif ($emailChanged && $cleanEmail !== null) {
            $this->updateAccountEmail($user, $employee, $cleanEmail);
        }

        if ($request->has('phone') && $employee) {
            $employee->update(['telepon' => $cleanPhone]);
        }

        $msg = $emailChanged
            ? 'Profil kontak berhasil diperbarui. Tautan verifikasi telah dikirim ke email baru Anda.'
            : 'Profil kontak berhasil diperbarui.';

        return response()->json([
            'message' => $msg,
            'email_changed' => $emailChanged,
            'cooldown_seconds' => $emailChanged ? 60 : 0,
        ]);
    }

    /**
     * Endpoint: GET /api/me/assets
     */
    public function myAssets(Request $request): JsonResponse
    {
        $user = $request->user();
        $employee = Employee::where('nip', $user->username)->first();

        if (! $employee) {
            return response()->json(['data' => []]);
        }

        $fullName = trim($employee->nama_lengkap ?? '');
        $cleanName = trim(preg_replace('/,.*$/', '', $fullName));
        $likeOp = LikePattern::operator();
        $fullPattern = LikePattern::contains($fullName);
        $cleanPattern = LikePattern::contains($cleanName);

        $assets = \App\Modules\Bmn\Models\Asset::where(function ($query) use ($employee, $fullName, $cleanName, $likeOp, $fullPattern, $cleanPattern) {
            $query->where('employee_id', $employee->id);
            $query->orWhere(function ($fallback) use ($fullName, $cleanName, $likeOp, $fullPattern, $cleanPattern) {
                $fallback->whereNull('employee_id')
                    ->where(function ($q) use ($fullName, $cleanName, $likeOp, $fullPattern, $cleanPattern) {
                        if (mb_strlen($fullName) >= 3) {
                            $q->whereRaw("pengguna {$likeOp} ? ESCAPE '!'", [$fullPattern])
                              ->orWhereRaw("nama_pengguna {$likeOp} ? ESCAPE '!'", [$fullPattern]);
                        }
                        if (mb_strlen($cleanName) >= 3 && $cleanName !== $fullName) {
                            $q->orWhereRaw("pengguna {$likeOp} ? ESCAPE '!'", [$cleanPattern])
                              ->orWhereRaw("nama_pengguna {$likeOp} ? ESCAPE '!'", [$cleanPattern]);
                        }
                    });
            });
        })
        ->select([
            'id', 'nama_barang', 'kode_barang', 'nup', 'nup_lama',
            'merk', 'tipe', 'merk_tipe', 'kondisi', 'no_polisi', 'jenis_bmn',
            'lokasi_ruang', 'lokasi_spesifik',
            'foto_geotag_url', 'foto_geotag_path',
            'foto_depan_path', 'foto_belakang_path', 'foto_kiri_path', 'foto_kanan_path', 'foto_lokasi_path', 'foto_url',
            'employee_id', 'pengguna', 'nama_pengguna', 'updated_at',
        ])
        ->latest()->limit(50)->get()
        ->filter(fn ($asset) => $asset->isOwnedByEmployee($employee))
        ->values()
        ->map(function ($asset) {
            unset($asset->pengguna, $asset->nama_pengguna);

            $v = $asset->updated_at?->timestamp ?: time();

            if ($asset->foto_geotag_path && ! $asset->foto_geotag_url) {
                $asset->foto_geotag_url = "/api/bmn/assets/{$asset->id}/photo/geotag/view?v={$v}";
            }
            if ($asset->foto_geotag_path && ! str_starts_with($asset->foto_geotag_path, 'http')) {
                $asset->foto_geotag_path = null;
            }

            $asset->foto_geotag_url = AssetResource::stripQueryTokens($asset->foto_geotag_url);
            $asset->foto_geotag_path = AssetResource::stripQueryTokens($asset->foto_geotag_path);
            $asset->foto_url = AssetResource::stripQueryTokens($asset->foto_url);

            // Provide URLs for all 5-point audit photos
            $asset->foto_depan_url = $asset->foto_depan_path ? "/api/bmn/assets/{$asset->id}/photo/depan/view?v={$v}" : null;
            $asset->foto_belakang_url = $asset->foto_belakang_path ? "/api/bmn/assets/{$asset->id}/photo/belakang/view?v={$v}" : null;
            $asset->foto_kiri_url = $asset->foto_kiri_path ? "/api/bmn/assets/{$asset->id}/photo/kiri/view?v={$v}" : null;
            $asset->foto_kanan_url = $asset->foto_kanan_path ? "/api/bmn/assets/{$asset->id}/photo/kanan/view?v={$v}" : null;
            $asset->foto_lokasi_url = $asset->foto_lokasi_path ? "/api/bmn/assets/{$asset->id}/photo/lokasi/view?v={$v}" : null;

            return $asset;
        });

        return response()->json(['data' => $assets]);
    }

    /**
     * Endpoint: PUT /api/me/email
     * Mengubah alamat email akun (wajib validasi current_password dan bukan domain .local).
     */
    public function updateEmail(Request $request): JsonResponse
    {
        $user = $request->user();

        $request->validate([
            'current_password' => ['required', 'string'],
            'email' => [
                'required',
                'string',
                'email',
                'max:255',
                Rule::unique('users', 'email')->ignore($user->id),
                function ($attribute, $value, $fail) {
                    if (str_ends_with(strtolower((string) $value), '.local')) {
                        $fail('Alamat email tidak boleh menggunakan domain .local.');
                    }
                },
            ],
        ]);

        if (! Hash::check($request->current_password, $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['Kata sandi saat ini tidak cocok.'],
            ]);
        }

        $employee = Employee::where('nip', $user->username)->first();
        $this->updateAccountEmail($user, $employee, strtolower(trim((string) $request->email)));

        return response()->json([
            'message' => 'Alamat email berhasil diperbarui. Tautan verifikasi telah dikirim ke kotak masuk email baru Anda.',
            'email_changed' => true,
            'cooldown_seconds' => 60,
        ]);
    }

    private function updateAccountEmail(User $user, ?Employee $employee, string $newEmail): void
    {
        $oldEmail = $user->email;
        $wasDeliverable = $user->hasDeliverableEmail();

        $user->email = $newEmail;
        $user->email_verified_at = null;
        $user->saveOrFail();
        if ($employee) {
            $employee->update(['email' => $newEmail]);
        }

        Cache::put('email_verify_cooldown:'.$user->id, now()->addSeconds(60)->timestamp, 60);

        dispatch(function () use ($user, $wasDeliverable, $oldEmail, $newEmail) {
            if ($wasDeliverable && $oldEmail && NotificationSetting::emailEnabled('mail.security_alert')) {
                try {
                    Mail::raw(
                        "Halo {$user->name},\n\nAlamat email akun Portal BKSDA Kaltim Anda baru saja diubah menjadi {$newEmail}. Jika Anda tidak merasa melakukan perubahan ini, segera hubungi Administrator SIM BKSDA.",
                        function ($m) use ($oldEmail) {
                            $m->to($oldEmail)->subject('[Keamanan Akun] Alamat Email Akun Portal BKSDA Anda Diubah');
                        }
                    );
                } catch (\Throwable $e) {
                    \Illuminate\Support\Facades\Log::warning('Security alert email failed: '.$e->getMessage());
                }
            }

            if (NotificationSetting::emailEnabled('email_master_enabled')) {
                try {
                    $user->sendEmailVerificationNotification();
                } catch (\Throwable $e) {
                    \Illuminate\Support\Facades\Log::warning('Verification email failed: '.$e->getMessage());
                }
            }
        })->afterResponse();
    }

    /**
     * Endpoint: GET /api/email/verify/{id}/{hash}
     * Signed URL callback untuk verifikasi email (tanpa auth, 302 redirect ke frontend).
     */
    public function verifyEmail(Request $request, $id, $hash): RedirectResponse
    {
        $user = User::findOrFail($id);

        if (! $user->is_active) {
            abort(403, 'Akun pengguna tidak aktif.');
        }

        if (! hash_equals((string) $hash, sha1((string) $user->getEmailForVerification()))) {
            abort(403, 'Tautan verifikasi tidak sah atau telah kedaluwarsa.');
        }

        if (! $user->hasVerifiedEmail()) {
            $user->markEmailAsVerified();
            event(new \Illuminate\Auth\Events\Verified($user));
        }

        $frontendUrl = rtrim(config('app.frontend_url') ?: config('app.url', 'http://localhost:3000'), '/');
        return redirect()->away("{$frontendUrl}/portal?email_verified=1");
    }

    /**
     * Endpoint: POST /api/email/verification-notification
     * Mengirim ulang link verifikasi ke email akun yang sedang login.
     */
    public function resendVerificationEmail(Request $request): JsonResponse
    {
        $user = $request->user();

        if ($user->hasVerifiedEmail()) {
            return response()->json(['message' => 'Alamat email akun Anda sudah terverifikasi.'], 400);
        }

        if (empty($user->email) || str_ends_with(strtolower((string) $user->email), '.local')) {
            return response()->json(['message' => 'Harap masukkan alamat Gmail atau dinas resmi terlebih dahulu.'], 422);
        }

        // Atomic check-and-set: Cache::add returns true only if the key was NOT already present
        $targetExpiry = now()->addSeconds(60)->timestamp;
        if (! Cache::add('email_verify_cooldown:'.$user->id, $targetExpiry, 60)) {
            $existingExpiry = Cache::get('email_verify_cooldown:'.$user->id) ?? $targetExpiry;
            $remaining = max(1, (int) ($existingExpiry - now()->timestamp));
            return response()->json([
                'message' => "Silakan tunggu {$remaining} detik sebelum meminta tautan verifikasi baru.",
                'retry_after' => $remaining,
                'cooldown_seconds' => $remaining,
            ], 429);
        }

        if (NotificationSetting::emailEnabled('email_master_enabled')) {
            dispatch(function () use ($user) {
                try {
                    $user->sendEmailVerificationNotification();
                } catch (\Throwable $e) {
                    \Illuminate\Support\Facades\Log::warning('Resend verification email failed: '.$e->getMessage());
                }
            })->afterResponse();
        }

        return response()->json([
            'message' => "Tautan verifikasi baru berhasil dikirim ke {$user->email}.",
            'cooldown_seconds' => 60,
        ]);
    }

    /**
     * Endpoint: POST /api/forgot-password
     * Anti-enumeration: respons identik selalu dikembalikan terlepas email ada atau tidak.
     */
    public function forgotPassword(Request $request): JsonResponse
    {
        $request->validate([
            'email' => ['required', 'email'],
        ]);

        $user = User::where('email', strtolower(trim((string) $request->email)))->first();

        if ($user && $user->is_active && $user->hasDeliverableEmail() && NotificationSetting::emailEnabled('email_master_enabled')) {
            Password::sendResetLink(['email' => $user->email]);
        }

        return response()->json([
            'message' => 'Jika email Anda terdaftar dan valid, tautan pengaturan ulang kata sandi telah dikirimkan ke kotak masuk Anda.',
        ]);
    }

    /**
     * Endpoint: POST /api/reset-password
     * Reset password mandiri via token Laravel resmi.
     */
    public function resetPassword(Request $request): JsonResponse
    {
        $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'email'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $email = strtolower(trim((string) $request->input('email')));
        $targetUser = User::where('email', $email)->first();
        if ($targetUser && ! $targetUser->is_active) {
            throw ValidationException::withMessages([
                'email' => [__(Password::INVALID_USER)],
            ]);
        }

        $status = Password::reset(
            [
                'email' => $email,
                'password' => $request->input('password'),
                'password_confirmation' => $request->input('password_confirmation'),
                'token' => $request->input('token'),
            ],
            function (User $user, string $password) {
                $freshTarget = DB::transaction(function () use ($user, $password): User {
                    [, $lockedUser] = Employee::lockEmployeeAndUser(null, $user->username);
                    $target = $lockedUser ?? $user;

                    $target->forceFill([
                        'password' => Hash::make($password),
                    ])->setRememberToken(Str::random(60));

                    if (isset($target->must_change_password)) {
                        $target->must_change_password = false;
                    }

                    $target->save();

                    // Cabut semua token sesi aktif secara atomik di bawah canonical lock.
                    $target->tokens()->delete();
                    DrSecurityOutboxService::recordTokensRevoked($target, 'reset_password', (int) $target->id);
                    UserAccessChanged::dispatch((int) $target->id);

                    return $target->fresh();
                });

                // Security alert via email jika terverifikasi
                if ($freshTarget->hasDeliverableEmail() && NotificationSetting::emailEnabled('mail.security_alert')) {
                    try {
                        Mail::raw(
                            "Halo {$freshTarget->name},\n\nKata sandi akun Portal BKSDA Kaltim Anda baru saja berhasil diatur ulang (reset). Jika Anda tidak melakukan tindakan ini, segera hubungi admin SIM BKSDA.",
                            function ($m) use ($freshTarget) {
                                $m->to($freshTarget->email)->subject('[Keamanan Akun] Kata Sandi Akun BKSDA Anda Berhasil Direset');
                            }
                        );
                    } catch (\Throwable $e) {
                        // Non-blocking
                    }
                }
            }
        );

        if ($status === Password::PASSWORD_RESET) {
            return response()->json([
                'message' => 'Kata sandi berhasil direset. Silakan login kembali dengan kata sandi baru Anda.',
            ]);
        }

        throw ValidationException::withMessages([
            'email' => [__($status)],
        ]);
    }

    /**
     * Endpoint: POST /api/webhooks/resend
     * Webhook Resend dengan verifikasi tanda tangan kriptografis Svix (HMAC-SHA256).
     */
    public function webhookResend(Request $request): JsonResponse
    {
        $svixId = $request->header('svix-id');
        $svixTimestamp = $request->header('svix-timestamp');
        $svixSignature = $request->header('svix-signature');
        $rawBody = $request->getContent();

        $secret = config('services.resend.webhook_secret', env('RESEND_WEBHOOK_SECRET'));
        if (! $secret || ! $svixId || ! $svixTimestamp || ! $svixSignature) {
            return response()->json(['error' => 'Header tanda tangan Svix tidak lengkap.'], 401);
        }

        // Validasi format timestamp numerik & toleransi waktu maksimal 5 menit untuk mencegah replay attack
        if (! ctype_digit((string) $svixTimestamp) || abs(time() - (int) $svixTimestamp) > 300) {
            return response()->json(['error' => 'Timestamp tanda tangan tidak valid atau kedaluwarsa.'], 401);
        }

        $rawSecret = str_starts_with($secret, 'whsec_') ? substr($secret, 6) : $secret;
        $key = base64_decode($rawSecret, true);
        if ($key === false || $key === '') {
            return response()->json(['error' => 'Konfigurasi rahasia webhook tidak valid.'], 401);
        }
        $toSign = "{$svixId}.{$svixTimestamp}.{$rawBody}";
        $computedSignature = base64_encode(hash_hmac('sha256', $toSign, $key, true));

        $signatures = explode(' ', $svixSignature);
        $valid = false;
        foreach ($signatures as $sig) {
            $parts = explode(',', $sig, 2);
            if (count($parts) === 2 && $parts[0] === 'v1') {
                if (hash_equals($computedSignature, $parts[1])) {
                    $valid = true;
                    break;
                }
            }
        }

        if (! $valid) {
            return response()->json(['error' => 'Tanda tangan webhook Svix tidak valid.'], 401);
        }

        $payload = $request->json()->all();
        $type = $payload['type'] ?? '';
        $data = $payload['data'] ?? [];
        $emailTo = $data['to'][0] ?? null;
        $emailId = $data['email_id'] ?? null;

        if (in_array($type, ['email.bounced', 'email.complained'], true)) {
            if (is_string($emailTo) && trim($emailTo) !== '') {
                $normalizedEmail = strtolower(trim($emailTo));
                User::whereRaw('LOWER(email) = ?', [$normalizedEmail])->update(['email_verified_at' => null]);
            }
            if (is_string($emailId) && trim($emailId) !== '') {
                $bounceMsg = $data['bounce']['message'] ?? $type;
                EmailLog::where('message_id', $emailId)->update([
                    'status' => 'bounced',
                    'error_message' => mb_substr(is_string($bounceMsg) ? $bounceMsg : (string) $type, 0, 500),
                ]);
            }
        } elseif ($type === 'email.delivered') {
            if (is_string($emailId) && trim($emailId) !== '') {
                EmailLog::where('message_id', $emailId)->update(['status' => 'delivered']);
            }
        }

        return response()->json(['status' => 'ok']);
    }

    /**
     * Endpoint: GET /api/admin/email/settings
     */
    public function getEmailSettings(Request $request): JsonResponse
    {
        if ($request->user()?->role !== 'super_admin') {
            return response()->json(['message' => 'Hanya super admin yang berhak melihat konfigurasi email.'], 403);
        }

        $settings = NotificationSetting::all();
        $todayLogs = EmailLog::whereDate('created_at', today())->get();
        $todayCounts = [
            'total' => $todayLogs->count(),
            'sent' => $todayLogs->where('status', 'sent')->count(),
            'delivered' => $todayLogs->where('status', 'delivered')->count(),
            'bounced' => $todayLogs->where('status', 'bounced')->count(),
            'by_mailer' => $todayLogs->groupBy('mailer')->map->count(),
        ];
        $recentLogs = EmailLog::latest()->take(20)->get();

        return response()->json([
            'settings' => $settings,
            'metrics' => $todayCounts,
            'recent_logs' => $recentLogs,
        ]);
    }

    /**
     * Endpoint: PUT /api/admin/email/settings
     */
    public function updateEmailSettings(Request $request): JsonResponse
    {
        if ($request->user()->role !== 'super_admin') {
            return response()->json(['message' => 'Hanya super admin yang berhak mengubah konfigurasi email.'], 403);
        }

        $validated = $request->validate([
            'settings' => ['required', 'array', 'max:100'],
            'settings.*.key' => ['required', 'string', 'max:100'],
            'settings.*.enabled' => ['required', 'boolean'],
        ]);

        foreach ($validated['settings'] as $item) {
            NotificationSetting::updateOrCreate(
                ['key' => $item['key']],
                ['enabled' => $item['enabled'], 'updated_at' => now()]
            );
            NotificationSetting::clearSettingCache($item['key']);
        }
        NotificationSetting::clearSettingCache();

        return response()->json(['message' => 'Pengaturan email berhasil diperbarui.']);
    }

    /**
     * Endpoint: POST /api/admin/email/test
     */
    public function sendTestEmail(Request $request): JsonResponse
    {
        if ($request->user()?->role !== 'super_admin') {
            return response()->json(['message' => 'Hanya super admin yang berhak mengirim email uji coba.'], 403);
        }

        $request->validate(['email' => ['required', 'email']]);

        Mail::raw(
            "Halo,\n\nIni adalah email uji coba dari sistem Portal BKSDA Kalimantan Timur pada ".now()->format('d M Y H:i:s')." WITA.\nKonfigurasi failover mailer bekerja dengan baik.",
            function ($m) use ($request) {
                $m->to($request->email)->subject('[Test Email] Konfigurasi Mailer Portal BKSDA Kaltim');
            }
        );

        return response()->json(['message' => 'Email uji coba berhasil dikirim.']);
    }

    /**
     * Endpoint: POST /api/login/2fa
     * Verifikasi kode 6-digit TOTP atau 10-char recovery code.
     */
    public function login2Fa(Request $request): JsonResponse
    {
        $request->validate([
            'challenge_token' => ['required', 'string'],
            'code' => ['required', 'string'],
        ]);

        $challengeKey = "2fa_challenge:{$request->challenge_token}";
        $data = \Illuminate\Support\Facades\Cache::get($challengeKey);

        if (! $data) {
            throw ValidationException::withMessages([
                'challenge_token' => ['Sesi verifikasi 2FA telah kedaluwarsa. Silakan login kembali.'],
            ]);
        }

        $targetUsername = User::whereKey($data['user_id'])->value('username');
        if (! $targetUsername) {
            Cache::forget($challengeKey);
            throw ValidationException::withMessages([
                'challenge_token' => ['Sesi verifikasi 2FA telah kedaluwarsa. Silakan login kembali.'],
            ]);
        }

        $rawCode = trim(str_replace([' ', '-'], '', (string) $request->code));
        $attemptKey = $challengeKey.':attempts';

        $outcome = DB::transaction(function () use ($targetUsername, $data, $rawCode, $challengeKey, $attemptKey): array {
            [$employee, $lockedUser] = Employee::lockEmployeeAndUser(null, (string) $targetUsername);

            if (! $lockedUser) {
                return ['status' => 'expired'];
            }

            if ($lockedUser->dr_retired_at !== null || ! $lockedUser->is_active || ($employee && (! $employee->isEffectiveActive() || $employee->trashed()))) {
                if ($lockedUser->is_active && $employee && (! $employee->isEffectiveActive() || $employee->trashed())) {
                    $lockedUser->update(['is_active' => false]);
                    \App\Support\Security\DriveAccess::revokeInactiveUserAccess($lockedUser);
                }
                $lockedUser->tokens()->delete();
                DrSecurityOutboxService::recordTokensRevoked($lockedUser, 'login_2fa_inactive');
                UserAccessChanged::dispatch((int) $lockedUser->id);

                return ['status' => 'inactive'];
            }

            // A password reset or authenticator replacement invalidates the first factor.
            if ($lockedUser->two_factor_confirmed_at === null
                || ! hash_equals($data['credentials'] ?? '', hash('sha256', $lockedUser->password.$lockedUser->two_factor_secret))) {
                return ['status' => 'credentials_changed'];
            }

            $valid = false;

            // 1. Cek kode 6-digit TOTP dengan anti-replay 90 detik
            $replayKey = "totp_used:{$lockedUser->id}:{$rawCode}";
            if ($lockedUser->two_factor_secret && \App\Support\Security\Totp::verify($lockedUser->two_factor_secret, $rawCode)) {
                $valid = Cache::add($replayKey, true, 90);
            }

            // 2. Cek Recovery Code jika TOTP tidak cocok (hanya bisa dipakai sekali di bawah row lock + CAS guard)
            if (! $valid && ! empty($lockedUser->two_factor_recovery_codes)) {
                $hashedAttempt = hash('sha256', strtoupper($rawCode));
                $recoveryCodes = (array) $lockedUser->two_factor_recovery_codes;
                $idx = array_search($hashedAttempt, $recoveryCodes, true);
                if ($idx !== false) {
                    unset($recoveryCodes[$idx]);
                    $lockedUser->two_factor_recovery_codes = array_values($recoveryCodes);
                    $valid = User::whereKey($lockedUser->id)
                        ->where('password', $lockedUser->getRawOriginal('password'))
                        ->where('two_factor_secret', $lockedUser->getRawOriginal('two_factor_secret'))
                        ->where('two_factor_recovery_codes', $lockedUser->getRawOriginal('two_factor_recovery_codes'))
                        ->update(['two_factor_recovery_codes' => $lockedUser->getAttributes()['two_factor_recovery_codes']]) === 1;
                }
            }

            if (! $valid) {
                return ['status' => 'invalid_code'];
            }

            return [
                'status' => 'ok',
                'user' => $lockedUser->fresh(),
                'token' => $this->createBoundedAuthToken($lockedUser),
            ];
        });

        if ($outcome['status'] === 'expired') {
            Cache::forget($challengeKey);
            throw ValidationException::withMessages([
                'challenge_token' => ['Sesi verifikasi 2FA telah kedaluwarsa. Silakan login kembali.'],
            ]);
        }

        if ($outcome['status'] === 'inactive') {
            Cache::forget($challengeKey);

            return response()->json([
                'reason' => 'account_inactive',
                'message' => 'Akun Anda sudah dinonaktifkan.',
            ], 403);
        }

        if ($outcome['status'] === 'credentials_changed') {
            Cache::forget($challengeKey);
            throw ValidationException::withMessages([
                'challenge_token' => ['Kredensial akun telah berubah. Silakan login kembali.'],
            ]);
        }

        if ($outcome['status'] === 'invalid_code') {
            // Count failures separately so the original challenge TTL never slides.
            if (RateLimiter::hit($attemptKey, 300) >= 5) {
                \Illuminate\Support\Facades\Cache::forget($challengeKey);
                RateLimiter::clear($attemptKey);
            }
            throw ValidationException::withMessages([
                'code' => ['Kode verifikasi 2FA atau recovery code tidak valid.'],
            ]);
        }

        // Hapus challenge token & attempt counter hanya setelah transaksi commit sukses.
        Cache::forget($challengeKey);
        RateLimiter::clear($attemptKey);

        $user = $outcome['user'];
        $token = $outcome['token'];

        \Illuminate\Support\Facades\Auth::guard('web')->login($user, true);
        if ($request->hasSession()) {
            $request->session()->regenerate();
            $this->stampDrSessionMetadata($request);
        }

        return response()->json([
            'data' => new UserResource($user),
            'token' => $token,
            'message' => 'Verifikasi dua langkah berhasil',
        ]);
    }

    private function stampDrSessionMetadata(Request $request): void
    {
        if (! $request->hasSession()) {
            return;
        }

        $request->session()->put('dr_recovery_epoch', DrRecoveryGate::currentRecoveryEpoch());
        $request->session()->put('session_issued_at', CarbonImmutable::now('UTC')->format('Y-m-d\TH:i:s.u\Z'));
    }

    /**
     * Endpoint: POST /api/me/2fa/enable
     */
    public function enable2Fa(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user->two_factor_confirmed_at !== null) {
            return response()->json([
                'message' => '2FA sudah aktif. Nonaktifkan dengan kata sandi saat ini sebelum mengganti authenticator.',
            ], 409);
        }

        if ($request->filled('current_password')) {
            $request->validate([
                'current_password' => ['required', 'string', 'current_password'],
            ]);
        }

        $secret = \App\Support\Security\Totp::generateSecret(16);
        $user->two_factor_secret = $secret;
        $user->two_factor_confirmed_at = null;
        $user->save();

        $qrUri = \App\Support\Security\Totp::getQrUri('BKSDA Kaltim', (string) $user->username, $secret);

        return response()->json([
            'secret' => $secret,
            'qr_uri' => $qrUri,
        ]);
    }

    /**
     * Endpoint: POST /api/me/2fa/confirm
     */
    public function confirm2Fa(Request $request): JsonResponse
    {
        $request->validate(['code' => ['required', 'string']]);
        $user = $request->user();

        if ($user->two_factor_confirmed_at !== null) {
            return response()->json([
                'message' => '2FA sudah dikonfirmasi. Kode pemulihan tidak dapat dibuat ulang melalui konfirmasi setup.',
            ], 409);
        }

        if (! $user->two_factor_secret) {
            return response()->json(['message' => 'Silakan generate kunci 2FA terlebih dahulu.'], 400);
        }

        $verifyKey = "2fa_verify:{$user->id}";
        if (RateLimiter::tooManyAttempts($verifyKey, 5)) {
            return response()->json([
                'message' => 'Terlalu banyak percobaan kode 2FA yang gagal. Silakan tunggu 5 menit.',
            ], 429);
        }

        $code = trim(str_replace(' ', '', (string) $request->code));
        if (! \App\Support\Security\Totp::verify($user->two_factor_secret, $code)) {
            RateLimiter::hit($verifyKey, 300);
            throw ValidationException::withMessages([
                'code' => ['Kode verifikasi TOTP tidak cocok. Pastikan jam pada perangkat Anda akurat.'],
            ]);
        }

        RateLimiter::clear($verifyKey);

        $plainCodes = [];
        $hashedCodes = [];
        for ($i = 0; $i < 8; $i++) {
            $c = strtoupper(Str::random(10));
            $plainCodes[] = $c;
            $hashedCodes[] = hash('sha256', $c);
        }

        $alreadyConfirmed = DrSecurityOutboxService::transactionalMutation(
            ["user:{$user->id}"],
            function () use ($user, $hashedCodes): bool {
                $locked = User::whereKey($user->id)->lockForUpdate()->first();
                if (! $locked || $locked->two_factor_confirmed_at !== null) {
                    return true;
                }
                $locked->two_factor_recovery_codes = $hashedCodes;
                $locked->two_factor_confirmed_at = now();
                $locked->save();

                return false;
            }
        );

        if ($alreadyConfirmed) {
            return response()->json([
                'message' => '2FA sudah dikonfirmasi. Kode pemulihan tidak dapat dibuat ulang melalui konfirmasi setup.',
            ], 409);
        }

        return response()->json([
            'message' => 'Autentikasi 2 Langkah berhasil diaktifkan.',
            'recovery_codes' => $plainCodes,
        ]);
    }

    /**
     * Endpoint: DELETE /api/me/2fa
     */
    public function disable2Fa(Request $request): JsonResponse
    {
        $user = $request->user();
        $hasConfirmed2Fa = $user->two_factor_confirmed_at !== null && $user->two_factor_secret;

        $request->validate([
            'current_password' => ['required', 'string'],
            'code' => [$hasConfirmed2Fa ? 'required' : 'nullable', 'string'],
        ]);

        if (! Hash::check($request->current_password, $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['Kata sandi saat ini tidak cocok.'],
            ]);
        }

        if ($hasConfirmed2Fa) {
            $verifyKey = "2fa_verify:{$user->id}";
            if (RateLimiter::tooManyAttempts($verifyKey, 5)) {
                return response()->json([
                    'message' => 'Terlalu banyak percobaan kode 2FA yang gagal. Silakan tunggu 5 menit.',
                ], 429);
            }

            $rawCode = trim(str_replace([' ', '-'], '', (string) $request->code));
            $replayKey = "totp_used:{$user->id}:{$rawCode}";
            $codeValid = \App\Support\Security\Totp::verify($user->two_factor_secret, $rawCode)
                && Cache::add($replayKey, true, 90);

            if (! $codeValid && ! empty($user->two_factor_recovery_codes)) {
                $hashedAttempt = hash('sha256', strtoupper($rawCode));
                $codeValid = in_array($hashedAttempt, (array) $user->two_factor_recovery_codes, true);
            }

            if (! $codeValid) {
                RateLimiter::hit($verifyKey, 300);
                throw ValidationException::withMessages([
                    'code' => ['Kode verifikasi 2FA atau recovery code tidak valid.'],
                ]);
            }

            RateLimiter::clear($verifyKey);
        }

        DrSecurityOutboxService::transactionalMutation(["user:{$user->id}"], function () use ($user): void {
            $locked = User::whereKey($user->id)->lockForUpdate()->first() ?? $user;
            $locked->update([
                'two_factor_secret' => null,
                'two_factor_recovery_codes' => null,
                'two_factor_confirmed_at' => null,
            ]);
        });

        return response()->json([
            'message' => 'Autentikasi 2 Langkah berhasil dinonaktifkan.',
        ]);
    }

}
