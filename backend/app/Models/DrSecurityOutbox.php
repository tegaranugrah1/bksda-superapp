<?php

declare(strict_types=1);

namespace App\Models;

use App\Support\Security\DrTimestamp;
use Illuminate\Database\Eloquent\Model;

class DrSecurityOutbox extends Model
{
    protected $table = 'dr_security_outbox';

    protected $fillable = [
        'event_uuid',
        'event_type',
        'aggregate_type',
        'aggregate_id',
        'actor_user_id',
        'payload_json',
        'payload_sha256',
        'status',
        'journal_seq',
        'prev_event_hash',
        'event_hash',
        'journal_object_key',
        'journal_key_id',
        'delivery_attempts',
        'last_error',
        'delivered_at',
    ];

    protected function casts(): array
    {
        return [
            'actor_user_id' => 'integer',
            'journal_seq' => 'integer',
            'delivery_attempts' => 'integer',
            'delivered_at' => 'datetime',
        ];
    }

    public function setDeliveredAtAttribute(mixed $value): void
    {
        if ($value === null || $value === '') {
            $this->attributes['delivered_at'] = null;

            return;
        }

        if ($value instanceof \DateTimeInterface || is_string($value)) {
            $this->attributes['delivered_at'] = DrTimestamp::toPgTimestamptzUtc($value);

            return;
        }

        $this->attributes['delivered_at'] = $value;
    }
}
