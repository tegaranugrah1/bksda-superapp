<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if (Schema::hasTable('drive_uploads')) {
            Schema::table('drive_uploads', function (Blueprint $table) {
                $table->unsignedBigInteger('user_id')->nullable()->change();
                if (! Schema::hasColumn('drive_uploads', 'reservation_type')) {
                    $table->string('reservation_type', 32)->default('user_upload')->after('user_id');
                }
            });

            DB::table('drive_uploads')
                ->whereNull('user_id')
                ->update(['reservation_type' => 'system_archive']);

            DB::table('drive_uploads')
                ->whereNotNull('user_id')
                ->where(function ($q) {
                    $q->whereNull('reservation_type')->orWhere('reservation_type', '');
                })
                ->update(['reservation_type' => 'user_upload']);

            if (! Schema::hasIndex('drive_uploads', 'drive_uploads_unit_status_exp_idx')) {
                Schema::table('drive_uploads', function (Blueprint $table) {
                    $table->index(['unit_id', 'status', 'expires_at'], 'drive_uploads_unit_status_exp_idx');
                });
            }
            if (! Schema::hasIndex('drive_uploads', 'drive_uploads_type_status_exp_idx')) {
                Schema::table('drive_uploads', function (Blueprint $table) {
                    $table->index(['reservation_type', 'status', 'expires_at'], 'drive_uploads_type_status_exp_idx');
                });
            }

            if ($driver === 'pgsql') {
                DB::statement('ALTER TABLE drive_uploads DROP CONSTRAINT IF EXISTS drive_uploads_owner_type_check');
                DB::statement(
                    "ALTER TABLE drive_uploads ADD CONSTRAINT drive_uploads_owner_type_check "
                    . "CHECK ((reservation_type = 'user_upload' AND user_id IS NOT NULL) "
                    . "OR (reservation_type = 'system_archive' AND user_id IS NULL))"
                );
            } elseif ($driver === 'sqlite') {
                DB::statement('DROP TRIGGER IF EXISTS drive_uploads_owner_type_insert_chk');
                DB::statement(
                    "CREATE TRIGGER drive_uploads_owner_type_insert_chk BEFORE INSERT ON drive_uploads "
                    . "WHEN NOT ((NEW.reservation_type = 'user_upload' AND NEW.user_id IS NOT NULL) "
                    . "OR (NEW.reservation_type = 'system_archive' AND NEW.user_id IS NULL)) "
                    . "BEGIN SELECT RAISE(ABORT, 'Invalid drive_uploads reservation_type and user_id combination'); END;"
                );
                DB::statement('DROP TRIGGER IF EXISTS drive_uploads_owner_type_update_chk');
                DB::statement(
                    "CREATE TRIGGER drive_uploads_owner_type_update_chk BEFORE UPDATE ON drive_uploads "
                    . "WHEN NOT ((NEW.reservation_type = 'user_upload' AND NEW.user_id IS NOT NULL) "
                    . "OR (NEW.reservation_type = 'system_archive' AND NEW.user_id IS NULL)) "
                    . "BEGIN SELECT RAISE(ABORT, 'Invalid drive_uploads reservation_type and user_id combination'); END;"
                );
            }
        }

        if (! Schema::hasTable('drive_archive_pending')) {
            Schema::create('drive_archive_pending', function (Blueprint $table) {
                $table->id();
                $table->string('source_module', 32);
                $table->string('source_id', 64);
                $table->foreignId('unit_id')->nullable()->constrained('drive_units')->nullOnDelete();
                $table->string('source_disk', 32)->default('local');
                $table->string('source_path', 512);
                $table->string('target_name', 255)->nullable();
                $table->string('expected_source_sha256', 64)->nullable();
                $table->unsignedBigInteger('required_bytes')->default(0);
                $table->string('status', 32)->default('ARCHIVE_PENDING_QUOTA');
                $table->string('failure_reason', 255)->nullable();
                $table->unsignedInteger('attempts')->default(1);
                $table->timestamp('last_attempted_at')->nullable();
                $table->timestamp('resolved_at')->nullable();
                $table->timestamps();

                $table->unique(['source_module', 'source_id'], 'drive_archive_pending_source_unique');
                $table->index(['unit_id', 'status'], 'drive_archive_pending_unit_status_idx');
                $table->index(['status', 'updated_at'], 'drive_archive_pending_status_updated_idx');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('drive_archive_pending')) {
            $hasPending = DB::table('drive_archive_pending')
                ->where('status', 'ARCHIVE_PENDING_QUOTA')
                ->exists();
            if ($hasPending) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat arsip resmi berstatus ARCHIVE_PENDING_QUOTA pada drive_archive_pending.'
                );
            }
        }

        if (Schema::hasTable('drive_uploads')) {
            $hasSystemReservations = DB::table('drive_uploads')
                ->where(function ($q) {
                    $q->where('reservation_type', 'system_archive')
                        ->orWhereNull('user_id');
                })
                ->exists();
            if ($hasSystemReservations) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat baris reservasi system_archive pada drive_uploads.'
                );
            }
        }

        $driver = DB::getDriverName();
        Schema::dropIfExists('drive_archive_pending');

        if (Schema::hasTable('drive_uploads')) {
            if ($driver === 'pgsql') {
                DB::statement('ALTER TABLE drive_uploads DROP CONSTRAINT IF EXISTS drive_uploads_owner_type_check');
            } elseif ($driver === 'sqlite') {
                DB::statement('DROP TRIGGER IF EXISTS drive_uploads_owner_type_insert_chk');
                DB::statement('DROP TRIGGER IF EXISTS drive_uploads_owner_type_update_chk');
            }

            Schema::table('drive_uploads', function (Blueprint $table) {
                if (Schema::hasIndex('drive_uploads', 'drive_uploads_unit_status_exp_idx')) {
                    $table->dropIndex('drive_uploads_unit_status_exp_idx');
                }
                if (Schema::hasIndex('drive_uploads', 'drive_uploads_type_status_exp_idx')) {
                    $table->dropIndex('drive_uploads_type_status_exp_idx');
                }
                if (Schema::hasColumn('drive_uploads', 'reservation_type')) {
                    $table->dropColumn('reservation_type');
                }
                $table->unsignedBigInteger('user_id')->nullable(false)->change();
            });
        }
    }
};
