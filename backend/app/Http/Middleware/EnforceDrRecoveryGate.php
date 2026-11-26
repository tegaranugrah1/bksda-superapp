<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Support\Security\DrRecoveryGate;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Fail-closed global HTTP gate ketika sistem berada dalam mode DR recovery (Workstream 6D Opsi B).
 */
class EnforceDrRecoveryGate
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! DrRecoveryGate::isLocked()) {
            return $next($request);
        }

        if ($request->is('up') || $request->is('api/health')) {
            return response()->json([
                'status' => 'recovery_mode',
                'recovery_mode' => true,
                'reason' => 'dr_recovery_mode',
                'message' => 'Sistem sedang dalam mode pemulihan bencana (DR recovery gate terkunci fail-closed).',
            ], 503);
        }

        return response()->json([
            'error' => 'Service Unavailable',
            'reason' => 'dr_recovery_mode',
            'recovery_mode' => true,
            'message' => 'Akses layanan ditutup sementara (fail-closed) menunggu proses rekonsiliasi keamanan DR selesai.',
        ], 503);
    }
}
