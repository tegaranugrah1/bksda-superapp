<?php

namespace App\Modules\Bmn\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Bmn\Models\Asset;
use App\Modules\Bmn\Models\HandoverAgreement;
use App\Modules\Bmn\Resources\HandoverAgreementResource;
use App\Modules\Bmn\Traits\ResolvesDocumentStatus;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class HandoverAgreementController extends Controller
{
    use ResolvesDocumentStatus;
    public function index(Request $request)
    {
        $request->validate([
            'variant' => ['nullable', Rule::in(['general_goods', 'vehicle'])],
            'employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = HandoverAgreement::with(['firstPartyEmployee', 'secondPartyEmployee', 'generator'])
            ->latest('document_date')
            ->latest();

        if ($request->filled('variant')) {
            $query->where('variant', $request->query('variant'));
        }

        if ($request->filled('employee_id')) {
            $employeeId = $request->integer('employee_id');
            $query->where(function ($q) use ($employeeId) {
                $q->where('first_party_employee_id', $employeeId)
                    ->orWhere('second_party_employee_id', $employeeId);
            });
        }

        return HandoverAgreementResource::collection($query->paginate($request->integer('per_page', 10)));
    }

    public function show(string $id): JsonResponse
    {
        $agreement = HandoverAgreement::with(['firstPartyEmployee', 'secondPartyEmployee', 'generator'])->findOrFail($id);

        return response()->json(['data' => new HandoverAgreementResource($agreement)]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'variant' => ['required', Rule::in(['general_goods', 'vehicle'])],
            'title' => ['required', 'string', 'max:180'],
            'number' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', 'string', Rule::in(['draft', 'published'])],
            'kap' => ['nullable', 'string', 'max:30'],
            'document_date' => ['required', 'date'],
            'first_party_employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'second_party_employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'first_party' => ['required', 'array'],
            'first_party.name' => ['required', 'string', 'max:255'],
            'first_party.idType' => ['nullable', 'string', 'max:20'],
            'first_party.nip' => ['nullable', 'string', 'max:60'],
            'first_party.rank' => ['nullable', 'string', 'max:120'],
            'first_party.position' => ['nullable', 'string', 'max:255'],
            'first_party.address' => ['nullable', 'string', 'max:255'],
            'second_party' => ['required', 'array'],
            'second_party.name' => ['required', 'string', 'max:255'],
            'second_party.idType' => ['nullable', 'string', 'max:20'],
            'second_party.nip' => ['nullable', 'string', 'max:60'],
            'second_party.rank' => ['nullable', 'string', 'max:120'],
            'second_party.position' => ['nullable', 'string', 'max:255'],
            'second_party.address' => ['nullable', 'string', 'max:255'],
            'witness' => ['nullable', 'array'],
            'witness.name' => ['nullable', 'string', 'max:255'],
            'witness.nip' => ['nullable', 'string', 'max:60'],
            'witness.position' => ['nullable', 'string', 'max:255'],
            'witness.label' => ['nullable', 'string', 'max:160'],
            'items' => ['required_if:variant,general_goods', 'array', 'max:500'],
            'items.*.asset_id' => ['nullable', 'uuid', Rule::exists('bmn_assets', 'id')->whereNull('deleted_at')],
            'items.*.name' => ['required_if:variant,general_goods', 'string', 'max:255'],
            'items.*.merk_tipe' => ['nullable', 'string', 'max:255'],
            'items.*.quantity' => ['required_if:variant,general_goods'],
            'items.*.nup' => ['nullable', 'string', 'max:80'],
            'items.*.foto_depan_url' => ['nullable', 'string'],
            'items.*.foto_belakang_url' => ['nullable', 'string'],
            'items.*.foto_kiri_url' => ['nullable', 'string'],
            'items.*.foto_kanan_url' => ['nullable', 'string'],
            'items.*.foto_geotag_url' => ['nullable', 'string'],
            'items.*.foto_url' => ['nullable', 'string'],
            'items.*.photos' => ['nullable', 'array'],
            'asset_ids' => ['required_if:variant,vehicle', 'array', 'max:500'],
            'asset_ids.*' => ['uuid', Rule::exists('bmn_assets', 'id')->whereNull('deleted_at')],
            'metadata' => ['nullable', 'array'],
            'metadata.description' => ['nullable', 'string', 'max:500'],
            'metadata.receipt_clause' => ['nullable', 'string', 'max:5000'],
            'metadata.signer_count' => ['nullable', 'integer', Rule::in([2, 3])],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);

        $variant = $validated['variant'];
        $items = $variant === 'vehicle'
            ? $this->vehicleItems($validated['asset_ids'] ?? [])
            : $this->generalItems($validated['items'] ?? []);

        if (empty($items)) {
            return response()->json(['message' => 'Minimal satu barang harus dicatat.'], 422);
        }

        $status = $this->determineStatus($validated['number'] ?? null, $validated['status'] ?? null);

        $agreement = HandoverAgreement::create([
            'variant' => $variant,
            'first_party_employee_id' => $validated['first_party_employee_id'] ?? null,
            'second_party_employee_id' => $validated['second_party_employee_id'] ?? null,
            'generated_by' => $request->user()?->id,
            'title' => $validated['title'],
            'number' => $validated['number'] ?? '-',
            'status' => $status,
            'kap' => $validated['kap'] ?? 'KAP.03.02',
            'document_date' => $validated['document_date'],
            'first_party_snapshot' => $this->partySnapshot($validated['first_party']),
            'second_party_snapshot' => $this->partySnapshot($validated['second_party']),
            'witness_snapshot' => $this->witnessSnapshot($validated['witness'] ?? null),
            'items_snapshot' => $items,
            'asset_ids' => $variant === 'vehicle' ? array_values($validated['asset_ids'] ?? []) : null,
            'metadata' => $validated['metadata'] ?? [],
            'notes' => $validated['notes'] ?? null,
        ]);

        return response()->json([
            'message' => 'BA Serah Terima berhasil disimpan.',
            'data' => new HandoverAgreementResource($agreement->load(['firstPartyEmployee', 'secondPartyEmployee', 'generator'])),
        ], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $agreement = HandoverAgreement::findOrFail($id);

        $validated = $request->validate([
            'variant' => ['required', Rule::in(['general_goods', 'vehicle'])],
            'title' => ['required', 'string', 'max:180'],
            'number' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', 'string', Rule::in(['draft', 'published'])],
            'kap' => ['nullable', 'string', 'max:30'],
            'document_date' => ['required', 'date'],
            'first_party_employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'second_party_employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'first_party' => ['required', 'array'],
            'first_party.name' => ['required', 'string', 'max:255'],
            'first_party.idType' => ['nullable', 'string', 'max:20'],
            'first_party.nip' => ['nullable', 'string', 'max:60'],
            'first_party.rank' => ['nullable', 'string', 'max:120'],
            'first_party.position' => ['nullable', 'string', 'max:255'],
            'first_party.address' => ['nullable', 'string', 'max:255'],
            'second_party' => ['required', 'array'],
            'second_party.name' => ['required', 'string', 'max:255'],
            'second_party.idType' => ['nullable', 'string', 'max:20'],
            'second_party.nip' => ['nullable', 'string', 'max:60'],
            'second_party.rank' => ['nullable', 'string', 'max:120'],
            'second_party.position' => ['nullable', 'string', 'max:255'],
            'second_party.address' => ['nullable', 'string', 'max:255'],
            'witness' => ['nullable', 'array'],
            'witness.name' => ['nullable', 'string', 'max:255'],
            'witness.nip' => ['nullable', 'string', 'max:60'],
            'witness.position' => ['nullable', 'string', 'max:255'],
            'witness.label' => ['nullable', 'string', 'max:160'],
            'items' => ['required_if:variant,general_goods', 'array', 'max:500'],
            'items.*.asset_id' => ['nullable', 'uuid', Rule::exists('bmn_assets', 'id')->whereNull('deleted_at')],
            'items.*.name' => ['required_if:variant,general_goods', 'string', 'max:255'],
            'items.*.merk_tipe' => ['nullable', 'string', 'max:255'],
            'items.*.quantity' => ['required_if:variant,general_goods'],
            'items.*.nup' => ['nullable', 'string', 'max:80'],
            'items.*.foto_depan_url' => ['nullable', 'string'],
            'items.*.foto_belakang_url' => ['nullable', 'string'],
            'items.*.foto_kiri_url' => ['nullable', 'string'],
            'items.*.foto_kanan_url' => ['nullable', 'string'],
            'items.*.foto_geotag_url' => ['nullable', 'string'],
            'items.*.foto_url' => ['nullable', 'string'],
            'items.*.photos' => ['nullable', 'array'],
            'asset_ids' => ['required_if:variant,vehicle', 'array', 'max:500'],
            'asset_ids.*' => ['uuid', Rule::exists('bmn_assets', 'id')->whereNull('deleted_at')],
            'metadata' => ['nullable', 'array'],
            'metadata.description' => ['nullable', 'string', 'max:500'],
            'metadata.receipt_clause' => ['nullable', 'string', 'max:5000'],
            'metadata.signer_count' => ['nullable', 'integer', Rule::in([2, 3])],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);

        $variant = $validated['variant'];
        $items = $variant === 'vehicle'
            ? $this->vehicleItems($validated['asset_ids'] ?? [])
            : $this->generalItems($validated['items'] ?? []);

        if (empty($items)) {
            return response()->json(['message' => 'Minimal satu barang harus dicatat.'], 422);
        }

        $status = $this->determineStatus($validated['number'] ?? null, $validated['status'] ?? null);

        $agreement->update([
            'variant' => $variant,
            'first_party_employee_id' => $validated['first_party_employee_id'] ?? null,
            'second_party_employee_id' => $validated['second_party_employee_id'] ?? null,
            'title' => $validated['title'],
            'number' => $validated['number'] ?? $agreement->number,
            'status' => $status,
            'kap' => $validated['kap'] ?? $agreement->kap,
            'document_date' => $validated['document_date'],
            'first_party_snapshot' => $this->partySnapshot($validated['first_party']),
            'second_party_snapshot' => $this->partySnapshot($validated['second_party']),
            'witness_snapshot' => $this->witnessSnapshot($validated['witness'] ?? null),
            'items_snapshot' => $items,
            'asset_ids' => $variant === 'vehicle' ? array_values($validated['asset_ids'] ?? []) : null,
            'metadata' => $validated['metadata'] ?? $agreement->metadata,
            'notes' => $validated['notes'] ?? null,
        ]);

        return response()->json([
            'message' => 'BA Serah Terima berhasil diperbarui.',
            'data' => new HandoverAgreementResource($agreement->fresh(['firstPartyEmployee', 'secondPartyEmployee', 'generator'])),
        ]);
    }

    public function destroy(string $id): JsonResponse
    {
        $agreement = HandoverAgreement::findOrFail($id);
        $agreement->delete();

        return response()->json([
            'message' => 'Riwayat BA Serah Terima berhasil dihapus.',
        ]);
    }

    private function partySnapshot(array $party): array
    {
        return [
            'name' => $party['name'],
            'idType' => $party['idType'] ?? 'NIP',
            'nip' => $party['nip'] ?? null,
            'rank' => $party['rank'] ?? null,
            'position' => $party['position'] ?? null,
            'address' => $party['address'] ?? null,
        ];
    }

    private function witnessSnapshot(?array $witness): ?array
    {
        if (!$witness || empty($witness['name'])) {
            return null;
        }

        return [
            'name' => $witness['name'],
            'nip' => $witness['nip'] ?? null,
            'position' => $witness['position'] ?? null,
            'label' => $witness['label'] ?? 'Mengetahui,',
        ];
    }

    private function generalItems(array $items): array
    {
        return collect($items)
            ->filter(fn ($item) => trim((string) ($item['name'] ?? '')) !== '')
            ->map(fn ($item) => [
                'asset_id' => $item['asset_id'] ?? null,
                'name' => trim((string) $item['name']),
                'merk_tipe' => $item['merk_tipe'] ?? null,
                'quantity' => is_numeric($item['quantity'] ?? null)
                    ? (int) $item['quantity']
                    : (trim((string) ($item['quantity'] ?? '1')) ?: 1),
                'nup' => $item['nup'] ?? null,
                'foto_depan_url' => $this->sanitizePhotoUrl($item['foto_depan_url'] ?? null),
                'foto_belakang_url' => $this->sanitizePhotoUrl($item['foto_belakang_url'] ?? null),
                'foto_kiri_url' => $this->sanitizePhotoUrl($item['foto_kiri_url'] ?? null),
                'foto_kanan_url' => $this->sanitizePhotoUrl($item['foto_kanan_url'] ?? null),
                'foto_geotag_url' => $this->sanitizePhotoUrl($item['foto_geotag_url'] ?? null),
                'foto_url' => $this->sanitizePhotoUrl($item['foto_url'] ?? null),
                'photos' => array_values(array_filter(array_map(
                    fn ($photo) => is_string($photo) ? $this->sanitizePhotoUrl($photo) : null,
                    is_array($item['photos'] ?? null) ? $item['photos'] : []
                ))),
            ])
            ->values()
            ->all();
    }

    private function sanitizePhotoUrl(?string $url): ?string
    {
        if (! is_string($url) || trim($url) === '') {
            return null;
        }

        $clean = \App\Modules\Bmn\Resources\AssetResource::stripQueryTokens(trim($url));
        if (! is_string($clean)) {
            return null;
        }

        if (str_starts_with($clean, '/api/bmn/') || str_starts_with($clean, '/storage/')
            || str_starts_with($clean, 'http://') || str_starts_with($clean, 'https://')) {
            return $clean;
        }

        return null;
    }

    private function vehicleItems(array $assetIds): array
    {
        return Asset::query()
            ->whereIn('id', $assetIds)
            ->orderBy('nama_barang')
            ->get()
            ->map(function (Asset $asset) {
                $v = $asset->updated_at?->timestamp ?: time();
                return [
                    'asset_id' => $asset->id,
                    'name' => $asset->nama_barang,
                    'vehicle_type' => $asset->nama_barang,
                    'merk_tipe' => $asset->merk_tipe ?: $asset->merk,
                    'no_polisi' => $asset->no_polisi,
                    'no_mesin' => $asset->no_mesin,
                    'no_rangka' => $asset->no_rangka,
                    'kode_barang' => $asset->kode_barang,
                    'nup' => $asset->nup,
                    'foto_depan_url' => $asset->foto_depan_path ? "/api/bmn/assets/{$asset->id}/photo/depan/view?v={$v}" : null,
                    'foto_belakang_url' => $asset->foto_belakang_path ? "/api/bmn/assets/{$asset->id}/photo/belakang/view?v={$v}" : null,
                    'foto_kiri_url' => $asset->foto_kiri_path ? "/api/bmn/assets/{$asset->id}/photo/kiri/view?v={$v}" : null,
                    'foto_kanan_url' => $asset->foto_kanan_path ? "/api/bmn/assets/{$asset->id}/photo/kanan/view?v={$v}" : null,
                    'foto_geotag_url' => $asset->foto_geotag_path ? "/api/bmn/assets/{$asset->id}/photo/geotag/view?v={$v}" : $this->sanitizePhotoUrl($asset->foto_geotag_url),
                    'foto_url' => $this->sanitizePhotoUrl($asset->foto_url),
                ];
            })
            ->values()
            ->all();
    }
}
