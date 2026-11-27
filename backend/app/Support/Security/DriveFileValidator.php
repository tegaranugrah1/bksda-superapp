<?php

namespace App\Support\Security;

use ZipArchive;

/**
 * Validasi ketat ekstensi, MIME aktual (finfo), magic bytes, dan struktur internal
 * dokumen/container/OLE/GIS untuk BKSDA Drive (CWE-434, CWE-611, CWE-22).
 */
final class DriveFileValidator
{
    public const BLOCKED_EXTS = [
        'html', 'htm', 'xhtml', 'svg', 'svgz', 'xml',
        'php', 'phtml', 'phar', 'exe', 'msi', 'bat', 'cmd',
        'ps1', 'vbs', 'sh', 'js', 'mjs', 'dll', 'scr', 'com', 'jar', 'apk', 'iso',
    ];

    /** Ekstensi yang membutuhkan pembacaan berkas lokal utuh (ZIP, OLE, XML/GIS, JSON, SQLite). */
    private const TEMP_FILE_EXTS = [
        'zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'kmz',
        'doc', 'xls', 'ppt',
        'kml', 'gpx', 'gml', 'geojson', 'json',
        'shp', 'shx', 'dbf', 'prj', 'cpg', 'gpkg',
    ];

    private const MAX_INSPECT_BYTES = 52428800; // 50 MiB cap for seekable container/GIS inspection
    public const MAX_JSON_INSPECT_BYTES = 10485760; // 10 MiB safe inspection cap under memory_limit=128M
    private const XML_MAX_DEPTH = 64;
    private const XML_MAX_NODES = 250_000;
    private const XML_MAX_ATTRS_PER_NODE = 128;
    private const XML_MAX_TEXT_SPAN_BYTES = 8388608; // 8 MiB single text/tag span cap tanpa LIBXML_PARSEHUGE
    private const XML_MAX_WALL_SECONDS = 5.0;
    private const JSON_MAX_DEPTH = 128;
    private const GEOJSON_MAX_DEPTH = 64;
    // ponytail: 10 MiB FeatureCollection valid (many_9_5mib.geojson ~103k Feature) memakai ~415k node & ~1.3M token via cursor O(depth); ceiling 1.5M node / 4M token / 5s cegah OOM di 128M.
    private const GEOJSON_MAX_NODES = 1_500_000;
    private const GEOJSON_MAX_TOKENS = 4_000_000;
    private const GEOJSON_MAX_KEYS_PER_OBJECT = 25_000;
    private const GEOJSON_MAX_WALL_SECONDS = 5.0;
    private const MAX_ZIP_ENTRIES = 2000;
    private const MAX_ZIP_UNCOMPRESSED = 268435456; // 256 MiB
    private const ZIP_DANGEROUS_INNER_EXTS = [
        'php', 'phtml', 'phar', 'exe', 'msi', 'bat', 'cmd',
        'ps1', 'vbs', 'sh', 'js', 'mjs', 'dll', 'scr', 'com',
        'html', 'htm', 'xhtml', 'svg', 'svgz',
    ];

    /**
     * Format pendukung UX (attribute `accept` UI, bukan security boundary).
     *
     * @return list<string>
     */
    public static function supportedExtensions(): array
    {
        return [
            'pdf', 'doc', 'docx', 'odt', 'txt', 'rtf',
            'xls', 'xlsx', 'ods', 'csv',
            'ppt', 'pptx', 'odp',
            'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff',
            'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac',
            'mp4', 'mov', 'avi', 'mkv', 'webm',
            'zip', 'rar', '7z',
            'kml', 'kmz', 'gpx', 'geojson', 'shp', 'shx', 'dbf', 'prj', 'cpg', 'gpkg', 'gml',
            'json',
        ];
    }

