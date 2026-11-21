<?php

namespace App\Modules\CMS\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Modules\CMS\Models\Buku;
use App\Modules\CMS\Traits\AdminCrudTrait;
use Illuminate\Http\Request;

class BukuController extends Controller
{
    use AdminCrudTrait;

    protected string $model = Buku::class;

    /** Override index: Eager load jenis publikasi */
    public function index(Request $request)
    {
        $query = Buku::with('jenis:id,nama')->latest();

        if ($request->filled('search')) {
            $likeOp = \Illuminate\Support\Facades\DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
            $escaped = addcslashes(mb_substr(trim((string) $request->search), 0, 100), '%_\\');
            $query->where('judul', $likeOp, "%{$escaped}%");
        }

        return response()->json($query->paginate(20));
    }
}
