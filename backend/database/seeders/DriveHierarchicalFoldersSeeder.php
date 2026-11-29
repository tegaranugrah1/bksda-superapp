<?php

namespace Database\Seeders;

use App\Constants\BksdaConstants;
use App\Models\DriveFolder;
use App\Models\DriveUnit;
use App\Models\User;
use Illuminate\Database\Seeder;

class DriveHierarchicalFoldersSeeder extends Seeder
{
    public function run(): void
    {
        $superAdminId = User::where('role', 'super_admin')->value('id') ?: (User::value('id') ?: 1);

        // 1. Pastikan 4 Unit Utama terdaftar
        $units = [
            1 => ['name' => 'Balai BKSDA Kalimantan Timur', 'slug' => 'balai-samarinda'],
            2 => ['name' => 'Seksi Konservasi Wilayah I Berau', 'slug' => 'skw-1-berau'],
            3 => ['name' => 'Seksi Konservasi Wilayah II Tenggarong', 'slug' => 'skw-2-tenggarong'],
            4 => ['name' => 'Seksi Konservasi Wilayah III Balikpapan', 'slug' => 'skw-3-balikpapan'],
        ];

        foreach ($units as $id => $u) {
            DriveUnit::updateOrCreate(
                ['id' => $id],
                ['name' => $u['name'], 'slug' => $u['slug']]
            );
        }

        // JANGAN hapus unit seksi tambahan ID > 4 yang dibuat dari UI Master Lokasi

        $locationsByCode = \App\Modules\Bmn\Models\Location::whereNotNull('code')
            ->get()
            ->keyBy('code');

        // 2. Buat Folder Umum di bawah Balai & SKW I, II, III terlebih dahulu agar scope = 'general'
        $generalFolders = [
            1 => ['name' => 'Berkas Umum & Koordinasi Balai', 'code' => 'balai-samarinda'],
            2 => ['name' => 'Berkas Umum & Koordinasi SKW I', 'code' => 'skw-1-berau'],
            3 => ['name' => 'Berkas Umum & Koordinasi SKW II', 'code' => 'skw-2-tenggarong'],
            4 => ['name' => 'Berkas Umum & Koordinasi SKW III', 'code' => 'skw-3-balikpapan'],
        ];

        foreach ($generalFolders as $unitId => $meta) {
            $loc = $locationsByCode->get($meta['code']);
            DriveFolder::firstOrCreate([
                'unit_id' => $unitId,
                'parent_id' => null,
                'name' => $meta['name'],
            ], [
                'location_id' => $loc?->id,
                'user_id' => $superAdminId,
                'is_restricted' => false,
                'folder_scope' => 'general',
                'color' => '#64748B',
            ]);
        }

        // Sinkronkan hierarki Master Lokasi (SSoT) agar kode, parent_id, dan drive_unit_id terisi lengkap.
        \App\Modules\Bmn\Models\Location::syncHierarchyAndBackfill();

        // 3. Sinkronkan Folder Ruangan Balai (SSoT Master Lokasi; fallback BksdaConstants hanya bila kosong)
        $roomLocations = \App\Modules\Bmn\Models\Location::where('location_type', \App\Modules\Bmn\Models\Location::TYPE_ROOM)
            ->orderBy('id')
            ->get();

        if ($roomLocations->isNotEmpty()) {
            foreach ($roomLocations as $loc) {
                $loc->syncDriveFolder($superAdminId);
            }
        } else {
            foreach (BksdaConstants::BALAI_ROOMS as $roomCode => $roomName) {
                $folder = DriveFolder::withTrashed()
                    ->where('unit_id', 1)
                    ->whereNull('parent_id')
                    ->where(function ($q) use ($roomCode, $roomName) {
                        $q->where('room_code', $roomCode)->orWhere('name', $roomName);
                    })
                    ->first();

                if (! $folder) {
                    DriveFolder::create([
                        'unit_id' => 1,
                        'location_id' => null,
                        'user_id' => $superAdminId,
                        'parent_id' => null,
                        'name' => $roomName,
                        'is_restricted' => false,
                        'folder_scope' => 'ruangan',
                        'room_code' => $roomCode,
                        'color' => '#059669',
                    ]);
                }
            }
        }

        // 4. Sinkronkan Folder Resor di bawah SKW I, II, III (SSoT Master Lokasi; fallback BksdaConstants hanya bila kosong)
        $resorLocations = \App\Modules\Bmn\Models\Location::where('location_type', \App\Modules\Bmn\Models\Location::TYPE_RESOR)
            ->orderBy('id')
            ->get();

        if ($resorLocations->isNotEmpty()) {
            foreach ($resorLocations as $loc) {
                $loc->syncDriveFolder($superAdminId);
            }
        } else {
            foreach (BksdaConstants::RESORS as $resorCode => $resor) {
                DriveFolder::firstOrCreate([
                    'unit_id' => $resor['unit_id'],
                    'parent_id' => null,
                    'resor_code' => $resorCode,
                ], [
                    'location_id' => null,
                    'name' => $resor['name'],
                    'user_id' => $superAdminId,
                    'is_restricted' => true,
                    'folder_scope' => 'resor',
                    'color' => '#10B981',
                ]);
            }
        }

        // 5. Folder Non-Organisasi untuk lampiran Formulir DeReporting (scope 'submission', bukan ruangan/resor)
        DriveFolder::firstOrCreate([
            'unit_id' => 1,
            'parent_id' => null,
            'name' => 'Formulir DeReporting',
        ], [
            'location_id' => null,
            'user_id' => $superAdminId,
            'is_restricted' => false,
            'folder_scope' => 'submission',
            'room_code' => null,
            'resor_code' => null,
            'color' => '#10B981',
        ]);

        \App\Modules\Bmn\Models\Location::syncHierarchyAndBackfill();
    }
}
