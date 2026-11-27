<?php

use Illuminate\Support\Facades\Route;

// Fallback login route (prevents "Route [login] not defined" error)
Route::get('/login', fn () => response()->json(['message' => 'Unauthenticated'], 401))->name('login');

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Route yang didefinisikan di sini otomatis mendapat prefix /api.
| Route per modul di-register via ServiceProvider masing-masing.
|
| Auth routes (login, logout, me) → ditambahkan di Issue #011
| Module routes → di-register oleh {ModuleName}ServiceProvider
|
*/

Route::get('/health', function () {
    return response()->json([
        'status' => 'ok',
        'timestamp' => now()->toIso8601String(),
    ]);
});

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\MobileDashboardController;
use App\Http\Controllers\Api\PortalNotificationController;

// Public Auth Route
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/login/2fa', [AuthController::class, 'login2Fa'])->middleware('throttle:5,1,auth_login_2fa');

// Email & Password Security Public Routes
Route::get('/email/verify/{id}/{hash}', [AuthController::class, 'verifyEmail'])
    ->name('verification.verify')
    ->middleware(['signed', 'throttle:10,1,auth_email_verify']);
Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:3,15,auth_forgot_password');
Route::post('/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:5,15,auth_reset_password');
Route::post('/webhooks/resend', [AuthController::class, 'webhookResend'])->middleware('throttle:60,1,webhook_resend');

// Public Drive Sharing (Fase 3)
Route::get('/drive/s/{token}', [\App\Http\Controllers\Api\DriveShareController::class, 'getPublicShareInfo'])->middleware('throttle:60,1,drive_public_info');
Route::post('/drive/s/{token}/download', [\App\Http\Controllers\Api\DriveShareController::class, 'downloadPublicShare'])->middleware('throttle:10,1,drive_public_download');

// Signed ZIP download
Route::get('/drive/folders/{id}/download-zip', [\App\Http\Controllers\Api\DriveController::class, 'downloadFolderZip'])
    ->whereNumber('id')
    ->name('drive.folder.download_zip')
    ->middleware('throttle:30,1,drive_zip_download');

