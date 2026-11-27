<?php

namespace App\Console\Commands;

use App\Models\DriveUpload;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class CleanupDriveUploadsCommand extends Command
{
    /**
     * The name and signature of the console command.
     */
    protected $signature = 'drive:cleanup-uploads';

    /**
     * The console command description.
     */
    protected $description = 'Bersihkan sesi upload BKSDA Drive yang kedaluwarsa atau ditinggal (Fase 2.7)';

    /**
     * Execute the console command.
     */
    public function handle(): int
    {
        if (\App\Support\Security\DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:cleanup-uploads ditolak selama DR Recovery Gate terkunci.');

            return Command::FAILURE;
        }

        $expiredUploads = DriveUpload::whereIn('status', ['initiated', 'completing'])
            ->where('expires_at', '<', now())
            ->get();

        $count = $expiredUploads->count();
        $this->info("Menemukan {$count} sesi upload/reservasi kedaluwarsa.");

        if ($count === 0) {
            return Command::SUCCESS;
        }

        $s3Client = null;
        try {
            $s3Client = Storage::disk('drive')->getClient();
        } catch (\Throwable $e) {
            // Jika drive disk bukan S3 atau mock, client mungkin tidak tersedia
        }

        $aborted = 0;
        foreach ($expiredUploads as $upload) {
            try {
                // Pastikan arsip resmi yang baru tercommit tepat sebelum cutoff tidak pernah dihapus.
                $committedArchiveExists = $upload->s3_key
                    && \App\Models\DriveFile::withTrashed()->where('s3_key', $upload->s3_key)->exists();
                if ($committedArchiveExists) {
                    $upload->update(['status' => $upload->isSystemReservation() ? 'completed' : 'aborted']);
                    continue;
                }

                $targetKey = $upload->staging_s3_key ?: $upload->s3_key;

                // 1. Abort S3 Multipart Upload jika ada upload_id
                if ($upload->upload_id && $s3Client && $targetKey) {
                    try {
                        $s3Client->abortMultipartUpload([
                            'Bucket' => config('filesystems.disks.drive.bucket', 'bksda-drive'),
                            'Key' => $targetKey,
                            'UploadId' => $upload->upload_id,
                        ]);
                    } catch (\Throwable $e) {
                        Log::debug("S3 AbortMultipartUpload failed or not found: {$e->getMessage()}");
                    }
                }

                // 2. Hapus file parsial/staging jika ada di disk & tidak direferensikan DriveFile mana pun
                try {
                    if ($upload->staging_s3_key
                        && ! \App\Models\DriveFile::withTrashed()->where('s3_key', $upload->staging_s3_key)->exists()
                        && Storage::disk('drive')->exists($upload->staging_s3_key)) {
                        Storage::disk('drive')->delete($upload->staging_s3_key);
                    }
                    if ($upload->s3_key
                        && $upload->s3_key !== $upload->staging_s3_key
                        && ! \App\Models\DriveFile::withTrashed()->where('s3_key', $upload->s3_key)->exists()
                        && Storage::disk('drive')->exists($upload->s3_key)) {
                        Storage::disk('drive')->delete($upload->s3_key);
                    }
                } catch (\Throwable $e) {
                    // Abaikan
                }

                // 3. Update status jadi aborted
                $upload->update(['status' => 'aborted']);
                $aborted++;
            } catch (\Throwable $e) {
                Log::warning("Gagal membersihkan upload Drive #{$upload->id}: {$e->getMessage()}");
            }
        }

        $this->info("Berhasil membatalkan dan membersihkan {$aborted} sesi upload kedaluwarsa.");
        return Command::SUCCESS;
    }
}
