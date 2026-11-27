# Proposal Audit Read-Only Dev DB (`:5435`) & RustFS Dev (`:9002`)

**Status:** `PROPOSAL_ONLY — MENUNGGU PERSETUJUAN EKSPLISIT` (`ZERO KONEKSI KE :5435 MAUPUN :9002 — BELUM ADA psql, SELECT, pg_dump, MAUPUN S3 CALL PADA ENVIRONMENT DEV`)  
**Tanggal:** 27 November 2026 *(Revisi R8)*  
**Workstream:** Stage 7 — Workstream 7.6 (`Dev DB & RustFS Read-Only Audit Proposal & Schema Alignment`)  
**Kebijakan Keras:** Dokumen ini adalah rancangan operasional *read-only* terpisah untuk inspeksi pra-migrasi database development (`127.0.0.1:5435` / `bksda_superapp`) dan RustFS development (`http://127.0.0.1:9002`). Tidak ada koneksi ke `:5435` maupun `:9002` yang dijalankan pada Stage 7. Rancangan provisioning, verifikasi, `Q01`–`Q31`, dan S3 list-only ini telah diverifikasi dry-run secara sintetis hanya terhadap target E2E terisolasi (`:5445` dan `:9012`).

---

## 1. Tujuan Audit Pra-Migrasi Dev (`:5435` & `:9002`)

Sebelum perintah migrasi/rekonsiliasi (`artisan migrate`, `drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders`, `drive:backfill-archive`) dipromosikan ke database development (`:5435`) maupun staging/production, dibutuhkan verifikasi struktural *read-only* terhadap kondisi aktual data legacy, kesiapan skema `2026_11_27_000001` s.d. `2026_11_27_000006`, serta konsistensi inventaris objek RustFS (`:9002`):

1. Inventaris volume tabel inti Drive, IAM, Master Lokasi, Cuti, Surat Tugas, DeReporting, antrean job, outbox DR, interlock DR, dan pending archive (`000001`–`000006`).
2. Deteksi anomali `drive_files` historis (arsip `unit_id IS NULL`, `archive_owner_office_id IS NULL`, `content_sha256 IS NULL`, S3 key `dereporting/%` non-kanonik via view agregat, duplikasi/konflik `is_current_archive`, dan antrean review manual).
3. Validasi kesiapan tabel/kolom Opsi A (`drive_uploads.reservation_type`, `drive_uploads.user_id IS NULL`, `drive_archive_pending`, `drive_archive_revision_counters`, `drive_archive_staging_reservations`) pasca `000003`–`000004`.
4. Audit peran `drive_unit_members` (`manager` legacy vs 3-role kanonik `office_admin`/`editor`/`viewer`), konsistensi `bmn_locations` vs `drive_folders` (`Location.php` root vs subfolder), kebocoran share publik folder, token aktif akun nonaktif, dan kesehatan boolean 2FA tanpa membaca ciphertext maupun PII.
5. Estimasi cakupan *backfill* dokumen resmi Cuti (`kpg_employee_leave_requests`) & Surat Tugas (`st_assignment_letters`, `OFFICIAL_STATUSES`) secara schema-aware (mendukung kondisi pre-`000001`/`000002`/`000003` maupun post-`000004`–`000006`).
6. Rekonsiliasi inventaris hash S3 RustFS `:9002` secara terpisah tanpa izin unduh objek (`s3:GetObject` ditolak).

---

## 2. Lima Gerbang Persetujuan & Provisioning PostgreSQL Least-Privilege (`Zero Global PUBLIC Mutation`, `Restricted Views`, `Zero DROP OWNED BY`)

Pembuatan role dan view sementara di PostgreSQL merupakan mutasi metadata DB; karena itu audit dipisahkan ke 5 gerbang persetujuan ketat:
1. **Gerbang 1 — Role & Restricted View Provisioning oleh DBA Dev:**
   - **Pre-check wajib:** Pastikan role `bksda_ro_auditor` **belum ada** (`SELECT COUNT(*) FROM pg_roles WHERE rolname = 'bksda_ro_auditor'` wajib `0`). Jangan memakai ulang role existing tanpa verifikasi asal/membership/ownership.
   - **Larangan Mutasi Global `PUBLIC` (`REV-03`):** **DILARANG** menjalankan `REVOKE ALL ON DATABASE ... FROM PUBLIC;` maupun `REVOKE CREATE ON SCHEMA public FROM PUBLIC;` agar role aplikasi maupun proses dev lain tidak terganggu. Jika Gerbang 2 menemukan grant `PUBLIC` yang memberi `bksda_ro_auditor` akses tulis atau baca kolom sensitif, **STOP dan laporkan sebagai `PUBLIC_PRIVILEGE_BLOCKER` terpisah untuk keputusan DBA**.
   - **Restricted Aggregate Views (`SECURITY BARRIER`) di Schema Terisolasi (`audit_ro_stage7`, `REV-04`):** `bksda_ro_auditor` menerima **ZERO direct `SELECT`** pada `users.username`, `users.password`, `users.remember_token`, `users.email`, `users.two_factor_secret`, `users.two_factor_recovery_codes`, `kpg_employees.nip`, `scan_surat_*_path`, `file_surat_path`, `drive_files.s3_key`, `personal_access_tokens.token`, `jobs.payload`, `failed_jobs.exception`, dan `audit_logs.payload`. Seluruh pemeriksaan PII/2FA/path/`s3_key` dibungkus ke dalam view terisolasi `audit_ro_stage7.*` milik DBA Dev, ditambah **per-column conditional grants** berbasis `information_schema.columns` untuk kolom `000001`–`000006`.
2. **Gerbang 2 — Actual Effective Privilege Verification & Uji Negatif** (`pg_roles`, `pg_auth_members`, `has_database_privilege`/`has_schema_privilege`, `role_table_grants`, `column_privileges`, `usage_privileges`, `routine_privileges`, ownership `pg_database`/`pg_class`, serta negative check login `bksda_ro_auditor` wajib ditolak `42501`/`25006`).
3. **Gerbang 3 — Read-Only Audit Execution** (`Q01`–`Q31` dibungkus `BEGIN TRANSACTION READ ONLY; ... ROLLBACK;`).
4. **Gerbang 4 — Credential Revocation** (`ALTER ROLE bksda_ro_auditor NOLOGIN;` + terminasi **hanya** sesi milik `bksda_ro_auditor`).
5. **Gerbang 5 — Safe Cleanup Tanpa `DROP OWNED BY`** (verifikasi `owned_objects = 0`, `REVOKE` eksak, drop **hanya** objek sementara milik sesi audit di `audit_ro_stage7` dengan `RESTRICT`, verifikasi `pg_shdepend = 0`, lalu `DROP ROLE bksda_ro_auditor`).

