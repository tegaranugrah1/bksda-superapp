<?php

namespace App\Modules\DeReporting\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\DeReporting\Models\Anggaran;
// Panggil seluruh 7 Jaringan Otak Eloquent
use App\Modules\DeReporting\Models\Bidang;
use App\Modules\DeReporting\Models\Jenis;
use App\Modules\DeReporting\Models\JenisData;
use App\Modules\DeReporting\Models\Kategori;
use App\Modules\DeReporting\Models\Koordinator;
use App\Modules\DeReporting\Models\Tahun;
use Illuminate\Http\Request;

class MasterDataController extends Controller
{
    /**
     * Kunci Rahasia Pemetaan Tipe Permintaan ke Kelas Model.
     * Jika Frontend meminta 'bidang', Laravel akan memanggil Model Bidang::class.
     */
    private array $modelMap = [
        'tahun' => Tahun::class,
        'bidang' => Bidang::class,
        'jenis' => Jenis::class,
        'kategori' => Kategori::class,
        'jenis-data' => JenisData::class,
        'koordinator' => Koordinator::class,
        'anggaran' => Anggaran::class,
    ];

    /**
     * Resolver Mesin: Memvalidasi apakah tipe data yang diminta aman.
     */
    private function resolveModel(string $type): string
    {
        if (! array_key_exists($type, $this->modelMap)) {
            abort(404, "Tipe Master Data '{$type}' tidak dikenali oleh sistem BKSDA.");
        }

        return $this->modelMap[$type];
    }

    private function validateMasterPayload(Request $request, string $type, bool $isUpdate = false): array
    {
        $req = $isUpdate ? 'sometimes|required' : 'required';
        $rules = match ($type) {
            'tahun' => [
                'tahun' => "{$req}|string|max:20",
                'is_active' => 'nullable|boolean',
            ],
            'jenis' => [
                'nama' => "{$req}|string|max:255",
                'bidang_id' => "{$req}|uuid|exists:dr_bidang,id",
            ],
            'kategori' => [
                'nama' => "{$req}|string|max:255",
                'jenis_id' => "{$req}|uuid|exists:dr_jenis,id",
            ],
            'jenis-data' => [
                'nama' => "{$req}|string|max:255",
                'kategori_id' => "{$req}|uuid|exists:dr_kategori,id",
                'koordinator_id' => 'nullable|uuid|exists:dr_koordinator,id',
            ],
            default => [
                'nama' => "{$req}|string|max:255",
            ],
        };

        return $request->validate($rules);
    }

    /**
     * GET /api/dereporting/master/{type}
     * Membaca Daftar Master Data (Bersifat Publik untuk Dropdown Form Eksternal)
     */
    public function index(Request $request, string $type)
    {
        $modelClass = $this->resolveModel($type);
        $query = $modelClass::query();

        foreach (['bidang_id', 'jenis_id', 'kategori_id'] as $fk) {
            if ($request->filled($fk)) {
                $val = (string) $request->input($fk);
                if (! \Illuminate\Support\Str::isUuid($val)) {
                    return response()->json(['data' => []]);
                }
                $query->where($fk, $val);
            }
        }

        // Jika Frontend memaksa tanpa Paging (Untuk Dropdown <select>)
        if ($request->query('paginate') === 'false') {
            return response()->json([
                'data' => $query->latest()->limit(500)->get(),
            ]);
        }

        // Output Default Wajib Paging sesuai Project Rule 3.1
        $requestedPerPage = (int) $request->query('per_page', 15);
        $perPage = min(max(1, $requestedPerPage), 100);

        return response()->json($query->latest()->paginate($perPage));
    }

    /**
     * POST /api/dereporting/master/{type}
     * Menambah Master Data (Terkunci Auth & Admin)
     */
    public function store(Request $request, string $type)
    {
        $modelClass = $this->resolveModel($type);
        $fillableAttributes = $this->validateMasterPayload($request, $type, false);

        $record = $modelClass::create($fillableAttributes);

        return response()->json([
            'message' => "Master Data {$type} berhasil diciptakan.",
            'data' => $record,
        ], 201);
    }

    /**
     * PUT /api/dereporting/master/{type}/{id}
     * Mengubah Master Data (Terkunci Auth & Admin)
     */
    public function update(Request $request, string $type, string $id)
    {
        $modelClass = $this->resolveModel($type);
        $record = $modelClass::findOrFail($id);

        $fillableAttributes = $this->validateMasterPayload($request, $type, true);
        $record->update($fillableAttributes);

        return response()->json([
            'message' => "Master Data {$type} berhasil dimutakhirkan.",
            'data' => $record,
        ]);
    }

    /**
     * DELETE /api/dereporting/master/{type}/{id}
     * Menghapus Master Data (Terkunci Auth & Admin)
     */
    public function destroy(string $type, string $id)
    {
        $modelClass = $this->resolveModel($type);
        $record = $modelClass::findOrFail($id);

        try {
            $record->delete(); // Akan memicu SoftDeletes jika tersetting

            return response()->json([
                'message' => "Master Data {$type} telah diputihkan.",
            ]);
        } catch (\Exception $e) {
            // Menangkap potensi Error Integrity Constraint (onDelete restrict dari Issue 077)
            return response()->json([
                'error' => 'Restriction Protocol',
                'message' => "Tidak dapat menghapus data {$type} ini karena masih terkait dengan laporan masyarakat.",
            ], 422);
        }
    }
}
