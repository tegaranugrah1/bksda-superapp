<?php

namespace Tests\Feature;

use Tests\TestCase;

class CorsAndDomainHardeningTest extends TestCase
{
    private function repoRoot(): string
    {
        return dirname(base_path());
    }

    public function test_nginx_backend_does_not_reflect_http_origin_or_handle_cors_credentials_in_proxy(): void
    {
        $nginxBackend = (string) file_get_contents($this->repoRoot() . '/deploy/nginx-backend.conf');
        $this->assertStringNotContainsString('$http_origin', $nginxBackend);
        $this->assertStringNotContainsString('Access-Control-Allow-Credentials', $nginxBackend);
        $this->assertStringNotContainsString('if ($request_method = OPTIONS)', $nginxBackend);
    }

    public function test_canonical_web_id_domain_storage_origin_and_no_legacy_net_or_reverb_fallbacks(): void
    {
        $root = $this->repoRoot();

        $cors = (string) file_get_contents(config_path('cors.php'));
        $sanctum = (string) file_get_contents(config_path('sanctum.php'));
        $session = (string) file_get_contents(config_path('session.php'));
        $nextConfig = (string) file_get_contents($root . '/frontend/next.config.ts');
        $frontendDocker = (string) file_get_contents($root . '/frontend/Dockerfile');
        $frontendLayout = (string) file_get_contents($root . '/frontend/src/app/layout.tsx');
        $authStore = (string) file_get_contents($root . '/frontend/src/lib/auth-store.ts');
        $dokployCompose = (string) file_get_contents($root . '/docker-compose.dokploy.yml');
        $prodCompose = (string) file_get_contents($root . '/docker-compose.prod.yml');
        $nginxWeb = (string) file_get_contents($root . '/deploy/nginx.conf');
        $setupSh = (string) file_get_contents($root . '/deploy/setup.sh');
        $easJson = (string) file_get_contents($root . '/mobile/eas.json');
        $hermesIndex = (string) file_get_contents($root . '/hermes-agent/assistant/src/index.ts');

        foreach ([
            'cors.php' => $cors,
            'sanctum.php' => $sanctum,
            'session.php' => $session,
            'next.config.ts' => $nextConfig,
            'frontend/Dockerfile' => $frontendDocker,
            'layout.tsx' => $frontendLayout,
            'auth-store.ts' => $authStore,
            'docker-compose.dokploy.yml' => $dokployCompose,
            'docker-compose.prod.yml' => $prodCompose,
            'deploy/nginx.conf' => $nginxWeb,
            'deploy/setup.sh' => $setupSh,
            'mobile/eas.json' => $easJson,
            'hermes-agent/src/index.ts' => $hermesIndex,
        ] as $label => $content) {
            $this->assertStringNotContainsString('bksdakaltim.web.net', $content, "{$label} masih memuat domain .net usang.");
            $this->assertStringNotContainsString('*.bksdakaltim.web.id', $content, "{$label} masih memuat wildcard domain.");
            $this->assertStringNotContainsString('*.supabase.co', $content, "{$label} masih memuat wildcard supabase.");
            $this->assertStringNotContainsString('bksda-reverb-key', $content, "{$label} masih memuat fallback key reverb hardcoded.");
        }

        $this->assertStringContainsString('https://bksdakaltim.web.id', $cors);
        $this->assertStringContainsString('https://storage.bksdakaltim.web.id', $nextConfig);
        $this->assertStringContainsString('NEXT_PUBLIC_STORAGE_ORIGIN', $frontendDocker);
        $this->assertStringContainsString('DRIVE_DR_STATE_HMAC_KEY', $dokployCompose);
        $this->assertStringContainsString('drive:dr-reconcile --status', $dokployCompose);
        $this->assertStringContainsString('https://api.bksdakaltim.web.id', $easJson);
    }
}
