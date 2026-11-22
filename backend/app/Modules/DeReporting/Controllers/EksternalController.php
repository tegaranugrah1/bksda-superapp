<?php

namespace App\Modules\DeReporting\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\DeReporting\Models\Ekternal;
use App\Modules\DeReporting\Requests\StoreEksternalRequest;
use App\Support\Security\UploadValidationRules;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class EksternalController extends Controller
{
    private function ensureCanManageExternalReports(Request $request): void
    {
        $user = $request->user();
        if (! $user || (! $user->isAdminFor('dereporting') && $user->dereporting_role !== 'operator')) {
            abort(403, 'Hanya Admin atau Operator DeReporting yang dapat mengakses laporan masyarakat.');
        }
    }

    /**
     * GET /api/dereporting/eksternals
     * ADMIN ONLY: Membaca Daftar Laporan Masuk dari Masyarakat
     */
    public function index(Request $request)
    {
        $this->ensureCanManageExternalReports($request);
        $query = Ekternal::latest();

        // Fitur Pencarian Cerdas untuk Operator
        if ($request->filled('search') && is_string($request->search)) {
            $trimmed = mb_substr(trim($request->search), 0, 100);
            if ($trimmed !== '') {
                $pattern = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $trimmed).'%';
                $likeOp = DB::connection()->getDriverName() === 'pgsql' ? 'ilike' : 'like';
                $query->where(function ($q) use ($pattern, $likeOp) {
                    $q->whereRaw("judul_laporan {$likeOp} ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("nama_pelapor {$likeOp} ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("instansi {$likeOp} ? ESCAPE '!'", [$pattern]);
                });
            }
        }

        // Filter Berdasarkan Status (Cari yang 'Menunggu Tinjauan')
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        if ($request->boolean('all') || $request->get('paginate') === 'false') {
            return response()->json(['data' => $query->limit(500)->get()]);
        }

        return response()->json($query->paginate(20));
    }

    /**
     * GET /api/dereporting/eksternals/{id}
     * Membaca Rincian Satu Laporan Masyarakat
     */
    public function show(Request $request, string $id)
    {
        $this->ensureCanManageExternalReports($request);
        $report = Ekternal::findOrFail($id);

        return response()->json(['data' => $report]);
    }

    /**
     * POST /api/dereporting/eksternals/public
     * PUBLIC ROUTE: Gerbang penerimaan berkas masyarakat dunia
     */
    public function storePublic(StoreEksternalRequest $request)
    {
        $filePath = null;

        if ($request->hasFile('file')) {
            $file = $request->file('file');
            // Menghancurkan nama asli (Mencegah serangan skrip .php.pdf)
            $ext = strtolower($file->extension() ?: $file->getClientOriginalExtension() ?: 'bin');
            $filename = Str::uuid().'.'.$ext;
            // Mengarantina file di dalam Brankas Isolasi Publik
            $filePath = $file->storeAs('private/dereporting/eksternals', $filename);
        }

        $report = Ekternal::create([
            'nama_pelapor' => $request->nama_pelapor,
            'instansi' => $request->instansi,
            'email' => $request->email,
            'no_hp' => $request->no_hp,
            'judul_laporan' => $request->judul_laporan,
            'deskripsi' => $request->deskripsi,
            'file_path' => $filePath,
        ]);

        // JEJAK FORENSIK RAHASIA (Rule 4.6) — diisi oleh sistem, bukan fillable
        $report->ip_address = $request->ip();
        $report->status = 'Menunggu Tinjauan';
        $report->save();

        return response()->json([
            'message' => 'Laporan Anda berhasil dikirim ke Markas BKSDA. Kami telah mencatat tiket Anda.',
            // JANGAN mengirimkan IP Address balik ke layar pengguna!
            'data' => $report->only(['id', 'nama_pelapor', 'status', 'created_at']),
        ], 201);
    }

    /**
     * PUT /api/dereporting/eksternals/{id}/status
     * ADMIN ONLY: Memverifikasi / Menolak laporan masyarakat
     */
    public function updateStatus(Request $request, string $id)
    {
        $this->ensureCanManageExternalReports($request);
        $request->validate([
            'status' => 'required|in:Menunggu Tinjauan,Diterima,Ditolak',
        ]);

        $report = Ekternal::findOrFail($id);
        $report->update(['status' => $request->status]);

        return response()->json([
            'message' => "Status laporan berhasil diubah menjadi: {$request->status}",
            'data' => $report,
        ]);
    }

    /**
     * GET /api/dereporting/eksternals/{id}/download
     * ADMIN ONLY: Pintu ekstraksi berkas masyarakat yang aman
     */
    public function downloadFile(Request $request, string $id)
    {
        $this->ensureCanManageExternalReports($request);
        $report = Ekternal::findOrFail($id);

        if (! $report->file_path || ! Storage::exists($report->file_path)) {
            return response()->json(['message' => 'Berkas laporan gagal ditemukan di karantina.'], 404);
        }

        $safeTitle = UploadValidationRules::sanitizeFilename($report->judul_laporan ?: 'Laporan', 'Laporan');
        $ext = pathinfo($report->file_path, PATHINFO_EXTENSION);

        return Storage::download($report->file_path, "{$safeTitle}_Pelapor_Eksternal.{$ext}", [
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store, max-age=0',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    /**
     * DELETE /api/dereporting/eksternals/{id}
     * ADMIN ONLY: Menghapus Laporan Eksternal (SoftDeletes)
     */
    public function destroy(Request $request, string $id)
    {
        $this->ensureCanManageExternalReports($request);
        $report = Ekternal::findOrFail($id);

        // File fisik tetap tersimpan untuk keperluan Audit Forensik (SoftDeletes)
        $report->delete();

        return response()->json([
            'message' => 'Laporan eksternal telah ditarik dari peredaran (Archived).',
        ]);
    }
}
