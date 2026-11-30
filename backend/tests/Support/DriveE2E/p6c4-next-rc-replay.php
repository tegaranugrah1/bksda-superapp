<?php

declare(strict_types=1);

use App\Models\User;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService as Journal;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Tests\Support\DriveE2E\E2eSafetyGuard;

$backend = dirname(__DIR__, 3);
require $backend.'/vendor/autoload.php';
require_once __DIR__.'/E2eSafetyGuard.php';
E2eSafetyGuard::loadE2eEnvOrFail($backend, 'DISASTER_RECOVERY_E2E');
$app = require $backend.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
E2eSafetyGuard::enforceOrFail('DISASTER_RECOVERY_E2E', [], true);

$run = 'next-rc-'.bin2hex(random_bytes(8));
$scratch = storage_path('runs/'.$run);
mkdir($scratch, 0700, true);
$resolvedScratch = realpath($scratch);
if (! $resolvedScratch || dirname($resolvedScratch) !== realpath(storage_path('runs')) || basename($resolvedScratch) !== $run) {
    throw new LogicException('Unexpected rehearsal storage path.');
}
$app->useStoragePath($resolvedScratch);
config(['filesystems.archive_ops_dir' => $scratch.'/archive-ops', 'session.files' => $scratch.'/sessions']);
$journalDisk = array_replace(config('filesystems.disks.drive'), ['root' => $run, 'throw' => true]);
config(['filesystems.disks.dr_journal' => $journalDisk]);
$disk = Storage::disk('dr_journal');

foreach ([
    'DRIVE_DR_RECOVERY_STATE_PATH' => $scratch.'/gate.json',
    'DRIVE_REQUIRE_RECOVERY_STATE_FILE' => 'false',
    'DRIVE_DR_STATE_HMAC_KEY' => bin2hex(random_bytes(32)),
    'DRIVE_DR_JOURNAL_SIGNING_KEY' => bin2hex(random_bytes(32)),
    'DRIVE_DR_JOURNAL_KEY_ID' => $run,
    'DRIVE_DR_MANIFEST_HMAC_KEY' => bin2hex(random_bytes(32)),
    'DRIVE_DR_CUTOFF_KEY_ID' => $run.'-cutoff',
] as $key => $value) {
    putenv("{$key}={$value}");
    $_ENV[$key] = $_SERVER[$key] = $value;
}

function requireOk(bool $condition, string $check): void
{
    if (! $condition) {
        throw new LogicException($check);
    }
}

function runCommand(string $command, array $options): array
{
    $status = Artisan::call($command, $options);
    $output = trim(Artisan::output());
    if ($status !== 0) {
        preg_match('/FAIL-CLOSED \[([a-z_]+)\]/', $output, $match);
        throw new LogicException($command.' failed '.($match[1] ?? '(no reason code)'));
    }

    return json_decode((string) collect(explode("\n", $output))->last(), true, 512, JSON_THROW_ON_ERROR);
}

