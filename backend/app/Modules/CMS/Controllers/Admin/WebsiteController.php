<?php

namespace App\Modules\CMS\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Modules\CMS\Models\Website;
use App\Modules\CMS\Traits\AdminCrudTrait;
use Illuminate\Http\Request;

class WebsiteController extends Controller
{
    use AdminCrudTrait;

    protected string $model = Website::class;

    /** Website bersifat Singleton — hanya 1 baris */
    public function show()
    {
        $this->ensureCmsAdmin(request());

        $data = Website::first() ?? new Website(['nama_instansi' => 'BKSDA']);

        return response()->json(['data' => $data]);
    }

    public function update(Request $request)
    {
        $this->ensureCmsAdmin($request);

        $website = Website::first() ?? Website::firstOrCreate([], ['nama_instansi' => 'BKSDA']);
        $data = $this->sanitizeCmsPayload($request, $website->getFillable());
        $data = $this->handleFileUpload($request, $data);

        $website->update($data);

        return response()->json(['message' => 'Pengaturan website berhasil diperbarui.', 'data' => $website]);
    }
}
