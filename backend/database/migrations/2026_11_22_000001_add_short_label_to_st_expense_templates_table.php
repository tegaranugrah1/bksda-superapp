<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('st_expense_templates') && ! Schema::hasColumn('st_expense_templates', 'short_label')) {
            Schema::table('st_expense_templates', function (Blueprint $table) {
                $table->string('short_label', 20)->nullable()->after('name');
            });
        }

        if (! Schema::hasTable('st_expense_templates') || ! Schema::hasColumn('st_expense_templates', 'short_label')) {
            return;
        }

        $shortLabelByCode = [
            'dipa' => 'DIPA',
            'folu_nc23' => 'FOLU',
            'folu' => 'FOLU',
            'kideco' => 'KJA',
            'kja' => 'KJA',
            'multi_jayantara' => 'MJA',
            'mja' => 'MJA',
            'cop' => 'COP',
            'tjiwi_kimia' => 'TJIWI',
            'bosf' => 'BOSF',
            'can' => 'CAN',
            'alert' => 'ALERT',
            'dl1' => 'DL 1',
            'kerjasama-baru' => 'MITRA',
        ];

        $rows = DB::table('st_expense_templates')->get(['id', 'code', 'name', 'short_label']);
        foreach ($rows as $row) {
            if (trim((string) ($row->short_label ?? '')) !== '') {
                continue;
            }
            $code = strtolower(trim((string) ($row->code ?? '')));
            $fallback = trim((string) ($row->name ?: $row->code));
            $short = $shortLabelByCode[$code] ?? mb_substr($fallback, 0, 20);
            DB::table('st_expense_templates')
                ->where('id', $row->id)
                ->update(['short_label' => $short]);
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('st_expense_templates') && Schema::hasColumn('st_expense_templates', 'short_label')) {
            Schema::table('st_expense_templates', function (Blueprint $table) {
                $table->dropColumn('short_label');
            });
        }
    }
};
