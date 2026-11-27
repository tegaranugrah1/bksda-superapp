<?php

namespace App\Console\Commands;

use App\Models\DriveFile;
use App\Models\DriveFolder;
use App\Models\DriveShare;
use App\Support\Security\DriveAccess;
use App\Support\Security\DrSecurityOutboxService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class PurgeDriveTrashCommand extends Command
{
    /**
     * The name and signature of the console command.
     */
    protected $signature = 'drive:purge-trash {--days=30 : Batas usia hari di sampah untuk dihapus permanen}';

    /**
     * The console command description.
     */
    protected $description = 'Hapus permanen berkas dan folder BKSDA Drive yang berada di sampah lebih dari 30 hari (Fase 2.7)';

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        if (\App\Support\Security\DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:purge-trash ditolak selama DR Recovery Gate terkunci.');

            return Command::FAILURE;
        }

        $days = (int) $this->option('days');
        $cutoff = now()->subDays($days);

        $this->info("Membersihkan sampah Drive yang dihapus sebelum: {$cutoff->toDateTimeString()}");

        // 1. Berkas Drive
        $trashedFiles = DriveFile::onlyTrashed()
            ->where('deleted_at', '<=', $cutoff)
            ->get();

        $purgedFiles = 0;
        foreach ($trashedFiles as $file) {
            if (DriveAccess::isProtectedOfficialArchive($file)) {
                Log::warning("PurgeDriveTrash: Melewati arsip kedinasan terproteksi DriveFile #{$file->id}.");
                continue;
            }
            try {
                // Hapus objek fisik dari disk storage drive; lewati forceDelete bila storage gagal agar tidak tercipta orphan object
                if ($file->s3_key && Storage::disk('drive')->exists($file->s3_key)) {
                    if (! Storage::disk('drive')->delete($file->s3_key)) {
                        Log::warning("Gagal menghapus objek S3 {$file->s3_key}: driver mengembalikan false.");
                        continue;
                    }
                }

                DB::transaction(function () use ($file): void {
                    $shareIds = DriveShare::where('file_id', $file->id)->pluck('id')->all();
                    $lockKeys = array_merge(["drive_file:{$file->id}"], array_map(static fn ($sid): string => "drive_share:{$sid}", $shareIds));
                    DrSecurityOutboxService::acquireWriterLocks($lockKeys);
                    if ($shareIds !== []) {
                        DriveShare::whereIn('id', $shareIds)->delete();
                        DrSecurityOutboxService::recordBulkSharesRevoked($shareIds, 'purge_drive_trash_file');
                    }
                    DB::table('drive_stars')->where('file_id', $file->id)->delete();
                    $file->forceDelete();
                });
                $purgedFiles++;
            } catch (\Throwable $e) {
                Log::warning("Gagal force delete DriveFile #{$file->id}: {$e->getMessage()}");
            }
        }

        // 2. Folder Drive
        $trashedFolders = DriveFolder::onlyTrashed()
            ->where('deleted_at', '<=', $cutoff)
            ->get();

        $purgedFolders = 0;
        // Purge folder lama beserta seluruh sub-tree & berkas turunannya secara atomik (lewati arsip resmi terproteksi)
        foreach ($trashedFolders as $folder) {
            if (DriveAccess::isProtectedOfficialArchive($folder) || DriveAccess::folderTreeContainsProtectedArchive($folder->id)) {
                Log::warning("PurgeDriveTrash: Melewati folder arsip kedinasan terproteksi DriveFolder #{$folder->id}.");
                continue;
            }
            try {
                $allFolderIds = array_merge(
                    [$folder->id],
                    DriveFolder::collectDescendantIds($folder->id, withTrashed: true)
                );
                $childFiles = DriveFile::withTrashed()
                    ->whereIn('folder_id', $allFolderIds)
                    ->get();

                $storageFailed = false;
                foreach ($childFiles as $file) {
                    if ($file->s3_key && Storage::disk('drive')->exists($file->s3_key)) {
                        if (! Storage::disk('drive')->delete($file->s3_key)) {
                            Log::warning("Gagal menghapus objek S3 {$file->s3_key}: driver mengembalikan false.");
                            $storageFailed = true;
                        }
                    }
                }

                if ($storageFailed) {
                    Log::warning("Lewati force delete DriveFolder #{$folder->id} karena sebagian objek S3 gagal dihapus.");
                    continue;
                }

                DB::transaction(function () use ($allFolderIds, $childFiles) {
                    $childFileIds = $childFiles->pluck('id')->all();
                    $fileShareIds = ! empty($childFileIds) ? DriveShare::whereIn('file_id', $childFileIds)->pluck('id')->all() : [];
                    $folderShareIds = DriveShare::whereIn('folder_id', $allFolderIds)->pluck('id')->all();
                    $lockKeys = array_merge(
                        array_map(static fn ($fid): string => "drive_folder:{$fid}", $allFolderIds),
                        array_map(static fn ($id): string => "drive_file:{$id}", $childFileIds),
                        array_map(static fn ($sid): string => "drive_share:{$sid}", array_merge($fileShareIds, $folderShareIds))
                    );
                    DrSecurityOutboxService::acquireWriterLocks($lockKeys);

                    if (! empty($childFileIds)) {
                        if ($fileShareIds !== []) {
                            DriveShare::whereIn('id', $fileShareIds)->delete();
                            DrSecurityOutboxService::recordBulkSharesRevoked($fileShareIds, 'purge_drive_trash_folder_files');
                        }
                        DB::table('drive_stars')->whereIn('file_id', $childFileIds)->delete();
                        foreach ($childFiles as $cf) {
                            DrSecurityOutboxService::record('drive_file.security_changed', 'drive_file', (int) $cf->id, [
                                'id' => (int) $cf->id,
                                's3_key' => $cf->s3_key,
                                'reason' => 'force_deleted',
                            ]);
                        }
                        DriveFile::withTrashed()->whereIn('id', $childFileIds)->forceDelete();
                    }

                    if ($folderShareIds !== []) {
                        DriveShare::whereIn('id', $folderShareIds)->delete();
                        DrSecurityOutboxService::recordBulkSharesRevoked($folderShareIds, 'purge_drive_trash_folders');
                    }
                    DB::table('drive_stars')->whereIn('folder_id', $allFolderIds)->delete();
                    foreach (array_reverse($allFolderIds) as $fid) {
                        DriveFolder::withTrashed()->where('id', $fid)->forceDelete();
                    }
                });
                $purgedFolders++;
            } catch (\Throwable $e) {
                Log::warning("Gagal force delete DriveFolder #{$folder->id}: {$e->getMessage()}");
            }
        }

        $this->info("Selesai: {$purgedFiles} berkas dan {$purgedFolders} folder dihapus permanen.");
        return Command::SUCCESS;
    }
}
