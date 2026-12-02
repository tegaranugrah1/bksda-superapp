<?php

namespace App\Providers;

use App\Listeners\LogSentEmail;
use App\Support\Security\DrRecoveryGate;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->validateDriveBucketConfiguration();

        RateLimiter::for('login', function (Request $request) {
            $raw = $request->input('username');
            $username = is_string($raw) ? Str::lower(trim($raw)) : '';

            return [
                Limit::perMinute(5)->by($username.'|'.$request->ip()),
                Limit::perMinute(30)->by('login-ip|'.$request->ip()),
            ];
        });

        // Signed URL untuk verifikasi email pegawai (mengutamakan app.public_url agar bisa dibuka di HP)
        VerifyEmail::createUrlUsing(function ($notifiable) {
            $rootUrl = config('app.public_url') ?: config('app.url');
            $previousRoot = URL::to('/');
            $previousScheme = parse_url($previousRoot, PHP_URL_SCHEME) ?: 'http';

            try {
                if ($rootUrl) {
                    URL::forceRootUrl(rtrim($rootUrl, '/'));
                    if (str_starts_with($rootUrl, 'https://')) {
                        URL::forceScheme('https');
                    }
                }

                return URL::temporarySignedRoute(
                    'verification.verify',
                    now()->addMinutes(60),
                    [
                        'id' => $notifiable->getKey(),
                        'hash' => sha1($notifiable->getEmailForVerification()),
                    ]
                );
            } finally {
                if ($rootUrl) {
                    URL::forceRootUrl(null);
                    URL::forceScheme($previousScheme);
                }
            }
        });

        // Link reset password mandiri yang mengarah langsung ke frontend Next.js
        ResetPassword::createUrlUsing(function ($user, string $token) {
            $frontendUrl = rtrim(config('app.frontend_url') ?: config('app.url', 'http://localhost:3000'), '/');
            return "{$frontendUrl}/reset-password?token={$token}&email=".urlencode((string) $user->email);
        });

        // Audit log pengiriman email
        Event::listen(MessageSent::class, LogSentEmail::class);

        if (app()->environment('production') && config('broadcasting.default') === 'reverb') {
            $reverb = (array) config('broadcasting.connections.reverb', []);
            if (
                trim((string) ($reverb['key'] ?? '')) === ''
                || trim((string) ($reverb['secret'] ?? '')) === ''
                || trim((string) ($reverb['app_id'] ?? '')) === ''
            ) {
                throw new \RuntimeException(
                    'FAIL-CLOSED: Konfigurasi Reverb production (REVERB_APP_KEY, REVERB_APP_SECRET, REVERB_APP_ID) wajib diisi.'
                );
            }

            $reverbApps = (array) config('reverb.apps.apps', []);
            if ($reverbApps === []) {
                throw new \RuntimeException(
                    'FAIL-CLOSED: Konfigurasi Reverb production (REVERB_ALLOWED_ORIGINS) wajib diisi host spesifik tanpa wildcard (*).'
                );
            }
            foreach ($reverbApps as $reverbApp) {
                $allowedOrigins = is_array($reverbApp) ? ($reverbApp['allowed_origins'] ?? null) : null;
                if (! is_array($allowedOrigins) || $allowedOrigins === []) {
                    throw new \RuntimeException(
                        'FAIL-CLOSED: Konfigurasi Reverb production (REVERB_ALLOWED_ORIGINS) wajib diisi host spesifik tanpa wildcard (*).'
                    );
                }
                foreach ($allowedOrigins as $origin) {
                    $cleanOrigin = trim((string) $origin);
                    if ($cleanOrigin === '' || str_contains($cleanOrigin, '*')) {
                        throw new \RuntimeException(
                            'FAIL-CLOSED: Konfigurasi Reverb production (REVERB_ALLOWED_ORIGINS) wajib diisi host spesifik tanpa wildcard (*).'
                        );
                    }
                }
            }
        }

        \Illuminate\Support\Facades\Event::listen(\Illuminate\Queue\Events\Looping::class, static function (): ?bool {
            return DrRecoveryGate::isLocked() ? false : null;
        });

        // Fail-closed guard untuk queue jobs selama DR Recovery Gate terkunci
        Queue::before(function (JobProcessing $event): void {
            if (! DrRecoveryGate::isLocked()) {
                return;
            }

            if ($event->job instanceof \Illuminate\Queue\Jobs\DatabaseJob) {
                $record = $event->job->getJobRecord();
                $record->attempts = max(0, ((int) ($record->attempts ?? 1)) - 1);
                $event->job->release(60);
                // delete() hanya menandai $job->isDeleted() (baris lama sudah dihapus oleh release()) agar Worker keluar tanpa handleJobException().
                $event->job->delete();

                return;
            }

            throw new \App\Support\Security\DrRecoveryGatePausedException(
                sprintf('FAIL-CLOSED: Eksekusi queue job "%s" diblokir saat DR Recovery Gate aktif.', $event->job->resolveName())
            );
        });
    }

    private function validateDriveBucketConfiguration(): void
    {
        $sources = (array) config('filesystems.drive_bucket_sources', []);
        $canonical = trim((string) ($sources['drive_bucket'] ?? ''));
        $legacy = trim((string) ($sources['aws_drive_bucket'] ?? ''));

        if ($canonical !== '' && $legacy !== '' && $canonical !== $legacy) {
            throw new \RuntimeException(
                sprintf('FAIL-CLOSED: Konflik konfigurasi DRIVE_BUCKET (%s) dan AWS_DRIVE_BUCKET (%s).', $canonical, $legacy)
            );
        }

        $driveBucket = trim((string) (config('filesystems.disks.drive.bucket') ?? ''));
        $signerBucket = trim((string) (config('filesystems.disks.drive_signer.bucket') ?? ''));

        if ($driveBucket !== $signerBucket) {
            throw new \RuntimeException('FAIL-CLOSED: Bucket disk drive dan drive_signer tidak sinkron.');
        }

        if ($this->app->environment('production') && ($driveBucket === '' || $signerBucket === '')) {
            throw new \RuntimeException(
                'FAIL-CLOSED: DRIVE_BUCKET wajib dikonfigurasi di environment production (fallback bksda-drive dilarang).'
            );
        }

        if ($canonical === '' && $legacy !== '' && $this->app->bound('log')) {
            Log::warning('DEPRECATION: AWS_DRIVE_BUCKET bersifat legacy; migrasikan konfigurasi ke DRIVE_BUCKET.');
        }
    }
}
