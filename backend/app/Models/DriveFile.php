<?php

namespace App\Models;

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
            'is_current_archive' => 'boolean',
            'superseded_at' => 'datetime',
        ];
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