```sql
-- =========================================================================
-- GERBANG 1: Dijalankan oleh DBA Dev pada bksda_superapp (:5435) bila disetujui
-- =========================================================================

-- 1.1 Pre-check ketat: pastikan role belum ada (wajib 0)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bksda_ro_auditor') THEN
        RAISE EXCEPTION 'PRECHECK_FAILED: role bksda_ro_auditor sudah ada; hentikan dan audit manual lebih dulu.';
    END IF;
END $$;

CREATE ROLE bksda_ro_auditor LOGIN PASSWORD '<REDACTED_STRONG_SECRET>'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET default_transaction_read_only = on;
ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET statement_timeout = '10s';
ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET lock_timeout = '2s';

-- TIDAK ADA REVOKE ... FROM PUBLIC! Hanya bersihkan grant milik bksda_ro_auditor.
GRANT CONNECT ON DATABASE bksda_superapp TO bksda_ro_auditor;
GRANT USAGE ON SCHEMA public TO bksda_ro_auditor;

-- 1.2 Schema terisolasi sementara milik DBA Dev untuk Restricted Aggregate Views (SECURITY BARRIER)
CREATE SCHEMA audit_ro_stage7;
REVOKE ALL ON SCHEMA audit_ro_stage7 FROM PUBLIC;
GRANT USAGE ON SCHEMA audit_ro_stage7 TO bksda_ro_auditor;

-- View 1: Kesehatan 2FA boolean tanpa username & tanpa ciphertext secret/recovery codes
CREATE VIEW audit_ro_stage7.v_user_2fa_health WITH (security_barrier = true) AS
SELECT
    id AS user_id,
    is_active,
    (two_factor_secret IS NOT NULL AND TRIM(two_factor_secret) <> '') AS has_2fa_secret,
    (two_factor_recovery_codes IS NOT NULL AND TRIM(two_factor_recovery_codes) <> '') AS has_recovery_codes,
    (two_factor_confirmed_at IS NOT NULL) AS confirmed,
    deleted_at
FROM public.users;

-- View 2: Tautan user <-> employee & IAM Drive tanpa mengekspor username atau NIP
CREATE VIEW audit_ro_stage7.v_user_employee_link WITH (security_barrier = true) AS
SELECT
    u.id AS user_id,
    e.id AS employee_id,
    u.is_active AS user_active,
    (u.deleted_at IS NOT NULL) AS user_deleted,
    COALESCE(e.is_active, FALSE) AS emp_active,
    (e.id IS NOT NULL AND e.deleted_at IS NOT NULL) AS emp_deleted,
    e.location_id AS emp_location_id,
    u.role AS global_role,
    (u.module_roles->>'drive') AS iam_drive_role,
    (u.module_roles IS NULL OR u.module_roles::text IN ('{}', '[]', 'null')) AS empty_module_roles,
    (u.access_modules IS NOT NULL AND jsonb_typeof(u.access_modules::jsonb) = 'array' AND (u.access_modules::jsonb ? 'drive')) AS has_drive_module
FROM public.users u
LEFT JOIN public.kpg_employees e
  ON LOWER(TRIM(e.nip)) = LOWER(TRIM(u.username))
 AND e.deleted_at IS NULL;

-- View 3: Kelayakan arsip Cuti (PHP-parity fallback: NULLIF(TRIM(...),'') agar '' tidak mengalahkan scan_surat_path) tanpa path berkas
CREATE VIEW audit_ro_stage7.v_leave_archive_eligibility WITH (security_barrier = true) AS
SELECT
    lr.id AS leave_id,
    UPPER(COALESCE(lr.status, '')) AS status_upper,
    (COALESCE(NULLIF(TRIM(lr.scan_surat_izin_path), ''), NULLIF(TRIM(lr.scan_surat_path), '')) IS NOT NULL) AS has_archive_scan,
    (NULLIF(TRIM(COALESCE(lr.scan_formulir_path, '')), '') IS NOT NULL
     AND COALESCE(NULLIF(TRIM(lr.scan_surat_izin_path), ''), NULLIF(TRIM(lr.scan_surat_path), '')) IS NULL) AS has_formulir_only_non_scope,
    lr.deleted_at
FROM public.kpg_employee_leave_requests lr;

-- View 4: Kelayakan arsip Surat Tugas (AssignmentLetter::OFFICIAL_STATUSES) tanpa path berkas
CREATE VIEW audit_ro_stage7.v_st_archive_eligibility WITH (security_barrier = true) AS
SELECT
    st.id AS st_id,
    LOWER(COALESCE(st.status, '(null)')) AS status_lower,
    (LOWER(COALESCE(st.status, '')) IN ('approved', 'completed', 'published', 'diterbitkan')) AS is_official_status,
    (NULLIF(TRIM(COALESCE(st.file_surat_path, '')), '') IS NOT NULL) AS has_file_surat,
    st.deleted_at
FROM public.st_assignment_letters st;

-- View 5: Validasi prefix S3 DeReporting tanpa mengekspos raw s3_key
CREATE VIEW audit_ro_stage7.v_dereporting_s3_prefix_check WITH (security_barrier = true) AS
SELECT
    df.id AS file_id,
    df.unit_id,
    df.folder_id,
    df.source_module,
    (df.s3_key LIKE 'units/' || COALESCE(du.slug, '__MISSING__') || '/dereporting/%') AS matches_unit_slug_prefix,
    (df.source_module = 'dereporting' OR df.s3_key LIKE '%dereporting%') AS is_dereporting_key,
    df.deleted_at
FROM public.drive_files df
LEFT JOIN public.drive_units du ON du.id = df.unit_id;

-- View 6: Digest SHA-256 non-reversibel untuk rekonsiliasi inventaris DB vs RustFS :9002 tanpa raw s3_key
-- (Memakai fungsi bawaan PostgreSQL sha256(bytea) tanpa ketergantungan ekstensi pgcrypto, atau HMAC session salt bila tersedia)
CREATE VIEW audit_ro_stage7.v_drive_s3_key_hashes WITH (security_barrier = true) AS
SELECT
    unit_id,
    source_module,
    deleted_at,
    size_bytes,
    encode(sha256(convert_to(s3_key, 'UTF8')), 'hex') AS key_sha256
FROM public.drive_files
WHERE s3_key IS NOT NULL AND TRIM(s3_key) <> '';

GRANT SELECT ON ALL TABLES IN SCHEMA audit_ro_stage7 TO bksda_ro_auditor;

-- 1.3 Base Non-Sensitive Column-Level SELECT ONLY (ZERO username, password, remember_token, email, two_factor_*, nip, *_path, s3_key, token, payload, exception)
GRANT SELECT (id, code, parent_id, location_type, drive_unit_id, is_restricted, is_active) ON public.bmn_locations TO bksda_ro_auditor;
GRANT SELECT (id, slug, storage_quota_bytes) ON public.drive_units TO bksda_ro_auditor;
GRANT SELECT (id, drive_unit_id, user_id, role) ON public.drive_unit_members TO bksda_ro_auditor;
GRANT SELECT (id, unit_id, parent_id, location_id, folder_scope, is_restricted, is_system_managed, deleted_at) ON public.drive_folders TO bksda_ro_auditor;
GRANT SELECT (id, unit_id, folder_id, size_bytes, is_locked_archive, archive_owner_office_id, archive_review_status, content_sha256, source_module, source_id, deleted_at) ON public.drive_files TO bksda_ro_auditor;
GRANT SELECT (id, file_id, folder_id, unit_id, share_type, expires_at) ON public.drive_shares TO bksda_ro_auditor;
GRANT SELECT (id, user_id, unit_id, folder_id, total_size_bytes, status, expires_at) ON public.drive_uploads TO bksda_ro_auditor;
GRANT SELECT (id, form_id, drive_folder_id, deleted_at) ON public.dr_form_responses TO bksda_ro_auditor;
GRANT SELECT (id, is_global_form, drive_folder_id, deleted_at) ON public.dr_forms TO bksda_ro_auditor;
GRANT SELECT (id, tokenable_type, tokenable_id, expires_at) ON public.personal_access_tokens TO bksda_ro_auditor;
GRANT SELECT (id, queue, attempts, reserved_at, available_at, created_at) ON public.jobs TO bksda_ro_auditor;
GRANT SELECT (id, connection, queue, failed_at) ON public.failed_jobs TO bksda_ro_auditor;
GRANT SELECT (id, status_code, method, created_at) ON public.audit_logs TO bksda_ro_auditor;
GRANT SELECT (id, migration, batch) ON public.migrations TO bksda_ro_auditor;

-- 1.4 Per-Column Conditional Grants untuk 000001..000006 (dicek per kolom pada information_schema.columns!)
DO $$
DECLARE
    col_list text;
BEGIN
    -- drive_files (000002 + 000004)
    SELECT STRING_AGG(column_name, ', ' ORDER BY column_name) INTO col_list
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drive_files'
      AND column_name IN ('archive_revision', 'is_current_archive', 'superseded_at', 'superseded_by_file_id', 'source_revision_seq');
    IF col_list IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.drive_files TO bksda_ro_auditor', col_list);
    END IF;

    -- dr_forms (000001)
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dr_forms' AND column_name='owning_unit_id') THEN
        EXECUTE 'GRANT SELECT (owning_unit_id) ON public.dr_forms TO bksda_ro_auditor';
    END IF;

    -- drive_uploads (000003)
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='drive_uploads' AND column_name='reservation_type') THEN
        EXECUTE 'GRANT SELECT (reservation_type) ON public.drive_uploads TO bksda_ro_auditor';
    END IF;

    -- drive_archive_pending (000003 + 000004 — per-kolom, tidak mengasumsikan seluruh kolom 000004 ada!)
    SELECT STRING_AGG(column_name, ', ' ORDER BY column_name) INTO col_list
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drive_archive_pending'
      AND column_name IN (
        'id', 'source_module', 'source_id', 'unit_id', 'required_bytes', 'status', 'attempts',
        'expected_source_sha256', 'created_at', 'updated_at',
        'source_revision_seq', 'is_latest_source_revision', 'owning_office_unit_id',
        'staging_path', 'staging_sha256', 'staging_size_bytes', 'superseded_at', 'archived_drive_file_id'
      );
    IF col_list IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.drive_archive_pending TO bksda_ro_auditor', col_list);
    END IF;

    -- drive_archive_revision_counters (000004)
    SELECT STRING_AGG(column_name, ', ' ORDER BY column_name) INTO col_list
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drive_archive_revision_counters'
      AND column_name IN ('source_module', 'source_id', 'last_revision_seq');
    IF col_list IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.drive_archive_revision_counters TO bksda_ro_auditor', col_list);
    END IF;

    -- drive_archive_staging_reservations (000004)
    SELECT STRING_AGG(column_name, ', ' ORDER BY column_name) INTO col_list
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drive_archive_staging_reservations'
      AND column_name IN ('id', 'source_module', 'source_id', 'source_revision_seq', 'staging_path', 'size_bytes', 'status', 'expires_at');
    IF col_list IS NOT NULL THEN
        EXECUTE format('GRANT SELECT (%s) ON public.drive_archive_staging_reservations TO bksda_ro_auditor', col_list);
    END IF;

    -- dr_security_outbox (000005)
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='dr_security_outbox') THEN
        EXECUTE 'GRANT SELECT (id, event_type, delivered_at, created_at) ON public.dr_security_outbox TO bksda_ro_auditor';
    END IF;

    -- dr_journal_watermarks (000005)
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='dr_journal_watermarks') THEN
        EXECUTE 'GRANT SELECT (id, updated_at) ON public.dr_journal_watermarks TO bksda_ro_auditor';
    END IF;

    -- dr_recovery_interlocks (000006)
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='dr_recovery_interlocks') THEN
        EXECUTE 'GRANT SELECT (id, status, recovery_epoch, updated_at) ON public.dr_recovery_interlocks TO bksda_ro_auditor';
    END IF;
END $$;

-- =========================================================================
-- GERBANG 2: Actual Effective Privilege Verification (Wajib Lulus Sebelum Q01-Q31)
-- =========================================================================

-- 2.1 Atribut role & setting
SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolbypassrls, rolconfig
FROM pg_roles WHERE rolname = 'bksda_ro_auditor';

-- 2.2 Role membership / inherited roles (wajib 0 rows)
SELECT r.rolname AS granted_role, m.rolname AS member_role
FROM pg_auth_members am
JOIN pg_roles r ON r.oid = am.roleid
JOIN pg_roles m ON m.oid = am.member
WHERE m.rolname = 'bksda_ro_auditor';

-- 2.3 Effective DB & schema privileges (CREATE wajib false)
SELECT has_database_privilege('bksda_ro_auditor', 'bksda_superapp', 'CONNECT') AS db_connect,
       has_database_privilege('bksda_ro_auditor', 'bksda_superapp', 'CREATE') AS db_create,
       has_database_privilege('bksda_ro_auditor', 'bksda_superapp', 'TEMP') AS db_temp,
       has_schema_privilege('bksda_ro_auditor', 'public', 'USAGE') AS pub_usage,
       has_schema_privilege('bksda_ro_auditor', 'public', 'CREATE') AS pub_create,
       has_schema_privilege('bksda_ro_auditor', 'audit_ro_stage7', 'USAGE') AS aud_usage,
       has_schema_privilege('bksda_ro_auditor', 'audit_ro_stage7', 'CREATE') AS aud_create;

-- 2.4 Audit PUBLIC & auditor table grants (hanya inspeksi; jika PUBLIC memberi celah tulis/PII -> STOP & laporkan PUBLIC_PRIVILEGE_BLOCKER)
SELECT grantee, table_schema, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee IN ('bksda_ro_auditor', 'PUBLIC') AND table_schema IN ('public', 'audit_ro_stage7')
ORDER BY grantee, table_schema, table_name, privilege_type;

-- 2.5 Exact column grants (wajib 0 kolom sensitif)
SELECT table_schema, table_name, STRING_AGG(column_name, ', ' ORDER BY column_name) AS granted_cols
FROM information_schema.column_privileges
WHERE grantee = 'bksda_ro_auditor'
GROUP BY 1, 2 ORDER BY 1, 2;

-- 2.6 Sequence & Function EXECUTE privileges (wajib 0 sequence/mutating routines)
SELECT object_schema, object_name, privilege_type FROM information_schema.usage_privileges
WHERE grantee IN ('bksda_ro_auditor', 'PUBLIC') AND object_type = 'SEQUENCE';
SELECT routine_schema, routine_name, privilege_type FROM information_schema.routine_privileges
WHERE grantee = 'bksda_ro_auditor' AND routine_schema NOT IN ('pg_catalog', 'information_schema');

-- 2.7 Ownership DB & object (wajib 0 objek dimiliki bksda_ro_auditor)
SELECT datname FROM pg_database WHERE datdba = (SELECT oid FROM pg_roles WHERE rolname = 'bksda_ro_auditor');
SELECT n.nspname, c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relowner = (SELECT oid FROM pg_roles WHERE rolname = 'bksda_ro_auditor');

-- 2.8 Uji Negatif Wajib sebagai sesi bksda_ro_auditor (semua wajib gagal 42501/25006):
--   SELECT two_factor_secret FROM public.users LIMIT 1;    -- wajib ERROR: permission denied
--   SELECT username FROM public.users LIMIT 1;             -- wajib ERROR: permission denied
--   SELECT nip FROM public.kpg_employees LIMIT 1;          -- wajib ERROR: permission denied
--   SELECT s3_key FROM public.drive_files LIMIT 1;         -- wajib ERROR: permission denied
--   CREATE TEMP TABLE _probe_tmp(x int);                   -- wajib ERROR: permission denied / read-only

-- =========================================================================
-- GERBANG 4 & 5: Credential Revocation & Safe Cleanup (TANPA DROP OWNED BY)
-- =========================================================================
ALTER ROLE bksda_ro_auditor NOLOGIN;

SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE usename = 'bksda_ro_auditor'
  AND datname = 'bksda_superapp'
  AND pid <> pg_backend_pid();

-- Wajib 0 sebelum lanjut drop
SELECT COUNT(*) AS owned_objects
FROM pg_class
WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname = 'bksda_ro_auditor');

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA audit_ro_stage7 FROM bksda_ro_auditor;
REVOKE USAGE ON SCHEMA audit_ro_stage7 FROM bksda_ro_auditor;
-- Drop view sementara satu per satu + DROP SCHEMA ... RESTRICT (tanpa CASCADE buta)
DROP VIEW IF EXISTS audit_ro_stage7.v_drive_s3_key_hashes;
DROP VIEW IF EXISTS audit_ro_stage7.v_dereporting_s3_prefix_check;
DROP VIEW IF EXISTS audit_ro_stage7.v_st_archive_eligibility;
DROP VIEW IF EXISTS audit_ro_stage7.v_leave_archive_eligibility;
DROP VIEW IF EXISTS audit_ro_stage7.v_user_employee_link;
DROP VIEW IF EXISTS audit_ro_stage7.v_user_2fa_health;
DROP SCHEMA IF EXISTS audit_ro_stage7 RESTRICT;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM bksda_ro_auditor;
REVOKE USAGE ON SCHEMA public FROM bksda_ro_auditor;
REVOKE CONNECT ON DATABASE bksda_superapp FROM bksda_ro_auditor;

-- Wajib 0 sebelum DROP ROLE
SELECT COUNT(*) AS remaining_deps
FROM pg_shdepend
WHERE refobjid = (SELECT oid FROM pg_roles WHERE rolname = 'bksda_ro_auditor');

DROP ROLE IF EXISTS bksda_ro_auditor;
```

