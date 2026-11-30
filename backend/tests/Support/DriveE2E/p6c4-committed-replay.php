<?php

declare(strict_types=1);

use App\Models\User;
use App\Support\Security\DrAccountRetirement;
use App\Support\Security\CorrectiveAuthorization;
use App\Support\Security\DrTimestamp;
use App\Models\DrSecurityOutbox;
use App\Support\Security\CorrectiveTrustRegistry as Trust;
use Tests\Support\CorrectiveAuthorizationFixture;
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
        $detail = $match[1] ?? null;
        if ($detail === null && preg_match('/(?:FAIL-CLOSED:|Corrective authorization)[^\r\n]*/', $output, $reason)) {
            $detail = substr($reason[0], 0, 220);
        }
        throw new LogicException($name.' failed '.($detail ?? '(no reason code)'));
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
$external = $root.DIRECTORY_SEPARATOR.$schema.'-external';
must(is_dir($external), 'Independent synthetic trust directory missing.');
$app->instance(Trust::class, new Trust($dir, $external));
$synthetic = new CorrectiveAuthorizationFixture($dir, 'e2e', $db, $external);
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

function certifiedManifest(array $options, CorrectiveAuthorizationFixture $reviewer, string $dir): array
{
    $reviewPath = $dir.'/candidate-review.json';
    command('drive:dr-generate-manifest', ['--sign' => false, '--out' => $reviewPath] + $options);
    $projection = json_decode(file_get_contents($reviewPath), true, flags: JSON_THROW_ON_ERROR);
    $certificatePath = $dir.'/completeness.json';
    file_put_contents($certificatePath, json_encode($reviewer->certificate($projection), JSON_THROW_ON_ERROR));

    return command('drive:dr-generate-manifest', $options + ['--completeness-file' => $certificatePath]);
}

