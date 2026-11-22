<?php

/**
 * CORS Configuration
 *
 * Mengizinkan frontend (Next.js) mengakses API backend.
 * Tanpa config ini, browser akan blokir request dari localhost:3000 ke localhost:8000.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
 */

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie', 'login', 'logout'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    // Izinkan origin terverifikasi (Frontend Next.js, Mobile Expo, dsb)
    'allowed_origins' => array_filter(array_map('trim', explode(',', env(
        'CORS_ALLOWED_ORIGINS',
        env('APP_ENV', 'production') !== 'production'
            ? 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:8081,http://localhost:19006,http://localhost:8000,https://bksdakaltim.net,https://www.bksdakaltim.net,https://api.bksdakaltim.net,https://bksdakaltim.web.id,https://www.bksdakaltim.web.id,https://api.bksdakaltim.web.id'
            : 'https://bksdakaltim.net,https://www.bksdakaltim.net,https://api.bksdakaltim.net,https://bksdakaltim.web.id,https://www.bksdakaltim.web.id,https://api.bksdakaltim.web.id'
    )))),

    'allowed_origins_patterns' => array_values(array_filter([
        env('APP_ENV', 'production') !== 'production'
            ? '#^https?://([a-z0-9-]+\.)*bksdakaltim\.(net|web\.id)(:[0-9]+)?$#'
            : '#^https://([a-z0-9-]+\.)*bksdakaltim\.(net|web\.id)$#',
        env('APP_ENV', 'production') !== 'production'
            ? '#^http://(localhost|127\.0\.0\.1|192\.168\.100\.(183|176))(:\d+)?$#'
            : null,
        (bool) env('CORS_ALLOW_PRIVATE_NETWORK', false)
            ? '#^http://(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+)(:\d+)?$#'
            : null,
    ])),

    // Izinkan semua header (termasuk Authorization untuk token Sanctum)
    'allowed_headers' => ['*'],

    'exposed_headers' => [],
    'max_age' => 0,

    // Izinkan credentials/cookies
    'supports_credentials' => true,
];