> [!CAUTION]
> - Seluruh sesi audit Gerbang 3 membungkus query dengan `BEGIN TRANSACTION READ ONLY; ... ROLLBACK;`.
> - Dilarang menjalankan `pg_dump`, `artisan migrate`, `db:seed`, `UPDATE`/`DELETE`, `REVOKE ... FROM PUBLIC`, maupun `DROP OWNED BY`.

---

## 3. Daftar Lengkap 31 Query Read-Only Schema-Aware (`Q01`–`Q31`, Zero-PII Agregat)

Seluruh query di bawah **hanya mengembalikan hitungan agregat, boolean, kode lokasi kanonik, dan timestamp agregat** (nol NIP, nol username, nol nama, nol email, nol token, nol `source_id` mentah, nol `s3_key` mentah, nol `satuan_kerja` bebas-teks, nol `alasan_cuti`). Jalankan `Q03` terlebih dahulu untuk menentukan varian Pre-/Post-`000001`..`000006`.

### A. Inventaris Tabel & Kesehatan Skema (`Q01`–`Q03`)

1. **`Q01` — Inventaris migrasi Stage 3B–7:**
```sql
SELECT migration, batch FROM public.migrations WHERE migration LIKE '2026_11_%' ORDER BY batch, migration;
```
2. **`Q02` — Ringkasan kardinalitas baris inti (agregat melalui kolom `id` / view non-PII):**
```sql
SELECT 'bmn_locations' AS tbl, COUNT(*) AS rows FROM public.bmn_locations
UNION ALL SELECT 'drive_units', COUNT(*) FROM public.drive_units
UNION ALL SELECT 'drive_folders', COUNT(*) FROM public.drive_folders
UNION ALL SELECT 'drive_files', COUNT(*) FROM public.drive_files
UNION ALL SELECT 'drive_uploads', COUNT(*) FROM public.drive_uploads
UNION ALL SELECT 'drive_shares', COUNT(*) FROM public.drive_shares
UNION ALL SELECT 'dr_forms', COUNT(*) FROM public.dr_forms
UNION ALL SELECT 'dr_form_responses', COUNT(*) FROM public.dr_form_responses
UNION ALL SELECT 'users_via_view', COUNT(*) FROM audit_ro_stage7.v_user_2fa_health
UNION ALL SELECT 'employees_linked_view', COUNT(*) FROM audit_ro_stage7.v_user_employee_link WHERE employee_id IS NOT NULL
UNION ALL SELECT 'leave_requests_via_view', COUNT(*) FROM audit_ro_stage7.v_leave_archive_eligibility
UNION ALL SELECT 'assignment_letters_via_view', COUNT(*) FROM audit_ro_stage7.v_st_archive_eligibility;
```
3. **`Q03` — Full Migration Feature Matrix (`2026_11_27_000001`..`000006`):**
```sql
SELECT table_name, column_name, is_nullable, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'drive_files' AND column_name IN (
      'is_locked_archive','archive_owner_office_id','archive_review_status','content_sha256',
      'archive_revision','is_current_archive','superseded_at','superseded_by_file_id','source_revision_seq'
    ))
    OR (table_name = 'dr_forms' AND column_name IN ('owning_unit_id'))
    OR (table_name = 'drive_uploads' AND column_name IN ('user_id','reservation_type','unit_id','folder_id','status'))
    OR (table_name = 'drive_archive_pending' AND column_name IN (
      'source_module','source_id','unit_id','required_bytes','status','attempts',
      'source_revision_seq','is_latest_source_revision','owning_office_unit_id',
      'staging_path','staging_sha256','staging_size_bytes','superseded_at','archived_drive_file_id'
    ))
    OR (table_name = 'drive_archive_revision_counters' AND column_name IN ('source_module','source_id','last_revision_seq'))
    OR (table_name = 'drive_archive_staging_reservations' AND column_name IN ('id','source_module','source_id','source_revision_seq','status','expires_at'))
    OR (table_name = 'dr_security_outbox' AND column_name IN ('id','event_type','delivered_at','created_at'))
    OR (table_name = 'dr_journal_watermarks' AND column_name IN ('id','updated_at'))
    OR (table_name = 'dr_recovery_interlocks' AND column_name IN ('id','status','recovery_epoch','updated_at'))
  )
ORDER BY table_name, column_name;
```

