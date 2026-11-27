# Proposal Audit Read-Only Dev DB (`:5435`)

**Status:** `PROPOSAL_ONLY — MENUNGGU PERSETUJUAN EKSPLISIT` (`ZERO KONEKSI KE :5435 — BELUM ADA psql, SELECT, MAUPUN pg_dump PADA bksda_superapp DEV`)  
**Tanggal:** 27 November 2026  
**Workstream:** Stage 7 — Workstream 7.6 (`Dev DB Read-Only Audit Proposal & Schema Alignment`)  
**Kebijakan Keras:** Dokumen ini adalah rancangan operasional *read-only* terpisah untuk inspeksi pra-migrasi database development (`127.0.0.1:5435` / `bksda_superapp`). Tidak ada koneksi ke `:5435` ataupun RustFS dev (`:9002`) yang dijalankan pada Stage 7.

---

## 1. Tujuan Audit Pra-Migrasi Dev DB (`:5435` / `bksda_superapp`)

Sebelum perintah migrasi/rekonsiliasi (`artisan migrate`, `drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders`, `drive:backfill-archive`) dipromosikan ke database development (`:5435`) maupun production, dibutuhkan verifikasi struktural *read-only* terhadap kondisi aktual data legacy dan kesiapan skema `2026_11_27_000001` s.d. `2026_11_27_000003`:

1. Inventaris volume tabel inti Drive, IAM, Master Lokasi, Cuti, Surat Tugas, DeReporting, antrean job, dan pending archive.
2. Deteksi anomali `drive_files` historis (arsip `unit_id IS NULL`, `archive_owner_office_id IS NULL`, `content_sha256 IS NULL`, S3 key `dereporting/%` non-kanonik, duplikasi/konflik `is_current_archive`, dan antrean review manual).
3. Validasi kesiapan tabel/kolom Opsi A baru (`drive_uploads.reservation_type`, `drive_uploads.user_id IS NULL`, dan `drive_archive_pending`) pasca migrasi `2026_11_27_000003`.
4. Audit peran `drive_unit_members` (`manager` legacy vs 3-role kanonik `office_admin`/`editor`/`viewer`), konsistensi `bmn_locations` vs `drive_folders`, kebocoran share publik folder, token aktif akun nonaktif, dan kesiapan 2FA.
5. Estimasi cakupan *backfill* dokumen resmi Cuti (`kpg_employee_leave_requests`) & Surat Tugas (`st_assignment_letters`) yang sudah disetujui namun belum terarsip.

---

## 2. Lima Gerbang Persetujuan & Role PostgreSQL Read-Only Least-Privilege (`Column-Level Grants`)

Pembuatan role di PostgreSQL merupakan mutasi DB; karena itu audit dipisahkan ke 5 gerbang persetujuan:
1. **Gerbang 1 — Role Provisioning oleh DBA Dev** (`CREATE ROLE`, `REVOKE`, column-level `GRANT SELECT`).
2. **Gerbang 2 — Privilege Verification** (`pg_roles`, `information_schema.column_privileges`, `PUBLIC` check).
3. **Gerbang 3 — Read-Only Audit Execution** (`Q01`–`Q31` dalam `BEGIN TRANSACTION READ ONLY; ... ROLLBACK;`).
4. **Gerbang 4 — Credential Revocation** (`ALTER ROLE bksda_ro_auditor NOLOGIN`).
5. **Gerbang 5 — Role Cleanup** (`REVOKE`, `DROP OWNED BY`, `DROP ROLE bksda_ro_auditor`).

*(Audit objek RustFS dev `:9002` & dekripsi ciphertext 2FA tidak termasuk di SQL ini.)*

