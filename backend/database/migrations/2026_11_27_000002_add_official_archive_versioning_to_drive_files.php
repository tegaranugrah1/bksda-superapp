<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('drive_files')) {
            return;
        }

        $driver = DB::getDriverName();

        Schema::table('drive_files', function (Blueprint $table) {
            if (! Schema::hasColumn('drive_files', 'archive_revision')) {
                $table->unsignedInteger('archive_revision')->default(1);
            }
            if (! Schema::hasColumn('drive_files', 'is_current_archive')) {
                $table->boolean('is_current_archive')->default(true);
            }
            if (! Schema::hasColumn('drive_files', 'superseded_at')) {
                $table->timestamp('superseded_at')->nullable();
            }
            if (! Schema::hasColumn('drive_files', 'superseded_by_file_id')) {
                $table->foreignId('superseded_by_file_id')
                    ->nullable()
                    ->constrained('drive_files')
                    ->nullOnDelete();
            }
            if (! Schema::hasColumn('drive_files', 'replacement_reason')) {
                $table->string('replacement_reason', 255)->nullable();
            }
        });

        // Pastikan baris existing memiliki nilai versioning awal yang konsisten tanpa memindah S3 key/ID.
        DB::table('drive_files')
            ->where(function ($query) {
                $query->whereNull('archive_revision')
                    ->orWhereNull('is_current_archive');
            })
            ->update([
                'archive_revision' => DB::raw('COALESCE(archive_revision, 1)'),
                'is_current_archive' => $driver === 'pgsql' ? DB::raw('COALESCE(is_current_archive, TRUE)') : DB::raw('COALESCE(is_current_archive, 1)'),
            ]);

        if (Schema::hasIndex('drive_files', 'drive_files_source_module_source_id_unique')) {
            Schema::table('drive_files', function (Blueprint $table) {
                $table->dropUnique('drive_files_source_module_source_id_unique');
            });
        }

        if (! Schema::hasIndex('drive_files', 'drive_files_source_module_source_id_revision_unique')) {
            Schema::table('drive_files', function (Blueprint $table) {
                $table->unique(['source_module', 'source_id', 'archive_revision'], 'drive_files_source_module_source_id_revision_unique');
            });
        }

        if (! Schema::hasIndex('drive_files', 'drive_files_is_current_archive_index')) {
            Schema::table('drive_files', function (Blueprint $table) {
                $table->index(['source_module', 'source_id', 'is_current_archive'], 'drive_files_is_current_archive_index');
            });
        }

        if ($driver === 'pgsql') {
            DB::statement(
                'CREATE UNIQUE INDEX IF NOT EXISTS drive_files_source_current_unique '
                . 'ON drive_files (source_module, source_id) '
                . 'WHERE source_module IS NOT NULL AND source_id IS NOT NULL AND is_current_archive = TRUE'
            );
            DB::statement('ALTER TABLE drive_files DROP CONSTRAINT IF EXISTS drive_files_historical_archive_module_check');
            DB::statement(
                "ALTER TABLE drive_files ADD CONSTRAINT drive_files_historical_archive_module_check "
                . "CHECK (is_current_archive = TRUE OR source_module IN ('cuti', 'surat_tugas'))"
            );
            DB::statement('ALTER TABLE drive_files DROP CONSTRAINT IF EXISTS drive_files_archive_revision_min_check');
            DB::statement('ALTER TABLE drive_files ADD CONSTRAINT drive_files_archive_revision_min_check CHECK (archive_revision >= 1)');
        } elseif ($driver === 'sqlite') {
            DB::statement(
                'CREATE UNIQUE INDEX IF NOT EXISTS drive_files_source_current_unique '
                . 'ON drive_files (source_module, source_id) '
                . 'WHERE source_module IS NOT NULL AND source_id IS NOT NULL AND is_current_archive = 1'
            );
            DB::statement('DROP TRIGGER IF EXISTS drive_files_historical_archive_module_insert_chk');
            DB::statement(
                "CREATE TRIGGER drive_files_historical_archive_module_insert_chk BEFORE INSERT ON drive_files "
                . "WHEN NEW.is_current_archive = 0 AND (NEW.source_module IS NULL OR NEW.source_module NOT IN ('cuti', 'surat_tugas')) "
                . "BEGIN SELECT RAISE(ABORT, 'Historical archive revisions are only permitted for cuti and surat_tugas'); END;"
            );
            DB::statement('DROP TRIGGER IF EXISTS drive_files_historical_archive_module_update_chk');
            DB::statement(
                "CREATE TRIGGER drive_files_historical_archive_module_update_chk BEFORE UPDATE ON drive_files "
                . "WHEN NEW.is_current_archive = 0 AND (NEW.source_module IS NULL OR NEW.source_module NOT IN ('cuti', 'surat_tugas')) "
                . "BEGIN SELECT RAISE(ABORT, 'Historical archive revisions are only permitted for cuti and surat_tugas'); END;"
            );
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('drive_files')) {
            return;
        }

        if (Schema::hasColumn('drive_files', 'is_current_archive')) {
            $hasHistorical = DB::table('drive_files')
                ->where(function ($query) {
                    $query->where('is_current_archive', false)
                        ->orWhere('archive_revision', '>', 1);
                })
                ->exists();

            if ($hasHistorical) {
                throw new \RuntimeException(
                    'Rollback diblokir: masih terdapat revisi arsip historis pada tabel drive_files.'
                );
            }
        }

        $driver = DB::getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('DROP INDEX IF EXISTS drive_files_source_current_unique');
            DB::statement('ALTER TABLE drive_files DROP CONSTRAINT IF EXISTS drive_files_historical_archive_module_check');
            DB::statement('ALTER TABLE drive_files DROP CONSTRAINT IF EXISTS drive_files_archive_revision_min_check');
        } elseif ($driver === 'sqlite') {
            DB::statement('DROP INDEX IF EXISTS drive_files_source_current_unique');
            DB::statement('DROP TRIGGER IF EXISTS drive_files_historical_archive_module_insert_chk');
            DB::statement('DROP TRIGGER IF EXISTS drive_files_historical_archive_module_update_chk');
        }

        Schema::table('drive_files', function (Blueprint $table) {
            if (Schema::hasIndex('drive_files', 'drive_files_is_current_archive_index')) {
                $table->dropIndex('drive_files_is_current_archive_index');
            }
            if (Schema::hasIndex('drive_files', 'drive_files_source_module_source_id_revision_unique')) {
                $table->dropUnique('drive_files_source_module_source_id_revision_unique');
            }
        });

        if (! Schema::hasIndex('drive_files', 'drive_files_source_module_source_id_unique')) {
            Schema::table('drive_files', function (Blueprint $table) {
                $table->unique(['source_module', 'source_id'], 'drive_files_source_module_source_id_unique');
            });
        }

        Schema::table('drive_files', function (Blueprint $table) {
            if (Schema::hasColumn('drive_files', 'superseded_by_file_id')) {
                $table->dropForeign(['superseded_by_file_id']);
                $table->dropColumn('superseded_by_file_id');
            }
            foreach (['replacement_reason', 'superseded_at', 'is_current_archive', 'archive_revision'] as $col) {
                if (Schema::hasColumn('drive_files', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
