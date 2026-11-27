<?php

namespace Tests\Support;

use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use RuntimeException;

final class SyntheticSpjExcelFixture
{
    public const DIPA_SHEETS = [
        'SPT Panduan',
        'Nominatif PD(wajib diisi n ttd)',
        'SPTB',
        'SPBy',
        'Rinba',
        'DP Ril',
        'spd',
        'BELAKANG',
    ];

    public const FOLU_SHEETS = [
        'SPT Panduan',
        'Rekap',
        'Daftar Isian',
        'SPB',
        'Rinba',
        'spd',
        'Kwitansi',
    ];

    /**
     * Build an isolated Laravel storage tree containing minimal valid SPJDIPA.xlsx and Folu.xlsx templates.
     */
    public static function createStorageRoot(): string
    {
        $base = rtrim(sys_get_temp_dir(), '\\/') . DIRECTORY_SEPARATOR . 'bksda_spj_test_' . bin2hex(random_bytes(8));

        foreach ([
            'app/templates',
            'app/private',
            'app/public',
            'framework/cache/data',
            'framework/views',
            'framework/sessions',
            'framework/testing',
            'logs',
        ] as $subdir) {
            $dir = $base . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $subdir);
            if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
                throw new RuntimeException("Failed to create synthetic storage directory: {$dir}");
            }
        }

        $templatesDir = $base . DIRECTORY_SEPARATOR . 'app' . DIRECTORY_SEPARATOR . 'templates';
        self::writeWorkbook($templatesDir . DIRECTORY_SEPARATOR . 'SPJDIPA.xlsx', self::DIPA_SHEETS);
        self::writeWorkbook($templatesDir . DIRECTORY_SEPARATOR . 'Folu.xlsx', self::FOLU_SHEETS);

        return $base;
    }

    /**
     * Safely delete a synthetic storage root strictly inside the system temp directory.
     */
    public static function cleanup(?string $path): void
    {
        if ($path === null || $path === '' || !is_dir($path)) {
            return;
        }

        $realTmp = realpath(sys_get_temp_dir());
        $realTarget = realpath($path);
        if ($realTmp === false || $realTarget === false) {
            return;
        }

        $prefix = rtrim($realTmp, '\\/') . DIRECTORY_SEPARATOR . 'bksda_spj_test_';
        if (!str_starts_with($realTarget, $prefix)) {
            throw new RuntimeException("Refusing to clean unexpected path outside temp fixture prefix: {$realTarget}");
        }

        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($realTarget, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );

        foreach ($items as $item) {
            $itemPath = $item->getPathname();
            if ($item->isDir() && !$item->isLink()) {
                @rmdir($itemPath);
            } else {
                @unlink($itemPath);
            }
        }

        @rmdir($realTarget);
    }

    /**
     * @param list<string> $sheetNames
     */
    private static function writeWorkbook(string $targetPath, array $sheetNames): void
    {
        $spreadsheet = new Spreadsheet();
        $spreadsheet->removeSheetByIndex(0);

        foreach ($sheetNames as $index => $name) {
            $sheet = $spreadsheet->createSheet($index);
            $sheet->setTitle($name);
        }

        $spreadsheet->setActiveSheetIndex(0);
        $writer = new Xlsx($spreadsheet);
        $writer->save($targetPath);
        $spreadsheet->disconnectWorksheets();
        unset($spreadsheet);
    }
}