$exit = 0;
DB::beginTransaction();
try {
    // Isolate journal and recovery control rows from existing disposable volume data.
    foreach (['dr_recovery_interlocks', 'dr_journal_watermarks', 'dr_security_outbox'] as $table) {
        DB::statement("CREATE TEMP TABLE {$table} (LIKE public.{$table} INCLUDING ALL) ON COMMIT DROP");
    }
    DB::statement('CREATE TEMP SEQUENCE next_rc_outbox_id');
    DB::statement("ALTER TABLE pg_temp.dr_security_outbox ALTER COLUMN id SET DEFAULT nextval('pg_temp.next_rc_outbox_id')");

    $unit = DB::table('drive_units')->orderBy('id')->first();
    requireOk($unit !== null, 'The local disposable database needs a seeded Drive unit.');
    $user = User::factory()->create(['username' => $run, 'is_active' => true]);
    $membership = ['user_id' => $user->id, 'drive_unit_id' => $unit->id];
    DB::table('drive_unit_members')->insert($membership + ['role' => 'viewer', 'created_at' => now(), 'updated_at' => now()]);
    Journal::recordUnitMemberMutation($user->id, [$unit->id], 'assigned', 'e2e_fixture', 'viewer');
    $user->update(['is_active' => false]);
    $user->tokens()->delete();
    Journal::recordTokensRevoked($user, 'e2e_fixture_cleanup');
    $user->forceDelete();
    requireOk(DB::table('dr_security_outbox')->where('event_type', 'user.deleted')->exists(), 'Missing cleanup tombstone.');
    requireOk(DB::table('dr_security_outbox')->where('event_type', 'drive_unit_member.changed')->count() === 2, 'Missing cleanup membership revocation.');

    // PostgreSQL integrity control for the stale backup's absent parent.
    DB::statement('SAVEPOINT next_rc_fk_control');
    $sqlstate = null;
    try {
        DB::table('drive_unit_members')->insert($membership + ['role' => 'viewer', 'created_at' => now(), 'updated_at' => now()]);
    } catch (\Illuminate\Database\QueryException $error) {
        $sqlstate = $error->errorInfo[0] ?? null;
    } finally {
        DB::statement('ROLLBACK TO SAVEPOINT next_rc_fk_control');
        DB::statement('RELEASE SAVEPOINT next_rc_fk_control');
    }
    requireOk($sqlstate === '23503', 'PostgreSQL did not report the expected foreign-key violation.');

    $delivery = runCommand('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
    $repeat = runCommand('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
    requireOk($delivery['delivered_events'] > 0 && $repeat['delivered_events'] === 0, 'Unexpected delivery count.');
    requireOk($delivery['sealed_checkpoint'] === $repeat['sealed_checkpoint'], 'Checkpoint not reused.');
    requireOk(count($disk->files('checkpoints')) === 1, 'Expected one checkpoint in the run prefix.');

    $db = DrRecoveryGate::currentDatabaseName();
    $state = DrRecoveryGate::enterRecovery('Local Next RC rehearsal', $run, 'e2e', $db);
    $tail = DB::table('dr_security_outbox')->orderByDesc('journal_seq')->first();
    $cutoffKey = bin2hex(random_bytes(32));
    $keyPath = $scratch.'/cutoff.key';
    file_put_contents($keyPath, $cutoffKey);
    chmod($keyPath, 0600);
    $cutoff = Journal::signAuthoritativeCutoff([
        'artifact_type' => 'authoritative_incident_cutoff',
        'cutoff_id' => $run,
        'source_env' => 'e2e',
        'source_db_identity' => $db,
        'recovery_epoch' => $state['recovery_epoch'],
        'cutoff_seq' => (int) $tail->journal_seq,
        'last_committed_outbox_id' => (int) $tail->id,
        'last_committed_event_uuid' => $tail->event_uuid,
        'last_event_hash' => $tail->event_hash,
        'issued_at' => now()->toIso8601String(),
        'expires_at' => now()->addHour()->toIso8601String(),
    ], $cutoffKey, $run.'-cutoff');
    $cutoffPath = $scratch.'/cutoff.json';
    file_put_contents($cutoffPath, json_encode($cutoff, JSON_THROW_ON_ERROR));
    $manifestPath = $scratch.'/manifest.json';
    runCommand('drive:dr-generate-manifest', [
        '--out' => $manifestPath, '--sign' => true, '--authoritative-cutoff-file' => $cutoffPath,
        '--cutoff-key-file' => $keyPath, '--target-env' => 'e2e', '--target-db' => $db,
    ]);
    $manifest = json_decode((string) file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
    requireOk($manifest['unit_members'] === [] && $manifest['users'][0]['is_active'] === false, 'Manifest omitted the final revocation.');

    $options = ['--target-env' => 'e2e', '--target-host' => '127.0.0.1', '--target-port' => '5446',
        '--target-db' => $db, '--manifest' => $manifestPath, '--checkpoint' => $scratch.'/checkpoint.json'];
    $plan = runCommand('drive:dr-reconcile', $options + ['--dry-run' => true]);
    $apply = runCommand('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']]);
    requireOk(DrRecoveryGate::isLocked(), 'The rehearsal gate must remain locked.');
    requireOk(! DB::table('users')->where('id', $user->id)->exists(), 'Cleanup reintroduced a user.');
    requireOk(! DB::table('drive_unit_members')->where($membership)->exists(), 'Cleanup reintroduced a membership.');
    echo json_encode(['result' => 'PASS', 'pg_version' => DB::scalar('SHOW server_version'), 'journal_events' => $delivery['delivered_events'], 'fk_control_sqlstate' => $sqlstate,
        'manifest_sha256' => hash_file('sha256', $manifestPath), 'checkpoint_reused' => true, 'gate_locked' => true,
        'apply_action' => $apply['action'], 'user_and_membership_absent' => true], JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $e) {
    $message = $e instanceof LogicException ? $e->getMessage() : $e::class;
    fwrite(STDERR, 'Next RC rehearsal failed: '.$message.PHP_EOL);
    $exit = 1;
} finally {
    while (DB::transactionLevel() > 0) {
        DB::rollBack();
    }
    foreach ($disk->allFiles() as $path) {
        $disk->delete($path);
    }
    File::deleteDirectory($resolvedScratch);
}
exit($exit);
