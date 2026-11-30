<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Support\Security\CorrectiveTrustRegistry;
use App\Support\Security\DrReplayCompleteness;
use App\Support\Security\DrTimestamp;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\CorrectiveAuthorizationFixture;
use Tests\TestCase;

final class DrIndependentTrustTest extends TestCase
{
    private string $directory;
    private CorrectiveAuthorizationFixture $authority;
    private CorrectiveTrustRegistry $registry;

    protected function setUp(): void
    {
        parent::setUp();
        $this->directory = sys_get_temp_dir().'/dr-independent-'.Str::uuid();
        mkdir($this->directory.'/cache', 0700, true);
        mkdir($this->directory.'/custody', 0700);
        $this->authority = new CorrectiveAuthorizationFixture(
            $this->directory.'/cache', 'testing', 'fixture-db', $this->directory.'/custody',
        );
        $this->registry = new CorrectiveTrustRegistry($this->directory.'/cache', $this->directory.'/custody');
        $this->app->instance(CorrectiveTrustRegistry::class, $this->registry);
        $this->authority->publish();
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->directory);
        parent::tearDown();
    }

    public static function unavailableTrust(): array
    {
        return array_map(static fn ($case) => [$case], [
            'no external pin', 'expired head', 'stale external time', 'clock behind trusted time',
            'mixed versions', 'bad registry digest', 'untrusted replacement anchor',
        ]);
    }

    #[DataProvider('unavailableTrust')]
    public function test_stale_missing_or_untrusted_external_material_is_denied(string $case): void
    {
        switch ($case) {
            case 'no external pin': unlink($this->directory.'/custody/pin.json'); break;
            case 'expired head': $this->authority->publish(headOverrides: ['expires_at' => '2000-01-01T00:00:00.000000Z']); break;
            case 'stale external time': $this->authority->refreshPin(DrTimestamp::toUtcIso8601(now()->subMinutes(2), true)); break;
            case 'clock behind trusted time': $this->authority->refreshPin(DrTimestamp::toUtcIso8601(now()->addMinutes(2), true)); break;
            case 'mixed versions': $this->authority->publish(2, raiseFloor: false); break;
            case 'bad registry digest': $this->authority->publish(headOverrides: ['registry_sha256' => str_repeat('0', 64)]); break;
            case 'untrusted replacement anchor':
                $file = $this->directory.'/custody/anchors.json';
                $anchor = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
                $anchor['registry_key'] = base64_encode(sodium_crypto_sign_publickey(sodium_crypto_sign_keypair()));
                file_put_contents($file, json_encode($anchor, JSON_THROW_ON_ERROR));
                break;
        }

        $this->expectException(\RuntimeException::class);
        $this->registry->current('testing', 'fixture-db');
    }

    public function test_journal_without_actions_requires_independent_certification(): void
    {
        $projection = [
            'source_env' => 'testing', 'source_db_identity' => 'fixture-db', 'journal_to_seq' => 16,
            'authoritative_cutoff_id' => 'synthetic-cutoff', 'authoritative_cutoff_seq' => 16,
            'last_event_hash' => str_repeat('1', 64), 'authoritative_cutoff_hash' => str_repeat('1', 64),
            'completeness_status' => 'COMPLETE', 'authorization_journal' => [], 'retired_users' => [],
        ];
        $certified = $projection + ['independent_completeness' => $this->authority->certificate($projection)];
        DrReplayCompleteness::verify($certified);
        $projection['user_tombstones'] = [313];
        $this->expectException(\RuntimeException::class);
        DrReplayCompleteness::verify($projection + $certified);
    }
}
