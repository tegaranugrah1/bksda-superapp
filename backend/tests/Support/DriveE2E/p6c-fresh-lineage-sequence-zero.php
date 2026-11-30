<?php

declare(strict_types=1);

use App\Support\Security\CorrectiveTrustRegistry as Trust;
use App\Support\Security\DrRecoveryGate as Gate;
use App\Support\Security\DrReplayCompleteness;
use App\Support\Security\DrSecurityOutboxService as Journal;
use App\Support\Security\DrTimestamp;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Support\CorrectiveAuthorizationFixture;
use Tests\Support\DriveE2E\E2eSafetyGuard;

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

$base = ['--authoritative-cutoff-file' => $dir.'/cutoff.json', '--cutoff-key-file' => $dir.'/cutoff.key',
    '--target-env' => 'e2e', '--target-db' => $db];
$reviewPath = $dir.'/review.json';
$manifestPath = $dir.'/manifest.json';
$checkpointPath = $dir.'/checkpoint.json';
$projectionProof = $dir.'/projection-cert.json';
$target = ['--target-env' => 'e2e', '--target-host' => '127.0.0.1', '--target-port' => '5446', '--target-db' => $db,
    '--manifest' => $manifestPath, '--checkpoint' => $checkpointPath];
$sign = ['--sign' => true, '--out' => $manifestPath, '--completeness-file' => $projectionProof]+$base;
$reopen = $target+['--reopen' => true, '--operator' => 'synthetic-operator', '--reviewer' => 'synthetic-independent-reviewer',
    '--require-dual-control' => true, '--storage-isolated' => true, '--confirm-manual-review' => true];

function loadJson(string $path): array
{
    return json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
}

function saveJson(string $path, array $data): void
{
    file_put_contents($path, json_encode($data, JSON_THROW_ON_ERROR));
}

function deny(string $name, array $options, ?string $reason = null): void
{
    $code = Artisan::call($name, $options);
    must($code !== 0 && ($reason === null || str_contains(Artisan::output(), $reason)), 'Expected fail-closed: '.$name);
}

