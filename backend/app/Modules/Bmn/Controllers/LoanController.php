<?php

namespace App\Modules\Bmn\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Bmn\Models\AssetLoan;
use App\Modules\Bmn\Requests\StoreAssetLoanRequest;
use App\Modules\Bmn\Resources\AssetLoanResource;
use App\Modules\Bmn\Services\LoanService;
use App\Modules\Kepegawaian\Models\Employee;
use DomainException;
use Exception;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class LoanController extends Controller
{
    public function __construct(private LoanService $loanService) {}

    /**
     * List loans with filters and pagination.
     */
    public function index(Request $request): JsonResponse
    {
        $perPage = min(100, max(1, (int) $request->input('per_page', 10)));
        $filters = [
            'status' => $request->get('status'),
            'employee_id' => $request->get('employee_id'),
            'search' => $request->query('search') ?? $request->query('q'),
        ];

        $loans = $this->loanService->listLoans($filters, $perPage);

        return AssetLoanResource::collection($loans)->response();
    }

    /**
     * Bulk create loans (multi-asset).
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'asset_ids' => ['required', 'array', 'min:1', 'max:500'],
            'asset_ids.*' => ['required', 'uuid', 'exists:bmn_assets,id'],
            'borrower_employee_id' => ['required', 'exists:kpg_employees,id'],
            'loan_date' => ['required', 'date'],
            'due_date' => ['nullable', 'date', 'after_or_equal:loan_date'],
            'purpose' => ['nullable', 'string', 'max:1000'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $borrower = Employee::find($validated['borrower_employee_id']);
        if ($borrower && ! $borrower->isEffectiveActive()) {
            return response()->json([
                'message' => 'Pegawai berstatus nonaktif tidak dapat meminjam aset BMN.',
            ], 422);
        }

        try {
            $loans = $this->loanService->createLoan($validated);

            return response()->json([
                'message' => count($loans) . ' aset berhasil dipinjamkan.',
                'data' => AssetLoanResource::collection($loans),
            ], 201);
        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 400);
        } catch (Exception $e) {
            Log::warning('BMN loan store failed.', ['user_id' => $request->user()?->id, 'error' => $e->getMessage()]);

            return response()->json([
                'message' => config('app.debug') ? $e->getMessage() : 'Gagal mencatat peminjaman aset BMN.',
            ], 400);
        }
    }

    /**
     * Legacy: borrow a single asset.
     */
    public function borrow(StoreAssetLoanRequest $request, string $assetId): JsonResponse
    {
        $borrower = Employee::find($request->employee_id);
        if ($borrower && ! $borrower->isEffectiveActive()) {
            return response()->json([
                'message' => 'Pegawai berstatus nonaktif tidak dapat diserahi aset BMN.',
            ], 422);
        }

        try {
            $loan = $this->loanService->borrowAsset($assetId, $request->employee_id, $request->validated());

            return response()->json([
                'message' => 'Aset berhasil diserahkan ke pegawai.',
                'data' => new AssetLoanResource($loan),
            ], 201);
        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json(['error' => $e->getMessage()], 400);
        } catch (Exception $e) {
            Log::warning('BMN loan borrow failed.', ['user_id' => $request->user()?->id, 'asset_id' => $assetId, 'error' => $e->getMessage()]);

            return response()->json([
                'error' => config('app.debug') ? $e->getMessage() : 'Gagal meminjamkan aset BMN.',
            ], 400);
        }
    }

    /**
     * Update a loan.
     */
    public function update(Request $request, string $id): JsonResponse
    {
        $validated = $request->validate([
            'borrower_employee_id' => ['sometimes', 'exists:kpg_employees,id'],
            'loan_date' => ['sometimes', 'date'],
            'due_date' => ['nullable', 'date', 'after_or_equal:loan_date'],
            'purpose' => ['nullable', 'string', 'max:1000'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        if (! empty($validated['borrower_employee_id'])) {
            $borrower = Employee::find($validated['borrower_employee_id']);
            if ($borrower && ! $borrower->isEffectiveActive()) {
                return response()->json([
                    'message' => 'Pegawai berstatus nonaktif tidak dapat meminjam aset BMN.',
                ], 422);
            }
        }

        try {
            $loan = $this->loanService->updateLoan($id, $validated);

            return response()->json([
                'message' => 'Peminjaman berhasil diperbarui.',
                'data' => new AssetLoanResource($loan),
            ]);
        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 400);
        } catch (Exception $e) {
            Log::warning('BMN loan update failed.', ['user_id' => $request->user()?->id, 'loan_id' => $id, 'error' => $e->getMessage()]);

            return response()->json([
                'message' => config('app.debug') ? $e->getMessage() : 'Gagal memperbarui peminjaman aset BMN.',
            ], 400);
        }
    }

    /**
     * Return an asset.
     */
    public function return(Request $request, string $loanId): JsonResponse
    {
        $validated = $request->validate([
            'return_condition' => ['nullable', 'string', 'in:Baik,Rusak Ringan,Rusak Berat'],
            'tanggal_kembali' => ['nullable', 'date'],
            'catatan_pengembalian' => ['nullable', 'string', 'max:1000'],
        ]);

        try {
            $loan = $this->loanService->returnAsset($loanId, $validated);

            return response()->json([
                'message' => 'Aset telah kembali ke gudang BKSDA.',
                'data' => new AssetLoanResource($loan),
            ]);
        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json(['error' => $e->getMessage()], 400);
        } catch (Exception $e) {
            Log::warning('BMN loan return failed.', ['user_id' => $request->user()?->id, 'loan_id' => $loanId, 'error' => $e->getMessage()]);

            return response()->json([
                'error' => config('app.debug') ? $e->getMessage() : 'Gagal mencatat pengembalian aset BMN.',
            ], 400);
        }
    }

    /**
     * Delete a loan.
     */
    public function destroy(string $id): JsonResponse
    {
        try {
            $this->loanService->deleteLoan($id);

            return response()->json(['message' => 'Peminjaman berhasil dihapus.']);
        } catch (ModelNotFoundException $e) {
            throw $e;
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 400);
        } catch (Exception $e) {
            Log::warning('BMN loan delete failed.', ['loan_id' => $id, 'error' => $e->getMessage()]);

            return response()->json([
                'message' => config('app.debug') ? $e->getMessage() : 'Gagal menghapus catatan peminjaman aset BMN.',
            ], 400);
        }
    }
}
