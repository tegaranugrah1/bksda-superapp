<?php

namespace App\Modules\Agent\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\SuratTugas\Models\AssignmentLetter;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AgentSuratTugasController extends Controller
{
    /**
     * Membaca Surat Tugas aktif yang melibatkan pegawai tertentu.
     */
    public function getActiveSuratTugas(string $nip): JsonResponse
    {
        $employee = Employee::effectiveActive()
            ->with('user:id,username,is_active')
            ->where('nip', trim($nip))
            ->first();

        if (! $employee || ($employee->user && ! $employee->user->is_active)) {
            return response()->json([
                'status' => 'error',
                'message' => 'Pegawai tidak ditemukan.',
            ], 404);
        }

        $ownerUserId = $employee->user?->id;
        $publishedStatuses = [
            'DITERBITKAN', 'DISETUJUI', 'APPROVED', 'COMPLETED', 'PUBLISHED',
            'diterbitkan', 'disetujui', 'approved', 'completed', 'published',
        ];
        $draftStatuses = ['draft', 'DRAFT', 'pending', 'PENDING'];

        $letters = AssignmentLetter::query()
            ->where(function ($q) use ($employee, $ownerUserId, $publishedStatuses, $draftStatuses) {
                $q->where(function ($pub) use ($employee, $publishedStatuses) {
                    $pub->whereHas('employees', fn ($eq) => $eq->where('employee_id', $employee->id))
                        ->whereIn('status', $publishedStatuses);
                });

                if ($ownerUserId !== null) {
                    $q->orWhere(function ($ownDraft) use ($ownerUserId, $draftStatuses) {
                        $ownDraft->where('created_by', $ownerUserId)
                            ->whereIn('status', $draftStatuses);
                    });
                }
            })
            ->where('tanggal_selesai', '>=', Carbon::now()->subDays(7)->format('Y-m-d'))
            ->orderBy('tanggal_mulai', 'desc')
            ->take(10)
            ->get(['id', 'nomor_surat', 'maksud_tujuan', 'tanggal_mulai', 'tanggal_selesai', 'tempat_tujuan', 'status']);

        return response()->json([
            'status' => 'success',
            'data' => [
                'employee' => [
                    'id' => $employee->id,
                    'nip' => $employee->nip,
                    'nama_lengkap' => $employee->nama_lengkap,
                ],
                'surat_tugas' => $letters,
            ],
        ]);
    }

    /**
     * Pembuatan draf Surat Tugas awal secara percakapan melalui WhatsApp.
     */
    public function createDraftSuratTugas(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'maksud_tujuan' => 'required|string|max:1000',
            'tempat_tujuan' => 'required|string|max:500',
            'tanggal_mulai' => 'required|date_format:Y-m-d',
            'tanggal_selesai' => 'required|date_format:Y-m-d|after_or_equal:tanggal_mulai',
            'personil_nips' => 'nullable|array|max:50',
            'personil_nips.*' => 'string|max:30',
            'creator_nip' => 'nullable|string|max:30',
            'sumber_dana' => 'nullable|string|max:255',
        ]);

        $maksud = strip_tags(trim($validated['maksud_tujuan']));
        $tempat = strip_tags(trim($validated['tempat_tujuan']));
        $sumberDana = strip_tags(trim((string) ($validated['sumber_dana'] ?? 'DIPA BKSDA Kalimantan Timur'))) ?: 'DIPA BKSDA Kalimantan Timur';

        $activeEmployees = ! empty($validated['personil_nips'])
            ? Employee::effectiveActive()->whereIn('nip', $validated['personil_nips'])->get(['id', 'nip'])
            : collect();

        $creatorNip = ! empty($validated['creator_nip'])
            ? trim($validated['creator_nip'])
            : ($validated['personil_nips'][0] ?? null);

        $creatorId = null;
        if ($creatorNip !== null && $creatorNip !== ''
            && Employee::effectiveActive()->where('nip', $creatorNip)->exists()) {
            $creatorId = \App\Models\User::where('username', $creatorNip)
                ->where('is_active', true)
                ->value('id');
        }

        // Idempotency guard 10 menit untuk mencegah draf ST ganda akibat retry webhook
        $duplicateQuery = AssignmentLetter::where('status', 'DRAFT')
            ->where('maksud_tujuan', $maksud)
            ->where('tempat_tujuan', $tempat)
            ->whereDate('tanggal_mulai', $validated['tanggal_mulai'])
            ->whereDate('tanggal_selesai', $validated['tanggal_selesai'])
            ->where('created_at', '>=', Carbon::now()->subMinutes(10));

        if ($creatorId !== null) {
            $duplicateQuery->where('created_by', $creatorId);
        } else {
            $duplicateQuery->whereNull('created_by');
            if ($activeEmployees->isNotEmpty()) {
                $empIds = $activeEmployees->pluck('id')->all();
                $duplicateQuery->whereHas('employees', fn ($q) => $q->whereIn('kpg_employees.id', $empIds));
            }
        }

        $recentDuplicate = $duplicateQuery->first();

        if ($recentDuplicate) {
            return response()->json([
                'status' => 'success',
                'message' => 'Draf Surat Tugas serupa sudah tercatat sebelumnya dan siap ditinjau pimpinan di SuperApp.',
                'data' => [
                    'id' => $recentDuplicate->id,
                    'status' => $recentDuplicate->status,
                    'maksud_tujuan' => $recentDuplicate->maksud_tujuan,
                    'tempat_tujuan' => $recentDuplicate->tempat_tujuan,
                    'tanggal_mulai' => $recentDuplicate->tanggal_mulai,
                    'tanggal_selesai' => $recentDuplicate->tanggal_selesai,
                ],
            ], 200);
        }

        $letter = AssignmentLetter::create([
            'maksud_tujuan' => $maksud,
            'tempat_tujuan' => $tempat,
            'tanggal_mulai' => $validated['tanggal_mulai'],
            'tanggal_selesai' => $validated['tanggal_selesai'],
            'status' => 'DRAFT',
            'sumber_dana' => $sumberDana,
            'sertakan_laporan' => true,
            'created_by' => $creatorId,
        ]);

        // Attach personil aktif jika NIP diberikan
        if ($activeEmployees->isNotEmpty()) {
            $letter->employees()->sync($activeEmployees->pluck('id')->all());
        }

        return response()->json([
            'status' => 'success',
            'message' => 'Draf Surat Tugas berhasil dibuat via WhatsApp dan siap ditinjau pimpinan di SuperApp.',
            'data' => [
                'id' => $letter->id,
                'status' => $letter->status,
                'maksud_tujuan' => $letter->maksud_tujuan,
                'tempat_tujuan' => $letter->tempat_tujuan,
                'tanggal_mulai' => $letter->tanggal_mulai,
                'tanggal_selesai' => $letter->tanggal_selesai,
            ],
        ], 201);
    }
}
