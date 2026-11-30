<?php

namespace App\Console\Commands;

use App\Jobs\ArchiveOfficialDocument;
use App\Models\DriveArchivePending;
use App\Models\DriveFile;
use App\Modules\Kepegawaian\Models\EmployeeLeaveRequest;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use App\Support\Archive\AssignmentDocumentValidator;
use App\Support\Archive\PendingArchiveStagingService;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DriveAccess;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class BackfillArchiveDocuments extends Command
{
    protected $signature = 'drive:backfill-archive
                            {--module=all : Filter module (st, cuti, all)}
                            {--limit=100 : Max records to process per module}
                            {--dry-run : Simulasikan backfill tanpa menulis DB atau storage}
                            {--target-env= : Identitas environment target eksplisit}
                            {--target-host= : Identitas host database target eksplisit}
                            {--target-port= : Identitas port database target eksplisit}
                            {--target-db= : Identitas nama database target eksplisit}
                            {--confirm-target= : Token konfirmasi production (<env>:<host>:<port>:<db>)}
                            {--plan-checksum= : Checksum rencana opsional/production untuk backfill}';

    protected $description = 'Arsipkan dokumen resmi lama dan arsip tertunda (Surat Tugas dan Cuti) secara idempoten ke BKSDA Drive';

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');

        try {
            $verifiedTarget = TargetEnvironmentGuard::assertPreConnection('drive:backfill-archive', $this->options(), ! $dryRun);
            TargetEnvironmentGuard::assertRuntimeIdentity('drive:backfill-archive', $verifiedTarget);
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return Command::FAILURE;
        }

        if (DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:backfill-archive diblokir saat DR Recovery Gate aktif.');

            return Command::FAILURE;
        }

        $module = (string) $this->option('module');
        $limit = max(1, (int) $this->option('limit'));

        if (! in_array($module, ['all', 'st', 'cuti'], true)) {
            $this->error("Modul tidak dikenal: {$module}. Gunakan st, cuti, atau all.");

            return Command::FAILURE;
        }

        $modeLabel = $dryRun ? 'DRY-RUN' : 'APPLY';
        $this->info("Memulai backfill arsip resmi [{$modeLabel}] (Modul: {$module}, Limit: {$limit})...");

        $candidates = [];
        $pendingCoveredLatestSha = [];
        $staleMarkedIds = [];
        $recoveryPendingIds = [];
        $skippedCount = 0;
        $manualReviewCount = 0;
        $missingFileCount = 0;

        // Prioritize recoverable archive intents in source revision order.
        if (Schema::hasTable('drive_archive_pending')) {
            $hasSeqCol = Schema::hasColumn('drive_archive_pending', 'source_revision_seq');
            $pendingQuery = DriveArchivePending::query()
                ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES);
            if ($hasSeqCol) {
                $pendingQuery->orderBy('source_revision_seq')->orderBy('id');
            } else {
                $pendingQuery->orderBy('id');
            }
            $pendingQuery->limit($limit);

            if ($module === 'st') {
                $pendingQuery->where('source_module', 'surat_tugas');
            } elseif ($module === 'cuti') {
                $pendingQuery->where('source_module', 'cuti');
            }

            foreach ($pendingQuery->get() as $pending) {
                $resolved = $this->resolveLivePendingSource($pending);
                if (! $resolved['fresh']) {
                    if ($resolved['needs_recovery'] ?? false) {
                        $recoveryPendingIds[] = (int) $pending->id;
                        continue;
                    }
                    $staleMarkedIds[] = [
                        'pending_id' => (int) $pending->id,
                        'source_module' => $pending->source_module,
                        'source_id' => $pending->source_id,
                    ];
                    continue;
                }

                $key = "{$pending->source_module}:{$pending->source_id}";
                $pendingSha = (string) $resolved['sha256'];
                if ($pending->is_latest_source_revision ?? true) {
                    $pendingCoveredLatestSha[$key] = strtolower($pendingSha);
                }
                $candidates[] = [
                    'source_module' => $pending->source_module,
                    'source_id' => (string) $pending->source_id,
                    'source_path' => (string) $resolved['path'],
                    'target_name' => $resolved['target_name'] ?? $pending->target_name,
                    'unit_id' => $resolved['unit_id'] ?? ($pending->owning_office_unit_id ?? $pending->unit_id),
                    'user_id' => $resolved['user_id'] ?? null,
                    'source_sha256' => $pendingSha,
                    'source_revision_seq' => $hasSeqCol ? (int) $pending->source_revision_seq : null,
                    'allow_historical_pending' => (bool) ($resolved['allow_historical_pending'] ?? false),
                    'reason' => $pending->status === DriveArchivePending::STATUS_PENDING_QUOTA ? 'retry_pending_quota' : 'retry_pending_delivery',
                ];
            }
        }

        // 1. Surat Tugas (DEF-06: hanya status resmi OFFICIAL_STATUSES, tolak draft/pending/rejected)
        if ($module === 'all' || $module === 'st') {
            $this->line("\n[1/2] Memeriksa Surat Tugas...");
            $letters = AssignmentLetter::whereNotNull('file_surat_path')
                ->where('file_surat_path', '!=', '')
                ->whereIn(DB::raw('LOWER(status)'), AssignmentLetter::OFFICIAL_STATUSES)
                ->orderBy('id')
                ->limit($limit)
                ->get();

            foreach ($letters as $letter) {
                $seenKey = "surat_tugas:{$letter->id}";
                if (! Storage::disk('local')->exists($letter->file_surat_path)) {
                    $missingFileCount++;
                    $skippedCount++;
                    continue;
                }

                $extension = pathinfo($letter->file_surat_path, PATHINFO_EXTENSION);
                $liveSha = AssignmentDocumentValidator::validatedSha256('local', $letter->file_surat_path, $extension);
                if ($liveSha === null) {
                    $this->warn("ST #{$letter->id}: st_archive_recovery_required");
                    $skippedCount++;
                    continue;
                }
                if (($pendingCoveredLatestSha[$seenKey] ?? null) === $liveSha) {
                    continue;
                }
                $current = DriveFile::withTrashed()
                    ->where('source_module', 'surat_tugas')
                    ->where('source_id', (string) $letter->id)
                    ->where('is_current_archive', true)
                    ->first();

                if ($current && $liveSha !== null && hash_equals(strtolower((string) $current->content_sha256), $liveSha)) {
                    $hasNewerPending = isset($pendingCoveredLatestSha[$seenKey]);
                    if (! $hasNewerPending && ! $current->trashed() && $current->is_locked_archive
                        && ArchiveOfficialDocument::computeDiskFileSha256('drive', (string) $current->s3_key) === $liveSha) {
                        $skippedCount++;
                        continue;
                    }
                }

                $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $letter->id, $letter->created_by);
                if ($resolvedUnitId === null) {
                    $manualReviewCount++;
                    $this->warn("ST #{$letter->id}: kantor asal ambigu/kosong -> MANUAL_REVIEW_REQUIRED");
                }

                $pendingCoveredLatestSha[$seenKey] = strtolower((string) $liveSha);
                $candidates[] = [
                    'source_module' => 'surat_tugas',
                    'source_id' => (string) $letter->id,
                    'source_path' => (string) $letter->file_surat_path,
                    'target_name' => ($letter->nomor_surat ? "ST-{$letter->nomor_surat}" : 'dasar-surat').'.'.$extension,
                    'unit_id' => $resolvedUnitId,
                    'user_id' => $letter->created_by,
                    'source_sha256' => (string) $liveSha,
                    'source_revision_seq' => null,
                    'allow_historical_pending' => false,
                    'reason' => $current ? 'source_revision_update' : 'initial_backfill',
                ];
            }
        }

        // 2. Cuti Pegawai (hanya pengajuan resmi DISETUJUI yang memiliki surat izin/scan final)
        if ($module === 'all' || $module === 'cuti') {
            $this->line("\n[2/2] Memeriksa Pengajuan Cuti (EmployeeLeaveRequest DISETUJUI)...");
            $leaves = EmployeeLeaveRequest::with(['employee.user', 'employee.location.parent'])
                ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                ->where(function ($q) {
                    $q->where(function ($q1) {
                        $q1->whereNotNull('scan_surat_izin_path')->where('scan_surat_izin_path', '!=', '');
                    })->orWhere(function ($q2) {
                        $q2->whereNotNull('scan_surat_path')->where('scan_surat_path', '!=', '');
                    });
                })
                ->orderBy('id')
                ->limit($limit)
                ->get();

            foreach ($leaves as $leave) {
                $seenKey = "cuti:{$leave->id}";
                $path = $leave->scan_surat_izin_path ?: $leave->scan_surat_path;
                if (! $path || ! Storage::disk('local')->exists($path)) {
                    $missingFileCount++;
                    $skippedCount++;
                    continue;
                }

                $liveSha = ArchiveOfficialDocument::computeDiskFileSha256('local', $path);
                if ($liveSha !== null && ($pendingCoveredLatestSha[$seenKey] ?? null) === strtolower($liveSha)) {
                    continue;
                }
                $current = DriveFile::withTrashed()
                    ->where('source_module', 'cuti')
                    ->where('source_id', (string) $leave->id)
                    ->where('is_current_archive', true)
                    ->first();

                if ($current && $liveSha !== null && hash_equals(strtolower((string) $current->content_sha256), $liveSha)) {
                    $hasNewerPending = isset($pendingCoveredLatestSha[$seenKey]);
                    if (! $hasNewerPending) {
                        $skippedCount++;
                        continue;
                    }
                }

                $ownerUserId = $leave->employee?->user?->id;
                $resolvedUnitId = DriveAccess::resolveArchiveOfficeUnitId('cuti', $leave->id, $ownerUserId);
                if ($resolvedUnitId === null) {
                    $manualReviewCount++;
                    $this->warn("Cuti #{$leave->id}: kantor asal ambigu/kosong -> MANUAL_REVIEW_REQUIRED");
                }

                $targetName = $leave->scan_surat_izin_nama
                    ?: ($leave->nomor_pengajuan ? 'SK-Cuti-' . preg_replace('/[^A-Za-z0-9_\-.]/', '_', (string) $leave->nomor_pengajuan) . '.pdf' : null);

                $pendingCoveredLatestSha[$seenKey] = strtolower((string) $liveSha);
                $candidates[] = [
                    'source_module' => 'cuti',
                    'source_id' => (string) $leave->id,
                    'source_path' => (string) $path,
                    'target_name' => $targetName,
                    'unit_id' => $resolvedUnitId,
                    'user_id' => $ownerUserId,
                    'source_sha256' => (string) $liveSha,
                    'source_revision_seq' => null,
                    'allow_historical_pending' => false,
                    'reason' => $current ? 'source_revision_update' : 'initial_backfill',
                ];
            }
        }

        $planMutations = [
            'candidates' => array_map(static fn (array $c): array => [
                'source_module' => $c['source_module'],
                'source_id' => $c['source_id'],
                'unit_id' => $c['unit_id'],
                'source_sha256' => $c['source_sha256'],
                'source_revision_seq' => $c['source_revision_seq'],
                'reason' => $c['reason'],
            ], $candidates),
            'stale_pending' => $staleMarkedIds,
            'recovery_required_pending' => $recoveryPendingIds,
        ];
        $canonicalPlan = TargetEnvironmentGuard::buildCanonicalPlan(
            'drive:backfill-archive',
            'archive_backfill',
            $verifiedTarget,
            $planMutations,
            ['module' => $module, 'limit' => $limit, 'dr_gate_locked' => false]
        );
        $planChecksum = TargetEnvironmentGuard::computePlanChecksum($canonicalPlan);

        if ($dryRun) {
            $this->line(json_encode([
                'action' => 'dry_run',
                'plan_checksum' => $planChecksum,
                'candidate_count' => count($candidates),
                'stale_pending_count' => count($staleMarkedIds),
                'recovery_required_count' => count($recoveryPendingIds),
                'skipped_count' => $skippedCount,
                'manual_review_count' => $manualReviewCount,
                'missing_file_count' => $missingFileCount,
            ], JSON_UNESCAPED_SLASHES));
            $this->info("\nBackfill selesai [DRY-RUN]! Kandidat: " . count($candidates) . ", StalePending: " . count($staleMarkedIds) . ", Dilewati: {$skippedCount}, ManualReviewRequired: {$manualReviewCount}, FileHilang: {$missingFileCount}.");

            return Command::SUCCESS;
        }

        try {
            TargetEnvironmentGuard::verifyPlanChecksumIfRequired(
                'drive:backfill-archive',
                $canonicalPlan,
                (string) ($this->option('plan-checksum') ?? '')
            );
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return Command::FAILURE;
        }

        if (Schema::hasTable('drive_archive_pending') && $staleMarkedIds !== []) {
            $ids = array_column($staleMarkedIds, 'pending_id');
            DriveArchivePending::whereIn('id', $ids)->update([
                'status' => DriveArchivePending::STATUS_SUPERSEDED,
                'failure_reason' => 'stale_source_superseded',
                'updated_at' => now(),
            ]);
        }

        if ($recoveryPendingIds !== []) {
            DriveArchivePending::whereIn('id', $recoveryPendingIds)->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                ->update(['failure_reason' => 'st_archive_recovery_required']);
        }

        $archivedCount = 0;
        $stillPendingCount = 0;

        foreach ($candidates as $c) {
            $seq = $c['source_revision_seq'] ?? null;
            if ($seq === null && $c['reason'] === 'source_revision_update') {
                $seq = PendingArchiveStagingService::allocateSourceRevisionSeq($c['source_module'], $c['source_id']);
            }

            ArchiveOfficialDocument::dispatchSync(
                $c['source_module'],
                $c['source_id'],
                'local',
                $c['source_path'],
                $c['target_name'],
                $c['unit_id'],
                $c['user_id'],
                true,
                'archive',
                $c['reason'],
                $c['source_sha256'] !== '' ? $c['source_sha256'] : null,
                $seq,
                (bool) ($c['allow_historical_pending'] ?? false)
            );

            $stillPendingQuery = Schema::hasTable('drive_archive_pending')
                ? DriveArchivePending::where('source_module', $c['source_module'])
                    ->where('source_id', $c['source_id'])
                    ->whereIn('status', DriveArchivePending::RECOVERABLE_STATUSES)
                : null;
            if ($stillPendingQuery && $seq !== null && Schema::hasColumn('drive_archive_pending', 'source_revision_seq')) {
                $stillPendingQuery->where('source_revision_seq', $seq);
            }
            $stillPending = $stillPendingQuery ? $stillPendingQuery->exists() : false;
            if ($stillPending) {
                $stillPendingCount++;
            } else {
                $archive = DriveFile::where('source_module', $c['source_module'])->where('source_id', $c['source_id'])
                    ->where('content_sha256', $c['source_sha256'])->when($seq !== null, fn ($q) => $q->where('source_revision_seq', $seq))
                    ->first();
                if ($archive) {
                    $archivedCount++;
                } else {
                    $skippedCount++;
                }
            }
        }

        $this->info("\nBackfill selesai [{$modeLabel}]! Diarsipkan: {$archivedCount}, MasihTertunda: {$stillPendingCount}, Dilewati: {$skippedCount}, ManualReviewRequired: {$manualReviewCount}, FileHilang: {$missingFileCount}.");

        return Command::SUCCESS;
    }

    /**
     * @return array{fresh: bool, path?: string, target_name?: ?string, unit_id?: ?int, user_id?: ?int, sha256?: string, allow_historical_pending?: bool}
     */
    private function resolveLivePendingSource(DriveArchivePending $pending): array
    {
        $stagedPath = ! empty($pending->staging_path) ? (string) $pending->staging_path : null;
        $hasValidStaging = false;
        $stagedSha = null;
        if ($stagedPath !== null && Storage::disk('local')->exists($stagedPath)) {
            $stagedSha = $pending->source_module === 'surat_tugas'
                ? AssignmentDocumentValidator::validatedSha256('local', $stagedPath, pathinfo($pending->source_path, PATHINFO_EXTENSION))
                : ArchiveOfficialDocument::computeDiskFileSha256('local', $stagedPath);
            $expectedSha = $pending->staging_sha256 ?: $pending->expected_source_sha256;
            if ($stagedSha !== null && (! $expectedSha || hash_equals(strtolower((string) $expectedSha), $stagedSha))) {
                $hasValidStaging = true;
            }
        }

        if ($pending->source_module === 'cuti' && ctype_digit((string) $pending->source_id)) {
            $leave = EmployeeLeaveRequest::with(['employee.user', 'employee.location.parent'])
                ->withTrashed()
                ->find((int) $pending->source_id);
            if (! $leave) {
                return ['fresh' => false];
            }
            $isApproved = in_array(strtoupper((string) $leave->status), ['DISETUJUI', 'APPROVED'], true);
            if (! $isApproved && ! $leave->hasLockedOfficialArchive()) {
                return ['fresh' => false];
            }

            $ownerUserId = $leave->employee?->user?->id;
            $unitId = $pending->owning_office_unit_id ?? DriveAccess::resolveArchiveOfficeUnitId('cuti', $leave->id, $ownerUserId) ?? $pending->unit_id;
            $targetName = $pending->target_name
                ?: ($leave->scan_surat_izin_nama ?: ($leave->nomor_pengajuan ? 'SK-Cuti-' . preg_replace('/[^A-Za-z0-9_\-.]/', '_', (string) $leave->nomor_pengajuan) . '.pdf' : null));

            if ($hasValidStaging) {
                return [
                    'fresh' => true,
                    'path' => $stagedPath,
                    'target_name' => $targetName,
                    'unit_id' => $unitId ? (int) $unitId : null,
                    'user_id' => $ownerUserId ? (int) $ownerUserId : null,
                    'sha256' => (string) $stagedSha,
                    'allow_historical_pending' => true,
                ];
            }

            if ($leave->trashed()) {
                return ['fresh' => false];
            }
            $livePath = $leave->scan_surat_izin_path ?: $leave->scan_surat_path;
            if (! $livePath || ! Storage::disk('local')->exists($livePath)) {
                return ['fresh' => false];
            }
            $liveSha = ArchiveOfficialDocument::computeDiskFileSha256('local', $livePath);
            if ($liveSha === null) {
                return ['fresh' => false];
            }
            if ($pending->expected_source_sha256 && ! hash_equals(strtolower((string) $pending->expected_source_sha256), $liveSha)) {
                return ['fresh' => false];
            }

            return [
                'fresh' => true,
                'path' => $livePath,
                'target_name' => $targetName,
                'unit_id' => $unitId ? (int) $unitId : null,
                'user_id' => $ownerUserId ? (int) $ownerUserId : null,
                'sha256' => $liveSha,
                'allow_historical_pending' => false,
            ];
        }

        if ($pending->source_module === 'surat_tugas') {
            $letter = AssignmentLetter::withTrashed()->find($pending->source_id);
            if (! $letter) {
                return ['fresh' => false];
            }
            $isOfficial = in_array(strtolower((string) $letter->status), AssignmentLetter::OFFICIAL_STATUSES, true);
            if (! $isOfficial) {
                return ['fresh' => false];
            }

            $unitId = $pending->owning_office_unit_id ?? DriveAccess::resolveArchiveOfficeUnitId('surat_tugas', $letter->id, $letter->created_by) ?? $pending->unit_id;
            $extension = pathinfo($pending->source_path, PATHINFO_EXTENSION);
            $targetName = $pending->target_name ?: ($letter->nomor_surat ? "ST-{$letter->nomor_surat}" : 'dasar-surat').'.'.$extension;

            if ($hasValidStaging) {
                return [
                    'fresh' => true,
                    'path' => $stagedPath,
                    'target_name' => $targetName,
                    'unit_id' => $unitId ? (int) $unitId : null,
                    'user_id' => $letter->created_by ? (int) $letter->created_by : null,
                    'sha256' => (string) $stagedSha,
                    'allow_historical_pending' => true,
                ];
            }

            $livePath = (string) $letter->file_surat_path;
            if ($letter->trashed() || $livePath === '' || $livePath !== $pending->source_path) {
                return ['fresh' => false, 'needs_recovery' => true];
            }
            $liveSha = AssignmentDocumentValidator::validatedSha256('local', $livePath, $extension);
            if ($liveSha === null || ! is_string($pending->expected_source_sha256)
                || ! hash_equals(strtolower($pending->expected_source_sha256), $liveSha)) {
                return ['fresh' => false, 'needs_recovery' => true];
            }

            return [
                'fresh' => true,
                'path' => $livePath,
                'target_name' => $targetName,
                'unit_id' => $unitId ? (int) $unitId : null,
                'user_id' => $letter->created_by ? (int) $letter->created_by : null,
                'sha256' => $liveSha,
                'allow_historical_pending' => false,
            ];
        }

        return ['fresh' => false];
    }
}
