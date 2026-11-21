<?php

namespace App\Modules\CMS\Traits;

use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * TRAIT SERBAGUNA UNTUK ADMIN CRUD
 *
 * Cara Penggunaan:
 * 1. Di Controller, tulis: use AdminCrudTrait;
 * 2. Buat properti: protected string $model = \App\Modules\CMS\Models\Profil::class;
 * 3. (Opsional) Override metode jika butuh logika khusus.
 */
trait AdminCrudTrait
{
    /**
     * GET — Daftar semua data (termasuk draft, karena ini Admin)
     */
    public function index(Request $request)
    {
        $query = $this->model::query()->latest();

        if ($request->filled('search')) {
            // Cari di kolom 'judul' atau 'nama' (keduanya umum di CMS)
            $likeOp = \Illuminate\Support\Facades\DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
            $escaped = addcslashes(mb_substr(trim((string) $request->search), 0, 100), '%_\\');
            $query->where(function ($q) use ($likeOp, $escaped) {
                $q->where('judul', $likeOp, "%{$escaped}%")
                    ->orWhere('nama', $likeOp, "%{$escaped}%");
            });
        }

        return response()->json($query->paginate(20));
    }

    /**
     * GET — Detail satu data
     */
    public function show(string $id)
    {
        $record = $this->model::findOrFail($id);

        return response()->json(['data' => $record]);
    }

    /**
     * POST — Buat data baru
     */
    public function store(Request $request)
    {
        $this->ensureCmsAdmin($request);

        $modelInstance = new $this->model;
        $data = $request->only($modelInstance->getFillable());

        // Auto-generate slug jika ada kolom 'judul'
        if (isset($data['judul']) && ! isset($data['slug'])) {
            $data['slug'] = Str::slug($data['judul']).'-'.Str::random(5);
        }

        // Handle file upload jika ada
        $data = $this->handleFileUpload($request, $data);

        $record = $this->model::create($data);

        return response()->json([
            'message' => 'Data berhasil ditambahkan.',
            'data' => $record,
        ], 201);
    }

    /**
     * PUT — Perbarui data
     */
    public function update(Request $request, string $id)
    {
        $this->ensureCmsAdmin($request);

        $record = $this->model::findOrFail($id);
        $data = $request->only($record->getFillable());

        // Regenerate slug jika judul berubah
        if (isset($data['judul']) && $data['judul'] !== $record->judul) {
            $data['slug'] = Str::slug($data['judul']).'-'.Str::random(5);
        }

        $data = $this->handleFileUpload($request, $data);
        $record->update($data);

        return response()->json([
            'message' => 'Data berhasil diperbarui.',
            'data' => $record,
        ]);
    }

    /**
     * DELETE — Hapus Lunak (SoftDelete)
     */
    public function destroy(string $id)
    {
        $this->ensureCmsAdmin(request());

        $record = $this->model::findOrFail($id);

        try {
            $record->delete();

            return response()->json(['message' => 'Data berhasil dihapus.']);
        } catch (\Exception $e) {
            return response()->json([
                'error' => 'Data tidak dapat dihapus karena masih terkait data lain.',
            ], 422);
        }
    }

    protected function ensureCmsAdmin(Request $request): void
    {
        if (! $request->user()?->isAdminFor('cms')) {
            abort(403, 'Hanya Admin CMS yang dapat mengubah konten.');
        }
    }

    /**
     * Pemroses File Upload Otomatis
     * Mendeteksi field umum: thumbnail, file, foto, cover, logo
     */
    protected function handleFileUpload(Request $request, array $data): array
    {
        $this->validateCmsUploads($request);

        $fileFields = [
            'thumbnail' => 'thumbnail_path',
            'file' => 'file_path',
            'foto' => 'foto_path',
            'cover' => 'cover_path',
            'logo' => 'logo_path',
            'favicon' => 'favicon_path',
        ];

        foreach ($fileFields as $inputName => $dbColumn) {
            if ($request->hasFile($inputName)) {
                $file = $request->file($inputName);
                $ext = strtolower($file->extension() ?: $file->getClientOriginalExtension());
                $filename = Str::uuid().'.'.$ext;
                $path = $file->storeAs('cms', $filename);
                $data[$dbColumn] = $path;
            }
        }

        return $data;
    }

    protected function validateCmsUploads(Request $request): void
    {
        $rules = [
            'thumbnail' => 'nullable|image|mimes:jpg,jpeg,png,webp|extensions:jpg,jpeg,png,webp|max:5120',
            'foto' => 'nullable|image|mimes:jpg,jpeg,png,webp|extensions:jpg,jpeg,png,webp|max:5120',
            'cover' => 'nullable|image|mimes:jpg,jpeg,png,webp|extensions:jpg,jpeg,png,webp|max:5120',
            'logo' => 'nullable|image|mimes:jpg,jpeg,png,webp|extensions:jpg,jpeg,png,webp|max:5120',
            'favicon' => 'nullable|file|mimes:jpg,jpeg,png,webp,ico|extensions:jpg,jpeg,png,webp,ico|max:1024',
            'file' => 'nullable|file|mimes:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png,webp|extensions:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png,webp|max:10240',
        ];

        $activeRules = [];
        foreach (array_keys($rules) as $field) {
            if ($request->hasFile($field)) {
                $activeRules[$field] = $rules[$field];
            }
        }

        if ($activeRules !== []) {
            $request->validate($activeRules);
        }
    }
}