```sql
-- GERBANG 1: Dijalankan satu kali oleh DBA Dev pada bksda_superapp (:5435) bila disetujui
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bksda_ro_auditor') THEN
        CREATE ROLE bksda_ro_auditor LOGIN PASSWORD '<REDACTED_STRONG_SECRET>'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    END IF;
END $$;

ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET default_transaction_read_only = on;
ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET statement_timeout = '10s';
ALTER ROLE bksda_ro_auditor IN DATABASE bksda_superapp SET lock_timeout = '2s';

REVOKE ALL ON DATABASE bksda_superapp FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM bksda_ro_auditor;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM bksda_ro_auditor;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM bksda_ro_auditor;
REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM bksda_ro_auditor;

GRANT CONNECT ON DATABASE bksda_superapp TO bksda_ro_auditor;
GRANT USAGE ON SCHEMA public TO bksda_ro_auditor;

-- Column-level SELECT ONLY: Zero password, remember_token, email, nama, telepon, alasan_cuti, token hash, job payload, failed_jobs exception, audit_logs payload!
GRANT SELECT (id, username, role, access_modules, module_roles, is_active, drive_quota_bytes, two_factor_secret, two_factor_recovery_codes, two_factor_confirmed_at, deleted_at)
    ON users TO bksda_ro_auditor;
GRANT SELECT (id, nip, location_id, is_active, deleted_at)
    ON kpg_employees TO bksda_ro_auditor;
GRANT SELECT (id, employee_id, status, status_pertimbangan_pejabat, scan_surat_izin_path, scan_surat_path, scan_formulir_path, deleted_at)
    ON kpg_employee_leave_requests TO bksda_ro_auditor;
GRANT SELECT (id, status, file_surat_path, deleted_at)
    ON st_assignment_letters TO bksda_ro_auditor;
GRANT SELECT (id, code, parent_id, location_type, drive_unit_id, is_restricted, is_active)
    ON bmn_locations TO bksda_ro_auditor;
GRANT SELECT (id, slug, storage_quota_bytes)
    ON drive_units TO bksda_ro_auditor;
GRANT SELECT (id, drive_unit_id, user_id, role)
    ON drive_unit_members TO bksda_ro_auditor;
GRANT SELECT (id, unit_id, user_id, parent_id, location_id, folder_scope, is_restricted, is_system_managed, deleted_at)
    ON drive_folders TO bksda_ro_auditor;
GRANT SELECT (id, unit_id, user_id, folder_id, s3_key, size_bytes, is_locked_archive, archive_owner_office_id, archive_review_status, content_sha256, source_module, source_id, deleted_at)
    ON drive_files TO bksda_ro_auditor;
GRANT SELECT (id, file_id, folder_id, user_id, unit_id, share_type, expires_at)
    ON drive_shares TO bksda_ro_auditor;
GRANT SELECT (id, user_id, unit_id, folder_id, total_size_bytes, status, expires_at)
    ON drive_uploads TO bksda_ro_auditor;
GRANT SELECT (id, form_id, drive_folder_id, deleted_at)
    ON dr_form_responses TO bksda_ro_auditor;
GRANT SELECT (id, is_global_form, drive_folder_id, deleted_at)
    ON dr_forms TO bksda_ro_auditor;
GRANT SELECT (id, tokenable_type, tokenable_id, expires_at)
    ON personal_access_tokens TO bksda_ro_auditor;
GRANT SELECT (id, queue, attempts, reserved_at, available_at, created_at)
    ON jobs TO bksda_ro_auditor;
GRANT SELECT (id, connection, queue, failed_at)
    ON failed_jobs TO bksda_ro_auditor;
GRANT SELECT (id, status_code, method, created_at)
    ON audit_logs TO bksda_ro_auditor;
GRANT SELECT (id, migration, batch)
    ON migrations TO bksda_ro_auditor;

-- Schema-Aware Conditional Grants (000002..000006 jika sudah termigrasi)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='drive_files' AND column_name='archive_revision') THEN
        EXECUTE 'GRANT SELECT (archive_revision, is_current_archive, superseded_at, superseded_by_file_id) ON drive_files TO bksda_ro_auditor';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='dr_forms' AND column_name='owning_unit_id') THEN
        EXECUTE 'GRANT SELECT (owning_unit_id) ON dr_forms TO bksda_ro_auditor';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='drive_uploads' AND column_name='reservation_type') THEN
        EXECUTE 'GRANT SELECT (reservation_type) ON drive_uploads TO bksda_ro_auditor';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='drive_archive_pending') THEN
        EXECUTE 'GRANT SELECT (id, source_module, source_id, source_revision_seq, is_latest_source_revision, unit_id, owning_office_unit_id, required_bytes, status, attempts, expected_source_sha256, created_at, updated_at) ON drive_archive_pending TO bksda_ro_auditor';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='dr_security_outbox') THEN
        EXECUTE 'GRANT SELECT (id, event_type, delivered_at, created_at) ON dr_security_outbox TO bksda_ro_auditor';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='dr_recovery_interlocks') THEN
        EXECUTE 'GRANT SELECT (id, status, recovery_epoch, updated_at) ON dr_recovery_interlocks TO bksda_ro_auditor';
    END IF;
END $$;

-- GERBANG 2: Bukti Hak Efektif & Isolasi PUBLIC
SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolbypassrls, rolconfig
FROM pg_roles WHERE rolname = 'bksda_ro_auditor';

SELECT table_name, STRING_AGG(column_name, ', ' ORDER BY column_name) AS granted_cols
FROM information_schema.column_privileges WHERE grantee = 'bksda_ro_auditor'
GROUP BY table_name ORDER BY table_name;

SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE grantee IN ('bksda_ro_auditor', 'PUBLIC') AND table_schema = 'public';

-- GERBANG 4 & 5: Revocation & Cleanup Pasca-Audit
ALTER ROLE bksda_ro_auditor NOLOGIN;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM bksda_ro_auditor;
REVOKE ALL ON SCHEMA public FROM bksda_ro_auditor;
REVOKE ALL ON DATABASE bksda_superapp FROM bksda_ro_auditor;
DROP OWNED BY bksda_ro_auditor;
DROP ROLE IF EXISTS bksda_ro_auditor;
```

