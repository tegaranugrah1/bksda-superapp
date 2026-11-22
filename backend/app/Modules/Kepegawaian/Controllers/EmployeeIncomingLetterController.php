<?php

namespace App\Modules\Kepegawaian\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Kepegawaian\Models\EmployeeIncomingLetter;
use App\Modules\Kepegawaian\Models\EmployeeIncomingLetterAttachment;
use App\Modules\Kepegawaian\Requests\EmployeeIncomingLetterRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Maatwebsite\Excel\Facades\Excel;
use App\Modules\Kepegawaian\Exports\EmployeeIncomingLettersExport;
use App\Support\Security\UploadValidationRules;

class EmployeeIncomingLetterController extends Controller
{
    private function disk(): string
    {
        return (string) config('filesystems.default');
    }

    private function validatedFilters(Request $request): array
    {
        return $request->validate([
            'search' => ['nullable', 'string', 'max:255'],
            'kategori' => ['nullable', 'string', 'max:50'],
            'status_balasan' => ['nullable', 'string', 'max:30'],
            'start_date' => ['nullable', 'date'],
            'end_date' => ['nullable', 'date'],
        ]);
    }

    public function export(Request $request)
    {
        $filters = $this->validatedFilters($request);
        $filename = 'Arsip_Surat_Masuk_Kepegawaian_' . now()->format('Ymd_His') . '.xlsx';

        return Excel::download(new EmployeeIncomingLettersExport($filters), $filename);
    }

    public function index(Request $request): JsonResponse
    {
        $filters = $this->validatedFilters($request);

        $items = EmployeeIncomingLetter::query()
            ->with('attachments:id,incoming_letter_id,type,original_name,mime_type,size,note,created_at')
            ->filter($filters)
            ->latest('tanggal_diterima')
            ->latest('id')
            ->paginate(min(max((int) $request->input('per_page', 20), 1), 100));

        $totalAll = EmployeeIncomingLetter::count();
        $repliedCount = EmployeeIncomingLetter::query()->filter(['status_balasan' => 'replied'])->count();
        $thisMonthCount = EmployeeIncomingLetter::whereYear('tanggal_diterima', now()->year)
            ->whereMonth('tanggal_diterima', now()->month)
            ->count();

        return response()->json([
            'data' => $items->getCollection()
                ->map(fn (EmployeeIncomingLetter $letter) => $this->serializeLetter($letter))
                ->values(),
            'meta' => [
                'current_page' => $items->currentPage(),
                'last_page' => $items->lastPage(),
                'per_page' => $items->perPage(),
                'total' => $items->total(),
                'summary_counts' => [
                    'all' => $totalAll,
                    'replied' => $repliedCount,
                    'pending' => max(0, $totalAll - $repliedCount),
                    'this_month' => $thisMonthCount,
                ],
            ],
        ]);
    }

    public function store(EmployeeIncomingLetterRequest $request): JsonResponse
    {
        return $this->save($request, new EmployeeIncomingLetter(), true);
    }

    public function show(EmployeeIncomingLetter $letter): JsonResponse
    {
        return response()->json(['data' => $this->serializeLetter($letter->load('attachments'))]);
    }

    public function update(EmployeeIncomingLetterRequest $request, EmployeeIncomingLetter $letter): JsonResponse
    {
        return $this->save($request, $letter, false);
    }

    private function deleteStoragePaths(array $paths): void
    {
        $disk = Storage::disk($this->disk());
        foreach (array_unique(array_filter($paths)) as $path) {
            if ($disk->exists($path)) {
                $disk->delete($path);
            }
        }
    }

    public function destroy(EmployeeIncomingLetter $letter): JsonResponse
    {
        $paths = $letter->attachments()->pluck('storage_path')->all();

        DB::transaction(function () use ($letter): void {
            $letter->attachments()->delete();
            $letter->delete();
        });

        $this->deleteStoragePaths($paths);

        return response()->json(['message' => 'Arsip surat berhasil dihapus.']);
    }

    public function destroyAttachment(EmployeeIncomingLetter $letter, EmployeeIncomingLetterAttachment $attachment): JsonResponse
    {
        abort_unless($attachment->incoming_letter_id === $letter->id, 404);

        $path = $attachment->storage_path;
        $attachment->delete();

        $this->deleteStoragePaths([$path]);

        return response()->json(['message' => 'Lampiran berhasil dihapus.']);
    }

    public function download(Request $request, EmployeeIncomingLetter $letter, EmployeeIncomingLetterAttachment $attachment)
    {
        abort_unless($attachment->incoming_letter_id === $letter->id, 404);

        $disk = Storage::disk($this->disk());
        abort_unless($disk->exists($attachment->storage_path), 404);

        $safeFilename = UploadValidationRules::sanitizeFilename((string) $attachment->original_name, 'lampiran');
        $encodedFilename = rawurlencode($safeFilename);

        $fileContent = $disk->get($attachment->storage_path);
        $fileSize = strlen($fileContent);

        $dangerousMimes = [
            'text/html',
            'application/xhtml+xml',
            'image/svg+xml',
            'text/xml',
            'application/xml',
            'text/javascript',
            'application/javascript',
        ];
        $rawMime = strtolower(trim((string) $attachment->mime_type));
        $contentType = ($rawMime !== '' && ! in_array($rawMime, $dangerousMimes, true))
            ? $rawMime
            : 'application/octet-stream';

        // Batas upload 20 MB; respons buffered lebih stabil saat diteruskan
        // oleh proxy Next.js dibanding stream PHP dari dev server.
        $headers = [
            'Content-Disposition' => 'attachment; filename="'.$safeFilename.'"; filename*=UTF-8\'\''.$encodedFilename,
            'Content-Type' => $contentType,
            'Content-Length' => (string) $fileSize,
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
            'Referrer-Policy' => 'no-referrer',
        ];

        $origin = $request->headers->get('Origin');
        $allowedOrigins = config('cors.allowed_origins', []);
        if ($origin && is_array($allowedOrigins) && in_array($origin, $allowedOrigins, true)) {
            $headers['Access-Control-Allow-Origin'] = $origin;
            $headers['Access-Control-Allow-Credentials'] = 'true';
            $headers['Vary'] = 'Origin';
        }

        return response($fileContent, 200, $headers);
    }

