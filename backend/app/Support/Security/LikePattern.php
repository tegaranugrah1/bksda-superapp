<?php

namespace App\Support\Security;

use Illuminate\Support\Facades\DB;

final class LikePattern
{
    public static function operator(?string $connection = null): string
    {
        return DB::connection($connection)->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';
    }

    public static function contains(string $value, int $maxLength = 100): string
    {
        $trimmed = mb_substr(trim($value), 0, $maxLength);
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $trimmed);

        return "%{$escaped}%";
    }
}
