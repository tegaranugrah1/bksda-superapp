<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Support\Security\CorrectiveAuthorization as Authorization;
use App\Support\Security\CorrectiveTrustRegistry as Trust;
use App\Support\Security\DrSecurityOutboxService as Journal;
use App\Support\Security\DrTimestamp;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Support\CorrectiveAuthorizationFixture;
use Tests\TestCase;

final class CorrectiveAuthorizationTest extends TestCase
{
    private string $directory;
    private CorrectiveAuthorizationFixture $fixture;
    private array $event;
    private array $identity;

    protected function setUp(): void
    {
        parent::setUp();
        $this->directory = sys_get_temp_dir().'/dr-trust-'.Str::uuid();
        mkdir($this->directory, 0700);
        $this->app->instance(Trust::class, new Trust($this->directory));
        $this->fixture = new CorrectiveAuthorizationFixture($this->directory, 'testing', 'fixture-db');
        $payload = ['id' => 123, 'username' => 'synthetic-user'];
        $this->identity = Journal::replayIdentity($payload['username'], DrTimestamp::parseToUtc('2020-02-01T00:00:00Z'));
        $this->event = [
            'event_uuid' => (string) Str::uuid(), 'journal_seq' => 13,
            'event_type' => 'user.iam_changed', 'aggregate_type' => 'user', 'aggregate_id' => '123',
            'payload' => $payload, 'payload_sha256' => Trust::digest($payload), 'prev_event_hash' => str_repeat('1', 64),
        ];
        $this->event['event_hash'] = Journal::computeEventHash(13, $this->event['event_uuid'], $this->event['event_type'],
            $this->event['payload_sha256'], $this->event['prev_event_hash']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->directory);
        parent::tearDown();
    }

    public static function lifecycle(): array
    {
        return [
            'active' => ['ACTIVE', '2023', null, true],
            'retired historical' => ['RETIRED', '2023', '2024', true],
            'expired historical' => ['EXPIRED', '2023', null, true],
            'after retirement' => ['RETIRED', '2024', '2023', false],
            'at retirement' => ['RETIRED', '2024', '2024', false],
            'before validity' => ['ACTIVE', '2021', null, false],
            'at expiry' => ['EXPIRED', '2025', null, false],
            'revoked' => ['REVOKED', '2023', null, false],
            'compromised' => ['COMPROMISED', '2023', null, false],
            'unknown' => ['UNKNOWN', '2023', null, false],
        ];
    }

    #[DataProvider('lifecycle')]
    public function test_independently_timed_lifecycle(string $status, string $issued, ?string $retired, bool $allowed): void
    {
        $this->fixture->publish(lifecycle: [
            'status' => $status, 'valid_from' => '2022-01-01T00:00:00.000000Z',
            'valid_until' => '2025-01-01T00:00:00.000000Z', 'retired_at' => $retired ? $retired.'-01-01T00:00:00.000000Z' : null,
        ]);
        $proof = $this->fixture->proof($this->event, $this->identity, ['issued_at' => $issued.'-01-01T00:00:00.000000Z']);
        if (! $allowed) {
            $this->expectException(RuntimeException::class);
        }
        $envelope = Authorization::verify($proof, 'testing', 'fixture-db');
        Authorization::verifyAnchor($envelope, $this->event);
        $this->assertSame($proof['envelope'], $envelope);
    }

    public static function invalidProofs(): array
    {
        return array_map(static fn ($case) => [$case], [
            'missing timestamp', 'backdated', 'missing creation', 'missing deletion', 'wrong evidence digest',
            'tampered signature', 'unknown fingerprint', 'wrong hash', 'wrong uuid', 'wrong payload hash',
            'wrong subject', 'wrong environment', 'wrong database', 'incomplete modern identity',
        ]);
    }

    #[DataProvider('invalidProofs')]
    public function test_rejects_invalid_proof_or_anchor(string $case): void
    {
        $this->fixture->publish();
        $anchor = array_intersect_key($this->event, array_flip(['journal_seq', 'event_uuid', 'event_hash', 'payload_sha256']));
        $changes = match ($case) {
            'missing creation' => ['evidence' => ['identity_sha256' => str_repeat('1', 64), 'deletion_sha256' => str_repeat('2', 64)]],
            'missing deletion' => ['evidence' => ['identity_sha256' => str_repeat('1', 64), 'creation_sha256' => str_repeat('2', 64)]],
            'wrong evidence digest' => ['evidence_sha256' => str_repeat('3', 64)],
            'unknown fingerprint' => ['key_fingerprint' => str_repeat('4', 64)],
            'wrong hash' => ['anchor' => ['event_hash' => str_repeat('5', 64)] + $anchor],
            'wrong uuid' => ['anchor' => ['event_uuid' => (string) Str::uuid()] + $anchor],
            'wrong payload hash' => ['anchor' => ['payload_sha256' => str_repeat('6', 64)] + $anchor],
            'wrong subject' => ['subject' => ['id' => 124, 'identity' => $this->identity]],
            'wrong environment' => ['source_env' => 'wrong'],
            'wrong database' => ['source_db_identity' => 'wrong'],
            default => [],
        };
        $proof = $this->fixture->proof($this->event, $this->identity, $changes,
            $case === 'backdated' ? '2024-01-01T00:00:00.000000Z' : null);
        if ($case === 'missing timestamp') {
            unset($proof['timestamp']);
        } elseif ($case === 'tampered signature') {
            $proof['envelope']['ed25519_sig'] = base64_encode(str_repeat('x', 64));
        } elseif ($case === 'incomplete modern identity') {
            $this->event['payload']['identity'] = ['identifier_sha256' => $this->identity['identifier_sha256']];
        }
        $this->expectException(RuntimeException::class);
        Authorization::verifyAnchor(Authorization::verify($proof, 'testing', 'fixture-db'), $this->event);
    }

