<?php

namespace App\Models;

use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Hash;

class DriveShare extends Model
{
    protected $table = 'drive_shares';

    protected $fillable = [
        'file_id',
        'folder_id',
        'user_id',
        'unit_id',
        'share_type',
        'role',
        'token',
        'password_hash',
        'expires_at',
        'download_count',
        'created_by',
    ];

    protected $casts = [
        'expires_at' => 'datetime',
        'download_count' => 'integer',
    ];

    protected $hidden = [
        'password_hash',
    ];

    protected static function booted(): void
    {
        $recordShare = static function (DriveShare $share, string $eventType): void {
            DrSecurityOutboxService::record($eventType, 'drive_share', (int) $share->getKey(), [
                'id' => (int) $share->getKey(),
                'file_id' => $share->file_id,
                'folder_id' => $share->folder_id,
                'user_id' => $share->user_id,
                'unit_id' => $share->unit_id,
                'share_type' => (string) $share->share_type,
                'role' => (string) $share->role,
                'expires_at' => $share->expires_at?->toIso8601String(),
                'created_by' => $share->created_by,
                'share_binding' => DrSecurityOutboxService::shareFingerprint($share),
            ]);
        };

        static::created(fn (DriveShare $share) => $recordShare($share, 'drive_share.created'));
        static::updated(function (DriveShare $share) use ($recordShare) {
            if ($share->wasChanged(['role', 'expires_at', 'user_id', 'unit_id', 'share_type'])) {
                $recordShare($share, 'drive_share.updated');
            }
        });
        static::deleted(fn (DriveShare $share) => $recordShare($share, 'drive_share.revoked'));
        DrSecurityOutboxService::registerAdvisoryLockHooks(static::class, 'drive_share');
    }

    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'file_id');
    }

    public function folder(): BelongsTo
    {
        return $this->belongsTo(DriveFolder::class, 'folder_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'unit_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function hasPassword(): bool
    {
        return !empty($this->password_hash);
    }

    public function verifyPassword(string $password): bool
    {
        if (empty($this->password_hash)) {
            return true;
        }
        return Hash::check($password, $this->password_hash);
    }
}