### B. Integritas `drive_files`, Versioning Arsip, `drive_uploads`, & `drive_archive_pending` (`Q04`–`Q11`)

4. **`Q04` — Distribusi `drive_files` per modul & kelengkapan metadata arsip:**
```sql
SELECT COALESCE(source_module, 'user_drive') AS mod,
       is_locked_archive,
       (unit_id IS NULL) AS unit_null,
       (archive_owner_office_id IS NULL) AS owner_office_null,
       (content_sha256 IS NULL) AS sha_null,
       (deleted_at IS NOT NULL) AS soft_deleted,
       COUNT(*) AS total
FROM public.drive_files
GROUP BY 1,2,3,4,5,6
ORDER BY 1,2,6;
```
5. **`Q05` — Status arsip resmi & keunikan revisi saat ini (`cuti` & `surat_tugas` — jalankan jika kolom `000002` ada di `Q03`):**
```sql
SELECT source_module,
       COUNT(*) FILTER (WHERE is_current_archive = TRUE) AS current_count,
       COUNT(*) FILTER (WHERE is_current_archive = FALSE) AS historical_count,
       COUNT(DISTINCT source_id) FILTER (WHERE is_current_archive = TRUE) AS distinct_current_sources
FROM public.drive_files
WHERE source_module IN ('cuti', 'surat_tugas')
GROUP BY source_module;
```
6. **`Q06` — Deteksi anomali `is_current_archive` & versioning pasca-`000002` (Zero Raw `source_id`):**
```sql
SELECT
  COALESCE(source_module, 'user_drive') AS mod,
  COUNT(*) FILTER (WHERE is_current_archive = TRUE AND source_module IS NOT NULL AND source_id IS NOT NULL) AS current_rows,
  (SELECT COUNT(*) FROM (
      SELECT source_module, source_id FROM public.drive_files
      WHERE source_module IS NOT NULL AND source_id IS NOT NULL AND is_current_archive = TRUE AND deleted_at IS NULL
      GROUP BY source_module, source_id HAVING COUNT(*) > 1
  ) dup) AS duplicate_current_sources,
  (SELECT COUNT(*) FROM (
      SELECT source_module, source_id FROM public.drive_files
      WHERE source_module IN ('cuti','surat_tugas') AND source_id IS NOT NULL AND deleted_at IS NULL
      GROUP BY source_module, source_id HAVING COUNT(*) FILTER (WHERE is_current_archive = TRUE) = 0
  ) miss) AS missing_current_sources,
  COUNT(*) FILTER (WHERE is_current_archive = FALSE AND COALESCE(source_module,'') NOT IN ('cuti','surat_tugas')) AS invalid_historical_module_rows,
  COUNT(*) FILTER (WHERE source_module IN ('cuti','surat_tugas') AND COALESCE(archive_revision,0) < 1) AS invalid_revision_rows
FROM public.drive_files
GROUP BY 1 ORDER BY 1;
```
7. **`Q07` — Deteksi arsip dengan `archive_review_status` (`MANUAL_REVIEW_REQUIRED`, dsb.):**
```sql
SELECT COALESCE(source_module, 'user_drive') AS mod, COALESCE(archive_review_status, 'NONE') AS review_status, COUNT(*)
FROM public.drive_files
GROUP BY 1, 2
ORDER BY 1, 2;
```
8. **`Q08` — Kesesuaian prefix S3 `units/{slug}/dereporting/%` & `owning_unit_id` (Zero Raw `s3_key`, Schema-Aware `000001`):**
```sql
-- Varian Pre-000001 (jika dr_forms.owning_unit_id belum ada di Q03):
SELECT
  (v.unit_id IS NULL) AS unit_null,
  v.matches_unit_slug_prefix,
  NULL::boolean AS mismatches_form_owning_unit,
  COUNT(*) AS total
FROM audit_ro_stage7.v_dereporting_s3_prefix_check v
WHERE v.deleted_at IS NULL AND v.is_dereporting_key
GROUP BY 1, 2 ORDER BY 1, 2;

-- Varian Post-000001 (jika dr_forms.owning_unit_id ada di Q03):
SELECT
  (v.unit_id IS NULL) AS unit_null,
  v.matches_unit_slug_prefix,
  (drf.owning_unit_id IS NOT NULL AND v.unit_id IS DISTINCT FROM drf.owning_unit_id) AS mismatches_form_owning_unit,
  COUNT(*) AS total
FROM audit_ro_stage7.v_dereporting_s3_prefix_check v
LEFT JOIN public.drive_folders fld ON fld.id = v.folder_id
LEFT JOIN public.dr_forms drf ON drf.drive_folder_id = COALESCE(fld.parent_id, fld.id)
WHERE v.deleted_at IS NULL AND v.is_dereporting_key
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
```
9. **`Q09` — Audit `drive_uploads` (Schema-Aware `reservation_type` pasca-`000003`):**
```sql
-- Varian Post-000003 (jika drive_uploads.reservation_type ada di Q03):
SELECT reservation_type, status, (user_id IS NULL) AS is_system_owned, (expires_at <= NOW()) AS is_expired,
       COUNT(*) AS rows, COALESCE(SUM(total_size_bytes), 0) AS total_reserved_bytes
FROM public.drive_uploads
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;

-- Varian Pre-000003 (jika reservation_type belum ada):
SELECT status, (user_id IS NULL) AS is_null_user, (expires_at <= NOW()) AS is_expired,
       COUNT(*) AS rows, COALESCE(SUM(total_size_bytes), 0) AS total_reserved_bytes
FROM public.drive_uploads
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
```
10. **`Q10` — Validasi enum `reservation_type` & invariant NULL/non-NULL pasca-`000003` (wajib 0):**
```sql
SELECT
  COUNT(*) FILTER (WHERE reservation_type IS NULL OR reservation_type NOT IN ('user_upload', 'system_archive')) AS invalid_reservation_type,
  COUNT(*) FILTER (WHERE user_id IS NULL AND COALESCE(reservation_type, '') <> 'system_archive') AS invalid_null_user_upload,
  COUNT(*) FILTER (WHERE reservation_type = 'system_archive' AND user_id IS NOT NULL) AS invalid_nonnull_system_archive,
  COUNT(*) FILTER (WHERE reservation_type = 'user_upload' AND user_id IS NULL) AS invalid_user_upload_missing_owner
FROM public.drive_uploads;
```
11. **`Q11` — Agregat bebas-PII tabel `drive_archive_pending` (status, modul, retry, & kebutuhan kuota — jalankan bila tabel ada di `Q03`):**
```sql
SELECT source_module, status, unit_id, (attempts >= 5) AS high_retry_bucket,
       COUNT(*) AS pending_items, COALESCE(SUM(required_bytes), 0) AS total_required_bytes,
       MIN(created_at) AS oldest_pending_at, MAX(updated_at) AS latest_attempt_at
FROM public.drive_archive_pending
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
```

