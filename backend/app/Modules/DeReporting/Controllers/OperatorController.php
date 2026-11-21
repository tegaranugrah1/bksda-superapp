<?php

namespace App\Modules\DeReporting\Controllers;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Modules\DeReporting\Models\Bidang;
use App\Modules\DeReporting\Requests\StoreOperatorRequest;
// KUNCI ARSITEKTUR: Kita memanggil Model Pusat IAM, bukan model DeReporting!
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OperatorController extends Controller
{
    /**
     * GET /api/dereporting/operators
     * Menampilkan daftar Pegawai yang telah diangkat menjadi Operator Laporan
     */
    public function index(Request $request): JsonResponse
    {
        // 1. Ambil HANYA User yang memiliki jabatan Operator DeReporting
        // 2. Gunakan Eager Loading (with) untuk menempelkan nama Bidang tugasnya
        $query = User::query()
            ->select(['id', 'name', 'username', 'email', 'dereporting_role', 'dereporting_bidang_id', 'is_active', 'created_at', 'updated_at'])
            ->where('dereporting_role', 'operator')
            ->with('dereportingBidang:id,nama')
            ->latest();

        if ($request->filled('search')) {
            $escaped = addcslashes(mb_substr(trim((string) $request->search), 0, 100), '%_\\');
            $query->where(function ($q) use ($escaped) {
                $q->where('name', 'LIKE', "%{$escaped}%")
                    ->orWhere('username', 'LIKE', "%{$escaped}%");
            });
        }

        // Project Rule 3.1: Wajib Paging
        return response()->json($query->paginate(20));
    }

    /**
     * GET /api/dereporting/operators/candidates
     * Mengambil daftar user/pegawai yang belum menjadi operator DeReporting
     */
    public function candidates(Request $request): JsonResponse
    {
        $search = $request->input('search', '');
        $query = User::whereNull('dereporting_role')
            ->where('is_active', true);

        if (! empty($search)) {
            $escaped = addcslashes(mb_substr(trim((string) $search), 0, 100), '%_\\');
            $query->where(function ($q) use ($escaped) {
                $q->where('name', 'LIKE', "%{$escaped}%")
                    ->orWhere('username', 'LIKE', "%{$escaped}%");
            });
        }

        $users = $query->orderBy('name', 'asc')->limit(100)->get(['id', 'name', 'username', 'email']);

        return response()->json(['data' => $users]);
    }

    /**
     * POST /api/dereporting/operators
     * Mengangkat Pegawai Menjadi Operator Bidang
     */
    public function store(StoreOperatorRequest $request): JsonResponse
    {
        $user = User::with('employee')->findOrFail($request->user_id);

        if (! $user->is_active || ($user->employee && ! $user->employee->isEffectiveActive())) {
            return response()->json([
                'message' => 'Tidak dapat mengangkat akun atau pegawai yang berstatus nonaktif menjadi Operator.',
            ], 422);
        }

        // Manuver Promosi Jabatan (Promote)
        $user->update([
            'dereporting_role' => 'operator',
            'dereporting_bidang_id' => $request->bidang_id,
        ]);

        return response()->json([
            'message' => "Pegawai {$user->name} berhasil diangkat menjadi Operator Laporan.",
            'data' => $user->only(['id', 'name', 'username', 'email', 'dereporting_role', 'dereporting_bidang_id', 'is_active']),
        ], 201);
    }

    /**
     * PUT /api/dereporting/operators/{id}
     * Memutasi (Memindah) Operator ke Bidang Lain
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $request->validate([
            'bidang_id' => 'required|uuid|exists:dr_bidang,id',
        ]);

        $user = User::findOrFail($id);

        // Peringatan Keamanan: Pastikan yang diupdate memang benar seorang operator
        if ($user->dereporting_role !== 'operator') {
            return response()->json(['message' => 'Pegawai ini bukan seorang operator.'], 403);
        }

        $user->update([
            'dereporting_bidang_id' => $request->bidang_id,
        ]);

        return response()->json([
            'message' => "Wilayah tugas Operator {$user->name} berhasil dimutasi.",
            'data' => $user->only(['id', 'name', 'username', 'email', 'dereporting_role', 'dereporting_bidang_id', 'is_active']),
        ]);
    }

    /**
     * DELETE /api/dereporting/operators/{id}
     * Mencabut Jabatan Operator (Pemecatan Damai)
     */
    public function destroy(string $id): JsonResponse
    {
        $user = User::findOrFail($id);

        // Manuver Pemecatan (Demote): Kembalikan ke titik Nol (Null)
        // Kita TIDAK BOLEH memanggil $user->delete() karena itu akan menghapus Pegawai tersebut dari BKSDA!
        $user->update([
            'dereporting_role' => null,
            'dereporting_bidang_id' => null,
        ]);

        return response()->json([
            'message' => "Jabatan Operator untuk {$user->name} telah resmi dicabut.",
        ]);
    }
}
