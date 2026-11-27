<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriveArchivePending extends Model
{
    public const STATUS_PENDING_QUOTA = 'ARCHIVE_PENDING_QUOTA';
    public const STATUS_RESOLVED = 'RESOLVED';
    public const STATUS_SUPERSEDED = 'SUPERSEDED_STALE';

    protected $table = 'drive_archive_pending';

    protected $fillable = [
        'source_module',
        'source_id',
        'unit_id',
        'source_disk',
        'source_path',
        'target_name',
        'expected_source_sha256',
        'required_bytes',
        'status',
        'failure_reason',
        'attempts',
        'last_attempted_at',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'unit_id' => 'integer',
            'required_bytes' => 'integer',
            'attempts' => 'integer',
            'last_attempted_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'unit_id');
    }
}