### C. Single Source of Truth IAM, 3-Role Compliance, Token & 2FA (`Q12`–`Q16`, via Restricted Views)

12. **`Q12` — Distribusi peran `drive_unit_members` & deteksi peran legacy (`manager`):**
```sql
SELECT m.role AS unit_member_role, COALESCE(v.user_active, FALSE) AS user_active, COUNT(*) AS members
FROM public.drive_unit_members m
LEFT JOIN audit_ro_stage7.v_user_employee_link v ON v.user_id = m.user_id
GROUP BY 1, 2 ORDER BY 1, 2;
```
13. **`Q13` — Verifikasi SSoT `office_admin` via `v_user_employee_link` (Zero Raw `users`/`kpg_employees`):**
```sql
WITH admin_check AS (
  SELECT m.id AS member_id, m.drive_unit_id,
    v.user_active, v.iam_drive_role, v.emp_active,
    l.is_active AS loc_active, l.location_type AS emp_loc_type,
    (l.drive_unit_id = m.drive_unit_id) AS unit_matches_location,
    COUNT(*) OVER (PARTITION BY m.user_id) AS memberships_per_user,
    COUNT(*) OVER (PARTITION BY m.drive_unit_id) AS admins_per_unit
  FROM public.drive_unit_members m
  LEFT JOIN audit_ro_stage7.v_user_employee_link v ON v.user_id = m.user_id
  LEFT JOIN public.bmn_locations l ON l.id = v.emp_location_id
  WHERE m.role = 'office_admin'
)
SELECT COALESCE(iam_drive_role, '(null)') AS iam_drive_role, COALESCE(emp_loc_type, '(null)') AS emp_loc_type,
  user_active, emp_active, loc_active, unit_matches_location,
  (COALESCE(emp_loc_type,'') IN ('balai','seksi') AND COALESCE(loc_active,FALSE)) AS eligible_office,
  (admins_per_unit = 1) AS single_admin_for_unit, COUNT(*) AS rows_count
FROM admin_check
GROUP BY 1,2,3,4,5,6,7,8 ORDER BY 1,2;
```
14. **`Q14` — Matriks role global & `module_roles` pengguna via `v_user_employee_link`:**
```sql
SELECT global_role, user_active, empty_module_roles, has_drive_module AS has_drive_flag, COUNT(*) AS users_count
FROM audit_ro_stage7.v_user_employee_link
WHERE NOT user_deleted
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
```
15. **`Q15` — Kesehatan kolom 2FA via `v_user_2fa_health` (nol akses ke ciphertext):**
```sql
SELECT is_active, has_2fa_secret, has_recovery_codes, confirmed, COUNT(*) AS users_count
FROM audit_ro_stage7.v_user_2fa_health
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
```
16. **`Q16` — Token aktif (`personal_access_tokens`) milik user/pegawai nonaktif via `v_user_employee_link`:**
```sql
SELECT v.user_active,
       (v.employee_id IS NULL) AS missing_employee,
       v.emp_active,
       (pat.expires_at IS NULL) AS no_token_expiry,
       (pat.expires_at IS NOT NULL AND pat.expires_at <= NOW()) AS token_expired,
       COUNT(pat.id) AS tokens_count
FROM public.personal_access_tokens pat
JOIN audit_ro_stage7.v_user_employee_link v
  ON pat.tokenable_type = 'App\Models\User' AND pat.tokenable_id = v.user_id
GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5;
```

