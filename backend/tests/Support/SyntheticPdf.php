<?php

namespace Tests\Support;

final class SyntheticPdf
{
    public static function document(string $label = 'Synthetic archive fixture', int $pages = 1): string
    {
        $safeLabel = preg_replace('/[^A-Za-z0-9 _\-.]/', '', $label) ?: 'BKSDA E2E';
        $stream = "BT /F1 12 Tf 72 720 Td ({$safeLabel}) Tj ET";
        $kids = ['3 0 R'];
        for ($object = 6; $object < 5 + $pages; $object++) {
            $kids[] = "{$object} 0 R";
        }
        $kidsList = implode(' ', $kids);
        $objs = [
            "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
            "2 0 obj\n<< /Type /Pages /Kids [{$kidsList}] /Count {$pages} >>\nendobj\n",
            "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
            "4 0 obj\n<< /Length " . strlen($stream) . " >>\nstream\n{$stream}\nendstream\nendobj\n",
            "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        ];

        for ($object = 6; $object < 5 + $pages; $object++) {
            $objs[] = "{$object} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                ."/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n";
        }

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
}
