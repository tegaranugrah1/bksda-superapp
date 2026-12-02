<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\SupabaseStorageService;
use App\Support\Archive\PendingArchiveStagingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class P2CacheAndRoutesTest extends TestCase
{
    use RefreshDatabase;

    public function test_converted_system_and_module_ping_routes_preserve_contracts(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertJson([
                'status' => 'online',
                'version' => '1.0.0',
            ]);

        $this->getJson('/api/login')
            ->assertStatus(401)
            ->assertExactJson(['message' => 'Unauthenticated']);

        $this->getJson('/api/health')
            ->assertOk()
            ->assertJsonStructure(['status', 'timestamp'])
            ->assertJsonPath('status', 'ok');

        $bmnUser = User::factory()->create([
            'username' => 'p2_bmn_'.uniqid(),
            'role' => 'user',
            'access_modules' => ['bmn'],
        ]);
        Sanctum::actingAs($bmnUser);
        $this->getJson('/api/bmn/ping')
            ->assertOk()
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('module', 'BMN');

        $invUser = User::factory()->create([
            'username' => 'p2_inv_'.uniqid(),
            'role' => 'user',
            'access_modules' => ['inventory'],
        ]);
        Sanctum::actingAs($invUser);
        $this->getJson('/api/inventory/ping')
            ->assertOk()
            ->assertJsonPath('status', 'success')
            ->assertJsonStructure(['status', 'message', 'timestamp']);
    }

    public function test_supabase_storage_service_and_staging_limits_read_from_config(): void
    {
        $prevProject = config('services.supabase.project_url');
        $prevBucket = config('services.supabase.bucket');
        $prevPerFile = config('filesystems.drive_archive_staging_per_file_max_bytes');
        $prevAgg = config('filesystems.drive_archive_staging_aggregate_max_bytes');

        config([
            'services.supabase.project_url' => 'https://cached-proj.supabase.co',
            'services.supabase.bucket' => 'cached-cms',
            'filesystems.drive_archive_staging_per_file_max_bytes' => 1234567,
            'filesystems.drive_archive_staging_aggregate_max_bytes' => 9876543,
        ]);

        try {
            $this->assertSame(
                'https://cached-proj.supabase.co/storage/v1/object/public/cached-cms/folder/doc.pdf',
                SupabaseStorageService::publicUrl('folder/doc.pdf')
            );
            $this->assertSame(1234567, PendingArchiveStagingService::perFileMaxBytes());
            $this->assertSame(9876543, PendingArchiveStagingService::aggregateMaxBytes());
        } finally {
            config([
                'services.supabase.project_url' => $prevProject,
                'services.supabase.bucket' => $prevBucket,
                'filesystems.drive_archive_staging_per_file_max_bytes' => $prevPerFile,
                'filesystems.drive_archive_staging_aggregate_max_bytes' => $prevAgg,
            ]);
        }
    }
}
