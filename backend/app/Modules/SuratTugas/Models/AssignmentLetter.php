<?php

namespace App\Modules\SuratTugas\Models;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Models\User;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DriveAccess;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\StExpenseTemplate;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class AssignmentLetter extends Model
{
    use HasUuids, SoftDeletes;

    public const OFFICIAL_STATUSES = ['approved', 'completed', 'published', 'diterbitkan'];

    public const PORTAL_VISIBLE_STATUSES = ['approved', 'completed', 'published', 'diterbitkan', 'pending'];

    protected $table = 'st_assignment_letters';

    protected $fillable = [
        'nomor_surat',
        'kode_surat',
        'template_type',
        'template_id',
        'task_type_id',
        'sertakan_laporan',
        'template_version',
        'template_snapshot',
        'dasar_hukum',
        'maksud_tujuan',
        'tanggal_mulai',
        'tanggal_selesai',
        'tempat_tujuan',
        'status',
        'file_surat_path',
        'tanggal_surat',
        'sumber_dana',
        'sumber_dana_other',
        'nama_plh',
        'has_seksi_employee',
        'jumlah_buruh',
        'tanda_setuju',
        'keterangan',
        'menimbang',
        'dasar',
        'tembusan',
        'penandatangan_nama',
        'penandatangan_nip',
        'created_by',
        'approved_by',
    ];

    protected $casts = [
        'tanggal_mulai' => 'date:Y-m-d',
        'tanggal_selesai' => 'date:Y-m-d',
        'tanggal_surat' => 'date:Y-m-d',
        'menimbang' => 'array',
        'dasar' => 'array',
        'tembusan' => 'array',
        'template_snapshot' => 'array',
        'has_seksi_employee' => 'boolean',
        'jumlah_buruh' => 'integer',
        'sertakan_laporan' => 'boolean',
    ];

    public function isOfficialForArchive(): bool
    {
        if (in_array(strtolower((string) $this->status), static::OFFICIAL_STATUSES, true)) {
            return true;
        }
        if ($this->getKey() === null) {
            return false;
        }

        return DriveFile::withTrashed()
            ->where('source_module', 'surat_tugas')
            ->where('source_id', (string) $this->getKey())
            ->where('is_locked_archive', true)
            ->exists();
    }

    public function protectOfficialFileBeforeMutation(?int $actorUserId = null, string $reason = 'superseded_before_archival'): ?string
    {
        $oldPath = $this->file_surat_path;
        if (! $oldPath || ! $this->isOfficialForArchive()) {
            return $oldPath ?: null;
        }

        $unitId = DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $this->getKey(), $actorUserId ?? $this->created_by);
        $targetName = $this->nomor_surat ? "ST-{$this->nomor_surat}.pdf" : 'dasar-surat.pdf';

        PendingArchiveStagingService::protectSourceBeforeReplacementOrDelete(
            'surat_tugas',
            $this->getKey(),
            $oldPath,
            $unitId,
            $targetName,
            $reason,
            true
        );

