<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('drive_stars', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('folder_id')->nullable()->constrained('drive_folders')->cascadeOnDelete();
            $table->foreignId('file_id')->nullable()->constrained('drive_files')->cascadeOnDelete();
            $table->timestamps();

            $table->unique(['user_id', 'folder_id']);
            $table->unique(['user_id', 'file_id']);
        });

        $now = now();

        if (Schema::hasColumn('drive_folders', 'is_starred')) {
            $starredFolders = DB::table('drive_folders')
                ->where('is_starred', true)
                ->whereNotNull('user_id')
                ->select(['id', 'user_id'])
                ->get();

            $folderRows = [];
            foreach ($starredFolders as $folder) {
                $folderRows[] = [
                    'user_id' => $folder->user_id,
                    'folder_id' => $folder->id,
                    'file_id' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            if (! empty($folderRows)) {
                DB::table('drive_stars')->insertOrIgnore($folderRows);
            }
        }

        if (Schema::hasColumn('drive_files', 'is_starred')) {
            $starredFiles = DB::table('drive_files')
                ->where('is_starred', true)
                ->whereNotNull('user_id')
                ->select(['id', 'user_id'])
                ->get();

            $fileRows = [];
            foreach ($starredFiles as $file) {
                $fileRows[] = [
                    'user_id' => $file->user_id,
                    'folder_id' => null,
                    'file_id' => $file->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            if (! empty($fileRows)) {
                DB::table('drive_stars')->insertOrIgnore($fileRows);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_stars');
    }
};
