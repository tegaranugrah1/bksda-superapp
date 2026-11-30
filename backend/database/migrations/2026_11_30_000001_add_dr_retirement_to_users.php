<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', static function (Blueprint $table): void {
            $table->timestampTz('dr_retired_at', 6)->nullable();
        });
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE users ADD CONSTRAINT users_dr_retirement_inactive CHECK (dr_retired_at IS NULL OR NOT is_active)');
        }
    }

    public function down(): void
    {
        if (DB::table('users')->whereNotNull('dr_retired_at')->exists()) {
            throw new RuntimeException('Rollback blocked while DR retirement is in effect.');
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE users DROP CONSTRAINT users_dr_retirement_inactive');
        }
        Schema::table('users', static function (Blueprint $table): void {
            $table->dropColumn('dr_retired_at');
        });
    }
};
