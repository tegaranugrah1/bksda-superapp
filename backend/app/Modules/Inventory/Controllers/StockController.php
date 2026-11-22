<?php

namespace App\Modules\Inventory\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Inventory\Models\StockTransaction;
use App\Modules\Inventory\Requests\StockInRequest;
use App\Modules\Inventory\Requests\StockOutRequest;
use App\Modules\Inventory\Services\InventoryService;
use DomainException;
use Exception;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class StockController extends Controller
{
    protected InventoryService $service;

    public function __construct(InventoryService $service)
    {
        $this->service = $service;
    }

    /**
     * EKSEKUSI STOK MASUK (Belanja / Pengadaan)
     */
    public function stockIn(StockInRequest $request)
    {
        try {
            $data = $request->validated();
            $data['user_id'] = auth()->id();

            $transaction = $this->service->stockIn($data);

            return response()->json([
                'message' => 'Logistik berhasil dimasukkan ke dalam Gudang/Kantor.',
                'data' => $transaction,
            ], 201);

        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json([
                'error' => 'Gagal Mutasi Masuk',
                'message' => $e->getMessage(),
            ], 400);
        } catch (Exception $e) {
            Log::warning('Inventory stockIn failed.', ['user_id' => auth()->id(), 'error' => $e->getMessage()]);

            return response()->json([
                'error' => 'Gagal Mutasi Masuk',
                'message' => config('app.debug') ? $e->getMessage() : 'Gagal mencatat mutasi masuk logistik.',
            ], 400);
        }
    }

    /**
     * EKSEKUSI STOK KELUAR (Permintaan Pegawai / Habis Pakai)
     */
    public function stockOut(StockOutRequest $request)
    {
        try {
            $data = $request->validated();
            $employee = \App\Modules\Kepegawaian\Models\Employee::find($data['employee_id']);
            if (! $employee || ! $employee->isEffectiveActive()) {
                return response()->json([
                    'error' => 'Pegawai Tidak Aktif',
                    'message' => 'Distribusi logistik hanya dapat diberikan kepada pegawai aktif.',
                ], 422);
            }
            $data['user_id'] = auth()->id();

            $transaction = $this->service->stockOut($data);

            return response()->json([
                'message' => 'Logistik berhasil didistribusikan kepada Pegawai.',
                'data' => $transaction,
            ], 201);

        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json([
                'error' => 'Saldo Defisit / Stok Kurang',
                'message' => $e->getMessage(),
            ], 400);
        } catch (Exception $e) {
            Log::warning('Inventory stockOut failed.', ['user_id' => auth()->id(), 'error' => $e->getMessage()]);

            return response()->json([
                'error' => 'Saldo Defisit / Stok Kurang',
                'message' => config('app.debug') ? $e->getMessage() : 'Gagal memproses distribusi logistik.',
            ], 400);
        }
    }

    /**
     * RIWAYAT MUTASI (Audit Trail untuk BPK)
     */
    public function history(Request $request)
    {
        $query = StockTransaction::with([
            'item:id,nama_barang,satuan',
            'office:id,nama_kantor',
            'employee:id,nama_lengkap',
            'user:id,name',
        ])->latest();

        if ($request->filled('type') && in_array($request->type, ['in', 'out', 'adjustment'], true)) {
            $query->where('type', $request->type);
        }

        return response()->json($query->paginate(20));
    }
}
