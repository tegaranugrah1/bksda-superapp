<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Jadwal Pemeliharaan & Monitoring Infrastruktur (Fase 0B.5 & Fase 2.7)
$notInDrRecovery = static fn (): bool => ! \App\Support\Security\DrRecoveryGate::isLocked();

Illuminate\Support\Facades\Schedule::command('app:monitor-health')->everyFiveMinutes()->withoutOverlapping();
Illuminate\Support\Facades\Schedule::command('drive:cleanup-uploads')->hourly()->withoutOverlapping()->when($notInDrRecovery);
Illuminate\Support\Facades\Schedule::call([App\Support\Archive\PendingArchiveStagingService::class, 'retryPendingDeliveries'])
    ->name('drive:retry-archive-delivery')->everyFiveMinutes()->withoutOverlapping()->when($notInDrRecovery);
Illuminate\Support\Facades\Schedule::command('drive:purge-trash')->dailyAt('02:00')->withoutOverlapping()->when($notInDrRecovery);
Illuminate\Support\Facades\Schedule::command('employee:apply-lifecycle')->dailyAt('00:01')->withoutOverlapping()->when($notInDrRecovery);
Illuminate\Support\Facades\Schedule::command('bmn:notify-deadlines')->dailyAt('07:30')->withoutOverlapping()->when($notInDrRecovery);
