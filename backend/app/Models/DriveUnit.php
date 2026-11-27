<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DriveUnit extends Model
{
    protected $fillable = [
        'slug',
        'name',
        'storage_quota_bytes',
    ];

    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'drive_unit_members')
            ->withPivot('role')
            ->withTimestamps();
    }

    public function folders(): HasMany
    {
        return $this->hasMany(DriveFolder::class, 'unit_id');
    }

    public function files(): HasMany
    {
        return $this->hasMany(DriveFile::class, 'unit_id');
    }

    /**
     * Hitung total kapasitas disk yang terpakai di unit ini (termasuk file di Sampah karena objek S3 masih tersimpan).
     */
    public function usedStorageBytes(): int
    {
        return (int) $this->files()->withTrashed()->sum('size_bytes');
    }

    /**
     * Hitung total kapasitas disk yang sedang direservasi oleh sesi upload/arsip aktif (status: initiated/completing dan belum kedaluwarsa).
     */
    public function reservedStorageBytes(): int
    {
        return (int) DriveUpload::where('unit_id', $this->id)
            ->whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '>', now())
            ->sum('total_size_bytes');
    }
}
