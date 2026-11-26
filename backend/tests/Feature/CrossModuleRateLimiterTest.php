<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Modules\SuratTugas\Models\AssignmentLetter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class CrossModuleRateLimiterTest extends TestCase
{
    use RefreshDatabase;

    public function test_all_route_throttles_define_explicit_third_argument_scope_prefix(): void
    {
        $files = array_merge(
            glob(base_path('routes/*.php')) ?: [],
            glob(base_path('app/Modules/*/Routes/*.php')) ?: []
        );

        $unscoped = [];
        foreach ($files as $file) {
            $content = (string) file_get_contents($file);
            if (preg_match_all("/throttle:([0-9]++,[0-9]++)(?![0-9]*,[A-Za-z0-9_.-]+)/", $content, $matches)) {
                foreach ($matches[0] as $hit) {
                    $unscoped[] = str_replace('\\', '/', $file) . ' -> ' . $hit;
                }
            }
        }

        $this->assertSame([], $unscoped, 'Semua middleware throttle numerik wajib memakai argumen prefix ke-3 agar bucket terisolasi: ' . json_encode($unscoped));
    }

    public function test_exhausting_one_module_throttle_does_not_throttle_another_module(): void
    {
        $letter = AssignmentLetter::create([
            'nomor_surat' => 'ST/RL-TEST/001',
            'maksud_tujuan' => 'Uji isolasi bucket rate limiter',
            'tanggal_mulai' => '2026-12-01',
            'tanggal_selesai' => '2026-12-01',
            'status' => 'approved',
        ]);

        // Penuhi kuota /api/dereporting/eksternals/public (10/menit, prefix dereporting_eksternal_public) -> ke-11 wajib 429
        for ($i = 0; $i < 10; $i++) {
            $res = $this->postJson('/api/dereporting/eksternals/public', []);
            $this->assertNotSame(429, $res->getStatusCode(), "Request ke-{$i} belum melewati limit.");
        }
        $this->postJson('/api/dereporting/eksternals/public', [])->assertStatus(429);

        // Endpoint di modul lain (Surat Tugas /verify & CMS /public/home) pada IP yang sama TIDAK boleh ikut ter-throttle!
        $this->getJson('/api/surat-tugas/verify/st-' . $letter->id)->assertOk();
        $this->getJson('/api/cms/public/home')->assertOk();
    }
}
