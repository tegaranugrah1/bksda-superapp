<?php

declare(strict_types=1);

namespace App\Support\Security;

use Carbon\CarbonImmutable;

/**
 * Kontrak eksplisit timestamp DR & audit keamanan:
 * - Kolom legacy `timestamp without time zone`: selalu menggunakan wall-clock APP_TIMEZONE (Asia/Makassar).
 * - Kolom `timestamp with time zone` (`timestamptz`): selalu mengirim offset UTC eksplisit (`+00:00`).
 * - Artefak JSON eksternal (manifest, cutoff, batch S3, watermark, sealed checkpoint, gate state): UTC ISO-8601.
 */
final class DrTimestamp
{
    public static function appTimezone(): string
    {
        $tz = (string) config('app.timezone', 'Asia/Makassar');

        return trim($tz) !== '' ? $tz : 'Asia/Makassar';
    }

    public static function parseToUtc(\DateTimeInterface|string|null $value = null): CarbonImmutable
    {
        if ($value === null) {
            return CarbonImmutable::now('UTC');
        }

        if ($value instanceof \DateTimeInterface) {
            return CarbonImmutable::instance($value)->utc();
        }

        $trimmed = trim($value);
        if ($trimmed === '') {
            throw new \InvalidArgumentException('Timestamp DR tidak boleh kosong.');
        }

        if (preg_match('/(?:Z|[+-]\d{2}:?\d{2})$/i', $trimmed) === 1) {
            return CarbonImmutable::parse($trimmed)->utc();
        }

        // Nilai naive dari kolom `timestamp without time zone` atau batch journal historis berada di APP_TIMEZONE.
        return CarbonImmutable::parse($trimmed, self::appTimezone())->utc();
    }

    public static function toAppWallClock(\DateTimeInterface|string|null $value = null, bool $withMicroseconds = true): string
    {
        $local = self::parseToUtc($value)->setTimezone(self::appTimezone());

        return $withMicroseconds
            ? $local->format('Y-m-d H:i:s.u')
            : $local->format('Y-m-d H:i:s');
    }

    public static function toPgTimestamptzUtc(\DateTimeInterface|string|null $value = null): string
    {
        return self::parseToUtc($value)->format('Y-m-d H:i:s.u+00:00');
    }

    public static function toUtcIso8601(\DateTimeInterface|string|null $value = null, bool $withMicroseconds = false): string
    {
        $utc = self::parseToUtc($value);

        return $withMicroseconds
            ? $utc->format('Y-m-d\TH:i:s.u\Z')
            : $utc->format('Y-m-d\TH:i:s\Z');
    }
}