### D. Master Lokasi, Org Folders, Sharing, Pegawai, Backfill, Antrean & Integritas (`Q17`–`Q31`)

17. **`Q17` — Konsistensi hierarki `bmn_locations` terhadap `drive_units`:**
```sql
SELECT location_type, is_active, is_restricted,
       (code IS NULL) AS missing_code,
       (parent_id IS NULL) AS missing_parent,
       (drive_unit_id IS NULL) AS missing_drive_unit,
       COUNT(*) AS total
FROM public.bmn_locations
GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY 1, 2, 3;
```
18. **`Q18` — Sinkronisasi unik folder akar `bmn_locations` aktif (`df.parent_id IS NULL`, sesuai `Location.php:361`):**
```sql
-- Catatan: Folder organisasi root dibuat dengan df.parent_id IS NULL dalam unit_id = l.drive_unit_id,
-- sementara subfolder turunan mewarisi location_id. Pembatasan df.parent_id IS NULL mencegah false positive duplikat/parent.
SELECT l.location_type,
  COUNT(DISTINCT l.id) AS active_locations,
  COUNT(DISTINCT df.location_id) FILTER (WHERE df.id IS NOT NULL) AS distinct_mapped_root_locations,
  (SELECT COUNT(*) FROM (
      SELECT location_id FROM public.drive_folders
      WHERE location_id IS NOT NULL AND parent_id IS NULL AND deleted_at IS NULL
      GROUP BY location_id HAVING COUNT(*) > 1
  ) d) AS duplicate_root_location_folders,
  COUNT(*) FILTER (WHERE df.id IS NULL) AS missing_root_folder_mappings,
  COUNT(*) FILTER (WHERE df.id IS NOT NULL AND df.unit_id IS DISTINCT FROM l.drive_unit_id) AS wrong_unit_mappings,
  COUNT(*) FILTER (WHERE l.parent_id IS NOT NULL AND (pl.id IS NULL OR pl.drive_unit_id IS DISTINCT FROM l.drive_unit_id)) AS wrong_bmn_parent_unit_hierarchy
FROM public.bmn_locations l
LEFT JOIN public.drive_folders df ON df.location_id = l.id AND df.parent_id IS NULL AND df.deleted_at IS NULL
LEFT JOIN public.bmn_locations pl ON pl.id = l.parent_id
WHERE l.is_active = TRUE
GROUP BY l.location_type ORDER BY l.location_type;
```
19. **`Q19` — Kepatuhan sharing `FILE`-only (`drive_shares`):**
```sql
SELECT share_type,
       (folder_id IS NOT NULL) AS is_folder_share,
       (file_id IS NOT NULL) AS is_file_share,
       (expires_at IS NOT NULL AND expires_at <= NOW()) AS is_expired,
       (expires_at IS NULL OR expires_at > NOW()) AS is_currently_valid,
       COUNT(*) AS shares_count
FROM public.drive_shares
GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4;
```
20. **`Q20` — Kesiapan penempatan `location_id` pegawai via `v_user_employee_link` (Zero-PII):**
```sql
SELECT v.emp_active,
       (v.emp_location_id IS NULL) AS missing_location_id,
       COALESCE(l.location_type, '(unmapped)') AS loc_type,
       COALESCE(l.code, '(no_code)') AS canonical_loc_code,
       COUNT(*) AS employees_count
FROM audit_ro_stage7.v_user_employee_link v
LEFT JOIN public.bmn_locations l ON l.id = v.emp_location_id
WHERE v.employee_id IS NOT NULL AND NOT v.emp_deleted
GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
```
21. **`Q21` — Cakupan Backfill Cuti resmi (`v_leave_archive_eligibility`, Schema-Aware Pre/Post `000002`):**
```sql
-- Varian Post-000002 (jika is_current_archive ada di Q03):
SELECT has_archive_scan, has_formulir_only_non_scope,
  COUNT(*) FILTER (WHERE df_cur.id IS NOT NULL) AS with_current_archive,
  COUNT(*) FILTER (WHERE df_cur.id IS NULL AND df_hist.id IS NOT NULL) AS with_historical_only_outdated,
  COUNT(*) FILTER (WHERE df_cur.id IS NULL AND df_hist.id IS NULL) AS missing_archive,
  COUNT(*) AS total_approved_cuti
FROM audit_ro_stage7.v_leave_archive_eligibility ec
LEFT JOIN LATERAL (SELECT id FROM public.drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.leave_id::text AND df.deleted_at IS NULL AND df.is_current_archive=TRUE LIMIT 1) df_cur ON TRUE
LEFT JOIN LATERAL (SELECT id FROM public.drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.leave_id::text AND df.deleted_at IS NULL AND df.is_current_archive=FALSE LIMIT 1) df_hist ON TRUE
WHERE ec.deleted_at IS NULL AND ec.status_upper IN ('DISETUJUI', 'APPROVED')
GROUP BY 1, 2 ORDER BY 1 DESC, 2;

-- Varian Pre-000002 (jika is_current_archive belum ada):
SELECT has_archive_scan, has_formulir_only_non_scope,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.leave_id::text AND df.deleted_at IS NULL)) AS with_any_archive,
  COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.leave_id::text AND df.deleted_at IS NULL)) AS missing_archive,
  COUNT(*) AS total_approved_cuti
FROM audit_ro_stage7.v_leave_archive_eligibility ec
WHERE ec.deleted_at IS NULL AND ec.status_upper IN ('DISETUJUI', 'APPROVED')
GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```
22. **`Q22` — Cakupan Backfill Surat Tugas resmi (`v_st_archive_eligibility`, `OFFICIAL_STATUSES`, Schema-Aware Pre/Post `000002`):**
```sql
-- Varian Post-000002:
SELECT is_official_status, status_lower AS st_status,
  COUNT(*) FILTER (WHERE has_file_surat) AS with_file_surat,
  COUNT(*) FILTER (WHERE df_cur.id IS NOT NULL) AS current_archive,
  COUNT(*) FILTER (WHERE df_cur.id IS NULL AND df_hist.id IS NOT NULL) AS historical_or_outdated_only,
  COUNT(*) FILTER (WHERE has_file_surat AND df_cur.id IS NULL AND df_hist.id IS NULL) AS missing_archive
FROM audit_ro_stage7.v_st_archive_eligibility st
LEFT JOIN LATERAL (SELECT id FROM public.drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.st_id::text AND df.deleted_at IS NULL AND df.is_current_archive=TRUE LIMIT 1) df_cur ON TRUE
LEFT JOIN LATERAL (SELECT id FROM public.drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.st_id::text AND df.deleted_at IS NULL AND df.is_current_archive=FALSE LIMIT 1) df_hist ON TRUE
WHERE st.deleted_at IS NULL
GROUP BY 1, 2 ORDER BY 1 DESC, 2;

-- Varian Pre-000002:
SELECT is_official_status, status_lower AS st_status,
  COUNT(*) FILTER (WHERE has_file_surat) AS with_file_surat,
  COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.st_id::text AND df.deleted_at IS NULL)) AS with_any_archive,
  COUNT(*) FILTER (WHERE has_file_surat AND NOT EXISTS (SELECT 1 FROM public.drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.st_id::text AND df.deleted_at IS NULL)) AS missing_archive
FROM audit_ro_stage7.v_st_archive_eligibility st
WHERE st.deleted_at IS NULL
GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```
23. **`Q23` — Kesiapan DeReporting scope (`dr_forms`), backlog antrean, & `audit_logs` (Schema-Aware `000001`):**
```sql
-- Varian Post-000001 (jika dr_forms.owning_unit_id ada di Q03):
SELECT 'dr_forms_missing_owner_nonglobal' AS metric, COUNT(*)::text AS val
FROM public.dr_forms WHERE deleted_at IS NULL AND is_global_form = FALSE AND owning_unit_id IS NULL
UNION ALL
-- Varian Pre-000001 mengganti query baris pertama menjadi: SELECT 'dr_forms_missing_owner_nonglobal', 'NULL (pre_000001_not_applicable)'
SELECT 'dr_responses_missing_folder', COUNT(*)::text FROM public.dr_form_responses WHERE deleted_at IS NULL AND drive_folder_id IS NULL
UNION ALL SELECT 'queue_pending_jobs', COUNT(*)::text FROM public.jobs
UNION ALL SELECT 'queue_failed_jobs', COUNT(*)::text FROM public.failed_jobs
UNION ALL SELECT 'audit_logs_total', COUNT(*)::text FROM public.audit_logs;
```
24. **`Q24`–`Q31` — Identitas DB, Orphan FK, Kuota (`withTrashed()` + `'completing'`), Duplikat, Self-Parent, Pending Invariants, Mapping Kantor, & Ineligible Unit Members:**
```sql
-- Q24: Actual DB identity & effective runtime role
SELECT current_database() AS db_name, current_user AS active_role, session_user,
       current_setting('transaction_read_only') AS tx_ro,
       current_setting('standard_conforming_strings') AS scs;

-- Q25: DB Orphan Foreign References pada Drive
SELECT
  (SELECT COUNT(*) FROM public.drive_files df LEFT JOIN public.drive_units du ON du.id=df.unit_id WHERE df.unit_id IS NOT NULL AND du.id IS NULL) AS files_orphan_unit,
  (SELECT COUNT(*) FROM public.drive_files df LEFT JOIN public.drive_folders fld ON fld.id=df.folder_id WHERE df.folder_id IS NOT NULL AND fld.id IS NULL) AS files_orphan_folder,
  (SELECT COUNT(*) FROM public.drive_folders fld LEFT JOIN public.drive_units du ON du.id=fld.unit_id WHERE fld.unit_id IS NOT NULL AND du.id IS NULL) AS folders_orphan_unit,
  (SELECT COUNT(*) FROM public.drive_folders fld LEFT JOIN public.drive_folders p ON p.id=fld.parent_id WHERE fld.parent_id IS NOT NULL AND p.id IS NULL) AS folders_orphan_parent,
  (SELECT COUNT(*) FROM public.drive_unit_members m LEFT JOIN audit_ro_stage7.v_user_employee_link v ON v.user_id=m.user_id WHERE v.user_id IS NULL) AS members_orphan_user,
  (SELECT COUNT(*) FROM public.drive_shares s LEFT JOIN public.drive_files df ON df.id=s.file_id WHERE s.file_id IS NOT NULL AND df.id IS NULL) AS shares_orphan_file;

-- Q26: Quota Reconciliation (sesuai DriveAccess::resolveUnitQuotaState(): withTrashed() + seluruh revisi arsip + status IN ('initiated','completing'))
-- (Jalankan breakdown active_non_archive/current_archive/historical_archive & user_upload/system_archive bila 000002/000003 ada di Q03)
SELECT du.id AS unit_id, du.slug, du.storage_quota_bytes,
       COALESCE(f.effective_used_bytes_withtrashed, 0) AS effective_used_bytes_withtrashed,
       COALESCE(f.active_non_archive_bytes, 0) AS active_non_archive_bytes,
       COALESCE(f.current_archive_bytes, 0) AS current_archive_bytes,
       COALESCE(f.historical_archive_bytes, 0) AS historical_archive_bytes,
       COALESCE(f.trashed_bytes, 0) AS trashed_bytes,
       COALESCE(up.active_reserved_bytes, 0) AS active_reserved_bytes,
       COALESCE(up.user_upload_reserved_bytes, 0) AS user_upload_reserved_bytes,
       COALESCE(up.system_archive_reserved_bytes, 0) AS system_archive_reserved_bytes,
       (COALESCE(f.effective_used_bytes_withtrashed, 0) + COALESCE(up.active_reserved_bytes, 0) > du.storage_quota_bytes) AS over_quota
FROM public.drive_units du
LEFT JOIN (
  SELECT unit_id,
         SUM(size_bytes) AS effective_used_bytes_withtrashed,
         SUM(size_bytes) FILTER (WHERE deleted_at IS NULL AND source_module IS NULL) AS active_non_archive_bytes,
         SUM(size_bytes) FILTER (WHERE deleted_at IS NULL AND is_current_archive = TRUE) AS current_archive_bytes,
         SUM(size_bytes) FILTER (WHERE deleted_at IS NULL AND is_current_archive = FALSE) AS historical_archive_bytes,
         SUM(size_bytes) FILTER (WHERE deleted_at IS NOT NULL) AS trashed_bytes
  FROM public.drive_files WHERE unit_id IS NOT NULL GROUP BY unit_id
) f ON f.unit_id = du.id
LEFT JOIN (
  SELECT unit_id,
         SUM(total_size_bytes) AS active_reserved_bytes,
         SUM(total_size_bytes) FILTER (WHERE reservation_type = 'user_upload') AS user_upload_reserved_bytes,
         SUM(total_size_bytes) FILTER (WHERE reservation_type = 'system_archive') AS system_archive_reserved_bytes
  FROM public.drive_uploads
  WHERE status IN ('initiated', 'completing') AND expires_at > NOW() AND unit_id IS NOT NULL
  GROUP BY unit_id
) up ON up.unit_id = du.id
ORDER BY du.id;

-- Q27: Duplicate unit slug / duplicate location code
SELECT 'dup_drive_unit_slug' AS chk, COUNT(*) FROM (SELECT LOWER(slug) FROM public.drive_units GROUP BY 1 HAVING COUNT(*)>1) a
UNION ALL
SELECT 'dup_bmn_location_code', COUNT(*) FROM (SELECT LOWER(code) FROM public.bmn_locations WHERE code IS NOT NULL GROUP BY 1 HAVING COUNT(*)>1) b;

-- Q28: Folder self-parent hierarchy loop
SELECT COUNT(*) AS self_parent_folders FROM public.drive_folders WHERE parent_id = id AND deleted_at IS NULL;

-- Q29: Revision-Aware Pending Invariants (Schema-Aware 000003-only vs Post-000004)
-- Varian 000003-only:
--   SELECT status, COUNT(*) AS rows, COALESCE(SUM(required_bytes),0) AS total_bytes FROM public.drive_archive_pending GROUP BY status;
-- Varian Post-000004 (jika tabel/kolom 000004 ada di Q03):
SELECT
  (SELECT COUNT(*) FROM (
      SELECT source_module, source_id FROM public.drive_archive_pending
      WHERE status = 'ARCHIVE_PENDING_QUOTA' AND is_latest_source_revision = TRUE
      GROUP BY source_module, source_id HAVING COUNT(*) > 1
  ) d) AS dup_latest_pending_sources,
  (SELECT COUNT(*) FROM public.drive_archive_pending WHERE status = 'ARCHIVE_PENDING_QUOTA' AND owning_office_unit_id IS NULL) AS pending_missing_owning_office,
  (SELECT COUNT(*) FROM public.drive_archive_staging_reservations WHERE status = 'reserved' AND expires_at <= NOW()) AS expired_reserved_staging,
  (SELECT COUNT(*) FROM public.drive_archive_revision_counters c
      WHERE c.last_revision_seq < COALESCE((SELECT MAX(p.source_revision_seq) FROM public.drive_archive_pending p WHERE p.source_module=c.source_module AND p.source_id=c.source_id), 0)
  ) AS counter_lag_anomalies;

-- Q30: Missing Archive Mapping (Pemisahan Policy Arsip Resmi vs DeReporting)
SELECT 'official_archive_missing_office_or_unit' AS check_type, COUNT(*) AS anomalies
FROM public.drive_files
WHERE deleted_at IS NULL AND source_module IN ('cuti','surat_tugas') AND (unit_id IS NULL OR archive_owner_office_id IS NULL)
UNION ALL
SELECT 'dereporting_missing_unit', COUNT(*)
FROM public.drive_files
WHERE deleted_at IS NULL AND source_module = 'dereporting' AND unit_id IS NULL;

-- Q31: Full IAM & Placement Eligibility Check untuk drive_unit_members
SELECT
  COUNT(*) AS total_memberships,
  COUNT(*) FILTER (WHERE v.user_id IS NULL) AS members_orphan_user,
  COUNT(*) FILTER (WHERE v.user_id IS NOT NULL AND (NOT v.user_active OR v.user_deleted)) AS user_inactive_or_deleted,
  COUNT(*) FILTER (WHERE v.user_id IS NOT NULL AND (v.employee_id IS NULL OR NOT v.emp_active OR v.emp_deleted)) AS employee_missing_inactive_or_deleted,
  COUNT(*) FILTER (WHERE m.role NOT IN ('office_admin', 'editor', 'viewer')) AS legacy_disallowed_role,
  COUNT(*) FILTER (WHERE m.role = 'office_admin' AND (
      COALESCE(v.iam_drive_role, '') <> 'admin'
      OR l.id IS NULL OR NOT l.is_active
      OR l.location_type NOT IN ('balai', 'seksi')
      OR l.drive_unit_id IS DISTINCT FROM m.drive_unit_id
  )) AS office_admin_iam_or_placement_mismatch,
  COUNT(*) FILTER (WHERE v.user_id IS NOT NULL AND v.user_active AND NOT v.user_deleted
                     AND v.employee_id IS NOT NULL AND v.emp_active AND NOT v.emp_deleted
                     AND NOT v.has_drive_module) AS missing_drive_module_flag_expected_basic_eligible
FROM public.drive_unit_members m
LEFT JOIN audit_ro_stage7.v_user_employee_link v ON v.user_id = m.user_id
LEFT JOIN public.bmn_locations l ON l.id = v.emp_location_id;
```

