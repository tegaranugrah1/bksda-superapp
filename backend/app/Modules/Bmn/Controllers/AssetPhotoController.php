<?php

namespace App\Modules\Bmn\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Bmn\Models\Asset;
use App\Modules\Bmn\Models\AssetUpdate;
use App\Support\Security\UploadValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use ZipArchive;

class AssetPhotoController extends Controller
{
    private const VALID_TYPES = ['depan', 'belakang', 'kiri', 'kanan', 'lokasi', 'bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2'];

    /**
     * Upload a photo for a specific side.
     */
    public function upload(Request $request, string $assetId): JsonResponse
    {
        $request->validate([
            'photo' => UploadValidationRules::image(),
            'type' => 'required|in:' . implode(',', self::VALID_TYPES),
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'location_note' => ['nullable', 'string', 'max:500'],
        ]);

        $asset = Asset::findOrFail($assetId);
        $type = $request->input('type');
        $column = "foto_{$type}_path";
        $oldPath = $asset->$column;

        // Store new photo — organized per asset folder
        $isPrivate = in_array($type, ['bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2']);
        $prefix = $isPrivate ? 'private/bmn-documents/' : 'bmn-photos/';
        $folder = $prefix . Str::slug($asset->nama_barang) . '-' . $asset->nup;
        $filename = Str::slug($asset->nama_barang) . "_{$asset->nup}_{$type}_" . Str::uuid() . '.' . $request->file('photo')->extension();
        $path = $request->file('photo')->storeAs($folder, $filename);
        abort_if($path === false, 500, 'Foto gagal disimpan. Foto sebelumnya tetap dipertahankan.');

        $assetUpdate = [$column => $path];
        if ($request->filled('latitude')) {
            $assetUpdate['foto_geotag_latitude'] = $request->input('latitude');
        }
        if ($request->filled('longitude')) {
            $assetUpdate['foto_geotag_longitude'] = $request->input('longitude');
        }
        if ($request->filled('location_note')) {
            $assetUpdate['foto_geotag_location_note'] = $request->input('location_note');
        }

        $asset->update($assetUpdate);

        // Log to history
        AssetUpdate::create([
            'asset_id' => $asset->id,
            'user_id' => $request->user()->id,
            'field_changed' => $column,
            'old_value' => $oldPath,
            'new_value' => $path,
            'alasan_perubahan' => 'Upload foto ' . $type,
        ]);

        if ($oldPath && $oldPath !== $path) {
            Storage::disk()->delete($oldPath);
        }

        $url = "/api/bmn/assets/{$asset->id}/photo/{$type}/view";

        $payload = [
            'path' => $path,
            'url' => $url,
            'type' => $type,
            'latitude' => $assetUpdate['foto_geotag_latitude'] ?? $asset->foto_geotag_latitude,
            'longitude' => $assetUpdate['foto_geotag_longitude'] ?? $asset->foto_geotag_longitude,
            'location_note' => $assetUpdate['foto_geotag_location_note'] ?? $asset->foto_geotag_location_note,
        ];

        return response()->json([
            'data' => $payload,
            'message' => 'Foto berhasil diupload.',
            'path' => $path,
            'url' => $url,
        ]);
    }

