<?php

namespace App\Modules\CMS\Traits;

use App\Support\Security\LikePattern;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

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
        $this->ensureCmsAdmin($request);

        $query = $this->model::query()->latest();
        $this->applyCmsSearch($query, $request);

        return response()->json($query->paginate(20));
    }

    /**
     * GET — Detail satu data
     */
    public function show(string $id)
    {
        $this->ensureCmsAdmin(request());
        $this->ensureValidUuid($id);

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
        $data = $this->sanitizeCmsPayload($request, $modelInstance->getFillable());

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
        $this->ensureValidUuid($id);

        $record = $this->model::findOrFail($id);
        $data = $this->sanitizeCmsPayload($request, $record->getFillable());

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
        $this->ensureValidUuid($id);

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

    protected function applyCmsSearch($query, Request $request, array $columns = []): void
    {
        $rawSearch = $request->query('search');
        if (! is_string($rawSearch) || trim($rawSearch) === '') {
            return;
        }

        $modelInstance = new $this->model;
        $searchColumns = $columns !== []
            ? $columns
            : array_values(array_intersect(['judul', 'nama', 'nama_lokal', 'nama_latin', 'label'], $modelInstance->getFillable()));

        if ($searchColumns === []) {
            return;
        }

        $likeOp = LikePattern::operator();
        $pattern = LikePattern::contains($rawSearch);

        $query->where(function ($q) use ($searchColumns, $likeOp, $pattern) {
            foreach ($searchColumns as $index => $col) {
                $method = $index === 0 ? 'whereRaw' : 'orWhereRaw';
                $q->$method("{$col} {$likeOp} ? ESCAPE '!'", [$pattern]);
            }
        });
    }

    protected function ensureValidUuid(string $id): void
    {
        if (! Str::isUuid($id)) {
            abort(404, 'Resource tidak ditemukan.');
        }
    }

    protected function sanitizeCmsPayload(Request $request, array $fillable): array
    {
        $protected = ['thumbnail_path', 'file_path', 'foto_path', 'cover_path', 'logo_path', 'favicon_path', 'user_id', 'views_count'];
        $data = $request->only(array_values(array_diff($fillable, $protected)));

        foreach (['url', 'youtube_url', 'facebook', 'instagram', 'youtube', 'twitter'] as $field) {
            if (! array_key_exists($field, $data) || $data[$field] === null || trim((string) $data[$field]) === '') {
                continue;
            }

            $value = trim((string) $data[$field]);
            if (preg_match('/^\s*(?:javascript|data|vbscript):/i', $value) === 1
                || str_starts_with($value, '//')
                || ! (str_starts_with($value, 'http://') || str_starts_with($value, 'https://') || str_starts_with($value, '/') || str_starts_with($value, '#'))) {
                throw ValidationException::withMessages([
                    $field => 'Format URL tidak aman atau tidak valid.',
                ]);
            }

            $data[$field] = $value;
        }

        return $data;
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
