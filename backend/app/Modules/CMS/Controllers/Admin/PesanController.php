<?php

namespace App\Modules\CMS\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Modules\CMS\Models\Pesan;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class PesanController extends Controller
{
    /** Daftar pesan masuk */
    public function index(Request $request)
    {
        if (! $request->user()?->isAdminFor('cms')) {
            abort(403, 'Hanya Admin CMS yang dapat mengelola pesan.');
        }

        $query = Pesan::latest();

        if ($request->filled('is_read')) {
            $query->where('is_read', $request->boolean('is_read'));
        }

        return response()->json($query->paginate(20));
    }

    /** Tandai sudah dibaca */
    public function markAsRead(string $id)
    {
        if (! request()->user()?->isAdminFor('cms')) {
            abort(403, 'Hanya Admin CMS yang dapat mengelola pesan.');
        }
        if (! Str::isUuid($id)) {
            abort(404);
        }

        $pesan = Pesan::findOrFail($id);
        $pesan->update(['is_read' => true]);

        return response()->json(['message' => 'Pesan ditandai sudah dibaca.', 'data' => $pesan]);
    }

    /** Hapus pesan */
    public function destroy(string $id)
    {
        if (! request()->user()?->isAdminFor('cms')) {
            abort(403, 'Hanya Admin CMS yang dapat mengelola pesan.');
        }
        if (! Str::isUuid($id)) {
            abort(404);
        }

        Pesan::findOrFail($id)->delete();

        return response()->json(['message' => 'Pesan dihapus.']);
    }
}
