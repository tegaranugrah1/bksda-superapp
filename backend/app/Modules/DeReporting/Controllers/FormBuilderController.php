<?php

namespace App\Modules\DeReporting\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\DeReporting\Models\DynamicForm;
use App\Modules\DeReporting\Models\DynamicFormResponse;
use App\Support\Security\DriveAccess;
use App\Support\Security\SpreadsheetSanitizer;
use App\Support\Security\UploadValidationRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FormBuilderController extends Controller
{
    /**
     * GET /api/dereporting/forms
     * Mengambil daftar formulir dinamis
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $query = DynamicForm::with(['driveFolder:id,unit_id'])->withCount('responses')->latest();

        if ($user && ! $user->isAdminFor('dereporting')) {
            $query->where(fn ($q) => $q->where('is_active', true)->orWhere('created_by', $user->id));
        }

        if ($request->filled('search') && is_string($request->search)) {
            $trimmed = mb_substr(trim($request->search), 0, 100);
            if ($trimmed !== '') {
                $pattern = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $trimmed).'%';
                $likeOp = DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
                $query->where(function ($q) use ($pattern, $likeOp) {
                    $q->whereRaw("title {$likeOp} ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("description {$likeOp} ? ESCAPE '!'", [$pattern]);
                });
            }
        }

        if ($request->boolean('all') || $request->get('paginate') === 'false') {
            return response()->json(['data' => $query->limit(200)->get()]);
        }

        return response()->json($query->paginate(20));
    }

    private function resolveCreatorDefaultUnitId(?\App\Models\User $user): int
    {
        if ($user) {
            if (! DriveAccess::isGlobalDriveAdmin($user)) {
                $managed = DriveAccess::managedUnitIds($user);
                if (count($managed) === 1) {
                    return (int) $managed[0];
                }
            }
            $emp = DriveAccess::getEmployee($user);
            if ($emp) {
                $unitId = $emp->location?->effectiveDriveUnitId();
                if ($unitId) {
                    return (int) $unitId;
                }
                if ($slug = \App\Modules\Bmn\Models\Location::resolveUnitSlug($emp->resor, $emp->satuan_kerja)) {
                    $resolved = \App\Models\DriveUnit::where('slug', $slug)->value('id');
                    if ($resolved) {
                        return (int) $resolved;
                    }
                }
            }
        }

        return (int) (\App\Models\DriveUnit::where('slug', 'balai-samarinda')->value('id') ?: (\App\Models\DriveUnit::orderBy('id')->value('id') ?: 1));
    }

    private function resolveDriveFormFolder(string $title, int $parentOwnerId, int $formOwnerId, ?int $preferredUnitId = null): ?array
    {
        try {
            $unit = ($preferredUnitId ? \App\Models\DriveUnit::find($preferredUnitId) : null)
                ?? \App\Models\DriveUnit::where('slug', 'balai-samarinda')->first()
                ?? \App\Models\DriveUnit::find(1);
            $unitId = $unit?->id ?: 1;
            $parentFolder = \App\Models\DriveFolder::firstOrCreate([
                'unit_id' => $unitId,
                'parent_id' => null,
                'name' => 'Formulir DeReporting',
            ], [
                'location_id' => null,
                'user_id' => $parentOwnerId,
                'is_restricted' => false,
                'folder_scope' => 'submission',
                'room_code' => null,
                'resor_code' => null,
                'color' => '#10B981',
            ]);

            $formFolder = \App\Models\DriveFolder::firstOrCreate([
                'unit_id' => $unitId,
                'parent_id' => $parentFolder->id,
                'name' => $title,
            ], [
                'user_id' => $formOwnerId,
                'color' => '#3B82F6',
            ]);

            return ['unit' => $unit, 'folder' => $formFolder];
        } catch (\Throwable $e) {
            return null;
        }
    }
    /**
     * POST /api/dereporting/forms
     * Membuat formulir baru
     */
    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'title' => 'required|string|max:255',
            'slug' => 'nullable|string|max:255|unique:dr_forms,slug',
            'description' => 'nullable|string',
            'fields' => 'nullable|array',
            'is_active' => 'nullable|boolean',
            'owning_unit_id' => 'nullable|integer|exists:drive_units,id',
            'is_global_form' => 'nullable|boolean',
            'closed_at' => 'nullable|date',
            'closed_message' => 'nullable|string|max:500',
        ]);

        $actor = $request->user();
        $isGlobalActor = $actor && (DriveAccess::isGlobalDriveAdmin($actor) || $actor->isAdminFor('dereporting'));
        $isGlobalForm = $request->boolean('is_global_form', false);
        $creatorDefaultUnitId = $this->resolveCreatorDefaultUnitId($actor);
        $balaiDefaultUnitId = (int) (\App\Models\DriveUnit::where('slug', 'balai-samarinda')->value('id') ?: (\App\Models\DriveUnit::orderBy('id')->value('id') ?: 1));
        $requestedUnitId = $request->filled('owning_unit_id')
            ? (int) $request->input('owning_unit_id')
            : ($isGlobalForm ? $balaiDefaultUnitId : $creatorDefaultUnitId);

        if (! $isGlobalActor && $requestedUnitId !== $creatorDefaultUnitId) {
            return response()->json([
                'message' => 'Anda tidak diperbolehkan menetapkan formulir ke unit kantor lain.',
            ], 403);
        }
        if ($isGlobalForm && ! $isGlobalActor) {
            return response()->json([
                'message' => 'Hanya Super Admin atau Admin DeReporting yang dapat membuat formulir global.',
            ], 403);
        }

        $baseSlug = $request->filled('slug')
            ? Str::slug($request->slug)
            : Str::slug($request->title);

        $slug = $baseSlug;
        $counter = 1;
        while (DynamicForm::where('slug', $slug)->exists()) {
            $slug = "{$baseSlug}-{$counter}";
            $counter++;
        }

        // Siapkan folder di BKSDA Drive sesuai unit pemilik formulir
        $superAdminId = \App\Models\User::where('role', 'super_admin')->value('id') ?: 1;
        $driveTarget = $this->resolveDriveFormFolder($request->title, $superAdminId, $actor?->id ?: $superAdminId, $requestedUnitId);
        $driveFolderId = $driveTarget['folder']->id ?? null;

        $form = DynamicForm::create([
            'title' => $request->title,
            'slug' => $slug,
            'description' => $request->description,
            'fields' => $request->fields ?? [],
            'is_active' => $request->boolean('is_active', true),
            'created_by' => $actor?->id,
            'drive_folder_id' => $driveFolderId,
            'owning_unit_id' => $driveTarget['unit']->id ?? $requestedUnitId,
            'is_global_form' => $isGlobalForm,
            'closed_at' => $request->closed_at,
            'closed_message' => $request->closed_message,
        ]);

        return response()->json([
            'message' => 'Formulir baru berhasil dibuat.',
            'data' => $form->load('driveFolder'),
        ], 201);
    }

    /**
     * GET /api/dereporting/forms/{id}
     * Detail formulir dinamis
     */
    public function show(Request $request, string $id): JsonResponse
    {
        $form = DynamicForm::with(['driveFolder'])->withCount('responses')->findOrFail($id);
        $user = $request->user();
        if (! $form->is_active && (! $user || (! $user->isAdminFor('dereporting') && (int) $form->created_by !== (int) $user->id))) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk melihat formulir non-aktif ini.'], 403);
        }

        return response()->json(['data' => $form]);
    }

    /**
     * PUT /api/dereporting/forms/{id}
     * Memperbarui formulir dinamis (judul, skema pertanyaan, status)
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $form = DynamicForm::findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)$form->created_by !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk mengedit formulir ini.'], 403);
        }

        $request->validate([
            'title' => 'sometimes|required|string|max:255',
            'slug' => ['sometimes', 'required', 'string', 'max:255', Rule::unique('dr_forms', 'slug')->ignore($form->id)],
            'description' => 'nullable|string',
            'fields' => 'nullable|array',
            'is_active' => 'nullable|boolean',
            'closed_at' => 'nullable|date',
            'closed_message' => 'nullable|string|max:500',
        ]);

        $payload = $request->only(['title', 'description', 'fields', 'is_active', 'closed_at', 'closed_message']);

        if ($request->filled('slug')) {
            $payload['slug'] = Str::slug($request->slug);
        }

        // Jika belum memiliki folder Drive, buatkan otomatis pada unit pemilik formulir
        if (! $form->drive_folder_id) {
            $superAdminId = \App\Models\User::where('role', 'super_admin')->value('id') ?: 1;
            $preferredUnitId = $form->owning_unit_id
                ? (int) $form->owning_unit_id
                : $this->resolveCreatorDefaultUnitId($form->created_by ? \App\Models\User::find($form->created_by) : $user);
            $driveTarget = $this->resolveDriveFormFolder($payload['title'] ?? $form->title, $superAdminId, $form->created_by ?: $superAdminId, $preferredUnitId);
            if ($driveTarget) {
                $payload['drive_folder_id'] = $driveTarget['folder']->id;
                if (! $form->owning_unit_id && ! empty($driveTarget['unit']?->id)) {
                    $payload['owning_unit_id'] = (int) $driveTarget['unit']->id;
                }
            }
        } elseif (! empty($payload['title']) && $payload['title'] !== $form->title) {
            try {
                \App\Models\DriveFolder::where('id', $form->drive_folder_id)->update(['name' => $payload['title']]);
            } catch (\Throwable $e) {
                // Non-blocking
            }
        }

        $form->update($payload);

        return response()->json([
            'message' => 'Formulir berhasil diperbarui.',
            'data' => $form->fresh(['driveFolder']),
        ]);
    }

    /**
     * DELETE /api/dereporting/forms/{id}
     * Menghapus / Mengarsipkan formulir dinamis
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $form = DynamicForm::findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)$form->created_by !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk menghapus formulir ini.'], 403);
        }
        $form->delete();

        return response()->json([
            'message' => 'Formulir berhasil diarsipkan.',
        ]);
    }

    /**
     * POST /api/dereporting/forms/{id}/duplicate
     * Menduplikasi formulir dinamis yang sudah ada
     */
    public function duplicate(Request $request, string $id): JsonResponse
    {
        $original = DynamicForm::findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && !$original->is_active && (int)$original->created_by !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk menduplikasi formulir ini.'], 403);
        }

        $customTitle = $request->input('title');
        $title = ! empty($customTitle) ? trim($customTitle) : "{$original->title} (Salinan)";

        $baseSlug = Str::slug($title);
        if (empty($baseSlug)) {
            $baseSlug = "{$original->slug}-salinan";
        }

        $slug = $baseSlug;
        $counter = 1;
        while (DynamicForm::where('slug', $slug)->exists()) {
            $slug = "{$baseSlug}-{$counter}";
            $counter++;
        }

        $newForm = DynamicForm::create([
            'title' => $title,
            'slug' => $slug,
            'description' => $original->description,
            'fields' => $original->fields ?? [],
            'is_active' => false,
            'created_by' => $request->user()?->id,
        ]);

        return response()->json([
            'message' => 'Formulir berhasil diduplikasi.',
            'data' => $newForm,
        ], 201);
    }

    /**
     * GET /api/dereporting/forms/{id}/responses
     * Mengambil daftar respon jawaban untuk suatu formulir
     */
    public function responses(Request $request, string $id): JsonResponse
    {
        $form = DynamicForm::with(['driveFolder:id,unit_id'])->findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)$form->created_by !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk melihat tanggapan formulir ini.'], 403);
        }

        $query = DynamicFormResponse::with(['driveFolder:id,unit_id'])->where('form_id', $form->id)->latest();

        if ($request->boolean('all') || $request->get('paginate') === 'false') {
            return response()->json([
                'form' => $form,
                'data' => $query->get(),
            ]);
        }

        return response()->json([
            'form' => $form,
            'responses' => $query->paginate(30),
        ]);
    }

    /**
     * GET /api/dereporting/forms/{id}/responses/export
     * Ekspor seluruh jawaban formulir ke format CSV (Native, stdlib)
     */
    public function exportCsv(Request $request, string $id): StreamedResponse
    {
        $form = DynamicForm::findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)$form->created_by !== (int)$user->id) {
            abort(403, 'Anda tidak memiliki hak untuk mengekspor tanggapan formulir ini.');
        }
        $responses = DynamicFormResponse::where('form_id', $form->id)->oldest()->get();
        $fields = $form->fields ?? [];

        $folderIds = $responses->pluck('drive_folder_id')->filter()->unique()->values()->all();
        $folderUnitMap = $folderIds !== []
            ? \App\Models\DriveFolder::whereIn('id', $folderIds)->pluck('unit_id', 'id')->all()
            : [];
        $formFolderUnitId = $form->drive_folder_id
            ? \App\Models\DriveFolder::where('id', $form->drive_folder_id)->value('unit_id')
            : null;
        $fallbackUnitId = (int) (
            $form->owning_unit_id
            ?: $formFolderUnitId
            ?: (\App\Models\DriveUnit::where('slug', 'balai-samarinda')->value('id')
                ?: (\App\Models\DriveUnit::query()->value('id') ?: 1))
        );

        $cleanSlug = UploadValidationRules::sanitizeFilename((string) $form->slug, 'form');
        $headers = [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => "attachment; filename=\"{$cleanSlug}_tanggapan.csv\"",
            'X-Content-Type-Options' => 'nosniff',
            'Pragma' => 'no-cache',
            'Cache-Control' => 'must-revalidate, post-check=0, pre-check=0',
            'Expires' => '0',
        ];

        return response()->stream(function () use ($fields, $responses, $folderUnitMap, $fallbackUnitId) {
            $handle = fopen('php://output', 'w');
            // Menulis UTF-8 BOM agar Microsoft Excel membaca karakter dengan benar
            fprintf($handle, chr(0xEF).chr(0xBB).chr(0xBF));

            // Header kolom
            $headerRow = ['No', 'Tanggal Masuk', 'Alamat IP'];
            foreach ($fields as $field) {
                $headerRow[] = SpreadsheetSanitizer::cell($field['label'] ?? 'Pertanyaan', '');
            }
            $headerRow[] = 'Link Folder Drive';
            fputcsv($handle, $headerRow);

            $frontendUrl = rtrim(config('app.frontend_url', env('FRONTEND_URL', 'https://bksdakaltim.web.id')), '/');

            // Baris data jawaban
            foreach ($responses as $idx => $resp) {
                $answers = $resp->answers ?? [];
                $filePaths = $resp->file_paths ?? [];

                $row = [
                    $idx + 1,
                    $resp->created_at?->format('d/m/Y H:i') ?? '-',
                    $resp->ip_address ?? '-',
                ];

                foreach ($fields as $field) {
                    $fieldId = $field['id'] ?? '';
                    $fieldType = $field['type'] ?? 'text';

                    if ($fieldType === 'file') {
                        $fps = $filePaths[$fieldId] ?? null;
                        if (is_array($fps)) {
                            $row[] = count($fps) . ' Berkas Lampiran';
                        } elseif ($fps) {
                            $row[] = '1 Berkas Lampiran';
                        } else {
                            $row[] = '-';
                        }
                    } elseif ($fieldType === 'gps_location') {
                        $gps = $answers[$fieldId] ?? null;
                        if (is_array($gps) && isset($gps['latitude'], $gps['longitude'])) {
                            $locStr = "{$gps['latitude']}, {$gps['longitude']}";
                            if (! empty($gps['address_hint'])) {
                                $locStr .= " ({$gps['address_hint']})";
                            }
                            $row[] = SpreadsheetSanitizer::cell($locStr, '');
                        } else {
                            $row[] = '-';
                        }
                    } else {
                        $val = $answers[$fieldId] ?? '-';
                        $valStr = is_array($val) ? implode(', ', $val) : (string) $val;
                        // Neutralize CSV Formula Injection (CWE-1236)
                        $row[] = SpreadsheetSanitizer::cell($valStr, '');
                    }
                }

                $respUnitId = ($resp->drive_folder_id && isset($folderUnitMap[$resp->drive_folder_id]))
                    ? (int) $folderUnitMap[$resp->drive_folder_id]
                    : $fallbackUnitId;
                $row[] = $resp->drive_folder_id
                    ? "{$frontendUrl}/drive?space={$respUnitId}&folder_id={$resp->drive_folder_id}"
                    : '-';

                fputcsv($handle, $row);
            }

            fclose($handle);
        }, 200, $headers);
    }

    /**
     * GET /api/dereporting/forms/responses/{responseId}/download/{fieldId}
     * Mengunduh berkas lampiran respon dari S3 RustFS BKSDA Drive atau storage privat
     */
    public function downloadAttachment(Request $request, string $responseId, string $fieldId)
    {
        $resp = DynamicFormResponse::with('form')->findOrFail($responseId);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)($resp->form?->created_by) !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk mengunduh lampiran ini.'], 403);
        }
        $filePaths = $resp->file_paths ?? [];

        if (empty($filePaths[$fieldId])) {
            return response()->json(['message' => 'Berkas lampiran tidak ditemukan di formulir.'], 404);
        }

        $rawVal = $filePaths[$fieldId];
        $index = (int) $request->query('index', 0);
        $path = is_array($rawVal) ? ($rawVal[$index] ?? $rawVal[0] ?? null) : $rawVal;

        if (! $path) {
            return response()->json(['message' => 'Berkas lampiran tidak ditemukan.'], 404);
        }

        $ext = pathinfo($path, PATHINFO_EXTENSION);
        $cleanExt = $ext ? ".{$ext}" : '';
        $filename = "lampiran_{$fieldId}_{$index}{$cleanExt}";

        // Prioritas 1: S3 RustFS disk 'drive'
        if (Storage::disk('drive')->exists($path)) {
            return Storage::disk('drive')->download($path, $filename);
        }

        // Prioritas 2: Storage default (lokal privat legacy)
        if (Storage::exists($path)) {
            return Storage::download($path, $filename);
        }

        return response()->json(['message' => 'Berkas lampiran tidak ditemukan di storage.'], 404);
    }

    /**
     * GET /api/dereporting/public-forms/{slug}
     * PUBLIC: Membaca skema formulir untuk dirender di /lapor/[slug]
     */
    public function showPublic(string $slug): JsonResponse
    {
        $form = DynamicForm::where('slug', $slug)->first();

        if (! $form) {
            return response()->json([
                'message' => 'Formulir tidak ditemukan.',
            ], 404);
        }

        $isClosed = $form->isClosed();

        return response()->json([
            'data' => [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'description' => $form->description,
                'fields' => $isClosed ? [] : $form->fields,
                'is_active' => (bool) $form->is_active,
                'closed_at' => $form->closed_at?->toIso8601String(),
                'closed_message' => $form->closed_message,
                'is_closed' => $isClosed,
            ],
        ]);
    }

    /**
     * POST /api/dereporting/public-forms/{slug}/submit
     * PUBLIC: Menerima submisi jawaban dan file dari masyarakat langsung ke BKSDA Drive
     */
    public function submitPublic(Request $request, string $slug): JsonResponse
    {
        $form = DynamicForm::where('slug', $slug)->first();

        if (! $form) {
            return response()->json([
                'message' => 'Formulir ini tidak ditemukan.',
            ], 404);
        }

        if ($form->isClosed()) {
            return response()->json([
                'message' => $form->closed_message ?: 'Formulir ini sudah ditutup dan tidak lagi menerima tanggapan baru.',
            ], 403);
        }

        $fields = $form->fields ?? [];
        $answers = [];
        $filePaths = [];
        $savedDriveFiles = [];
        $pendingFiles = [];

        $allowedMimeByExt = [
            'pdf' => ['application/pdf', 'application/x-pdf'],
            'doc' => ['application/msword', 'application/x-ole-storage', 'application/octet-stream'],
            'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'],
            'xls' => ['application/vnd.ms-excel', 'application/x-ole-storage', 'application/octet-stream'],
            'xlsx' => ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'],
            'csv' => ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel'],
            'zip' => ['application/zip', 'application/x-zip-compressed'],
            'rar' => ['application/x-rar-compressed', 'application/vnd.rar', 'application/x-rar', 'application/octet-stream'],
            'jpg' => ['image/jpeg'],
            'jpeg' => ['image/jpeg'],
            'png' => ['image/png'],
            'webp' => ['image/webp'],
        ];

        $dangerousMimes = [
            'text/html', 'application/xhtml+xml', 'image/svg+xml',
            'text/xml', 'application/xml', 'text/javascript', 'application/javascript',
            'text/x-php', 'application/x-php', 'application/x-httpd-php',
            'application/x-msdownload', 'application/x-sh', 'application/x-bat',
            'application/x-executable',
        ];

        // Phase 1: Validasi seluruh input dan berkas terlebih dahulu sebelum menulis ke S3/DB
        foreach ($fields as $field) {
            $fId = $field['id'] ?? null;
            if (! $fId) {
                continue;
            }

            $fType = $field['type'] ?? 'text';
            $isRequired = ! empty($field['required']);
            $fLabel = $field['label'] ?? 'Bidang isian';

            if ($fType === 'file') {
                $maxFiles = isset($field['max_files']) ? (int) $field['max_files'] : 5;
                if ($maxFiles < 1) {
                    $maxFiles = 1;
                }
                if ($maxFiles > 5) {
                    $maxFiles = 5;
                }

                if ($request->hasFile($fId)) {
                    $uploaded = $request->file($fId);
                    $fileList = is_array($uploaded) ? $uploaded : [$uploaded];

                    if (count($fileList) > $maxFiles) {
                        return response()->json([
                            'message' => "Maksimal {$maxFiles} berkas yang dapat diunggah untuk '{$fLabel}'.",
                        ], 422);
                    }

                    foreach ($fileList as $index => $file) {
                        if (! $file->isValid()) {
                            return response()->json([
                                'message' => "Berkas ke-" . ($index + 1) . " pada '{$fLabel}' tidak valid.",
                            ], 422);
                        }

                        if ($file->getSize() > 10 * 1024 * 1024) {
                            return response()->json([
                                'message' => "Berkas ke-" . ($index + 1) . " pada '{$fLabel}' melebihi batas maksimal 10 MB.",
                            ], 422);
                        }

                        $ext = strtolower($file->getClientOriginalExtension());
                        if (! array_key_exists($ext, $allowedMimeByExt)) {
                            return response()->json([
                                'message' => "Format berkas '{$fLabel}' tidak diizinkan. Hanya berkas PDF, Dokumen, Arsip, dan Gambar yang diperbolehkan.",
                            ], 422);
                        }

                        // Security Audit: Magic Bytes validation via finfo & per-extension MIME allowlist
                        $finfo = finfo_open(FILEINFO_MIME_TYPE);
                        $detectedMime = strtolower((string) ($finfo ? finfo_file($finfo, $file->getPathname()) : 'application/octet-stream'));
                        if ($finfo) {
                            finfo_close($finfo);
                        }

                        if (in_array($detectedMime, $dangerousMimes, true) || ! in_array($detectedMime, $allowedMimeByExt[$ext], true)) {
                            return response()->json([
                                'message' => "Berkas pada '{$fLabel}' ditolak karena isi berkas tidak sesuai dengan ekstensi '{$ext}'.",
                            ], 422);
                        }

                        $safeOrigName = UploadValidationRules::sanitizeFilename(
                            (string) $file->getClientOriginalName(),
                            'file.' . $ext
                        );

                        $pendingFiles[] = [
                            'field_id' => $fId,
                            'index' => $index,
                            'file' => $file,
                            'ext' => $ext,
                            'detected_mime' => $detectedMime,
                            'safe_name' => mb_substr($safeOrigName, 0, 200),
                            'size_bytes' => $file->getSize(),
                        ];
                    }
                } elseif ($isRequired) {
                    return response()->json([
                        'message' => "Lampiran '{$fLabel}' wajib diunggah.",
                    ], 422);
                }
            } elseif ($fType === 'gps_location') {
                $val = $request->input($fId);
                if (is_string($val)) {
                    $decoded = json_decode($val, true);
                    if (is_array($decoded)) {
                        $val = $decoded;
                    }
                }

                if ($isRequired && (empty($val) || ! is_array($val) || ! isset($val['latitude'], $val['longitude']))) {
                    return response()->json([
                        'message' => "Titik koordinat GPS pada '{$fLabel}' wajib diisi.",
                    ], 422);
                }

                if (! empty($val) && is_array($val) && isset($val['latitude'], $val['longitude'])) {
                    $lat = (float) $val['latitude'];
                    $lng = (float) $val['longitude'];
                    if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
                        return response()->json([
                            'message' => "Koordinat GPS pada '{$fLabel}' tidak valid.",
                        ], 422);
                    }
                    $answers[$fId] = [
                        'latitude' => $lat,
                        'longitude' => $lng,
                        'accuracy' => isset($val['accuracy']) ? (float) $val['accuracy'] : null,
                        'address_hint' => isset($val['address_hint'])
                            ? mb_substr(trim(strip_tags((string) $val['address_hint'])), 0, 500)
                            : null,
                    ];
                }
            } else {
                $val = $request->input($fId);
                if ($isRequired && ($val === null || $val === '' || (is_array($val) && empty($val)))) {
                    return response()->json([
                        'message' => "Pertanyaan '{$fLabel}' wajib diisi.",
                    ], 422);
                }
                if ($val !== null) {
                    if (is_array($val)) {
                        if (count($val) > 50) {
                            return response()->json([
                                'message' => "Pilihan pada '{$fLabel}' melebihi batas maksimal 50 item.",
                            ], 422);
                        }
                        $cleanItems = [];
                        foreach ($val as $item) {
                            if (! is_scalar($item) && $item !== null) {
                                return response()->json([
                                    'message' => "Format jawaban pada '{$fLabel}' tidak valid.",
                                ], 422);
                            }
                            $itemStr = (string) ($item ?? '');
                            if (mb_strlen($itemStr) > 1000) {
                                return response()->json([
                                    'message' => "Item jawaban pada '{$fLabel}' melebihi batas maksimal 1000 karakter.",
                                ], 422);
                            }
                            $cleanItems[] = $itemStr;
                        }
                        $answers[$fId] = $cleanItems;
                    } else {
                        if (! is_scalar($val)) {
                            return response()->json([
                                'message' => "Format jawaban pada '{$fLabel}' tidak valid.",
                            ], 422);
                        }
                        $valStr = (string) $val;
                        if (mb_strlen($valStr) > 5000) {
                            return response()->json([
                                'message' => "Jawaban pada '{$fLabel}' melebihi batas maksimal 5000 karakter.",
                            ], 422);
                        }
                        $answers[$fId] = $valStr;
                    }
                }
            }
        }

        // Resolusi folder BKSDA Drive untuk formulir ini sesuai owning_unit_id / folder pemilik
        $ownerId = $form->created_by ?: (\App\Models\User::where('role', 'super_admin')->value('id') ?? \App\Models\User::value('id'));
        $preferredUnitId = $form->owning_unit_id ?: ($form->drive_folder_id ? \App\Models\DriveFolder::where('id', $form->drive_folder_id)->value('unit_id') : null);
        $driveTarget = $ownerId ? $this->resolveDriveFormFolder($form->title, $ownerId, $ownerId, $preferredUnitId ? (int) $preferredUnitId : null) : null;
        $formFolder = $driveTarget['folder'] ?? null;
        $unit = $driveTarget['unit'] ?? null;

        if ($formFolder && $form->drive_folder_id !== $formFolder->id) {
            try {
                $form->update(['drive_folder_id' => $formFolder->id]);
            } catch (\Throwable $e) {
                // Non-blocking folder creation
            }
        }

        $responseId = (string) Str::uuid();

        // Heuristik ekstraksi Judul Laporan dan Nama Pelapor
        $rawTitle = null;
        $rawReporter = null;

        foreach ($fields as $field) {
            $fId = $field['id'] ?? null;
            if (! $fId || ! isset($answers[$fId])) continue;
            $val = is_scalar($answers[$fId]) ? (string) $answers[$fId] : '';
            if (empty($val)) continue;

            $label = strtolower($field['label'] ?? '');
            if (! $rawTitle && preg_match('/(judul|kegiatan|laporan|perihal|nama_kegiatan)/i', $label)) {
                $rawTitle = $val;
            }
            if (! $rawReporter && preg_match('/(nama|pelapor|petugas|nama_petugas|nama_lengkap)/i', $label)) {
                $rawReporter = $val;
            }
        }

        $cleanTitle = $rawTitle ? trim(preg_replace('/[\/\\\\:*?"<>|]/', '', $rawTitle)) : 'Laporan';
        $cleanTitle = mb_substr($cleanTitle ?: 'Laporan', 0, 40);

        $cleanReporter = $rawReporter ? trim(preg_replace('/[\/\\\\:*?"<>|]/', '', $rawReporter)) : 'Anonim';
        $cleanReporter = mb_substr($cleanReporter ?: 'Anonim', 0, 40);

        $dateStr = now()->format('Y-m-d');
        $shortHash = substr(md5($responseId . microtime()), 0, 4);
        $subfolderName = "[{$dateStr}] - {$cleanTitle} ({$cleanReporter}) #{$shortHash}";

        // Phase 2: Unggah S3 dan simpan transaksi DB dengan kompensasi penghapusan objek yatim jika gagal
        $uploadedS3Keys = [];
        $submissionFolder = null;
        $response = null;

        $unitSlug = $unit?->slug ?: 'balai-samarinda';

        try {
            foreach ($pendingFiles as $item) {
                $s3Key = "units/{$unitSlug}/dereporting/{$form->slug}/" . Str::uuid() . ".{$item['ext']}";
                $stream = fopen($item['file']->getPathname(), 'r');
                $stored = Storage::disk('drive')->put($s3Key, $stream);
                if (is_resource($stream)) {
                    fclose($stream);
                }
                if ($stored === false) {
                    throw new \RuntimeException('Gagal mengunggah lampiran formulir ke penyimpanan.');
                }

                $uploadedS3Keys[] = $s3Key;
                $filePaths[$item['field_id']][] = $s3Key;

                if ($ownerId && $formFolder) {
                    $savedDriveFiles[] = [
                        'unit_id' => $unit?->id ?: 1,
                        'user_id' => $ownerId,
                        'folder_id' => $formFolder->id,
                        'name' => $item['safe_name'],
                        's3_key' => $s3Key,
                        'size_bytes' => $item['size_bytes'],
                        'mime_type' => $item['detected_mime'],
                        'source_module' => 'dereporting',
                        'source_id' => "{$responseId}:{$item['field_id']}:{$item['index']}",
                    ];
                }
            }

            if ($ownerId && $formFolder) {
                try {
                    $submissionFolder = \App\Models\DriveFolder::create([
                        'unit_id' => $unit?->id ?: 1,
                        'user_id' => $ownerId,
                        'parent_id' => $formFolder->id,
                        'name' => $subfolderName,
                        'color' => '#3B82F6',
                        'is_restricted' => false,
                        'folder_scope' => 'submission',
                    ]);
                } catch (\Throwable $e) {
                    // Non-blocking folder creation
                }
            }

            $targetFolderId = $submissionFolder?->id ?: $formFolder?->id;

            DB::transaction(function () use (
                &$response,
                $responseId,
                $form,
                $answers,
                $filePaths,
                $submissionFolder,
                $request,
                $savedDriveFiles,
                $targetFolderId
            ) {
                $response = new DynamicFormResponse();
                $response->id = $responseId;
                $response->form_id = $form->id;
                $response->answers = $answers;
                $response->file_paths = $filePaths;
                $response->drive_folder_id = $submissionFolder?->id;
                $response->ip_address = $request->ip();
                $response->save();

                foreach ($savedDriveFiles as $dfData) {
                    if ($targetFolderId) {
                        $dfData['folder_id'] = $targetFolderId;
                    }
                    \App\Models\DriveFile::create($dfData);
                }
            });
        } catch (\Throwable $e) {
            foreach ($uploadedS3Keys as $orphanKey) {
                try {
                    Storage::disk('drive')->delete($orphanKey);
                } catch (\Throwable) {
                    // Best-effort cleanup
                }
            }

            if ($submissionFolder) {
                try {
                    $submissionFolder->delete();
                } catch (\Throwable) {
                    // Best-effort cleanup
                }
            }

            \Illuminate\Support\Facades\Log::warning('Public form submission failed during storage/transaction.', [
                'form_id' => $form->id,
                'slug' => $form->slug,
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'message' => 'Gagal menyimpan tanggapan formulir. Silakan coba lagi.',
            ], 500);
        }

        // Auto-generate Ringkasan_Laporan.txt ke dalam subfolder laporan
        if ($submissionFolder && $ownerId) {
            try {
                $lines = [];
                $lines[] = '========================================================';
                $lines[] = 'RINGKASAN FORMULIR LAPORAN BKSDA KALTIM';
                $lines[] = '========================================================';
                $lines[] = 'Formulir       : ' . $form->title;
                $lines[] = 'Waktu Submit   : ' . now()->timezone('Asia/Makassar')->format('Y-m-d H:i:s') . ' WITA';
                $lines[] = 'ID Respon      : ' . $responseId;
                $lines[] = 'Subfolder Drive: ' . $submissionFolder->name;
                $lines[] = '--------------------------------------------------------';
                $lines[] = 'DETAIL JAWABAN:';

                foreach ($fields as $field) {
                    $fId = $field['id'] ?? null;
                    $label = $field['label'] ?? 'Bidang';
                    $fType = $field['type'] ?? 'text';

                    if ($fType === 'file') {
                        $count = isset($filePaths[$fId]) ? count((array) $filePaths[$fId]) : 0;
                        $lines[] = "{$label}: {$count} berkas terlampir";
                    } elseif ($fType === 'gps_location') {
                        if (isset($answers[$fId])) {
                            $gps = $answers[$fId];
                            $lat = $gps['latitude'] ?? '-';
                            $lng = $gps['longitude'] ?? '-';
                            $addr = !empty($gps['address_hint']) ? " ({$gps['address_hint']})" : '';
                            $lines[] = "{$label}: Lat {$lat}, Lng {$lng}{$addr}";
                        } else {
                            $lines[] = "{$label}: -";
                        }
                    } else {
                        $val = $answers[$fId] ?? '-';
                        if (is_array($val)) {
                            $val = implode(', ', $val);
                        }
                        $lines[] = "{$label}: {$val}";
                    }
                }

                $lines[] = '--------------------------------------------------------';
                $lines[] = 'Total Lampiran Berkas: ' . count($savedDriveFiles) . ' berkas';
                $lines[] = '========================================================';
                $txtContent = implode("\r\n", $lines);

                $txtS3Key = "units/{$unitSlug}/dereporting/{$form->slug}/summary_{$submissionFolder->id}_{$responseId}.txt";
                Storage::disk('drive')->put($txtS3Key, $txtContent);

                \App\Models\DriveFile::create([
                    'unit_id' => $unit?->id ?: 1,
                    'user_id' => $ownerId,
                    'folder_id' => $submissionFolder->id,
                    'name' => 'Ringkasan_Laporan.txt',
                    's3_key' => $txtS3Key,
                    'size_bytes' => strlen($txtContent),
                    'mime_type' => 'text/plain',
                    'source_module' => 'dereporting',
                    'source_id' => "{$responseId}:summary:txt",
                ]);
            } catch (\Throwable $e) {
                // Non-blocking summary creation
            }
        }

        // Kirim Notifikasi Real-Time Portal & WebSocket ke Pembuat Formulir
        if ($form->created_by) {
            try {
                app(\App\Services\PortalNotificationService::class)->notifyUser(
                    userOrId: (int) $form->created_by,
                    title: 'Tanggapan Baru Diterima',
                    message: "Tanggapan baru telah masuk pada formulir '{$form->title}'.",
                    type: 'dereporting',
                    actionTab: 'responses',
                    referenceId: (string) $response->id,
                    data: [
                        'form_id' => (string) $form->id,
                        'form_title' => $form->title,
                        'response_id' => (string) $response->id,
                        'link' => "/dereporting/forms/{$form->id}/responses",
                    ]
                );
            } catch (\Throwable $e) {
                \Illuminate\Support\Facades\Log::warning('DeReporting notification dispatch failed: ' . $e->getMessage());
            }
        }

        return response()->json([
            'message' => 'Terima kasih, tanggapan Anda berhasil dikirim ke BKSDA Kaltim.',
            'id' => $response->id,
        ], 201);
    }

    /**
     * POST /api/dereporting/forms/responses/{id}/share
     * Membagikan folder tanggapan laporan (subfolder) ke seksi / resor lain via drive_shares.
     */
    public function shareResponseFolder(Request $request, string $id): JsonResponse
    {
        $response = DynamicFormResponse::with('form.driveFolder')->findOrFail($id);
        $user = $request->user();

        if (! $response->drive_folder_id) {
            return response()->json(['message' => 'Tanggapan ini belum memiliki folder Drive.'], 422);
        }

        $folder = \App\Models\DriveFolder::findOrFail($response->drive_folder_id);
        $owningUnitId = $response->form?->owning_unit_id ?: ($folder->unit_id ?: $response->form?->driveFolder?->unit_id);
        $isScopedOfficeAdmin = $owningUnitId !== null && DriveAccess::isOfficeAdministrator($user, (int) $owningUnitId);
        $isActiveCreator = (int) $response->form?->created_by === (int) $user->id && DriveAccess::isEffectiveActiveUser($user);

        // Otorisasi: Super Admin, Admin Kantor pemilik form, atau pembuat form aktif
        if (! DriveAccess::isGlobalDriveAdmin($user) && ! $isScopedOfficeAdmin && ! $isActiveCreator) {
            DriveAccess::recordAudit($request, $user, 'DeReporting Share Denied', [
                'resource_type' => 'folder',
                'resource_id' => $folder->id,
                'office_scope' => $owningUnitId,
                'reason' => 'unauthorized_response_share',
                'result' => 'denied',
            ], 403);

            return response()->json(['message' => 'Anda tidak memiliki hak untuk membagikan folder tanggapan ini.'], 403);
        }

        $validated = $request->validate([
            'target_type' => ['required', 'in:user,unit'],
            'target_id' => ['required', 'integer'],
            'role' => ['nullable', 'in:viewer,editor'],
        ]);

        if ($validated['target_type'] === 'unit') {
            $targetUnit = \App\Models\DriveUnit::find($validated['target_id']);
            if (! $targetUnit) {
                return response()->json([
                    'message' => 'Unit Drive tujuan tidak ditemukan.',
                ], 422);
            }
        } else {
            $targetUser = \App\Models\User::with('employee')->find($validated['target_id']);
            if (! $targetUser || ! DriveAccess::isEffectiveActiveUser($targetUser)) {
                return response()->json([
                    'message' => 'Pengguna tujuan tidak ditemukan atau sudah tidak aktif.',
                ], 422);
            }
        }

        $share = \App\Models\DriveShare::updateOrCreate(
            [
                'folder_id' => $folder->id,
                'share_type' => 'internal',
                'user_id' => $validated['target_type'] === 'user' ? $validated['target_id'] : null,
                'unit_id' => $validated['target_type'] === 'unit' ? $validated['target_id'] : null,
            ],
            [
                'role' => $validated['role'] ?? 'viewer',
                'created_by' => $user->id,
            ]
        );

        DriveAccess::recordAudit($request, $user, 'DeReporting Response Folder Shared', [
            'resource_type' => 'folder',
            'resource_id' => $folder->id,
            'office_scope' => $owningUnitId,
            'target_type' => $validated['target_type'],
            'target_id' => (int) $validated['target_id'],
            'role' => $share->role,
            'result' => 'shared',
        ]);

        return response()->json([
            'message' => 'Folder tanggapan laporan berhasil dibagikan.',
            'share' => $share,
        ], 201);
    }

    /**
     * GET /api/dereporting/forms/{id}/summary
     * Menghitung statistik diagram respon (pilihan ganda, checkbox, file, timeline, gps)
     */
    public function summary(Request $request, string $id): JsonResponse
    {
        $form = DynamicForm::with('driveFolder')->findOrFail($id);
        $user = $request->user();
        if ($user && ! $user->isAdminFor('dereporting') && (int)$form->created_by !== (int)$user->id) {
            return response()->json(['message' => 'Anda tidak memiliki hak untuk melihat statistik formulir ini.'], 403);
        }

        $responses = DynamicFormResponse::where('form_id', $form->id)->orderBy('created_at')->get();
        $fields = $form->fields ?? [];

        $totalResponses = $responses->count();
        $lastResponse = $responses->last();

        $fieldsSummary = [];
        $gpsPoints = [];

        foreach ($fields as $field) {
            $fId = $field['id'] ?? '';
            $fType = $field['type'] ?? 'text';
            $fLabel = $field['label'] ?? 'Pertanyaan';
            $options = $field['options'] ?? [];

            if (in_array($fType, ['radio', 'select'], true)) {
                $counts = [];
                foreach ($options as $opt) {
                    $counts[$opt] = 0;
                }
                $otherCount = 0;

                foreach ($responses as $r) {
                    $ans = $r->answers[$fId] ?? null;
                    if ($ans !== null && $ans !== '') {
                        if (isset($counts[$ans])) {
                            $counts[$ans]++;
                        } else {
                            $otherCount++;
                        }
                    }
                }

                $data = [];
                foreach ($counts as $label => $cnt) {
                    $data[] = [
                        'name' => (string)$label,
                        'value' => $cnt,
                        'percentage' => $totalResponses > 0 ? round(($cnt / $totalResponses) * 100, 1) : 0,
                    ];
                }
                if ($otherCount > 0) {
                    $data[] = [
                        'name' => 'Lainnya',
                        'value' => $otherCount,
                        'percentage' => $totalResponses > 0 ? round(($otherCount / $totalResponses) * 100, 1) : 0,
                    ];
                }

                $fieldsSummary[] = [
                    'id' => $fId,
                    'label' => $fLabel,
                    'type' => $fType,
                    'chart_type' => 'pie',
                    'data' => $data,
                ];
            } elseif ($fType === 'checkbox') {
                $counts = [];
                foreach ($options as $opt) {
                    $counts[$opt] = 0;
                }

                foreach ($responses as $r) {
                    $ans = $r->answers[$fId] ?? [];
                    if (is_array($ans)) {
                        foreach ($ans as $selected) {
                            if (isset($counts[$selected])) {
                                $counts[$selected]++;
                            } else {
                                $counts[$selected] = 1;
                            }
                        }
                    }
                }

                $data = [];
                foreach ($counts as $label => $cnt) {
                    $data[] = [
                        'name' => (string)$label,
                        'count' => $cnt,
                        'percentage' => $totalResponses > 0 ? round(($cnt / $totalResponses) * 100, 1) : 0,
                    ];
                }

                $fieldsSummary[] = [
                    'id' => $fId,
                    'label' => $fLabel,
                    'type' => $fType,
                    'chart_type' => 'bar',
                    'data' => $data,
                ];
            } elseif ($fType === 'file') {
                $totalFiles = 0;
                foreach ($responses as $r) {
                    $fps = $r->file_paths[$fId] ?? [];
                    if (is_array($fps)) {
                        $totalFiles += count($fps);
                    } elseif (! empty($fps)) {
                        $totalFiles += 1;
                    }
                }

                $fieldsSummary[] = [
                    'id' => $fId,
                    'label' => $fLabel,
                    'type' => $fType,
                    'chart_type' => 'gallery',
                    'total_files' => $totalFiles,
                ];
            } elseif ($fType === 'gps_location') {
                foreach ($responses as $r) {
                    $gps = $r->answers[$fId] ?? null;
                    if (is_array($gps) && isset($gps['latitude'], $gps['longitude'])) {
                        $gpsPoints[] = [
                            'response_id' => $r->id,
                            'created_at' => $r->created_at?->toIso8601String(),
                            'latitude' => $gps['latitude'],
                            'longitude' => $gps['longitude'],
                            'accuracy' => $gps['accuracy'] ?? null,
                            'address_hint' => $gps['address_hint'] ?? null,
                        ];
                    }
                }

                $fieldsSummary[] = [
                    'id' => $fId,
                    'label' => $fLabel,
                    'type' => $fType,
                    'chart_type' => 'map',
                    'total_points' => count($gpsPoints),
                ];
            }
        }

        // Galeri foto terbaru dari DriveFile (hanya bila form sudah memiliki folder Drive agar null tidak membocorkan item lain)
        $recentFiles = $form->drive_folder_id
            ? \App\Models\DriveFile::where('source_module', 'dereporting')
                ->where('folder_id', $form->drive_folder_id)
                ->whereNull('deleted_at')
                ->latest()
                ->take(24)
                ->get(['id', 'name', 'mime_type', 'size_bytes', 'created_at'])
            : collect();

        // Timeline tren respon 30 hari terakhir
        $timeline = [];
        $startDate = now()->subDays(29)->startOfDay();
        for ($i = 0; $i < 30; $i++) {
            $day = $startDate->copy()->addDays($i)->format('Y-m-d');
            $timeline[$day] = 0;
        }
        foreach ($responses as $r) {
            $date = $r->created_at?->format('Y-m-d');
            if ($date && isset($timeline[$date])) {
                $timeline[$date]++;
            }
        }
        $timelineData = [];
        foreach ($timeline as $date => $cnt) {
            $timelineData[] = [
                'date' => $date,
                'count' => $cnt,
            ];
        }

        return response()->json([
            'form' => [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'is_active' => $form->is_active,
                'is_closed' => $form->isClosed(),
                'closed_at' => $form->closed_at,
                'closed_message' => $form->closed_message,
                'drive_folder_id' => $form->drive_folder_id,
            ],
            'summary' => [
                'total_responses' => $totalResponses,
                'last_response_at' => $lastResponse?->created_at?->toIso8601String(),
                'fields_summary' => $fieldsSummary,
                'gps_points' => $gpsPoints,
                'recent_photos' => $recentFiles,
                'timeline' => $timelineData,
            ],
        ]);
    }
}
