<?php

namespace App\Support\Archive;

use Illuminate\Support\Facades\Storage;
use Symfony\Component\Process\Process;

final class AssignmentDocumentValidator
{
    private const MAX_BYTES = 10 * 1024 * 1024;
    private const MAX_PDF_PAGES = 50;

    /** Return the SHA-256 of the exact snapshot the decoder accepted. */
    public static function validatedSha256(string $disk, string $path, string $extension): ?string
    {
        if ($path === '' || PHP_OS_FAMILY !== 'Linux') {
            return null;
        }

        $snapshot = tmpfile();
        if ($snapshot === false) {
            return null;
        }

        try {
            $input = Storage::disk($disk)->readStream($path);
            if (! is_resource($input)) {
                return null;
            }
            try {
                $size = stream_copy_to_stream($input, $snapshot, self::MAX_BYTES + 1);
            } finally {
                fclose($input);
            }
            if (! $size || $size > self::MAX_BYTES || ! fflush($snapshot)) {
                return null;
            }

            $file = stream_get_meta_data($snapshot)['uri'];
            $valid = match (strtolower($extension)) {
                'pdf' => self::validatePdf($snapshot, $file, $size),
                'jpg', 'jpeg' => self::validateImage($file, IMAGETYPE_JPEG),
                'png' => self::validateImage($file, IMAGETYPE_PNG),
                'webp' => self::validateImage($file, IMAGETYPE_WEBP),
                default => false,
            };

            return $valid ? (hash_file('sha256', $file) ?: null) : null;
        } catch (\Throwable) {
            return null;
        } finally {
            fclose($snapshot);
        }
    }

    private static function validatePdf($snapshot, string $file, int $size): bool
    {
        // The trailer check rejects truncated files which Poppler can sometimes repair.
        rewind($snapshot);
        if (! str_starts_with((string) fread($snapshot, 8), '%PDF-')) {
            return false;
        }
        fseek($snapshot, -min($size, 2048), SEEK_END);
        if (! preg_match('/(?:\r\n|\n|\r)startxref\s+([0-9]{1,10})\s+%%EOF[ \t\r\n]*\z/', stream_get_contents($snapshot), $trailer)
            || (int) $trailer[1] >= $size) {
            return false;
        }
        fseek($snapshot, (int) $trailer[1]);
        if (! preg_match('/\A(?:xref\s|[0-9]+\s+[0-9]+\s+obj\b)/', (string) fread($snapshot, 64))) {
            return false;
        }

        $info = self::runDecoder(['/usr/bin/pdfinfo', '-f', '1', '-l', (string) self::MAX_PDF_PAGES, '-box', $file], 3);
        if ($info === null || ! preg_match('/^Pages:\s+([0-9]+)$/m', $info, $pages)
            || (int) $pages[1] < 1 || (int) $pages[1] > self::MAX_PDF_PAGES
            || ! preg_match('/^Encrypted:\s+no$/m', $info)) {
            return false;
        }

        preg_match_all('/^Page(?:\s+\d+)? size:\s+([0-9.]+) x ([0-9.]+) pts\b/m', $info, $dimensions, PREG_SET_ORDER);
        if (count($dimensions) !== (int) $pages[1]) {
            return false;
        }
        foreach ($dimensions as [, $width, $height]) {
            if ((float) $width <= 0 || (float) $height <= 0 || (float) $width > 14400 || (float) $height > 14400) {
                return false;
            }
        }

        // Render every page to validate object streams and page content without retaining raster output.
        return self::runDecoder(['/usr/bin/pdftoppm', '-scale-to', '256', $file], 6, captureStdout: false, allowMissingBaseFont: true) !== null;
    }

    private static function validateImage(string $file, int $type): bool
    {
        $decoder = <<<'PHP'
            set_error_handler(static fn () => throw new RuntimeException('Image decoding failed.'));
            $type = (int) $argv[1];
            $file = $argv[2];
            [$width, $height, $detected] = getimagesize($file) ?: [0, 0, 0];
            if ($detected !== $type || min($width, $height) < 1 || max($width, $height) > 8192
                || $width * $height > 16000000) {
                exit(1);
            }
            $image = match ($type) {
                IMAGETYPE_JPEG => imagecreatefromjpeg($file),
                IMAGETYPE_PNG => imagecreatefrompng($file),
                IMAGETYPE_WEBP => imagecreatefromwebp($file),
            };
            exit($image !== false && imagesx($image) === $width && imagesy($image) === $height ? 0 : 1);
            PHP;

        return self::runDecoder([
            PHP_BINDIR.'/php', '-d', 'memory_limit=96M', '-d', 'gd.jpeg_ignore_warning=0',
            '-r', $decoder, '--', (string) $type, $file,
        ], 4, captureStdout: false) !== null;
    }

    private static function onlyMissingPdfBaseFonts(string $diagnostics): bool
    {
        // Alpine can render a valid PDF without installed substitutes for the PDF base fonts.
        $baseFonts = "Courier(?:-Bold|-Oblique|-BoldOblique)?|Helvetica(?:-Bold|-Oblique|-BoldOblique)?|Times-(?:Roman|Bold|Italic|BoldItalic)|Symbol|ZapfDingbats";
        foreach (explode("\n", rtrim($diagnostics, "\n")) as $line) {
            if (! preg_match("/\ASyntax Error: Couldn't find a font for '(?:{$baseFonts})'\z/", $line)) {
                return false;
            }
        }

        return true;
    }

    private static function runDecoder(
        array $command,
        int $timeout,
        bool $captureStdout = true,
        bool $allowMissingBaseFont = false,
    ): ?string
    {
        $stdout = $captureStdout ? tmpfile() : null;
        $stderr = tmpfile();
        if ($stderr === false || $stdout === false) {
            if (is_resource($stdout)) {
                fclose($stdout);
            }
            if (is_resource($stderr)) {
                fclose($stderr);
            }

            return null;
        }

        try {
            $stdoutPath = $stdout === null ? '/dev/null' : stream_get_meta_data($stdout)['uri'];
            $stderrPath = stream_get_meta_data($stderr)['uri'];
            $process = new Process([
                '/usr/bin/env', '-i', 'PATH=/usr/local/bin:/usr/bin:/bin', 'LANG=C',
                '/bin/sh', '-c',
                'ulimit -v 131072 && ulimit -t 4 && ulimit -f 128 || exit 1; out=$1; err=$2; shift 2; exec "$@" >"$out" 2>"$err"',
                'archive-decoder', $stdoutPath, $stderrPath, ...$command,
            ], sys_get_temp_dir(), timeout: $timeout);
            $process->disableOutput();

            if ($process->run() !== 0 || fstat($stderr)['size'] > 65536
                || ($stdout !== null && fstat($stdout)['size'] > 65536)) {
                return null;
            }

            $diagnostics = stream_get_contents($stderr, 65536, 0);
            if ($diagnostics !== '' && (! $allowMissingBaseFont || ! self::onlyMissingPdfBaseFonts($diagnostics))) {
                return null;
            }

            return $stdout === null ? '' : stream_get_contents($stdout, 65536, 0);
        } finally {
            if ($stdout !== null) {
                fclose($stdout);
            }
            fclose($stderr);
        }
    }
}
