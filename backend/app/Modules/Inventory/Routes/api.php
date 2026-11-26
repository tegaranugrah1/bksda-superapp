<?php

use App\Modules\Inventory\Controllers\DashboardController;
use App\Modules\Inventory\Controllers\CategoryController;
use App\Modules\Inventory\Controllers\ExportController;
use App\Modules\Inventory\Controllers\ItemController;
use App\Modules\Inventory\Controllers\OfficeController;
use App\Modules\Inventory\Controllers\StockController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Inventory Module Routes (BKSDA Logistik)
|--------------------------------------------------------------------------
| Semua URL di bawah ini sudah dibungkus otomatis dengan:
| Prefix: /api/inventory
| Middleware Dasar: auth:sanctum, module.access:inventory
|--------------------------------------------------------------------------
*/

Route::get('/ping', function () {
    return response()->json([
        'status' => 'success',
        'message' => '🛡️ BKSDA Inventory API is actively routing traffic!',
        'timestamp' => now(),
    ]);
});

// ==========================================
// RUTE BACA (READ)
// Siapapun Pegawai Biasa asalkan punya akses Modul Logistik, boleh melihat ini.
// ==========================================
Route::get('/dashboard/stats', [DashboardController::class, 'stats']);
Route::get('/categories', [CategoryController::class, 'index']);
Route::get('/offices', [OfficeController::class, 'index']);
Route::get('/items', [ItemController::class, 'index']);
Route::get('/transactions', [StockController::class, 'history']);

// ==========================================
// RUTE KENDALI (WRITE)
// Mematuhi Project Rule 2.5: Wajib menggunakan Perisai Role (Admin & Super Admin)
// ==========================================
Route::middleware(['role:admin,super_admin', 'throttle:60,1,inventory_admin'])->group(function () {

    // Master Data
    Route::post('/offices', [OfficeController::class, 'store']);
    Route::post('/items', [ItemController::class, 'store']);
    Route::post('/items/import', [ItemController::class, 'import']);
    Route::get('/items/trash', [ItemController::class, 'trash']);
    Route::delete('/items/{id}', [ItemController::class, 'destroy']);
    Route::post('/items/{id}/restore', [ItemController::class, 'restore']);
    Route::delete('/items/{id}/force', [ItemController::class, 'forceDelete']);

    // Mesin Mutasi Stok Fisik (Jantung BKSDA)
    Route::post('/stock/in', [StockController::class, 'stockIn']);
    Route::post('/stock/out', [StockController::class, 'stockOut']);

    // Laporan Excel (Ekspor)
    Route::get('/export/items', [ExportController::class, 'items']);
    Route::get('/export/transactions', [ExportController::class, 'transactions']);
});
