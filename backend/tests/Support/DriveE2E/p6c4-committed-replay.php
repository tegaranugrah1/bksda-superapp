<?php

declare(strict_types=1);

use App\Models\User;
use App\Support\Security\DrRecoveryGate as Gate;
use App\Support\Security\DrSecurityOutboxService as Journal;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Support\DriveE2E\E2eSafetyGuard;
use Tests\Support\DriveE2E\IntegrityAndCleanupService;

$backend = dirname(__DIR__, 3);
require $backend.'/vendor/autoload.php';
E2eSafetyGuard::loadE2eEnvOrFail($backend, 'DISASTER_RECOVERY_E2E');
$app = require $backend.'/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();
E2eSafetyGuard::enforceOrFail('DISASTER_RECOVERY_E2E', [], true);

function must(bool $ok, string $reason): void
{
    if (! $ok) {
        throw new LogicException($reason);
    }
}

function command(string $name, array $options): array
{
    $status = Artisan::call($name, $options);
    $output = trim(Artisan::output());
    if ($status !== 0) {
        preg_match('/FAIL-CLOSED \[([a-z_]+)\]/', $output, $match);
        throw new LogicException($name.' failed '.($match[1] ?? '(no reason code)'));
    }

    return json_decode((string) collect(explode("\n", $output))->last(), true, 512, JSON_THROW_ON_ERROR);
}

$schema = getenv('NEXT_RC_DISPOSABLE_SCHEMA');
$mode = $argv[1] ?? '';
must(is_string($schema) && preg_match('/^next_rc_[a-f0-9]{12}$/D', $schema) === 1, 'Missing disposable schema.');
$root = storage_path('runs');
$dir = $root.DIRECTORY_SEPARATOR.$schema;
must(realpath($dir) === realpath($root).DIRECTORY_SEPARATOR.$schema, 'Invalid scratch directory.');
$app->useStoragePath($dir);
config([
    'filesystems.archive_ops_dir' => $dir.'/archive-ops',
    'session.files' => $dir.'/sessions',
    'database.connections.pgsql.search_path' => $schema,
    'filesystems.disks.dr_journal' => array_replace(config('filesystems.disks.drive'), ['root' => $schema, 'throw' => true]),
]);
DB::purge('pgsql');
must(DB::scalar('SELECT current_schema()') === $schema && Gate::currentDatabaseName() === 'bksda_superapp_e2e_dr', 'Unsafe target.');
$disk = Storage::disk('dr_journal');
if ($mode === 'cleanup') {
    foreach ($disk->allFiles() as $path) {
        $disk->delete($path);
    }
    exit;
}

$db = Gate::currentDatabaseName();
$keys = [];
foreach (['STATE', 'JOURNAL', 'MANIFEST', 'CUTOFF'] as $label) {
    $path = $dir.'/'.strtolower($label).'.key';
    if (str_starts_with($mode, 'seed-')) {
        file_put_contents($path, bin2hex(random_bytes(32)));
        chmod($path, 0600);
    }
    $keys[$label] = (string) file_get_contents($path);
}
foreach ([
    'DRIVE_DR_RECOVERY_STATE_PATH' => $dir.'/gate.json',
    'DRIVE_REQUIRE_RECOVERY_STATE_FILE' => 'false',
    'DRIVE_DR_STATE_HMAC_KEY' => $keys['STATE'],
    'DRIVE_DR_JOURNAL_SIGNING_KEY' => $keys['JOURNAL'],
    'DRIVE_DR_JOURNAL_KEY_ID' => $schema,
    'DRIVE_DR_MANIFEST_HMAC_KEY' => $keys['MANIFEST'],
    'DRIVE_DR_CUTOFF_KEY_ID' => $schema.'-cutoff',
] as $name => $value) {
    putenv("{$name}={$value}");
    $_ENV[$name] = $_SERVER[$name] = $value;
}