        return $oldPath;
    }

    public function replaceUploadedFile(UploadedFile $file, ?int $userId = null): string
    {
        $oldPath = $this->file_surat_path;
        $path = $file->store('surat-tugas/'.$this->getKey(), 'local');
        abort_if($path === false, 500, 'Berkas Surat Tugas gagal disimpan.');

        DB::afterRollBack(fn () => static::deleteUnreferencedFile($path));
        $this->update(['file_surat_path' => $path]);
        $this->reconcileOfficialArchive($userId, replacement: true);
        DB::afterCommit(fn () => static::deleteUnreferencedFile($oldPath));

        return $path;
    }

    /** Call while holding the letter lock, after changes to its source document. */
    public function reconcileOfficialArchive(?int $actorId, bool $replacement = false): void
    {
        if ($this->trashed() || ! $this->isOfficialForArchive()) {
            return;
        }

        $id = $this->getKey();
        $path = (string) $this->file_surat_path;
        $current = DriveFile::withTrashed()->where('source_module', 'surat_tugas')
            ->where('source_id', $id)->where('is_current_archive', true)->first();
        $pending = DriveArchivePending::where('source_module', 'surat_tugas')
            ->where('source_id', $id)->where('is_latest_source_revision', true)
            ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)->first();

        // Official letters created digitally without an attachment have no attachment to archive.
        if ($path === '' && ! $current && ! $pending) {
            return;
        }

        $extension = pathinfo($path ?: ($pending?->source_path ?? $current?->name ?? ''), PATHINFO_EXTENSION) ?: 'pdf';
        $name = ($this->nomor_surat ? "ST-{$this->nomor_surat}" : 'dasar-surat').".{$extension}";
        $storedName = preg_replace('/[\r\n"\/\\\\:*?<>|]/', '_', $name);
        $revision = PendingArchiveStagingService::currentSourceRevisionSeq('surat_tugas', $id);
        $archivedRevision = (int) ($current?->source_revision_seq ?? $current?->archive_revision ?? 0);
        $unitId = $current?->archive_owner_office_id
            ?? $pending?->owning_office_unit_id
            ?? DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $id, $this->approved_by ?? $this->created_by);

        if (! $replacement && $current && ! $current->trashed() && $current->is_locked_archive
            && $current->user_id === null && $archivedRevision === $revision
            && $current->name === $storedName && $current->content_sha256
            && ArchiveOfficialDocument::computeDiskFileSha256('drive', (string) $current->s3_key) === $current->content_sha256) {
            return;
        }

        if (! $replacement && $pending && $pending->source_revision_seq === $revision
            && ($path === '' || $pending->source_path === $path)
            && in_array($pending->target_name, [$name, $storedName], true)
            && $pending->expected_source_sha256 && $pending->staging_path
            && $pending->staging_sha256 === $pending->expected_source_sha256
            && ArchiveOfficialDocument::computeDiskFileSha256('local', $pending->staging_path) === $pending->expected_source_sha256) {
            return;
        }

        $sha = $path !== '' && $this->hasSupportedArchiveHeader($path, $extension)
            ? ArchiveOfficialDocument::computeDiskFileSha256('local', $path) : null;
        $previousSha = $pending && $pending->source_path === $path
            ? $pending->expected_source_sha256
            : ($current && $archivedRevision === $revision ? $current->content_sha256 : null);
        if ($sha === null || (! $replacement && $previousSha && ! hash_equals($previousSha, $sha))) {
            $this->rejectArchiveOperation('st_archive_recovery_required');
        }

        $revision = PendingArchiveStagingService::allocateSourceRevisionSeq('surat_tugas', $id);
        try {
            PendingArchiveStagingService::stagePendingRevision(
                'surat_tugas', $id, $revision, 'local', $path, $name, $unitId, true,
                $unitId === null ? 'issuing_office_requires_review' : 'awaiting_archive_delivery', pendingStatus: DriveArchivePending::STATUS_PENDING_DELIVERY,
            );
        } catch (\Throwable) {
            $this->rejectArchiveOperation('st_archive_intent_not_durable');
        }

        DB::afterCommit(static function () use ($id, $path, $name, $unitId, $actorId, $sha, $revision): void {
            ArchiveOfficialDocument::dispatchBestEffort(
                'surat_tugas', $id, 'local', $path, $name, $unitId, $actorId, true, null, $sha, $revision
            );
        });
    }

    private function hasSupportedArchiveHeader(string $path, string $extension): bool
    {
        try {
            $stream = Storage::disk('local')->readStream($path);
            if (! is_resource($stream)) {
                return false;
            }
            try {
                $header = fread($stream, 12);
            } finally {
                fclose($stream);
            }
        } catch (\Throwable) {
            return false;
        }
        if ($header === false) {
            return false;
        }

        return match (strtolower($extension)) {
            'pdf' => str_starts_with($header, '%PDF-'),
            'jpg', 'jpeg' => str_starts_with($header, "\xff\xd8\xff"),
            'png' => str_starts_with($header, "\x89PNG\r\n\x1a\n"),
            'webp' => str_starts_with($header, 'RIFF') && substr($header, 8) === 'WEBP',
            default => false,
        };
    }

    private function rejectArchiveOperation(string $reason): never
    {
        Log::warning('Surat Tugas archive requires recovery.', ['letter_id' => $this->getKey(), 'reason_code' => $reason]);

        throw ValidationException::withMessages([
            'file_surat' => "Arsip Surat Tugas belum dapat dipulihkan. Unggah ulang berkas atau hubungi pengelola arsip ({$reason}).",
        ]);
    }

    public static function deleteUnreferencedFile(?string $path): void
    {
        if (! $path) {
            return;
        }

        try {
            PendingArchiveStagingService::safeDeleteSourceIfUnreferenced(
                'local',
                $path,
                static fn (string $p): bool => static::withTrashed()->where('file_surat_path', $p)->exists()
            );
        } catch (\Throwable $e) {
            // Cleanup failure must not turn a committed document into an API failure.
            Log::warning('Surat Tugas file cleanup failed.', ['exception' => $e->getMessage()]);
        }
    }

    public function taskType(): BelongsTo
    {
        return $this->belongsTo(\App\Modules\Kepegawaian\Models\StTaskType::class, 'task_type_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public static function loadExpenseTemplatesByCode(): array
    {
        if (! Schema::hasTable('st_expense_templates')) {
            return [];
        }

        $columns = Schema::hasColumn('st_expense_templates', 'short_label')
            ? ['code', 'name', 'short_label']
            : ['code', 'name'];

        $map = [];
        foreach (StExpenseTemplate::withTrashed()->get($columns) as $tpl) {
            $code = strtolower(trim((string) $tpl->code));
            $name = trim((string) $tpl->name);
            $shortLabel = trim((string) ($tpl->short_label ?? ''));
            if ($code !== '' && ($name !== '' || $shortLabel !== '')) {
                $meta = [
                    'name' => $name !== '' ? $name : $shortLabel,
                    'short_label' => $shortLabel !== '' ? $shortLabel : null,
                ];
                $map[$code] = $meta;
                $nameKey = strtolower($name);
                if ($nameKey !== '' && ! isset($map[$nameKey])) {
                    $map[$nameKey] = $meta;
                }
            }
        }

        return $map;
    }

    public static function loadExpenseNamesByCode(): array
    {
        $map = [];
        foreach (static::loadExpenseTemplatesByCode() as $code => $meta) {
            $map[$code] = $meta['name'];
        }

        return $map;
    }

    public function resolveSumberDanaLabel(?array $expenseByCode = null): ?string
    {
        $raw = trim((string) ($this->sumber_dana ?? ''));
        if ($raw === '') {
            return null;
        }

        $lower = strtolower($raw);
        if ($lower === 'other') {
            $other = trim((string) ($this->sumber_dana_other ?? ''));

            return $other !== '' ? $other : 'Lainnya';
        }

        $expenseByCode ??= static::loadExpenseTemplatesByCode();
        if (isset($expenseByCode[$lower])) {
            $entry = $expenseByCode[$lower];

            return is_array($entry) ? ($entry['name'] ?? null) : $entry;
        }

        return match ($lower) {
            'dipa' => 'DIPA Balai KSDA Kalimantan Timur (693614)',
            'folu_nc23', 'folu' => 'Dana Hibah FOLU Net Sink 2030 (NC 2&3)',
            'kideco', 'kja' => 'RKT Kerjasama PT Kideco Jaya Agung',
            'multi_jayantara', 'mja' => 'RKT Kerjasama PT Multi Jayantara Abadi',
            'cop' => 'Biaya Kerjasama COP (Centre for Orangutan Protection)',
            'tjiwi_kimia' => 'Anggaran PKS PT Pabrik Kertas Tjiwi Kimia Tbk',
            'bosf' => 'RKT Kerjasama Yayasan BOSF',
            'can' => 'Biaya Kerjasama CAN (Conservation Action Network)',
            'alert' => 'RKT Kerjasama ALeRT (Aliansi Lestari Rimba Terpadu)',
            'dl1' => 'DL 1 / Tanpa Biaya',
            default => $raw,
        };
    }

    public function resolveSumberDanaShortLabel(?array $expenseTemplatesByCode = null): ?string
    {
        $raw = trim((string) ($this->sumber_dana ?? ''));
        if ($raw === '') {
            return null;
        }

        $lower = strtolower($raw);
        if ($lower === 'other') {
            return 'Lainnya';
        }

        $expenseTemplatesByCode ??= static::loadExpenseTemplatesByCode();
        if (isset($expenseTemplatesByCode[$lower]) && is_array($expenseTemplatesByCode[$lower])) {
            $short = trim((string) ($expenseTemplatesByCode[$lower]['short_label'] ?? ''));
            if ($short !== '') {
                return $short;
            }
        }

        return match ($lower) {
            'dipa' => 'DIPA',
            'folu_nc23', 'folu' => 'FOLU',
            'kideco', 'kja' => 'KJA',
            'multi_jayantara', 'mja' => 'MJA',
            'cop' => 'COP',
            'tjiwi_kimia' => 'TJIWI',
            'bosf' => 'BOSF',
            'can' => 'CAN',
            'alert' => 'ALERT',
            'dl1' => 'DL 1',
            default => mb_substr($raw, 0, 20),
        };
    }

    public static function attachSumberDanaLabels(array $letters, ?array $expenseTemplatesByCode = null): array
    {
        $expenseTemplatesByCode ??= static::loadExpenseTemplatesByCode();

        return collect($letters)
            ->each(function (self $letter) use ($expenseTemplatesByCode): void {
                $letter->setAttribute('sumber_dana_label', $letter->resolveSumberDanaLabel($expenseTemplatesByCode));
                $letter->setAttribute('sumber_dana_short_label', $letter->resolveSumberDanaShortLabel($expenseTemplatesByCode));
            })
            ->values()
            ->all();
    }

    public function employees(): BelongsToMany
    {
        return $this->belongsToMany(
            Employee::class,
            'st_assignment_letter_employees',
            'assignment_letter_id',
            'employee_id'
        )
            ->using(AssignmentLetterEmployee::class)
            ->withPivot(['peran', 'tanggal_mulai', 'tanggal_selesai'])
            ->withTimestamps();
    }
}
