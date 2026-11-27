<?php

namespace App\Modules\Kepegawaian\Models;

use App\Jobs\ArchiveOfficialDocument;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DriveAccess;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class EmployeeLeaveRequest extends Model
{
    use HasFactory, SoftDeletes;

    protected $table = 'kpg_employee_leave_requests';

    protected $fillable = [
        'employee_id',
        'surat_keluar_id',
        'nomor_pengajuan',
        'tanggal_pengajuan',
        'jenis_cuti',
        'alasan_cuti',
        'jumlah_hari',
        'tanggal_mulai',
        'tanggal_selesai',
        'alamat_menjalankan_cuti',
        'telepon',
        'masa_kerja',
        'sisa_n2',
        'sisa_n1',
        'sisa_n0',
        'status',
        'status_pertimbangan_atasan',
        'status_pertimbangan_pejabat',
        'kasubbag_nama',
        'kasubbag_nip',
        'kepala_balai_nama',
        'kepala_balai_nip',
        'catatan_atasan',
        'scan_surat_path',
        'scan_surat_nama',
        'scan_surat_uploaded_at',
        'scan_surat_uploaded_by',
        'scan_formulir_path',
        'scan_formulir_nama',
        'scan_surat_izin_path',
        'scan_surat_izin_nama',
    ];

    protected $casts = [
        'tanggal_pengajuan' => 'date:Y-m-d',
        'tanggal_mulai' => 'date:Y-m-d',
        'tanggal_selesai' => 'date:Y-m-d',
        'jumlah_hari' => 'integer',
        'sisa_n2' => 'integer',
        'sisa_n1' => 'integer',
        'sisa_n0' => 'integer',
        'scan_surat_uploaded_at' => 'datetime',
    ];

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'employee_id');
    }

    public function suratKeluar(): BelongsTo
    {
        return $this->belongsTo(\App\Modules\Surat\Models\SuratKeluar::class, 'surat_keluar_id');
    }

    public function resolveLeaveType(): ?LeaveType
    {
        return LeaveType::withTrashed()->matchingNameOrCode((string) $this->jenis_cuti)->first();
    }

    public function resolveHitungHari(?\Illuminate\Support\Collection $catalog = null): string
    {
        $normalized = mb_strtolower(trim((string) $this->jenis_cuti));
        $type = $catalog
            ? $catalog->first(fn (LeaveType $t) => mb_strtolower(trim((string) $t->nama)) === $normalized
                || ($t->kode !== null && mb_strtolower(trim((string) $t->kode)) === $normalized))
            : $this->resolveLeaveType();

        if ($type && in_array($type->hitung_hari, ['hari_kerja', 'hari_kalender'], true)) {
            return $type->hitung_hari;
        }

        return str_contains($normalized, 'tahunan') || str_contains($normalized, 'bersama')
            ? 'hari_kerja'
            : 'hari_kalender';
    }

    public function isAnnual(): bool
    {
        return (bool) $this->resolveLeaveType()?->potong_kuota_tahunan;
    }

    public function scopeAnnual(Builder $query): Builder
    {
        // Legacy rows may contain a master code; inactive/deleted types still account for past leave.
        $types = LeaveType::withTrashed()->where('potong_kuota_tahunan', true);
        $column = DB::raw('LOWER(TRIM('.$this->qualifyColumn('jenis_cuti').'))');

        return $query->where(function (Builder $annual) use ($types, $column) {
            $annual->whereIn($column, (clone $types)->selectRaw('LOWER(TRIM(nama))'))
                ->orWhereIn($column, (clone $types)->whereNotNull('kode')->selectRaw('LOWER(TRIM(kode))'));
        });
    }

    /**
     * Nullify stored local scan attributes for one slot ('formulir' | 'surat_izin') without deleting disk files pre-commit.
     *
     * @return array{attributes: array<string, mixed>, paths_to_delete: list<string>}
     */
    public function clearScanSlot(string $slot): array
    {
        $pathsToDelete = [];

        if ($slot === 'formulir') {
            if (! empty($this->scan_formulir_path)) {
                $pathsToDelete[] = (string) $this->scan_formulir_path;
            }

            return [
                'attributes' => ['scan_formulir_path' => null, 'scan_formulir_nama' => null],
                'paths_to_delete' => array_values(array_unique($pathsToDelete)),
            ];
        }

        if (! empty($this->scan_surat_izin_path)) {
            $pathsToDelete[] = (string) $this->scan_surat_izin_path;
        }
        if (! empty($this->scan_surat_path)) {
            $pathsToDelete[] = (string) $this->scan_surat_path;
        }

        return [
            'attributes' => [
                'scan_surat_izin_path' => null,
                'scan_surat_izin_nama' => null,
                'scan_surat_path' => null,
                'scan_surat_nama' => null,
            ],
            'paths_to_delete' => array_values(array_unique($pathsToDelete)),
        ];
    }

    /**
     * Protect existing official Surat Izin file in persistent staging outside DB row locks before replacement/deletion.
     */
    public function protectOfficialScanBeforeReplacement(?int $actorUserId = null, string $reason = 'superseded_before_archival'): ?string
    {
        $oldPath = $this->scan_surat_izin_path ?: $this->scan_surat_path;
        if (! $oldPath || ! $this->shouldRetainOfficialArchive()) {
            return $oldPath ?: null;
        }

        $ownerUserId = $this->employee?->user?->id ?? $actorUserId;
        $ownerUnitId = DriveAccess::resolveArchiveOfficeUnitId('cuti', $this->id, $ownerUserId);

        PendingArchiveStagingService::protectSourceBeforeReplacementOrDelete(
            'cuti',
            $this->id,
            $oldPath,
            $ownerUnitId,
            $this->scan_surat_izin_nama ?: $this->scan_surat_nama,
            $reason,
            true
        );

        return $oldPath;
    }

    /**
     * Dispatch non-blocking background archival (or replacement) of Surat Izin Cuti to BKSDA Drive.
     */
    public function archiveSuratIzin(?int $userId = null, ?int $sourceRevisionSeq = null): void
    {
        $path = $this->scan_surat_izin_path ?: $this->scan_surat_path;
        if (! $path) {
            return;
        }

        $ownerUserId = $this->employee?->user?->id ?? $userId;
        $ownerUnitId = DriveAccess::resolveArchiveOfficeUnitId('cuti', $this->id, $ownerUserId);
        $sourceSha256 = ArchiveOfficialDocument::computeDiskFileSha256('local', $path);
        $seq = $sourceRevisionSeq ?? PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $this->id);

        ArchiveOfficialDocument::dispatchBestEffort(
            'cuti',
            $this->id,
            'local',
            $path,
            $this->scan_surat_izin_nama ?: $this->scan_surat_nama,
            $ownerUnitId,
            $ownerUserId,
            true,
            null,
            $sourceSha256,
            $seq
        );
    }

    public function hasLockedOfficialArchive(): bool
    {
        if ($this->id === null) {
            return false;
        }

        return \App\Models\DriveFile::withTrashed()
            ->where('source_module', 'cuti')
            ->where('source_id', (string) $this->id)
            ->where('is_locked_archive', true)
            ->exists();
    }

    public function shouldRetainOfficialArchive(): bool
    {
        if (in_array(strtoupper((string) $this->status), ['DISETUJUI', 'APPROVED'], true)) {
            return true;
        }

        return $this->hasLockedOfficialArchive();
    }

    public function promoteDraftArchiveToOfficial(): void
    {
        if ($this->id === null) {
            return;
        }

        \App\Models\DriveFile::withTrashed()
            ->where('source_module', 'cuti')
            ->where('source_id', (string) $this->id)
            ->where('is_current_archive', true)
            ->update(['is_locked_archive' => true, 'user_id' => null]);
    }

    /**
     * Dispatch non-blocking background purge of the Drive archive copy only for non-official drafts.
     */
    public function purgeSuratIzinArchive(): void
    {
        if ($this->shouldRetainOfficialArchive()) {
            return;
        }

        ArchiveOfficialDocument::deleteBestEffort('cuti', $this->id);
    }
}
