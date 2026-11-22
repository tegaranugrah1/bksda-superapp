<?php

namespace App\Support\Security;

final class SpreadsheetSanitizer
{
    private const FORMULA_PREFIX_RE = '/^(?:[\s\x00-\x1F]*[=+\-@]|[\t\r])/';

    /**
     * Neutralize spreadsheet formula injection in scalar cells (CWE-1236).
     */
    public static function cell(mixed $value, string $empty = '-'): string
    {
        if ($value === null || $value === '') {
            return $empty;
        }

        if ($value === '-') {
            return '-';
        }

        $str = (string) $value;

        return preg_match(self::FORMULA_PREFIX_RE, $str) === 1 ? "'{$str}" : $str;
    }

    /**
     * Neutralize spreadsheet formula prefixes across an entire export row.
     *
     * @param  array<int|string, mixed>  $row
     * @return array<int|string, mixed>
     */
    public static function row(array $row): array
    {
        return array_map(static function (mixed $val): mixed {
            if (is_string($val) && $val !== '-' && preg_match(self::FORMULA_PREFIX_RE, $val) === 1) {
                return "'{$val}";
            }

            return $val;
        }, $row);
    }
}