try {
    $result = ['mode' => $mode, 'database_version' => DB::scalar('SHOW server_version')];
    $manifestPath = $dir.'/manifest.json';
    $checkpointPath = $dir.'/checkpoint.json';
    $gen = ['--sign' => true, '--out' => $manifestPath, '--authoritative-cutoff-file' => $dir.'/cutoff.json',
        '--cutoff-key-file' => $dir.'/cutoff.key', '--target-env' => 'e2e', '--target-db' => $db];
    $options = ['--target-env' => 'e2e', '--target-host' => '127.0.0.1', '--target-port' => '5446', '--target-db' => $db,
        '--manifest' => $manifestPath, '--checkpoint' => $checkpointPath];

    if (in_array($mode, ['seed-clean', 'seed-stale'], true)) {
        $stale = $mode === 'seed-stale';
        $fixture = DB::transaction(function () use ($schema, $stale): array {
            $uid = DB::table('drive_units')->insertGetId(['slug' => $schema, 'name' => 'Synthetic replay unit',
                'storage_quota_bytes' => 1048576, 'created_at' => now(), 'updated_at' => now()]);
            $old = User::factory()->create(['username' => $schema.'-old', 'is_active' => true]);
            $recipient = User::factory()->create(['username' => $schema.'-recipient', 'is_active' => true]);
            $ownerId = $stale ? $old->id : $recipient->id;
            $folder = \App\Models\DriveFolder::create(['name' => 'Synthetic handover', 'user_id' => $ownerId, 'is_restricted' => true]);
            $file = \App\Models\DriveFile::create(['name' => 'synthetic.txt', 's3_key' => $schema.'/synthetic.txt',
                'user_id' => $ownerId, 'folder_id' => $folder->id, 'mime_type' => 'text/plain', 'size_bytes' => 1]);
            $link = ['user_id' => $recipient->id, 'unit_id' => null];
            Journal::record('drive.handover_personal', 'user', $old->id, [
                'from_user_id' => $old->id, 'to_user_id' => $recipient->id,
                'handed_over_folders' => [$link + ['id' => $folder->id, 'name' => $folder->name, 'is_restricted' => true,
                    'parent_id' => null, 'origin_created_at' => \App\Support\Security\DrTimestamp::toUtcIso8601($folder->created_at, withMicroseconds: true)]],
                'handed_over_files' => [$link + ['id' => $file->id, 'folder_id' => $folder->id,
                    'storage_key_sha256' => hash('sha256', $file->s3_key)]],
            ]);
            Journal::recordUnitMemberMutation($old->id, [$uid], 'assigned', 'synthetic_fixture', 'viewer');
            $member = ['drive_unit_id' => $uid, 'user_id' => $old->id,
                'role' => 'viewer', 'created_at' => now(), 'updated_at' => now()];
            DB::table('drive_unit_members')->insert($member);
            return [
                'old' => $old->id, 'owner' => $recipient->id, 'folder' => $folder->id, 'file' => $file->id, 'stale' => $stale,
                'corrective_identity' => Journal::replayIdentity($old->username, $old->created_at),
                'snapshot_user' => (array) DB::table('users')->where('id', $old->id)->first(),
                'snapshot_member' => $member,
            ];
        });

        // Build and deliver the journal after invoking the same cleanup service as Stage3c.
        DB::transaction(function () use ($fixture): void {
            DB::table('drive_files')->where('id', $fixture['file'])->update(['user_id' => $fixture['owner']]);
            DB::table('drive_folders')->where('id', $fixture['folder'])->update(['user_id' => $fixture['owner']]);
        });
        IntegrityAndCleanupService::appendPendingResource($schema, 'user_id', $fixture['old']);
        $receipt = IntegrityAndCleanupService::cleanupRun($schema);
        foreach (['users', 'drive_unit_members'] as $count) {
            must(($receipt['db_deleted'][$count] ?? 0) === 1, 'Cleanup fixture row did not get removed.');
        }
        foreach (['user.deleted', 'user.tokens_revoked'] as $event) {
            must(DB::table('dr_security_outbox')->where('event_type', $event)->exists(), 'Cleanup lifecycle event missing.');
        }
        must(DB::table('dr_security_outbox')->where('event_type', 'drive_unit_member.changed')
            ->whereRaw("payload_json::jsonb->>'action' = ?", ['revoked'])->exists(), 'Cleanup revocation event missing.');
        $evidenceSha = hash('sha256', 'synthetic attestation '.$schema);
        $bindingEventUuid = DB::table('dr_security_outbox')->where('event_type', 'user.iam_changed')
            ->where('aggregate_id', (string) $fixture['old'])->value('event_uuid');
        $authorizationId = (string) \Illuminate\Support\Str::uuid();
        $keypair = sodium_crypto_sign_keypair();
        $_ENV['DRIVE_DR_CORRECTIVE_VERIFY_KEY'] = base64_encode(sodium_crypto_sign_publickey($keypair));
        $signed = Journal::canonicalJson([
            'purpose' => 'drive-dr-corrective-user-deletion-v1',
            'source_env' => app()->environment(),
            'source_db_identity' => $db,
            'deletion' => ['id' => (int) $fixture['old'], 'identity' => $fixture['corrective_identity'],
                'evidence_sha256' => $evidenceSha, 'binding_event_uuid' => $bindingEventUuid, 'authorization_id' => $authorizationId],
        ]);
        $signature = base64_encode(sodium_crypto_sign_detached($signed, sodium_crypto_sign_secretkey($keypair)));
        unset($keypair);
        try {
            Journal::recordCorrectiveUserDeletion((int) $fixture['old'], $fixture['corrective_identity'],
                hash('sha256', 'incorrect synthetic evidence'), $bindingEventUuid, $authorizationId, $signature);
            must(false, 'Incorrect evidence authorization accepted.');
        } catch (\DomainException $e) {
            must(str_contains($e->getMessage(), 'authorization'), 'Wrong corrective authorization failure.');
        }
        $firstCorrection = Journal::recordCorrectiveUserDeletion((int) $fixture['old'], $fixture['corrective_identity'],
            $evidenceSha, $bindingEventUuid, $authorizationId, $signature);
        $repeatCorrection = Journal::recordCorrectiveUserDeletion((int) $fixture['old'], $fixture['corrective_identity'],
            $evidenceSha, $bindingEventUuid, $authorizationId, $signature);
        must($firstCorrection && $firstCorrection->id === $repeatCorrection?->id, 'Corrective event was appended twice.');
        unset($fixture['corrective_identity']);
        if ($stale) {
            // Restore pre-cleanup fixture rows without manufacturing new source journal events.
            DB::transaction(function () use ($fixture): void {
                DB::table('users')->insert($fixture['snapshot_user']);
                DB::table('drive_unit_members')->insert($fixture['snapshot_member']);
                DB::table('drive_files')->where('id', $fixture['file'])->update(['user_id' => $fixture['old']]);
                DB::table('drive_folders')->where('id', $fixture['folder'])->update(['user_id' => $fixture['old']]);
            });
        }
        if ($stale) {
            $fixture['asset_tombstones'] = DB::transaction(function () use ($fixture, $schema): array {
                $folder = \App\Models\DriveFolder::create(['name' => 'Synthetic tombstone', 'user_id' => $fixture['owner']]);
                $file = \App\Models\DriveFile::create(['name' => 'deleted.txt', 's3_key' => $schema.'/deleted.txt',
                    'user_id' => $fixture['owner'], 'folder_id' => $folder->id, 'mime_type' => 'text/plain', 'size_bytes' => 1]);
                $file->delete();
                $folder->delete();
                DB::table('drive_files')->where('id', $file->id)->update(['deleted_at' => null]);
                DB::table('drive_folders')->where('id', $folder->id)->update(['deleted_at' => null]);

                return ['folder' => $folder->id, 'file' => $file->id];
            });
        }
        unset($fixture['snapshot_user'], $fixture['snapshot_member']);
        if ($stale) {
            $fixture['office_transfer'] = DB::transaction(function () use ($schema): array {
                $oldUnit = DB::table('drive_units')->where('slug', $schema)->value('id');
                $newUnit = DB::table('drive_units')->insertGetId([
                    'slug' => $schema.'-new-office', 'name' => 'Synthetic destination',
                    'storage_quota_bytes' => 1048576, 'created_at' => now(), 'updated_at' => now(),
                ]);
                $location = \App\Modules\Bmn\Models\Location::create([
                    'name' => 'Synthetic destination', 'code' => 'SYN-TRANSFER', 'location_type' => 'seksi', 'unit_kerja' => 'SKW I Berau',
                    'drive_unit_id' => $newUnit, 'is_active' => true,
                ]);
                $admin = User::factory()->create([
                    'username' => '99'.str_pad((string) hexdec(substr($schema, -12)), 16, '0', STR_PAD_LEFT), 'is_active' => true, 'role' => 'admin',
                    'access_modules' => ['drive'], 'module_roles' => ['drive' => 'admin'],
                ]);
                \App\Modules\Kepegawaian\Models\Employee::create([
                    'nip' => $admin->username, 'nama_lengkap' => 'Synthetic office delegate', 'is_active' => true,
                    'location_id' => $location->id, 'satuan_kerja' => 'Synthetic office',
                ]);
                DB::table('drive_unit_members')->insert([
                    'drive_unit_id' => $oldUnit, 'user_id' => $admin->id, 'role' => 'office_admin',
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                Journal::recordUnitMemberMutation($admin->id, [$newUnit], 'assigned', 'iam_kepegawaian', 'office_admin');

                return ['user' => $admin->id, 'old' => $oldUnit, 'new' => $newUnit];
            });
        }

        file_put_contents($dir.'/fixture.json', json_encode($fixture, JSON_THROW_ON_ERROR));
        $first = command('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
        $again = command('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
        must($first['sealed_checkpoint'] === $again['sealed_checkpoint'] && count($disk->files('checkpoints')) === 1, 'Checkpoint changed.');
        $state = Gate::enterRecovery('Synthetic committed recovery', 'next-rc-local', 'e2e', $db);
        $tail = DB::table('dr_security_outbox')->orderByDesc('journal_seq')->first();
        $cutoff = Journal::signAuthoritativeCutoff([
            'artifact_type' => 'authoritative_incident_cutoff', 'cutoff_id' => $schema, 'source_env' => 'e2e',
            'source_db_identity' => $db, 'recovery_epoch' => $state['recovery_epoch'],
            'cutoff_seq' => (int) $tail->journal_seq, 'last_committed_outbox_id' => (int) $tail->id,
            'last_committed_event_uuid' => $tail->event_uuid, 'last_event_hash' => $tail->event_hash,
            'issued_at' => now()->toIso8601String(), 'expires_at' => now()->addHour()->toIso8601String(),
        ], $keys['CUTOFF'], $schema.'-cutoff');
        file_put_contents($dir.'/cutoff.json', json_encode($cutoff, JSON_THROW_ON_ERROR));
        $result += ['journal_events' => $first['delivered_events'], 'checkpoint_reused' => true, 'cleanup_lifecycle_verified' => true];
    } elseif ($mode === 'legacy-red') {
        foreach (['GenerateDrManifestCommand', 'DriveDrReconcileCommand'] as $class) {
            require $dir.'/Baseline'.$class.'.php';
            $kernel->registerCommand($app->make('App\\Console\\Commands\\Baseline'.$class));
        }
        command('drive:dr-generate-manifest', $gen);
        $plan = command('drive:dr-reconcile', $options + ['--dry-run' => true]);
        $exit = Artisan::call('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']]);
        must($exit !== 0 && str_contains(Artisan::output(), 'SQLSTATE[23503]'), 'Old command did not report the expected FK failure.');
        $result['actual_sqlstate'] = '23503';
    } elseif (in_array($mode, ['apply', 'negative', 'repeat'], true)) {
        if ($mode !== 'repeat') {
            command('drive:dr-generate-manifest', $gen);
            $manifest = json_decode((string) file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
            $fixture = json_decode((string) file_get_contents($dir.'/fixture.json'), true, 512, JSON_THROW_ON_ERROR);
            must($manifest['user_tombstones'] === [(int) $fixture['old']]
                && ! in_array((int) $fixture['old'], array_column($manifest['unit_members'], 'user_id'), true),
                'Corrective tombstone or grant projection mismatch.');
        }
        if ($mode === 'negative') {
            unset($manifest['checksum_sha256'], $manifest['signature']);
            $f = $fixture;
            $cases = [
                'username_mismatch' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['user_bindings'][$f['old']]['identifier_sha256'] = hash('sha256', 'different-synthetic-identity');
                }],
                'created_at_mismatch' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['user_bindings'][$f['old']]['created_at'] = '2000-01-01T00:00:00.000000Z';
                }],
                'missing_user_binding' => ['dr_identity_binding_missing', static function (array &$m) use ($f): void {
                    unset($m['user_bindings'][$f['old']]);
                }],
                'unit_slug_mismatch' => ['dr_unit_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['unit_bindings'][$f['office_transfer']['new']] = 'different-synthetic-office';
                }],
                'missing_unit_binding' => ['dr_unit_identity_binding_missing', static function (array &$m) use ($f): void {
                    unset($m['unit_bindings'][$f['office_transfer']['new']]);
                }],
                'folder_identity_mismatch' => ['dr_handover_folder_identity_mismatch', static function (array &$m): void {
                    $m['handed_over_folders'][0]['origin_created_at'] = '2000-01-01T00:00:00.000000Z';
                }],
                'file_key_mismatch' => ['dr_handover_file_identity_mismatch', static function (array &$m): void {
                    $m['handed_over_files'][0]['storage_key_sha256'] = hash('sha256', 'different-synthetic-object');
                }],
                'missing_file' => ['dr_handover_file_missing', static function (array &$m): void {
                    $m['handed_over_files'][0]['id'] = 1999000000;
                }],
                'handover_party_mismatch' => ['dr_handover_party_mismatch', static function (array &$m): void {
                    $m['handed_over_files'][0]['to_user_id'] = 1999000000;
                }],
                'missing_parent' => ['dr_handover_parent_mismatch', static function (array &$m): void {
                    $m['handed_over_files'][0]['folder_id'] = 1999000000;
                }],
            ];
            foreach ($cases as $case => [$reason, $mutate]) {
                $candidate = $manifest;
                $mutate($candidate);
                file_put_contents($manifestPath, json_encode(Gate::signManifest($candidate, $keys['MANIFEST']), JSON_THROW_ON_ERROR));
                $plan = command('drive:dr-reconcile', $options + ['--dry-run' => true]);
                $exit = Artisan::call('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']]);
                $failure = Artisan::output();
                preg_match('/FAIL-CLOSED \\[([a-z_]+)\\]/', $failure, $matches);
                must($exit !== 0 && str_contains($failure, $reason), 'Unexpected failure for '.$case.': '.($matches[1] ?? '(no reason code)'));
                $transfer = $f['office_transfer'];
                must((bool) DB::table('users')->where('id', $f['old'])->value('is_active')
                    && DB::table('drive_unit_members')->where('user_id', $f['old'])->exists()
                    && DB::table('drive_unit_members')->where('user_id', $transfer['user'])->where('drive_unit_id', $transfer['old'])->exists()
                    && ! DB::table('drive_unit_members')->where('user_id', $transfer['user'])->where('drive_unit_id', $transfer['new'])->exists()
                    && (int) DB::table('drive_folders')->where('id', $f['folder'])->value('user_id') === (int) $f['old']
                    && DB::table('drive_folders')->where('id', $f['asset_tombstones']['folder'])->value('deleted_at') === null
                    && DB::table('drive_files')->where('id', $f['asset_tombstones']['file'])->value('deleted_at') === null,
                    'Partial apply escaped rollback.');
                $result['rejected_cases'][$case] = $reason;
            }
            $result['rollback_verified'] = true;
        } else {
            $plan = command('drive:dr-reconcile', $options + ['--dry-run' => true]);
            $result['apply_action'] = command('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']])['action'];
            $result['manifest_sha256'] = hash_file('sha256', $manifestPath);
        }
    } elseif ($mode === 'verify') {
        $f = json_decode((string) file_get_contents($dir.'/fixture.json'), true, 512, JSON_THROW_ON_ERROR);
        $user = DB::table('users')->where('id', $f['old'])->first();
        must($f['stale'] ? ($user && ! $user->is_active) : $user === null, 'Tombstone did not persist.');
        must(! DB::table('drive_unit_members')->where('user_id', $f['old'])->exists(), 'Stale membership remained.');
        foreach (['folder' => 'drive_folders', 'file' => 'drive_files'] as $ref => $table) {
            must((int) DB::table($table)->where('id', $f[$ref])->value('user_id') === (int) $f['owner'], 'Handover did not persist.');
        }
        if (isset($f['office_transfer'])) {
            $transfer = $f['office_transfer'];
            $currentUnits = DB::table('drive_unit_members')->where('user_id', $transfer['user'])->where('role', 'office_admin')
                ->pluck('drive_unit_id')->map(static fn ($id): int => (int) $id)->all();
            must($currentUnits === [(int) $transfer['new']], 'Office assignment retained an old scope or failed to add the new scope.');
            $result['iam_transfer_verified'] = true;
        }
        if (isset($f['asset_tombstones'])) {
            foreach (['folder' => 'drive_folders', 'file' => 'drive_files'] as $ref => $table) {
                must(DB::table($table)->where('id', $f['asset_tombstones'][$ref])->whereNotNull('deleted_at')->exists(),
                    'A deleted synthetic asset became visible.');
            }
            $result['asset_tombstones_persisted'] = true;
        }
        $state = Gate::readState();
        $checkpoint = json_decode((string) file_get_contents($checkpointPath), true, 512, JSON_THROW_ON_ERROR);
        $interlock = DB::table('dr_recovery_interlocks')->where('id', 1)->first();
        must(($state['status'] ?? null) === 'RECOVERY_LOCKED' && ($state['reconcile_status'] ?? null) === 'completed'
            && $interlock !== null && $interlock->status === 'RECOVERY_LOCKED' && Gate::verifyCheckpoint($checkpoint), 'Durable lock, state, or checkpoint failed validation.');
        $result += ['persisted_interlock' => true, 'checkpoint_verified' => true, 'membership_absent' => true, 'handover_verified' => true, 'gate' => $state['status']];
    } else {
        throw new LogicException('Unexpected rehearsal mode.');
    }
    must(DB::transactionLevel() === 0, 'An outer transaction obscured durability.');
    echo json_encode($result + ['result' => 'PASS'], JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $e) {
    $error = $e instanceof LogicException ? $e->getMessage() : $e::class;
    if ($e instanceof \Illuminate\Database\QueryException) {
        $error .= ' SQLSTATE '.($e->errorInfo[0] ?? 'unknown');
        if (preg_match('/constraint "([a-z0-9_]+)"/i', (string) ($e->errorInfo[2] ?? ''), $match)) {
            $error .= ' constraint '.$match[1];
        }
    }
    fwrite(STDERR, 'Committed replay failed: '.$error.PHP_EOL);
    exit(1);
}
