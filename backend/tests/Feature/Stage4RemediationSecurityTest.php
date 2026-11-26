<?php

namespace Tests\Feature;

use App\Models\DriveFile;
use App\Models\DriveUnit;
use App\Models\DriveUpload;
use App\Models\User;
use App\Modules\Bmn\Models\Location;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\Kepegawaian\Models\Employee;
use App\Support\Security\DriveFileValidator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;
use ZipArchive;

class Stage4RemediationSecurityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('drive');
        Storage::fake('drive_signer');
        Storage::fake('local');
        Storage::fake('public');
        RateLimiter::clear('test');
    }

    private function makeZipBytes(array $files): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'ztest_');
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true);
        foreach ($files as $path => $content) {
            $zip->addFromString($path, $content);
        }
        $zip->close();
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
    }

    private function detectRealMime(string $bytes): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'mtest_');
        file_put_contents($tmp, $bytes);
        $f = finfo_open(FILEINFO_MIME_TYPE);
        $mime = strtolower((string) ($f ? finfo_file($f, $tmp) : 'application/octet-stream'));
        if ($f) {
            finfo_close($f);
        }
        @unlink($tmp);

        return $mime;
    }

    private function validateWithBytes(string $filename, string $bytes): array
    {
        $tmp = null;
        if (DriveFileValidator::requiresTempFile($filename)) {
            $tmp = tempnam(sys_get_temp_dir(), 'vtest_');
            file_put_contents($tmp, $bytes);
        }
        try {
            $detectedMime = $this->detectRealMime($bytes);

            return DriveFileValidator::validate($filename, substr($bytes, 0, 65536), $detectedMime, strlen($bytes), $tmp);
        } finally {
            if ($tmp && is_file($tmp)) {
                @unlink($tmp);
            }
        }
    }

    private function makeGpkgBytes(bool $includeOgcTables = true): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'gpkg_');
        $pdo = new \PDO('sqlite:' . $tmp);
        $pdo->exec('CREATE TABLE sample_meta (id INTEGER PRIMARY KEY)');
        if ($includeOgcTables) {
            $pdo->exec('CREATE TABLE gpkg_spatial_ref_sys (srs_id INTEGER PRIMARY KEY)');
            $pdo->exec('CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY)');
        }
        $pdo = null;
        $bytes = (string) file_get_contents($tmp);
        @unlink($tmp);

        return $bytes;
    }

    public function test_strict_file_validator_accepts_all_valid_operational_and_gis_formats(): void
    {
        $png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', true);
        $jpg = base64_decode('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', true);
        $bmp = 'BM' . pack('V', 54) . pack('V', 0) . pack('V', 54) . pack('VvvVVVV', 40, 1, 1, 1, 24, 0, 0) . str_repeat("\0", 20);
        $oleBase = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" . str_repeat("\0", 512);

        $validSamples = [
            ['doc.pdf', "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", 'application/pdf'],
            ['legacy.doc', $oleBase . mb_convert_encoding('WordDocument', 'UTF-16LE', 'UTF-8'), 'application/msword'],
            ['modern.docx', $this->makeZipBytes(['[Content_Types].xml' => '<Types/>', 'word/document.xml' => '<w:document/>']), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
            ['open.odt', $this->makeZipBytes(['mimetype' => 'application/vnd.oasis.opendocument.text', 'content.xml' => '<office:document/>']), 'application/vnd.oasis.opendocument.text'],
            ['notes.txt', "Catatan patroli lapangan BKSDA\n", 'text/plain'],
            ['memo.rtf', "{\\rtf1\\ansi\\deff0 Memo BKSDA}", 'application/rtf'],
            ['legacy.xls', $oleBase . mb_convert_encoding('Workbook', 'UTF-16LE', 'UTF-8'), 'application/vnd.ms-excel'],
            ['modern.xlsx', $this->makeZipBytes(['[Content_Types].xml' => '<Types/>', 'xl/workbook.xml' => '<workbook/>']), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
            ['open.ods', $this->makeZipBytes(['mimetype' => 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml' => '<office:document/>']), 'application/vnd.oasis.opendocument.spreadsheet'],
            ['rekap.csv', "nama,unit\nAdi,Balai\n", 'text/csv'],
            ['legacy.ppt', $oleBase . mb_convert_encoding('PowerPoint Document', 'UTF-16LE', 'UTF-8'), 'application/vnd.ms-powerpoint'],
            ['modern.pptx', $this->makeZipBytes(['[Content_Types].xml' => '<Types/>', 'ppt/presentation.xml' => '<p:presentation/>']), 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
            ['open.odp', $this->makeZipBytes(['mimetype' => 'application/vnd.oasis.opendocument.presentation', 'content.xml' => '<office:document/>']), 'application/vnd.oasis.opendocument.presentation'],
            ['photo.jpg', $jpg, 'image/jpeg'],
            ['photo.jpeg', $jpg, 'image/jpeg'],
            ['photo.png', $png, 'image/png'],
            ['photo.webp', "RIFF\x18\0\0\0WEBPVP8 \x0c\0\0\0" . str_repeat("\0", 12), 'image/webp'],
            ['anim.gif', "GIF89a\x01\0\x01\0\x80\0\0" . str_repeat("\0", 12), 'image/gif'],
            ['bitmap.bmp', $bmp, 'image/bmp'],
            ['scan.tif', "II*\0" . pack('V', 8) . str_repeat("\0", 16), 'image/tiff'],
            ['scan.tiff', "MM\0*" . pack('N', 8) . str_repeat("\0", 16), 'image/tiff'],
            ['voice.mp3', "\xFF\xFB\x90\x00" . str_repeat("\0", 64), 'audio/mpeg'],
            ['field.wav', 'RIFF' . pack('V', 40) . 'WAVEfmt ' . pack('VvvVVvv', 16, 1, 1, 8000, 16000, 2, 16) . 'data' . pack('V', 4) . "\0\0\0\0", 'audio/wav'],
            ['rec.m4a', pack('N', 20) . 'ftypM4A ' . pack('N', 0) . 'M4Amp42' . str_repeat("\0", 16), 'audio/mp4'],
            ['rec.aac', "\xFF\xF1\x50\x80\x02\x1F\xFC" . str_repeat("\0", 32), 'audio/aac'],
            ['rec.ogg', "OggS\x00\x02\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\x01\x1E\x01vorbis" . str_repeat("\0", 24), 'audio/ogg'],
            ['rec.flac', "fLaC\x00\0\0\x22" . str_repeat("\0", 42), 'audio/flac'],
            ['clip.mp4', pack('N', 20) . 'ftypisom' . pack('N', 512) . 'isomiso2' . str_repeat("\0", 16), 'video/mp4'],
            ['clip.mov', pack('N', 20) . 'ftypqt  ' . pack('N', 512) . 'qt  ' . str_repeat("\0", 16), 'video/quicktime'],
            ['clip.avi', "RIFF\x24\0\0\0AVI LIST" . str_repeat("\0", 32), 'video/x-msvideo'],
            ['clip.mkv', "\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\xF7\x81\x01\x42\xF2\x81\x04\x42\xF3\x81\x08\x42\x82\x88matroska", 'video/x-matroska'],
            ['clip.webm', "\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\xF7\x81\x01\x42\xF2\x81\x04\x42\xF3\x81\x08\x42\x82\x84webm", 'video/webm'],
            ['archive.zip', $this->makeZipBytes(['README.txt' => 'ok']), 'application/zip'],
            ['archive.rar', "Rar!\x1A\x07\x01\x00" . str_repeat("\0", 32), 'application/vnd.rar'],
            ['archive.7z', "7z\xBC\xAF\x27\x1C\x00\x04" . str_repeat("\0", 32), 'application/x-7z-compressed'],
            ['area.kml', '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>A</name></Document></kml>', 'application/vnd.google-earth.kml+xml'],
            ['area.kmz', $this->makeZipBytes(['doc.kml' => '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>B</name></Document></kml>']), 'application/vnd.google-earth.kmz'],
            ['track.gpx', '<?xml version="1.0"?><gpx version="1.1" creator="BKSDA"><trk><name>T</name></trk></gpx>', 'application/gpx+xml'],
            ['layer.gml', '<?xml version="1.0"?><gml:FeatureCollection xmlns:gml="http://www.opengis.net/gml"><gml:featureMember/></gml:FeatureCollection>', 'application/gml+xml'],
            ['map.geojson', '{"type":"FeatureCollection","features":[]}', 'application/geo+json'],
            ['shape.shp', pack('N', 9994) . str_repeat("\0", 20) . pack('N', 50) . pack('V', 1000) . pack('V', 5) . str_repeat("\0", 64), 'application/octet-stream'],
            ['shape.shx', pack('N', 9994) . str_repeat("\0", 20) . pack('N', 50) . pack('V', 1000) . pack('V', 5) . str_repeat("\0", 64), 'application/octet-stream'],
            ['shape.dbf', "\x03\x1A\x0B\x1A" . pack('Vvv', 0, 33, 10) . str_repeat("\0", 20) . "\x0D", 'application/x-dbf'],
            ['shape.prj', 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]]]', 'text/plain'],
            ['shape.cpg', 'UTF-8', 'text/plain'],
            ['spatial.gpkg', $this->makeGpkgBytes(true), 'application/geopackage+sqlite3'],
            ['data.json', '{"unit":"Balai","valid":true}', 'application/json'],
        ];

        foreach ($validSamples as [$name, $bytes, $expectedMime]) {
            $res = $this->validateWithBytes($name, $bytes);
            $this->assertTrue($res['valid'], "Format valid {$name} ditolak ({$res['reason_code']}): {$res['message']}");
            $this->assertSame($expectedMime, $res['canonical_mime'], "Canonical MIME mismatch for {$name}");
        }
    }

    public function test_strict_file_validator_rejects_disguised_malicious_and_mismatch_uploads_with_cleanup(): void
    {
        $unit = DriveUnit::firstOrCreate(
            ['slug' => 'balai-samarinda'],
            ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 104857600]
        );
        $user = User::create([
            'name' => 'Staff Validasi',
            'username' => '199501012022011001',
            'email' => 'validasi@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'is_active' => true,
        ]);
        $unit->members()->syncWithoutDetaching([$user->id => ['role' => 'manager']]);

        $peBytes = 'MZ' . str_repeat("\0", 58) . pack('V', 64) . "PE\0\0" . str_repeat("\0", 64);
        $elfBytes = "\x7FELF" . str_repeat("\0", 64);
        $machoBytes = "\xCF\xFA\xED\xFE" . str_repeat("\0", 64);
        $genericOle = "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1" . str_repeat("\0", 512);
        $fakeZipWithDocxMime = $this->makeZipBytes(['README.txt' => 'not a docx']);
        $zipSlip = $this->makeZipBytes(['../evil.txt' => 'traversal']);
        $zipWithPhp = $this->makeZipBytes(['[Content_Types].xml' => '<Types/>', 'word/document.xml' => '<w:document/>', 'shell.php' => '<?php phpinfo();']);
        $kmzXxe = $this->makeZipBytes(['doc.kml' => '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><kml>&xxe;</kml>']);
        $plainSqliteNotGpkg = $this->makeGpkgBytes(false);

        $invalidSamples = [
            ['blocked.xml', '<root><a/></root>'],
            ['blocked.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
            ['blocked.php', '<?php echo 1; ?>'],
            ['unknown.bin', 'BINARY_ARBITRARY_BYTES'],
            ['pe_as_pdf.pdf', $peBytes],
            ['elf_as_png.png', $elfBytes],
            ['macho_as_doc.doc', $machoBytes],
            ['pdf_as_jpg.jpg', "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"],
            ['msi_ole_as_doc.doc', $genericOle],
            ['zip_as_docx.docx', $fakeZipWithDocxMime],
            ['traversal.zip', $zipSlip],
            ['inner_php.docx', $zipWithPhp],
            ['xxe.kml', '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x SYSTEM "http://127.0.0.1/">]><kml>&x;</kml>'],
            ['xxe.kmz', $kmzXxe],
            ['not_geojson.geojson', '{"notGeo":true}'],
            ['not_gpkg.gpkg', $plainSqliteNotGpkg],
            ['bad_shp.shp', str_repeat("\0", 120)],
        ];

        $this->actingAs($user);
        foreach ($invalidSamples as [$filename, $bytes]) {
            $init = $this->postJson('/api/drive/upload/init', [
                'name' => $filename,
                'size' => strlen($bytes),
                'mime' => 'application/octet-stream',
                'unit_id' => $unit->id,
            ])->assertStatus(200);

            $stagingKey = (string) $init->json('staging_s3_key');
            Storage::disk('drive')->put($stagingKey, $bytes);

            $res = $this->postJson('/api/drive/upload/complete', [
                'upload_id' => $init->json('upload_id'),
            ]);
            $res->assertStatus(422);
            $this->assertFalse(Storage::disk('drive')->exists($stagingKey), "Staging S3 key harus terhapus saat {$filename} ditolak.");
            $this->assertDatabaseHas('drive_uploads', ['id' => $init->json('upload_id'), 'status' => 'aborted']);
        }

        $this->assertSame(0, DriveFile::count());
        $this->assertSame(0, $unit->reservedStorageBytes());
        $this->assertSame(0, DriveUpload::where('status', 'initiated')->count());
    }

    public function test_rate_limiter_buckets_are_isolated_from_portal_bootstrap_and_other_users(): void
    {
        $userA = User::create([
            'name' => 'User A',
            'username' => '199401012022011001',
            'email' => 'usera@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'is_active' => true,
        ]);
        $userB = User::create([
            'name' => 'User B',
            'username' => '199401012022011002',
            'email' => 'userb@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'user',
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => 'user'],
            'is_active' => true,
        ]);

        // Hit portal bootstrap endpoints many times as User A -> 2FA enable bucket must remain fresh (5/min)
        $this->actingAs($userA);
        for ($i = 0; $i < 8; $i++) {
            $this->getJson('/api/me')->assertStatus(200);
            $this->getJson('/api/me/dashboard')->assertStatus(200);
            $this->getJson('/api/portal/notifications')->assertStatus(200);
            $this->getJson('/api/locations')->assertStatus(200);
        }
        $this->postJson('/api/me/2fa/enable')->assertStatus(200);

        // Exhaust User A /me/2fa/enable quota (remaining 4 hits then 6th triggers 429)
        for ($i = 0; $i < 4; $i++) {
            $this->postJson('/api/me/2fa/enable')->assertStatus(200);
        }
        $this->postJson('/api/me/2fa/enable')->assertStatus(429);

        // Dashboard, logout & User B 2FA remain unaffected
        $this->getJson('/api/me/dashboard')->assertStatus(200);
        $this->actingAs($userB);
        $this->postJson('/api/me/2fa/enable')->assertStatus(200);
    }

    public function test_dereporting_export_csv_and_summary_key_use_actual_owning_office_and_preserve_global_fallback(): void
    {
        $balaiUnit = DriveUnit::firstOrCreate(['slug' => 'balai-samarinda'], ['name' => 'Balai KSDA Kaltim', 'storage_quota_bytes' => 104857600]);
        $skw1Unit = DriveUnit::firstOrCreate(['slug' => 'skw-1-berau'], ['name' => 'SKW I Berau', 'storage_quota_bytes' => 104857600]);
        $skw2Unit = DriveUnit::firstOrCreate(['slug' => 'skw-2-tenggarong'], ['name' => 'SKW II Tenggarong', 'storage_quota_bytes' => 104857600]);
        $skw3Unit = DriveUnit::firstOrCreate(['slug' => 'skw-3-balikpapan'], ['name' => 'SKW III Balikpapan', 'storage_quota_bytes' => 104857600]);

        $locSkw2 = Location::firstOrCreate(
            ['code' => 'skw_ii_tenggarong'],
            [
                'name' => 'Kantor SKW II Tenggarong',
                'unit_kerja' => 'SKW II Tenggarong',
                'location_type' => 'office',
                'drive_unit_id' => $skw2Unit->id,
                'is_active' => true,
            ]
        );
        $locSkw3 = Location::firstOrCreate(
            ['code' => 'skw_iii_balikpapan'],
            [
                'name' => 'Kantor SKW III Balikpapan',
                'unit_kerja' => 'SKW III Balikpapan',
                'location_type' => 'office',
                'drive_unit_id' => $skw3Unit->id,
                'is_active' => true,
            ]
        );

        $sa = User::create([
            'name' => 'Super Admin',
            'username' => '198001012005011001',
            'email' => 'sa@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'super_admin',
            'access_modules' => ['*'],
            'is_active' => true,
        ]);

        $empCreator = Employee::create([
            'nip' => '199101012020011011',
            'nama_lengkap' => 'Creator SKW II',
            'location_id' => $locSkw2->id,
            'satuan_kerja' => $locSkw2->name,
            'is_active' => true,
        ]);
        $creatorUser = User::create([
            'name' => 'Creator SKW II',
            'username' => '199101012020011011',
            'email' => 'creator2@bksda.go.id',
            'password' => Hash::make('Secret#1234'),
            'role' => 'admin',
            'access_modules' => ['dereporting', 'drive'],
            'module_roles' => ['dereporting' => 'admin', 'drive' => 'user'],
            'is_active' => true,
        ]);

        $formSpec = [
            'fields' => [
                ['id' => 'judul', 'label' => 'Judul', 'type' => 'text', 'required' => true],
                ['id' => 'lampiran', 'label' => 'Lampiran', 'type' => 'file', 'required' => true],
            ],
            'is_active' => true,
        ];

        $empSa = Employee::create([
            'nip' => '198001012005011001',
            'nama_lengkap' => 'Super Admin',
            'location_id' => $locSkw2->id,
            'satuan_kerja' => $locSkw2->name,
            'is_active' => true,
        ]);

        $this->actingAs($sa);
        $fSkw1 = $this->postJson('/api/dereporting/forms', $formSpec + ['title' => 'Form SKW I', 'owning_unit_id' => $skw1Unit->id])->assertStatus(201)->json('data');
        $fSkw2 = $this->postJson('/api/dereporting/forms', $formSpec + ['title' => 'Form SKW II', 'owning_unit_id' => $skw2Unit->id])->assertStatus(201)->json('data');
        $fSkw3 = $this->postJson('/api/dereporting/forms', $formSpec + ['title' => 'Form SKW III', 'owning_unit_id' => $skw3Unit->id])->assertStatus(201)->json('data');
        $fGlobal = $this->postJson('/api/dereporting/forms', $formSpec + ['title' => 'Form Global', 'is_global_form' => true])->assertStatus(201)->json('data');

        // Reassign SKW II form's creator to SKW III BEFORE public submit -> owning unit MUST remain SKW II!
        DynamicForm::whereKey($fSkw2['id'])->update(['created_by' => $creatorUser->id]);
        $empCreator->update(['location_id' => $locSkw3->id, 'satuan_kerja' => $locSkw3->name]);

        $pdfBytes = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n";
        $cases = [
            [$fSkw1, $skw1Unit->id, 'skw-1-berau'],
            [$fSkw2, $skw2Unit->id, 'skw-2-tenggarong'],
            [$fSkw3, $skw3Unit->id, 'skw-3-balikpapan'],
            [$fGlobal, $balaiUnit->id, 'balai-samarinda'],
        ];

        foreach ($cases as [$form, $expectedUnitId, $expectedSlug]) {
            $upload = UploadedFile::fake()->createWithContent('lap.pdf', $pdfBytes);
            $sub = $this->post("/api/dereporting/public-forms/{$form['slug']}/submit", [
                'judul' => 'Uji Unit',
                'lampiran' => $upload,
            ])->assertStatus(201);

            $respId = (string) $sub->json('id');
            $summary = DriveFile::where('source_module', 'dereporting')
                ->where('source_id', "{$respId}:summary:txt")
                ->first();
            $this->assertNotNull($summary);
            $this->assertSame($expectedUnitId, (int) $summary->unit_id);
            $this->assertStringStartsWith("units/{$expectedSlug}/dereporting/", (string) $summary->s3_key);

            $csvResp = $this->actingAs($sa)->get("/api/dereporting/forms/{$form['id']}/responses/export")->assertStatus(200);
            $csvBody = $csvResp->streamedContent();
            $this->assertStringContainsString("/drive?space={$expectedUnitId}&folder_id=", $csvBody);
            if ($expectedUnitId !== $balaiUnit->id) {
                $this->assertStringNotContainsString("/drive?space={$balaiUnit->id}&", $csvBody);
            }
        }
    }
}
