<?php

namespace App\Modules\Kepegawaian\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Kepegawaian\Models\Employee;
use App\Modules\Kepegawaian\Models\EmployeeLeave;
use App\Modules\Kepegawaian\Models\LeaveType;
use App\Support\Archive\PendingArchiveStagingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class EmployeeLeaveController extends Controller
{
    private function storeScanFile(UploadedFile $file, string $directory): array
    {
        return [
            'path' => Storage::disk('local')->putFile($directory, $file),
            'name' => basename(str_replace('\\', '/', $file->getClientOriginalName())),
        ];
    }

    /**
     * Get Leave Balance for specific employee and year
     */
    public function show(Request $request, int $employeeId): JsonResponse
    {
        return DB::transaction(function () use ($request, $employeeId) {
            $employee = Employee::lockForLeaveUpdate($employeeId);
            abort_if($employee->trashed(), 404);

            $user = $request->user();
            $isAdmin = $user && ($user->role === 'super_admin'
                || ($user->isAdminFor('kepegawaian') && in_array('kepegawaian', $user->access_modules ?? [], true)));
            $isSelf = $user && trim((string) $employee->nip) !== '' && trim((string) $employee->nip) === trim((string) $user->username);
            if (! $isAdmin && ! $isSelf) {
                abort(403, 'Anda tidak memiliki hak akses untuk melihat data cuti pegawai lain.');
            }

            if ($employee->is_mmp) {
                return response()->json([
                    'data' => null,
                    'requests' => [],
                    'employee' => [
                        'id' => $employee->id,
                        'nip' => $employee->nip,
                        'nama_lengkap' => $employee->nama_lengkap,
                    ],
                    'message' => 'Personil Masyarakat Mitra Polhut (MMP) tidak memiliki fasilitas cuti kepegawaian.',
                ]);
            }
            $rawYear = (int) $request->input('year', date('Y'));
            $year = ($rawYear >= 2000 && $rawYear <= 2100) ? $rawYear : (int) date('Y');
            $leave = EmployeeLeave::forEmployeeYear($employeeId, $year);



            $requests = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)
                ->orderBy('tanggal_mulai', 'desc')
                ->get();

            return response()->json([
                'data' => $leave,
                'requests' => $requests,
                'employee' => [
                    'id' => $employee->id,
                    'nip' => $employee->nip,
                    'nama_lengkap' => $employee->nama_lengkap,
                ],
            ]);
        });
    }

    private function ensureNotSelfLeaveMutation(Request $request, Employee $employee): ?JsonResponse
    {
        $user = $request->user();
        if (! $user || $user->role === 'super_admin') {
            return null;
        }

        if (trim((string) $employee->nip) !== '' && trim((string) $employee->nip) === trim((string) $user->username)) {
            return response()->json([
                'message' => 'Anda tidak diperbolehkan mengubah saldo atau penetapan cuti milik Anda sendiri.',
            ], 403);
        }

        return null;
    }

    /**
     * Store or Update Leave Balance for employee
     */
    public function store(Request $request, int $employeeId): JsonResponse
    {
        $employee = Employee::findOrFail($employeeId);
        if ($denied = $this->ensureNotSelfLeaveMutation($request, $employee)) {
            return $denied;
        }

        if ($employee->is_mmp) {
            return response()->json([
                'message' => 'Personil Masyarakat Mitra Polhut (MMP) tidak memiliki fasilitas cuti kepegawaian.',
            ], 422);
        }

        if (! $employee->isEffectiveActive()) {
            return response()->json([
                'message' => 'Pegawai berstatus nonaktif tidak memiliki hak cuti kepegawaian baru.',
            ], 422);
        }

        $validated = $request->validate([
            'year' => 'required|integer|min:2000|max:2100',
            'hak_cuti_n' => 'nullable|integer|min:0|max:30',
            'sisa_cuti_n1' => 'nullable|integer|min:0|max:30',
            'cuti_terpakai_n1' => 'nullable|integer|min:0|max:30',
            'sisa_cuti_n2' => 'nullable|integer|min:0|max:30',
            'cuti_terpakai_n2' => 'nullable|integer|min:0|max:30',
            'cuti_terpakai_n0' => 'nullable|integer|min:0|max:30',
            'catatan' => 'nullable|string|max:1000',
        ]);

        $year = (int) $validated['year'];

        DB::beginTransaction();
        try {
            Employee::lockForLeaveUpdate($employeeId);
            $leave = EmployeeLeave::updateOrCreate(
                [
                    'employee_id' => $employeeId,
                    'year' => $year,
                ],
                [
                    'hak_cuti_n' => $validated['hak_cuti_n'] ?? 12,
                    'sisa_cuti_n1' => $validated['sisa_cuti_n1'] ?? 0,
                    'cuti_terpakai_n1' => $validated['cuti_terpakai_n1'] ?? 0,
                    'sisa_cuti_n2' => $validated['sisa_cuti_n2'] ?? 0,
                    'cuti_terpakai_n2' => $validated['cuti_terpakai_n2'] ?? 0,
                    'cuti_terpakai_n0' => $validated['cuti_terpakai_n0'] ?? 0,
                    'catatan' => isset($validated['catatan']) ? strip_tags(trim((string) $validated['catatan'])) : null,
                    'updated_by' => $request->user()?->id,
                ]
            );

            DB::commit();

            return response()->json([
                'message' => 'Data Cuti Pegawai berhasil diperbarui.',
                'data' => $leave->fresh(),
            ]);
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            DB::rollBack();
            throw $e;
        } catch (\Throwable $e) {
            DB::rollBack();
            return response()->json([
                'error' => 'Gagal memperbarui data cuti',
                'message' => config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan sistem saat memperbarui data cuti.',
            ], 500);
        }
    }

    /**
     * Store an official leave record for an employee (from Leave Tab / Buku Kendali)
     */
    public function storeRecord(Request $request, int $employeeId): JsonResponse
    {
        $employee = Employee::findOrFail($employeeId);
        if ($denied = $this->ensureNotSelfLeaveMutation($request, $employee)) {
            return $denied;
        }

        if ($employee->is_mmp) {
            return response()->json([
                'message' => 'Personil Masyarakat Mitra Polhut (MMP) tidak memiliki fasilitas cuti kepegawaian.',
            ], 422);
        }

        if (! $employee->isEffectiveActive()) {
            return response()->json([
                'message' => 'Pegawai berstatus nonaktif tidak memiliki hak cuti kepegawaian baru.',
            ], 422);
        }

        $validated = $request->validate([
            'nomor_pengajuan' => 'nullable|string|max:255',
            'tanggal_pengajuan' => 'required|date',
            'jenis_cuti' => 'required|string|max:100',
            'alasan_cuti' => 'nullable|string|max:500',
            'jumlah_hari' => 'required|integer|min:1|max:365',
            'tanggal_mulai' => 'required|date',
            'tanggal_selesai' => 'required|date|after_or_equal:tanggal_mulai',
            'alamat_menjalankan_cuti' => 'nullable|string|max:255',
            'telepon' => 'nullable|string|max:50',
            'catatan_atasan' => 'nullable|string|max:500',
            'status' => 'nullable|string|in:DISETUJUI,APPROVED,PENGAJUAN,DITOLAK',
            'file_scan_formulir' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
            'file_scan_surat_izin' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
            'file_scan' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
        ]);

        if ($employee->inactive_effective_date && $validated['tanggal_selesai'] >= $employee->inactive_effective_date->toDateString()) {
            $tmt = $employee->inactive_effective_date->toDateString();
            return response()->json([
                'message' => "Pencatatan cuti tidak dapat diajukan melintasi tanggal TMT nonaktif ({$tmt}).",
            ], 422);
        }

        $status = strtoupper($validated['status'] ?? 'DISETUJUI');

        $startDate = Carbon::parse($validated['tanggal_mulai'])->startOfDay();
        $endDate = Carbon::parse($validated['tanggal_selesai'])->startOfDay();
        $startYear = $startDate->year;
        $endYear = $endDate->year;
        if ($startYear !== $endYear) {
            return response()->json([
                'message' => 'Penetapan cuti tidak boleh lintas tahun kalender. Silakan catat terpisah per tahun anggaran sesuai PerBKN 24/2017.',
            ], 422);
        }

        $calendarSpan = (int) $startDate->diffInDays($endDate) + 1;
        $jumlahHari = (int) $validated['jumlah_hari'];
        if ($jumlahHari > $calendarSpan) {
            return response()->json([
                'message' => "Jumlah hari cuti ({$jumlahHari} hari) melebihi rentang tanggal yang dipilih ({$calendarSpan} hari).",
            ], 422);
        }

        DB::beginTransaction();
        try {
            $employee = Employee::lockForLeaveUpdate($employeeId);
            $leaveTypeObj = LeaveType::forEmployee($validated['jenis_cuti'], $employee);
            $validated['jenis_cuti'] = $leaveTypeObj->nama;

            if ($leaveTypeObj->maks_hari && $jumlahHari > $leaveTypeObj->maks_hari) {
                DB::rollBack();
                return response()->json([
                    'message' => "Jumlah hari cuti ({$jumlahHari} hari) melebihi batas maksimal jenis cuti {$leaveTypeObj->nama} ({$leaveTypeObj->maks_hari} hari).",
                ], 422);
            }

            if ($leaveTypeObj->potong_kuota_tahunan && ! $employee->isEligibleForAnnualLeave($startDate)) {
                $eligibleDate = $employee->annual_leave_eligible_date;
                $msg = $eligibleDate
                    ? "Pegawai baru berhak mengajukan Cuti Tahunan setelah genap 1 tahun masa kerja terhitung sejak pengangkatan (mulai " . $eligibleDate->translatedFormat('d F Y') . ")."
                    : "Pegawai belum memenuhi syarat 1 tahun masa kerja untuk mengajukan Cuti Tahunan.";
                DB::rollBack();
                return response()->json(['message' => $msg], 422);
            }
            $year = $startYear;
            $leaveBalance = EmployeeLeave::forEmployeeYear($employeeId, $year);
            $otherApprovedDays = (int) $leaveBalance->cuti_terpakai_n0;
            $availableQuota = max(0, (int) ($leaveBalance->hak_cuti_n ?? 12) - $otherApprovedDays)
                + (int) $leaveBalance->hak_n1_diakui
                + (int) $leaveBalance->hak_n2_diakui;
            if ($leaveTypeObj->potong_kuota_tahunan && in_array($status, ['DISETUJUI', 'APPROVED'], true) && $jumlahHari > $availableQuota) {
                DB::rollBack();
                return response()->json([
                    'message' => "Saldo cuti tahunan tidak mencukupi (tersedia {$availableQuota} hari, diajukan {$jumlahHari} hari).",
                ], 422);
            }

            $newlyStored = [];
            $formulir = $request->hasFile('file_scan_formulir')
                ? $this->storeScanFile($request->file('file_scan_formulir'), 'cuti_scans/formulir')
                : null;
            if ($formulir) {
                $newlyStored[] = $formulir['path'];
            }

            $suratIzinFile = $request->file('file_scan_surat_izin') ?: $request->file('file_scan');
            $suratIzin = $suratIzinFile
                ? $this->storeScanFile($suratIzinFile, 'cuti_scans/surat_izin')
                : null;
            if ($suratIzin) {
                $newlyStored[] = $suratIzin['path'];
            }

            $scanFormulirPath = $formulir['path'] ?? null;
            $scanFormulirNama = $formulir['name'] ?? null;
            $scanSuratIzinPath = $suratIzin['path'] ?? null;
            $scanSuratIzinNama = $suratIzin['name'] ?? null;
            $hasUploaded = $scanFormulirPath || $scanSuratIzinPath;

            $leaveReq = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::create([
                'employee_id' => $employeeId,
                'nomor_pengajuan' => !empty($validated['nomor_pengajuan']) ? strip_tags(trim($validated['nomor_pengajuan'])) : null,
                'tanggal_pengajuan' => $validated['tanggal_pengajuan'],
                'jenis_cuti' => strip_tags(trim($validated['jenis_cuti'])),
                'alasan_cuti' => strip_tags(trim($validated['alasan_cuti'] ?? $validated['jenis_cuti'])),
                'jumlah_hari' => (int) $validated['jumlah_hari'],
                'tanggal_mulai' => $validated['tanggal_mulai'],
                'tanggal_selesai' => $validated['tanggal_selesai'],
                'alamat_menjalankan_cuti' => strip_tags(trim($validated['alamat_menjalankan_cuti'] ?? ($employee->satuan_kerja ?? 'Balikpapan'))),
                'telepon' => strip_tags(trim($validated['telepon'] ?? ($employee->no_hp ?? '-'))),
                'sisa_n0' => max(0, (int) ($leaveBalance->hak_cuti_n ?? 12) - $otherApprovedDays),
                'sisa_n1' => $leaveBalance->hak_n1_diakui,
                'sisa_n2' => $leaveBalance->hak_n2_diakui,
                'status' => $status,
                'status_pertimbangan_atasan' => $status,
                'status_pertimbangan_pejabat' => $status,
                'catatan_atasan' => isset($validated['catatan_atasan']) ? strip_tags(trim($validated['catatan_atasan'])) : null,
                'scan_formulir_path' => $scanFormulirPath,
                'scan_formulir_nama' => $scanFormulirNama,
                'scan_surat_izin_path' => $scanSuratIzinPath,
                'scan_surat_izin_nama' => $scanSuratIzinNama,
                'scan_surat_path' => $scanSuratIzinPath,
                'scan_surat_nama' => $scanSuratIzinNama,
                'scan_surat_uploaded_at' => $hasUploaded ? Carbon::now() : null,
                'scan_surat_uploaded_by' => $hasUploaded ? Auth::id() : null,
            ]);

            // Sync cuti_terpakai_n0 for the year
            $year = (int) date('Y', strtotime($validated['tanggal_mulai']));
            $approvedDays = (int) \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)
                ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                ->annual()
                ->whereYear('tanggal_mulai', $year)
                ->sum('jumlah_hari');


            $leaveBalance->fill(['cuti_terpakai_n0' => $approvedDays])->save();

            $newRevisionSeq = $scanSuratIzinPath
                ? PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leaveReq->id)
                : null;

            DB::commit();

            if ($scanSuratIzinPath) {
                $leaveReq->archiveSuratIzin(Auth::id(), $newRevisionSeq);
            }

            return response()->json([
                'message' => 'Surat izin penetapan cuti berhasil dicatat!',
                'data' => $leaveReq,
            ], 201);
        } catch (\Illuminate\Validation\ValidationException|\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            DB::rollBack();
            if (!empty($newlyStored)) {
                Storage::disk('local')->delete($newlyStored);
            }
            throw $e;
        } catch (\Throwable $e) {
            DB::rollBack();
            if (!empty($newlyStored)) {
                Storage::disk('local')->delete($newlyStored);
            }
            return response()->json([
                'error' => 'Gagal mencatat penetapan cuti',
                'message' => config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan sistem saat menyimpan penetapan cuti.',
            ], 500);
        }
    }

    /**
     * Update an official leave record for an employee
     */
    public function updateRecord(Request $request, int $employeeId, int $requestId): JsonResponse
    {
        $employee = Employee::findOrFail($employeeId);
        if ($denied = $this->ensureNotSelfLeaveMutation($request, $employee)) {
            return $denied;
        }

        if ($employee->is_mmp) {
            return response()->json([
                'message' => 'Personil Masyarakat Mitra Polhut (MMP) tidak memiliki fasilitas cuti kepegawaian.',
            ], 422);
        }

        if (! $employee->isEffectiveActive()) {
            return response()->json([
                'message' => 'Pegawai berstatus nonaktif tidak memiliki hak cuti kepegawaian baru.',
            ], 422);
        }
        $leaveReq = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)->findOrFail($requestId);

        $validated = $request->validate([
            'nomor_pengajuan' => 'nullable|string|max:255',
            'tanggal_pengajuan' => 'required|date',
            'jenis_cuti' => 'required|string|max:100',
            'alasan_cuti' => 'nullable|string|max:500',
            'jumlah_hari' => 'required|integer|min:1|max:365',
            'tanggal_mulai' => 'required|date',
            'tanggal_selesai' => 'required|date|after_or_equal:tanggal_mulai',
            'alamat_menjalankan_cuti' => 'nullable|string|max:255',
            'telepon' => 'nullable|string|max:50',
            'catatan_atasan' => 'nullable|string|max:500',
            'status' => 'nullable|string|in:DISETUJUI,APPROVED,PENGAJUAN,DITOLAK',
            'file_scan_formulir' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
            'file_scan_surat_izin' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
            'file_scan' => 'nullable|file|mimes:pdf,jpg,jpeg,png|extensions:pdf,jpg,jpeg,png|max:10240',
        ]);

        if ($employee->inactive_effective_date && $validated['tanggal_selesai'] >= $employee->inactive_effective_date->toDateString()) {
            $tmt = $employee->inactive_effective_date->toDateString();
            return response()->json([
                'message' => "Pencatatan cuti tidak dapat diajukan melintasi tanggal TMT nonaktif ({$tmt}).",
            ], 422);
        }

        $startDate = Carbon::parse($validated['tanggal_mulai'])->startOfDay();
        $endDate = Carbon::parse($validated['tanggal_selesai'])->startOfDay();
        $newYear = $startDate->year;
        $endYear = $endDate->year;
        if ($newYear !== $endYear) {
            return response()->json([
                'message' => 'Penetapan cuti tidak boleh lintas tahun kalender. Silakan sesuaikan per tahun anggaran sesuai PerBKN 24/2017.',
            ], 422);
        }

        $calendarSpan = (int) $startDate->diffInDays($endDate) + 1;
        $jumlahHari = (int) $validated['jumlah_hari'];
        if ($jumlahHari > $calendarSpan) {
            return response()->json([
                'message' => "Jumlah hari cuti ({$jumlahHari} hari) melebihi rentang tanggal yang dipilih ({$calendarSpan} hari).",
            ], 422);
        }

        $suratIzinIncoming = $request->file('file_scan_surat_izin') ?: $request->file('file_scan');
        $precheckLeave = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)->findOrFail($requestId);
        $precheckedSuratIzinPath = $precheckLeave->scan_surat_izin_path ?: $precheckLeave->scan_surat_path ?: null;
        if ($suratIzinIncoming) {
            try {
                $precheckedSuratIzinPath = $precheckLeave->protectOfficialScanBeforeReplacement(Auth::id());
            } catch (\Throwable $e) {
                return response()->json([
                    'error' => 'Staging arsip resmi tidak tersedia',
                    'message' => $e->getMessage(),
                ], 503);
            }
        }

        $newRevisionSeq = null;
        DB::beginTransaction();
        try {
            $employee = Employee::lockForLeaveUpdate($employeeId);
            $leaveReq = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)->lockForUpdate()->findOrFail($requestId);
            if ($suratIzinIncoming && ($leaveReq->scan_surat_izin_path ?: $leaveReq->scan_surat_path ?: null) !== $precheckedSuratIzinPath) {
                DB::rollBack();
                return response()->json([
                    'error' => 'Konflik pembaruan dokumen',
                    'message' => 'Berkas surat izin berubah secara bersamaan; silakan ulangi unggahan.',
                ], 409);
            }
            $status = strtoupper($validated['status'] ?? $leaveReq->status);
            $leaveTypeObj = LeaveType::forEmployee($validated['jenis_cuti'], $employee);
            $validated['jenis_cuti'] = $leaveTypeObj->nama;

            if ($leaveTypeObj->maks_hari && $jumlahHari > $leaveTypeObj->maks_hari) {
                DB::rollBack();
                return response()->json([
                    'message' => "Jumlah hari cuti ({$jumlahHari} hari) melebihi batas maksimal jenis cuti {$leaveTypeObj->nama} ({$leaveTypeObj->maks_hari} hari).",
                ], 422);
            }

            if ($leaveTypeObj->potong_kuota_tahunan && ! $employee->isEligibleForAnnualLeave($startDate)) {
                $eligibleDate = $employee->annual_leave_eligible_date;
                $msg = $eligibleDate
                    ? "Pegawai baru berhak mengajukan Cuti Tahunan setelah genap 1 tahun masa kerja terhitung sejak pengangkatan (mulai " . $eligibleDate->translatedFormat('d F Y') . ")."
                    : "Pegawai belum memenuhi syarat 1 tahun masa kerja untuk mengajukan Cuti Tahunan.";
                DB::rollBack();
                return response()->json(['message' => $msg], 422);
            }
            $oldYear = (int) date('Y', strtotime($leaveReq->tanggal_mulai));
            $leaveBalance = EmployeeLeave::forEmployeeYear($employeeId, $newYear);
            $otherApprovedDays = (int) \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)
                ->where('id', '!=', $requestId)
                ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                ->annual()
                ->whereYear('tanggal_mulai', $newYear)
                ->sum('jumlah_hari');
            $availableQuota = max(0, (int) ($leaveBalance->hak_cuti_n ?? 12) - $otherApprovedDays)
                + (int) $leaveBalance->hak_n1_diakui
                + (int) $leaveBalance->hak_n2_diakui;
            if ($leaveTypeObj->potong_kuota_tahunan && in_array($status, ['DISETUJUI', 'APPROVED'], true) && $jumlahHari > $availableQuota) {
                DB::rollBack();
                return response()->json([
                    'message' => "Saldo cuti tahunan tidak mencukupi (tersedia {$availableQuota} hari, diajukan {$jumlahHari} hari).",
                ], 422);
            }
            $updatePayload = [
                'nomor_pengajuan' => !empty($validated['nomor_pengajuan']) ? strip_tags(trim($validated['nomor_pengajuan'])) : null,
                'tanggal_pengajuan' => $validated['tanggal_pengajuan'],
                'jenis_cuti' => strip_tags(trim($validated['jenis_cuti'])),
                'alasan_cuti' => strip_tags(trim($validated['alasan_cuti'] ?? $validated['jenis_cuti'])),
                'jumlah_hari' => (int) $validated['jumlah_hari'],
                'tanggal_mulai' => $validated['tanggal_mulai'],
                'tanggal_selesai' => $validated['tanggal_selesai'],
                'alamat_menjalankan_cuti' => strip_tags(trim($validated['alamat_menjalankan_cuti'] ?? ($employee->satuan_kerja ?? 'Balikpapan'))),
                'telepon' => strip_tags(trim($validated['telepon'] ?? ($employee->no_hp ?? '-'))),
                'sisa_n0' => max(0, (int) ($leaveBalance->hak_cuti_n ?? 12) - $otherApprovedDays),
                'sisa_n1' => $leaveBalance->hak_n1_diakui,
                'sisa_n2' => $leaveBalance->hak_n2_diakui,
                'status' => $status,
                'status_pertimbangan_atasan' => $status,
                'status_pertimbangan_pejabat' => $status,
                'catatan_atasan' => isset($validated['catatan_atasan']) ? strip_tags(trim($validated['catatan_atasan'])) : null,
            ];

            $newlyStored = [];
            $oldPathsToDelete = [];
            $hasUploaded = false;
            if ($request->hasFile('file_scan_formulir')) {
                $oldPathsToDelete[] = $leaveReq->scan_formulir_path;
                $stored = $this->storeScanFile($request->file('file_scan_formulir'), 'cuti_scans/formulir');
                $newlyStored[] = $stored['path'];
                $updatePayload['scan_formulir_path'] = $stored['path'];
                $updatePayload['scan_formulir_nama'] = $stored['name'];
                $hasUploaded = true;
            }

            $suratIzinFile = $request->file('file_scan_surat_izin') ?: $request->file('file_scan');
            if ($suratIzinFile) {
                $oldPathsToDelete[] = $leaveReq->scan_surat_izin_path;
                $oldPathsToDelete[] = $leaveReq->scan_surat_path;
                $stored = $this->storeScanFile($suratIzinFile, 'cuti_scans/surat_izin');
                $newlyStored[] = $stored['path'];
                $updatePayload['scan_surat_izin_path'] = $stored['path'];
                $updatePayload['scan_surat_izin_nama'] = $stored['name'];
                $updatePayload['scan_surat_path'] = $stored['path'];
                $updatePayload['scan_surat_nama'] = $stored['name'];
                $hasUploaded = true;
            }

            if ($hasUploaded) {
                $updatePayload['scan_surat_uploaded_at'] = Carbon::now();
                $updatePayload['scan_surat_uploaded_by'] = Auth::id();
            }

            $leaveReq->update($updatePayload);

            // Sync years
            $yearsToSync = array_unique([$oldYear, $newYear]);
            foreach ($yearsToSync as $y) {
                $approvedDays = (int) \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)
                    ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                    ->annual()
                    ->whereYear('tanggal_mulai', $y)
                    ->sum('jumlah_hari');

                $leave = EmployeeLeave::where('employee_id', $employeeId)->where('year', $y)->first();
                if ($leave) {
                    $leave->update(['cuti_terpakai_n0' => $approvedDays]);
                }
            }

            if ($suratIzinFile) {
                $newRevisionSeq = PendingArchiveStagingService::allocateSourceRevisionSeq('cuti', $leaveReq->id);
                PendingArchiveStagingService::markActivePendingSuperseded('cuti', $leaveReq->id, $newRevisionSeq);
            }

            DB::commit();

            $stalePaths = array_values(array_unique(array_filter(array_diff($oldPathsToDelete, $newlyStored))));
            foreach ($stalePaths as $stalePath) {
                PendingArchiveStagingService::safeDeleteSourceIfUnreferenced('local', $stalePath);
            }

            if ($suratIzinFile) {
                $leaveReq->fresh()?->archiveSuratIzin(Auth::id(), $newRevisionSeq);
            }

            return response()->json([
                'message' => 'Penetapan cuti berhasil diperbarui!',
                'data' => $leaveReq->fresh(),
            ]);
        } catch (\Illuminate\Validation\ValidationException|\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            DB::rollBack();
            if (!empty($newlyStored)) {
                Storage::disk('local')->delete($newlyStored);
            }
            throw $e;
        } catch (\Throwable $e) {
            DB::rollBack();
            if (!empty($newlyStored)) {
                Storage::disk('local')->delete($newlyStored);
            }
            return response()->json([
                'error' => 'Gagal memperbarui penetapan cuti',
                'message' => config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan sistem saat memperbarui penetapan cuti.',
            ], 500);
        }
    }

    /**
     * Delete an official leave record for an employee
     */
    public function destroyRecord(Request $request, int $employeeId, int $requestId): JsonResponse
    {
        $employee = Employee::find($employeeId);
        if ($employee && ($denied = $this->ensureNotSelfLeaveMutation($request, $employee))) {
            return $denied;
        }

        $leaveReq = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)->findOrFail($requestId);

        DB::beginTransaction();
        try {
            Employee::lockForLeaveUpdate($employeeId);
            $leaveReq = \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)->lockForUpdate()->findOrFail($requestId);
            $year = (int) date('Y', strtotime($leaveReq->tanggal_mulai));
            $hadSuratIzin = ! empty($leaveReq->scan_surat_izin_path ?: $leaveReq->scan_surat_path);
            $retainOfficialArchive = $leaveReq->shouldRetainOfficialArchive();
            $leaveReq->delete();

            $approvedDays = (int) \App\Modules\Kepegawaian\Models\EmployeeLeaveRequest::where('employee_id', $employeeId)
                ->whereIn('status', ['DISETUJUI', 'APPROVED', 'disetujui', 'approved'])
                ->annual()
                ->whereYear('tanggal_mulai', $year)
                ->sum('jumlah_hari');

            $leave = EmployeeLeave::where('employee_id', $employeeId)->where('year', $year)->first();
            if ($leave) {
                $leave->update(['cuti_terpakai_n0' => $approvedDays]);
            }

            DB::commit();

            if ($hadSuratIzin && ! $retainOfficialArchive) {
                $leaveReq->purgeSuratIzinArchive();
            }

            return response()->json([
                'message' => 'Penetapan cuti berhasil dihapus.',
            ]);
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException $e) {
            DB::rollBack();
            throw $e;
        } catch (\Throwable $e) {
            DB::rollBack();
            return response()->json([
                'error' => 'Gagal menghapus penetapan cuti',
                'message' => config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan sistem saat menghapus penetapan cuti.',
            ], 500);
        }
    }
}