try {
    $record = ['mode' => $mode, 'postgres_version' => DB::scalar('SHOW server_version')];
    if ($mode === 'seed-zero') {
        must($disk->getAdapter() instanceof \League\Flysystem\AwsS3V3\AwsS3V3Adapter
            && $disk->files('batches') === [] && $disk->files('checkpoints') === [] && ! $disk->exists('watermarks/latest.json'),
            'RustFS lineage is not empty or scope is invalid.');
        must(DB::table('dr_security_outbox')->count() === 0, 'PostgreSQL journal is not empty.');
        command('drive:dr-reconcile', $target+['--init-bootstrap' => 'fresh_install', '--operator' => 'synthetic-operator']);
        must(Gate::isLocked() && Gate::currentRecoveryEpoch() === 0, 'Bootstrap did not lock at epoch 0.');
        $synthetic->publish();
        $issued = DrTimestamp::toUtcIso8601(now()->subSecond(), true);
        saveJson($dir.'/cutoff.json', Journal::signAuthoritativeCutoff([
            'cutoff_id' => $schema, 'source_env' => 'e2e', 'source_db_identity' => $db, 'recovery_epoch' => 0,
            'cutoff_seq' => 0, 'last_committed_outbox_id' => 0, 'last_committed_event_uuid' => null,
            'last_event_hash' => str_repeat('0',64), 'issued_at' => $issued,
            'expires_at' => DrTimestamp::toUtcIso8601(now()->addMinutes(10), true),
        ], $keys['CUTOFF'], $schema.'-cutoff'));
        $record += ['state'=>'RECOVERY_LOCKED','journal_sequence'=>0,'rustfs_access'=>'verified_empty_prefix','authoritative_issued_at'=>$issued];
    } elseif ($mode === 'project-zero') {
        command('drive:dr-generate-manifest', ['--out' => $reviewPath]+$base);
        $p = loadJson($reviewPath);
        must($p['journal_to_seq']===0 && $p['authorization_journal']===[] && $p['completeness_status']==='COMPLETE',
            'Unexpected empty-source result.');
        $record += ['projection_sha256'=>Trust::digest(DrReplayCompleteness::projection($p)), 'token_cutoff'=>$p['token_revocation_cutoff']];
    } elseif ($mode === 'review-zero') {
        $p = loadJson($reviewPath);
        $signedCutoff = loadJson($dir.'/cutoff.json');
        must($p['source_db_identity']===$db && $p['target_db_identity']===$db && $p['journal_to_seq']===0
            && $p['authoritative_cutoff_id']===$signedCutoff['cutoff_id'] && $p['last_event_hash']===str_repeat('0',64)
            && $p['authorization_journal']===[] && $p['retired_users']===[], 'Independent review of empty lineage failed.');
        saveJson($projectionProof,$synthetic->certificate($p));
        $record['independent_review']='accepted_seq_0';
    } elseif ($mode === 'red-zero') {
        command('drive:dr-generate-manifest', ['--out' => $dir.'/regenerated.json']+$base);
        $before=loadJson($reviewPath);
        $after=loadJson($dir.'/regenerated.json');
        $changed=[];
        $t=DrReplayCompleteness::projection($after);
        foreach (DrReplayCompleteness::projection($before) as $k=>$v) {
            if ($t[$k]!==$v) {$changed[]=$k;}
        }
        must($changed===['token_revocation_cutoff'], 'RED must isolate execution time as the changed input.');
        deny('drive:dr-generate-manifest',$sign,'independent_completeness_invalid');
        must(!is_file($manifestPath) && Gate::isLocked(), 'Rejected sequence 0 ceremony wrote a manifest or opened its gate.');
        $record+=['before'=>$before['token_revocation_cutoff'],'after'=>$after['token_revocation_cutoff'],
            'changed_projection_fields'=>$changed,'signed_manifest_rejected'=>true];
    } elseif ($mode === 'green-zero') {
        command('drive:dr-generate-manifest', ['--out' => $dir.'/regenerated.json']+$base);
        $candidate=loadJson($dir.'/regenerated.json');
        $before=loadJson($reviewPath);
        $cutoff=loadJson($dir.'/cutoff.json');
        must(Trust::digest(DrReplayCompleteness::projection($before))===Trust::digest(DrReplayCompleteness::projection($candidate))
            && $candidate['token_revocation_cutoff']===DrTimestamp::toUtcIso8601($cutoff['issued_at'],true), 'Projections varied or did not bind the verified time.');
        $synthetic->refreshPin();
        command('drive:dr-generate-manifest',$sign);
        $record += ['digest_stable'=>true,'signed'=>true,'journal_sequence'=>0,'token_cutoff'=>$candidate['token_revocation_cutoff']];
    } elseif ($mode === 'negative-zero') {
        $cutoff=loadJson($dir.'/cutoff.json');
        $signed=hash_file('sha256',$manifestPath);
        $cutoff2=$cutoff;
        $cutoff2['issued_at']=DrTimestamp::toUtcIso8601(now()->subSeconds(8),true);
        saveJson($dir.'/cutoff.json',Journal::signAuthoritativeCutoff($cutoff2,$keys['CUTOFF'],$schema.'-cutoff'));
        deny('drive:dr-generate-manifest',$sign,'independent_completeness_invalid');
        saveJson($dir.'/cutoff.json',$cutoff);
        $oldHead=loadJson($dir.'/head.json');
        $oldRegistry=loadJson($dir.'/registry.json');
        $synthetic->publish(2,['status'=>'REVOKED','revoked_at'=>DrTimestamp::toUtcIso8601(withMicroseconds:true),
             'revocation_reason'=>'synthetic registry advance']);
        deny('drive:dr-generate-manifest',$sign,'independent_completeness_invalid');
        $v2Head=loadJson($dir.'/head.json');
        $v2Registry=loadJson($dir.'/registry.json');
        saveJson($dir.'/head.json',$oldHead);
        saveJson($dir.'/registry.json',$oldRegistry);
        deny('drive:dr-reconcile',$target+['--dry-run'=>true],'corrective_authorization_invalid');
        saveJson($dir.'/head.json',$v2Head);
        saveJson($dir.'/registry.json',$v2Registry);
        must($signed===hash_file('sha256',$manifestPath) && Gate::isLocked(), 'Negative inputs changed signed output or gate.');
        $record += ['changed_cutoff_denied'=>true,'stale_certificate_denied'=>true,'restored_old_registry_denied'=>true,'pin_stayed_v2'=>true];
    } elseif ($mode==='apply-zero') {
        $synthetic->refreshPin();
        command('drive:dr-generate-manifest', ['--out' => $reviewPath]+$base);
        saveJson($projectionProof,$synthetic->certificate(loadJson($reviewPath)));
        command('drive:dr-generate-manifest',$sign);
        // Use a stale session artifact without adding any security-journal records.
        DB::table('sessions')->insert(['id'=>'synthetic-fresh-lineage-stale','payload'=>base64_encode('fixture'),'last_activity'=>time()-60]);
        $plan=command('drive:dr-reconcile',$target+['--dry-run'=>true]);
        command('drive:dr-reconcile',$target+['--apply'=>true,'--plan-checksum'=>$plan['plan_checksum']]);
        $cp=loadJson($checkpointPath);
        must(Gate::isLocked() && Gate::verifyCheckpoint($cp) && $cp['replay_projection']['journal_to_seq']===0
            && DB::table('sessions')->count()===0, 'Apply or persisted session invalidation failed.');
        $record += ['dry_run'=>true,'apply'=>true,'checkpoint'=>true,'old_sessions_removed'=>true];
    } elseif ($mode==='reopen-zero') {
        $synthetic->refreshPin(DrTimestamp::toUtcIso8601(now()->subSeconds(90),true));
        deny('drive:dr-reconcile',$reopen);
        must(Gate::isLocked(),'Stale pin opened the gate.');
        $synthetic->refreshPin(DrTimestamp::toUtcIso8601(now()->addSeconds(12),true));
        deny('drive:dr-reconcile',$reopen);
        must(Gate::isLocked(),'Clock rolled back beyond tolerance opened the gate.');
        $synthetic->refreshPin();
        $pin=loadJson($external.'/pin.json');
        unlink($external.'/pin.json');
        deny('drive:dr-reconcile',$reopen);
        must(Gate::isLocked(),'Absent publisher receipt opened the gate.');
        saveJson($external.'/pin.json',$pin);
        $result=command('drive:dr-reconcile',$reopen);
        must($result['status']==='OPEN' && Gate::currentRecoveryEpoch()===1,'Positive reopen failed.');
        $record += ['expired_pin_denied'=>true,'clock_drift_denied'=>true,'publisher_missing_denied'=>true,'dual_control_open'=>true,'epoch'=>1];
    } elseif ($mode==='verify-zero') {
        $state=Gate::readState();
        $interlock=DB::table('dr_recovery_interlocks')->where('id',1)->first();
        must(!Gate::isLocked() && $state['status']==='OPEN' && $interlock->status==='OPEN' && (int)$interlock->recovery_epoch===1
            && Gate::sessionInvalidatedBefore()!==null && DB::table('dr_security_outbox')->count()===0
            && $disk->files('batches')===[], 'Persisted invariants failed.');
        $record += ['gate'=>'OPEN','interlock'=>'OPEN','session_cutoff_persisted'=>true,'journal_sequence'=>0];
    } else {
        throw new LogicException('Unknown fixture mode.');
    }
    must(DB::transactionLevel()===0,'Unexpected outer test transaction.');
    echo json_encode($record+['result'=>'PASS'],JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $e) {
    fwrite(STDERR,$e instanceof LogicException?$e->getMessage():$e::class.' '.basename($e->getFile()).':'.$e->getLine());
    exit(1);
}
