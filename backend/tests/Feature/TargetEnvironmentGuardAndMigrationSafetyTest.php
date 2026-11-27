<?php

namespace Tests\Feature;

use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Support\Security\TargetEnvironmentGuard;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class TargetEnvironmentGuardAndMigrationSafetyTest extends TestCase
{
    use RefreshDatabase;

    private ?string $tempDir = null;

    /** @var array<string, mixed> */
    private array $savedConfig = [];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('drive');

        $this->savedConfig = [
            'app.env' => config('app.env'),
            'database.default' => config('database.default'),
            'database.connections.pgsql.host' => config('database.connections.pgsql.host'),
            'database.connections.pgsql.port' => config('database.connections.pgsql.port'),
            'database.connections.pgsql.database' => config('database.connections.pgsql.database'),
            'database.connections.pgsql.username' => config('database.connections.pgsql.username'),
            'filesystems.disks.drive.driver' => config('filesystems.disks.drive.driver'),
            'filesystems.disks.drive.endpoint' => config('filesystems.disks.drive.endpoint'),
            'filesystems.disks.drive.bucket' => config('filesystems.disks.drive.bucket'),
        ];

        $this->tempDir = storage_path('framework/testing/stage7_guard_' . Str::random(8));
        mkdir($this->tempDir, 0775, true);
    }

    protected function tearDown(): void
    {
        config($this->savedConfig);
        if ($this->tempDir && is_dir($this->tempDir)) {
            foreach (glob($this->tempDir . '/*') ?: [] as $f) {
                @unlink($f);
            }
            @rmdir($this->tempDir);
        }
        parent::tearDown();
    }

    public function test_all_five_admin_commands_block_dev_port_5435_and_spoofed_production_before_connecting(): void
    {
        $commands = [
            ['drive:dr-reconcile', ['--enter-recovery' => true, '--operator' => 'audit']],
            ['drive:migrate-stage3b', ['--dry-run' => true]],
            ['drive:migrate-dereporting-keys', ['--dry-run' => true]],
            ['drive:reconcile-org-folders', ['--dry-run' => true]],
            ['drive:backfill-archive', ['--dry-run' => true]],
        ];

        // 1. Port Dev :5435 ditolak permanen pada guard pra-koneksi (tanpa membuka koneksi TCP)
        config([
            'app.env' => 'local',
            'database.default' => 'pgsql',
            'database.connections.pgsql.host' => '127.0.0.1',
            'database.connections.pgsql.port' => '5435',
            'database.connections.pgsql.database' => 'bksda_superapp',
        ]);

        foreach ($commands as [$cmd, $args]) {
            $blocked = false;
            try {
                $code = Artisan::call($cmd, $args);
                if ($code !== 0) {
                    $blocked = true;
                }
            } catch (\RuntimeException) {
                $blocked = true;
            }
            $this->assertTrue($blocked, "{$cmd} wajib memblokir DB port :5435.");
        }

        // 2. Spoofed APP_ENV=production menunjuk DB lokal / storage lokal wajib ditolak
        config([
            'app.env' => 'production',
            'database.default' => 'pgsql',
            'database.connections.pgsql.host' => 'localhost',
            'database.connections.pgsql.port' => '5432',
            'database.connections.pgsql.database' => 'bksda_superapp',
            'database.connections.pgsql.username' => 'bksda',
            'filesystems.disks.drive.driver' => 's3',
            'filesystems.disks.drive.endpoint' => 'http://127.0.0.1:9002',
            'filesystems.disks.drive.bucket' => 'bksda-drive',
        ]);

        foreach ($commands as [$cmd, $args]) {
            $blocked = false;
            try {
                $code = Artisan::call($cmd, array_merge($args, [
                    '--target-env' => 'production',
                    '--target-host' => 'localhost',
                    '--target-port' => '5432',
                    '--target-db' => 'bksda_superapp',
                    '--confirm-target' => 'production:localhost:5432:bksda_superapp',
                ]));
                if ($code !== 0) {
                    $blocked = true;
                }
            } catch (\RuntimeException) {
                $blocked = true;
            }
            $this->assertTrue($blocked, "{$cmd} wajib memblokir spoofed APP_ENV=production.");
        }
    }

    public function test_target_environment_guard_enforces_plan_checksum_and_permits_verified_production_profile(): void
    {
        config([
            'app.env' => 'production',
            'database.default' => 'pgsql',
            'database.connections.pgsql.host' => 'bksda-postgres',
            'database.connections.pgsql.port' => '5432',
            'database.connections.pgsql.database' => 'bksda_superapp',
            'database.connections.pgsql.username' => 'bksda_prod',
            'filesystems.disks.drive.driver' => 's3',
            'filesystems.disks.drive.endpoint' => 'https://storage.bksdakaltim.web.id',
            'filesystems.disks.drive.bucket' => 'bksda-drive',
        ]);

        $baseCli = [
            'target-env' => 'production',
            'target-host' => 'bksda-postgres',
            'target-port' => '5432',
            'target-db' => 'bksda_superapp',
            'confirm-target' => 'production:bksda-postgres:5432:bksda_superapp',
        ];

        $planChecksum = TargetEnvironmentGuard::computePlanChecksum(['planned' => 3, 'action' => 'migrate']);

        // --apply tanpa --plan-checksum pada production wajib ditolak
        $missingChecksumThrown = false;
        try {
            TargetEnvironmentGuard::assertPreConnection('drive:test', $baseCli, true, $planChecksum);
        } catch (\RuntimeException) {
            $missingChecksumThrown = true;
        }
        $this->assertTrue($missingChecksumThrown);

        // --apply dengan --plan-checksum tidak cocok wajib ditolak
        $wrongChecksumThrown = false;
        try {
            TargetEnvironmentGuard::assertPreConnection('drive:test', array_merge($baseCli, [
                'plan-checksum' => str_repeat('a', 64),
            ]), true, $planChecksum);
        } catch (\RuntimeException) {
            $wrongChecksumThrown = true;
        }
        $this->assertTrue($wrongChecksumThrown);

        // Profil production sah dengan opsi lengkap & plan-checksum cocok diterima
        $verified = TargetEnvironmentGuard::assertPreConnection('drive:test', array_merge($baseCli, [
            'plan-checksum' => $planChecksum,
        ]), true, $planChecksum);
        $this->assertSame('production', $verified['env']);
        $this->assertSame('bksda-postgres', $verified['host']);
        $this->assertSame('bksda-drive', $verified['storage_bucket']);
    }

    public function test_dereporting_legacy_key_migration_writes_resumable_checkpoint_and_deletes_old_s3_after_commit(): void
    {
        $unit = DriveUnit::firstOrCreate(
            ['slug' => 'balai-samarinda'],
            ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 1024 * 1024 * 50]
        );

        $oldKey = 'dereporting/submissions/legacy-item-9001.pdf';
        $pdfBytes = "%PDF-1.4\nLaporan DeReporting Legacy Content";
        Storage::disk('drive')->put($oldKey, $pdfBytes);

        $file = DriveFile::create([
            'unit_id' => $unit->id,
            'name' => 'Laporan Lapangan.pdf',
            's3_key' => $oldKey,
            'mime_type' => 'application/pdf',
            'size_bytes' => strlen($pdfBytes),
            'content_sha256' => hash('sha256', $pdfBytes),
            'source_module' => 'dereporting',
            'source_id' => '9001',
            'is_locked_archive' => false,
        ]);

        $manifestPath = $this->tempDir . '/dereporting-manifest.json';
        $checkpointPath = $this->tempDir . '/dereporting-checkpoint.json';

        $dryExit = Artisan::call('drive:migrate-dereporting-keys', [
            '--dry-run' => true,
            '--manifest' => $manifestPath,
            '--checkpoint' => $checkpointPath,
        ]);
        $this->assertSame(0, $dryExit, Artisan::output());
        $dryManifest = json_decode((string) file_get_contents($manifestPath), true);
        $planChecksum = (string) ($dryManifest['plan_checksum'] ?? '');
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', $planChecksum);

        $applyExit = Artisan::call('drive:migrate-dereporting-keys', [
            '--apply' => true,
            '--manifest' => $manifestPath,
            '--checkpoint' => $checkpointPath,
            '--plan-checksum' => $planChecksum,
        ]);
        $this->assertSame(0, $applyExit, Artisan::output());

        $file->refresh();
        $this->assertStringStartsWith('units/balai-samarinda/dereporting/', $file->s3_key);
        $this->assertNotSame($oldKey, $file->s3_key);
        $this->assertTrue(Storage::disk('drive')->exists($file->s3_key));
        $this->assertFalse(Storage::disk('drive')->exists($oldKey));

        $this->assertFileExists($checkpointPath);
        $cpData = json_decode((string) file_get_contents($checkpointPath), true);
        $this->assertContains($file->id, $cpData['completed_file_ids'] ?? []);
    }
}
