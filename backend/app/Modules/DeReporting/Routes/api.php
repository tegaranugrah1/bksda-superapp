<?php

use App\Modules\DeReporting\Controllers\EksternalController;
use App\Modules\DeReporting\Controllers\FormBuilderController;
// Import Pengendali Modul DeReporting
use App\Modules\DeReporting\Controllers\InternalController;
use App\Modules\DeReporting\Controllers\MasterDataController;
use App\Modules\DeReporting\Controllers\OperatorController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| ZONA PUBLIK (INTERNET TERBUKA)
|--------------------------------------------------------------------------
| Tanpa Token. Digunakan khusus oleh layar eksternal masyarakat.
*/

// 1. Ekstraktor Dropdown (Rate limited 120 req/menit)
Route::get('/master/{type}', [MasterDataController::class, 'index'])->middleware('throttle:120,1,dereporting_master');

// 2. Lubang Penerima Formulir Masyarakat (Rate Limiting 10 req/menit)
Route::post('/eksternals/public', [EksternalController::class, 'storePublic'])->middleware('throttle:10,1,dereporting_eksternal_public');

// 3. Formulir Dinamis Publik (Google Forms Style)
Route::get('/public-forms/{slug}', [FormBuilderController::class, 'showPublic'])->middleware('throttle:120,1,dereporting_public_show');
Route::post('/public-forms/{slug}/submit', [FormBuilderController::class, 'submitPublic'])->middleware('throttle:15,1,dereporting_public_submit');

/*
|--------------------------------------------------------------------------
| ZONA PEGAWAI BKSDA (TERKUNCI)
|--------------------------------------------------------------------------
| Wajib menyertakan Bearer Token Sanctum & Hak Akses Modul 'dereporting'.
*/
Route::middleware(['auth:sanctum', 'module.access:dereporting'])->group(function () {

    // 1. LALU LINTAS LAPORAN INTERNAL (Seluruh Pegawai)
    Route::get('/recipients/candidates', [InternalController::class, 'candidateRecipients']);
    // Otomatis menciptakan rute index, store, show, update, destroy
    Route::apiResource('internals', InternalController::class);
    // Pintu gaib pengunduh & pratinjau PDF dari Brankas Privat
    Route::get('/internals/{id}/download', [InternalController::class, 'downloadFile']);
    Route::get('/internals/{id}/preview', [InternalController::class, 'previewFile']);
    Route::put('/internals/{id}/review', [InternalController::class, 'updateReview']);

    // 2. BACA & UNDUH LAPORAN EKSTERNAL (Seluruh Pegawai)
    Route::get('/eksternals', [EksternalController::class, 'index']);
    Route::get('/eksternals/{id}', [EksternalController::class, 'show']);
    Route::get('/eksternals/{id}/download', [EksternalController::class, 'downloadFile']);

    // 3. PENGELOLAAN FORMULIR DINAMIS (FORM BUILDER)
    Route::apiResource('forms', FormBuilderController::class);
    Route::post('/forms/{id}/duplicate', [FormBuilderController::class, 'duplicate']);
    Route::get('/forms/{id}/responses', [FormBuilderController::class, 'responses']);
    Route::get('/forms/{id}/responses/export', [FormBuilderController::class, 'exportCsv']);
    Route::get('/forms/{id}/summary', [FormBuilderController::class, 'summary']);
    Route::get('/forms/responses/{responseId}/download/{fieldId}', [FormBuilderController::class, 'downloadAttachment']);
    Route::post('/forms/responses/{id}/share', [FormBuilderController::class, 'shareResponseFolder'])->middleware('throttle:30,1,dereporting_share_folder');

    /*
    |--------------------------------------------------------------------------
    | ZONA ADMIN & SUPER ADMIN (OTORITAS TINGGI)
    |--------------------------------------------------------------------------
    | Mengunci wewenang perubahan struktur Master Data dan Modifikasi Operator.
    */
    Route::middleware('role:admin,super_admin')->group(function () {

        // A. PENGENDALI MASTER DATA DINAMIS (POST, PUT, DELETE)
        Route::post('/master/{type}', [MasterDataController::class, 'store']);
        Route::put('/master/{type}/{id}', [MasterDataController::class, 'update']);
        Route::delete('/master/{type}/{id}', [MasterDataController::class, 'destroy']);

        // B. PENUGASAN OPERATOR WILAYAH
        Route::get('/operators/candidates', [OperatorController::class, 'candidates']);
        Route::apiResource('operators', OperatorController::class)->except(['show']);

        // C. TINDAKAN LAPORAN MASYARAKAT (EKSTERNAL)
        Route::put('/eksternals/{id}/status', [EksternalController::class, 'updateStatus']);
        Route::delete('/eksternals/{id}', [EksternalController::class, 'destroy']);
    });

});
