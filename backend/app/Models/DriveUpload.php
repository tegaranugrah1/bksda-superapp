<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriveUpload extends Model
{
    public const TYPE_USER_UPLOAD = 'user_upload';
    public const TYPE_SYSTEM_ARCHIVE = 'system_archive';

    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'user_id',
        'reservation_type',
        'unit_id',
        'folder_id',
        'filename',
        's3_key',
        'staging_s3_key',
        'upload_id',
        'total_size_bytes',
        'parts_count',
        'status',
        'expires_at',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'unit_id' => 'integer',
            'total_size_bytes' => 'integer',
            'parts_count' => 'integer',
            'expires_at' => 'datetime',
        ];
    }

    public function isSystemReservation(): bool
    {
        return $this->reservation_type === self::TYPE_SYSTEM_ARCHIVE || $this->user_id === null;
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'unit_id');
    }
}
