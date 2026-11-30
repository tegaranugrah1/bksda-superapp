<?php

declare(strict_types=1);

namespace App\Support\Security;

use App\Models\User;
use App\Modules\Kepegawaian\Models\Employee;
use Illuminate\Support\Facades\DB;

final class DrAccountRetirement
{
    public const EVENT = 'user.access_retired';
    public const PURPOSE = 'drive-dr-e2e-prospective-retirement-v1';
    public const COHORT = 'phase6-stage4-e2e-47';

    /** Digest an exact backup instance, including its already salted credential hash, without exporting inputs. */
    public static function backupInstance(User $user): string
    {
        return CorrectiveTrustRegistry::digest([
            'purpose' => 'drive-dr-retirement-backup-instance-v1',
            'id' => (int) $user->getKey(),
            'username' => (string) $user->username,
            'email' => (string) $user->email,
            'salted_credential_sha256' => hash('sha256', (string) $user->getRawOriginal('password')),
        ]);
    }

    public static function verifyRestoredSubject(User $user, array $subject, ?Employee $employee): void
    {
        $binding = $subject['identity'];
        $employeeBinding = $subject['employee'];
        $matchesEmployee = $employeeBinding === null
            ? $employee === null
            : $employee !== null && (int) $employee->getKey() === $employeeBinding['id']
                && hash('sha256', (string) $employee->nip) === $employeeBinding['identifier_sha256']
                && $employee->created_at !== null
                && DrTimestamp::toUtcIso8601($employee->created_at, true) === $employeeBinding['created_at'];
        $matchesUser = (int) $user->getKey() === $subject['id']
            && hash('sha256', (string) $user->username) === $binding['identifier_sha256']
            && ($binding['created_at'] !== null
                ? $user->created_at !== null && DrTimestamp::toUtcIso8601($user->created_at, true) === $binding['created_at']
                : self::backupInstance($user) === $subject['backup_instance_sha256']);
        if (! $matchesUser || ! $matchesEmployee) {
            throw new \DomainException('dr_retirement_manual_review_required');
        }
    }

    public static function apply(User $user, string $retiredAt): void
    {
        // Ownership, files, employees and official archives remain intact.
        DB::table('users')->where('id', $user->id)->update([
            'dr_retired_at' => DrTimestamp::toPgTimestamptzUtc($retiredAt),
            'is_active' => false,
            'role' => 'user',
            'access_modules' => '[]',
            'module_roles' => '[]',
            'permissions' => '[]',
            'remember_token' => null,
        ]);
        $user->tokens()->delete();
        DB::table('drive_unit_members')->where('user_id', $user->id)->delete();
        DB::table('drive_shares')->where(static function ($query) use ($user): void {
            $query->where('user_id', $user->id)->orWhere('created_by', $user->id);
        })->where(static function ($query): void {
            $query->whereNull('expires_at')->orWhere('expires_at', '>', now());
        })->update(['expires_at' => now()]);
    }

    public static function verifyApplied(array $projection): void
    {
        foreach ($projection['retired_users'] ?? [] as $retirement) {
            $id = $retirement['subject']['id'];
            $user = User::withTrashed()->find($id);
            if ($user !== null) {
                self::verifyRestoredSubject($user, $retirement['subject'], $user->employee);
                CorrectiveTrustRegistry::require($user->dr_retired_at !== null
                    && DrTimestamp::toUtcIso8601($user->dr_retired_at, true) === $retirement['effective_at']
                    && ! $user->is_active && $user->role === 'user' && empty($user->access_modules)
                    && empty($user->module_roles) && empty($user->permissions) && $user->remember_token === null
                    && ! $user->tokens()->exists());
            }
            CorrectiveTrustRegistry::require(! DB::table('drive_unit_members')->where('user_id', $id)->exists()
                && ! DB::table('drive_shares')->where(static function ($query) use ($id): void {
                    $query->where('user_id', $id)->orWhere('created_by', $id);
                })->where(static function ($query): void {
                    $query->whereNull('expires_at')->orWhere('expires_at', '>', now());
                })->exists());
        }
    }
}
