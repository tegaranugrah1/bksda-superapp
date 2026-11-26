<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('drive_unit_members')) {
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('ALTER TABLE drive_unit_members DROP CONSTRAINT IF EXISTS drive_unit_members_role_check');
                DB::statement("ALTER TABLE drive_unit_members ALTER COLUMN role TYPE VARCHAR(32)");
                DB::statement("ALTER TABLE drive_unit_members ADD CONSTRAINT drive_unit_members_role_check CHECK (role::text = ANY (ARRAY['office_admin'::character varying, 'editor'::character varying, 'viewer'::character varying, 'manager'::character varying]::text[]))");
            } else {
                Schema::table('drive_unit_members', function (Blueprint $table) {
                    $table->string('role', 32)->default('viewer')->change();
                });
            }
        }

        if (Schema::hasTable('drive_files')) {
            Schema::table('drive_files', function (Blueprint $table) {
                if (! Schema::hasColumn('drive_files', 'is_locked_archive')) {
                    $table->boolean('is_locked_archive')->default(false)->index('drive_files_is_locked_archive_index');
                }
                if (! Schema::hasColumn('drive_files', 'archive_owner_office_id')) {
                    $table->foreignId('archive_owner_office_id')
                        ->nullable()
                        ->constrained('drive_units')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('drive_files', 'archive_review_status')) {
                    $table->string('archive_review_status', 32)->nullable();
                }
                if (! Schema::hasColumn('drive_files', 'content_sha256')) {
                    $table->string('content_sha256', 64)->nullable();
                }
            });
        }

        if (Schema::hasTable('drive_folders')) {
            Schema::table('drive_folders', function (Blueprint $table) {
                if (! Schema::hasColumn('drive_folders', 'is_system_managed')) {
                    $table->boolean('is_system_managed')->default(false)->index('drive_folders_is_system_managed_index');
                }
            });
        }

        if (Schema::hasTable('drive_uploads')) {
            Schema::table('drive_uploads', function (Blueprint $table) {
                if (! Schema::hasColumn('drive_uploads', 'staging_s3_key')) {
                    $table->string('staging_s3_key', 512)->nullable();
                }
            });
        }

        if (Schema::hasTable('dr_forms')) {
            Schema::table('dr_forms', function (Blueprint $table) {
                if (! Schema::hasColumn('dr_forms', 'owning_unit_id')) {
                    $table->foreignId('owning_unit_id')
                        ->nullable()
                        ->constrained('drive_units')
                        ->nullOnDelete();
                    $table->index('owning_unit_id', 'dr_forms_owning_unit_id_index');
                }
                if (! Schema::hasColumn('dr_forms', 'is_global_form')) {
                    $table->boolean('is_global_form')->default(false);
                }
            });
        }

        if (Schema::hasTable('drive_shares') && ! Schema::hasIndex('drive_shares', 'drive_shares_folder_id_share_type_index')) {
            Schema::table('drive_shares', function (Blueprint $table) {
                $table->index(['folder_id', 'share_type'], 'drive_shares_folder_id_share_type_index');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('drive_shares') && Schema::hasIndex('drive_shares', 'drive_shares_folder_id_share_type_index')) {
            Schema::table('drive_shares', function (Blueprint $table) {
                $table->dropIndex('drive_shares_folder_id_share_type_index');
            });
        }

        if (Schema::hasTable('dr_forms')) {
            Schema::table('dr_forms', function (Blueprint $table) {
                if (Schema::hasColumn('dr_forms', 'is_global_form')) {
                    $table->dropColumn('is_global_form');
                }
                if (Schema::hasColumn('dr_forms', 'owning_unit_id')) {
                    $table->dropForeign(['owning_unit_id']);
                    $table->dropIndex('dr_forms_owning_unit_id_index');
                    $table->dropColumn('owning_unit_id');
                }
            });
        }

        if (Schema::hasTable('drive_uploads') && Schema::hasColumn('drive_uploads', 'staging_s3_key')) {
            Schema::table('drive_uploads', function (Blueprint $table) {
                $table->dropColumn('staging_s3_key');
            });
        }

        if (Schema::hasTable('drive_folders') && Schema::hasColumn('drive_folders', 'is_system_managed')) {
            Schema::table('drive_folders', function (Blueprint $table) {
                $table->dropIndex('drive_folders_is_system_managed_index');
                $table->dropColumn('is_system_managed');
            });
        }

        if (Schema::hasTable('drive_files')) {
            Schema::table('drive_files', function (Blueprint $table) {
                if (Schema::hasColumn('drive_files', 'content_sha256')) {
                    $table->dropColumn('content_sha256');
                }
                if (Schema::hasColumn('drive_files', 'archive_review_status')) {
                    $table->dropColumn('archive_review_status');
                }
                if (Schema::hasColumn('drive_files', 'archive_owner_office_id')) {
                    $table->dropForeign(['archive_owner_office_id']);
                    $table->dropColumn('archive_owner_office_id');
                }
                if (Schema::hasColumn('drive_files', 'is_locked_archive')) {
                    $table->dropIndex('drive_files_is_locked_archive_index');
                    $table->dropColumn('is_locked_archive');
                }
            });
        }

        if (Schema::hasTable('drive_unit_members')) {
            // Rollback must NEVER escalate or leave administrative privileges behind.
            DB::table('drive_unit_members')->where('role', 'office_admin')->update(['role' => 'viewer']);
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('ALTER TABLE drive_unit_members DROP CONSTRAINT IF EXISTS drive_unit_members_role_check');
                DB::statement("ALTER TABLE drive_unit_members ADD CONSTRAINT drive_unit_members_role_check CHECK (role::text = ANY (ARRAY['manager'::character varying, 'editor'::character varying, 'viewer'::character varying]::text[]))");
            }
        }
    }
};