> **Catatan PII `users.username` & `kpg_employees.nip`:** Kedua kolom hanya dipakai untuk `JOIN` internal SQL (`LOWER(TRIM(e.nip)) = LOWER(TRIM(u.username))`) — nol query `Q01`–`Q31` boleh menampilkan `username`, `nip`, maupun isi `two_factor_*` mentah (atau DBA dapat membungkus lewat *restricted aggregate view*).

> [!CAUTION]
> - Seluruh sesi audit membungkus query dengan `BEGIN TRANSACTION READ ONLY; ... ROLLBACK;`.
> - Dilarang menjalankan `pg_dump`, `artisan migrate`, `db:seed`, `UPDATE`/`DELETE`, ataupun menyentuh RustFS `:9002`.

---

## 3. Daftar Lengkap 31 Query Read-Only Schema-Aware (`Q01`–`Q31`, Zero-PII Agregat)

Seluruh query di bawah **hanya mengembalikan hitungan agregat, boolean, kode lokasi kanonik, dan timestamp agregat** (nol NIP, nol nama, nol email, nol token, nol `source_id` mentah, nol `satuan_kerja` bebas-teks, nol `alasan_cuti`). Jalankan `Q03` terlebih dahulu sebelum memilih varian post-`000002`/`000003`/`000004`–`000006`.

### A. Inventaris Tabel & Kesehatan Skema (`Q01`–`Q03`)

