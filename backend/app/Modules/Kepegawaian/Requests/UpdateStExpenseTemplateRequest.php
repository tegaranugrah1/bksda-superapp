<?php

namespace App\Modules\Kepegawaian\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateStExpenseTemplateRequest extends FormRequest
{
    public function authorize(): bool
    {
        return (bool) $this->user()?->isAdminFor('kepegawaian');
    }

    public function rules(): array
    {
        $id = $this->route('id');

        return [
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'short_label' => ['sometimes', 'required', 'string', 'max:20'],
            'code' => ['nullable', 'string', 'max:100', Rule::unique('st_expense_templates', 'code')->ignore($id)],
            'category' => ['nullable', 'string', 'in:dipa,kerjasama,hibah_folu,dl1,other,DIPA,KERJASAMA,HIBAH_FOLU,DL1,OTHER'],
            'biaya_text' => ['nullable', 'string', 'max:5000'],
            'dasar_text' => ['nullable', 'string', 'max:5000'],
            'is_active' => ['nullable', 'boolean'],
            'is_default' => ['nullable', 'boolean'],
            'sort_order' => ['nullable', 'integer'],
        ];
    }
}
