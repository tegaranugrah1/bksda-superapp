<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Console\Commands\DriveDrReconcileCommand;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\DrSecurityOutbox;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Support\Security\DrRecoveryGate;
use App\Support\Security\DrSecurityOutboxService;
use App\Support\Security\DriveAccess;
use Carbon\CarbonImmutable;
use Database\Seeders\BmnMasterDataSeeder;
use Database\Seeders\DriveHierarchicalFoldersSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class P6c4TargetedDrRemediationTest extends TestCase
{
    use RefreshDatabase;

    private string $tempDir = '';
    private string $prevPhpTz = 'UTC';
    private mixed $prevAppTz = 'UTC';

    /** @var array<string, string|false> */
    private array $savedEnv = [];

    private const STATE_KEY = 'p6c4-remediation-state-hmac-key-32ch';
    private const JOURNAL_KEY = 'p6c4-remediation-journal-hmac-key-32';
    private const MANIFEST_KEY = 'p6c4-remediation-manifest-hmac-key32';

    protected function setUp(): void
    {
        parent::setUp();

        $this->prevPhpTz = date_default_timezone_get();
        $this->prevAppTz = config('app.timezone');

        date_default_timezone_set('Asia/Makassar');
        config([
            'app.timezone' => 'Asia/Makassar',
            'auth.two_factor_enforce' => false,
            'broadcasting.default' => 'null',
        ]);

        Storage::fake('drive');
        Storage::fake('drive_signer');
        Storage::fake('dr_journal');
        Storage::fake('local');
        DriveAccess::clearCache();
        DrRecoveryGate::clearForTests();
        DrSecurityOutboxService::clearCache();

        foreach ([
            'APP_ENV',
            'DRIVE_DR_RECOVERY_STATE_PATH',
            'DRIVE_DR_STATE_HMAC_KEY',
            'DRIVE_DR_JOURNAL_SIGNING_KEY',
            'DRIVE_DR_JOURNAL_KEY_ID',
            'DRIVE_DR_MANIFEST_HMAC_KEY',
            'DRIVE_DR_CUTOFF_SIGNING_KEY',
            'DRIVE_DR_CUTOFF_KEY_ID',
        ] as $k) {
            $this->savedEnv[$k] = getenv($k);
        }

        $this->tempDir = storage_path('framework/testing/p6c4_rem_' . Str::random(8));
        mkdir($this->tempDir, 0750, true);
        config()->set('filesystems.archive_ops_dir', $this->tempDir . '/archive-ops');

        $this->setEnvVar('DRIVE_DR_RECOVERY_STATE_PATH', $this->tempDir . '/dr-gate.json');
        $this->setEnvVar('DRIVE_DR_STATE_HMAC_KEY', self::STATE_KEY);
        $this->setEnvVar('DRIVE_DR_JOURNAL_SIGNING_KEY', self::JOURNAL_KEY);
        $this->setEnvVar('DRIVE_DR_JOURNAL_KEY_ID', 'journal-key-v1');
        $this->setEnvVar('DRIVE_DR_MANIFEST_HMAC_KEY', self::MANIFEST_KEY);
    }

    protected function tearDown(): void
    {
        DrRecoveryGate::clearForTests();
        DrSecurityOutboxService::clearCache();
        DriveAccess::clearCache();

        foreach ($this->savedEnv as $k => $val) {
            $this->setEnvVar($k, $val === false ? null : $val);
        }

        date_default_timezone_set($this->prevPhpTz);
        config(['app.timezone' => $this->prevAppTz]);

        if ($this->tempDir !== '' && is_dir($this->tempDir)) {
            $it = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($this->tempDir, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST
            );
            foreach ($it as $entry) {
                $entry->isDir() ? @rmdir($entry->getPathname()) : @unlink($entry->getPathname());
            }
            @rmdir($this->tempDir);
        }

        parent::tearDown();
    }

    private function setEnvVar(string $key, ?string $value): void
    {
        if ($value === null) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);

            return;
        }
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function makeSignedManifest(int $sequence, array $overrides = []): array
    {
        $nowUtc = CarbonImmutable::now('UTC');
        $payload = array_merge([
            'manifest_version' => DrRecoveryGate::MANIFEST_VERSION,
            'manifest_id' => 'dr-manifest-p6c4-' . $sequence . '-' . Str::random(6),
            'sequence' => $sequence,
            'previous_sequence' => max(0, $sequence - 1),
            'source_env' => 'primary',
            'target_env' => (string) config('app.env'),
            'target_db_identity' => DrRecoveryGate::currentDatabaseName(),
            'generated_at' => $nowUtc->toIso8601String(),
            'expires_at' => $nowUtc->addHours(12)->toIso8601String(),
            'token_revocation_cutoff' => $nowUtc->subMinutes(5)->toIso8601String(),
            'app_key_fingerprint' => DrRecoveryGate::appKeyFingerprint((string) config('app.key')),
            'completeness_status' => 'COMPLETE',
            'authoritative_cutoff_id' => 'cutoff-p6c4-' . $sequence,
            'authoritative_cutoff_seq' => max(1, $sequence),
            'revoke_all_tokens_before_cutoff' => false,
            'users' => [],
            'unit_members' => [],
            'unit_member_user_ids' => [],
            'unit_member_removals' => [],
            'employees' => [],
            'deleted_share_ids' => [],
            'restricted_folder_ids' => [],
            'deactivated_location_ids' => [],
            'handed_over_folders' => [],
            'handed_over_files' => [],
            'force_deleted_files' => [],
        ], $overrides);

        return DrRecoveryGate::signManifest($payload, self::MANIFEST_KEY);
    }

    public function test_tz01_token_revocation_cutoff_and_invariant_handle_wita_wall_clock_and_microsecond_boundaries(): void
    {
        $user = User::factory()->create([
            'username' => '199101012020011050',
            'role' => 'user',
            'is_active' => true,
        ]);

        // All personal_access_tokens.created_at values store APP_TIMEZONE (Asia/Makassar = UTC+8) wall clock.
        // Cutoff is 2026-11-29T12:13:07.500000Z == 2026-11-29 20:13:07.500000 Asia/Makassar.
        $insertToken = static function (int $userId, string $name, string $witaCreatedAt): int {
            return (int) DB::table('personal_access_tokens')->insertGetId([
                'tokenable_type' => User::class,
                'tokenable_id' => $userId,
                'name' => $name,
                'token' => hash('sha256', Str::random(40)),
                'abilities' => '["*"]',
                'created_at' => $witaCreatedAt,
                'updated_at' => $witaCreatedAt,
            ]);
        };

        $tokMinus1h = $insertToken($user->id, 'tok-minus-1h', '2026-11-29 19:13:07');
        $tokMinus30m = $insertToken($user->id, 'tok-minus-30m-within-8h', '2026-11-29 19:43:07');
        $tokMinus1s = $insertToken($user->id, 'tok-minus-1s', '2026-11-29 20:13:06');
        $tokExactEq = $insertToken($user->id, 'tok-exact-at-second', '2026-11-29 20:13:07');
        $tokPlus1s = $insertToken($user->id, 'tok-plus-1s', '2026-11-29 20:13:08');

        DrRecoveryGate::enterRecovery('p6c4.op', (string) config('app.env'), DrRecoveryGate::currentDatabaseName());

        // 1. Invariant checker MUST detect all 4 unrevoked pre/equal tokens (-1h, -30m, -1s, ==) against UTC cutoff!
        $cmd = $this->app->make(DriveDrReconcileCommand::class);
        $cmd->setInput(new \Symfony\Component\Console\Input\ArrayInput([], $cmd->getDefinition()));
        $ref = new \ReflectionMethod(DriveDrReconcileCommand::class, 'runPostReconcileInvariantCheck');
        $ref->setAccessible(true);
        $preInv = $ref->invoke($cmd, [
            'revoke_all_tokens_before_cutoff' => true,
            'token_revocation_cutoff' => '2026-11-29T12:13:07.500000Z',
        ]);
        $this->assertSame(
            4,
            $preInv['unrevoked_cutoff_tokens'],
            'Invariant checker must convert UTC token_revocation_cutoff to Asia/Makassar wall-clock so tokens within 8h window are flagged.'
        );

        // 2. Apply with cutoff 2026-11-29T12:13:06.999999Z (1 microsecond BEFORE 20:13:07 WITA):
        // Only -1h, -30m, -1s must be revoked; exact 20:13:07 and 20:13:08 must survive!
        $m1Path = $this->tempDir . '/m1.json';
        $cpPath = $this->tempDir . '/dr.checkpoint.json';
        file_put_contents($m1Path, json_encode($this->makeSignedManifest(1, [
            'previous_sequence' => 0,
            'token_revocation_cutoff' => '2026-11-29T12:13:06.999999Z',
            'revoke_all_tokens_before_cutoff' => true,
        ])));

        $exit1 = Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $m1Path,
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--checkpoint' => $cpPath,
            '--operator' => 'p6c4.op',
        ]);
        $this->assertSame(0, $exit1, Artisan::output());

        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $tokMinus1h]);
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $tokMinus30m]);
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $tokMinus1s]);
        $this->assertDatabaseHas('personal_access_tokens', ['id' => $tokExactEq]);
        $this->assertDatabaseHas('personal_access_tokens', ['id' => $tokPlus1s]);

        // 3. Apply seq 2 with exact 2026-11-29T12:13:07.000000Z -> tokExactEq (20:13:07 WITA) MUST now be revoked; tokPlus1s preserved!
        $m2Path = $this->tempDir . '/m2.json';
        file_put_contents($m2Path, json_encode($this->makeSignedManifest(2, [
            'previous_sequence' => 1,
            'token_revocation_cutoff' => '2026-11-29T12:13:07.000000Z',
            'revoke_all_tokens_before_cutoff' => true,
        ])));

        if (DB::getDriverName() === 'pgsql') {
            DB::flushQueryLog();
            DB::enableQueryLog();
        }
        $exit2 = Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $m2Path,
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--checkpoint' => $cpPath,
            '--operator' => 'p6c4.op',
        ]);
        if (DB::getDriverName() === 'pgsql') {
            $queries = DB::getQueryLog();
            DB::disableQueryLog();
            $patDeleteQueries = array_values(array_filter(
                $queries,
                static fn (array $q): bool => str_contains(strtolower($q['query'] ?? ''), 'delete from "personal_access_tokens"')
                    && str_contains(strtolower($q['query'] ?? ''), '"created_at"')
            ));
            $this->assertNotEmpty($patDeleteQueries, 'Expected PostgreSQL delete query on personal_access_tokens.created_at.');
            $this->assertSame('2026-11-29 20:13:07.000000', $patDeleteQueries[0]['bindings'][0] ?? null);

            $pgBoundary = DB::selectOne(
                "SELECT
                    ('2026-11-29 20:13:06.500000'::timestamp <= ?::timestamp) AS before_us,
                    ('2026-11-29 20:13:07.000000'::timestamp <= ?::timestamp) AS exact_after_us,
                    ('2026-11-29 20:13:07.000000'::timestamp <= ?::timestamp) AS exact_eq_us",
                ['2026-11-29 20:13:06.999999', '2026-11-29 20:13:06.999999', '2026-11-29 20:13:07.000000']
            );
            $this->assertTrue((bool) $pgBoundary->before_us);
            $this->assertFalse((bool) $pgBoundary->exact_after_us);
            $this->assertTrue((bool) $pgBoundary->exact_eq_us);
        }
        $this->assertSame(0, $exit2, Artisan::output());

        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $tokExactEq]);
        $this->assertDatabaseHas('personal_access_tokens', ['id' => $tokPlus1s]);
    }

    public function test_tz02_postgresql_timestamptz_and_s3_journal_manifest_interlock_utc_consistency(): void
    {
        DrRecoveryGate::initBootstrap('fresh_install', 'p6c4.op', (string) config('app.env'), DrRecoveryGate::currentDatabaseName(), null, self::MANIFEST_KEY);
        $mPath = $this->tempDir . '/m-tz02.json';
        $cpPath = $this->tempDir . '/tz02.checkpoint.json';
        file_put_contents($mPath, json_encode($this->makeSignedManifest(1, ['previous_sequence' => 0])));
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--apply' => true,
            '--manifest' => $mPath,
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--checkpoint' => $cpPath,
            '--operator' => 'p6c4.op',
        ]));
        $this->assertSame(0, Artisan::call('drive:dr-reconcile', [
            '--reopen' => true,
            '--operator' => 'p6c4.op',
            '--storage-isolated' => true,
            '--confirm-manual-review' => true,
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--checkpoint' => $cpPath,
        ]));

        DrSecurityOutboxService::record('user.iam_changed', 'user', '1', ['reason' => 'p6c4_tz_probe']);
        $deliverExit = Artisan::call('drive:dr-deliver-journal', [
            '--once' => true,
            '--seal-checkpoint' => true,
        ]);
        $this->assertSame(0, $deliverExit, Artisan::output());

        // Check PostgreSQL timestamptz columns directly against PostgreSQL NOW() when running on pgsql
        if (DB::getDriverName() === 'pgsql') {
            $pgTz = DB::selectOne('SHOW TimeZone');
            $this->assertSame('UTC', $pgTz->TimeZone);

            $outboxDrift = DB::selectOne('SELECT ABS(EXTRACT(EPOCH FROM (delivered_at - NOW()))) AS drift_sec FROM dr_security_outbox ORDER BY id DESC LIMIT 1');
            $this->assertLessThanOrEqual(10.0, (float) $outboxDrift->drift_sec, 'dr_security_outbox.delivered_at drifted from real PostgreSQL NOW()');

            $wmDrift = DB::selectOne('SELECT ABS(EXTRACT(EPOCH FROM (last_sealed_at - NOW()))) AS drift_sec, last_sealed_at FROM dr_journal_watermarks WHERE id = 1');
            $this->assertLessThanOrEqual(10.0, (float) $wmDrift->drift_sec, 'dr_journal_watermarks.last_sealed_at drifted from real PostgreSQL NOW()');

            $interlockDrift = DB::selectOne('SELECT ABS(EXTRACT(EPOCH FROM (session_cutoff_at - NOW()))) AS drift_sec FROM dr_recovery_interlocks WHERE id = 1');
            $this->assertLessThanOrEqual(10.0, (float) $interlockDrift->drift_sec, 'dr_recovery_interlocks.session_cutoff_at drifted from real PostgreSQL NOW()');
        }

        // Check S3 batch event serialization has explicit UTC offset and equals outbox created_at wall-clock in Asia/Makassar
        $disk = Storage::disk('dr_journal');
        $batchFiles = $disk->files('batches');
        $this->assertNotEmpty($batchFiles);
        $batch = json_decode((string) $disk->get($batchFiles[0]), true);
        $this->assertMatchesRegularExpression('/(Z|\+00:00)$/', (string) ($batch['created_at'] ?? ''));

        $evCreated = (string) ($batch['events'][0]['created_at'] ?? '');
        $this->assertMatchesRegularExpression(
            '/(Z|\+00:00)$/',
            $evCreated,
            'S3 journal event created_at must carry explicit UTC timezone offset rather than ambiguous naive WITA string.'
        );
        $dbOutbox = DB::table('dr_security_outbox')->where('id', $batch['events'][0]['outbox_id'])->first();
        $expectedUtcFromWita = CarbonImmutable::parse((string) $dbOutbox->created_at, 'Asia/Makassar')->utc()->getTimestamp();
        $this->assertLessThanOrEqual(1, abs($expectedUtcFromWita - CarbonImmutable::parse($evCreated)->utc()->getTimestamp()));

        $cpFiles = $disk->files('checkpoints');
        $this->assertNotEmpty($cpFiles);
        $s3Cp = json_decode((string) $disk->get($cpFiles[0]), true);
        $this->assertMatchesRegularExpression('/(Z|\+00:00)$/', (string) ($s3Cp['sealed_at'] ?? ''));

        $wmDb = DB::table('dr_journal_watermarks')->where('id', 1)->first();
        $wmDbUtc = CarbonImmutable::parse((string) $wmDb->last_sealed_at, DB::getDriverName() === 'pgsql' ? 'UTC' : 'Asia/Makassar')->utc()->getTimestamp();
        $this->assertLessThanOrEqual(2, abs($wmDbUtc - CarbonImmutable::parse((string) $s3Cp['sealed_at'])->utc()->getTimestamp()));

        // Check dr_recovery_interlocks.updated_at (timestamp without time zone) follows APP_TIMEZONE wall-clock contract
        $interlockRow = DB::table('dr_recovery_interlocks')->where('id', 1)->first();
        $this->assertNotNull($interlockRow);
        $interlockUpdatedUtc = CarbonImmutable::parse((string) $interlockRow->updated_at, 'Asia/Makassar')->utc()->getTimestamp();
        $this->assertLessThanOrEqual(
            10,
            abs(time() - $interlockUpdatedUtc),
            'dr_recovery_interlocks.updated_at (timestamp without time zone) must follow APP_TIMEZONE wall-clock contract.'
        );

        // Check GenerateDrManifestCommand emits expires_at in UTC and ~= now()+12h
        $genOutPath = $this->tempDir . '/generated-manifest.json';
        $genExit = Artisan::call('drive:dr-generate-manifest', [
            '--source-env' => 'primary',
            '--source-db' => DrRecoveryGate::currentDatabaseName(),
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--allow-incomplete-candidate' => true,
            '--out' => $genOutPath,
        ]);
        $genRawOut = Artisan::output();
        $this->assertContains($genExit, [0, 1], $genRawOut);
        $this->assertFileExists($genOutPath, $genRawOut);
        $genJson = json_decode((string) file_get_contents($genOutPath), true);
        $this->assertMatchesRegularExpression('/(Z|\+00:00)$/', (string) ($genJson['expires_at'] ?? ''));
        $this->assertMatchesRegularExpression('/(Z|\+00:00)$/', (string) ($genJson['generated_at'] ?? ''));
        $this->assertMatchesRegularExpression('/(Z|\+00:00)$/', (string) ($genJson['token_revocation_cutoff'] ?? ''));
        $expectedExpUtc = CarbonImmutable::now('UTC')->addHours(12)->getTimestamp();
        $this->assertLessThanOrEqual(
            15,
            abs($expectedExpUtc - CarbonImmutable::parse((string) $genJson['expires_at'])->utc()->getTimestamp()),
            'Manifest expires_at must represent now()+12h in explicit UTC.'
        );

        // Backward compatibility: GenerateDrManifestCommand verifies untouched signed historical S3 batch raw payload first,
        // then normalizes naive WITA events[].created_at into UTC ISO-8601, and rejects any created_at tamper fail-closed.
        Storage::fake('dr_journal');
        $histDisk = Storage::disk('dr_journal');
        $histPayload = ['id' => 1, 'is_active' => true, 'role' => 'super_admin'];
        $histPayloadSha = hash('sha256', DrSecurityOutboxService::canonicalJson($histPayload));
        $histUuid = (string) Str::uuid();
        $prev0 = str_repeat('0', 64);
        $evHash1 = DrSecurityOutboxService::computeEventHash(1, $histUuid, 'user.iam_changed', $histPayloadSha, $prev0);
        $histBatch = [
            'schema_version' => '1.0',
            'key_id' => 'journal-key-v1',
            'from_seq' => 1,
            'to_seq' => 1,
            'event_count' => 1,
            'prev_batch_hash' => $prev0,
            'last_event_hash' => $evHash1,
            'events' => [[
                'journal_seq' => 1,
                'outbox_id' => 1,
                'event_uuid' => $histUuid,
                'event_type' => 'user.iam_changed',
                'aggregate_type' => 'user',
                'aggregate_id' => '1',
                'actor_user_id' => null,
                'payload' => $histPayload,
                'payload_sha256' => $histPayloadSha,
                'prev_event_hash' => $prev0,
                'event_hash' => $evHash1,
                'created_at' => '2026-11-29 21:18:29',
            ]],
            'created_at' => '2026-11-29T13:18:30Z',
        ];
        $histBatch['batch_sha256'] = hash('sha256', DrSecurityOutboxService::canonicalJson($histBatch));
        $histBatch['signature_hmac_sha256'] = hash_hmac('sha256', DrSecurityOutboxService::canonicalJson($histBatch), self::JOURNAL_KEY);
        $histKey = 'batches/seq-000000000001-000000000001-' . substr($evHash1, 0, 12) . '.json';
        $histDisk->put($histKey, json_encode($histBatch, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");

        $histOutPath = $this->tempDir . '/historical-manifest.json';
        Artisan::call('drive:dr-generate-manifest', [
            '--source-env' => 'primary',
            '--source-db' => DrRecoveryGate::currentDatabaseName(),
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--allow-incomplete-candidate' => true,
            '--out' => $histOutPath,
        ]);
        $histSummary = json_decode(trim(Artisan::output()), true);
        $this->assertSame('UNKNOWN', $histSummary['completeness_status'] ?? null);
        $this->assertFileExists($histOutPath);
        $histManifest = json_decode((string) file_get_contents($histOutPath), true);
        $this->assertSame('2026-11-29T13:18:29Z', $histManifest['token_revocation_cutoff'] ?? null);

        $tamperedBatch = $histBatch;
        $tamperedBatch['events'][0]['created_at'] = '2026-11-29 21:18:30';
        $histDisk->put($histKey, json_encode($tamperedBatch, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");
        $tamperExit = Artisan::call('drive:dr-generate-manifest', [
            '--source-env' => 'primary',
            '--source-db' => DrRecoveryGate::currentDatabaseName(),
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
            '--allow-incomplete-candidate' => true,
        ]);
        $tamperSummary = json_decode(trim(Artisan::output()), true);
        $this->assertSame(1, $tamperExit);
        $this->assertSame('INCOMPLETE', $tamperSummary['completeness_status'] ?? null);
        $this->assertStringStartsWith('invalid_batch_signature_or_checksum:', (string) ($tamperSummary['completeness_reason'] ?? ''));
    }

    public function test_org_folders_seeder_uses_canonical_locations_and_marks_dereporting_as_submission(): void
    {
        $this->seed(BmnMasterDataSeeder::class);
        $superAdmin = User::factory()->create([
            'username' => '198001012000011099',
            'role' => 'super_admin',
            'is_active' => true,
            'access_modules' => ['drive', 'bmn', 'dereporting', 'kepegawaian'],
        ]);
        $this->seed(DriveHierarchicalFoldersSeeder::class);

        $this->assertSame(26, Location::count());

        // Every root organizational folder must map to canonical Master Lokasi with non-null location_id
        $nullLocOrgFolders = DriveFolder::whereNull('parent_id')
            ->whereIn('folder_scope', ['ruangan', 'resor'])
            ->whereNull('location_id')
            ->pluck('name')
            ->all();
        $this->assertSame([], $nullLocOrgFolders, 'Seeder must not produce legacy location_id=NULL room/resor folders.');

        $deReportingFolder = DriveFolder::whereNull('parent_id')->where('name', 'Formulir DeReporting')->first();
        $this->assertNotNull($deReportingFolder);
        $this->assertSame('submission', $deReportingFolder->folder_scope);
        $this->assertNull($deReportingFolder->location_id);
        $this->assertFalse((bool) $deReportingFolder->is_restricted);

        // All 26 canonical locations must have synchronized root Drive folders
        $this->assertSame(26, DriveFolder::whereNull('parent_id')->whereNotNull('location_id')->count());

        $recManifestPath = $this->tempDir . '/org-reconcile.json';
        $recExit = Artisan::call('drive:reconcile-org-folders', [
            '--dry-run' => true,
            '--manifest' => $recManifestPath,
            '--target-env' => (string) config('app.env'),
            '--target-db' => DrRecoveryGate::currentDatabaseName(),
        ]);
        $recRawOut = trim(Artisan::output());
        $this->assertSame(0, $recExit, $recRawOut);
        $recOut = json_decode($recRawOut, true);
        $this->assertIsArray($recOut, "Expected JSON from drive:reconcile-org-folders, got: {$recRawOut}");
        $this->assertSame(0, $recOut['summary']['folders_created']);
        $this->assertSame(0, $recOut['summary']['folders_aligned']);
        $this->assertSame(0, $recOut['summary']['manual_review_required']);

        // Creating a fresh DeReporting form cleanly reuses submission folder without marking ruangan
        Sanctum::actingAs($superAdmin);
        DriveFolder::where('name', 'Formulir DeReporting')->delete();
        DynamicForm::create([
            'title' => 'Form P6C4 Verification',
            'slug' => 'form-p6c4-verification',
            'is_active' => true,
            'created_by' => $superAdmin->id,
        ]);
        $this->postJson('/api/dereporting/forms', [
            'title' => 'Form P6C4 API Folder Check',
            'fields' => [['id' => 'f1', 'type' => 'text', 'label' => 'Catatan', 'required' => true]],
        ])->assertStatus(201);

        $createdFormFolder = DriveFolder::whereNull('parent_id')->where('name', 'Formulir DeReporting')->first();
        $this->assertNotNull($createdFormFolder);
        $this->assertSame('submission', $createdFormFolder->folder_scope);
    }

    public function test_dr_gate_writes_checkpoint_and_lock_via_hardened_atomic_writer(): void
    {
        $this->assertTrue(
            method_exists(DrRecoveryGate::class, 'writeCheckpointFile'),
            'DrRecoveryGate::writeCheckpointFile must exist so .checkpoint.json uses atomic 0640 + runtime ownership alignment.'
        );
        $this->assertTrue(
            method_exists(DrRecoveryGate::class, 'alignRuntimeOwnership'),
            'DrRecoveryGate::alignRuntimeOwnership must exist for FINDING-P6C3-DR-CHOWN-01 regression.'
        );

        $cpPath = $this->tempDir . '/hardened.checkpoint.json';
        $signed = DrRecoveryGate::signCheckpoint([
            'manifest_id' => 'dr-m-cp-1',
            'sequence' => 1,
            'checksum_sha256' => hash('sha256', 'cp'),
            'authoritative_cutoff_id' => 'cutoff-cp-1',
            'authoritative_cutoff_seq' => 1,
            'target_env' => (string) config('app.env'),
            'target_db_identity' => DrRecoveryGate::currentDatabaseName(),
            'invariants_clean' => true,
            'completed_at' => gmdate('c'),
        ], self::STATE_KEY);

        DrRecoveryGate::writeCheckpointFile($cpPath, $signed);
        $this->assertFileExists($cpPath);
        $decoded = json_decode((string) file_get_contents($cpPath), true);
        $this->assertTrue(DrRecoveryGate::verifyCheckpoint($decoded, self::STATE_KEY));

        $this->expectException(\InvalidArgumentException::class);
        DrRecoveryGate::alignRuntimeOwnership($cpPath, 0666);
    }
}
