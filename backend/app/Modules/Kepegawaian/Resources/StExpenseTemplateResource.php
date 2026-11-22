<?php

namespace App\Modules\Kepegawaian\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class StExpenseTemplateResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'short_label' => $this->short_label,
            'code' => $this->code,
            'category' => $this->category,
            'biaya_text' => $this->biaya_text,
            'dasar_text' => $this->dasar_text,
            'is_active' => (bool) $this->is_active,
            'is_default' => (bool) $this->is_default,
            'sort_order' => (int) ($this->sort_order ?? 0),
            'created_by' => $request->user() ? $this->created_by : null,
            'updated_by' => $request->user() ? $this->updated_by : null,
            'created_at' => $this->created_at,
            'updated_at' => $this->updated_at,
        ];
    }
}
