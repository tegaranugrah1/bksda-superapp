<?php

namespace Tests\Feature;

use App\Modules\Keuangan\Services\SpjDipaExcelService;
use App\Modules\Keuangan\Services\SpjFoluExcelService;
use ReflectionProperty;
use Tests\TestCase;

class P1SpjBundledTemplateTest extends TestCase
{
    public function test_spj_services_resolve_and_generate_from_bundled_resources_when_storage_templates_absent(): void
    {
        $emptyStorage = sys_get_temp_dir().DIRECTORY_SEPARATOR.'spj-empty-storage-'.uniqid('', true);
        mkdir($emptyStorage, 0755, true);

        $originalStorage = $this->app->storagePath();
        $this->app->useStoragePath($emptyStorage);

        $generatedFiles = [];

        try {
            $this->assertFileDoesNotExist(storage_path('app/templates/SPJDIPA.xlsx'));
            $this->assertFileDoesNotExist(storage_path('app/templates/Folu.xlsx'));

            $dipaService = new SpjDipaExcelService();
            $dipaProp = new ReflectionProperty(SpjDipaExcelService::class, 'templatePath');
            $dipaProp->setAccessible(true);
            $this->assertSame(resource_path('templates/spj/SPJDIPA.xlsx'), $dipaProp->getValue($dipaService));

            $dipaOut = $dipaService->generate([
                'tipe_anggaran' => 'DIPA',
                'nomor_spt' => 'ST.001/K.18/TU/KSA.02.02/B/12/2026',
                'nama_kegiatan' => 'Uji Bundled Template SPJ DIPA',
                'recipients' => [
                    [
                        'id' => 'emp-1',
                        'name' => 'Pegawai Uji',
                        'nip' => '199001012020011001',
                        'rank' => 'Penata (III/c)',
                        'position' => 'PEH',
                    ],
                ],
            ]);
            $generatedFiles[] = $dipaOut;
            $this->assertFileExists($dipaOut);
            $this->assertStringStartsWith("PK\x03\x04", (string) file_get_contents($dipaOut, false, null, 0, 4));

            $foluService = new SpjFoluExcelService();
            $foluProp = new ReflectionProperty(SpjFoluExcelService::class, 'templatePath');
            $foluProp->setAccessible(true);
            $this->assertSame(resource_path('templates/spj/Folu.xlsx'), $foluProp->getValue($foluService));

            $foluOut = $foluService->generate([
                'tipe_anggaran' => 'FOLU',
                'nomor_spt' => 'ST.002/K.18/TU/FOLU/B/12/2026',
                'nama_kegiatan' => 'Uji Bundled Template SPJ FOLU',
                'recipients' => [
                    [
                        'id' => 'emp-2',
                        'name' => 'Pegawai Uji FOLU',
                        'nip' => '199102022021012002',
                        'rank' => 'Penata Muda (III/a)',
                        'position' => 'Polhut',
                        'type' => 'pegawai',
                        'accountNo' => '12345678901234',
                    ],
                ],
            ]);
            $generatedFiles[] = $foluOut;
            $this->assertFileExists($foluOut);
            $this->assertStringStartsWith("PK\x03\x04", (string) file_get_contents($foluOut, false, null, 0, 4));
        } finally {
            foreach ($generatedFiles as $file) {
                if (is_string($file) && file_exists($file)) {
                    @unlink($file);
                }
            }
            $this->app->useStoragePath($originalStorage);
            @rmdir($emptyStorage);
        }
    }
}
