<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('drive_archive_revision_counters')) {
            Schema::create('drive_archive_revision_counters', function (Blueprint $table) {
                $table->string('source_module', 32);
                $table->string('source_id', 64);
                $table->unsignedBigInteger('last_revision_seq')->default(0);
                $table->timestamps();

                $table->primary(['source_module', 'source_id'], 'drive_archive_rev_counters_pk');
            });
        }

        if (! Schema::hasTable('drive_archive_staging_reservations')) {
            Schema::create('drive_archive_staging_reservations', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->string('source_module', 32);
                $table->string('source_id', 64);
                $table->unsignedBigInteger('source_revision_seq');
                $table->unsignedBigInteger('unit_id')->nullable();
                $table->string('staging_path', 512)->unique('drive_archive_staging_res_path_unique');
                $table->string('staging_sha256', 64)->nullable();
                $table->unsignedBigInteger('size_bytes')->default(0);
                $table->string('status', 32)->default('reserved');
                $table->timestamp('expires_at');
                $table->timestamps();

                $table->index(['status', 'expires_at'], 'drive_archive_staging_res_status_exp_idx');
                $table->index(['source_module', 'source_id', 'source_revision_seq'], 'drive_archive_staging_res_src_rev_idx');
            });
        }

        if (Schema::hasTable('drive_archive_pending')) {
            if (Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_source_unique')) {
                Schema::table('drive_archive_pending', function (Blueprint $table) {
                    $table->dropUnique('drive_archive_pending_source_unique');
                });
            }

            Schema::table('drive_archive_pending', function (Blueprint $table) {
                if (! Schema::hasColumn('drive_archive_pending', 'source_revision_seq')) {
                    $table->unsignedBigInteger('source_revision_seq')->default(1)->after('source_id');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'is_latest_source_revision')) {
                    $table->boolean('is_latest_source_revision')->default(true)->after('source_revision_seq');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'owning_office_unit_id')) {
                    $table->unsignedBigInteger('owning_office_unit_id')->nullable()->after('unit_id');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'staging_path')) {
                    $table->string('staging_path', 512)->nullable()->after('source_path');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'staging_sha256')) {
                    $table->string('staging_sha256', 64)->nullable()->after('staging_path');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'staging_size_bytes')) {
                    $table->unsignedBigInteger('staging_size_bytes')->default(0)->after('staging_sha256');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'superseded_at')) {
                    $table->timestamp('superseded_at')->nullable()->after('last_attempted_at');
                }
                if (! Schema::hasColumn('drive_archive_pending', 'archived_drive_file_id')) {
                    $table->unsignedBigInteger('archived_drive_file_id')->nullable()->after('resolved_at');
                }
            });

            DB::table('drive_archive_pending')
                ->whereNull('owning_office_unit_id')
                ->whereNotNull('unit_id')
                ->update(['owning_office_unit_id' => DB::raw('unit_id')]);

            if (! Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_source_rev_unique')) {
                Schema::table('drive_archive_pending', function (Blueprint $table) {
                    $table->unique(['source_module', 'source_id', 'source_revision_seq'], 'drive_archive_pending_source_rev_unique');
                });
            }
            if (! Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_src_latest_idx')) {
                Schema::table('drive_archive_pending', function (Blueprint $table) {
                    $table->index(['source_module', 'source_id', 'is_latest_source_revision'], 'drive_archive_pending_src_latest_idx');
                });
            }
        }

        if (Schema::hasTable('drive_files')) {
            if (! Schema::hasColumn('drive_files', 'source_revision_seq')) {
                Schema::table('drive_files', function (Blueprint $table) {
                    $table->unsignedBigInteger('source_revision_seq')->nullable()->after('archive_revision');
                });
            }
            if (! Schema::hasIndex('drive_files', 'drive_files_source_rev_seq_idx')) {
                Schema::table('drive_files', function (Blueprint $table) {
                    $table->index(['source_module', 'source_id', 'source_revision_seq'], 'drive_files_source_rev_seq_idx');
                });
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('drive_archive_pending')) {
            $hasActiveOrStaged = DB::table('drive_archive_pending')
                ->where(function ($q): void {
                    $q->where('status', 'ARCHIVE_PENDING_QUOTA')
                        ->orWhereNotNull('staging_path')
                        ->orWhere('source_revision_seq', '>', 1);
                })
                ->exists();

            if ($hasActiveOrStaged) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat arsip tertunda, staging lokal, atau multi-revisi pada drive_archive_pending.'
                );
            }
        }

        if (Schema::hasTable('drive_archive_staging_reservations')) {
            $hasStagingReservations = DB::table('drive_archive_staging_reservations')
                ->whereIn('status', ['reserved', 'staged'])
                ->exists();

            if ($hasStagingReservations) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat reservasi staging arsip aktif pada drive_archive_staging_reservations.'
                );
            }
        }

        if (Schema::hasTable('drive_files')) {
            Schema::table('drive_files', function (Blueprint $table) {
                if (Schema::hasIndex('drive_files', 'drive_files_source_rev_seq_idx')) {
                    $table->dropIndex('drive_files_source_rev_seq_idx');
                }
                if (Schema::hasColumn('drive_files', 'source_revision_seq')) {
                    $table->dropColumn('source_revision_seq');
                }
            });
        }

        if (Schema::hasTable('drive_archive_pending')) {
            Schema::table('drive_archive_pending', function (Blueprint $table) {
                if (Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_src_latest_idx')) {
                    $table->dropIndex('drive_archive_pending_src_latest_idx');
                }
                if (Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_source_rev_unique')) {
                    $table->dropUnique('drive_archive_pending_source_rev_unique');
                }
            });

            Schema::table('drive_archive_pending', function (Blueprint $table) {
                foreach ([
                    'archived_drive_file_id',
                    'superseded_at',
                    'staging_size_bytes',
                    'staging_sha256',
                    'staging_path',
                    'owning_office_unit_id',
                    'is_latest_source_revision',
                    'source_revision_seq',
                ] as $col) {
                    if (Schema::hasColumn('drive_archive_pending', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });

            $hasDupPairs = DB::table('drive_archive_pending')
                ->select('source_module', 'source_id')
                ->groupBy('source_module', 'source_id')
                ->havingRaw('COUNT(*) > 1')
                ->exists();

            if (! $hasDupPairs && ! Schema::hasIndex('drive_archive_pending', 'drive_archive_pending_source_unique')) {
                Schema::table('drive_archive_pending', function (Blueprint $table) {
                    $table->unique(['source_module', 'source_id'], 'drive_archive_pending_source_unique');
                });
            }
        }

        Schema::dropIfExists('drive_archive_staging_reservations');
        Schema::dropIfExists('drive_archive_revision_counters');
    }
};
