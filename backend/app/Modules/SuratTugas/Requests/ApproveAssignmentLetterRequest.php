<?php

namespace App\Modules\SuratTugas\Requests;

class ApproveAssignmentLetterRequest extends AssignmentLetterRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user && ($user->isAdminFor('surat_tugas') || $user->hasPermission('surat_tugas.approve'));
    }

    public function rules(): array
    {
        $rules = parent::rules();
        // Approval accepts partial edits; the merged document is checked before publication.
        foreach (['maksud_tujuan', 'tanggal_mulai', 'tanggal_selesai', 'sumber_dana', 'employees'] as $field) {
            $rules[$field] = match ($field) {
                'tanggal_mulai', 'tanggal_selesai' => 'nullable|date',
                'employees' => 'nullable|array|max:50',
                'maksud_tujuan' => 'nullable|string|max:5000',
                default => 'nullable|string|max:255',
            };
        }
        $rules['status'] = 'nullable|in:pending,approved,PENDING,APPROVED';
        $rules['employee_ids'] = 'nullable|array|max:50';
        $rules['employee_ids.*'] = 'required|integer|exists:kpg_employees,id';
        unset($rules['file_surat']);

        return $rules;
    }
}
