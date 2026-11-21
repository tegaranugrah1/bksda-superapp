<?php

namespace App\Modules\CMS\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Modules\CMS\Models\Website;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class WebsiteController extends Controller
{
    /** Website bersifat Singleton — hanya 1 baris */
    public function show()
    {
        $data = Website::firstOrCreate([], ['nama_instansi' => 'BKSDA']);

        return response()->json(['data' => $data]);
    }

    public function update(Request $request)
    {
        if (! $request->user()?->isAdminFor('cms')) {
            abort(403, 'Hanya Admin CMS yang dapat mengubah pengaturan website.');
        }

        $request->validate([
            'logo' => 'nullable|image|mimes:jpg,jpeg,png,webp|extensions:jpg,jpeg,png,webp|max:5120',
            'favicon' => 'nullable|file|mimes:jpg,jpeg,png,webp,ico|extensions:jpg,jpeg,png,webp,ico|max:1024',
        ]);

        $website = Website::firstOrCreate([], ['nama_instansi' => 'BKSDA']);
        $data = $request->only($website->getFillable());

        // Handle logo dan favicon
        foreach (['logo' => 'logo_path', 'favicon' => 'favicon_path'] as $input => $col) {
            if ($request->hasFile($input)) {
                $file = $request->file($input);
                $ext = strtolower($file->extension() ?: $file->getClientOriginalExtension());
                $filename = Str::uuid().'.'.$ext;
                $data[$col] = $file->storeAs('private/cms', $filename);
            }
        }

        $website->update($data);

        return response()->json(['message' => 'Pengaturan website berhasil diperbarui.', 'data' => $website]);
    }
}
