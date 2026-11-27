<?php

namespace Tests\Feature;

use App\Support\Security\DriveFileValidator;
use Tests\TestCase;

class Stage7ValidatorStructuralBoundaryTest extends TestCase
{
    private function validateTempFile(string $filename, string $bytes, string $mime): array
    {
        $tmp = tempnam(sys_get_temp_dir(), 's7val_');
        file_put_contents($tmp, $bytes);
        try {
            return DriveFileValidator::validate($filename, substr($bytes, 0, 65536), $mime, strlen($bytes), $tmp);
        } finally {
            @unlink($tmp);
        }
    }

    public function test_libxml_parsehuge_is_absent_from_validator_source(): void
    {
        $source = (string) file_get_contents(app_path('Support/Security/DriveFileValidator.php'));
        $codeOnly = (string) preg_replace('/\/\/.*|\/\*[\s\S]*?\*\//', '', $source);
        $this->assertStringNotContainsString('LIBXML_PARSEHUGE', $codeOnly);
    }

    public function test_geojson_and_json_duplicate_keys_structure_depth_and_complexity_are_fail_closed(): void
    {
        // Duplicate key pada GeoJSON & JSON wajib ditolak
        $dupGeo = '{"type":"FeatureCollection","features":[],"features":[]}';
        $resDupGeo = $this->validateTempFile('dup.geojson', $dupGeo, 'application/geo+json');
        $this->assertFalse($resDupGeo['valid']);
        $this->assertSame('geojson_duplicate_key', $resDupGeo['reason_code']);

        $dupNestedGeo = '{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[116.8,-0.5]},"properties":{"a":1,"a":2}}]}';
        $resDupNested = $this->validateTempFile('dup-prop.geojson', $dupNestedGeo, 'application/geo+json');
        $this->assertFalse($resDupNested['valid']);
        $this->assertSame('geojson_duplicate_key', $resDupNested['reason_code']);

        $dupJson = '{"unit":"Balai","unit":"SKW"}';
        $resDupJson = $this->validateTempFile('dup.json', $dupJson, 'application/json');
        $this->assertFalse($resDupJson['valid']);
        $this->assertSame('json_duplicate_key', $resDupJson['reason_code']);

        // GeoJSON struktur tidak lengkap (tanpa features / tanpa geometry / koordinat bukan pair)
        $badCollection = '{"type":"FeatureCollection"}';
        $resBadCol = $this->validateTempFile('missing-features.geojson', $badCollection, 'application/geo+json');
        $this->assertFalse($resBadCol['valid']);
        $this->assertSame('geojson_invalid_structure', $resBadCol['reason_code']);

        $badFeature = '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{}}]}';
        $resBadFeat = $this->validateTempFile('missing-geom.geojson', $badFeature, 'application/geo+json');
        $this->assertFalse($resBadFeat['valid']);
        $this->assertSame('geojson_invalid_structure', $resBadFeat['reason_code']);

        $badPointCoords = '{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[[1,2]]},"properties":{}}]}';
        $resBadPt = $this->validateTempFile('bad-point.geojson', $badPointCoords, 'application/geo+json');
        $this->assertFalse($resBadPt['valid']);
        $this->assertSame('geojson_invalid_structure', $resBadPt['reason_code']);

        // Nesting depth > 64 untuk GeoJSON wajib ditolak terkendali
        $deepOpen = str_repeat('{"a":', 70) . '1' . str_repeat('}', 70);
        $deepGeo = '{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[117.1,-0.5]},"properties":' . $deepOpen . '}]}';
        $resDeepGeo = $this->validateTempFile('deep.geojson', $deepGeo, 'application/geo+json');
        $this->assertFalse($resDeepGeo['valid']);
        $this->assertSame('json_max_depth_exceeded', $resDeepGeo['reason_code']);

        // Complexity key count > 25,000 dalam 1 objek wajib ditolak terkendali tanpa OOM
        $pairs = [];
        for ($i = 0; $i < 25005; $i++) {
            $pairs[] = '"k' . $i . '":1';
        }
        $heavyJson = '{' . implode(',', $pairs) . '}';
        $resHeavyJson = $this->validateTempFile('many-keys.json', $heavyJson, 'application/json');
        $this->assertFalse($resHeavyJson['valid']);
        $this->assertSame('json_complexity_exceeded', $resHeavyJson['reason_code']);

        // Multi-Feature GeoJSON valid diterima
        $validMultiFeature = '{"type":"FeatureCollection","features":['
            . '{"type":"Feature","geometry":{"type":"Point","coordinates":[117.15,-0.50]},"properties":{"nama":"Pos 1"}},'
            . '{"type":"Feature","geometry":{"type":"Polygon","coordinates":[[[117.0,-0.4],[117.1,-0.4],[117.1,-0.5],[117.0,-0.5],[117.0,-0.4]]]},"properties":{"nama":"Zona Inti"}}'
            . ']}';
        $resValidGeo = $this->validateTempFile('valid.geojson', $validMultiFeature, 'application/geo+json');
        $this->assertTrue($resValidGeo['valid'], 'Multi-feature GeoJSON valid gagal: ' . ($resValidGeo['reason_code'] ?? ''));
    }

    public function test_xml_depth_attributes_and_single_text_span_limits_without_parsehuge(): void
    {
        // 1. XML kedalaman > 64 ditolak
        $deepXml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
            . str_repeat('<Folder>', 70) . '<name>Dalam</name>' . str_repeat('</Folder>', 70)
            . '</Document></kml>';
        $resDeepXml = $this->validateTempFile('deep.kml', $deepXml, 'application/vnd.google-earth.kml+xml');
        $this->assertFalse($resDeepXml['valid']);
        $this->assertSame('gis_xml_schema_mismatch', $resDeepXml['reason_code']);

        // 2. XML > 128 atribut pada satu elemen ditolak
        $attrs = [];
        for ($i = 0; $i < 135; $i++) {
            $attrs[] = "a{$i}=\"1\"";
        }
        $attrXml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document ' . implode(' ', $attrs) . '><name>Attr</name></Document></kml>';
        $resAttrXml = $this->validateTempFile('many-attrs.kml', $attrXml, 'application/vnd.google-earth.kml+xml');
        $this->assertFalse($resAttrXml['valid']);
        $this->assertSame('gis_xml_schema_mismatch', $resAttrXml['reason_code']);

        // 3. Single text node > 8 MiB ditolak oleh streaming pre-check tanpa LIBXML_PARSEHUGE
        $hugeTextXml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><description>'
            . str_repeat('A', 8450000)
            . '</description></Document></kml>';
        $resHugeText = $this->validateTempFile('huge-text.kml', $hugeTextXml, 'application/vnd.google-earth.kml+xml');
        $this->assertFalse($resHugeText['valid']);
        $this->assertSame('gis_xml_schema_mismatch', $resHugeText['reason_code']);

        // 4. Multi-Placemark KML valid diterima
        $placemarks = '';
        for ($i = 0; $i < 10; $i++) {
            $placemarks .= "<Placemark><name>Titik {$i}</name><Point><coordinates>117.1{$i},-0.5{$i},0</coordinates></Point></Placemark>";
        }
        $validKml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Multi</name>' . $placemarks . '</Document></kml>';
        $resValidKml = $this->validateTempFile('multi.kml', $validKml, 'application/vnd.google-earth.kml+xml');
        $this->assertTrue($resValidKml['valid']);
    }
}