// Protected Auth Routes (wajib bawa Bearer Token)
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/user', [AuthController::class, 'me'])->middleware('throttle:120,1,auth_me');
    Route::get('/me', [AuthController::class, 'me'])->middleware('throttle:120,1,auth_me');
    Route::get('/me/dashboard', [AuthController::class, 'dashboard'])->middleware('throttle:120,1,portal_dashboard');
    Route::get('/mobile/dashboard', [MobileDashboardController::class, 'index'])->middleware('throttle:120,1,mobile_dashboard');
    Route::post('/me/update-photo', [AuthController::class, 'updatePhoto'])->middleware('throttle:15,1,me_photo');
    Route::post('/me/update-profile', [AuthController::class, 'updateProfile'])->middleware('throttle:15,1,me_profile');
    Route::post('/me/change-password', [AuthController::class, 'changePassword'])->middleware('throttle:6,1,me_password');
    Route::post('/logout', [AuthController::class, 'logout'])->middleware('throttle:30,1,auth_logout');

    // Leave requests, types & balance for logged-in employee (Portal)
    Route::get('/me/leave-types', [\App\Modules\Kepegawaian\Controllers\LeaveTypeController::class, 'index'])->middleware('throttle:240,1,me_leave_types');
    Route::get('/me/leave-requests', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myIndex'])->middleware('throttle:240,1,me_leaves_list');
    Route::get('/me/leave-requests/{id}', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myShow'])->whereNumber('id')->middleware('throttle:120,1,me_leaves_show');
    Route::get('/me/leave-requests/{id}/scan', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myViewScan'])->whereNumber('id')->middleware('throttle:120,1,me_leaves_scan');
    Route::get('/me/leave-requests/{id}/scan-formulir', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myViewScanFormulir'])->whereNumber('id')->middleware('throttle:120,1,me_leaves_scan_form');
    Route::get('/me/leave-requests/{id}/scan-surat-izin', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myViewScanSuratIzin'])->whereNumber('id')->middleware('throttle:120,1,me_leaves_scan_izin');
    Route::post('/me/leave-requests', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myStore'])->middleware('throttle:60,1,me_leaves_store');
    Route::delete('/me/leave-requests/{id}', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myDestroy'])->whereNumber('id')->middleware('throttle:60,1,me_leaves_delete');
    Route::get('/me/leave-balance', [\App\Modules\Kepegawaian\Controllers\EmployeeLeaveRequestController::class, 'myBalance'])->middleware('throttle:240,1,me_leaves_bal');
    Route::get('/me/assets', [AuthController::class, 'myAssets'])->middleware('throttle:120,1,portal_my_assets');

    // Portal Notifications
    Route::get('/portal/notifications', [PortalNotificationController::class, 'index'])->middleware('throttle:120,1,portal_notifications_read');
    Route::post('/portal/notifications/{id}/read', [PortalNotificationController::class, 'markAsRead'])->whereNumber('id')->middleware('throttle:120,1,portal_notifications_write');
    Route::post('/portal/notifications/mark-all-read', [PortalNotificationController::class, 'markAllAsRead'])->middleware('throttle:60,1,portal_notifications_write');

    // Email Management & Settings
    Route::put('/me/email', [AuthController::class, 'updateEmail'])->middleware('throttle:3,10,me_email');
    Route::post('/email/verification-notification', [AuthController::class, 'resendVerificationEmail'])->middleware('throttle:6,1,auth_email_resend');
    Route::get('/admin/email/settings', [AuthController::class, 'getEmailSettings'])->middleware(['role:super_admin', 'throttle:60,1,admin_email_read']);
    Route::put('/admin/email/settings', [AuthController::class, 'updateEmailSettings'])->middleware(['role:super_admin', 'throttle:30,1,admin_email_write']);
    Route::post('/admin/email/test', [AuthController::class, 'sendTestEmail'])->middleware(['role:super_admin', 'throttle:5,1,admin_email_test']);

    // Two-Factor Authentication (2FA)
    Route::post('/me/2fa/enable', [AuthController::class, 'enable2Fa'])->middleware('throttle:5,1,me_2fa_enable');
    Route::post('/me/2fa/confirm', [AuthController::class, 'confirm2Fa'])->middleware('throttle:5,1,me_2fa_confirm');
    Route::delete('/me/2fa', [AuthController::class, 'disable2Fa'])->middleware('throttle:5,1,me_2fa_disable');

    // Master Lokasi Terpusat (Single Source of Truth untuk seluruh modul)
    Route::get('/locations', [\App\Modules\Bmn\Controllers\LocationController::class, 'index'])->middleware('throttle:120,1,locations_read');
    Route::post('/locations', [\App\Modules\Bmn\Controllers\LocationController::class, 'store'])->middleware(['role:super_admin', 'throttle:60,1,locations_write']);
    Route::put('/locations/{id}', [\App\Modules\Bmn\Controllers\LocationController::class, 'update'])->middleware(['role:super_admin', 'throttle:60,1,locations_write']);
    Route::delete('/locations/{id}', [\App\Modules\Bmn\Controllers\LocationController::class, 'destroy'])->middleware(['role:super_admin', 'throttle:60,1,locations_write']);

    // BKSDA Drive Routes (Fase 2 & Stage 3B 3-Role Remediation)
    Route::get('/drive', [\App\Http\Controllers\Api\DriveController::class, 'index'])->middleware('throttle:120,1,drive_index');
    Route::post('/drive/folders', [\App\Http\Controllers\Api\DriveController::class, 'createFolder'])->middleware('throttle:60,1,drive_folder_create');
    Route::put('/drive/{type}/{id}/rename', [\App\Http\Controllers\Api\DriveController::class, 'rename'])->whereIn('type', ['folder', 'file'])->middleware('throttle:60,1,drive_rename');
    Route::put('/drive/{type}/{id}/star', [\App\Http\Controllers\Api\DriveController::class, 'toggleStar'])->whereIn('type', ['folder', 'file'])->middleware('throttle:60,1,drive_star');
    Route::delete('/drive/{type}/{id}', [\App\Http\Controllers\Api\DriveController::class, 'trash'])->whereIn('type', ['folder', 'file'])->middleware('throttle:60,1,drive_trash');
    Route::post('/drive/{type}/{id}/restore', [\App\Http\Controllers\Api\DriveController::class, 'restore'])->whereIn('type', ['folder', 'file'])->middleware('throttle:60,1,drive_restore');
    Route::delete('/drive/{type}/{id}/force', [\App\Http\Controllers\Api\DriveController::class, 'forceDelete'])->whereIn('type', ['folder', 'file'])->middleware('throttle:60,1,drive_force_delete');
    Route::delete('/drive/trash/empty', [\App\Http\Controllers\Api\DriveController::class, 'emptyTrash'])->middleware('throttle:10,1,drive_empty_trash');
    Route::post('/drive/upload/init', [\App\Http\Controllers\Api\DriveController::class, 'initUpload'])->middleware('throttle:300,1,drive_upload');
    Route::post('/drive/upload/complete', [\App\Http\Controllers\Api\DriveController::class, 'completeUpload'])->middleware('throttle:300,1,drive_upload');
    Route::post('/drive/upload/{id}/abort', [\App\Http\Controllers\Api\DriveController::class, 'abortUpload'])->middleware('throttle:300,1,drive_upload');
    Route::get('/drive/files/{id}/url', [\App\Http\Controllers\Api\DriveController::class, 'downloadUrl'])->whereNumber('id')->middleware('throttle:120,1,drive_download_url');
    Route::post('/drive/folders/{id}/zip-token', [\App\Http\Controllers\Api\DriveController::class, 'requestZipToken'])->whereNumber('id')->middleware('throttle:30,1,drive_zip_token');
    Route::post('/drive/files/{id}/move', [\App\Http\Controllers\Api\DriveController::class, 'moveFile'])->whereNumber('id')->middleware('throttle:60,1,drive_move');
    Route::post('/drive/folders/{id}/move', [\App\Http\Controllers\Api\DriveController::class, 'moveFolder'])->whereNumber('id')->middleware('throttle:60,1,drive_move');
    Route::post('/drive/{type}/{id}/transfer-ownership', [\App\Http\Controllers\Api\DriveController::class, 'transferOwnership'])->whereIn('type', ['folder', 'file'])->middleware('throttle:30,1,drive_transfer_ownership');
    Route::get('/drive/admin/inactive-owners', [\App\Http\Controllers\Api\DriveController::class, 'listInactivePersonalOwners'])->middleware('throttle:30,1,drive_admin_inactive');
    Route::post('/drive/admin/handover-personal', [\App\Http\Controllers\Api\DriveController::class, 'handoverPersonalDrive'])->middleware('throttle:10,1,drive_admin_handover');
    Route::get('/drive/admin/office-admins', [\App\Http\Controllers\Api\DriveController::class, 'listOfficeAdmins'])->middleware('throttle:60,1,drive_admin_office');
    Route::get('/drive/admin/quotas', [\App\Http\Controllers\Api\DriveController::class, 'listAdminQuotas'])->middleware('throttle:60,1,drive_admin_quotas');
    Route::get('/drive/admin/audit-logs', [\App\Http\Controllers\Api\DriveController::class, 'listAdminAuditLogs'])->middleware('throttle:60,1,drive_admin_audit');
    Route::get('/drive/admin/archive-history', [\App\Http\Controllers\Api\DriveController::class, 'listAdminArchiveHistory'])->middleware('throttle:60,1,drive_admin_archive_history');
    Route::put('/drive/admin/units/{unitId}/quota', [\App\Http\Controllers\Api\DriveController::class, 'updateUnitQuota'])->whereNumber('unitId')->middleware('throttle:30,1,drive_admin_quota');

    // Drive Sharing (Fase 3)
    Route::get('/drive/shares/candidates', [\App\Http\Controllers\Api\DriveShareController::class, 'candidates'])->middleware('throttle:60,1,drive_share_candidates');
    Route::post('/drive/files/{id}/shares', [\App\Http\Controllers\Api\DriveShareController::class, 'createShare'])->whereNumber('id')->middleware('throttle:30,1,drive_share_write');
    Route::get('/drive/files/{id}/shares', [\App\Http\Controllers\Api\DriveShareController::class, 'listShares'])->whereNumber('id')->middleware('throttle:60,1,drive_share_read');
    Route::post('/drive/folders/{id}/shares', [\App\Http\Controllers\Api\DriveShareController::class, 'createFolderShare'])->whereNumber('id')->middleware('throttle:30,1,drive_share_write');
    Route::get('/drive/folders/{id}/shares', [\App\Http\Controllers\Api\DriveShareController::class, 'listFolderShares'])->whereNumber('id')->middleware('throttle:60,1,drive_share_read');
    Route::delete('/drive/shares/{id}', [\App\Http\Controllers\Api\DriveShareController::class, 'deleteShare'])->whereNumber('id')->middleware('throttle:30,1,drive_share_delete');
});
