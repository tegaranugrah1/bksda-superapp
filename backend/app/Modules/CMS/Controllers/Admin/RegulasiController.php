<?php

namespace App\Modules\CMS\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Modules\CMS\Models\Regulasi;
use App\Modules\CMS\Traits\AdminCrudTrait;
use Illuminate\Http\Request;

class RegulasiController extends Controller
{
    use AdminCrudTrait;

    protected string $model = Regulasi::class;

    /** Override index: Eager load jenis + filter tahun */
    public function index(Request $request)
    {
        $this->ensureCmsAdmin($request);

        $query = Regulasi::with('jenis:id,nama')->latest();

        $this->applyCmsSearch($query, $request, ['judul']);
        if ($request->filled('tahun')) {
            $tahun = filter_var($request->query('tahun'), FILTER_VALIDATE_INT);
            if ($tahun === false) {
                $query->whereRaw('1 = 0');
            } else {
                $query->where('tahun', $tahun);
            }
        }

        return response()->json($query->paginate(20));
    }
}
