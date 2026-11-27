# Proposal Audit Read-Only Dev DB (`:5435`)

**Status:** `PROPOSAL_ONLY — MENUNGGU PERSETUJUAN EKSPLISIT` (belum ada koneksi, `psql`, `SELECT`, maupun `pg_dump` yang menyentuh port `:5435`).  
**Tanggal:** 2026-11-27

---

## 1. Tujuan Audit Dev DB (`:5435` / `bksda_superapp` Lokal)

Selama Stage 1–7, database development lokal (`127.0.0.1:5435`, container/host `bksda_superapp`) dilindungi isolasi ketat agar seluruh eksperimen E2E berjalan pada `:5445` & `:5446`. Sebelum perintah rekonsiliasi/migrasi (`drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders`, `drive:backfill-archive`) dipromosikan atau skrip backfill dijalankan pada environment nyata, audit read-only terhadap data struktural Dev DB diperlukan untuk mengetahui apakah terdapat anomali data pra-migrasi yang belum tercakup oleh seeder/fixture sintetis:

1. Jumlah dan variasi baris legacy `drive_files` (`source_module` null vs `'cuti'` vs `'surat_tugas'` vs `'dereporting'`), khususnya apakah ada baris arsip resmi lama yang `unit_id`/`archive_owner_office_id`-nya `NULL` atau S3 key-nya belum kanonik.
2. Keberadaan baris legacy `drive_unit_members` dengan peran non-kanonik (`manager` atau role tidak terdaftar di 3-role IAM) serta pengguna nonaktif yang masih memegang keanggotaan atau token aktif (`personal_access_tokens`).
3. Konsistensi struktur `bmn_locations` (kantor/SKW/resort/ruangan) vs `drive_units` & `drive_folders`, termasuk folder dengan `location_id` yatim atau duplikat slug.
4. Baris `st_assignment_letters` / `kpg_employee_leave_requests` berstatus resmi (`approved`/`DISETUJUI`) yang belum memiliki catatan arsip di `drive_files`.
5. Jumlah baris `users` yang memiliki `two_factor_secret` atau `two_factor_recovery_codes` non-null serta validasi kompatibilitas enkripsi terhadap `APP_KEY` yang aktif (hanya memeriksa status dekripsi boolean tanpa pernah mencetak plaintext rahasia).

---

## 2. Mekanisme Safety Guard Wajib Sebelum Eksekusi

1. **Kredensial & Sesi Read-Only Mutlak:**
   - Koneksi menggunakan parameter `default_transaction_read_only = on` / `BEGIN READ ONLY;` pada sesi PostgreSQL, atau user Postgres berhak akses `SELECT` saja (tanpa `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `ALTER`, `DROP`, `CREATE`).
   - Dilarang keras memanggil `php artisan migrate`, `php artisan db:seed`, command mutasi Artisan, atau menulis ke RustFS dev (`:9002`).
2. **Redaksi PII & Rahasia (`Evidence Hygiene`):**
   - Query hanya mengembalikan **agregat (`COUNT`, `GROUP BY`)**, ID numerik/kode lokasi, status boolean, dan pola path non-sensitif (bukan NIP/nama lengkap, email, password hash, isi token, maupun teks `alasan_cuti` pegawai).
   - Output disimpan terpisah pada artefak audit internal dan diverifikasi bebas kredensial sebelum dibagikan.

---

## 3. Daftar Query Read-Only yang Mengajukan Izin

Semua query di bawah akan dibungkus `BEGIN TRANSACTION READ ONLY; ... ROLLBACK;` jika disetujui:

1. **Distribusi `drive_files` & kesiapan arsip resmi:**
   `SELECT COALESCE(source_module, 'user_drive') AS mod, is_locked_archive, (unit_id IS NULL) AS unit_null, (archive_owner_office_id IS NULL) AS owner_office_null, (content_sha256 IS NULL) AS sha_null, COUNT(*) FROM drive_files GROUP BY 1,2,3,4,5 ORDER BY 1,2;`
2. **Anomali key `dereporting` legacy:**
   `SELECT (s3_key LIKE 'units/%/dereporting/%') AS is_canonical, COUNT(*) FROM drive_files WHERE source_module = 'dereporting' OR s3_key LIKE '%dereporting%' GROUP BY 1;`
3. **Kepatuhan IAM 3-Role pada `drive_unit_members` & akun nonaktif:**
   `SELECT m.role, u.is_active, COUNT(*) FROM drive_unit_members m LEFT JOIN users u ON u.id = m.user_id GROUP BY 1,2 ORDER BY 1,2;`
4. **Cakupan Backfill Cuti & Surat Tugas resmi yang belum diarsipkan:**
   - Hitung `kpg_employee_leave_requests` dengan `LOWER(status) IN ('disetujui','approved')` yang memiliki `scan_surat_izin_path`/`scan_surat_path` namun belum ada baris `drive_files` (`source_module='cuti'`).
   - Hitung `st_assignment_letters` dengan `LOWER(status) IN ('approved','published','diterbitkan','completed')` yang memiliki `file_surat_path` namun belum ada baris `drive_files` (`source_module='surat_tugas'`).
5. **Konsistensi Master Lokasi vs Unit & Folder Drive:**
   `SELECT location_type, is_active, (drive_unit_id IS NULL) AS missing_unit, COUNT(*) FROM bmn_locations GROUP BY 1,2,3 ORDER BY 1,2;`

---

## 4. Syarat Eksekusi

Audit `:5435` hanya akan dijalankan setelah pengguna secara eksplisit menyatakan setuju atas daftar query & mode read-only di atas pada sesi lanjutan terpisah.
