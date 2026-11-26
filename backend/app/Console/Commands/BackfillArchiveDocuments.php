<?php

namespace App\Console\Commands;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveFile;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Security\DriveAccess;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class BackfillArchiveDocuments extends Command
{
    protected $signature = 'drive:backfill-archive
                            {--module=all : Filter module (st, cuti, all)}
                            {--limit=100 : Max records to process per module}
                            {--dry-run : Simulasikan backfill tanpa menulis DB atau storage}';

    protected $description = 'Arsipkan dokumen resmi lama (Surat Tugas dan Cuti) secara idempoten ke BKSDA Drive';

    public function handle(): int
    {
        $connName = (string) config('database.default');
        $port = (int) (config("database.connections.{$connName}.port") ?? 0);
        if ($connName === 'pgsql' && $port === 5435 && ! app()->environment(['e2e', 'testing'])) {
            $this->error('REFUSED: drive:backfill-archive menolak target database dev port :5435.');

            return Command::FAILURE;
        }

        $module = (string) $this->option('module');
        $limit = max(1, (int) $this->option('limit'));
        $dryRun = (bool) $this->option('dry-run');

        if (! in_array($module, ['all', 'st', 'cuti'], true)) {
            $this->error("Modul tidak dikenal: {$module}. Gunakan st, cuti, atau all.");

            return Command::FAILURE;
        }

        $modeLabel = $dryRun ? 'DRY-RUN' : 'APPLY';
        $this->info("Memulai backfill arsip resmi [{$modeLabel}] (Modul: {$module}, Limit: {$limit})...");

        $archivedCount = 0;
        $skippedCount = 0;
        $manualReviewCount = 0;
        $missingFileCount = 0;

        // 1. Surat Tugas
        if ($module === 'all' || $module === 'st') {
            $this->line("\n[1/2] Memproses Surat Tugas...");
            $letters = AssignmentLetter::whereNotNull('file_surat_path')
                ->where('file_surat_path', '!=', '')
                ->limit($limit)
                ->get();

            foreach ($letters as $letter) {
                $alreadyArchived = DriveFile::withTrashed()
                    ->where('source_module', 'surat_tugas')
                    ->where('source_id', (string) $letter->id)
                    ->exists();

                if ($alreadyArchived) {
                    $skippedCount++;
                    continue;
                }
                if (! Storage::disk('local')->exists($letter->file_surat_path)) {
                    $missingFileCount++;
                    $skippedCount++;
                    continue;
                }

                $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $letter->id, $letter->created_by);
                if ($resolvedUnitId === null) {
                    $manualReviewCount++;
                    $this->warn("ST #{$letter->id}: kantor asal ambigu/kosong -> MANUAL_REVIEW_REQUIRED");
                }
                if (! $dryRun) {
                    ArchiveOfficialDocument::dispatchSync(
                        'surat_tugas',
                        $letter->id,
                        'local',
                        $letter->file_surat_path,
                        $letter->nomor_surat ? "ST-{$letter->nomor_surat}.pdf" : null,
                        $resolvedUnitId,
                        $letter->created_by
                    );
                }
                $archivedCount++;
            }
        }

        // 2. Cuti Pegawai (hanya pengajuan resmi DISETUJUI yang memiliki surat izin/scan final)
        if ($module === 'all' || $module === 'cuti') {
            $this->line("\n[2/2] Memproses Pengajuan Cuti (EmployeeLeaveRequest DISETUJUI)...");
            $leaves = EmployeeLeaveRequest::with(['employee.user', 'employee.location.parent'])
                ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                ->where(function ($q) {
                    $q->where(function ($q1) {
                        $q1->whereNotNull('scan_surat_izin_path')->where('scan_surat_izin_path', '!=', '');
                    })->orWhere(function ($q2) {
                        $q2->whereNotNull('scan_surat_path')->where('scan_surat_path', '!=', '');
                    });
                })
                ->limit($limit)
                ->get();

            foreach ($leaves as $leave) {
                $path = $leave->scan_surat_izin_path ?: $leave->scan_surat_path;
                if (! $path) {
                    $skippedCount++;
                    continue;
                }

                $alreadyArchived = DriveFile::withTrashed()
                    ->where('source_module', 'cuti')
                    ->where('source_id', (string) $leave->id)
                    ->exists();

                if ($alreadyArchived) {
                    $skippedCount++;
                    continue;
                }
                if (! Storage::disk('local')->exists($path)) {
                    $missingFileCount++;
                    $skippedCount++;
                    continue;
                }

                $ownerUserId = $leave->employee?->user?->id;
                $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId('cuti', $leave->id, $ownerUserId);
                if ($resolvedUnitId === null) {
                    $manualReviewCount++;
                    $this->warn("Cuti #{$leave->id}: kantor asal ambigu/kosong -> MANUAL_REVIEW_REQUIRED");
                }

                $targetName = $leave->scan_surat_izin_nama
                    ?: ($leave->nomor_pengajuan ? 'SK-Cuti-' . preg_replace('/[^A-Za-z0-9_\-.]/', '_', (string) $leave->nomor_pengajuan) . '.pdf' : null);

                if (! $dryRun) {
                    ArchiveOfficialDocument::dispatchSync(
                        'cuti',
                        $leave->id,
                        'local',
                        $path,
                        $targetName,
                        $resolvedUnitId,
                        $ownerUserId
                    );
                }
                $archivedCount++;
            }
        }

        $this->info("\nBackfill selesai [{$modeLabel}]! Diarsipkan: {$archivedCount}, Dilewati: {$skippedCount}, ManualReviewRequired: {$manualReviewCount}, FileHilang: {$missingFileCount}.");

        return Command::SUCCESS;
    }
}