    public function test_signed_head_and_registry_rollback_fails(): void
    {
        $this->fixture->publish(2);
        $proof = $this->fixture->proof($this->event, $this->identity);
        Authorization::verify($proof, 'testing', 'fixture-db');
        $this->fixture->publish(1, raiseFloor: false);
        $this->expectException(RuntimeException::class);
        Authorization::verify($proof, 'testing', 'fixture-db');
    }

    public function test_registry_tampering_fails(): void
    {
        $this->fixture->publish();
        $path = $this->directory.'/registry.json';
        file_put_contents($path, str_replace('"status":"ACTIVE"', '"status":"RETIRED"', file_get_contents($path)));
        $this->expectException(RuntimeException::class);
        Authorization::verify($this->fixture->proof($this->event, $this->identity), 'testing', 'fixture-db');
    }

    public function test_reused_authorization_for_different_subject_fails(): void
    {
        $this->fixture->publish();
        $proof = $this->fixture->proof($this->event, $this->identity);
        $anotherEvent = ['aggregate_id' => '124'] + $this->event;
        $another = $this->fixture->proof($anotherEvent, $this->identity,
            ['authorization_id' => $proof['envelope']['authorization_id']]);
        $proofs = [
            ['proof' => $proof, 'anchor_receipt' => Authorization::anchorReceipt($this->event)],
            ['proof' => $another, 'anchor_receipt' => Authorization::anchorReceipt($anotherEvent)],
        ];
        $this->expectException(RuntimeException::class);
        Authorization::verifyReplay(['corrective_authorizations' => $proofs, 'journal_to_seq' => 20,
            'corrective_authorizations_sha256' => Trust::digest($proofs), 'source_env' => 'testing', 'source_db_identity' => 'fixture-db']);
    }

    public function test_replay_checks_anchor_even_with_unchanged_envelope_and_valid_proof_digest(): void
    {
        $this->fixture->publish();
        $proof = $this->fixture->proof($this->event, $this->identity);
        $receipt = Authorization::anchorReceipt($this->event);
        $document = ['journal_to_seq' => 20, 'source_env' => 'testing', 'source_db_identity' => 'fixture-db'];
        $proofs = [['proof' => $proof, 'anchor_receipt' => $receipt]];
        Authorization::verifyReplay($document + ['corrective_authorizations' => $proofs,
            'corrective_authorizations_sha256' => Trust::digest($proofs)]);
        $proofs[0]['anchor_receipt']['prev_event_hash'] = str_repeat('9', 64);
        $this->expectException(RuntimeException::class);
        Authorization::verifyReplay($document + ['corrective_authorizations' => $proofs,
            'corrective_authorizations_sha256' => Trust::digest($proofs)]);
    }

    public function test_replay_requires_original_proof_and_digest(): void
    {
        $this->expectException(RuntimeException::class);
        Authorization::verifyReplay(['journal_to_seq' => 20, 'corrective_authorizations_sha256' => Trust::digest([])]);
    }

    public function test_ordinary_timestamp_rotation_preserves_historical_receipts(): void
    {
        $this->fixture->publish();
        $proof = $this->fixture->proof($this->event, $this->identity, ['issued_at' => '2024-01-01T00:00:00.000000Z']);
        $this->fixture->rotateTimestampAuthority(2);
        $this->assertSame($proof['envelope'], Authorization::verify($proof, 'testing', 'fixture-db'));
    }

    public function test_compromised_timestamp_history_is_not_eligible_for_replay(): void
    {
        $this->fixture->publish();
        $proof = $this->fixture->proof($this->event, $this->identity, ['issued_at' => '2024-01-01T00:00:00.000000Z']);
        $this->fixture->rotateTimestampAuthority(2, 'COMPROMISED');
        $this->expectException(RuntimeException::class);
        Authorization::verify($proof, 'testing', 'fixture-db');
    }

    public function test_legacy_wita_derivation_preserves_explicit_utc_and_microseconds(): void
    {
        config(['app.timezone' => 'Asia/Makassar']);
        $this->assertSame('2026-11-29T15:37:37.000000Z', DrTimestamp::toUtcIso8601('2026-11-29 23:37:37', true));
        $this->assertSame('2026-11-29T23:37:37.000000Z', DrTimestamp::toUtcIso8601('2026-11-29T23:37:37Z', true));
        $this->assertSame('2026-11-29T16:00:00.000001Z', DrTimestamp::toUtcIso8601('2026-11-30 00:00:00.000001', true));
        $this->assertSame('2026-11-29T15:59:59.999999Z', DrTimestamp::toUtcIso8601('2026-11-29T23:59:59.999999+08:00', true));
    }
}
