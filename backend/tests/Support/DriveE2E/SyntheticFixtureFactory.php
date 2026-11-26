<?php

namespace Tests\Support\DriveE2E;

/**
 * Pabrik fixture sintetis non-destruktif yang disimpan eksklusif di backend/storage/e2e/runs/{runId}/fixtures/.
 */
class SyntheticFixtureFactory
{
    /** Minimal valid 1x1 RGB PNG (deterministic bytes). */
    private const SAMPLE_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

    /** Minimal valid 1x1 JPEG (deterministic bytes). */
    private const SAMPLE_JPG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

    /**
     * Hasilkan seluruh fixture standar + keamanan yang aman di direktori run E2E,
     * lalu tulis fixture-manifest.json secara atomik.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function createStandardSuite(string $runId, string $fixturesDir): array
    {
        if (! str_contains(str_replace('\\', '/', $fixturesDir), '/storage/e2e/')) {
            throw new \RuntimeException("FAIL-CLOSED: fixturesDir harus berada di dalam /storage/e2e/: {$fixturesDir}");
        }
        if (! is_dir($fixturesDir)) {
            mkdir($fixturesDir, 0775, true);
        }

        $entries = [];
        $register = static function (string $key, string $filename, string $mime, string $bytes, string $category) use ($fixturesDir, &$entries): void {
            $path = $fixturesDir . DIRECTORY_SEPARATOR . $filename;
            file_put_contents($path, $bytes, LOCK_EX);
            $entries[$key] = [
                'key' => $key,
                'filename' => $filename,
                'path' => $path,
                'mime' => $mime,
                'size_bytes' => strlen($bytes),
                'sha256' => hash('sha256', $bytes),
                'category' => $category,
            ];
        };

        $register('txt_valid', 'catatan_patroli_e2e.txt', 'text/plain', "Catatan Patroli E2E {$runId}\nSatwa liar terpantau aman.\n", 'valid');
        $register('pdf_valid', 'laporan_monitoring_e2e.pdf', 'application/pdf', self::buildMinimalPdf("Laporan Monitoring E2E {$runId}"), 'valid');
        $register('png_valid', 'foto_pos_e2e.png', 'image/png', base64_decode(self::SAMPLE_PNG_B64, true) ?: '', 'valid');
        $register('jpg_valid', 'foto_lapangan_e2e.jpg', 'image/jpeg', base64_decode(self::SAMPLE_JPG_B64, true) ?: '', 'valid');
        $register('wav_valid', 'rekaman_audio_e2e.wav', 'audio/wav', self::buildSilentWav(256), 'valid');
        $register('unicode_valid', 'Arsip_Patroli_Kawasan_林_2026_E2E_Panjang_Nama.txt', 'text/plain', "Unicode E2E fixture {$runId}\n", 'valid');

        $register('zip_valid', 'paket_arsip_e2e.zip', 'application/zip', self::buildZipBytes($fixturesDir, 'tmp_zip_e2e.zip', [
            'README.txt' => "Paket arsip E2E {$runId}\n",
        ]), 'valid');

        $register('docx_valid', 'naskah_dinas_e2e.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', self::buildDocxBytes($fixturesDir, $runId), 'valid');
        $register('xlsx_valid', 'rekap_aset_e2e.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', self::buildXlsxBytes($fixturesDir, $runId), 'valid');

        // Security probes: static inert payloads only (never executed)
        $register('probe_php_disallowed', 'probe_disallowed_script.php', 'application/x-php', "<?php // E2E static non-executable MIME/extension probe ({$runId})\n", 'security_probe');
        $register('probe_svg_xss', 'probe_svg_static.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><text>E2E Safe Static SVG Probe</text></svg>', 'security_probe');
        $register('probe_mime_mismatch', 'probe_pdf_as_jpg.jpg', 'image/jpeg', self::buildMinimalPdf("MIME mismatch probe {$runId}"), 'security_probe');

        $manifestPath = dirname($fixturesDir) . DIRECTORY_SEPARATOR . 'fixture-manifest.json';
        $tmpPath = $manifestPath . '.tmp';
        file_put_contents($tmpPath, json_encode([
            'run_id' => $runId,
            'generated_at' => gmdate('c'),
            'count' => count($entries),
            'fixtures' => array_values($entries),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        rename($tmpPath, $manifestPath);

        return $entries;
    }

    public static function makeDeterministicBuffer(int $bytes, string $seed = 'bksda-e2e'): string
    {
        $chunk = hash('sha256', $seed, true); // 32 bytes
        $repeat = (int) ceil($bytes / 32);

        return substr(str_repeat($chunk, $repeat), 0, $bytes);
    }

    private static function buildMinimalPdf(string $label): string
    {
        $safeLabel = preg_replace('/[^A-Za-z0-9 _\-.]/', '', $label) ?: 'BKSDA E2E';
        $stream = "BT /F1 12 Tf 72 720 Td ({$safeLabel}) Tj ET";
        $objs = [
            "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
            "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
            "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
            "4 0 obj\n<< /Length " . strlen($stream) . " >>\nstream\n{$stream}\nendstream\nendobj\n",
            "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        ];

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objs as $obj) {
            $offsets[] = strlen($pdf);
            $pdf .= $obj;
        }
        $xrefOffset = strlen($pdf);
        $pdf .= "xref\n0 " . count($offsets) . "\n0000000000 65535 f \n";
        for ($i = 1, $n = count($offsets); $i < $n; $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= "trailer\n<< /Size " . count($offsets) . " /Root 1 0 R >>\nstartxref\n{$xrefOffset}\n%%EOF\n";

        return $pdf;
    }

    private static function buildSilentWav(int $pcmBytes): string
    {
        $dataSize = max(4, $pcmBytes);
        $riffSize = 36 + $dataSize;

        return 'RIFF' . pack('V', $riffSize) . 'WAVEfmt '
            . pack('VvvVVvv', 16, 1, 1, 8000, 16000, 2, 16)
            . 'data' . pack('V', $dataSize) . str_repeat("\0", $dataSize);
    }

    /**
     * @param  array<string, string>  $files
     */
    private static function buildZipBytes(string $workDir, string $tmpName, array $files): string
    {
        $tmpFile = $workDir . DIRECTORY_SEPARATOR . '.' . $tmpName . '.' . bin2hex(random_bytes(4));
        $zip = new \ZipArchive();
        if ($zip->open($tmpFile, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException("Gagal membuat ZipArchive sementara: {$tmpFile}");
        }
        foreach ($files as $internalPath => $content) {
            $zip->addFromString($internalPath, $content);
        }
        $zip->close();
        $bytes = file_get_contents($tmpFile);
        @unlink($tmpFile);
        if ($bytes === false || strlen($bytes) < 22) {
            throw new \RuntimeException('Zip bytes tidak valid.');
        }

        return $bytes;
    }

    private static function buildDocxBytes(string $workDir, string $runId): string
    {
        return self::buildZipBytes($workDir, 'tmp_docx', [
            '[Content_Types].xml' => '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
            '_rels/.rels' => '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
            'word/document.xml' => '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Dokumen E2E ' . htmlspecialchars($runId, ENT_XML1) . '</w:t></w:r></w:p></w:body></w:document>',
        ]);
    }

    private static function buildXlsxBytes(string $workDir, string $runId): string
    {
        return self::buildZipBytes($workDir, 'tmp_xlsx', [
            '[Content_Types].xml' => '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
            '_rels/.rels' => '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
            'xl/workbook.xml' => '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="E2E" sheetId="1" r:id="rId1"/></sheets></workbook>',
            'xl/_rels/workbook.xml.rels' => '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
            'xl/worksheets/sheet1.xml' => '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>E2E_' . htmlspecialchars($runId, ENT_XML1) . '</t></is></c></row></sheetData></worksheet>',
        ]);
    }
}