    /**
     * Update geotag: accept file upload OR external URL (hybrid).
     */
    public function updateGeotag(Request $request, string $assetId): JsonResponse
    {
        $request->validate([
            'photo' => UploadValidationRules::image(required: false),
            'url' => ['nullable', 'url:http,https', 'max:2048'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'location_note' => ['nullable', 'string', 'max:500'],
        ]);

        if (!$request->hasFile('photo') && !$request->filled('url')) {
            return response()->json([
                'message' => 'Harus menyertakan file foto atau URL.',
            ], 422);
        }

        if ($request->filled('url') && ! self::isSafeExternalGeotagUrl((string) $request->input('url'))) {
            return response()->json(['message' => 'URL foto geotag harus mengarah ke host publik yang valid (bukan alamat jaringan internal).'], 422);
        }

        $asset = Asset::findOrFail($assetId);
        $oldUrl = $asset->foto_geotag_url;
        $oldPath = $asset->foto_geotag_path;

        if ($request->hasFile('photo')) {
            $folder = 'bmn-photos/' . Str::slug($asset->nama_barang) . '-' . $asset->nup;
            $filename = Str::slug($asset->nama_barang) . "_{$asset->nup}_geotag_" . Str::uuid() . '.' . $request->file('photo')->extension();
            $path = $request->file('photo')->storeAs($folder, $filename);
            abort_if($path === false, 500, 'Foto gagal disimpan. Foto sebelumnya tetap dipertahankan.');

            $asset->update([
                'foto_geotag_path' => $path,
                'foto_geotag_url' => null,
                'foto_geotag_latitude' => $request->input('latitude'),
                'foto_geotag_longitude' => $request->input('longitude'),
                'foto_geotag_location_note' => $request->input('location_note'),
            ]);

            AssetUpdate::create([
                'asset_id' => $asset->id,
                'user_id' => $request->user()->id,
                'field_changed' => 'foto_geotag_path',
                'old_value' => $oldPath,
                'new_value' => $path,
                'alasan_perubahan' => 'Upload foto geotag langsung',
            ]);

            if ($oldPath && $oldPath !== $path) {
                Storage::disk()->delete($oldPath);
            }

            $payload = [
                'source' => 'upload',
                'path' => $path,
                'url' => "/api/bmn/assets/{$asset->id}/photo/geotag/view",
                'latitude' => $asset->fresh()->foto_geotag_latitude !== null ? (float) $asset->fresh()->foto_geotag_latitude : null,
                'longitude' => $asset->fresh()->foto_geotag_longitude !== null ? (float) $asset->fresh()->foto_geotag_longitude : null,
                'location_note' => $asset->fresh()->foto_geotag_location_note,
            ];

            return response()->json([
                'data' => $payload,
                'message' => 'Foto geotag berhasil diupload.',
                'source' => 'upload',
                'path' => $path,
                'url' => $payload['url'],
            ]);
        }

        // External URL mode — delete old local file if switching
        if ($oldPath && Storage::disk()->exists($oldPath)) {
            Storage::disk()->delete($oldPath);
        }

        $asset->update([
            'foto_geotag_url' => $request->input('url'),
            'foto_geotag_path' => null,
            'foto_geotag_latitude' => $request->input('latitude'),
            'foto_geotag_longitude' => $request->input('longitude'),
            'foto_geotag_location_note' => $request->input('location_note'),
        ]);

        AssetUpdate::create([
            'asset_id' => $asset->id,
            'user_id' => $request->user()->id,
            'field_changed' => 'foto_geotag_url',
            'old_value' => $oldUrl,
            'new_value' => $request->input('url'),
            'alasan_perubahan' => 'Update link foto geotag',
        ]);

        $freshAsset = $asset->fresh();
        $payload = [
            'source' => 'url',
            'url' => $request->input('url'),
            'latitude' => $freshAsset->foto_geotag_latitude !== null ? (float) $freshAsset->foto_geotag_latitude : null,
            'longitude' => $freshAsset->foto_geotag_longitude !== null ? (float) $freshAsset->foto_geotag_longitude : null,
            'location_note' => $freshAsset->foto_geotag_location_note,
        ];

        return response()->json([
            'data' => $payload,
            'message' => 'Link foto geotag berhasil disimpan.',
            'source' => 'url',
            'url' => $request->input('url'),
        ]);
    }

    /**
     * Delete a specific photo.
     */
    public function delete(Request $request, string $assetId, string $type): JsonResponse
    {
        if ($type === 'geotag') {
            $asset = Asset::findOrFail($assetId);
            $oldPath = $asset->foto_geotag_path;
            $oldUrl = $asset->foto_geotag_url;

            if ($oldPath && Storage::disk()->exists($oldPath)) {
                Storage::disk()->delete($oldPath);
            }

            $asset->update([
                'foto_geotag_path' => null,
                'foto_geotag_url' => null,
                'foto_geotag_latitude' => null,
                'foto_geotag_longitude' => null,
                'foto_geotag_location_note' => null,
            ]);

            AssetUpdate::create([
                'asset_id' => $asset->id,
                'user_id' => $request->user()->id,
                'field_changed' => 'foto_geotag',
                'old_value' => $oldPath ?? $oldUrl,
                'new_value' => null,
                'alasan_perubahan' => 'Hapus foto geotag',
            ]);

            return response()->json(['message' => 'Foto geotag berhasil dihapus.']);
        }

        if (!in_array($type, self::VALID_TYPES)) {
            return response()->json(['message' => 'Tipe foto tidak valid.'], 422);
        }

        $asset = Asset::findOrFail($assetId);
        if (in_array($type, ['bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2'], true)
            && ! $asset->canUserViewPrivateDocuments(request()->user())) {
            return response()->json(['message' => 'Anda tidak memiliki akses ke foto dokumen kendaraan ini.'], 403);
        }
        $column = "foto_{$type}_path";
        $oldPath = $asset->$column;

        if ($oldPath && Storage::disk()->exists($oldPath)) {
            Storage::disk()->delete($oldPath);
        }

        $asset->update([$column => null]);

        if ($oldPath) {
            AssetUpdate::create([
                'asset_id' => $asset->id,
                'user_id' => $request->user()->id,
                'field_changed' => $column,
                'old_value' => $oldPath,
                'new_value' => null,
                'alasan_perubahan' => 'Hapus foto ' . $type,
            ]);
        }

        return response()->json(['message' => 'Foto berhasil dihapus.']);
    }

    /**
     * Download a single photo with proper filename.
     */
    public function download(string $assetId, string $type)
    {
        if ($type === 'geotag') {
            $asset = Asset::findOrFail($assetId);

            if ($asset->foto_geotag_path && Storage::disk()->exists($asset->foto_geotag_path)) {
                $ext = pathinfo($asset->foto_geotag_path, PATHINFO_EXTENSION);
                $filename = UploadValidationRules::sanitizeFilename(Str::slug($asset->nama_barang) . "_{$asset->nup}_geotag.{$ext}", 'foto-geotag.jpg');
                return response()->streamDownload(function () use ($asset) {
                    echo Storage::disk()->get($asset->foto_geotag_path);
                }, $filename, [
                    'X-Content-Type-Options' => 'nosniff',
                    'Cache-Control' => 'private, no-store, max-age=0',
                    'Referrer-Policy' => 'no-referrer',
                ]);
            }

            if ($asset->foto_geotag_url && (str_starts_with($asset->foto_geotag_url, 'http://') || str_starts_with($asset->foto_geotag_url, 'https://')) && self::isSafeExternalGeotagUrl($asset->foto_geotag_url)) {
                return response()->json(['redirect' => $asset->foto_geotag_url]);
            }

            return response()->json(['message' => 'Foto geotag tidak tersedia.'], 404);
        }

        if (!in_array($type, self::VALID_TYPES)) {
            return response()->json(['message' => 'Tipe foto tidak valid.'], 422);
        }

        $asset = Asset::findOrFail($assetId);
        if (in_array($type, ['bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2'], true)
            && ! $asset->canUserViewPrivateDocuments(request()->user())) {
            return response()->json(['message' => 'Anda tidak memiliki akses ke foto dokumen kendaraan ini.'], 403);
        }
        $column = "foto_{$type}_path";

        if (!$asset->$column || !Storage::disk()->exists($asset->$column)) {
            return response()->json(['message' => 'Foto tidak ditemukan.'], 404);
        }

        $ext = pathinfo($asset->$column, PATHINFO_EXTENSION);
        $filename = UploadValidationRules::sanitizeFilename(Str::slug($asset->nama_barang) . "_{$asset->nup}_{$type}.{$ext}", "foto-{$type}.jpg");

        return response()->streamDownload(function () use ($asset, $column) {
            echo Storage::disk()->get($asset->$column);
        }, $filename, [
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store, max-age=0',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    /**
     * Download all photos as ZIP.
     */
    public function downloadAll(string $assetId)
    {
        $asset = Asset::findOrFail($assetId);
        $entries = [];

        // Include geotag if stored locally
        if ($asset->foto_geotag_path && Storage::disk()->exists($asset->foto_geotag_path)) {
            $ext = pathinfo($asset->foto_geotag_path, PATHINFO_EXTENSION);
            $entries[] = [
                'storage_path' => $asset->foto_geotag_path,
                'name' => UploadValidationRules::sanitizeFilename(Str::slug($asset->nama_barang) . "_{$asset->nup}_geotag.{$ext}", 'foto-geotag.jpg'),
            ];
        }

        $canIncludePrivateDocs = $asset->canUserViewPrivateDocuments(request()->user());

        foreach (self::VALID_TYPES as $type) {
            if (! $canIncludePrivateDocs && in_array($type, ['bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2'], true)) {
                continue;
            }
            $column = "foto_{$type}_path";
            if ($asset->$column && Storage::disk()->exists($asset->$column)) {
                $ext = pathinfo($asset->$column, PATHINFO_EXTENSION);
                $entries[] = [
                    'storage_path' => $asset->$column,
                    'name' => UploadValidationRules::sanitizeFilename(Str::slug($asset->nama_barang) . "_{$asset->nup}_{$type}.{$ext}", "foto-{$type}.jpg"),
                ];
            }
        }

        if (empty($entries)) {
            return response()->json(['message' => 'Tidak ada foto untuk diunduh.'], 404);
        }

        $zipName = UploadValidationRules::sanitizeFilename(Str::slug($asset->nama_barang) . "_{$asset->nup}_Foto.zip", 'foto-aset.zip');
        $tempFilename = 'asset_photos_' . bin2hex(random_bytes(8)) . '.zip';
        $zipPath = storage_path("app/temp/{$tempFilename}");

        // Ensure temp directory exists
        if (!is_dir(storage_path('app/temp'))) {
            mkdir(storage_path('app/temp'), 0755, true);
        }

        $zip = new ZipArchive();
        $zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);

        // Stream each file from storage directly into ZIP without disk leaks
        foreach ($entries as $entry) {
            $zip->addFromString($entry['name'], Storage::disk()->get($entry['storage_path']));
        }

        $zip->close();

        // Clean up temp files after sending
        return response()->download($zipPath, $zipName, [
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store, max-age=0',
            'Referrer-Policy' => 'no-referrer',
        ])->deleteFileAfterSend(true);
    }

    /**
     * View a photo inline with correct content-type.
     */
    public function view(string $assetId, string $type)
    {
        if ($type === 'geotag') {
            $asset = Asset::findOrFail($assetId);

            if ($asset->foto_geotag_path && Storage::disk()->exists($asset->foto_geotag_path)) {
                $file = Storage::disk()->get($asset->foto_geotag_path);
                $rawMime = Storage::disk()->mimeType($asset->foto_geotag_path) ?: 'image/jpeg';
                $mime = in_array($rawMime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], true) ? $rawMime : 'image/jpeg';
                return response($file, 200)
                    ->header('Content-Type', $mime)
                    ->header('X-Content-Type-Options', 'nosniff')
            ->header('Cache-Control', 'private, no-store')
            ->header('Referrer-Policy', 'no-referrer');
            }

            if ($asset->foto_geotag_url && (str_starts_with($asset->foto_geotag_url, 'http://') || str_starts_with($asset->foto_geotag_url, 'https://')) && self::isSafeExternalGeotagUrl($asset->foto_geotag_url)) {
                return redirect()->away($asset->foto_geotag_url)
                    ->header('Cache-Control', 'private, no-store')
                    ->header('Referrer-Policy', 'no-referrer');
            }

            return response()->json(['message' => 'Foto geotag tidak tersedia.'], 404);
        }

        if (!in_array($type, self::VALID_TYPES)) {
            return response()->json(['message' => 'Tipe foto tidak valid.'], 422);
        }

        $asset = Asset::findOrFail($assetId);
        if (in_array($type, ['bpkb_1', 'bpkb_2', 'bpkb_3', 'bpkb_4', 'stnk_1', 'stnk_2'], true)
            && ! $asset->canUserViewPrivateDocuments(request()->user())) {
            return response()->json(['message' => 'Anda tidak memiliki akses ke foto dokumen kendaraan ini.'], 403);
        }
        $column = "foto_{$type}_path";

        if (!$asset->$column || !Storage::disk()->exists($asset->$column)) {
            return response()->json(['message' => 'Foto tidak ditemukan.'], 404);
        }

        $file = Storage::disk()->get($asset->$column);
        $rawMime = Storage::disk()->mimeType($asset->$column) ?: 'image/jpeg';
        $mime = in_array($rawMime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], true) ? $rawMime : 'image/jpeg';

        return response($file, 200)
            ->header('Content-Type', $mime)
            ->header('X-Content-Type-Options', 'nosniff')
            ->header('Cache-Control', 'private, no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }

    private static function isSafeExternalGeotagUrl(?string $url): bool
    {
        if (! $url || ! filter_var($url, FILTER_VALIDATE_URL)) {
            return false;
        }
        $parts = parse_url($url);
        if ($parts === false || isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower(rtrim(trim((string) ($parts['host'] ?? ''), '[]'), '.'));
        if (
            ! in_array($scheme, ['http', 'https'], true)
            || $host === ''
            || $host === 'localhost'
            || str_ends_with($host, '.localhost')
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.internal')
            || str_ends_with($host, '.arpa')
        ) {
            return false;
        }

        if (str_starts_with($host, '::ffff:') && filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $packed = inet_pton($host);
            if ($packed === false || strlen($packed) !== 16) {
                return false;
            }
            $mappedIpv4 = inet_ntop(substr($packed, 12));
            return $mappedIpv4 !== false
                && filter_var($mappedIpv4, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }

        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }

        if (preg_match('/^(?:0x[0-9a-f]+|0[0-7]+|\d+(?:\.\d+){0,2})$/i', $host) || ip2long($host) !== false) {
            return false;
        }

        return true;
    }
}
