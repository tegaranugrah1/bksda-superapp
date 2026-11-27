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
        if (! Schema::hasTable('dr_security_outbox')) {
            Schema::create('dr_security_outbox', function (Blueprint $table) {
                $table->id();
                $table->string('event_uuid', 36)->unique();
                $table->string('event_type', 80)->index();
                $table->string('aggregate_type', 64);
                $table->string('aggregate_id', 64);
                $table->unsignedBigInteger('actor_user_id')->nullable();
                $table->text('payload_json');
                $table->string('payload_sha256', 64);
                $table->string('status', 24)->default('pending');
                $table->unsignedBigInteger('journal_seq')->nullable()->unique();
                $table->string('prev_event_hash', 64)->nullable();
                $table->string('event_hash', 64)->nullable();
                $table->string('journal_object_key', 255)->nullable();
                $table->string('journal_key_id', 64)->nullable();
                $table->unsignedInteger('delivery_attempts')->default(0);
                $table->text('last_error')->nullable();
                $table->timestampTz('delivered_at', 6)->nullable();
                $table->timestamps();

                $table->index(['status', 'id'], 'dr_security_outbox_status_id_idx');
                $table->index(['delivered_at', 'id'], 'dr_security_outbox_delivered_id_idx');
                $table->index('journal_object_key', 'dr_security_outbox_object_key_idx');
            });
        }

        if (! Schema::hasTable('dr_journal_watermarks')) {
            Schema::create('dr_journal_watermarks', function (Blueprint $table) {
                $table->unsignedTinyInteger('id')->primary();
                $table->unsignedBigInteger('last_journal_seq')->default(0);
                $table->string('last_event_hash', 64);
                $table->unsignedBigInteger('last_delivered_outbox_id')->default(0);
                $table->string('last_sealed_checkpoint_id', 128)->nullable();
                $table->unsignedBigInteger('last_sealed_seq')->default(0);
                $table->timestampTz('last_sealed_at', 6)->nullable();
                $table->string('active_key_id', 64)->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('dr_security_outbox')) {
            $hasPending = DB::table('dr_security_outbox')
                ->where('status', '!=', 'delivered')
                ->exists();

            if ($hasPending) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat event keamanan DR yang belum terkirim pada dr_security_outbox.'
                );
            }
        }

        Schema::dropIfExists('dr_journal_watermarks');
        Schema::dropIfExists('dr_security_outbox');
    }
};
