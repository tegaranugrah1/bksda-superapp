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
        $this->ensureCmsAdmin($request);

        $query = Buku::with('jenis:id,nama')->latest();

        $this->applyCmsSearch($query, $request, ['judul']);

        return response()->json($query->paginate(20));
    }
}