    public function preview(EmployeeIncomingLetter $letter, EmployeeIncomingLetterAttachment $attachment): JsonResponse
    {
        abort_unless($attachment->incoming_letter_id === $letter->id, 404);

        $mime = $attachment->mime_type;
        abort_unless($mime === 'application/pdf' || in_array($mime, ['image/jpeg', 'image/png'], true), 415);

        $disk = Storage::disk($this->disk());
        abort_unless($disk->exists($attachment->storage_path), 404);

        return response()->json([
            'mime_type' => $mime,
            'data_url' => "data:{$mime};base64,".base64_encode($disk->get($attachment->storage_path)),
        ], 200, ['Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0']);
    }

    private function save(EmployeeIncomingLetterRequest $request, EmployeeIncomingLetter $letter, bool $creating): JsonResponse
    {
        $validated = $request->validated();
        $storedPaths = [];
        $removedPaths = [];

        try {
            $saved = DB::transaction(function () use ($request, $letter, $validated, $creating, &$storedPaths, &$removedPaths) {
                $fields = collect($validated)->except([
                    'attachments',
                    'attachment_types',
                    'attachment_notes',
                    'delete_attachment_ids',
                ])->all();

                $letter->fill($fields);
                if ($creating) {
                    $letter->created_by = $request->user()?->id;
                }
                $letter->save();

                $diskName = $this->disk();
                $directory = "private/kepegawaian/surat-masuk/{$letter->id}";
                $files = $request->file('attachments', []);
                $types = $request->input('attachment_types', []);
                $notes = $request->input('attachment_notes', []);

                foreach ($files as $index => $file) {
                    $type = $types[$index] ?? 'supporting';
                    $extension = strtolower($file->extension() ?: 'bin');
                    $path = $file->storeAs($directory, Str::uuid().'.'.$extension, $diskName);
                    $storedPaths[] = $path;

                    $rawNote = isset($notes[$index]) ? strip_tags(trim((string) $notes[$index])) : null;
                    $letter->attachments()->create([
                        'type' => $type,
                        'original_name' => basename(str_replace('\\', '/', $file->getClientOriginalName())),
                        'storage_path' => $path,
                        'mime_type' => $file->getMimeType() ?: 'application/octet-stream',
                        'size' => $file->getSize() ?: 0,
                        'note' => $rawNote !== '' ? $rawNote : null,
                    ]);
                }

                $deleteIds = array_map('intval', $request->input('delete_attachment_ids', []));
                if ($deleteIds) {
                    $attachments = $letter->attachments()->whereIn('id', $deleteIds)->get();
                    foreach ($attachments as $attachment) {
                        $removedPaths[] = $attachment->storage_path;
                        $attachment->delete();
                    }
                }

                return $letter->load('attachments');
            });

            $this->deleteStoragePaths($removedPaths);

            return response()->json([
                'message' => $creating ? 'Arsip surat berhasil dibuat.' : 'Arsip surat berhasil diperbarui.',
                'data' => $this->serializeLetter($saved),
            ], $creating ? 201 : 200);
        } catch (\Throwable $exception) {
            $this->deleteStoragePaths($storedPaths);

            report($exception);
            return response()->json(['message' => 'Gagal menyimpan arsip surat.'], 500);
        }
    }

    private function serializeLetter(EmployeeIncomingLetter $letter): array
    {
        return [
            'id' => $letter->id,
            'no_agenda' => $letter->no_agenda,
            'no_surat_masuk' => $letter->no_surat_masuk,
            'tanggal_surat' => $letter->tanggal_surat?->format('Y-m-d'),
            'tanggal_diterima' => $letter->tanggal_diterima?->format('Y-m-d'),
            'asal_surat' => $letter->asal_surat,
            'kategori' => $letter->kategori,
            'perihal' => $letter->perihal,
            'catatan' => $letter->catatan,
            'no_surat_balasan' => $letter->no_surat_balasan,
            'tanggal_surat_balasan' => $letter->tanggal_surat_balasan?->format('Y-m-d'),
            'has_reply' => (bool) ($letter->no_surat_balasan || $letter->attachments->contains('type', 'reply')),
            'attachments' => $letter->attachments->map(fn (EmployeeIncomingLetterAttachment $attachment) => [
                'id' => $attachment->id,
                'type' => $attachment->type,
                'original_name' => $attachment->original_name,
                'mime_type' => $attachment->mime_type,
                'size' => $attachment->size,
                'note' => $attachment->note,
                'download_url' => "/api/kepegawaian/surat-masuk/{$letter->id}/attachments/{$attachment->id}/download/".rawurlencode($attachment->original_name ?: 'lampiran'),
                'preview_url' => "/api/kepegawaian/surat-masuk/{$letter->id}/attachments/{$attachment->id}/preview",
            ])->values()->all(),
        ];
    }
}