1. **`Q01` — Inventaris migrasi Stage 3B–7 & volume tabel inti:**
```sql
SELECT migration, batch FROM migrations WHERE migration LIKE '2026_11_%' ORDER BY batch, migration;
```
2. **`Q02` — Ringkasan kardinalitas baris inti (agregat cepat):**
```sql
SELECT 'users' AS tbl, COUNT(*) AS rows FROM users
UNION ALL SELECT 'kpg_employees', COUNT(*) FROM kpg_employees
UNION ALL SELECT 'bmn_locations', COUNT(*) FROM bmn_locations
UNION ALL SELECT 'drive_units', COUNT(*) FROM drive_units
UNION ALL SELECT 'drive_folders', COUNT(*) FROM drive_folders
UNION ALL SELECT 'drive_files', COUNT(*) FROM drive_files
UNION ALL SELECT 'drive_uploads', COUNT(*) FROM drive_uploads
UNION ALL SELECT 'drive_shares', COUNT(*) FROM drive_shares
UNION ALL SELECT 'dr_forms', COUNT(*) FROM dr_forms
UNION ALL SELECT 'dr_form_responses', COUNT(*) FROM dr_form_responses
UNION ALL SELECT 'kpg_employee_leave_requests', COUNT(*) FROM kpg_employee_leave_requests
UNION ALL SELECT 'st_assignment_letters', COUNT(*) FROM st_assignment_letters;
```
3. **`Q03` — Pengecekan keberadaan kolom/tabel baru (`2026_11_27_000001`..`000003`):**
```sql
SELECT table_name, column_name, is_nullable, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'drive_files' AND column_name IN ('is_locked_archive','archive_owner_office_id','archive_review_status','content_sha256','archive_revision','is_current_archive','superseded_at','superseded_by_file_id'))
    OR (table_name = 'drive_uploads' AND column_name IN ('user_id','reservation_type','unit_id','folder_id','staging_s3_key','status'))
    OR (table_name = 'drive_archive_pending' AND column_name IN ('source_module','source_id','unit_id','required_bytes','status','attempts'))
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
FROM drive_files
GROUP BY 1,2,3,4,5,6
ORDER BY 1,2,6;
```
5. **`Q05` — Status review arsip resmi & anomali revisi/current (`cuti` & `surat_tugas`):** *(jalankan pasca `000002`, atau cek `Q03` lebih dulu)*
```sql
SELECT source_module,
       COUNT(*) FILTER (WHERE is_current_archive = TRUE) AS current_count,
       COUNT(*) FILTER (WHERE is_current_archive = FALSE) AS historical_count,
       COUNT(DISTINCT source_id) FILTER (WHERE is_current_archive = TRUE) AS distinct_current_sources
FROM drive_files
WHERE source_module IN ('cuti', 'surat_tugas')
GROUP BY source_module;
```
6. **`Q06` — Deteksi anomali `is_current_archive` & versioning pasca-`000002` (Zero Raw `source_id`):**
```sql
SELECT
  COALESCE(source_module, 'user_drive') AS mod,
  COUNT(*) FILTER (WHERE is_current_archive = TRUE AND source_module IS NOT NULL AND source_id IS NOT NULL) AS current_rows,
  (SELECT COUNT(*) FROM (
      SELECT source_module, source_id FROM drive_files
      WHERE source_module IS NOT NULL AND source_id IS NOT NULL AND is_current_archive = TRUE AND deleted_at IS NULL
      GROUP BY source_module, source_id HAVING COUNT(*) > 1
  ) dup) AS duplicate_current_sources,
  (SELECT COUNT(*) FROM (
      SELECT source_module, source_id FROM drive_files
      WHERE source_module IN ('cuti','surat_tugas') AND source_id IS NOT NULL AND deleted_at IS NULL
      GROUP BY source_module, source_id HAVING COUNT(*) FILTER (WHERE is_current_archive = TRUE) = 0
  ) miss) AS missing_current_sources,
  COUNT(*) FILTER (WHERE is_current_archive = FALSE AND COALESCE(source_module,'') NOT IN ('cuti','surat_tugas')) AS invalid_historical_module_rows,
  COUNT(*) FILTER (WHERE source_module IN ('cuti','surat_tugas') AND COALESCE(archive_revision,0) < 1) AS invalid_revision_rows
FROM drive_files
GROUP BY 1 ORDER BY 1;
```
7. **`Q07` — Deteksi arsip dengan `archive_review_status` (`MANUAL_REVIEW_REQUIRED`, dsb.):**
```sql
SELECT COALESCE(source_module, 'user_drive') AS mod, COALESCE(archive_review_status, 'NONE') AS review_status, COUNT(*)
FROM drive_files
GROUP BY 1, 2
ORDER BY 1, 2;
```
8. **`Q08` — Kesesuaian prefix S3 `units/{slug}/dereporting/%` terhadap `drive_units.slug` & `dr_forms.owning_unit_id`:**
```sql
SELECT
  (df.unit_id IS NULL) AS unit_null,
  (df.s3_key LIKE 'units/' || COALESCE(du.slug, '__MISSING__') || '/dereporting/%') AS matches_unit_slug_prefix,
  (drf.owning_unit_id IS NOT NULL AND df.unit_id IS DISTINCT FROM drf.owning_unit_id) AS mismatches_form_owning_unit,
  COUNT(*) AS total
FROM drive_files df
LEFT JOIN drive_units du ON du.id = df.unit_id
LEFT JOIN drive_folders fld ON fld.id = df.folder_id
LEFT JOIN dr_forms drf ON drf.drive_folder_id = COALESCE(fld.parent_id, fld.id)
WHERE df.deleted_at IS NULL AND (df.source_module = 'dereporting' OR df.s3_key LIKE '%dereporting%')
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
```
9. **`Q09` — Audit `drive_uploads` (reservasi aktif, kedaluwarsa, & kepatuhan Opsi A `reservation_type`/`user_id`):**
```sql
SELECT reservation_type,
       status,
       (user_id IS NULL) AS is_system_owned,
       (expires_at <= NOW()) AS is_expired,
       COUNT(*) AS rows,
       COALESCE(SUM(total_size_bytes), 0) AS total_reserved_bytes
FROM drive_uploads
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
```
10. **`Q10` — Validasi seluruh enum `reservation_type` & invariant NULL/non-NULL pasca-`000003` (wajib 0):**
```sql
SELECT
  COUNT(*) FILTER (WHERE reservation_type IS NULL OR reservation_type NOT IN ('user_upload', 'system_archive')) AS invalid_reservation_type,
  COUNT(*) FILTER (WHERE user_id IS NULL AND COALESCE(reservation_type, '') <> 'system_archive') AS invalid_null_user_upload,
  COUNT(*) FILTER (WHERE reservation_type = 'system_archive' AND user_id IS NOT NULL) AS invalid_nonnull_system_archive,
  COUNT(*) FILTER (WHERE reservation_type = 'user_upload' AND user_id IS NULL) AS invalid_user_upload_missing_owner
FROM drive_uploads;
```
11. **`Q11` — Agregat bebas-PII tabel `drive_archive_pending` (status, modul, retry, & kebutuhan kuota per kantor asal):**
```sql
SELECT source_module,
       status,
       unit_id,
       (attempts >= 5) AS high_retry_bucket,
       COUNT(*) AS pending_items,
       COALESCE(SUM(required_bytes), 0) AS total_required_bytes,
       MIN(created_at) AS oldest_pending_at,
       MAX(updated_at) AS latest_attempt_at
FROM drive_archive_pending
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
```