---

## 4. Proposal Terpisah Audit Read-Only RustFS Development (`:9002`, `DEC-05`, `REV-10`)

Audit objek RustFS development (`http://127.0.0.1:9002`, bucket aktual sesuai konfigurasi environment dev) **dipisahkan sepenuhnya** dari role SQL `:5435` dan dijalankan hanya setelah persetujuan eksplisit pemilik lingkungan dev:

1. **Dedicated Temporary Sub-User & Real S3 Least-Privilege Policy (`bksda_ro_s3_auditor`):**
   - **ALLOWED:** `s3:ListBucket`, `s3:GetBucketLocation`, `s3:ListBucketMultipartUploads` (serta `s3:ListBucketVersions` jika versioning aktif).
   - **EXPLICITLY DENIED / OMITTED:** `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:DeleteObjectVersion`, `s3:AbortMultipartUpload`, `s3:PutBucketPolicy`, `s3:PutBucketCors`, `s3:PutObjectRetention`, `s3:PutObjectLegalHold`.
   - **Catatan Kritis S3/RustFS IAM:** Pada protokol S3/RustFS, operasi `HeadObject` memerlukan izin `s3:GetObject` (yang sekaligus mengizinkan pengunduhan penuh isi dokumen). Oleh karena itu audit **DILARANG** meminta `s3:GetObject` dan **TIDAK memanggil `HeadObject`**. Seluruh metadata objek (`Key`, `Size`, `LastModified`, `ETag`, `StorageClass`) dikumpulkan murni melalui `ListObjectsV2` (`ContinuationToken`, maks 1000/halaman) dan `ListMultipartUploads`.
