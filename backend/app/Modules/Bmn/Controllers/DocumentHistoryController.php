<?php

namespace App\Modules\Bmn\Controllers;

use App\Http\Controllers\Controller;
use App\Modules\Bmn\Models\CoveringLetter;
use App\Modules\Bmn\Models\HandoverAgreement;
use App\Modules\Bmn\Models\PowerOfAttorney;
use App\Modules\Bmn\Models\UsageAgreement;
use App\Modules\Bmn\Resources\CoveringLetterResource;
use App\Modules\Bmn\Resources\HandoverAgreementResource;
use App\Modules\Bmn\Resources\PowerOfAttorneyResource;
use App\Modules\Bmn\Resources\UsageAgreementResource;
use App\Support\Security\LikePattern;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class DocumentHistoryController extends Controller
{
    public function index(Request $request)
    {
        $validated = $request->validate([
            'type' => ['nullable', Rule::in(['all', 'usage_agreement', 'handover_agreement', 'power_of_attorney', 'covering_letter'])],
            'employee_id' => ['nullable', 'integer', 'exists:kpg_employees,id'],
            'search' => ['nullable', 'string', 'max:120'],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:50'],
        ]);

        $type = $validated['type'] ?? 'all';
        $perPage = (int) ($validated['per_page'] ?? 10);
        $employeeId = $validated['employee_id'] ?? null;
        $rawSearch = trim((string) ($validated['search'] ?? ''));
        $search = $rawSearch !== '' ? LikePattern::contains($rawSearch, 120) : '';

        $queries = [];

        if ($type === 'all' || $type === 'usage_agreement') {
            $queries[] = $this->usageHistoryQuery($employeeId, $search);
        }

        if ($type === 'all' || $type === 'handover_agreement') {
            $queries[] = $this->handoverHistoryQuery($employeeId, $search);
        }

        if ($type === 'all' || $type === 'power_of_attorney') {
            $queries[] = $this->powerOfAttorneyHistoryQuery($employeeId, $search);
        }

        if ($type === 'all' || $type === 'covering_letter') {
            $queries[] = $this->coveringLetterHistoryQuery($employeeId, $search);
        }

        $combined = array_shift($queries);
        foreach ($queries as $query) {
            $combined->unionAll($query);
        }

        $paginator = DB::query()
            ->fromSub($combined, 'document_histories')
            ->orderByDesc('document_date')
            ->orderByDesc('created_at')
            ->paginate($perPage);

        $rows = collect($paginator->items());
        $usageIds = $rows->where('document_type', 'usage_agreement')->pluck('id')->all();
        $handoverIds = $rows->where('document_type', 'handover_agreement')->pluck('id')->all();
        $powerOfAttorneyIds = $rows->where('document_type', 'power_of_attorney')->pluck('id')->all();
        $coveringLetterIds = $rows->where('document_type', 'covering_letter')->pluck('id')->all();

        $usageModels = UsageAgreement::with(['employee', 'generator'])
            ->whereIn('id', $usageIds)
            ->get()
            ->keyBy('id');

        $handoverModels = HandoverAgreement::with(['firstPartyEmployee', 'secondPartyEmployee', 'generator'])
            ->whereIn('id', $handoverIds)
            ->get()
            ->keyBy('id');

        $powerOfAttorneyModels = PowerOfAttorney::with(['employee', 'generator'])
            ->whereIn('id', $powerOfAttorneyIds)
            ->get()
            ->keyBy('id');

        $coveringLetterModels = CoveringLetter::with(['senderEmployee', 'generator'])
            ->whereIn('id', $coveringLetterIds)
            ->get()
            ->keyBy('id');

        $data = $rows->map(function ($row) use ($request, $usageModels, $handoverModels, $powerOfAttorneyModels, $coveringLetterModels) {
            if ($row->document_type === 'usage_agreement') {
                $payload = (new UsageAgreementResource($usageModels[$row->id]))->resolve($request);
                $payload['document_type'] = 'usage_agreement';
                return $payload;
            }

            if ($row->document_type === 'power_of_attorney') {
                $payload = (new PowerOfAttorneyResource($powerOfAttorneyModels[$row->id]))->resolve($request);
                $payload['document_type'] = 'power_of_attorney';
                return $payload;
            }

            if ($row->document_type === 'covering_letter') {
                $payload = (new CoveringLetterResource($coveringLetterModels[$row->id]))->resolve($request);
                $payload['document_type'] = 'covering_letter';
                return $payload;
            }

            $payload = (new HandoverAgreementResource($handoverModels[$row->id]))->resolve($request);
            $payload['document_type'] = 'handover_agreement';
            return $payload;
        })->values();

        return response()->json([
            'data' => $data,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'from' => $paginator->firstItem(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'to' => $paginator->lastItem(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    private function jsonCastType(): string
    {
        return DB::connection()->getDriverName() === 'pgsql' ? 'TEXT' : 'CHAR';
    }

    private function usageHistoryQuery(?int $employeeId, string $search)
    {
        $query = UsageAgreement::query()
            ->select([
                'id',
                'document_date',
                'created_at',
                DB::raw("'usage_agreement' as document_type"),
            ]);

        if ($employeeId) {
            $query->where('employee_id', $employeeId);
        }

        if ($search !== '') {
            $needle = $search;
            $likeOp = LikePattern::operator();
            $castType = $this->jsonCastType();
            $query->where(function ($q) use ($needle, $likeOp, $castType) {
                $q->whereRaw("number {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(first_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(second_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(assets_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereHas('employee', function ($employeeQuery) use ($needle, $likeOp) {
                        $employeeQuery->whereRaw("nama_lengkap {$likeOp} ? ESCAPE '!'", [$needle])
                            ->orWhereRaw("nip {$likeOp} ? ESCAPE '!'", [$needle]);
                    })
                    ->orWhereHas('generator', fn ($generatorQuery) => $generatorQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$needle]));
            });
        }

        return $query;
    }

    private function handoverHistoryQuery(?int $employeeId, string $search)
    {
        $query = HandoverAgreement::query()
            ->select([
                'id',
                'document_date',
                'created_at',
                DB::raw("'handover_agreement' as document_type"),
            ]);

        if ($employeeId) {
            $query->where(function ($q) use ($employeeId) {
                $q->where('first_party_employee_id', $employeeId)
                    ->orWhere('second_party_employee_id', $employeeId);
            });
        }

        if ($search !== '') {
            $needle = $search;
            $likeOp = LikePattern::operator();
            $castType = $this->jsonCastType();
            $query->where(function ($q) use ($needle, $likeOp, $castType) {
                $q->whereRaw("number {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("title {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("variant {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(first_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(second_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(items_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereHas('generator', fn ($generatorQuery) => $generatorQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$needle]));
            });
        }

        return $query;
    }

    private function powerOfAttorneyHistoryQuery(?int $employeeId, string $search)
    {
        $query = PowerOfAttorney::query()
            ->select([
                'id',
                'document_date',
                'created_at',
                DB::raw("'power_of_attorney' as document_type"),
            ]);

        if ($employeeId) {
            $query->where('employee_id', $employeeId);
        }

        if ($search !== '') {
            $needle = $search;
            $likeOp = LikePattern::operator();
            $castType = $this->jsonCastType();
            $query->where(function ($q) use ($needle, $likeOp, $castType) {
                $q->whereRaw("number {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(first_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(second_party_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(assets_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereHas('employee', function ($employeeQuery) use ($needle, $likeOp) {
                        $employeeQuery->whereRaw("nama_lengkap {$likeOp} ? ESCAPE '!'", [$needle])
                            ->orWhereRaw("nip {$likeOp} ? ESCAPE '!'", [$needle]);
                    })
                    ->orWhereHas('generator', fn ($generatorQuery) => $generatorQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$needle]));
            });
        }

        return $query;
    }

    private function coveringLetterHistoryQuery(?int $employeeId, string $search)
    {
        $query = CoveringLetter::query()
            ->select([
                'id',
                'document_date',
                'created_at',
                DB::raw("'covering_letter' as document_type"),
            ]);

        if ($employeeId) {
            $query->where('sender_employee_id', $employeeId);
        }

        if ($search !== '') {
            $needle = $search;
            $likeOp = LikePattern::operator();
            $castType = $this->jsonCastType();
            $query->where(function ($q) use ($needle, $likeOp, $castType) {
                $q->whereRaw("number {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("regarding {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("recipient_title {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("recipient_location {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(sender_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(receiver_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereRaw("CAST(items_snapshot AS {$castType}) {$likeOp} ? ESCAPE '!'", [$needle])
                    ->orWhereHas('senderEmployee', function ($employeeQuery) use ($needle, $likeOp) {
                        $employeeQuery->whereRaw("nama_lengkap {$likeOp} ? ESCAPE '!'", [$needle])
                            ->orWhereRaw("nip {$likeOp} ? ESCAPE '!'", [$needle]);
                    })
                    ->orWhereHas('generator', fn ($generatorQuery) => $generatorQuery->whereRaw("name {$likeOp} ? ESCAPE '!'", [$needle]));
            });
        }

        return $query;
    }
}
