<?php

$driveBucketEnv = env('DRIVE_BUCKET');
$legacyDriveBucketEnv = env('AWS_DRIVE_BUCKET');
$trimmedDriveBucket = is_string($driveBucketEnv) ? trim($driveBucketEnv) : '';
$trimmedLegacyDriveBucket = is_string($legacyDriveBucketEnv) ? trim($legacyDriveBucketEnv) : '';
$resolvedDriveBucket = $trimmedDriveBucket !== ''
    ? $trimmedDriveBucket
    : ($trimmedLegacyDriveBucket !== ''
        ? $trimmedLegacyDriveBucket
        : (env('APP_ENV', 'production') === 'production' ? null : 'bksda-drive'));

return [

    /*
    |--------------------------------------------------------------------------
    | Default Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default filesystem disk that should be used
    | by the framework. The "local" disk, as well as a variety of cloud
    | based disks are available to your application for file storage.
    |
    */

    'default' => env('FILESYSTEM_DISK', 'local'),

    'drive_bucket_sources' => [
        'drive_bucket' => $trimmedDriveBucket !== '' ? $trimmedDriveBucket : null,
        'aws_drive_bucket' => $trimmedLegacyDriveBucket !== '' ? $trimmedLegacyDriveBucket : null,
    ],

    'drive_public_share_enabled' => env('DRIVE_PUBLIC_SHARE', true),
    'drive_presign_download_ttl_minutes' => (int) env('DRIVE_PRESIGN_DOWNLOAD_TTL_MINUTES', 3),
    'drive_presign_preview_ttl_minutes' => (int) env('DRIVE_PRESIGN_PREVIEW_TTL_MINUTES', 5),
    'drive_presign_public_ttl_minutes' => (int) env('DRIVE_PRESIGN_PUBLIC_TTL_MINUTES', 2),
    'drive_presign_upload_ttl_minutes' => (int) env('DRIVE_PRESIGN_UPLOAD_TTL_MINUTES', 15),
    'drive_zip_signed_ttl_minutes' => (int) env('DRIVE_ZIP_SIGNED_TTL_MINUTES', 15),
    'drive_archive_staging_per_file_max_bytes' => (int) env('DRIVE_ARCHIVE_STAGING_PER_FILE_MAX_BYTES', 26214400),
    'drive_archive_staging_aggregate_max_bytes' => (int) env('DRIVE_ARCHIVE_STAGING_AGGREGATE_MAX_BYTES', 536870912),

    /*
    |--------------------------------------------------------------------------
    | Filesystem Disks
    |--------------------------------------------------------------------------
    |
    | Below you may configure as many filesystem disks as necessary, and you
    | may even configure multiple disks for the same driver. Examples for
    | most supported storage drivers are configured here for reference.
    |
    | Supported drivers: "local", "ftp", "sftp", "s3"
    |
    */

    'disks' => [

        'local' => [
            'driver' => 'local',
            'root' => storage_path('app/private'),
            'serve' => true,
            'throw' => false,
            'report' => false,
        ],

        'public' => [
            'driver' => 'local',
            'root' => storage_path('app/public'),
            'url' => rtrim(env('APP_URL', 'http://localhost'), '/').'/storage',
            'visibility' => 'public',
            'throw' => false,
            'report' => false,
        ],

        's3' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('AWS_BUCKET'),
            'url' => env('AWS_URL'),
            'endpoint' => env('AWS_ENDPOINT'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', false),
            'retries' => (int) env('S3_RETRIES', 2),
            'http' => [
                'connect_timeout' => (float) env('S3_CONNECT_TIMEOUT', 3),
                'timeout' => (float) env('S3_HTTP_TIMEOUT', 60),
            ],
            'throw' => false,
            'report' => false,
        ],

        'supabase' => [
            'driver' => 's3',
            'key' => env('SUPABASE_ACCESS_KEY_ID'),
            'secret' => env('SUPABASE_SECRET_ACCESS_KEY'),
            'region' => env('SUPABASE_DEFAULT_REGION', 'ap-southeast-1'),
            'bucket' => env('SUPABASE_BUCKET'),
            'url' => env('SUPABASE_URL'),
            'endpoint' => env('SUPABASE_ENDPOINT'),
            'use_path_style_endpoint' => env('SUPABASE_USE_PATH_STYLE_ENDPOINT', true),
            'visibility' => 'public',
            'retries' => (int) env('S3_RETRIES', 2),
            'http' => [
                'connect_timeout' => (float) env('S3_CONNECT_TIMEOUT', 3),
                'timeout' => (float) env('S3_HTTP_TIMEOUT', 60),
            ],
            'throw' => false,
            'report' => false,
        ],

        'drive' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
            'bucket' => $resolvedDriveBucket,
            'endpoint' => env('AWS_ENDPOINT', 'http://rustfs:9000'),
            'use_path_style_endpoint' => true,
            'retries' => (int) env('S3_RETRIES', 2),
            'http' => [
                'connect_timeout' => (float) env('S3_CONNECT_TIMEOUT', 3),
                'timeout' => (float) env('S3_HTTP_TIMEOUT', 60),
            ],
            'throw' => false,
            'report' => false,
        ],

        'drive_signer' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
            'bucket' => $resolvedDriveBucket,
            'endpoint' => env('STORAGE_PUBLIC_ENDPOINT', 'https://storage.bksdakaltim.web.id'),
            'use_path_style_endpoint' => true,
            'throw' => false,
            'report' => false,
        ],

        'dr_journal' => [
            'driver' => 's3',
            'key' => env('DRIVE_DR_JOURNAL_ACCESS_KEY_ID'),
            'secret' => env('DRIVE_DR_JOURNAL_SECRET_ACCESS_KEY'),
            'region' => env('DRIVE_DR_JOURNAL_DEFAULT_REGION', 'us-east-1'),
            'bucket' => env('DRIVE_DR_JOURNAL_BUCKET'),
            'endpoint' => env('DRIVE_DR_JOURNAL_ENDPOINT'),
            'use_path_style_endpoint' => filter_var(env('DRIVE_DR_JOURNAL_USE_PATH_STYLE_ENDPOINT', true), FILTER_VALIDATE_BOOLEAN),
            'retries' => (int) env('S3_RETRIES', 2),
            'http' => [
                'connect_timeout' => (float) env('S3_CONNECT_TIMEOUT', 3),
                'timeout' => (float) env('S3_HTTP_TIMEOUT', 60),
            ],
            'throw' => true,
            'report' => false,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Symbolic Links
    |--------------------------------------------------------------------------
    |
    | Here you may configure the symbolic links that will be created when the
    | `storage:link` Artisan command is executed. The array keys should be
    | the locations of the links and the values should be their targets.
    |
    */

    'links' => [
        public_path('storage') => storage_path('app/public'),
    ],

];
