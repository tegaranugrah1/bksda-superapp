<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Support\Security\CorrectiveAuthorization;
use App\Support\Security\CorrectiveTrustRegistry;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrAccountRetirement;
use App\Support\Security\DrReplayCompleteness;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DrTimestamp;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Generator & verifier kelengkapan manifest DR dari external journal storage (DEC-04a).
 * Offline manifest signing hanya dilakukan oleh operator dengan DRIVE_DR_MANIFEST_HMAC_KEY terpisah.
 */
class GenerateDrManifestCommand extends Command
{
    protected $signature = 'drive:dr-generate-manifest
                            {--disk=dr_journal : Disk storage eksternal jurnal DR}
                            {--out= : Path output file JSON manifest/candidate}
                            {--sign : Tandatangani manifest dengan DRIVE_DR_MANIFEST_HMAC_KEY (wajib COMPLETE)}
                            {--completeness-file= : Independent signed projection certificate}
                            {--signing-key-file= : Path file kunci offline DRIVE_DR_MANIFEST_HMAC_KEY (0400)}
                            {--journal-key-file= : Path file kunci online DRIVE_DR_JOURNAL_SIGNING_KEY}
                            {--journal-key-id= : Identitas key_id utama jika memakai --journal-key-file}
                            {--journal-verify-keys-file= : File JSON map {key_id: secret} untuk rotasi kunci jurnal}
                            {--authoritative-cutoff-file= : Path JSON artifact authoritative_incident_cutoff independen}
                            {--cutoff-key-file= : Path file kunci otoritas DRIVE_DR_CUTOFF_SIGNING_KEY (0400)}
                            {--cutoff-key-id= : Identitas key_id kunci cutoff yang diharapkan}
                            {--cutoff-verify-keys-file= : File JSON map {key_id: secret} untuk kunci cutoff}
                            {--source-env= : Identitas environment sumber insiden (default APP_ENV)}
                            {--source-db= : Identitas database sumber insiden (default --target-db)}
                            {--target-env= : Environment target manifest}
                            {--target-db= : Database target manifest}
                            {--sequence=1 : Nomor urut manifest DR}
                            {--previous-sequence=0 : Nomor urut manifest sebelumnya}
                            {--authoritative-watermark-file= : Alias backward-compatible untuk --authoritative-cutoff-file}
                            {--expected-high-watermark-seq=0 : High-watermark minimum yang wajib tercapai}
                            {--allow-incomplete-candidate : Izinkan penulisan candidate unsigned saat investigasi tidak lengkap}';

    protected $description = 'Verifikasi kelengkapan & hash-chain jurnal eksternal DR serta bangun manifest rekonsiliasi DR.';

    public function handle(): int
    {
        $diskName = trim((string) ($this->option('disk') ?: 'dr_journal'));
        $outPath = trim((string) ($this->option('out') ?? ''));
        $sign = (bool) $this->option('sign');
        $allowIncompleteCandidate = (bool) $this->option('allow-incomplete-candidate');

        if (! $this->isDiskConfigured($diskName)) {
            $this->error("FAIL-CLOSED [journal_storage_unavailable]: Konfigurasi disk '{$diskName}' tidak tersedia.");

            return self::FAILURE;
        }

        $keyMap = $this->resolveJournalVerificationKeyMap();
        if ($keyMap === []) {
            $this->error('FAIL-CLOSED [journal_verify_keys_missing]: Kunci verifikasi signature jurnal tidak ditemukan.');

            return self::FAILURE;
        }

        $disk = Storage::disk($diskName);
        try {
            $batchFiles = array_values(array_filter(
                $disk->files('batches'),
                static fn (string $p): bool => str_ends_with($p, '.json')
            ));
            sort($batchFiles);
            $checkpointFiles = array_values(array_filter(
                $disk->files('checkpoints'),
                static fn (string $p): bool => str_ends_with($p, '.json')
            ));
            sort($checkpointFiles);
            $latestWatermarkRaw = $disk->exists('watermarks/latest.json') ? (string) $disk->get('watermarks/latest.json') : null;
        } catch (\Throwable $e) {
            $this->error("FAIL-CLOSED [journal_storage_unavailable]: Gagal membaca object storage jurnal: {$e->getMessage()}");

            return self::FAILURE;
        }

        $completenessStatus = 'COMPLETE';
        $completenessReason = 'verified_complete';
        $eventsBySeq = [];
        $eventsByOutboxId = [];
        $maxBatchSeq = 0;
        $maxVerifiedOutboxId = 0;

        foreach ($batchFiles as $path) {
            $decoded = json_decode((string) $disk->get($path), true);
            if (! is_array($decoded) || ! $this->verifySignedObject($decoded, $keyMap, hasBatchSha: true)) {
                $completenessStatus = 'INCOMPLETE';
                $completenessReason = "invalid_batch_signature_or_checksum:{$path}";
                break;
            }

            foreach ((array) ($decoded['events'] ?? []) as $ev) {
                if (! is_array($ev)) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "corrupt_event_entry:{$path}";
                    break 2;
                }
                $seq = (int) ($ev['journal_seq'] ?? 0);
                if ($seq <= 0) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "invalid_journal_seq:{$path}";
                    break 2;
                }
                $payload = is_array($ev['payload'] ?? null) ? $ev['payload'] : [];
                $computedPayloadSha = hash('sha256', DrSecurityOutboxService::canonicalJson($payload));
                if (! hash_equals((string) ($ev['payload_sha256'] ?? ''), $computedPayloadSha)) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "payload_checksum_mismatch:seq_{$seq}";
                    break 2;
                }

                if (isset($eventsBySeq[$seq])) {
                    // Duplicate delivery yang identik boleh dide-duplikasi; konflik isi ditolak fail-closed.
                    if (! hash_equals((string) $eventsBySeq[$seq]['event_hash'], (string) ($ev['event_hash'] ?? ''))) {
                        $completenessStatus = 'INCOMPLETE';
                        $completenessReason = "conflicting_duplicate_seq:{$seq}";
                        break 2;
                    }
                    continue;
                }