try {
    $result = ['mode' => $mode, 'database_version' => DB::scalar('SHOW server_version')];
    $manifestPath = $dir.'/manifest.json';
    $checkpointPath = $dir.'/checkpoint.json';
    $gen = ['--sign' => true, '--out' => $manifestPath, '--authoritative-cutoff-file' => $dir.'/cutoff.json',
        '--cutoff-key-file' => $dir.'/cutoff.key', '--target-env' => 'e2e', '--target-db' => $db];
    $options = ['--target-env' => 'e2e', '--target-host' => '127.0.0.1', '--target-port' => '5446', '--target-db' => $db,
        '--manifest' => $manifestPath, '--checkpoint' => $checkpointPath];

    if (in_array($mode, ['seed-clean', 'seed-stale', 'seed-hmac-only', 'seed-false-restore', 'seed-retirement', 'seed-reauthorized', 'seed-apply-race', 'seed-generation-race'], true)) {
        $retirement = in_array($mode, ['seed-retirement', 'seed-reauthorized'], true);
        $stale = in_array($mode, ['seed-stale', 'seed-apply-race'], true) || $retirement;
        $fixture = DB::transaction(function () use ($schema, $stale, $retirement): array {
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
                'corrective_identity' => Journal::replayIdentity($old->username, $retirement ? null : $old->created_at),
                'backup_instance' => DrAccountRetirement::backupInstance($old),
                'retirement' => $retirement,
                'synthetic_legacy_identifier' => $old->username,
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
        // User IAM snapshot producer at 1c1070b5, with a synthetic model's values before cleanup.
        $anchor = DrSecurityOutbox::where('event_type', 'user.iam_changed')
            ->where('aggregate_id', (string) $fixture['old'])->firstOrFail();
        $snapshot = $fixture['snapshot_user'];
        $payload = [
            'id' => (int) $snapshot['id'], 'username' => $snapshot['username'], 'name' => $snapshot['name'],
            'email' => $snapshot['email'], 'is_active' => true, 'role' => $snapshot['role'],
            'access_modules' => [], 'module_roles' => [], 'permissions' => [],
            'must_change_password' => (bool) $snapshot['must_change_password'],
            'two_factor_enabled' => false, 'deleted_at' => null, 'reason' => 'created',
        ];
        $anchor->update(['payload_json' => Journal::canonicalJson($payload), 'payload_sha256' => Trust::digest($payload)]);
        $anchorDelivery = command('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => $retirement]);
        $anchor->refresh();
        $synthetic->publish();
        $envelopeFields = [];
        if ($retirement) {
            $evidence = [
                'identity_sha256' => hash('sha256', 'synthetic exact identity'),
                'provisioning_sha256' => hash('sha256', 'synthetic fixture provisioning'),
                'continuity_sha256' => hash('sha256', 'synthetic continuity dossier'),
                'checkpoint_sha256' => hash('sha256', $disk->get($anchorDelivery['sealed_checkpoint']['object_key'])),
            ];
            $envelopeFields = ['purpose' => DrAccountRetirement::PURPOSE,
                'subject' => ['id' => (int) $fixture['old'], 'identity' => $fixture['corrective_identity'],
                    'employee' => null, 'backup_instance_sha256' => $fixture['backup_instance']],
                'evidence' => $evidence, 'evidence_sha256' => Trust::digest($evidence)];
        }
        $act = $retirement ? DrAccountRetirement::EVENT : CorrectiveAuthorization::CORRECTION;
        $proof = $synthetic->proof($anchor->toArray(), $fixture['corrective_identity'], $envelopeFields);
        if ($retirement) {
            $synthetic->approveCohortMember($proof);
        }
        $bad = $proof;
        $bad['envelope']['evidence_sha256'] = hash('sha256', 'incorrect synthetic evidence');
        try {
            Journal::recordAuthorizedAction($act, $bad);
            must(false, 'Incorrect evidence authorization accepted.');
        } catch (\RuntimeException $e) {
            must(str_contains($e->getMessage(), 'authorization'), 'Wrong corrective authorization failure.');
        }
        if ($mode === 'seed-hmac-only') {
            $bad = $synthetic->proof($anchor->toArray(), $fixture['corrective_identity'], wrongSigner: true);
            $payload = ['id' => $fixture['old'], 'authorization_id' => $bad['envelope']['authorization_id'], 'proof' => $bad];
            DrSecurityOutbox::create([
                'event_uuid' => (string) \Illuminate\Support\Str::uuid(),
                'event_type' => 'user.deletion_corrected', 'aggregate_type' => 'user', 'aggregate_id' => (string) $fixture['old'],
                'payload_json' => Journal::canonicalJson($payload), 'payload_sha256' => Trust::digest($payload),
                'status' => 'pending',
            ]);
        } else {
            $firstCorrection = Journal::recordAuthorizedAction($act, $proof);
            $repeatCorrection = Journal::recordAuthorizedAction($act, $proof);
            must($firstCorrection && $firstCorrection->id === $repeatCorrection?->id, 'Corrective event was appended twice.');
        }
        if ($mode === 'seed-reauthorized') {
            command('drive:dr-deliver-journal', ['--once' => true]);
            $firstCorrection->refresh();
            $revokedAt = DrTimestamp::toUtcIso8601(withMicroseconds: true);
            $synthetic->publish(2, ['status' => 'REVOKED', 'revoked_at' => $revokedAt, 'revocation_reason' => 'synthetic']);
            $replacementFields = [
                'purpose' => 'drive-dr-reauthorization-v1', 'action' => $act, 'reason_code' => 'key_revoked',
                'predecessor' => ['authorization_id' => $proof['envelope']['authorization_id'],
                    'envelope_sha256' => Trust::digest($proof['envelope']), 'event_uuid' => $firstCorrection->event_uuid,
                    'event_hash' => $firstCorrection->event_hash, 'journal_seq' => $firstCorrection->journal_seq],
            ] + $envelopeFields;
            $foreign = $replacementFields;
            $foreign['predecessor']['event_uuid'] = (string) \Illuminate\Support\Str::uuid();
            $staleAuthorization = ['issued_at' => $proof['envelope']['issued_at']] + $replacementFields;
            $cycle = ['authorization_id' => $proof['envelope']['authorization_id']] + $replacementFields;
            $wrongSubject = $replacementFields;
            $wrongSubject['subject']['backup_instance_sha256'] = hash('sha256', 'different backup instance');
            foreach (['missing_predecessor' => [$foreign, 'replacement'], 'stale' => [$staleAuthorization, 'replacement'],
                'cycle' => [$cycle, 'replacement'], 'different_subject' => [$wrongSubject, 'replacement'],
                'revoked_replacement_key' => [$replacementFields, 'signer']] as $case => [$invalid, $role]) {
                try {
                    Journal::recordAuthorizedAction(CorrectiveAuthorization::REAUTHORIZATION,
                        $synthetic->proof($anchor->toArray(), $fixture['corrective_identity'], $invalid, role: $role));
                    must(false, 'Invalid supersession accepted: '.$case);
                } catch (RuntimeException $e) {
                    must(str_contains($e->getMessage(), 'authorization'), 'Unexpected supersession failure: '.$case);
                    $result['supersession_denials'][] = $case;
                }
            }
            $replacement = $synthetic->proof($anchor->toArray(), $fixture['corrective_identity'], $replacementFields, role: 'replacement');
            must(Journal::recordAuthorizedAction(CorrectiveAuthorization::REAUTHORIZATION, $replacement) !== null,
                'Valid reauthorization not written.');
            try {
                Journal::recordAuthorizedAction(CorrectiveAuthorization::REAUTHORIZATION,
                    $synthetic->proof($anchor->toArray(), $fixture['corrective_identity'], $replacementFields, role: 'replacement'));
                must(false, 'Conflicting supersession accepted.');
            } catch (RuntimeException $e) {
                must(str_contains($e->getMessage(), 'authorization'), 'Unexpected supersession conflict failure.');
                $result['supersession_denials'][] = 'conflicting_replacement';
            }
            $result['reauthorization_recorded'] = true;
        }
        if ($mode === 'seed-false-restore') {
            Journal::record('user.iam_changed', 'user', $fixture['old'], [
                'id' => $fixture['old'], 'username' => $fixture['synthetic_legacy_identifier'],
                'is_active' => true, 'reason' => 'restored',
            ]);
        }
        unset($fixture['corrective_identity'], $fixture['synthetic_legacy_identifier']);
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
        if ($stale) {
            $employee = \App\Modules\Kepegawaian\Models\Employee::create([
                'nip' => '98'.str_pad((string) hexdec(substr($schema, -12)), 16, '0', STR_PAD_LEFT),
                'nama_lengkap' => 'Synthetic tombstone employee', 'is_active' => true, 'satuan_kerja' => 'Fixture',
            ]);
            $employee->delete();
            DB::table('kpg_employees')->where('id', $employee->id)->update(['is_active' => true, 'deleted_at' => null]);
            $fixture['employee_tombstone'] = $employee->id;
            $share = \App\Models\DriveShare::create([
                'file_id' => $fixture['file'], 'share_type' => 'internal', 'user_id' => $fixture['owner'],
                'created_by' => $fixture['old'], 'role' => 'viewer',
            ]);
            Journal::record('drive_share.revoked', 'drive_share', $share->id, [
                'id' => $share->id, 'share_binding' => Journal::shareFingerprint($share),
            ]);
            $fixture['share'] = $share->id;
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

        if ($retirement) {
            $archiveBytes = 'Synthetic official archive integrity after retirement';
            $archiveKey = 'fixtures/official-archive.txt';
            must($disk->put($archiveKey, $archiveBytes), 'Synthetic archive bytes were not stored.');
            $archive = \App\Models\DriveFile::create(['name' => 'Synthetic official archive.txt', 's3_key' => $schema.'/'.$archiveKey,
                'user_id' => $fixture['owner'], 'size_bytes' => strlen($archiveBytes), 'mime_type' => 'text/plain',
                'is_locked_archive' => true]);
            $fixture['archive'] = ['id' => $archive->id, 'key' => $archiveKey, 'sha256' => hash('sha256', $archiveBytes)];
            $account = User::findOrFail($fixture['old']);
            $fixture['old_token'] = $account->createToken('synthetic-stale-token')->plainTextToken;
            $secret = bin2hex(random_bytes(16));
            $fixture['session_id'] = hash('sha1', $secret);
            $fixture['old_epoch'] = Gate::currentRecoveryEpoch();
            DB::table('sessions')->insert(['id' => $fixture['session_id'], 'user_id' => $account->id,
                'payload' => base64_encode(serialize(['dr_recovery_epoch' => $fixture['old_epoch']])),
                'last_activity' => time()]);
        }
        file_put_contents($dir.'/fixture.json', json_encode($fixture, JSON_THROW_ON_ERROR));
        $first = command('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
        $again = command('drive:dr-deliver-journal', ['--once' => true, '--seal-checkpoint' => true]);
        must($first['sealed_checkpoint'] === $again['sealed_checkpoint'] && count($disk->files('checkpoints')) === ($retirement ? 2 : 1), 'Checkpoint changed.');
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
    } elseif ($mode === 'legacy-attestation-red') {
        require $dir.'/PreviousGenerateDrManifestCommand.php';
        $kernel->registerCommand($app->make('App\Console\Commands\PreviousGenerateDrManifestCommand'));
        $exit = Artisan::call('drive:dr-generate-manifest', $gen);
        must($exit !== 0 && str_contains(Artisan::output(), 'journal_projection_invalid'),
            'Previous candidate did not exhibit the expected legacy attestation failure.');
        $result['previous_candidate_rejected_valid_legacy_attestation'] = true;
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
    } elseif (in_array($mode, ['apply', 'negative', 'repeat', 'completeness-negative'], true)) {
        if ($mode !== 'repeat') {
            $synthetic->refreshPin();
            certifiedManifest($gen, $synthetic, $dir);
            $manifest = json_decode((string) file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
            $fixture = json_decode((string) file_get_contents($dir.'/fixture.json'), true, 512, JSON_THROW_ON_ERROR);
            must($manifest['user_tombstones'] === [(int) $fixture['old']]
                && count($manifest['authorization_journal']) >= 1
                && ! in_array((int) $fixture['old'], array_column($manifest['unit_members'], 'user_id'), true),
                'Corrective tombstone or grant projection mismatch.');
        }
        if ($mode === 'negative') {
            unset($manifest['checksum_sha256'], $manifest['signature']);
            $f = $fixture;
            $cases = [
                'force_delete_key_belongs_to_a_different_file' => ['dr_deleted_file_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['force_deleted_files'][] = ['id' => 1999000000,
                        's3_key' => DB::table('drive_files')->where('id', $f['file'])->value('s3_key')];
                }],
                'username_mismatch' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['user_bindings'][$f['owner']]['identifier_sha256'] = hash('sha256', 'different-synthetic-identity');
                }],
                'created_at_mismatch' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['user_bindings'][$f['owner']]['created_at'] = '2000-01-01T00:00:00.000000Z';
                }],
                'missing_user_binding' => ['dr_identity_binding_missing', static function (array &$m) use ($f): void {
                    unset($m['user_bindings'][$f['owner']]);
                }],
                'legacy_unattested_identity' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    $m['user_bindings'][$f['owner']]['created_at'] = null;
                }],
                'unbound_legacy_employee' => ['dr_identity_mismatch', static function (array &$m) use ($f): void {
                    foreach ($m['employees'] as &$employee) {
                        if ($employee['id'] === (int) $f['employee_tombstone']) {
                            $employee['identity']['created_at'] = null;
                        }
                    }
                }],
                'unbound_legacy_share' => ['dr_share_binding_missing', static function (array &$m) use ($f): void {
                    unset($m['share_bindings'][$f['share']]);
                }],
                'unbound_legacy_folder' => ['dr_folder_tombstone_identity_mismatch', static function (array &$m) use ($f): void {
                    unset($m['folder_bindings'][$f['asset_tombstones']['folder']]);
                }],
                'unbound_legacy_file' => ['dr_file_tombstone_identity_mismatch', static function (array &$m): void {
                    $m['file_tombstones'][0]['s3_key'] = null;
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
                $candidate['independent_completeness'] = $synthetic->certificate($candidate);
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
        } elseif ($mode === 'completeness-negative') {
            foreach (['missing', 'empty', 'omitted_dependency', 'projection', 'missing_certificate', 'substituted'] as $case) {
                $candidate = $manifest;
                switch ($case) {
                    case 'missing': unset($candidate['authorization_journal']); break;
                    case 'empty': $candidate['authorization_journal'] = []; break;
                    case 'omitted_dependency': array_pop($candidate['authorization_journal']); break;
                    case 'projection': $candidate['user_tombstones'] = []; break;
                    case 'missing_certificate': unset($candidate['independent_completeness']); break;
                    case 'substituted': $candidate['authorization_journal'][0]['action_receipt']['aggregate_id'] = '999'; break;
                }
                file_put_contents($manifestPath, json_encode(Gate::signManifest($candidate, $keys['MANIFEST']), JSON_THROW_ON_ERROR));
                foreach (['--dry-run', '--apply'] as $flag) {
                    $exit = Artisan::call('drive:dr-reconcile', $options + [$flag => true]);
                    must($exit !== 0 && str_contains(Artisan::output(), 'corrective_authorization_invalid'),
                        'Incomplete independent proof accepted at '.$flag.' '.$case);
                }
                must(Gate::isLocked(), 'A denied plan unlocked recovery.');
                $result['denied'][] = $case;
            }
        } else {
            $plan = command('drive:dr-reconcile', $options + ['--dry-run' => true]);
            $result['apply_action'] = command('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']])['action'];
            $result['manifest_sha256'] = hash_file('sha256', $manifestPath);
        }
    } elseif ($mode === 'apply-race' || $mode === 'generation-race') {
        $synthetic->refreshPin();
        certifiedManifest($gen, $synthetic, $dir);
        $revoked = false;
        $revoke = static function () use ($synthetic, &$revoked): void {
            if (! $revoked) {
                $revoked = true;
                $synthetic->publish(2, ['status' => 'REVOKED', 'revoked_at' => DrTimestamp::toUtcIso8601(withMicroseconds: true),
                    'revocation_reason' => 'synthetic concurrent revocation']);
            }
        };
        if ($mode === 'apply-race') {
            $fixture = json_decode(file_get_contents($dir.'/fixture.json'), true, flags: JSON_THROW_ON_ERROR);
            $plan = command('drive:dr-reconcile', $options + ['--dry-run' => true]);
            DB::listen(static function (\Illuminate\Database\Events\QueryExecuted $event) use ($revoke): void {
                if ($event->connection->transactionLevel() > 0 && str_starts_with($event->sql, 'update "users"')) {
                    $revoke();
                }
            });
            $exit = Artisan::call('drive:dr-reconcile', $options + ['--apply' => true, '--plan-checksum' => $plan['plan_checksum']]);
            must($revoked && $exit !== 0 && Gate::isLocked(), 'Apply accepted concurrently revoked authorization.');
            must((bool) DB::table('users')->where('id', $fixture['old'])->value('is_active')
                && DB::table('drive_unit_members')->where('user_id', $fixture['old'])->exists(), 'Concurrent apply escaped rollback.');
            $result['transaction_rolled_back'] = true;
        } else {
            $handler = $disk->getClient()->getHandlerList();
            $handler->appendSign(\Aws\Middleware::tap(static function (\Aws\CommandInterface $command) use ($revoke): void {
                if ($command->getName() === 'GetObject') {
                    $revoke();
                }
            }), 'synthetic-concurrent-revocation');
            $before = hash_file('sha256', $manifestPath);
            $exit = Artisan::call('drive:dr-generate-manifest', $gen + ['--completeness-file' => $dir.'/completeness.json']);
            must($revoked && $exit !== 0 && Gate::isLocked() && hash_file('sha256', $manifestPath) === $before,
                'Generation published under an authorization revoked during journal reading.');
            $result['generation_denied_no_output_replacement'] = true;
        }
    } elseif ($mode === 'positive-reopen') {
        $synthetic->refreshPin();
        $reopenOptions = $options + ['--reopen' => true, '--operator' => 'fixture-operator',
            '--reviewer' => 'independent-fixture-reviewer', '--require-dual-control' => true,
            '--storage-isolated' => true, '--confirm-manual-review' => true];
        $checkpoint = json_decode(file_get_contents($checkpointPath), true, flags: JSON_THROW_ON_ERROR);
        $broken = $checkpoint;
        unset($broken['replay_projection']);
        Gate::writeCheckpointFile($checkpointPath, Gate::signCheckpoint($broken));
        $exit = Artisan::call('drive:dr-reconcile', $reopenOptions);
        must($exit !== 0 && Gate::isLocked(), 'A checkpoint without independent completeness opened the gate.');
        Gate::writeCheckpointFile($checkpointPath, $checkpoint);
        $previousEpoch = Gate::currentRecoveryEpoch();
        $opened = command('drive:dr-reconcile', $reopenOptions);
        must($opened['status'] === 'OPEN' && Gate::currentRecoveryEpoch() > $previousEpoch, 'Gate epoch did not advance.');
        $result += ['checkpoint_removal_denied' => true, 'opened' => true, 'epoch_advanced' => true];
    } elseif ($mode === 'verify-open') {
        $fixture = json_decode(file_get_contents($dir.'/fixture.json'), true, flags: JSON_THROW_ON_ERROR);
        $state = Gate::readState();
        $interlock = DB::table('dr_recovery_interlocks')->where('id', 1)->first();
        $retired = User::withTrashed()->find($fixture['old']);
        $legitimate = User::find($fixture['owner']);
        must(! Gate::isLocked() && $state['status'] === 'OPEN' && $interlock->status === 'OPEN'
            && (int) $interlock->recovery_epoch === Gate::currentRecoveryEpoch(), 'OPEN interlock did not persist.');
        must($retired && $retired->dr_retired_at !== null && ! $retired->is_active && ! $retired->tokens()->exists()
            && $legitimate && $legitimate->is_active, 'Retirement or legitimate subject state mismatch.');
        try {
            $retired->update(['is_active' => true]);
            must(false, 'Ordinary activation bypassed retirement.');
        } catch (DomainException) {
            must(! $retired->refresh()->is_active, 'Retired user reactivated.');
        }
        must(! DB::table('drive_unit_members')->where('user_id', $fixture['old'])->exists(), 'Retired membership persisted.');
        must(! DB::table('sessions')->where('id', $fixture['session_id'])->exists(), 'Old session survived apply.');
        must(! \Laravel\Sanctum\PersonalAccessToken::findToken($fixture['old_token']), 'Old token survived apply.');
        $archive = $fixture['archive'];
        must(DB::table('drive_files')->where('id', $archive['id'])->where('is_locked_archive', true)->whereNull('deleted_at')->exists()
            && hash('sha256', $disk->get($archive['key'])) === $archive['sha256'], 'Official archive state or object changed.');
        config(['session.driver' => 'database', 'sanctum.stateful' => ['127.0.0.1']]);
        $sessionId = $fixture['session_id'];
        $loginSessionKey = \Illuminate\Support\Facades\Auth::guard('web')->getName();
        DB::table('sessions')->insert(['id' => $sessionId, 'user_id' => $legitimate->id,
            'payload' => base64_encode(serialize([$loginSessionKey => $legitimate->id, 'dr_recovery_epoch' => $fixture['old_epoch'],
                'session_issued_at' => now()->subMinutes(5)->toIso8601String()])), 'last_activity' => time()]);
        $cookieName = config('session.cookie');
        $cipher = app('encrypter');
        $cookie = $cipher->encrypt(\Illuminate\Cookie\CookieValuePrefix::create($cookieName, $cipher->getKey()).$sessionId, false);
        $http = $app->make(\Illuminate\Contracts\Http\Kernel::class);
        $testRequest = static function (string $method, string $path, array $parameters = [], ?string $bearer = null, array $cookies = []) use ($http): int {
            \Illuminate\Support\Facades\Auth::forgetGuards();
            $server = ['HTTP_ACCEPT' => 'application/json', 'HTTP_HOST' => '127.0.0.1'];
            if ($bearer !== null) {
                $server['HTTP_AUTHORIZATION'] = 'Bearer '.$bearer;
            }
            if ($cookies !== []) {
                $server['HTTP_REFERER'] = 'http://127.0.0.1/';
            }
            $request = \Illuminate\Http\Request::create('http://127.0.0.1'.$path, $method, $parameters, cookies: $cookies, server: $server);
            $response = $http->handle($request);
            $http->terminate($request, $response);

            return $response->getStatusCode();
        };

        $sessionStatus = $testRequest('GET', '/api/me', cookies: [$cookieName => $cookie]);
        must($sessionStatus === 401, 'Old session with unchanged application key returned '.$sessionStatus);
        must($testRequest('GET', '/api/me', bearer: $fixture['old_token']) === 401, 'Old token was not rejected by authentication.');
        $activeToken = $legitimate->createToken('synthetic-fresh-token')->plainTextToken;
        $status = $testRequest('GET', '/api/me', bearer: $activeToken);
        must($status === 200, 'Legitimate authentication failed with status '.$status);
        $result += ['persisted_open' => true, 'retired_access_denied' => true, 'active_subject_intact' => true,
            'old_token_http_rejected' => true, 'old_session_http_rejected' => true,
            'active_http_authenticated' => true, 'archive_object_preserved' => true];

    } elseif ($mode === 'prepare-trust-rollback') {
        $stamp = DrTimestamp::toUtcIso8601(withMicroseconds: true);
        $synthetic->publish(2, ['status' => 'REVOKED', 'revoked_at' => $stamp, 'revocation_reason' => 'synthetic']);
        foreach (['registry', 'head'] as $name) {
            copy($dir.'/'.$name.'.json', $external.'/'.$name.'-v2.json');
        }
        DB::table('users')->update(['is_active' => false]);
        Gate::enterRecovery('Synthetic changed state before restore', 'fixture-operator', 'e2e', $db);
        $result['external_revocation_published'] = true;
    } elseif ($mode === 'test-trust-rollback') {
        $reopenOptions = $options + ['--reopen' => true, '--operator' => 'fixture-operator',
            '--storage-isolated' => true, '--confirm-manual-review' => true];
        $fixture = json_decode(file_get_contents($dir.'/fixture.json'), true, flags: JSON_THROW_ON_ERROR);
        must((bool) DB::table('users')->where('id', $fixture['owner'])->value('is_active'),
            'Actual PostgreSQL restore did not recover the v1 snapshot.');
        must((Gate::readState()['reconcile_status'] ?? null) === 'completed',
            'Restored recovery state is not the completed v1 state.');
        foreach (['restored_cache', 'current_registry_revoked'] as $case) {
            if ($case === 'current_registry_revoked') {
                foreach (['registry', 'head'] as $name) {
                    copy($external.'/'.$name.'-v2.json', $dir.'/'.$name.'.json');
                }
            }
            must(Artisan::call('drive:dr-generate-manifest', $gen) !== 0, 'Untrusted generation succeeded.');
            Gate::updateRecoveryState(['reconcile_status' => 'completed'], 'SYNTHETIC_RECHECK', 'fixture-operator');
            must(Artisan::call('drive:dr-reconcile', $reopenOptions) !== 0 && Gate::isLocked(), 'Untrusted reopen succeeded.');
            foreach (['--dry-run', '--apply'] as $flag) {
                must(Artisan::call('drive:dr-reconcile', $options + [$flag => true]) !== 0, 'Untrusted '.$flag.' succeeded.');
                must(Gate::isLocked(), 'Untrusted rollback unlocked recovery.');
            }
            $result['denied'][] = $case;
        }
    } elseif ($mode === 'false-legacy-restore') {
        $exit = Artisan::call('drive:dr-generate-manifest', $gen);
        must($exit !== 0 && str_contains(Artisan::output(), 'journal_projection_invalid'),
            'An ordinary legacy restore cleared a corrective tombstone.');
        $result['false_legacy_restore_blocked'] = true;
    } elseif ($mode === 'invalid-ed-valid-hmac') {
        $exit = Artisan::call('drive:dr-generate-manifest', $gen);
        must($exit !== 0 && str_contains(Artisan::output(), 'journal_projection_invalid'), 'HMAC-only correction was accepted.');
        $result['signed_journal_with_invalid_ed25519_blocked'] = true;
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
            must(DB::table('kpg_employees')->where('id', $f['employee_tombstone'])->where('is_active', false)
                ->whereNotNull('deleted_at')->exists(), 'Employee tombstone failed to persist.');
            must(! DB::table('drive_shares')->where('id', $f['share'])->exists(), 'Bound share revocation failed.');
            $result['asset_tombstones_persisted'] = true;
            $result['employee_tombstone_persisted'] = true;
            $result['bound_share_revocation_persisted'] = true;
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
    $error = $e instanceof LogicException ? $e->getMessage() : $e::class.' at '.basename($e->getFile()).':'.$e->getLine();
    if ($e instanceof \Illuminate\Database\QueryException) {
        $error .= ' SQLSTATE '.($e->errorInfo[0] ?? 'unknown');
        if (preg_match('/constraint "([a-z0-9_]+)"/i', (string) ($e->errorInfo[2] ?? ''), $match)) {
            $error .= ' constraint '.$match[1];
        }
    }
    fwrite(STDERR, 'Committed replay failed: '.$error.PHP_EOL);
    exit(1);
}
