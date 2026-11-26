<?php

namespace App\Modules\Kepegawaian\Requests;

use Illuminate\Foundation\Http\FormRequest;

class EmployeeAccessRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->role === 'super_admin';
    }

    public function rules(): array
    {
        return [
            // Jabatan sistemik (Bukan jabatan fungsional instansi)
            'role' => 'required|string|in:super_admin,admin,user,pegawai',
            'is_active' => 'sometimes|required|boolean',

            // Modul akses (bisa kosong untuk super_admin)
            'access_modules' => 'nullable|array',
            'access_modules.*' => 'string',

            // Role per modul ('user' | 'admin'); opsional untuk backward compatibility
            'module_roles' => 'nullable|array',
            'module_roles.*' => 'string|in:user,admin',

            // Opsional: validasi eksplisit unit kantor induk BKSDA Drive dari UI/caller IAM
            'drive_admin_unit_id' => 'nullable|integer|exists:drive_units,id',

            // Granular permissions (bisa kosong)
            'permissions' => 'nullable|array',
            'permissions.*' => 'string',

            // Password bersifat opsional (hanya diisi jika membuat akun baru / mereset)
            // Panjang minimal 8 karakter demi keamanan dasar
            'password' => 'sometimes|nullable|string|min:8',
        ];
    }

    /**
     * Prepare the data for validation.
     * Remove password field if it's empty string (frontend sends "" by default)
     */
    protected function prepareForValidation(): void
    {
        if ($this->password === '' || $this->password === null) {
            $this->request->remove('password');
        }
    }

    public function messages(): array
    {
        return [
            'role.in' => 'Peran (Role) tidak valid.',
        ];
    }
}
