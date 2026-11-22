<?php

namespace App\Modules\Inventory\Exports;

use App\Modules\Inventory\Models\StockTransaction;
use App\Support\Security\SpreadsheetSanitizer;
use Illuminate\Support\Collection;
use Maatwebsite\Excel\Concerns\FromCollection;
use Maatwebsite\Excel\Concerns\WithHeadings;
use Maatwebsite\Excel\Concerns\WithMapping;

class TransactionExport implements FromCollection, WithHeadings, WithMapping
{
    public function __construct(protected ?string $type = null) {}

    /**
     * @return Collection
     */
    public function collection()
    {
        $query = StockTransaction::with(['item', 'office', 'recipient', 'admin']);

        if ($this->type) {
            $query->where('type', $this->type);
        }

        return $query->latest()->get();
    }

    public function headings(): array
    {
        return [
            'ID',
            'Tanggal',
            'Tipe',
            'Kantor/Gudang',
            'Barang',
            'Jumlah',
            'Penerima',
            'Admin',
            'Keterangan',
        ];
    }

    public function map($trx): array
    {
        return [
            $trx->id,
            $trx->created_at->format('Y-m-d H:i'),
            strtoupper($trx->type),
            SpreadsheetSanitizer::cell($trx->office->nama_kantor ?? '-'),
            SpreadsheetSanitizer::cell($trx->item->nama_barang ?? '-'),
            $trx->quantity,
            SpreadsheetSanitizer::cell($trx->recipient->nama_lengkap ?? $trx->recipient->nama ?? '-'),
            SpreadsheetSanitizer::cell($trx->admin->name ?? '-'),
            SpreadsheetSanitizer::cell($trx->keterangan ?? '-'),
        ];
    }
}
