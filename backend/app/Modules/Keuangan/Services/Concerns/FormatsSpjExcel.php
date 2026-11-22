<?php

namespace App\Modules\Keuangan\Services\Concerns;

use App\Support\Security\SpreadsheetSanitizer;

trait FormatsSpjExcel
{
    protected function sanitizeSpjPayload(array &$data): void
    {
        array_walk_recursive($data, static function (&$value): void {
            if (is_string($value) && $value !== '-') {
                $value = SpreadsheetSanitizer::cell($value, '');
            }
        });
    }

    protected function formatIndoDate(?string $date): string
    {
        if (! $date) {
            return '';
        }

        $time = strtotime($date);
        if (! $time) {
            return $date;
        }

        $months = [
            1 => 'Januari', 2 => 'Februari', 3 => 'Maret', 4 => 'April',
            5 => 'Mei', 6 => 'Juni', 7 => 'Juli', 8 => 'Agustus',
            9 => 'September', 10 => 'Oktober', 11 => 'November', 12 => 'Desember',
        ];

        $d = date('j', $time);
        $m = (int) date('n', $time);
        $y = date('Y', $time);

        return "{$d} {$months[$m]} {$y}";
    }

    protected function cleanNip(?string $nip, bool $quoteShortNumeric = false): string
    {
        if (! $nip) {
            return '';
        }

        $clean = preg_replace('/[^0-9]/', '', $nip);
        if (strlen($clean) === 18) {
            return substr($clean, 0, 8).' '.substr($clean, 8, 6).' '.substr($clean, 14, 1).' '.substr($clean, 15);
        }

        if ($clean !== '') {
            return $quoteShortNumeric ? "'{$clean}" : $clean;
        }

        return (string) $nip;
    }
}