    public static function requiresTempFile(string $filename): bool
    {
        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));

        return in_array($ext, self::TEMP_FILE_EXTS, true);
    }

    public static function maxInspectBytesForExtension(string $filename): int
    {
        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));

        return in_array($ext, ['json', 'geojson'], true)
            ? self::MAX_JSON_INSPECT_BYTES
            : self::MAX_INSPECT_BYTES;
    }

    /**
     * @return array{valid:bool, canonical_mime:string, reason_code:string, is_dangerous:bool, message:string}
     */
    public static function validate(
        string $filename,
        string $headerBytes,
        string $detectedMime,
        int $actualSize,
        ?string $localTempPath = null
    ): array {
        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));
        $mime = strtolower(trim($detectedMime ?: 'application/octet-stream'));

        if ($ext === '' || in_array($ext, self::BLOCKED_EXTS, true)) {
            return self::fail(
                in_array($ext, self::BLOCKED_EXTS, true) ? 'blocked_extension' : 'missing_extension',
                in_array($ext, self::BLOCKED_EXTS, true)
            );
        }

        if (self::hasExecutableSignature($headerBytes)) {
            return self::fail('executable_signature', true);
        }

        if (self::hasActiveContentTags($headerBytes)) {
            return self::fail('active_content_tags', true);
        }

        if (! in_array($ext, self::supportedExtensions(), true)) {
            return self::fail('unsupported_extension', false);
        }

        return match ($ext) {
            'pdf' => self::validatePdf($headerBytes, $mime),
            'txt' => self::validateText($headerBytes, $mime, 'text/plain'),
            'csv' => self::validateText($headerBytes, $mime, 'text/csv', ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel']),
            'rtf' => self::validateRtf($headerBytes, $mime),
            'jpg', 'jpeg' => self::validateMagic($headerBytes, $mime, ['image/jpeg', 'image/jpg', 'image/pjpeg'], 'image/jpeg', fn (string $h): bool => str_starts_with($h, "\xFF\xD8\xFF")),
            'png' => self::validateMagic($headerBytes, $mime, ['image/png'], 'image/png', fn (string $h): bool => str_starts_with($h, "\x89PNG\r\n\x1A\n")),
            'webp' => self::validateMagic($headerBytes, $mime, ['image/webp'], 'image/webp', fn (string $h): bool => substr($h, 0, 4) === 'RIFF' && substr($h, 8, 4) === 'WEBP'),
            'gif' => self::validateMagic($headerBytes, $mime, ['image/gif'], 'image/gif', fn (string $h): bool => str_starts_with($h, 'GIF87a') || str_starts_with($h, 'GIF89a')),
            'bmp' => self::validateBmp($headerBytes, $mime, $actualSize),
            'tif', 'tiff' => self::validateMagic($headerBytes, $mime, ['image/tiff', 'image/x-tiff'], 'image/tiff', fn (string $h): bool => str_starts_with($h, "II*\0") || str_starts_with($h, "MM\0*")),
            'mp3' => self::validateMp3($headerBytes, $mime),
            'wav' => self::validateMagic($headerBytes, $mime, ['audio/wav', 'audio/x-wav', 'audio/vnd.wave', 'audio/wave'], 'audio/wav', fn (string $h): bool => substr($h, 0, 4) === 'RIFF' && substr($h, 8, 4) === 'WAVE'),
            'm4a' => self::validateMagic($headerBytes, $mime, ['audio/mp4', 'audio/x-m4a', 'video/mp4', 'application/mp4'], 'audio/mp4', fn (string $h): bool => substr($h, 4, 4) === 'ftyp'),
            'aac' => self::validateAac($headerBytes, $mime),
            'ogg' => self::validateOgg($headerBytes, $mime),
            'flac' => self::validateMagic($headerBytes, $mime, ['audio/flac', 'audio/x-flac'], 'audio/flac', fn (string $h): bool => str_starts_with($h, 'fLaC')),
            'mp4' => self::validateMagic($headerBytes, $mime, ['video/mp4', 'application/mp4'], 'video/mp4', fn (string $h): bool => substr($h, 4, 4) === 'ftyp' && substr($h, 8, 4) !== 'qt  '),
            'mov' => self::validateMagic($headerBytes, $mime, ['video/quicktime', 'video/mp4'], 'video/quicktime', fn (string $h): bool => in_array(substr($h, 4, 4), ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'], true)),
            'avi' => self::validateMagic($headerBytes, $mime, ['video/x-msvideo', 'video/avi', 'video/msvideo'], 'video/x-msvideo', fn (string $h): bool => substr($h, 0, 4) === 'RIFF' && substr($h, 8, 4) === 'AVI '),
            'mkv' => self::validateEbml($headerBytes, $mime, ['video/x-matroska', 'application/octet-stream'], 'video/x-matroska', 'matroska'),
            'webm' => self::validateEbml($headerBytes, $mime, ['video/webm', 'audio/webm', 'video/x-matroska', 'application/octet-stream'], 'video/webm', 'webm'),
            'rar' => self::validateMagic($headerBytes, $mime, ['application/vnd.rar', 'application/x-rar-compressed', 'application/x-rar'], 'application/vnd.rar', fn (string $h): bool => str_starts_with($h, "Rar!\x1A\x07")),
            '7z' => self::validateMagic($headerBytes, $mime, ['application/x-7z-compressed'], 'application/x-7z-compressed', fn (string $h): bool => str_starts_with($h, "7z\xBC\xAF\x27\x1C")),
            'zip' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/zip', [], null),
            'docx' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['[Content_Types].xml', 'word/document.xml'], null),
            'xlsx' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['[Content_Types].xml', 'xl/workbook.xml'], null),
            'pptx' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ['[Content_Types].xml', 'ppt/presentation.xml'], null),
            'odt' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.oasis.opendocument.text', ['mimetype', 'content.xml'], 'application/vnd.oasis.opendocument.text'),
            'ods' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.oasis.opendocument.spreadsheet', ['mimetype', 'content.xml'], 'application/vnd.oasis.opendocument.spreadsheet'),
            'odp' => self::validateZipPackage($localTempPath, $headerBytes, $mime, $actualSize, 'application/vnd.oasis.opendocument.presentation', ['mimetype', 'content.xml'], 'application/vnd.oasis.opendocument.presentation'),
            'kmz' => self::validateKmz($localTempPath, $headerBytes, $mime, $actualSize),
            'doc' => self::validateOleOffice($localTempPath, $headerBytes, $mime, 'application/msword', ['WordDocument']),
            'xls' => self::validateOleOffice($localTempPath, $headerBytes, $mime, 'application/vnd.ms-excel', ['Workbook', 'Book']),
            'ppt' => self::validateOleOffice($localTempPath, $headerBytes, $mime, 'application/vnd.ms-powerpoint', ['PowerPoint Document']),
            'kml' => self::validateXmlGis($localTempPath, $headerBytes, $mime, $actualSize, 'kml', 'application/vnd.google-earth.kml+xml'),
            'gpx' => self::validateXmlGis($localTempPath, $headerBytes, $mime, $actualSize, 'gpx', 'application/gpx+xml'),
            'gml' => self::validateXmlGis($localTempPath, $headerBytes, $mime, $actualSize, 'gml', 'application/gml+xml'),
            'json' => self::validateJsonFile($localTempPath, $headerBytes, $mime, $actualSize, false),
            'geojson' => self::validateJsonFile($localTempPath, $headerBytes, $mime, $actualSize, true),
            'shp', 'shx' => self::validateShapefile($localTempPath, $headerBytes, $mime, $actualSize),
            'dbf' => self::validateDbf($localTempPath, $headerBytes, $mime, $actualSize),
            'prj' => self::validatePrj($localTempPath, $headerBytes, $mime),
            'cpg' => self::validateCpg($localTempPath, $headerBytes, $mime, $actualSize),
            'gpkg' => self::validateGeoPackage($localTempPath, $headerBytes, $mime),
            default => self::fail('unsupported_extension', false),
        };
    }

    private static function ok(string $canonicalMime): array
    {
        return [
            'valid' => true,
            'canonical_mime' => $canonicalMime,
            'reason_code' => 'ok',
            'is_dangerous' => false,
            'message' => 'OK',
        ];
    }

    private static function fail(string $reasonCode, bool $isDangerous, ?string $customMessage = null): array
    {
        return [
            'valid' => false,
            'canonical_mime' => 'application/octet-stream',
            'reason_code' => $reasonCode,
            'is_dangerous' => $isDangerous,
            'message' => $customMessage ?: ($isDangerous
                ? 'Berkas mengandung tipe konten berbahaya dan ditolak sistem.'
                : 'Berkas ditolak karena format, tipe MIME, atau struktur isi tidak sesuai dengan ekstensi yang diizinkan.'),
        ];
    }

    private static function hasExecutableSignature(string $bytes): bool
    {
        if (str_starts_with($bytes, "\x7FELF")) {
            return true;
        }
        $prefix4 = substr($bytes, 0, 4);
        if (in_array($prefix4, ["\xFE\xED\xFA\xCE", "\xFE\xED\xFA\xCF", "\xCE\xFA\xED\xFE", "\xCF\xFA\xED\xFE", "\xCA\xFE\xBA\xBE"], true)) {
            return true;
        }
        if (preg_match('/^#!\s*\//', $bytes) === 1) {
            return true;
        }
        if (str_starts_with($bytes, 'MZ')) {
            if (strlen($bytes) >= 64) {
                $peOffset = unpack('V', substr($bytes, 60, 4))[1] ?? 0;
                if ($peOffset >= 64 && $peOffset <= strlen($bytes) - 4 && substr($bytes, $peOffset, 4) === "PE\0\0") {
                    return true;
                }
            }
            if (preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', substr($bytes, 0, 256)) === 1) {
                return true;
            }
        }

        return false;
    }

    private static function hasActiveContentTags(string $bytes): bool
    {
        return preg_match('/<(?:!doctype\s+html|html|script|svg|foreignobject|\?php)\b/i', $bytes) === 1;
    }

    private static function validateMagic(
        string $headerBytes,
        string $mime,
        array $allowedMimes,
        string $canonicalMime,
        callable $signatureCheck
    ): array {
        if (! in_array($mime, $allowedMimes, true) || ! $signatureCheck($headerBytes)) {
            return self::fail('mime_or_magic_mismatch', false);
        }

        return self::ok($canonicalMime);
    }

    private static function validatePdf(string $headerBytes, string $mime): array
    {
        if (! in_array($mime, ['application/pdf', 'application/x-pdf'], true)) {
            return self::fail('pdf_mime_mismatch', false);
        }
        if (preg_match('/^\s*%PDF-1\.[0-7]/', $headerBytes) !== 1 && preg_match('/^\s*%PDF-2\.[0-9]/', $headerBytes) !== 1) {
            return self::fail('pdf_magic_mismatch', false);
        }

        return self::ok('application/pdf');
    }

    private static function validateText(
        string $headerBytes,
        string $mime,
        string $canonicalMime,
        array $allowedMimes = ['text/plain', 'text/csv', 'application/csv', 'application/json', 'inode/x-empty', 'application/x-empty']
    ): array {
        if (! in_array($mime, $allowedMimes, true) || str_contains($headerBytes, "\0")) {
            return self::fail('text_mime_or_binary_mismatch', false);
        }

        return self::ok($canonicalMime);
    }

    private static function validateRtf(string $headerBytes, string $mime): array
    {
        if (! in_array($mime, ['text/rtf', 'application/rtf'], true) || ! str_starts_with(ltrim($headerBytes), '{\rtf')) {
            return self::fail('rtf_mismatch', false);
        }

        return self::ok('application/rtf');
    }

    private static function validateBmp(string $headerBytes, string $mime, int $actualSize): array
    {
        if ($actualSize < 26 || ! str_starts_with($headerBytes, 'BM')) {
            return self::fail('bmp_magic_mismatch', false);
        }
        $dibSize = strlen($headerBytes) >= 18 ? (unpack('V', substr($headerBytes, 14, 4))[1] ?? 0) : 0;
        $validDib = in_array($dibSize, [12, 40, 52, 56, 64, 108, 124], true);
        if (! $validDib || ! in_array($mime, ['image/bmp', 'image/x-bmp', 'image/x-ms-bmp', 'application/octet-stream'], true)) {
            return self::fail('bmp_mime_or_dib_mismatch', false);
        }

        return self::ok('image/bmp');
    }

    private static function validateMp3(string $headerBytes, string $mime): array
    {
        if (in_array($mime, ['audio/mpeg', 'audio/mp3'], true) && (str_starts_with($headerBytes, 'ID3') || self::hasMpegSync($headerBytes))) {
            return self::ok('audio/mpeg');
        }
        if ($mime === 'application/octet-stream' && str_starts_with($headerBytes, 'ID3') && strlen($headerBytes) >= 10) {
            $ver = ord($headerBytes[3]);
            $s0 = ord($headerBytes[6]);
            $s1 = ord($headerBytes[7]);
            $s2 = ord($headerBytes[8]);
            $s3 = ord($headerBytes[9]);
            if ($ver <= 4 && ($s0 | $s1 | $s2 | $s3) < 0x80) {
                $tagSize = (($s0 & 0x7F) << 21) | (($s1 & 0x7F) << 14) | (($s2 & 0x7F) << 7) | ($s3 & 0x7F);
                $frameOff = 10 + $tagSize;
                if ($frameOff + 2 <= strlen($headerBytes) && self::hasMpegSync(substr($headerBytes, $frameOff))) {
                    return self::ok('audio/mpeg');
                }
            }
        }

        return self::fail('mp3_mismatch', false);
    }

    private static function hasMpegSync(string $bytes): bool
    {
        return strlen($bytes) >= 2 && ord($bytes[0]) === 0xFF && (ord($bytes[1]) & 0xE0) === 0xE0;
    }

    private static function validateAac(string $headerBytes, string $mime): array
    {
        if (! in_array($mime, ['audio/aac', 'audio/x-hx-aac-adts', 'audio/adts', 'audio/mp4', 'audio/x-m4a'], true)) {
            return self::fail('aac_mime_mismatch', false);
        }
        $isAdts = strlen($headerBytes) >= 2 && ord($headerBytes[0]) === 0xFF && (ord($headerBytes[1]) & 0xF0) === 0xF0;
        if (! $isAdts && ! str_starts_with($headerBytes, 'ADIF') && substr($headerBytes, 4, 4) !== 'ftyp') {
            return self::fail('aac_magic_mismatch', false);
        }

        return self::ok('audio/aac');
    }

    private static function validateOgg(string $headerBytes, string $mime): array
    {
        if (! str_starts_with($headerBytes, 'OggS')) {
            return self::fail('ogg_magic_mismatch', false);
        }
        if (in_array($mime, ['audio/ogg', 'application/ogg', 'video/ogg'], true)) {
            return self::ok('audio/ogg');
        }
        if ($mime === 'application/octet-stream' && preg_match('/(?:vorbis|OpusHead|Speex|fishead|theora)/', substr($headerBytes, 0, 256)) === 1) {
            return self::ok('audio/ogg');
        }

        return self::fail('ogg_mime_mismatch', false);
    }

    private static function validateEbml(
        string $headerBytes,
        string $mime,
        array $allowedMimes,
        string $canonicalMime,
        string $docType
    ): array {
        if (! str_starts_with($headerBytes, "\x1A\x45\xDF\xA3") || ! in_array($mime, $allowedMimes, true)) {
            return self::fail('ebml_mime_or_magic_mismatch', false);
        }
        if (! str_contains(strtolower(substr($headerBytes, 0, 128)), $docType)) {
            return self::fail('ebml_doctype_mismatch', false);
        }

        return self::ok($canonicalMime);
    }

    /**
     * @param  list<string>  $requiredEntries
     */
    private static function validateZipPackage(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize,
        string $canonicalMime,
        array $requiredEntries,
        ?string $expectedOdfMimetype
    ): array {
        $allowedMimes = [
            'application/zip',
            'application/x-zip-compressed',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/vnd.oasis.opendocument.text',
            'application/vnd.oasis.opendocument.spreadsheet',
            'application/vnd.oasis.opendocument.presentation',
            'application/vnd.google-earth.kmz',
        ];
        if (! str_starts_with($headerBytes, "PK\x03\x04") || ! in_array($mime, $allowedMimes, true)) {
            return self::fail('zip_mime_or_magic_mismatch', false);
        }
        if ($localTempPath === null || ! is_file($localTempPath)) {
            return self::fail('zip_temp_missing', false);
        }

        $zip = new ZipArchive();
        if ($zip->open($localTempPath, ZipArchive::CHECKCONS) !== true) {
            return self::fail('zip_corrupt_or_invalid', false);
        }

        try {
            $numFiles = $zip->numFiles;
            if ($numFiles <= 0 || $numFiles > self::MAX_ZIP_ENTRIES) {
                return self::fail('zip_entry_limit_exceeded', false);
            }

            $entryNames = [];
            $totalUncompressed = 0;

            for ($i = 0; $i < $numFiles; $i++) {
                $stat = $zip->statIndex($i);
                if (! is_array($stat) || ! isset($stat['name'])) {
                    return self::fail('zip_corrupt_entry', false);
                }
                $entryName = (string) $stat['name'];
                if (self::isUnsafeArchivePath($entryName)) {
                    return self::fail('zip_path_traversal', true);
                }

                $uncomp = (int) ($stat['size'] ?? 0);
                $totalUncompressed += max(0, $uncomp);
                if ($totalUncompressed > self::MAX_ZIP_UNCOMPRESSED) {
                    return self::fail('zip_bomb_size_limit', true);
                }
                if ($actualSize > 1024 && $totalUncompressed > ($actualSize * 100)) {
                    return self::fail('zip_bomb_ratio_limit', true);
                }

                $normName = ltrim(str_replace('\\', '/', $entryName), '/');
                $entryExt = strtolower(pathinfo($normName, PATHINFO_EXTENSION));
                if (($requiredEntries !== [] || $expectedOdfMimetype !== null) && in_array($entryExt, self::ZIP_DANGEROUS_INNER_EXTS, true)) {
                    return self::fail('zip_dangerous_inner_entry', true);
                }

                $entryNames[strtolower($normName)] = $entryName;
            }

            foreach ($requiredEntries as $req) {
                if (! isset($entryNames[strtolower($req)])) {
                    return self::fail('zip_missing_required_structure', false);
                }
            }

            if ($expectedOdfMimetype !== null) {
                $mimeEntry = $zip->getFromName($entryNames['mimetype'] ?? 'mimetype', 256);
                if ($mimeEntry === false || trim($mimeEntry) !== $expectedOdfMimetype) {
                    return self::fail('odf_mimetype_mismatch', false);
                }
            }
        } finally {
            $zip->close();
        }

        return self::ok($canonicalMime);
    }

    private static function validateKmz(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize
    ): array {
        $baseCheck = self::validateZipPackage(
            $localTempPath,
            $headerBytes,
            $mime,
            $actualSize,
            'application/vnd.google-earth.kmz',
            [],
            null
        );
        if (! $baseCheck['valid']) {
            return $baseCheck;
        }

        $zip = new ZipArchive();
        if ($localTempPath === null || $zip->open($localTempPath, ZipArchive::CHECKCONS) !== true) {
            return self::fail('kmz_corrupt', false);
        }

        try {
            if ($zip->numFiles > 500) {
                return self::fail('kmz_entry_limit', false);
            }
            $foundValidKml = false;
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string) $zip->getNameIndex($i);
                $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
                if (in_array($ext, self::ZIP_DANGEROUS_INNER_EXTS, true)) {
                    return self::fail('kmz_dangerous_entry', true);
                }
                if ($ext === 'kml' && ! $foundValidKml) {
                    $kmlBytes = $zip->getFromIndex($i, 10485760);
                    if (is_string($kmlBytes) && self::validateXmlStringStreaming($kmlBytes, 'kml')) {
                        $foundValidKml = true;
                    } else {
                        return self::fail('kmz_invalid_kml_entry', true);
                    }
                }
            }

            return $foundValidKml
                ? self::ok('application/vnd.google-earth.kmz')
                : self::fail('kmz_missing_kml', false);
        } finally {
            $zip->close();
        }
    }

    private static function isUnsafeArchivePath(string $entryName): bool
    {
        if ($entryName === '' || str_contains($entryName, "\0")) {
            return true;
        }
        $norm = str_replace('\\', '/', $entryName);
        if (str_starts_with($norm, '/') || preg_match('/^[A-Za-z]:/', $norm) === 1) {
            return true;
        }

        return preg_match('/(?:^|\/)\.\.(?:$|\/)/', $norm) === 1;
    }

    /**
     * @param  list<string>  $expectedStreams
     */
    private static function validateOleOffice(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        string $canonicalMime,
        array $expectedStreams
    ): array {
        $allowedMimes = [
            'application/msword',
            'application/vnd.ms-excel',
            'application/vnd.ms-powerpoint',
            'application/cdfv2',
            'application/x-ole-storage',
        ];
        if (! str_starts_with($headerBytes, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1") || ! in_array($mime, $allowedMimes, true)) {
            return self::fail('ole_mime_or_magic_mismatch', false);
        }
        $size = ($localTempPath !== null && is_file($localTempPath)) ? @filesize($localTempPath) : false;
        if ($size === false || $size > self::MAX_INSPECT_BYTES) {
            return self::fail('ole_temp_missing_or_too_large', false);
        }
        if ($size < 512) {
            return self::fail('ole_unreadable', false);
        }

        $targets = [];
        foreach ($expectedStreams as $streamName) {
            $utf16 = mb_convert_encoding($streamName, 'UTF-16LE', 'UTF-8');
            if (is_string($utf16) && $utf16 !== '') {
                $targets[] = $utf16;
            }
        }

        // Legacy Office OLE containers store UTF-16LE directory entry names; stream with boundary overlap.
        $handle = @fopen((string) $localTempPath, 'rb');
        if (! is_resource($handle)) {
            return self::fail('ole_unreadable', false);
        }
        try {
            $tail = '';
            while (! feof($handle)) {
                $chunk = fread($handle, 65536);
                if ($chunk === false || $chunk === '') {
                    break;
                }
                $window = $tail . $chunk;
                foreach ($targets as $target) {
                    if (str_contains($window, $target)) {
                        return self::ok($canonicalMime);
                    }
                }
                $tail = strlen($window) > 128 ? substr($window, -128) : $window;
            }
        } finally {
            fclose($handle);
        }

        return self::fail('ole_stream_signature_mismatch', false);
    }

    private static function validateXmlGis(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize,
        string $kind,
        string $canonicalMime
    ): array {
        $allowedMimes = [
            'text/xml', 'application/xml', 'text/plain',
            'application/vnd.google-earth.kml+xml', 'application/gpx+xml', 'application/gml+xml',
        ];
        if (! in_array($mime, $allowedMimes, true)) {
            return self::fail('gis_xml_mime_mismatch', false);
        }
        if ($actualSize <= 0 || $actualSize > self::MAX_INSPECT_BYTES) {
            return self::fail('gis_xml_too_large', false);
        }
        if (str_contains($headerBytes, "\0")) {
            return self::fail('gis_xml_unreadable', false);
        }

        if ($localTempPath !== null && is_file($localTempPath)) {
            $diskSize = @filesize($localTempPath);
            if ($diskSize === false || $diskSize > self::MAX_INSPECT_BYTES) {
                return self::fail('gis_xml_too_large', false);
            }

            $danger = self::scanFileForDangerousXml($localTempPath);
            if ($danger !== null) {
                return self::fail($danger, $danger === 'gis_xml_dangerous_construct');
            }

            return self::validateXmlFileStreaming($localTempPath, $kind)
                ? self::ok($canonicalMime)
                : self::fail('gis_xml_schema_mismatch', false);
        }

        if ($actualSize > strlen($headerBytes)) {
            return self::fail('gis_xml_unreadable', false);
        }
        if (preg_match('/<!\s*(?:doctype|entity)\b/i', $headerBytes) === 1 || self::hasDangerousMarkup($headerBytes)) {
            return self::fail('gis_xml_dangerous_construct', true);
        }

        return self::validateXmlStringStreaming($headerBytes, $kind)
            ? self::ok($canonicalMime)
            : self::fail('gis_xml_schema_mismatch', false);
    }

    private static function scanFileForDangerousXml(string $path): ?string
    {
        $handle = @fopen($path, 'rb');
        if (! is_resource($handle)) {
            return 'gis_xml_unreadable';
        }
        try {
            $tail = '';
            while (! feof($handle)) {
                $chunk = fread($handle, 65536);
                if ($chunk === false || $chunk === '') {
                    break;
                }
                if (str_contains($chunk, "\0")) {
                    return 'gis_xml_unreadable';
                }
                $window = $tail . $chunk;
                if (preg_match('/<!\s*(?:doctype|entity)\b/i', $window) === 1 || self::hasDangerousMarkup($window)) {
                    return 'gis_xml_dangerous_construct';
                }
                $tail = strlen($window) > 512 ? substr($window, -512) : $window;
            }
        } finally {
            fclose($handle);
        }

        return null;
    }

    private static function validateXmlFileStreaming(string $path, string $kind): bool
    {
        if (! class_exists(\XMLReader::class) || self::exceedsXmlFileTextSpanLimit($path, self::XML_MAX_TEXT_SPAN_BYTES)) {
            return false;
        }
        $prev = libxml_use_internal_errors(true);
        libxml_clear_errors();
        $reader = null;
        try {
            // DOCTYPE & ENTITY ditolak di scanFileForDangerousXml(), sedangkan node teks tunggal dibatasi <= 8 MiB tanpa LIBXML_PARSEHUGE.
            $reader = \XMLReader::open($path, null, LIBXML_NONET | LIBXML_NOCDATA | LIBXML_COMPACT);
            if (! $reader instanceof \XMLReader) {
                return false;
            }

            return self::consumeXmlReaderRoot($reader, $kind);
        } finally {
            if ($reader instanceof \XMLReader) {
                @$reader->close();
            }
            libxml_clear_errors();
            libxml_use_internal_errors($prev);
        }
    }

    private static function validateXmlStringStreaming(string $xml, string $kind): bool
    {
        if (
            ! class_exists(\XMLReader::class)
            || self::exceedsXmlStringTextSpanLimit($xml, self::XML_MAX_TEXT_SPAN_BYTES)
            || preg_match('/<!\s*(?:doctype|entity)\b/i', $xml) === 1
            || self::hasDangerousMarkup($xml)
        ) {
            return false;
        }
        $prev = libxml_use_internal_errors(true);
        libxml_clear_errors();
        $reader = null;
        try {
            $reader = \XMLReader::XML($xml, null, LIBXML_NONET | LIBXML_NOCDATA | LIBXML_COMPACT);
            if (! $reader instanceof \XMLReader) {
                return false;
            }

            return self::consumeXmlReaderRoot($reader, $kind);
        } finally {
            if ($reader instanceof \XMLReader) {
                @$reader->close();
            }
            libxml_clear_errors();
            libxml_use_internal_errors($prev);
        }
    }

    private static function exceedsXmlFileTextSpanLimit(string $path, int $maxBytes): bool
    {
        $fh = @fopen($path, 'rb');
        if (! is_resource($fh)) {
            return true;
        }

        $inTag = false;
        $span = 0;
        try {
            while (! feof($fh)) {
                $chunk = fread($fh, 65536);
                if ($chunk === false || $chunk === '') {
                    break;
                }
                if (self::scanXmlSpanChunk($chunk, $inTag, $span, $maxBytes)) {
                    return true;
                }
            }
        } finally {
            fclose($fh);
        }

        return false;
    }

    private static function exceedsXmlStringTextSpanLimit(string $xml, int $maxBytes): bool
    {
        $inTag = false;
        $span = 0;

        return self::scanXmlSpanChunk($xml, $inTag, $span, $maxBytes);
    }

    private static function scanXmlSpanChunk(string $chunk, bool &$inTag, int &$span, int $maxBytes): bool
    {
        $len = strlen($chunk);
        $offset = 0;
        while ($offset < $len) {
            $delim = $inTag ? '>' : '<';
            $pos = strpos($chunk, $delim, $offset);
            if ($pos === false) {
                $span += ($len - $offset);
                return $span > $maxBytes;
            }
            $span += ($pos - $offset);
            if ($span > $maxBytes) {
                return true;
            }
            $span = 0;
            $inTag = ! $inTag;
            $offset = $pos + 1;
        }

        return false;
    }

    private static function consumeXmlReaderRoot(\XMLReader $reader, string $kind): bool
    {
        $root = '';
        $ns = '';
        $nodes = 0;
        $startedAt = microtime(true);

        while (@$reader->read()) {
            $nodes++;
            if (
                $nodes > self::XML_MAX_NODES
                || $reader->depth > self::XML_MAX_DEPTH
                || (($nodes & 1023) === 0 && (microtime(true) - $startedAt) > self::XML_MAX_WALL_SECONDS)
            ) {
                return false;
            }
            if ($reader->nodeType === \XMLReader::DOC_TYPE || $reader->nodeType === \XMLReader::ENTITY_REF) {
                return false;
            }
            if ($reader->nodeType === \XMLReader::ELEMENT) {
                if ($reader->attributeCount > self::XML_MAX_ATTRS_PER_NODE) {
                    return false;
                }
                if ($root === '') {
                    $root = strtolower((string) $reader->localName);
                    $ns = strtolower((string) ($reader->namespaceURI ?? ''));
                }
            }
        }
        if (libxml_get_errors() !== [] || $root === '') {
            return false;
        }

        return match ($kind) {
            'kml' => $root === 'kml',
            'gpx' => $root === 'gpx',
            'gml' => str_contains($ns, 'opengis.net/gml') || in_array($root, [
                'featurecollection', 'dictionary', 'coverage', 'topology', 'geometrycollection', 'abstractfeature',
            ], true),
            default => false,
        };
    }

    private static function hasDangerousMarkup(string $text): bool
    {
        return self::hasActiveContentTags($text)
            || preg_match('/\b(?:javascript:|on(?:load|error|click|mouseover)\s*=)/i', $text) === 1;
    }

    private static function validateJsonFile(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize,
        bool $requireGeoJson
    ): array {
        $allowedMimes = ['application/json', 'application/geo+json', 'text/plain'];
        if (! in_array($mime, $allowedMimes, true) || str_contains($headerBytes, "\0")) {
            return self::fail('json_mime_mismatch', false);
        }
        if ($actualSize <= 0 || $actualSize > self::MAX_JSON_INSPECT_BYTES) {
            return self::fail('json_inspect_limit_exceeded', false, 'Ukuran berkas JSON/GeoJSON melebihi batas inspeksi aman 10 MiB.');
        }

        $content = null;
        if ($localTempPath !== null && is_file($localTempPath)) {
            $diskSize = @filesize($localTempPath);
            if ($diskSize === false || $diskSize > self::MAX_JSON_INSPECT_BYTES) {
                return self::fail('json_inspect_limit_exceeded', false, 'Ukuran berkas JSON/GeoJSON melebihi batas inspeksi aman 10 MiB.');
            }
            $content = self::readBoundedBytes($localTempPath, self::MAX_JSON_INSPECT_BYTES);
        } elseif ($actualSize <= strlen($headerBytes)) {
            $content = $headerBytes;
        }

        if (! is_string($content) || $content === '' || str_contains($content, "\0")) {
            return self::fail('json_unreadable', false);
        }

        $depthCap = $requireGeoJson ? self::GEOJSON_MAX_DEPTH : self::JSON_MAX_DEPTH;
        if (! json_validate($content, $depthCap)) {
            return self::fail(
                json_last_error() === JSON_ERROR_DEPTH ? 'json_max_depth_exceeded' : 'json_invalid_syntax',
                false
            );
        }

        $cursorState = [
            'len' => strlen($content),
            'pos' => 0,
            'nodes' => 0,
            'tokens' => 0,
            'started_at' => microtime(true),
            'error' => null,
        ];

        $valid = $requireGeoJson
            ? self::validateGeoJsonDocumentCursor($content, $cursorState)
            : self::validateJsonDuplicatesAndBudget($content, $cursorState);

        if (! $valid) {
            $code = is_string($cursorState['error'])
                ? $cursorState['error']
                : ($requireGeoJson ? 'geojson_invalid_structure' : 'json_invalid_syntax');

            return self::fail($code, false);
        }

        return self::ok($requireGeoJson ? 'application/geo+json' : 'application/json');
    }

    /**
     * Validasi struktur GeoJSON secara linear di tempat (tanpa membangun array PHP penuh di memori)
     * serta menolak duplikat key maupun kompleksitas ekstrem di bawah memory_limit = 128M.
     *
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function validateGeoJsonDocumentCursor(string $json, array &$state): bool
    {
        self::skipJsonWhitespace($json, $state['pos'], $state['len']);
        if ($state['pos'] >= $state['len'] || $json[$state['pos']] !== '{') {
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        return self::parseGeoJsonObjectNode($json, $state, 1, 'root');
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function validateJsonDuplicatesAndBudget(string $json, array &$state): bool
    {
        self::skipJsonWhitespace($json, $state['pos'], $state['len']);
        if (! self::walkGenericJsonValue($json, $state, 1, 'json')) {
            if ($state['error'] === null) {
                $state['error'] = 'json_invalid_syntax';
            }
            return false;
        }

        return true;
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function parseGeoJsonObjectNode(string $json, array &$state, int $depth, string $expectedRole): bool
    {
        $len = $state['len'];
        $pos = &$state['pos'];
        self::skipJsonWhitespace($json, $pos, $len);

        if ($depth > self::GEOJSON_MAX_DEPTH) {
            $state['error'] = 'json_max_depth_exceeded';
            return false;
        }
        if ($pos >= $len || $json[$pos] !== '{') {
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }
        if (! self::advanceJsonBudget($state, 1, 1, true)) {
            return false;
        }

        $pos++; // '{'
        self::skipJsonWhitespace($json, $pos, $len);

        $seenKeys = [];
        $keyCount = 0;
        $typeVal = null;
        $hasFeatures = false;
        $featuresOk = false;
        $hasGeometry = false;
        $geometryOk = false;
        $hasGeometries = false;
        $geometriesOk = false;
        $hasCoordinates = false;
        $coordShape = null;

        if ($pos < $len && $json[$pos] === '}') {
            $pos++;
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        while ($pos < $len) {
            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos >= $len || $json[$pos] !== '"') {
                $state['error'] = 'geojson_invalid_structure';
                return false;
            }
            $key = self::readJsonStringScalar($json, $pos, $len);
            if (! is_string($key)) {
                $state['error'] = 'geojson_invalid_structure';
                return false;
            }
            $keyCount++;
            if ($keyCount > self::GEOJSON_MAX_KEYS_PER_OBJECT || ! self::advanceJsonBudget($state, 0, 1, true)) {
                $state['error'] ??= 'geojson_complexity_exceeded';
                return false;
            }
            if (isset($seenKeys[$key])) {
                $state['error'] = 'geojson_duplicate_key';
                return false;
            }
            $seenKeys[$key] = true;

            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos >= $len || $json[$pos] !== ':') {
                $state['error'] = 'geojson_invalid_structure';
                return false;
            }
            $pos++;
            self::skipJsonWhitespace($json, $pos, $len);

            if ($key === 'type') {
                if ($pos >= $len || $json[$pos] !== '"') {
                    $state['error'] = 'geojson_invalid_structure';
                    return false;
                }
                $typeVal = self::readJsonStringScalar($json, $pos, $len);
                if (! is_string($typeVal) || ! self::advanceJsonBudget($state, 0, 1, true)) {
                    $state['error'] ??= 'geojson_invalid_structure';
                    return false;
                }
            } elseif ($key === 'features') {
                $hasFeatures = true;
                $featuresOk = self::parseGeoJsonObjectArray($json, $state, $depth + 1, 'feature');
                if (! $featuresOk) {
                    return false;
                }
            } elseif ($key === 'geometries') {
                $hasGeometries = true;
                $geometriesOk = self::parseGeoJsonObjectArray($json, $state, $depth + 1, 'geometry');
                if (! $geometriesOk) {
                    return false;
                }
            } elseif ($key === 'geometry') {
                $hasGeometry = true;
                if ($pos + 4 <= $len && substr($json, $pos, 4) === 'null') {
                    $pos += 4;
                    $geometryOk = self::advanceJsonBudget($state, 0, 1, true);
                } else {
                    $geometryOk = self::parseGeoJsonObjectNode($json, $state, $depth + 1, 'geometry');
                }
                if (! $geometryOk) {
                    return false;
                }
            } elseif ($key === 'coordinates') {
                $hasCoordinates = true;
                $coordShape = self::inspectGeoJsonCoordinates($json, $state, $depth + 1);
                if ($coordShape === 'invalid') {
                    $state['error'] ??= 'geojson_invalid_structure';
                    return false;
                }
            } elseif ($key === 'properties') {
                if ($pos + 4 <= $len && substr($json, $pos, 4) === 'null') {
                    $pos += 4;
                    if (! self::advanceJsonBudget($state, 0, 1, true)) {
                        return false;
                    }
                } elseif ($pos < $len && $json[$pos] === '{') {
                    if (! self::walkGenericJsonValue($json, $state, $depth + 1, 'geojson')) {
                        return false;
                    }
                } else {
                    $state['error'] = 'geojson_invalid_structure';
                    return false;
                }
            } else {
                if (! self::walkGenericJsonValue($json, $state, $depth + 1, 'geojson')) {
                    return false;
                }
            }

            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos < $len && $json[$pos] === ',') {
                $pos++;
                continue;
            }
            if ($pos < $len && $json[$pos] === '}') {
                $pos++;
                break;
            }
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        if ($typeVal === null) {
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        $geometryTypes = ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection'];
        $allowedForRole = match ($expectedRole) {
            'feature' => ['Feature'],
            'geometry' => $geometryTypes,
            default => array_merge(['FeatureCollection', 'Feature'], $geometryTypes),
        };
        if (! in_array($typeVal, $allowedForRole, true)) {
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        $structureValid = match ($typeVal) {
            'FeatureCollection' => $hasFeatures && $featuresOk,
            'Feature' => $hasGeometry && $geometryOk,
            'GeometryCollection' => $hasGeometries && $geometriesOk,
            'Point' => $hasCoordinates && $coordShape === 'position',
            'MultiPoint' => $hasCoordinates && ($coordShape === 'depth_2' || $coordShape === 'empty_array'),
            'LineString' => $hasCoordinates && $coordShape === 'depth_2',
            'MultiLineString', 'Polygon' => $hasCoordinates && ($coordShape === 'depth_3' || $coordShape === 'empty_array'),
            'MultiPolygon' => $hasCoordinates && ($coordShape === 'depth_4' || $coordShape === 'empty_array'),
            default => false,
        };

        if (! $structureValid) {
            $state['error'] ??= 'geojson_invalid_structure';
        }

        return $structureValid;
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function parseGeoJsonObjectArray(string $json, array &$state, int $depth, string $itemRole): bool
    {
        $len = $state['len'];
        $pos = &$state['pos'];
        self::skipJsonWhitespace($json, $pos, $len);

        if ($depth > self::GEOJSON_MAX_DEPTH) {
            $state['error'] = 'json_max_depth_exceeded';
            return false;
        }
        if ($pos >= $len || $json[$pos] !== '[' || ! self::advanceJsonBudget($state, 1, 1, true)) {
            $state['error'] ??= 'geojson_invalid_structure';
            return false;
        }

        $pos++; // '['
        self::skipJsonWhitespace($json, $pos, $len);
        if ($pos < $len && $json[$pos] === ']') {
            $pos++;
            return true;
        }

        while ($pos < $len) {
            if (! self::parseGeoJsonObjectNode($json, $state, $depth + 1, $itemRole)) {
                return false;
            }
            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos < $len && $json[$pos] === ',') {
                $pos++;
                continue;
            }
            if ($pos < $len && $json[$pos] === ']') {
                $pos++;
                return true;
            }
            $state['error'] = 'geojson_invalid_structure';
            return false;
        }

        $state['error'] = 'geojson_invalid_structure';
        return false;
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function inspectGeoJsonCoordinates(string $json, array &$state, int $depth): string
    {
        $len = $state['len'];
        $pos = &$state['pos'];
        self::skipJsonWhitespace($json, $pos, $len);

        if ($depth > self::GEOJSON_MAX_DEPTH) {
            $state['error'] = 'json_max_depth_exceeded';
            return 'invalid';
        }
        if ($pos >= $len || $json[$pos] !== '[' || ! self::advanceJsonBudget($state, 1, 1, true)) {
            return 'invalid';
        }

        $pos++; // '['
        self::skipJsonWhitespace($json, $pos, $len);
        if ($pos < $len && $json[$pos] === ']') {
            $pos++;
            return 'empty_array';
        }

        // Cek apakah elemen pertama angka (position) atau array bersarang.
        $firstChar = $json[$pos];
        if ($firstChar !== '[') {
            $numCount = 0;
            while ($pos < $len) {
                self::skipJsonWhitespace($json, $pos, $len);
                if (! self::consumeJsonNumber($json, $pos, $len) || ! self::advanceJsonBudget($state, 0, 1, true)) {
                    return 'invalid';
                }
                $numCount++;
                self::skipJsonWhitespace($json, $pos, $len);
                if ($pos < $len && $json[$pos] === ',') {
                    $pos++;
                    continue;
                }
                if ($pos < $len && $json[$pos] === ']') {
                    $pos++;
                    return $numCount >= 2 ? 'position' : 'invalid';
                }
                return 'invalid';
            }

            return 'invalid';
        }

        $childShape = null;
        while ($pos < $len) {
            $sub = self::inspectGeoJsonCoordinates($json, $state, $depth + 1);
            if ($sub === 'invalid' || $sub === 'empty_array' || $sub === 'depth_4') {
                return 'invalid';
            }
            if ($childShape === null) {
                $childShape = $sub;
            } elseif ($childShape !== $sub) {
                return 'invalid';
            }

            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos < $len && $json[$pos] === ',') {
                $pos++;
                continue;
            }
            if ($pos < $len && $json[$pos] === ']') {
                $pos++;
                return match ($childShape) {
                    'position' => 'depth_2',
                    'depth_2' => 'depth_3',
                    'depth_3' => 'depth_4',
                    default => 'invalid',
                };
            }
            return 'invalid';
        }

        return 'invalid';
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function walkGenericJsonValue(string $json, array &$state, int $depth, string $mode): bool
    {
        $maxDepth = $mode === 'geojson' ? self::GEOJSON_MAX_DEPTH : self::JSON_MAX_DEPTH;
        $dupCode = $mode === 'geojson' ? 'geojson_duplicate_key' : 'json_duplicate_key';
        $isGeo = $mode === 'geojson';

        $len = $state['len'];
        $pos = &$state['pos'];
        self::skipJsonWhitespace($json, $pos, $len);

        if ($depth > $maxDepth) {
            $state['error'] = 'json_max_depth_exceeded';
            return false;
        }
        if ($pos >= $len) {
            return false;
        }

        $ch = $json[$pos];
        if ($ch === '{') {
            if (! self::advanceJsonBudget($state, 1, 1, $isGeo)) {
                return false;
            }
            $pos++;
            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos < $len && $json[$pos] === '}') {
                $pos++;
                return true;
            }
            $seenKeys = [];
            $keyCount = 0;
            while ($pos < $len) {
                self::skipJsonWhitespace($json, $pos, $len);
                if ($pos >= $len || $json[$pos] !== '"') {
                    return false;
                }
                $k = self::readJsonStringScalar($json, $pos, $len);
                if (! is_string($k)) {
                    return false;
                }
                $keyCount++;
                if ($keyCount > self::GEOJSON_MAX_KEYS_PER_OBJECT || ! self::advanceJsonBudget($state, 0, 1, $isGeo)) {
                    $state['error'] ??= $isGeo ? 'geojson_complexity_exceeded' : 'json_complexity_exceeded';
                    return false;
                }
                if (isset($seenKeys[$k])) {
                    $state['error'] = $dupCode;
                    return false;
                }
                $seenKeys[$k] = true;

                self::skipJsonWhitespace($json, $pos, $len);
                if ($pos >= $len || $json[$pos] !== ':') {
                    return false;
                }
                $pos++;
                if (! self::walkGenericJsonValue($json, $state, $depth + 1, $mode)) {
                    return false;
                }
                self::skipJsonWhitespace($json, $pos, $len);
                if ($pos < $len && $json[$pos] === ',') {
                    $pos++;
                    continue;
                }
                if ($pos < $len && $json[$pos] === '}') {
                    $pos++;
                    return true;
                }
                return false;
            }

            return false;
        }

        if ($ch === '[') {
            if (! self::advanceJsonBudget($state, 1, 1, $isGeo)) {
                return false;
            }
            $pos++;
            self::skipJsonWhitespace($json, $pos, $len);
            if ($pos < $len && $json[$pos] === ']') {
                $pos++;
                return true;
            }
            while ($pos < $len) {
                if (! self::walkGenericJsonValue($json, $state, $depth + 1, $mode)) {
                    return false;
                }
                self::skipJsonWhitespace($json, $pos, $len);
                if ($pos < $len && $json[$pos] === ',') {
                    $pos++;
                    continue;
                }
                if ($pos < $len && $json[$pos] === ']') {
                    $pos++;
                    return true;
                }
                return false;
            }

            return false;
        }

        if ($ch === '"') {
            if (self::readJsonStringScalar($json, $pos, $len) === null) {
                return false;
            }
            return self::advanceJsonBudget($state, 0, 1, $isGeo);
        }

        if ($ch === 't' || $ch === 'n') {
            $pos += 4;
            return self::advanceJsonBudget($state, 0, 1, $isGeo);
        }
        if ($ch === 'f') {
            $pos += 5;
            return self::advanceJsonBudget($state, 0, 1, $isGeo);
        }

        return self::consumeJsonNumber($json, $pos, $len) && self::advanceJsonBudget($state, 0, 1, $isGeo);
    }

    private static function skipJsonWhitespace(string $json, int &$pos, int $len): void
    {
        if ($pos < $len) {
            $c = $json[$pos];
            if ($c === ' ' || $c === "\n" || $c === "\r" || $c === "\t") {
                $pos += strspn($json, " \t\r\n", $pos);
            }
        }
    }

    private static function readJsonStringScalar(string $json, int &$pos, int $len): ?string
    {
        $start = $pos;
        $pos++; // '"'
        $hasEscape = false;
        while ($pos < $len) {
            $pos += strcspn($json, '"\\', $pos);
            if ($pos >= $len) {
                return null;
            }
            if ($json[$pos] === '\\') {
                $hasEscape = true;
                $pos += 2;
                continue;
            }
            $end = $pos;
            $pos++; // closing '"'
            if (! $hasEscape) {
                return substr($json, $start + 1, $end - $start - 1);
            }
            $decoded = json_decode(substr($json, $start, $end - $start + 1), false, 2);
            return is_string($decoded) ? $decoded : null;
        }

        return null;
    }

    private static function consumeJsonNumber(string $json, int &$pos, int $len): bool
    {
        $span = strspn($json, '-0123456789.eE+', $pos);
        if ($span <= 0) {
            return false;
        }
        $pos += $span;
        return $pos <= $len;
    }

    /**
     * @param  array{len:int,pos:int,nodes:int,tokens:int,started_at:float,error:?string}  $state
     */
    private static function advanceJsonBudget(array &$state, int $addNodes, int $addTokens, bool $isGeo): bool
    {
        $state['nodes'] += $addNodes;
        $state['tokens'] += $addTokens;

        if (
            $state['nodes'] > self::GEOJSON_MAX_NODES
            || $state['tokens'] > self::GEOJSON_MAX_TOKENS
            || (($state['tokens'] & 4095) === 0 && (microtime(true) - $state['started_at']) > self::GEOJSON_MAX_WALL_SECONDS)
        ) {
            $state['error'] = $isGeo ? 'geojson_complexity_exceeded' : 'json_complexity_exceeded';
            return false;
        }

        return true;
    }

    private static function validateShapefile(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize
    ): array {
        if (! in_array($mime, ['application/octet-stream', 'application/x-esri-shape'], true) || $actualSize < 100) {
            return self::fail('shp_mime_or_size_mismatch', false);
        }
        $buf = strlen($headerBytes) >= 100 ? $headerBytes : self::readBoundedBytes($localTempPath, 128);
        if (! is_string($buf) || strlen($buf) < 100) {
            return self::fail('shp_header_short', false);
        }
        $fileCode = unpack('N', substr($buf, 0, 4))[1] ?? 0;
        $wordLen = unpack('N', substr($buf, 24, 4))[1] ?? 0;
        $version = unpack('V', substr($buf, 28, 4))[1] ?? 0;
        $shapeType = unpack('V', substr($buf, 32, 4))[1] ?? -1;
        $validShapeTypes = [0, 1, 3, 5, 8, 11, 13, 15, 18, 21, 23, 25, 28, 31];
        if ($fileCode !== 9994 || ($wordLen * 2) !== $actualSize || $version !== 1000 || ! in_array($shapeType, $validShapeTypes, true)) {
            return self::fail('shp_header_invalid', false);
        }

        return self::ok('application/octet-stream');
    }

    private static function validateDbf(
        ?string $localTempPath,
        string $headerBytes,
        string $mime,
        int $actualSize
    ): array {
        if (! in_array($mime, ['application/x-dbf', 'application/dbase', 'application/octet-stream'], true) || $actualSize < 33) {
            return self::fail('dbf_mime_or_size_mismatch', false);
        }
        if ($actualSize > self::MAX_INSPECT_BYTES) {
            return self::fail('dbf_unverifiable_or_too_large', false);
        }

        $data = null;
        if ($localTempPath !== null && is_file($localTempPath)) {
            $handle = @fopen($localTempPath, 'rb');
            if (is_resource($handle)) {
                try {
                    $buf = fread($handle, 65536);
                    if (is_string($buf)) {
                        $data = $buf;
                    }
                } finally {
                    fclose($handle);
                }
            }
        } elseif (strlen($headerBytes) >= min($actualSize, 65536)) {
            $data = $headerBytes;
        }

        if (! is_string($data) || strlen($data) < 33) {
            return self::fail('dbf_unverifiable_or_too_large', false);
        }
        $versionByte = ord($data[0]);
        $validVersions = [0x02, 0x03, 0x04, 0x05, 0x30, 0x31, 0x32, 0x43, 0x63, 0x83, 0x8B, 0x8E, 0xB3, 0xCB, 0xF5, 0xFB];
        $headerLen = unpack('v', substr($data, 8, 2))[1] ?? 0;
        $recLen = unpack('v', substr($data, 10, 2))[1] ?? 0;
        if (! in_array($versionByte, $validVersions, true) || $headerLen < 33 || $headerLen > $actualSize || $recLen < 1) {
            return self::fail('dbf_header_invalid', false);
        }
        $hasTerminator = ($headerLen <= strlen($data) && ord($data[$headerLen - 1]) === 0x0D)
            || ($headerLen >= 2 && $headerLen <= strlen($data) && ord($data[$headerLen - 2]) === 0x0D);
        if (! $hasTerminator) {
            return self::fail('dbf_terminator_missing', false);
        }

        return self::ok('application/x-dbf');
    }

    private static function validatePrj(?string $localTempPath, string $headerBytes, string $mime): array
    {
        if (! in_array($mime, ['text/plain', 'application/octet-stream'], true) || str_contains($headerBytes, "\0")) {
            return self::fail('prj_mime_or_binary', false);
        }
        $content = self::readBoundedText($localTempPath, $headerBytes);
        if ($content === null || preg_match('/^\s*(?:GEOGCS|PROJCS|GEOGCRS|PROJCRS|GEODCRS|VERTCRS|COMPD_CS|COMPOUNDCRS|BOUNDCRS|ENGCRS|LOCAL_CS)\s*\[/i', $content) !== 1) {
            return self::fail('prj_invalid_wkt', false);
        }

        return self::ok('text/plain');
    }

    private static function validateCpg(?string $localTempPath, string $headerBytes, string $mime, int $actualSize): array
    {
        if ($actualSize <= 0 || $actualSize > 64 || ! in_array($mime, ['text/plain', 'application/octet-stream'], true) || str_contains($headerBytes, "\0")) {
            return self::fail('cpg_invalid_size_or_mime', false);
        }
        $content = trim((string) (self::readBoundedText($localTempPath, $headerBytes) ?? ''));
        if ($content === '' || preg_match('/^[A-Za-z0-9._\-\s]{1,64}$/', $content) !== 1) {
            return self::fail('cpg_invalid_charset_label', false);
        }

        return self::ok('text/plain');
    }

    private static function validateGeoPackage(?string $localTempPath, string $headerBytes, string $mime): array
    {
        $allowedMimes = ['application/octet-stream', 'application/geopackage+sqlite3', 'application/vnd.sqlite3', 'application/x-sqlite3'];
        if (! str_starts_with($headerBytes, "SQLite format 3\0") || ! in_array($mime, $allowedMimes, true)) {
            return self::fail('gpkg_mime_or_magic_mismatch', false);
        }
        $diskSize = ($localTempPath !== null && is_file($localTempPath)) ? @filesize($localTempPath) : false;
        if ($diskSize === false || $diskSize > self::MAX_INSPECT_BYTES) {
            return self::fail('gpkg_unverifiable', false);
        }

        if (extension_loaded('sqlite3') && class_exists(\SQLite3::class)) {
            $sqlite = null;
            try {
                $sqlite = new \SQLite3((string) $localTempPath, SQLITE3_OPEN_READONLY);
                $res = @$sqlite->query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('gpkg_contents','gpkg_spatial_ref_sys')");
                if (! $res instanceof \SQLite3Result) {
                    return self::fail('gpkg_corrupt_sqlite', false);
                }
                $rows = [];
                while (($row = $res->fetchArray(SQLITE3_NUM)) !== false) {
                    $rows[] = (string) ($row[0] ?? '');
                }
                $res->finalize();
                if (count(array_unique(array_filter($rows))) < 2) {
                    return self::fail('gpkg_missing_ogc_tables', false);
                }
            } catch (\Throwable) {
                return self::fail('gpkg_corrupt_sqlite', false);
            } finally {
                if ($sqlite instanceof \SQLite3) {
                    @$sqlite->close();
                }
            }

            return self::ok('application/geopackage+sqlite3');
        }

        if (! extension_loaded('pdo_sqlite')) {
            return self::fail('gpkg_unverifiable', false);
        }

        $pdo = null;
        try {
            $pdo = new \PDO('sqlite:' . $localTempPath, null, null, [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
            $rows = $pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('gpkg_contents','gpkg_spatial_ref_sys')")?->fetchAll(\PDO::FETCH_COLUMN) ?: [];
            if (count(array_unique($rows)) < 2) {
                return self::fail('gpkg_missing_ogc_tables', false);
            }
        } catch (\Throwable) {
            return self::fail('gpkg_corrupt_sqlite', false);
        } finally {
            $pdo = null;
        }

        return self::ok('application/geopackage+sqlite3');
    }

    private static function readBoundedText(?string $localTempPath, string $fallback): ?string
    {
        $raw = $localTempPath !== null && is_file($localTempPath)
            ? self::readBoundedBytes($localTempPath, self::MAX_INSPECT_BYTES)
            : $fallback;

        if (! is_string($raw) || str_contains($raw, "\0")) {
            return null;
        }

        return $raw;
    }

    private static function readBoundedBytes(?string $path, int $maxBytes): ?string
    {
        if ($path === null || $path === '' || ! is_file($path)) {
            return null;
        }
        $size = @filesize($path);
        if ($size === false || $size > $maxBytes) {
            return null;
        }
        $bytes = @file_get_contents($path);

        return is_string($bytes) ? $bytes : null;
    }
}
