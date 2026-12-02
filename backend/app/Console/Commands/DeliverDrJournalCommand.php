<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DrTimestamp;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Pengirim batch outbox keamanan DR ke external object storage (dr_journal) dengan hash-chain & HMAC online (DEC-04a).
 */
class DeliverDrJournalCommand extends Command
{
    protected $signature = 'drive:dr-deliver-journal
                            {--once : Jalankan satu siklus pengosongan seluruh outbox pending}
                            {--limit=200 : Jumlah maksimal event per objek batch}
                            {--disk=dr_journal : Nama disk Filesystem tujuan jurnal DR}
                            {--seal-checkpoint : Terbitkan sealed checkpoint eksternal jika seluruh outbox telah terkirim}
                            {--signing-key-file= : Path file kunci HMAC online DRIVE_DR_JOURNAL_SIGNING_KEY}
                            {--key-id= : Identitas key_id aktif untuk rotasi kunci}';

    protected $description = 'Kirim event outbox keamanan DR secara terurut dan bertanda tangan HMAC ke object storage eksternal.';

    public function handle(): int
    {
        if (DrRecoveryGate::isLocked()) {
            $this->error('FAIL-CLOSED: drive:dr-deliver-journal ditolak selama DR Recovery Gate terkunci.');

            return self::FAILURE;
        }

        if (! Schema::hasTable('dr_security_outbox') || ! Schema::hasTable('dr_journal_watermarks')) {
            $this->error('FAIL-CLOSED: Tabel dr_security_outbox / dr_journal_watermarks belum dimigrasi.');

            return self::FAILURE;
        }

        $diskName = trim((string) ($this->option('disk') ?: 'dr_journal'));
        if (! $this->isDiskConfigured($diskName)) {
            $this->error("FAIL-CLOSED: Konfigurasi disk jurnal '{$diskName}' belum lengkap (bucket/endpoint kosong).");

            return self::FAILURE;
        }

        try {
            $keyInfo = DrSecurityOutboxService::resolveAndValidateJournalSigningKey(
                $this->option('signing-key-file') ? (string) $this->option('signing-key-file') : null,
                $this->option('key-id') ? (string) $this->option('key-id') : null
            );
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $signingKey = $keyInfo['key'];
        $keyId = $keyInfo['key_id'];
        $limit = max(1, min(1000, (int) $this->option('limit')));
        $disk = Storage::disk($diskName);

        $deliveredCount = 0;
        $recoveredCount = 0;
        $batchesWritten = 0;

        try {
            // 1. Recovery batch berstatus 'delivering' jika penulisan eksternal sebelumnya berhasil namun ack lokal gagal
            $recoveredCount = $this->recoverInFlightDeliveries($disk, $signingKey, $keyId);

            // 2. Klaim & kirim seluruh event pending dalam batch terurut tanpa menahan lock selama S3 I/O
            do {
                $claimed = $this->claimNextPendingBatch($limit, $keyId);
                if ($claimed === null) {
                    break;
                }

                $this->writeAndVerifyExternalBatch($disk, $claimed, $signingKey, $keyId);
                $this->acknowledgeDeliveredBatch($claimed['object_key'], $claimed['to_seq'], $claimed['last_event_hash']);

                $deliveredCount += count($claimed['events']);
                $batchesWritten++;
            } while ((bool) $this->option('once'));

            $checkpointResult = null;
            if ((bool) $this->option('seal-checkpoint')) {
                $checkpointResult = $this->sealCheckpoint($disk, $signingKey, $keyId);
            }
        } catch (\Throwable $e) {
            $this->error("FAIL-CLOSED [journal_delivery_failed]: {$e->getMessage()}");

            return self::FAILURE;
        }

        $this->line(json_encode([
            'action' => 'deliver_dr_journal',
            'disk' => $diskName,
            'key_id' => $keyId,
            'recovered_events' => $recoveredCount,
            'delivered_events' => $deliveredCount,
            'batches_written' => $batchesWritten,
            'sealed_checkpoint' => $checkpointResult,
        ], JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function isDiskConfigured(string $diskName): bool
    {
        $cfg = config("filesystems.disks.{$diskName}");
        if (! is_array($cfg)) {
            return false;
        }

        $configured = match ((string) ($cfg['driver'] ?? '')) {
            'local' => trim((string) ($cfg['root'] ?? '')) !== '',
            's3' => trim((string) ($cfg['bucket'] ?? '')) !== '' && trim((string) ($cfg['endpoint'] ?? '')) !== '',
            default => false,
        };
        if ($configured) {
            return true;
        }

        if (app()->runningUnitTests()) {
            try {
                return Storage::disk($diskName)->getAdapter() instanceof \League\Flysystem\Local\LocalFilesystemAdapter;
            } catch (\Throwable) {
                return false;
            }
        }

        return false;
    }

    private function recoverInFlightDeliveries($disk, string $signingKey, string $fallbackKeyId): int
    {
        $inFlight = DB::table('dr_security_outbox')
            ->where('status', 'delivering')
            ->orderBy('journal_seq')
            ->get();

        if ($inFlight->isEmpty()) {
            return 0;
        }

        $recovered = 0;
        foreach ($inFlight->groupBy('journal_object_key') as $objectKey => $rows) {
            $key = (string) $objectKey;
            $firstRow = $rows->first();
            $lastRow = $rows->last();
            $batchKeyId = (string) ($firstRow->journal_key_id ?: $fallbackKeyId);

            $alreadyVerifiedExternal = false;
            if ($key !== '' && $disk->exists($key)) {
                $raw = (string) $disk->get($key);
                $decoded = json_decode($raw, true);
                if (is_array($decoded) && $this->verifyBatchPayload($decoded, [$batchKeyId => $signingKey])) {
                    $alreadyVerifiedExternal = true;
                }
            }

            if ($alreadyVerifiedExternal) {
                $wm = $disk->exists('watermarks/latest.json')
                    ? json_decode((string) $disk->get('watermarks/latest.json'), true)
                    : null;
                if (! is_array($wm) || (int) ($wm['last_journal_seq'] ?? 0) < (int) $lastRow->journal_seq) {
                    $this->writeLatestExternalWatermark(
                        $disk,
                        (int) $lastRow->journal_seq,
                        (string) $lastRow->event_hash,
                        $key,
                        $signingKey,
                        $batchKeyId
                    );
                }
            } else {
                $events = [];
                foreach ($rows as $r) {
                    $events[] = [
                        'journal_seq' => (int) $r->journal_seq,
                        'outbox_id' => (int) $r->id,
                        'event_uuid' => (string) $r->event_uuid,
                        'event_type' => (string) $r->event_type,
                        'aggregate_type' => (string) $r->aggregate_type,
                        'aggregate_id' => (string) $r->aggregate_id,
                        'actor_user_id' => $r->actor_user_id !== null ? (int) $r->actor_user_id : null,
                        'payload' => json_decode((string) $r->payload_json, true) ?: [],
                        'payload_sha256' => (string) $r->payload_sha256,
                        'prev_event_hash' => (string) $r->prev_event_hash,
                        'event_hash' => (string) $r->event_hash,
                        'created_at' => DrTimestamp::toUtcIso8601((string) $r->created_at),
                    ];
                }

                $this->writeAndVerifyExternalBatch($disk, [
                    'object_key' => $key,
                    'from_seq' => (int) $firstRow->journal_seq,
                    'to_seq' => (int) $lastRow->journal_seq,
                    'prev_batch_hash' => (string) $firstRow->prev_event_hash,
                    'last_event_hash' => (string) $lastRow->event_hash,
                    'events' => $events,
                ], $signingKey, $batchKeyId);
            }

            $this->acknowledgeDeliveredBatch($key, (int) $lastRow->journal_seq, (string) $lastRow->event_hash);
            $recovered += $rows->count();
        }

        return $recovered;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function claimNextPendingBatch(int $limit, string $keyId): ?array
    {
        return DB::transaction(function () use ($limit, $keyId): ?array {
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('SELECT pg_advisory_xact_lock(7042005)');
            }

            $watermark = $this->lockOrInitWatermark();

            $rows = DB::table('dr_security_outbox')
                ->where('status', 'pending')
                ->orderBy('id')
                ->limit($limit)
                ->lockForUpdate()
                ->get();

            if ($rows->isEmpty()) {
                return null;
            }

            $seq = (int) $watermark->last_journal_seq;
            $prevHash = (string) $watermark->last_event_hash;
            $firstPrevHash = $prevHash;
            $fromSeq = $seq + 1;
            $events = [];
            $maxOutboxId = (int) $watermark->last_delivered_outbox_id;

            foreach ($rows as $row) {
                $seq++;
                $eventHash = DrSecurityOutboxService::computeEventHash(
                    $seq,
                    (string) $row->event_uuid,
                    (string) $row->event_type,
                    (string) $row->payload_sha256,
                    $prevHash
                );

                $events[] = [
                    'journal_seq' => $seq,
                    'outbox_id' => (int) $row->id,
                    'event_uuid' => (string) $row->event_uuid,
                    'event_type' => (string) $row->event_type,
                    'aggregate_type' => (string) $row->aggregate_type,
                    'aggregate_id' => (string) $row->aggregate_id,
                    'actor_user_id' => $row->actor_user_id !== null ? (int) $row->actor_user_id : null,
                    'payload' => json_decode((string) $row->payload_json, true) ?: [],
                    'payload_sha256' => (string) $row->payload_sha256,
                    'prev_event_hash' => $prevHash,
                    'event_hash' => $eventHash,
                    'created_at' => DrTimestamp::toUtcIso8601((string) $row->created_at),
                ];

                $prevHash = $eventHash;
                $maxOutboxId = max($maxOutboxId, (int) $row->id);
            }

            $toSeq = $seq;
            $lastEventHash = $prevHash;
            $objectKey = sprintf('batches/seq-%012d-%012d-%s.json', $fromSeq, $toSeq, substr($lastEventHash, 0, 12));

            foreach ($events as $ev) {
                DB::table('dr_security_outbox')
                    ->where('id', $ev['outbox_id'])
                    ->update([
                        'status' => 'delivering',
                        'journal_seq' => $ev['journal_seq'],
                        'prev_event_hash' => $ev['prev_event_hash'],
                        'event_hash' => $ev['event_hash'],
                        'journal_object_key' => $objectKey,
                        'journal_key_id' => $keyId,
                        'delivery_attempts' => DB::raw('delivery_attempts + 1'),
                        'updated_at' => now(),
                    ]);
            }

            DB::table('dr_journal_watermarks')
                ->where('id', 1)
                ->update([
                    'last_journal_seq' => $toSeq,
                    'last_event_hash' => $lastEventHash,
                    'last_delivered_outbox_id' => $maxOutboxId,
                    'active_key_id' => $keyId,
                    'updated_at' => now(),
                ]);

            return [
                'object_key' => $objectKey,
                'from_seq' => $fromSeq,
                'to_seq' => $toSeq,
                'prev_batch_hash' => $firstPrevHash,
                'last_event_hash' => $lastEventHash,
                'events' => $events,
            ];
        });
    }

    /**
     * @param  array<string, mixed>  $claimed
     */
    private function writeAndVerifyExternalBatch($disk, array $claimed, string $signingKey, string $keyId): void
    {
        $batch = [
            'schema_version' => '1.0',
            'key_id' => $keyId,
            'from_seq' => (int) $claimed['from_seq'],
            'to_seq' => (int) $claimed['to_seq'],
            'event_count' => count((array) $claimed['events']),
            'prev_batch_hash' => (string) $claimed['prev_batch_hash'],
            'last_event_hash' => (string) $claimed['last_event_hash'],
            'events' => $claimed['events'],
            'created_at' => DrTimestamp::toUtcIso8601(),
        ];
        $batch['batch_sha256'] = hash('sha256', DrSecurityOutboxService::canonicalJson($batch));
        $batch['signature_hmac_sha256'] = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($batch), $signingKey);

        $encoded = json_encode($batch, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n";

        try {
            if (! $disk->put((string) $claimed['object_key'], $encoded)) {
                throw new \RuntimeException('Storage::put mengembalikan false.');
            }
            $readBack = $disk->get((string) $claimed['object_key']);
            $decoded = is_string($readBack) ? json_decode($readBack, true) : null;
            if (! is_array($decoded) || ! $this->verifyBatchPayload($decoded, [$keyId => $signingKey])) {
                throw new \RuntimeException('Verifikasi baca-ulang signature/checksum batch eksternal gagal.');
            }

            $this->writeLatestExternalWatermark(
                $disk,
                (int) $claimed['to_seq'],
                (string) $claimed['last_event_hash'],
                (string) $claimed['object_key'],
                $signingKey,
                $keyId
            );
        } catch (\Throwable $e) {
            DB::table('dr_security_outbox')
                ->where('journal_object_key', (string) $claimed['object_key'])
                ->where('status', 'delivering')
                ->update([
                    'last_error' => substr($e->getMessage(), 0, 1000),
                    'updated_at' => now(),
                ]);

            throw $e;
        }
    }

    private function acknowledgeDeliveredBatch(string $objectKey, int $toSeq, string $lastEventHash): void
    {
        DB::transaction(function () use ($objectKey, $toSeq, $lastEventHash): void {
            DB::table('dr_security_outbox')
                ->where('journal_object_key', $objectKey)
                ->where('status', 'delivering')
                ->update([
                    'status' => 'delivered',
                    'last_error' => null,
                    'delivered_at' => DrTimestamp::toPgTimestamptzUtc(),
                    'updated_at' => now(),
                ]);

            $watermark = $this->lockOrInitWatermark();
            if ((int) $watermark->last_journal_seq < $toSeq) {
                DB::table('dr_journal_watermarks')
                    ->where('id', 1)
                    ->update([
                        'last_journal_seq' => $toSeq,
                        'last_event_hash' => $lastEventHash,
                        'updated_at' => now(),
                    ]);
            }
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function sealCheckpoint($disk, string $signingKey, string $keyId): array
    {
        return DB::transaction(function () use ($disk, $signingKey, $keyId): array {
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('SELECT pg_advisory_xact_lock(?)', [DrSecurityOutboxService::LOCK_NAMESPACE_DELIVERY_BARRIER]);
            }

            return $this->sealVerifiedWatermark($disk, $signingKey, $keyId, $this->lockOrInitWatermark());
        });
    }

    private function sealVerifiedWatermark($disk, string $signingKey, string $keyId, object $watermark): array
    {
        if (DB::table('dr_security_outbox')->where('status', '!=', 'delivered')->exists()) {
            throw new \RuntimeException('Cannot seal with undelivered outbox events.');
        }

        $sealedSeq = (int) $watermark->last_journal_seq;
        $lastEventHash = (string) $watermark->last_event_hash;
        $dbMaxOutboxId = (int) (DB::table('dr_security_outbox')->max('id') ?? 0);
        $prefix = sprintf('checkpoints/sealed-%012d-', $sealedSeq);
        $previousKeysJson = trim((string) (
            $_ENV['DRIVE_DR_JOURNAL_PREVIOUS_KEYS']
            ?? $_SERVER['DRIVE_DR_JOURNAL_PREVIOUS_KEYS']
            ?? getenv('DRIVE_DR_JOURNAL_PREVIOUS_KEYS')
            ?: ''
        ));
        $previousKeys = $previousKeysJson !== '' ? json_decode($previousKeysJson, true) : [];
        $keyMap = [$keyId => $signingKey] + (is_array($previousKeys) ? $previousKeys : []);
        $existing = [];
        foreach ($disk->files('checkpoints') as $path) {
            if (! str_starts_with($path, $prefix) || ! str_ends_with($path, '.json')) {
                continue;
            }
            $checkpoint = $this->verifyCheckpoint($disk, $path, $keyMap, $sealedSeq, $lastEventHash, $dbMaxOutboxId);
            $existing[$checkpoint['checkpoint_id']] = $checkpoint;
        }

        $savedId = (string) $watermark->last_sealed_checkpoint_id;
        if ($savedId !== '' && (int) $watermark->last_sealed_seq === $sealedSeq && ! isset($existing[$savedId])) {
            throw new \RuntimeException('The recorded checkpoint is missing.');
        }
        if ($existing !== []) {
            uasort($existing, static fn (array $a, array $b): int =>
                [$a['sealed_at'], $a['checkpoint_id']] <=> [$b['sealed_at'], $b['checkpoint_id']]);
            $checkpoint = $existing[$savedId] ?? end($existing);
            $checkpointId = $checkpoint['checkpoint_id'];
            $objectKey = "checkpoints/{$checkpointId}.json";
            $sealedAtUtc = DrTimestamp::parseToUtc($checkpoint['sealed_at']);
        } else {
            $checkpointId = basename($prefix) . substr((string) Str::uuid(), 0, 8);
            $objectKey = "checkpoints/{$checkpointId}.json";
            $sealedAtUtc = CarbonImmutable::now('UTC');
            $payload = [
                'schema_version' => '1.0',
                'artifact_type' => 'sealed_checkpoint',
                'checkpoint_scope' => 'online_checkpoint',
                'checkpoint_id' => $checkpointId,
                'key_id' => $keyId,
                'sealed_through_seq' => $sealedSeq,
                'last_event_hash' => $lastEventHash,
                'db_max_outbox_id' => $dbMaxOutboxId,
                'pending_outbox_count' => 0,
                'sealed_at' => DrTimestamp::toUtcIso8601($sealedAtUtc),
            ];
            $payload['signature_hmac_sha256'] = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($payload), $signingKey);

            if (! $disk->put($objectKey, json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n")) {
                throw new \RuntimeException('Checkpoint write failed.');
            }
            $this->verifyCheckpoint($disk, $objectKey, $keyMap, $sealedSeq, $lastEventHash, $dbMaxOutboxId);
        }

        DB::table('dr_journal_watermarks')->where('id', 1)->update([
            'last_sealed_checkpoint_id' => $checkpointId,
            'last_sealed_seq' => $sealedSeq,
            'last_sealed_at' => DrTimestamp::toPgTimestamptzUtc($sealedAtUtc),
            'updated_at' => now(),
        ]);

        return [
            'checkpoint_id' => $checkpointId,
            'object_key' => $objectKey,
            'sealed_through_seq' => $sealedSeq,
            'last_event_hash' => $lastEventHash,
        ];
    }

    private function verifyCheckpoint($disk, string $path, array $keyMap, int $seq, string $hash, int $outboxId): array
    {
        $checkpoint = json_decode((string) $disk->get($path), true);
        $signature = $checkpoint['signature_hmac_sha256'] ?? null;
        $key = $keyMap[$checkpoint['key_id'] ?? ''] ?? null;
        unset($checkpoint['signature_hmac_sha256']);
        if (! is_array($checkpoint) || ! is_string($signature) || ! is_string($key)
            || ! hash_equals($signature, hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($checkpoint), $key))
            || ($checkpoint['artifact_type'] ?? null) !== 'sealed_checkpoint'
            || ($checkpoint['checkpoint_scope'] ?? null) !== 'online_checkpoint'
            || ($checkpoint['checkpoint_id'] ?? null) !== basename($path, '.json')
            || ($checkpoint['sealed_through_seq'] ?? null) !== $seq
            || ($checkpoint['db_max_outbox_id'] ?? null) !== $outboxId
            || ($checkpoint['pending_outbox_count'] ?? null) !== 0
            || ! hash_equals($hash, (string) ($checkpoint['last_event_hash'] ?? ''))) {
            throw new \RuntimeException('Checkpoint integrity verification failed.');
        }
        DrTimestamp::parseToUtc($checkpoint['sealed_at'] ?? '');

        return $checkpoint;
    }

    private function lockOrInitWatermark(): object
    {
        $row = DB::table('dr_journal_watermarks')->where('id', 1)->lockForUpdate()->first();
        if ($row) {
            return $row;
        }

        DB::table('dr_journal_watermarks')->insert([
            'id' => 1,
            'last_journal_seq' => 0,
            'last_event_hash' => str_repeat('0', 64),
            'last_delivered_outbox_id' => 0,
            'last_sealed_seq' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return DB::table('dr_journal_watermarks')->where('id', 1)->lockForUpdate()->firstOrFail();
    }

    /**
     * @param  array<string, mixed>  $batch
     * @param  array<string, string>  $keyMap
     */
    private function verifyBatchPayload(array $batch, array $keyMap): bool
    {
        $keyId = (string) ($batch['key_id'] ?? '');
        $sig = (string) ($batch['signature_hmac_sha256'] ?? '');
        $batchSha = (string) ($batch['batch_sha256'] ?? '');
        if ($keyId === '' || $sig === '' || $batchSha === '' || ! isset($keyMap[$keyId])) {
            return false;
        }

        $forSig = $batch;
        unset($forSig['signature_hmac_sha256']);
        if (! hash_equals($sig, hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($forSig), $keyMap[$keyId]))) {
            return false;
        }

        $forHash = $forSig;
        unset($forHash['batch_sha256']);

        return hash_equals($batchSha, hash('sha256', DrSecurityOutboxService::canonicalJson($forHash)));
    }

    private function writeLatestExternalWatermark(
        $disk,
        int $toSeq,
        string $lastEventHash,
        string $objectKey,
        string $signingKey,
        string $keyId
    ): void {
        $watermarkObj = [
            'schema_version' => '1.0',
            'artifact_type' => 'delivery_watermark',
            'key_id' => $keyId,
            'last_journal_seq' => $toSeq,
            'last_event_hash' => $lastEventHash,
            'last_batch_object_key' => $objectKey,
            'updated_at' => DrTimestamp::toUtcIso8601(),
        ];
        $watermarkObj['signature_hmac_sha256'] = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($watermarkObj), $signingKey);
        $disk->put('watermarks/latest.json', json_encode($watermarkObj, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n");
    }
}
