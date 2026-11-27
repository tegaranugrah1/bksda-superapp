<?php

namespace Tests\Support\DriveE2E;

use App\Modules\Bmn\Models\Location;
use Illuminate\Support\Facades\DB;

/**
 * Penemuan & validasi topologi organisasi secara dinamis dari Master Lokasi & Drive Units.
 * Zero hardcoded DB IDs / UUIDs — seluruh pencocokan memakai canonical code/slug dan parent_id.
 */
class OrganizationDiscovery
{
    /**
     * @return array{
     *     units_by_slug: array<string, array<string, mixed>>,
     *     offices: array<string, array<string, mixed>>,
     *     resorts: array<string, array<string, mixed>>,
     *     rooms: array<string, array<string, mixed>>,
     *     locations_by_code: array<string, array<string, mixed>>,
     *     folders_by_code: array<string, array<string, mixed>>,
     *     folders_by_location_id: array<string, array<string, mixed>>,
     *     summary: array<string, int>
     * }
     */
    public static function discoverAndValidate(): array
    {
        $units = DB::table('drive_units')->orderBy('id')->get();
        $unitsById = [];
        $unitsBySlug = [];
        foreach ($units as $u) {
            $row = [
                'id' => (int) $u->id,
                'slug' => (string) $u->slug,
                'name' => (string) $u->name,
                'storage_quota_bytes' => (int) $u->storage_quota_bytes,
            ];
            $unitsById[$row['id']] = $row;
            $unitsBySlug[$row['slug']] = $row;
        }

        $locations = DB::table('bmn_locations')
            ->where('is_active', true)
            ->orderBy('location_type')
            ->orderBy('code')
            ->orderBy('name')
            ->get();

        $folders = DB::table('drive_folders')
            ->whereNull('deleted_at')
            ->whereNotNull('location_id')
            ->orderBy('id')
            ->get();

        $foldersByLocId = [];
        $duplicateFolderLocIds = [];
        foreach ($folders as $f) {
            $locId = (string) $f->location_id;
            if (isset($foldersByLocId[$locId])) {
                $duplicateFolderLocIds[] = $locId;
            }
            $foldersByLocId[$locId] = [
                'id' => (int) $f->id,
                'unit_id' => $f->unit_id !== null ? (int) $f->unit_id : null,
                'parent_id' => $f->parent_id !== null ? (int) $f->parent_id : null,
                'name' => (string) $f->name,
                'folder_scope' => $f->folder_scope !== null ? (string) $f->folder_scope : null,
                'resor_code' => $f->resor_code !== null ? (string) $f->resor_code : null,
                'room_code' => $f->room_code !== null ? (string) $f->room_code : null,
                'location_id' => $locId,
                'is_restricted' => (bool) $f->is_restricted,
            ];
        }

        $locationsById = [];
        $locationsByCode = [];
        $duplicateCodes = [];
        $offices = [];
        $resorts = [];
        $rooms = [];

        foreach ($locations as $loc) {
            $code = trim((string) ($loc->code ?? ''));
            if ($code === '') {
                throw new \RuntimeException("Lokasi aktif {$loc->name} ({$loc->id}) tidak memiliki canonical code.");
            }
            if (isset($locationsByCode[$code])) {
                $duplicateCodes[] = $code;
            }
            $entry = [
                'id' => (string) $loc->id,
                'location_type' => (string) $loc->location_type,
                'code' => $code,
                'name' => (string) $loc->name,
                'unit_kerja' => (string) $loc->unit_kerja,
                'parent_id' => $loc->parent_id !== null ? (string) $loc->parent_id : null,
                'drive_unit_id' => $loc->drive_unit_id !== null ? (int) $loc->drive_unit_id : null,
                'is_restricted' => (bool) $loc->is_restricted,
                'unit_slug' => $loc->drive_unit_id !== null && isset($unitsById[(int) $loc->drive_unit_id])
                    ? $unitsById[(int) $loc->drive_unit_id]['slug']
                    : null,
            ];
            $locationsById[$entry['id']] = $entry;
            $locationsByCode[$code] = $entry;

            if (in_array($entry['location_type'], [Location::TYPE_BALAI, Location::TYPE_SEKSI], true)) {
                $offices[$code] = $entry;
            } elseif ($entry['location_type'] === Location::TYPE_RESOR) {
                $resorts[$code] = $entry;
            } elseif ($entry['location_type'] === Location::TYPE_ROOM) {
                $rooms[$code] = $entry;
            }
        }

        $missingFolders = [];
        $foldersByCode = [];
        foreach ($locationsByCode as $code => $entry) {
            if (! isset($foldersByLocId[$entry['id']])) {
                $missingFolders[] = $code;
                continue;
            }
            $foldersByCode[$code] = $foldersByLocId[$entry['id']];
        }

        $invalidParents = [];
        $resortsPerOffice = ['skw-1-berau' => 0, 'skw-2-tenggarong' => 0, 'skw-3-balikpapan' => 0];
        foreach ($resorts as $code => $resort) {
            $parent = $resort['parent_id'] !== null ? ($locationsById[$resort['parent_id']] ?? null) : null;
            if (! $parent || $parent['location_type'] !== Location::TYPE_SEKSI || $parent['drive_unit_id'] !== $resort['drive_unit_id']) {
                $invalidParents[] = $code;
                continue;
            }
            $resortsPerOffice[$parent['code']] = ($resortsPerOffice[$parent['code']] ?? 0) + 1;
        }

        foreach ($rooms as $code => $room) {
            $parent = $room['parent_id'] !== null ? ($locationsById[$room['parent_id']] ?? null) : null;
            if (! $parent || $parent['location_type'] !== Location::TYPE_BALAI || $parent['drive_unit_id'] !== $room['drive_unit_id']) {
                $invalidParents[] = $code;
            }
        }

        $orphanOrgFolders = (int) DB::table('drive_folders')
            ->whereNull('deleted_at')
            ->whereIn('folder_scope', ['ruangan', 'resor'])
            ->whereNull('location_id')
            ->count();

        $summary = [
            'drive_units' => count($unitsBySlug),
            'offices' => count($offices),
            'resorts' => count($resorts),
            'rooms' => count($rooms),
            'total_active_locations' => count($locationsByCode),
            'synced_org_folders' => count($foldersByLocId),
            'orphan_org_folders' => $orphanOrgFolders,
            'skw_1_resorts' => $resortsPerOffice['skw-1-berau'] ?? 0,
            'skw_2_resorts' => $resortsPerOffice['skw-2-tenggarong'] ?? 0,
            'skw_3_resorts' => $resortsPerOffice['skw-3-balikpapan'] ?? 0,
        ];

        $errors = [];
        if ($summary['offices'] !== 4 || $summary['drive_units'] !== 4) {
            $errors[] = "Jumlah kantor/unit harus 4, ditemukan offices={$summary['offices']}, units={$summary['drive_units']}";
        }
        if ($summary['resorts'] !== 14) {
            $errors[] = "Jumlah resor aktif harus 14, ditemukan {$summary['resorts']}";
        }
        if ($summary['rooms'] !== 8) {
            $errors[] = "Jumlah ruangan Balai aktif harus 8, ditemukan {$summary['rooms']}";
        }
        if ($summary['total_active_locations'] !== 26 || $summary['synced_org_folders'] !== 26) {
            $errors[] = "Total lokasi/folder harus 26/26, ditemukan {$summary['total_active_locations']}/{$summary['synced_org_folders']}";
        }
        if ($duplicateCodes !== [] || $duplicateFolderLocIds !== [] || $missingFolders !== [] || $invalidParents !== [] || $orphanOrgFolders !== 0) {
            $errors[] = sprintf(
                'Anomali integritas: dup_codes=%d, dup_folders=%d, missing_folders=%d, invalid_parents=%d, orphan_org=%d',
                count($duplicateCodes),
                count($duplicateFolderLocIds),
                count($missingFolders),
                count($invalidParents),
                $orphanOrgFolders
            );
        }

        if ($errors !== []) {
            throw new \RuntimeException('OrganizationDiscovery gagal validasi: ' . implode(' | ', $errors));
        }

        return [
            'units_by_slug' => $unitsBySlug,
            'offices' => $offices,
            'resorts' => $resorts,
            'rooms' => $rooms,
            'locations_by_code' => $locationsByCode,
            'folders_by_code' => $foldersByCode,
            'folders_by_location_id' => $foldersByLocId,
            'summary' => $summary,
        ];
    }
}
