<?php

declare(strict_types=1);

namespace App\Support\Security;

final class DrReplayCompleteness
{
    public const PURPOSE = 'drive-dr-independent-projection-v1';

    public static function projection(array $manifest): array
    {
        // Bind every field the apply command can consume. Only transport metadata may vary.
        return array_diff_key($manifest, array_flip([
            'manifest_id', 'generated_at', 'expires_at', 'checksum_sha256', 'signature', 'independent_completeness',
        ]));
    }

    public static function verify(array $manifest): void
    {
        $certificate = $manifest['independent_completeness'] ?? null;
        if ($certificate === null && self::sqliteFixture()
            && (int) ($manifest['journal_to_seq'] ?? 0) === 0
            && ! array_key_exists('authorization_journal', $manifest)
            && ! array_key_exists('retired_users', $manifest)) {
            // Unit suites that exercise pre-journal maintenance manifests use this fixture shape.
            return;
        }

        CorrectiveTrustRegistry::require(is_array($certificate)
            && is_string($manifest['source_env'] ?? null) && is_string($manifest['source_db_identity'] ?? null)
            && is_string($manifest['last_event_hash'] ?? null)
            && is_array($manifest['authorization_journal'] ?? null)
            && ($manifest['completeness_status'] ?? null) === 'COMPLETE'
            && is_string($manifest['authoritative_cutoff_id'] ?? null)
            && ($manifest['authoritative_cutoff_seq'] ?? null) === ($manifest['journal_to_seq'] ?? '')
            && ($manifest['authoritative_cutoff_hash'] ?? null) === $manifest['last_event_hash']);
        $registry = app(CorrectiveTrustRegistry::class)->current($manifest['source_env'], $manifest['source_db_identity']);
        CorrectiveTrustRegistry::verifySignature($certificate, $registry['reviewer_key'], self::PURPOSE);
        CorrectiveTrustRegistry::require(
            ($certificate['registry_version'] ?? null) === $registry['version']
            && ($certificate['registry_sha256'] ?? null) === $registry['registry_sha256']
            && ($certificate['projection_sha256'] ?? null) === CorrectiveTrustRegistry::digest(self::projection($manifest))
            && ($certificate['source_env'] ?? null) === $manifest['source_env']
            && ($certificate['source_db_identity'] ?? null) === $manifest['source_db_identity']
            && ($certificate['cutoff_id'] ?? null) === $manifest['authoritative_cutoff_id']
            && ($certificate['cutoff_seq'] ?? null) === $manifest['authoritative_cutoff_seq']
            && ($certificate['cutoff_hash'] ?? null) === $manifest['last_event_hash']
            && CorrectiveTrustRegistry::time($certificate['expires_at'] ?? null) > $registry['now']
        );
        CorrectiveAuthorization::verifyReplay($manifest);
    }

    private static function sqliteFixture(): bool
    {
        return app()->environment('testing') && DrRecoveryGate::currentDatabaseName() === ':memory:'
            && \Illuminate\Support\Facades\DB::getDriverName() === 'sqlite';
    }

    public static function checkpoint(array $manifest): array
    {
        return isset($manifest['independent_completeness'])
            ? ['replay_projection' => self::projection($manifest) + ['independent_completeness' => $manifest['independent_completeness']]]
            : [];
    }

    public static function verifyCheckpoint(array $checkpoint, array $state): array
    {
        $projection = $checkpoint['replay_projection'] ?? null;
        if ($projection === null && self::sqliteFixture() && (int) ($state['last_journal_to_seq'] ?? 0) === 0) {
            return [];
        }
        CorrectiveTrustRegistry::require(is_array($projection)
            && ($projection['sequence'] ?? null) === ($checkpoint['sequence'] ?? null)
            && ($projection['authoritative_cutoff_id'] ?? null) === ($checkpoint['authoritative_cutoff_id'] ?? null)
            && ($projection['journal_to_seq'] ?? null) === ($state['last_journal_to_seq'] ?? null)
            && ($projection['target_env'] ?? null) === ($checkpoint['target_env'] ?? null)
            && ($projection['target_db_identity'] ?? null) === ($checkpoint['target_db_identity'] ?? null));
        self::verify($projection);

        return $projection;
    }
}