                $eventsBySeq[$seq] = $ev;
                $maxBatchSeq = max($maxBatchSeq, $seq);
                $outboxId = (int) ($ev['outbox_id'] ?? 0);
                if ($outboxId > 0) {
                    $eventsByOutboxId[$outboxId] = $ev;
                    $maxVerifiedOutboxId = max($maxVerifiedOutboxId, $outboxId);
                }
            }
        }

        ksort($eventsBySeq);
        $prevHash = str_repeat('0', 64);
        $expectedSeq = 1;
        $lastVerifiedSeq = 0;

        if ($completenessStatus === 'COMPLETE') {
            foreach ($eventsBySeq as $seq => $ev) {
                if ($seq !== $expectedSeq) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "sequence_gap_expected_{$expectedSeq}_got_{$seq}";
                    break;
                }
                if (! hash_equals($prevHash, (string) ($ev['prev_event_hash'] ?? ''))) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "hash_chain_prev_mismatch:seq_{$seq}";
                    break;
                }
                $expectedHash = DrSecurityOutboxService::computeEventHash(
                    $seq,
                    (string) ($ev['event_uuid'] ?? ''),
                    (string) ($ev['event_type'] ?? ''),
                    (string) ($ev['payload_sha256'] ?? ''),
                    $prevHash
                );
                if (! hash_equals($expectedHash, (string) ($ev['event_hash'] ?? ''))) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = "hash_chain_event_mismatch:seq_{$seq}";
                    break;
                }
                $prevHash = $expectedHash;
                $lastVerifiedSeq = $seq;
                $expectedSeq++;
            }
        }

        // Pisahkan tegas online_checkpoint (sealed_checkpoint / delivery_watermark) vs authoritative_incident_cutoff.
        // Online checkpoint TIDAK PERNAH boleh mempromosikan status menjadi COMPLETE tanpa cutoff otoritatif independen.
        $hasInvalidCheckpoint = false;
        $verifiedCheckpointDigests = [];
        $bestSealed = $this->resolveBestSealedCheckpoint($disk, $checkpointFiles, $keyMap, $eventsBySeq,
            $hasInvalidCheckpoint, $verifiedCheckpointDigests);
        if ($hasInvalidCheckpoint && $completenessStatus === 'COMPLETE') {
            $completenessStatus = 'INCOMPLETE';
            $completenessReason = 'invalid_checkpoint_signature';
        }
        $externalWatermark = null;
        if ($latestWatermarkRaw !== null) {
            $wmDecoded = json_decode($latestWatermarkRaw, true);
            if (! is_array($wmDecoded) || ! $this->verifySignedObject($wmDecoded, $keyMap, hasBatchSha: false)) {
                if ($completenessStatus === 'COMPLETE') {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = 'invalid_external_watermark_signature';
                }
            } else {
                $externalWatermark = $wmDecoded;
            }
        }

        $targetEnv = trim((string) ($this->option('target-env') ?: config('app.env')));
        $targetDb = trim((string) ($this->option('target-db') ?: DrRecoveryGate::currentDatabaseName()));
        $sourceEnv = trim((string) ($this->option('source-env') ?: config('app.env')));
        $sourceDb = trim((string) ($this->option('source-db') ?: $targetDb));

        $optCutoffFile = trim((string) ($this->option('authoritative-cutoff-file') ?? ''));
        $optLegacyFile = trim((string) ($this->option('authoritative-watermark-file') ?? ''));
        $verifiedCutoff = null;

        if ($optCutoffFile !== '' && $optLegacyFile !== '' && $optCutoffFile !== $optLegacyFile) {
            if ($completenessStatus === 'COMPLETE') {
                $completenessStatus = 'INCOMPLETE';
                $completenessReason = 'conflicting_authoritative_cutoff_options';
            }
        }

        $effectiveCutoffFile = $optCutoffFile !== '' ? $optCutoffFile : $optLegacyFile;

        $expectedMinSeq = max(
            0,
            (int) $this->option('expected-high-watermark-seq'),
            $bestSealed ? (int) ($bestSealed['sealed_through_seq'] ?? 0) : 0,
            $externalWatermark ? (int) ($externalWatermark['last_journal_seq'] ?? 0) : 0
        );

        if ($completenessStatus === 'COMPLETE' && $expectedMinSeq > $lastVerifiedSeq) {
            $completenessStatus = 'INCOMPLETE';
            $completenessReason = "missing_tail_events:expected_{$expectedMinSeq}_got_{$lastVerifiedSeq}";
        }

        if ($completenessStatus === 'COMPLETE') {
            if ($effectiveCutoffFile === '') {
                $completenessStatus = 'UNKNOWN';
                $completenessReason = 'missing_authoritative_incident_cutoff';
            } else {
                $rawAuth = is_file($effectiveCutoffFile) ? json_decode((string) file_get_contents($effectiveCutoffFile), true) : null;
                if (! is_array($rawAuth)) {
                    $completenessStatus = 'INCOMPLETE';
                    $completenessReason = 'authoritative_cutoff_file_corrupt';
                } else {
                    $cutoffKeyMap = $this->resolveCutoffVerificationKeyMap($keyMap);
                    if ($cutoffKeyMap === []) {
                        $completenessStatus = 'INCOMPLETE';
                        $completenessReason = 'authoritative_cutoff_key_missing_or_invalid';
                    } else {
                        $gateState = DrRecoveryGate::readState();
                        $cutoffCheck = DrSecurityOutboxService::verifyAuthoritativeCutoff($rawAuth, $cutoffKeyMap, [
                            'source_env' => $sourceEnv,
                            'source_db_identity' => $sourceDb,
                            'recovery_epoch' => DrRecoveryGate::currentRecoveryEpoch(),
                            'last_verified_cutoff_seq' => (int) ($gateState['last_verified_cutoff_seq'] ?? 0),
                            'consumed_cutoff_ids' => array_values(array_map('strval', (array) ($gateState['consumed_cutoff_ids'] ?? []))),
                        ]);

                        if (! $cutoffCheck['valid']) {
                            $completenessStatus = 'INCOMPLETE';
                            $completenessReason = (string) $cutoffCheck['reason_code'];
                        } else {
                            $cutoffSeq = (int) $rawAuth['cutoff_seq'];
                            $committedOutboxId = (int) $rawAuth['last_committed_outbox_id'];
                            $committedUuid = (string) ($rawAuth['last_committed_event_uuid'] ?? '');
                            $cutoffHash = (string) $rawAuth['last_event_hash'];

                            if ($cutoffSeq > $lastVerifiedSeq) {
                                $completenessStatus = 'INCOMPLETE';
                                $completenessReason = "missing_tail_events:cutoff_{$cutoffSeq}_got_{$lastVerifiedSeq}";
                            } elseif ($committedOutboxId > $maxVerifiedOutboxId) {
                                $completenessStatus = 'INCOMPLETE';
                                $completenessReason = "missing_committed_outbox_events:outbox_{$committedOutboxId}_got_{$maxVerifiedOutboxId}";
                            } elseif ($committedOutboxId > 0 && (! isset($eventsByOutboxId[$committedOutboxId]) || ! hash_equals($committedUuid, (string) ($eventsByOutboxId[$committedOutboxId]['event_uuid'] ?? '')))) {
                                $completenessStatus = 'INCOMPLETE';
                                $completenessReason = "committed_source_event_mismatch:outbox_{$committedOutboxId}";
                            } elseif ($cutoffSeq < $lastVerifiedSeq || $committedOutboxId < $maxVerifiedOutboxId) {
                                $completenessStatus = 'INCOMPLETE';
                                $completenessReason = "stale_cutoff_unverified_post_cutoff_events:cutoff_{$cutoffSeq}_journal_{$lastVerifiedSeq}";
                            } elseif (! hash_equals($cutoffHash, $prevHash)) {
                                $completenessStatus = 'INCOMPLETE';
                                $completenessReason = 'authoritative_cutoff_hash_mismatch';
                            } else {
                                $verifiedCutoff = $rawAuth;
                            }
                        }
                    }
                }
            }
        }

        $nowUtc = CarbonImmutable::now('UTC');
        try {
            $projected = $this->projectManifestPayload(
                array_values($eventsBySeq),
                [
                    'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
                    'manifest_id' => 'dr-manifest-' . $nowUtc->format('YmdHis') . '-' . substr((string) Str::uuid(), 0, 8),
                    'sequence' => max(1, (int) $this->option('sequence')),
                    'previous_sequence' => max(0, (int) $this->option('previous-sequence')),
                    'generated_at' => DrTimestamp::toUtcIso8601($nowUtc),
                    'expires_at' => DrTimestamp::toUtcIso8601($nowUtc->addHours(12)),
                    'source_env' => $sourceEnv,
                    'source_db_identity' => $sourceDb,
                    'target_env' => $targetEnv,
                    'target_db_identity' => $targetDb,
                    'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint(),
                    'completeness_status' => $completenessStatus,
                    'completeness_reason' => $completenessReason,
                    'journal_from_seq' => $lastVerifiedSeq > 0 ? 1 : 0,
                    'journal_to_seq' => $lastVerifiedSeq,
                    'last_event_hash' => $prevHash,
                    'online_sealed_checkpoint_id' => $bestSealed['checkpoint_id'] ?? null,
                    'authoritative_cutoff_id' => $verifiedCutoff['cutoff_id'] ?? null,
                    'authoritative_cutoff_seq' => $verifiedCutoff !== null ? (int) $verifiedCutoff['cutoff_seq'] : null,
                    'authoritative_cutoff_outbox_id' => $verifiedCutoff !== null ? (int) $verifiedCutoff['last_committed_outbox_id'] : null,
                    'authoritative_cutoff_epoch' => $verifiedCutoff !== null ? (int) $verifiedCutoff['recovery_epoch'] : null,
                    'authoritative_cutoff_hash' => $verifiedCutoff['last_event_hash'] ?? null,
                    'authoritative_cutoff_sha256' => $verifiedCutoff !== null ? CorrectiveTrustRegistry::digest($verifiedCutoff) : null,
                ],
                $verifiedCutoff['issued_at'] ?? null,
            );
            foreach ($projected['authorization_journal'] as $dependency) {
                $envelope = $dependency['proof']['envelope'];
                if (CorrectiveAuthorization::authorizedAction($envelope) === DrAccountRetirement::EVENT) {
                    $checkpointSequence = $verifiedCheckpointDigests[$envelope['evidence']['checkpoint_sha256']] ?? null;
                    CorrectiveTrustRegistry::require(is_int($checkpointSequence)
                        && $checkpointSequence >= $envelope['anchor']['journal_seq']
                        && $checkpointSequence < $dependency['action_receipt']['journal_seq']);
                }
            }
        } catch (\RuntimeException | \TypeError $e) {
            $this->error('FAIL-CLOSED [journal_projection_invalid]: Identitas atau struktur event tidak dapat diverifikasi.');

            return self::FAILURE;
        }

        if ($sign) {
            if ($completenessStatus !== 'COMPLETE' || $verifiedCutoff === null) {
                $this->error("FAIL-CLOSED [{$completenessReason}]: Manifest status {$completenessStatus} tidak boleh ditandatangani untuk --apply.");
                $this->line(json_encode([
                    'action' => 'generate_dr_manifest',
                    'completeness_status' => $completenessStatus,
                    'completeness_reason' => $completenessReason,
                    'signed' => false,
                    'journal_to_seq' => $lastVerifiedSeq,
                    'online_sealed_checkpoint_id' => $bestSealed['checkpoint_id'] ?? null,
                    'authoritative_cutoff_id' => null,
                    'out' => null,
                ], JSON_UNESCAPED_SLASHES));

                return self::FAILURE;
            }

            $manifestSigningKey = $this->resolveManifestSigningKey();
            if ($manifestSigningKey === '' || strlen($manifestSigningKey) < 16) {
                $this->error('FAIL-CLOSED [manifest_signing_key_missing]: Kunci DRIVE_DR_MANIFEST_HMAC_KEY wajib >= 16 karakter untuk --sign.');

                return self::FAILURE;
            }

            try {
                DrSecurityOutboxService::assertDistinctFromOtherKeys('DRIVE_DR_MANIFEST_HMAC_KEY', 'key_separation_violation', $manifestSigningKey, [
                    'DRIVE_DR_CUTOFF_SIGNING_KEY' => implode(',', $cutoffKeyMap ?? []),
                ]);
                foreach ($keyMap as $jk) {
                    if (hash_equals($jk, $manifestSigningKey)) {
                        $this->error('FAIL-CLOSED [key_separation_violation]: Manifest HMAC key tidak boleh sama dengan Journal Signing Key.');

                        return self::FAILURE;
                    }
                }
                foreach (($cutoffKeyMap ?? []) as $ck) {
                    if (hash_equals($ck, $manifestSigningKey)) {
                        $this->error('FAIL-CLOSED [key_separation_violation]: Manifest HMAC key tidak boleh sama dengan Cutoff Signing Key.');

                        return self::FAILURE;
                    }
                }
            } catch (\Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }

            $proofPath = trim((string) $this->option('completeness-file'));
            try {
                $certificate = $proofPath !== '' && is_file($proofPath) ? file_get_contents($proofPath, length: 65537) : false;
                CorrectiveTrustRegistry::require(is_string($certificate) && strlen($certificate) <= 65536);
                $projected['independent_completeness'] = json_decode($certificate, true, 24, JSON_THROW_ON_ERROR);
                DrReplayCompleteness::verify($projected);
            } catch (\RuntimeException | \TypeError | \JsonException) {
                $this->error('FAIL-CLOSED [independent_completeness_invalid]: Bukti proyeksi independen hilang atau tidak sesuai.');

                return self::FAILURE;
            }
            $projected = DrRecoveryGate::signManifest($projected, $manifestSigningKey);
        }

        if ($outPath !== '' && ($completenessStatus === 'COMPLETE' || (! $sign && $allowIncompleteCandidate))) {
            $dir = dirname($outPath);
            if (! is_dir($dir)) {
                @mkdir($dir, 0750, true);
            }
            file_put_contents($outPath, json_encode($projected, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n", LOCK_EX);
        }

        $this->line(json_encode([
            'action' => 'generate_dr_manifest',
            'completeness_status' => $completenessStatus,
            'completeness_reason' => $completenessReason,
            'signed' => $sign && $completenessStatus === 'COMPLETE',
            'journal_to_seq' => $lastVerifiedSeq,
            'online_sealed_checkpoint_id' => $bestSealed['checkpoint_id'] ?? null,
            'authoritative_cutoff_id' => $verifiedCutoff['cutoff_id'] ?? null,
            'out' => $outPath !== '' ? $outPath : null,
        ], JSON_UNESCAPED_SLASHES));

        return $completenessStatus === 'COMPLETE' ? self::SUCCESS : self::FAILURE;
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

    /**
     * @return array<string, string>
     */
    private function resolveJournalVerificationKeyMap(): array
    {
        $map = $this->loadKeyMapFromJsonFile(trim((string) ($this->option('journal-verify-keys-file') ?? '')));

        $prevJson = trim((string) ($_ENV['DRIVE_DR_JOURNAL_PREVIOUS_KEYS'] ?? $_SERVER['DRIVE_DR_JOURNAL_PREVIOUS_KEYS'] ?? getenv('DRIVE_DR_JOURNAL_PREVIOUS_KEYS') ?: ''));
        if ($prevJson !== '') {
            $decodedPrev = json_decode($prevJson, true);
            if (is_array($decodedPrev)) {
                foreach ($decodedPrev as $kId => $secret) {
                    if (is_string($kId) && is_string($secret) && trim($kId) !== '' && strlen(trim($secret)) >= 16) {
                        $map[trim($kId)] = trim($secret);
                    }
                }
            }
        }

        try {
            $primary = DrSecurityOutboxService::resolveAndValidateJournalSigningKey(
                $this->option('journal-key-file') ? (string) $this->option('journal-key-file') : null,
                $this->option('journal-key-id') ? (string) $this->option('journal-key-id') : null
            );
            $map[$primary['key_id']] = $primary['key'];
        } catch (\Throwable) {
        }

        return $map;
    }

    /**
     * @param  array<string, string>  $journalKeyMap
     * @return array<string, string>
     */
    private function resolveCutoffVerificationKeyMap(array $journalKeyMap): array
    {
        $map = $this->loadKeyMapFromJsonFile(trim((string) ($this->option('cutoff-verify-keys-file') ?? '')));
        $manifestKey = $this->resolveManifestSigningKey();
        $overrides = $manifestKey !== '' ? ['DRIVE_DR_MANIFEST_HMAC_KEY' => $manifestKey] : [];

        try {
            $primary = DrSecurityOutboxService::resolveAndValidateCutoffSigningKey(
                $this->option('cutoff-key-file') ? (string) $this->option('cutoff-key-file') : null,
                $this->option('cutoff-key-id') ? (string) $this->option('cutoff-key-id') : null,
                $overrides
            );
            $map[$primary['key_id']] = $primary['key'];
        } catch (\Throwable) {
        }

        $validated = [];
        foreach ($map as $kId => $secret) {
            try {
                DrSecurityOutboxService::assertDistinctFromOtherKeys('DRIVE_DR_CUTOFF_SIGNING_KEY', 'cutoff_key', $secret, $overrides);
                $collidesJournal = false;
                foreach ($journalKeyMap as $jk) {
                    if (hash_equals($jk, $secret)) {
                        $collidesJournal = true;
                        break;
                    }
                }
                if (! $collidesJournal) {
                    $validated[$kId] = $secret;
                }
            } catch (\Throwable) {
            }
        }

        return $validated;
    }

    /**
     * @return array<string, string>
     */
    private function loadKeyMapFromJsonFile(string $path): array
    {
        if ($path === '' || ! is_file($path)) {
            return [];
        }

        $decoded = json_decode((string) file_get_contents($path), true);
        if (! is_array($decoded)) {
            return [];
        }

        $map = [];
        foreach ($decoded as $kId => $secret) {
            if (is_string($kId) && is_string($secret) && trim($kId) !== '' && strlen(trim($secret)) >= 16) {
                $map[trim($kId)] = trim($secret);
            }
        }

        return $map;
    }

    private function resolveManifestSigningKey(): string
    {
        $keyFile = trim((string) ($this->option('signing-key-file') ?? ''));
        if ($keyFile !== '' && is_file($keyFile)) {
            $raw = trim((string) @file_get_contents($keyFile));
            if ($raw !== '') {
                return $raw;
            }
        }

        $envKey = $_ENV['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? $_SERVER['DRIVE_DR_MANIFEST_HMAC_KEY']
            ?? getenv('DRIVE_DR_MANIFEST_HMAC_KEY');

        return is_string($envKey) ? trim($envKey) : '';
    }

    /**
     * @param  array<string, mixed>  $obj
     * @param  array<string, string>  $keyMap
     */
    private function verifySignedObject(array $obj, array $keyMap, bool $hasBatchSha): bool
    {
        $keyId = (string) ($obj['key_id'] ?? '');
        $sig = (string) ($obj['signature_hmac_sha256'] ?? '');
        if ($keyId === '' || $sig === '' || ! isset($keyMap[$keyId])) {
            return false;
        }

        $forSig = $obj;
        unset($forSig['signature_hmac_sha256']);
        if (! hash_equals($sig, hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($forSig), $keyMap[$keyId]))) {
            return false;
        }

        if ($hasBatchSha) {
            $batchSha = (string) ($obj['batch_sha256'] ?? '');
            if ($batchSha === '') {
                return false;
            }
            $forHash = $forSig;
            unset($forHash['batch_sha256']);

            return hash_equals($batchSha, hash('sha256', DrSecurityOutboxService::canonicalJson($forHash)));
        }

        return true;
    }

    /**
     * @param  list<string>  $checkpointFiles
     * @param  array<string, string>  $keyMap
     * @return array<string, mixed>|null
     */
    private function resolveBestSealedCheckpoint($disk, array $checkpointFiles, array $keyMap, array $eventsBySeq,
        bool &$hasInvalidCheckpoint, array &$verifiedCheckpointDigests
    ): ?array
    {
        $best = null;
        foreach ($checkpointFiles as $path) {
            $raw = (string) $disk->get($path);
            $decoded = json_decode($raw, true);
            if (! is_array($decoded) || ! $this->verifySignedObject($decoded, $keyMap, hasBatchSha: false)) {
                $hasInvalidCheckpoint = true;

                continue;
            }
            $seq = $decoded['sealed_through_seq'] ?? null;
            $hash = $seq === 0 ? str_repeat('0', 64) : ($eventsBySeq[$seq]['event_hash'] ?? null);
            if (! is_int($seq) || $seq < 0
                || ($decoded['checkpoint_id'] ?? null) !== basename($path, '.json')
                || ($decoded['artifact_type'] ?? null) !== 'sealed_checkpoint'
                || ($decoded['checkpoint_scope'] ?? null) !== 'online_checkpoint'
                || ! is_string($hash)
                || ! hash_equals($hash, (string) ($decoded['last_event_hash'] ?? ''))) {
                $hasInvalidCheckpoint = true;

                continue;
            }
            if (! is_string($decoded['sealed_at'] ?? null) || $decoded['sealed_at'] === '') {
                $hasInvalidCheckpoint = true;

                continue;
            }
            $verifiedCheckpointDigests[hash('sha256', $raw)] = $seq;
            if ($best === null || [$seq, $decoded['sealed_at'], $path]
                > [$best['sealed_through_seq'], $best['sealed_at'], 'checkpoints/'.$best['checkpoint_id'].'.json']) {
                $best = $decoded;
            }
        }

        return $best;
    }

    /**
     * @param  list<array<string, mixed>>  $events
     * @param  array<string, mixed>  $base
     * @return array<string, mixed>
     */
    private function projectManifestPayload(array $events, array $base, ?string $verifiedCutoffIssuedAt = null): array
    {
        $users = [];
        $userBindings = [];
        $seenUserSnapshots = [];
        $employees = [];
        $employeesByIdentity = [];
        $unitBindings = [];
        $deactivatedEmpIds = [];
        $demotedUserIds = [];
        $revokeUserIds = [];
        $deletedShareIds = [];
        $shareBindings = [];
        $restrictedFolderIds = [];
        $folderBindings = [];
        $folderTombstones = [];
        $fileTombstones = [];
        $deactivatedLocationIds = [];
        $handedOverFolders = [];
        $handedOverFiles = [];
        $forceDeletedFiles = [];
        $unitMembers = [];
        $officeAdminAssignments = [];
        $userTombstones = [];
        $dependencies = CorrectiveAuthorization::journalDependencies($events, $base['source_env'], $base['source_db_identity']);
        $resolved = CorrectiveAuthorization::resolveJournal($dependencies, $base['source_env'], $base['source_db_identity'],
            $base['journal_to_seq']);
        $correctedUsers = [];
        $employeeTombstones = [];
        $unitMemberRemovals = [];
        // An empty journal has no event timestamp. The independently verified incident cutoff fixes the projection time.
        $cutoff = $verifiedCutoffIssuedAt !== null
            ? DrTimestamp::toUtcIso8601($verifiedCutoffIssuedAt, withMicroseconds: true)
            : DrTimestamp::toUtcIso8601();

        foreach ($events as $ev) {
            $type = (string) ($ev['event_type'] ?? '');
            $p = is_array($ev['payload'] ?? null) ? $ev['payload'] : [];
            if (! empty($ev['created_at'])) {
                $cutoff = DrTimestamp::toUtcIso8601((string) $ev['created_at']);
            }

            if (isset($resolved['origins'][$ev['event_uuid'] ?? ''])) {
                $envelope = $resolved['origins'][$ev['event_uuid']];
                $uid = $envelope['subject']['id'];
                $correctedUsers[$uid] = true;
                $this->bindIdentity($userBindings, $uid, $envelope['subject']['identity']);
                $userTombstones[$uid] = $uid;
                if (isset($users[$uid])) {
                    $users[$uid]['is_active'] = false;
                }
                $revokeUserIds[$uid] = $uid;
                $demotedUserIds[$uid] = $uid;
                unset($officeAdminAssignments[$uid]);
                $this->projectMembershipRemoval($unitMembers, $unitMemberRemovals, $uid, [], null);
            } elseif (in_array($type, ['user.iam_changed', 'user.deactivated', 'user.deleted'], true) && ! empty($p['id'])) {
                $uid = (int) $p['id'];
                if (($p['reason'] ?? '') === 'created' && isset($seenUserSnapshots[$uid])) {
                    throw new \RuntimeException('reused_journal_user_id');
                }
                $seenUserSnapshots[$uid] = true;
                $this->bindIdentity($userBindings, $uid, $p['identity'] ?? null, $p['username'] ?? null);
                $inactive = $type !== 'user.iam_changed' || empty($p['is_active']) || ! empty($p['deleted_at']);
                $users[$uid] = [
                    'id' => $uid,
                    'is_active' => ! $inactive,
                    'role' => (string) ($p['role'] ?? 'user'),
                    'access_modules' => array_values((array) ($p['access_modules'] ?? [])),
                    'module_roles' => (array) ($p['module_roles'] ?? []),
                ];
                if ($type === 'user.deleted') {
                    $userTombstones[$uid] = $uid;
                } elseif (($p['reason'] ?? '') === 'restored' && ! $inactive) {
                    if (isset($correctedUsers[$uid])) {
                        throw new \RuntimeException('corrected_user_cannot_be_restored_from_lifecycle_event');
                    }
                    unset($userTombstones[$uid]);
                } elseif (! $inactive && isset($userTombstones[$uid])) {
                    $users[$uid]['is_active'] = false;
                    $inactive = true;
                }
                if ($inactive) {
                    unset($officeAdminAssignments[$uid]);
                    $revokeUserIds[$uid] = $uid;
                    $demotedUserIds[$uid] = $uid;
                    $this->projectMembershipRemoval($unitMembers, $unitMemberRemovals, $uid, [], null);
                } else {
                    unset($demotedUserIds[$uid]);
                }
            } elseif ($type === 'user.tokens_revoked' && ! empty($p['user_id'])) {
                $uid = (int) $p['user_id'];
                $this->bindIdentity($userBindings, $uid, $p['identity'] ?? null, $p['username'] ?? null);
                $revokeUserIds[$uid] = $uid;
            } elseif ($type === 'employee.snapshot' && ! empty($p['id'])) {
                $eid = (int) $p['id'];
                if (($p['reason'] ?? '') === 'created' && isset($employees[$eid])) {
                    throw new \RuntimeException('reused_journal_employee_id');
                }
                $identity = $employees[$eid]['identity'] ?? null;
                $binding = $identity ? [$eid => $identity] : [];
                $this->bindIdentity($binding, $eid, $p['identity'] ?? null, $p['nip'] ?? null);
                $empIdentity = $binding[$eid] ?? null;
                $inactive = empty($p['is_active']) || ! empty($p['deleted_at']) || ($p['reason'] ?? '') === 'deleted'
                    || (isset($employeeTombstones[$eid]) && ($p['reason'] ?? '') !== 'restored');
                if ($empIdentity) {
                    $employeeDigest = $empIdentity['identifier_sha256'];
                    $employeesByIdentity[$employeeDigest] = $inactive;
                    if ($inactive) {
                        foreach ($userBindings as $uid => $userIdentity) {
                            if ($userIdentity['identifier_sha256'] === $employeeDigest) {
                                $revokeUserIds[$uid] = $uid;
                                unset($officeAdminAssignments[$uid]);
                                $this->projectMembershipRemoval($unitMembers, $unitMemberRemovals, $uid, [], null);
                            }
                        }
                    }
                }
                $employees[$eid] = [
                    'identity' => $empIdentity,
                    'id' => $eid,
                    'location_id' => $p['location_id'] ?? null,
                    'satuan_kerja' => $p['satuan_kerja'] ?? null,
                    'resor' => $p['resor'] ?? null,
                    'is_active' => ! $inactive,
                    'inactive_reason' => $p['inactive_reason'] ?? null,
                    'inactive_effective_date' => $p['inactive_effective_date'] ?? null,
                    'deleted_at' => $p['deleted_at'] ?? null,
                ];
                if (($p['reason'] ?? '') === 'deleted') {
                    $employeeTombstones[$eid] = $eid;
                } elseif (! $inactive && ($p['reason'] ?? '') === 'restored') {
                    unset($employeeTombstones[$eid]);
                }
                if ($inactive) {
                    $deactivatedEmpIds[$eid] = $eid;
                } else {
                    unset($deactivatedEmpIds[$eid]);
                }
            } elseif ($type === 'drive_unit_member.changed' && ! empty($p['user_id'])) {
                $uid = (int) $p['user_id'];
                $this->bindIdentity($userBindings, $uid, $p['user_identity'] ?? null);
                $action = (string) ($p['action'] ?? '');
                $unitIds = array_values(array_map('intval', (array) ($p['unit_ids'] ?? [])));
                $role = $p['role'] ?? null;
                if (! in_array($action, ['assigned', 'revoked', 'revoked_all', 'downgraded'], true)
                    || ($action !== 'revoked_all' && $unitIds === [])
                    || array_filter($unitIds, static fn (int $id): bool => $id <= 0)) {
                    throw new \RuntimeException('invalid_membership_event_scope');
                }
                foreach ((array) ($p['unit_slugs'] ?? []) as $id => $slug) {
                    $this->bindUnit($unitBindings, (int) $id, $slug);
                }
                if ($action === 'revoked_all' || $action === 'revoked' || $action === 'downgraded') {
                    $this->projectMembershipRemoval(
                        $unitMembers, $unitMemberRemovals, $uid,
                        $action === 'revoked_all' ? [] : $unitIds, $action === 'revoked' ? $role : null
                    );
                    $assignedUnit = $officeAdminAssignments[$uid] ?? null;
                    if ($action === 'revoked_all' || ($assignedUnit !== null
                        && in_array($assignedUnit, $unitIds, true) && ($action === 'downgraded' || $role === null || $role === 'office_admin'))) {
                        unset($officeAdminAssignments[$uid]);
                    }
                    if ($action === 'downgraded') {
                        $demotedUserIds[$uid] = $uid;
                    }
                }
                if ($action === 'assigned' || ($action === 'downgraded' && in_array($role, ['viewer', 'editor'], true))) {
                    if (isset($userTombstones[$uid]) || (isset($users[$uid]) && ! $users[$uid]['is_active'])
                        || ! empty($employeesByIdentity[$userBindings[$uid]['identifier_sha256'] ?? ''])) {
                        continue;
                    }
                    foreach ($unitIds as $unitId) {
                        if ($action === 'assigned') {
                            foreach ($unitMemberRemovals as $removalKey => $removal) {
                                if ($removal['user_id'] === $uid && $removal['drive_unit_id'] === $unitId) {
                                    unset($unitMemberRemovals[$removalKey]);
                                }
                            }
                            if (($role ?? 'office_admin') === 'office_admin') {
                                // An IAM office assignment replaces only prior office-admin scope.
                                foreach ($unitMembers as $key => $member) {
                                    if ($member['user_id'] === $uid && $member['role'] === 'office_admin'
                                        && $member['drive_unit_id'] !== $unitId) {
                                        unset($unitMembers[$key]);
                                    }
                                }
                                $officeAdminAssignments[$uid] = $unitId;
                                unset($demotedUserIds[$uid]);
                            }
                        }
                        $unitMembers["{$unitId}:{$uid}"] = [
                            'drive_unit_id' => $unitId,
                            'user_id' => $uid,
                            'role' => $role ?? 'office_admin',
                            'bound_at_event' => isset($userBindings[$uid]),
                        ];
                    }
                }
            } elseif ($type === 'drive_share.revoked' && ! empty($p['id'])) {
                $sid = (int) $p['id'];
                $deletedShareIds[$sid] = $sid;
                $this->bindReplayReference($shareBindings, $sid, $p['share_binding'] ?? null);
            } elseif ($type === 'drive_share.bulk_revoked') {
                foreach ((array) ($p['deleted_share_ids'] ?? []) as $sid) {
                    $deletedShareIds[(int) $sid] = (int) $sid;
                    $this->bindReplayReference($shareBindings, (int) $sid, $p['share_bindings'][$sid] ?? null);
                }
            } elseif ($type === 'drive_folder.security_changed' && ! empty($p['id'])) {
                $fid = (int) $p['id'];
                $this->bindReplayReference($folderBindings, $fid, $p['origin_created_at'] ?? null);
                if (in_array($p['reason'] ?? '', ['deleted', 'force_deleted'], true)) {
                    unset($handedOverFolders[$fid]);
                    $folderTombstones[$fid] = ['id' => $fid, 'deleted_at' => $p['deleted_at'] ?? $cutoff];
                } elseif (array_key_exists('deleted_at', $p) && empty($p['deleted_at'])) {
                    unset($folderTombstones[$fid]);
                }
                if (! empty($p['is_restricted'])) {
                    $restrictedFolderIds[$fid] = $fid;
                }
            } elseif ($type === 'drive.folder_tree_moved') {
                foreach ((array) ($p['restricted_folder_ids'] ?? []) as $rfid) {
                    if ((int) $rfid > 0) {
                        $restrictedFolderIds[(int) $rfid] = (int) $rfid;
                        $this->bindReplayReference($folderBindings, (int) $rfid, $p['folder_bindings'][$rfid] ?? null);
                    }
                }
            } elseif ($type === 'drive.handover_personal') {
                $from = (int) ($p['from_user_id'] ?? 0);
                $to = (int) ($p['to_user_id'] ?? 0);
                $this->bindIdentity($userBindings, $from, $p['from_user_identity'] ?? null);
                $this->bindIdentity($userBindings, $to, $p['to_user_identity'] ?? null);
                $this->bindUnit($unitBindings, (int) ($p['unit_id'] ?? 0), $p['unit_slug'] ?? null);
                $link = [
                    'from_user_id' => $from,
                    'to_user_id' => $to,
                    'handover_unit_id' => $p['unit_id'] ?? null,
                    'bound_at_event' => isset($userBindings[$from], $userBindings[$to]),
                ];
                if (is_array($p['archive_folder'] ?? null) && ! empty($p['archive_folder']['id'])) {
                    $folder = $p['archive_folder'];
                    $id = (int) $folder['id'];
                    $this->bindReplayReference($folderBindings, $id, $folder['origin_created_at'] ?? null);
                    $handedOverFolders[$id] = ['archive_root' => true] + $link + $folder;
                }
                foreach ((array) ($p['handed_over_folders'] ?? []) as $folder) {
                    if (is_array($folder) && ! empty($folder['id'])) {
                        $id = (int) $folder['id'];
                        $this->bindReplayReference($folderBindings, $id, $folder['origin_created_at'] ?? null);
                        $old = $handedOverFolders[$id] ?? [];
                        $handedOverFolders[$id] = ['archive_root' => ! empty($old['archive_root'])] + $link + $folder;
                    }
                }
                foreach ((array) ($p['handed_over_files'] ?? []) as $file) {
                    if (is_array($file) && ! empty($file['id'])) {
                        $handedOverFiles[(int) $file['id']] = $link + $file;
                    }
                }
            } elseif ($type === 'location.security_changed' && ! empty($p['id']) && (empty($p['is_active']) || ($p['reason'] ?? '') === 'deleted')) {
                $lid = (string) $p['id'];
                $deactivatedLocationIds[$lid] = $lid;
            } elseif ($type === 'drive_file.security_changed' && ! empty($p['id'])) {
                $fid = (int) $p['id'];
                $reason = $p['reason'] ?? '';
                if (in_array($reason, ['deleted', 'force_deleted'], true)) {
                    unset($handedOverFiles[$fid]);
                    if ($reason === 'force_deleted') {
                        unset($fileTombstones[$fid]);
                        $forceDeletedFiles[$fid] = ['id' => $fid, 's3_key' => $p['s3_key'] ?? null];
                    } else {
                        $fileTombstones[$fid] = ['id' => $fid, 'deleted_at' => $p['deleted_at'] ?? $cutoff, 's3_key' => $p['s3_key'] ?? null];
                    }
                } elseif (array_key_exists('deleted_at', $p) && empty($p['deleted_at'])) {
                    unset($fileTombstones[$fid]);
                }
            }
        }

        foreach ($userBindings as $uid => $identity) {
            if (! empty($employeesByIdentity[$identity['identifier_sha256']])) {
                if (isset($users[$uid])) {
                    $users[$uid]['is_active'] = false;
                }
                $revokeUserIds[$uid] = $uid;
                $demotedUserIds[$uid] = $uid;
                unset($officeAdminAssignments[$uid]);
                $this->projectMembershipRemoval($unitMembers, $unitMemberRemovals, $uid, [], null);
            }
        }

        foreach ($folderTombstones as $id => $tombstone) {
            unset($handedOverFolders[$id]);
        }
        foreach ($fileTombstones + $forceDeletedFiles as $id => $tombstone) {
            unset($handedOverFiles[$id]);
        }

        return array_merge($base, [
            'authorization_journal' => $dependencies,
            'retired_users' => $resolved['retirements'],
            'replay_identity_version' => 1,
            'user_bindings' => $userBindings,
            'unit_bindings' => $unitBindings,
            'token_revocation_cutoff' => $cutoff,
            'revoke_all_tokens_before_cutoff' => false,
            'revoke_token_user_ids' => array_values($revokeUserIds),
            'users' => array_values($users),
            'employees' => array_values($employees),
            'deactivated_employee_ids' => array_values($deactivatedEmpIds),
            'demoted_admin_user_ids' => array_values($demotedUserIds),
            'unit_member_user_ids' => [],
            'office_admin_assignments' => $officeAdminAssignments,
            'user_tombstones' => array_values($userTombstones),
            'employee_tombstones' => array_values($employeeTombstones),
            'unit_members' => array_values($unitMembers),
            'unit_member_removals' => array_values($unitMemberRemovals),
            'deleted_share_ids' => array_values($deletedShareIds),
            'share_bindings' => $shareBindings,
            'folder_bindings' => $folderBindings,
            'folder_tombstones' => array_values($folderTombstones),
            'file_tombstones' => array_values($fileTombstones),
            'restricted_folder_ids' => array_values($restrictedFolderIds),
            'deactivated_location_ids' => array_values($deactivatedLocationIds),
            'handed_over_folders' => array_values($handedOverFolders),
            'handed_over_files' => array_values($handedOverFiles),
            'force_deleted_files' => array_values($forceDeletedFiles),
            'quarantined_objects' => [],
        ]);
    }
    private function bindIdentity(array &$bindings, int $id, ?array $identity, ?string $legacy = null): void
    {
        $identity ??= $legacy !== null ? DrSecurityOutboxService::replayIdentity($legacy) : null;
        if ($identity === null) {
            return;
        }
        $previous = $bindings[$id] ?? null;
        $digest = $identity['identifier_sha256'] ?? null;
        $createdAt = $identity['created_at'] ?? null;
        if ($id <= 0 || ! is_string($digest) || ! preg_match('/^[a-f0-9]{64}$/D', $digest)
            || ($previous && ($previous['identifier_sha256'] !== $digest
                || ($previous['created_at'] !== null && $createdAt !== null && $previous['created_at'] !== $createdAt)))) {
            throw new \RuntimeException('ambiguous_journal_identity');
        }
        $bindings[$id] = ['identifier_sha256' => $digest, 'created_at' => $previous['created_at'] ?? $createdAt];
    }

    private function bindUnit(array &$bindings, int $id, ?string $slug): void
    {
        if ($slug !== null) {
            if (isset($bindings[$id]) && $bindings[$id] !== $slug) {
                throw new \RuntimeException('ambiguous_journal_unit');
            }
            $bindings[$id] = $slug;
        }
    }

    private function bindReplayReference(array &$bindings, int $id, ?string $identity): void
    {
        if ($identity !== null) {
            if (isset($bindings[$id]) && $bindings[$id] !== $identity) {
                throw new \RuntimeException('ambiguous_journal_reference');
            }
            $bindings[$id] = $identity;
        }
    }

    private function projectMembershipRemoval(array &$members, array &$removals, int $uid, array $units, ?string $role): void
    {
        foreach ($members as $key => $member) {
            if ($member['user_id'] === $uid
                && ($units === [] || in_array($member['drive_unit_id'], $units, true))
                && ($role === null || $member['role'] === $role)) {
                unset($members[$key]);
            }
        }
        foreach ($units ?: [null] as $unitId) {
            $removals["{$uid}:{$unitId}:{$role}"] = ['user_id' => $uid, 'drive_unit_id' => $unitId, 'role' => $role];
        }
    }

}
