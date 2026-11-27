<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('dr_recovery_interlocks')) {
            return;
        }

        Schema::create('dr_recovery_interlocks', function (Blueprint $table) {
            $table->unsignedTinyInteger('id')->primary();
            $table->string('status', 32)->default('RECOVERY_LOCKED');
            $table->unsignedBigInteger('recovery_epoch')->default(0);
            $table->timestampTz('session_cutoff_at', 6)->nullable();
            $table->unsignedBigInteger('last_sequence')->default(0);
            $table->string('last_manifest_id', 128)->nullable();
            $table->string('last_manifest_checksum', 128)->nullable();
            $table->string('state_hmac_sha256', 128)->nullable();
            $table->string('updated_by', 128)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('dr_recovery_interlocks')) {
            $isOpen = \Illuminate\Support\Facades\DB::table('dr_recovery_interlocks')
                ->where('id', 1)
                ->where('status', 'OPEN')
                ->exists();

            if ($isOpen) {
                throw new \RuntimeException(
                    'Rollback diblokir: dr_recovery_interlocks masih mencatat status OPEN aktif.'
                );
            }
        }

        Schema::dropIfExists('dr_recovery_interlocks');
    }
};