### C. Single Source of Truth IAM, 3-Role Compliance, Token & 2FA (`Q12`–`Q16`)

12. **`Q12` — Distribusi peran `drive_unit_members` & deteksi peran legacy (`manager`):**
```sql
SELECT m.role AS unit_member_role, u.is_active AS user_active, COUNT(*) AS members
FROM drive_unit_members m
LEFT JOIN users u ON u.id = m.user_id
GROUP BY 1, 2
ORDER BY 1, 2;
```
13. **`Q13` — Verifikasi SSoT `office_admin` (exact IAM grant, active employee/user/office `balai`/`seksi`, & keunikan 1 admin):**
```sql
WITH admin_check AS (
  SELECT m.id AS member_id, m.drive_unit_id,
    u.is_active AS user_active, (u.module_roles->>'drive') AS iam_drive_role,
    e.is_active AS emp_active, l.is_active AS loc_active, l.location_type AS emp_loc_type,
    (l.drive_unit_id = m.drive_unit_id) AS unit_matches_location,
    COUNT(*) OVER (PARTITION BY m.user_id) AS memberships_per_user,
    COUNT(*) OVER (PARTITION BY m.drive_unit_id) AS admins_per_unit
  FROM drive_unit_members m
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN kpg_employees e ON LOWER(TRIM(e.nip)) = LOWER(TRIM(u.username)) AND e.deleted_at IS NULL
  LEFT JOIN bmn_locations l ON l.id = e.location_id
  WHERE m.role = 'office_admin'
)
SELECT COALESCE(iam_drive_role, '(null)') AS iam_drive_role, COALESCE(emp_loc_type, '(null)') AS emp_loc_type,
  user_active, emp_active, loc_active, unit_matches_location,
  (COALESCE(emp_loc_type,'') IN ('balai','seksi') AND COALESCE(loc_active,FALSE)) AS eligible_office,
  (admins_per_unit = 1) AS single_admin_for_unit, COUNT(*) AS rows_count
FROM admin_check
GROUP BY 1,2,3,4,5,6,7,8 ORDER BY 1,2;
```
14. **`Q14` — Matriks role global & `module_roles` pengguna (`access_modules` JSON exact match):**
```sql
SELECT role AS global_role,
       is_active,
       (module_roles IS NULL OR module_roles::text IN ('{}', '[]', 'null')) AS empty_module_roles,
       (access_modules IS NOT NULL AND jsonb_typeof(access_modules::jsonb) = 'array' AND (access_modules::jsonb ? 'drive')) AS has_drive_flag,
       COUNT(*) AS users_count
FROM users
WHERE deleted_at IS NULL
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
```
15. **`Q15` — Kesehatan kolom 2FA (`users`) tanpa menyentuh ciphertext maupun plaintext:**
```sql
SELECT is_active,
       (two_factor_secret IS NOT NULL AND TRIM(two_factor_secret) <> '') AS has_2fa_secret,
       (two_factor_recovery_codes IS NOT NULL AND TRIM(two_factor_recovery_codes) <> '') AS has_recovery_codes,
       (two_factor_confirmed_at IS NOT NULL) AS confirmed,
       COUNT(*) AS users_count
FROM users
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
```
16. **`Q16` — Token aktif (`personal_access_tokens`) milik user/pegawai nonaktif atau tanpa expiry (single-backslash PG):**
```sql
SELECT u.is_active AS user_active,
       (e.id IS NULL) AS missing_employee,
       COALESCE(e.is_active, FALSE) AS emp_active,
       (pat.expires_at IS NULL) AS no_token_expiry,
       (pat.expires_at IS NOT NULL AND pat.expires_at <= NOW()) AS token_expired,
       COUNT(pat.id) AS tokens_count
FROM personal_access_tokens pat
JOIN users u ON pat.tokenable_type = 'App\Models\User' AND pat.tokenable_id = u.id
LEFT JOIN kpg_employees e ON LOWER(TRIM(e.nip)) = LOWER(TRIM(u.username)) AND e.deleted_at IS NULL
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
FROM bmn_locations
GROUP BY 1, 2, 3, 4, 5, 6
ORDER BY 1, 2, 3;
```
18. **`Q18` — Sinkronisasi unik `bmn_locations` aktif terhadap `drive_folders` (duplicate/missing/wrong unit/parent):**
```sql
SELECT l.location_type,
  COUNT(DISTINCT l.id) AS active_locations,
  COUNT(DISTINCT df.location_id) FILTER (WHERE df.deleted_at IS NULL) AS distinct_mapped_locations,
  (SELECT COUNT(*) FROM (SELECT location_id FROM drive_folders WHERE location_id IS NOT NULL AND deleted_at IS NULL GROUP BY location_id HAVING COUNT(*) > 1) d) AS duplicate_location_folders,
  COUNT(*) FILTER (WHERE df.id IS NULL) AS missing_folder_mappings,
  COUNT(*) FILTER (WHERE df.id IS NOT NULL AND df.unit_id IS DISTINCT FROM l.drive_unit_id) AS wrong_unit_mappings,
  COUNT(*) FILTER (WHERE df.id IS NOT NULL AND l.parent_id IS NOT NULL AND (pf.id IS NULL OR pf.location_id IS DISTINCT FROM l.parent_id)) AS wrong_parent_mappings
FROM bmn_locations l
LEFT JOIN drive_folders df ON df.location_id = l.id AND df.deleted_at IS NULL
LEFT JOIN drive_folders pf ON pf.id = df.parent_id AND pf.deleted_at IS NULL
WHERE l.is_active = TRUE
GROUP BY l.location_type ORDER BY l.location_type;
```
19. **`Q19` — Kepatuhan sharing `FILE`-only (`drive_shares` aktual tanpa `revoked_at`):**
```sql
SELECT share_type,
       (folder_id IS NOT NULL) AS is_folder_share,
       (file_id IS NOT NULL) AS is_file_share,
       (expires_at IS NOT NULL AND expires_at <= NOW()) AS is_expired,
       (expires_at IS NULL OR expires_at > NOW()) AS is_currently_valid,
       COUNT(*) AS shares_count
FROM drive_shares
GROUP BY 1, 2, 3, 4, 5
ORDER BY 1, 2, 3, 4;
```
20. **`Q20` — Kesiapan penempatan `kpg_employees.location_id` (Zero-PII kode kanonik, tanpa `satuan_kerja` free-text):**
```sql
SELECT e.is_active AS emp_active,
       (e.location_id IS NULL) AS missing_location_id,
       COALESCE(l.location_type, '(unmapped)') AS loc_type,
       COALESCE(l.code, '(no_code)') AS canonical_loc_code,
       COUNT(*) AS employees_count
FROM kpg_employees e
LEFT JOIN bmn_locations l ON l.id = e.location_id
WHERE e.deleted_at IS NULL
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;
```
21. **`Q21` — Cakupan Backfill Cuti resmi (`scan_surat_izin_path ?: scan_surat_path`, memisahkan `scan_formulir_path` non-scope):**
```sql
WITH elig_cuti AS (
  SELECT lr.id,
         (NULLIF(TRIM(COALESCE(lr.scan_surat_izin_path, lr.scan_surat_path, '')), '') IS NOT NULL) AS has_archive_scan,
         (NULLIF(TRIM(COALESCE(lr.scan_formulir_path, '')), '') IS NOT NULL
          AND NULLIF(TRIM(COALESCE(lr.scan_surat_izin_path, lr.scan_surat_path, '')), '') IS NULL) AS has_formulir_only_non_scope
  FROM kpg_employee_leave_requests lr
  WHERE lr.deleted_at IS NULL
    AND UPPER(COALESCE(lr.status, '')) IN ('DISETUJUI', 'APPROVED')
)
SELECT has_archive_scan, has_formulir_only_non_scope,
  COUNT(*) FILTER (WHERE df_cur.id IS NOT NULL) AS with_current_archive,
  COUNT(*) FILTER (WHERE df_hist.id IS NOT NULL) AS with_historical_only_outdated,
  COUNT(*) FILTER (WHERE df_cur.id IS NULL AND df_hist.id IS NULL) AS missing_archive,
  COUNT(*) AS total_approved_cuti
FROM elig_cuti ec
LEFT JOIN LATERAL (SELECT id FROM drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.id::text AND df.deleted_at IS NULL AND df.is_current_archive=TRUE LIMIT 1) df_cur ON TRUE
LEFT JOIN LATERAL (SELECT id FROM drive_files df WHERE df.source_module='cuti' AND df.source_id=ec.id::text AND df.deleted_at IS NULL AND df.is_current_archive=FALSE LIMIT 1) df_hist ON TRUE
GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```
22. **`Q22` — Cakupan Backfill Surat Tugas resmi (`AssignmentLetter::OFFICIAL_STATUSES`):**
```sql
SELECT
  (LOWER(COALESCE(st.status,'')) IN ('approved','completed','published','diterbitkan')) AS is_official_status,
  LOWER(COALESCE(st.status,'(null)')) AS st_status,
  COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(st.file_surat_path,'')),'') IS NOT NULL) AS with_file_surat,
  COUNT(*) FILTER (WHERE df_cur.id IS NOT NULL) AS current_archive,
  COUNT(*) FILTER (WHERE df_cur.id IS NULL AND df_hist.id IS NOT NULL) AS historical_or_outdated_only,
  COUNT(*) FILTER (WHERE NULLIF(TRIM(COALESCE(st.file_surat_path,'')),'') IS NOT NULL AND df_cur.id IS NULL AND df_hist.id IS NULL) AS missing_archive
FROM st_assignment_letters st
LEFT JOIN LATERAL (SELECT id FROM drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.id::text AND df.deleted_at IS NULL AND df.is_current_archive=TRUE LIMIT 1) df_cur ON TRUE
LEFT JOIN LATERAL (SELECT id FROM drive_files df WHERE df.source_module='surat_tugas' AND df.source_id=st.id::text AND df.deleted_at IS NULL AND df.is_current_archive=FALSE LIMIT 1) df_hist ON TRUE
WHERE st.deleted_at IS NULL
GROUP BY 1, 2 ORDER BY 1 DESC, 2;
```
23. **`Q23` — Kesiapan DeReporting scope (`dr_forms`), backlog antrean (`jobs`/`failed_jobs`), & ringkasan `audit_logs`:**
```sql
SELECT 'dr_forms_missing_owner_nonglobal' AS metric, COUNT(*) AS val
FROM dr_forms WHERE deleted_at IS NULL AND is_global_form = FALSE AND owning_unit_id IS NULL
UNION ALL
SELECT 'dr_responses_missing_folder', COUNT(*)
FROM dr_form_responses WHERE deleted_at IS NULL AND drive_folder_id IS NULL
UNION ALL
SELECT 'queue_pending_jobs', COUNT(*) FROM jobs
UNION ALL
SELECT 'queue_failed_jobs', COUNT(*) FROM failed_jobs
UNION ALL
SELECT 'audit_logs_total', COUNT(*) FROM audit_logs;
```
24. **`Q24`–`Q31` — Query Tambahan Identitas DB, Orphan FK, Kuota, Duplikat, Self-Parent, Pending, Mapping Kantor, & Inactive Unit Members:**
```sql
-- Q24: Actual DB identity & effective runtime role
SELECT current_database() AS db_name, current_user AS active_role, session_user,
       current_setting('transaction_read_only') AS tx_ro,
       current_setting('standard_conforming_strings') AS scs;

-- Q25: DB Orphan Foreign References pada Drive
SELECT
  (SELECT COUNT(*) FROM drive_files df LEFT JOIN drive_units du ON du.id=df.unit_id WHERE df.unit_id IS NOT NULL AND du.id IS NULL) AS files_orphan_unit,
  (SELECT COUNT(*) FROM drive_files df LEFT JOIN drive_folders fld ON fld.id=df.folder_id WHERE df.folder_id IS NOT NULL AND fld.id IS NULL) AS files_orphan_folder,
  (SELECT COUNT(*) FROM drive_folders fld LEFT JOIN drive_units du ON du.id=fld.unit_id WHERE fld.unit_id IS NOT NULL AND du.id IS NULL) AS folders_orphan_unit,
  (SELECT COUNT(*) FROM drive_folders fld LEFT JOIN drive_folders p ON p.id=fld.parent_id WHERE fld.parent_id IS NOT NULL AND p.id IS NULL) AS folders_orphan_parent,
  (SELECT COUNT(*) FROM drive_unit_members m LEFT JOIN users u ON u.id=m.user_id WHERE u.id IS NULL) AS members_orphan_user,
  (SELECT COUNT(*) FROM drive_shares s LEFT JOIN drive_files df ON df.id=s.file_id WHERE s.file_id IS NOT NULL AND df.id IS NULL) AS shares_orphan_file;

-- Q26: Quota Reconciliation & Used vs Reserved Bytes per Unit (Aggregate Only)
SELECT du.id AS unit_id, du.slug, du.storage_quota_bytes,
       COALESCE(f.used_bytes, 0) AS active_used_bytes,
       COALESCE(up.reserved_bytes, 0) AS active_reserved_bytes,
       (COALESCE(f.used_bytes, 0) + COALESCE(up.reserved_bytes, 0) > du.storage_quota_bytes) AS over_quota
FROM drive_units du
LEFT JOIN (SELECT unit_id, SUM(size_bytes) AS used_bytes FROM drive_files WHERE deleted_at IS NULL AND unit_id IS NOT NULL GROUP BY unit_id) f ON f.unit_id = du.id
LEFT JOIN (SELECT unit_id, SUM(total_size_bytes) AS reserved_bytes FROM drive_uploads WHERE status='initiated' AND expires_at > NOW() AND unit_id IS NOT NULL GROUP BY unit_id) up ON up.unit_id = du.id
ORDER BY du.id;

-- Q27: Duplicate unit slug / duplicate location code
SELECT 'dup_drive_unit_slug' AS chk, COUNT(*) FROM (SELECT LOWER(slug) FROM drive_units GROUP BY 1 HAVING COUNT(*)>1) a
UNION ALL
SELECT 'dup_bmn_location_code', COUNT(*) FROM (SELECT LOWER(code) FROM bmn_locations WHERE code IS NOT NULL GROUP BY 1 HAVING COUNT(*)>1) b;

-- Q28: Folder self-parent hierarchy loop
SELECT COUNT(*) AS self_parent_folders FROM drive_folders WHERE parent_id = id AND deleted_at IS NULL;

-- Q29: Pending vs Archive cross-check (jika drive_archive_pending sudah ada via Q03)
-- SELECT status, COUNT(*), COALESCE(SUM(required_bytes),0) FROM drive_archive_pending GROUP BY status;

-- Q30: Missing Source Archive Mapping (unit/archive_owner_office_id NULL pada arsip resmi)
SELECT source_module, COUNT(*) AS missing_office_mapping
FROM drive_files
WHERE deleted_at IS NULL AND source_module IN ('cuti','surat_tugas','dereporting')
  AND (unit_id IS NULL OR archive_owner_office_id IS NULL)
GROUP BY source_module;

-- Q31: Inactive/Soft-deleted users yang masih memiliki drive_unit_members aktif
SELECT COUNT(*) AS inactive_or_deleted_unit_members
FROM drive_unit_members m JOIN users u ON u.id = m.user_id
WHERE u.is_active = FALSE OR u.deleted_at IS NOT NULL;
```

---

## 4. Checklist Redaksi & Syarat Eksekusi

1. Simpan seluruh keluaran query ke artefak internal di luar repo Git publik, periksa bahwa nol NIP/nama/email/token/ciphertext tercetak (**Evidence Hygiene**).
2. Bila `Q03` menunjukkan tabel `drive_archive_pending` atau kolom `reservation_type`/`archive_revision` belum ada pada `:5435` (karena `:5435` memang belum dimigrasi Stage 7), lewati `Q05`–`Q07` dan `Q09`–`Q11` sampai sesi persetujuan migrasi terpisah disahkan.
3. Proposal ini hanya menjadi panduan eksekusi apabila pengguna secara eksplisit menyetujui audit `:5435` pada sesi lanjutan setelah Stage 7.