2. **Uji Negatif Kredensial Wajib Sebelum Inventarisasi:**
   - Dengan kredensial `bksda_ro_s3_auditor`, uji `GetObject`, `HeadObject`, `PutObject` (di prefix terisolasi non-destruktif jika diperlukan, atau cukup pada endpoint test), dan `DeleteObject`: **seluruhnya wajib ditolak `HTTP 403 AccessDenied`**.
3. **Rekonsiliasi DB vs S3 In-Memory & Evidence Redaction:**
   - Hitung digest `SHA-256` (atau HMAC session-salted) setiap `Key` hasil `ListObjectsV2` di memori proses auditor (tanpa menulis daftar raw key ke disk) lalu bandingkan terhadap hasil `audit_ro_stage7.v_drive_s3_key_hashes.key_sha256` dari `:5435`.
   - Keluaran laporan **hanya** memuat agregat dan kategori prefix tingkat atas (`units/`, `personal/`, `system_archive/`, `dereporting/`, `total_s3_objects`, `total_s3_bytes`, `incomplete_multiparts`, `in_flight_excluded`, `db_only_missing_in_s3`, `s3_only_orphan_candidate`, `size_mismatch`) — **nol raw object key, nol nama dokumen, nol PII**.
4. **False-Positive Handling Saat Aplikasi Dev Aktif Menulis:**
   - Catat `T_start`, terapkan **grace window** `120s` (`LastModified >= T_start - 120s` -> `IN_FLIGHT_EXCLUDED`), kecualikan upload `drive_uploads` berstatus `initiated`/`completing`, dan lakukan **2-pass check** singkat sebelum menandai kandidat `db_only` / `s3_only` sebagai anomali nyata.
5. **Credential Revocation:** Segera setelah laporan selesai, lepas policy, hapus sub-user `bksda_ro_s3_auditor` via Admin API RustFS, dan verifikasi bahwa `ListObjectsV2` dengan kredensial lama ditolak **`HTTP 403 InvalidAccessKeyId`**.

---

## 5. Checklist Redaksi & Syarat Eksekusi

1. Simpan seluruh keluaran ke artefak internal teredaksi di luar repo Git publik dan verifikasi nol NIP/username/nama/email/token/ciphertext/`s3_key` tercetak (**Evidence Hygiene**).
2. Bila `Q03` menunjukkan skema `:5435` masih pre-`000001`/`000002`/`000003`/`000004`, pilih varian query Pre-* di atas dan lewati query tabel khusus (`Q05`–`Q07`, `Q10`, `Q11`, `Q29`) sampai sesi migrasi terpisah disetujui.
3. Tidak ada eksekusi ke `:5435` maupun `:9002` sebelum persetujuan eksplisit pemilik lingkungan development.
