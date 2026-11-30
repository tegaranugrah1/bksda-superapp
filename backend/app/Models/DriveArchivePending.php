<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DriveArchivePending extends Model
{
    public const STATUS_PENDING_QUOTA = 'ARCHIVE_PENDING_QUOTA';
    public const STATUS_PENDING_DELIVERY = 'ARCHIVE_PENDING_DELIVERY';
    public const RECOVERABLE_STATUSES = [self::STATUS_PENDING_QUOTA, self::STATUS_PENDING_DELIVERY];
    public const STATUS_RESOLVED = 'RESOLVED';
    public const STATUS_SUPERSEDED = 'SUPERSEDED_STALE';

    protected $table = 'drive_archive_pending';

    protected $fillable = [
        'source_module',
        'source_id',
        'source_revision_seq',
        'is_latest_source_revision',
        'unit_id',
        'owning_office_unit_id',
        'source_disk',
        'source_path',
        'staging_path',
        'staging_sha256',
        'staging_size_bytes',
        'target_name',
        'expected_source_sha256',
        'required_bytes',
        'status',
        'failure_reason',
        'attempts',
        'last_attempted_at',
        'superseded_at',
        'resolved_at',
        'archived_drive_file_id',
    ];

    protected function casts(): array
    {
        return [
            'source_revision_seq' => 'integer',
            'is_latest_source_revision' => 'boolean',
            'unit_id' => 'integer',
            'owning_office_unit_id' => 'integer',
            'staging_size_bytes' => 'integer',
            'required_bytes' => 'integer',
            'attempts' => 'integer',
            'last_attempted_at' => 'datetime',
            'superseded_at' => 'datetime',
            'resolved_at' => 'datetime',
            'archived_drive_file_id' => 'integer',
        ];
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(DriveUnit::class, 'unit_id');
    }
}
