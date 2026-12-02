<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;

class SystemRouteController extends Controller
{
    public function root(): JsonResponse
    {
        return response()->json([
            'app' => config('app.name'),
            'status' => 'online',
            'version' => '1.0.0',
        ]);
    }

    public function unauthenticated(): JsonResponse
    {
        return response()->json(['message' => 'Unauthenticated'], 401);
    }

    public function health(): JsonResponse
    {
        return response()->json([
            'status' => 'ok',
            'timestamp' => now()->toIso8601String(),
        ]);
    }

    public function bmnPing(): JsonResponse
    {
        return response()->json([
            'status' => 'success',
            'module' => 'BMN',
            'message' => '🏛️ Sirkuit Keuangan Barang Milik Negara Aktif & Terlindungi!',
        ]);
    }

    public function inventoryPing(): JsonResponse
    {
        return response()->json([
            'status' => 'success',
            'message' => '🛡️ BKSDA Inventory API is actively routing traffic!',
            'timestamp' => now(),
        ]);
    }
}
