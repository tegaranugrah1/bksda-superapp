<?php

namespace App\Models;

use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class DriveFile extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'unit_id',
        'user_id',
        'folder_id',
        'name',
        's3_key',
        'size_bytes',
        'mime_type',
        'is_starred',
        'source_module',
        'source_id',
        'is_locked_archive',
        'archive_owner_office_id',
        'archive_review_status',
        'content_sha256',
        'archive_revision',
        'source_revision_seq',
        'is_current_archive',
        'superseded_at',
        'superseded_by_file_id',
        'replacement_reason',
    ];

    protected function casts(): array
    {
        return [
            'is_starred' => 'boolean',
            'size_bytes' => 'integer',
            'is_locked_archive' => 'boolean',
            'archive_revision' => 'integer',
            'source_revision_seq' => 'integer',
            'is_current_archive' => 'boolean',
            'superseded_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        $recordFile = static function (DriveFile $file, string $reason): void {
            DrSecurityOutboxService::record('drive_file.security_changed', 'drive_file', (int) $file->getKey(), [
                'id' => (int) $file->getKey(),
                'unit_id' => $file->unit_id,
                'user_id' => $file->user_id,
                'folder_id' => $file->folder_id,
                's3_key' => $file->s3_key,
                'is_locked_archive' => (bool) $file->is_locked_archive,
                'source_module' => $file->source_module,
                'source_id' => $file->source_id,
                'deleted_at' => $file->deleted_at?->toIso8601String(),
                'reason' => $reason,
            ]);
        };

        static::updated(function (DriveFile $file) use ($recordFile) {
            if ($file->wasChanged(['unit_id', 'user_id', 'folder_id', 'is_locked_archive', 'deleted_at'])) {
                $recordFile($file, 'updated');
            }
        });
        static::deleted(fn (DriveFile $file) => $recordFile($file, $file->isForceDeleting() ? 'force_deleted' : 'deleted'));

        DrSecurityOutboxService::registerAdvisoryLockHooks(static::class, 'drive_file');
    }

    public function scopeCurrentArchives($query)
    {
        return $query->where('is_current_archive', true);
    }

    public function supersededBy()
    {
        return $this->belongsTo(self::class, 'superseded_by_file_id');
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'unit_id');
    }

    public function archiveOwnerOffice(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'archive_owner_office_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function folder(): BelongsTo
    {
        return $this->belongsTo(DriveFolder::class, 'folder_id');
    }

    public function shares()
    {
        return $this->hasMany(DriveShare::class, 'file_id');
    }
}
