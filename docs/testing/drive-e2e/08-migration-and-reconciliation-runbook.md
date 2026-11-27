# SOP Migrasi Aman & Rekonsiliasi Organisasi (`08-migration-and-reconciliation-runbook`)

**Tanggal:** 26 November 2026  
**Berlaku Mulai:** Stage 6 (`Workstream 6E`)  
**Komponen Kode:** [MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php) · [MigrateDeReportingLegacyKeysCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDeReportingLegacyKeysCommand.php) · [ReconcileOrgFoldersCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/ReconcileOrgFoldersCommand.php) · [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)

---

## 1. Guard Keamanan Global Seluruh Perintah Migrasi Stage 6

Seluruh 3 perintah di bawah ini menegakkan guard fail-closed berikut:
1. **DR Recovery Gate Block:** Seluruh perintah migrasi dan rekonsiliasi otomatis **ditolak** apabila `DrRecoveryGate` dalam kondisi terkunci.
2. **Production Confirmation Guard (`--confirm-production`):** Ketika `APP_ENV=production`, eksekusi `--apply` atau `--rollback` wajib menyertakan flag eksplisit `--confirm-production`.
3. **Never-Touch *Drive Saya*:** Tidak ada operasi migrasi yang membaca, memindahkan, atau menghapus berkas/folder pribadi (`unit_id IS NULL`) milik pegawai aktif.
4. **Manifest Atomik & Idempoten:** Setiap `--apply` menghasilkan manifest JSON (`.tmp -> rename`), mendukung `--dry-run` tanpa mutasi, dan aman dijalankan ulang berkali-kali (*idempotent re-run* menghasilkan nol perubahan pada eksekusi ke-2).

> [!WARNING]
> **Database Development (`:5435`):** Jangan menjalankan perintah migrasi apa pun terhadap `:5435` tanpa persetujuan eksplisit pemilik lingkungan development. Pada Stage 6 seluruh verifikasi dieksekusi murni terhadap PostgreSQL E2E `:5445` dan RustFS E2E `:9012`.

---

## 2. `drive:migrate-stage3b` — Pembersihan Legacy `manager` & `office_admin` Tanpa IAM Grant

### Tujuan & Kebijakan Final
Menegakkan model 3 role (`Super Admin`, `Admin Kantor`, `User`) tanpa warisan role `manager` ataupun `office_admin` yatim:
- **Legacy `manager` pada unit penempatan aktif pegawai** (`DriveAccess::hasActiveStandardPlacementInUnit()`): **Dihapus bersih** tanpa konversi menjadi baris `viewer`/`editor` redudan karena pegawai aktif sudah menerima akses dasar *Drive Bersama* secara otomatis dari Master Lokasi.
- **Legacy `manager` lintas unit DENGAN bukti akses sah:** Hanya dikonversi menjadi `viewer`/`editor` apabila tercantum eksplisit dalam `--keep-access-map`.
- **Legacy `manager` lintas unit TANPA bukti akses sah:** Baris dihapus bersih dari `drive_unit_members` agar tidak membangkitkan hak akses ilegal, dan dicatat ke daftar audit `MANUAL_REVIEW_REQUIRED`.
- **Legacy `office_admin` Tanpa Grant IAM Sah:** Setiap baris `drive_unit_members.role = 'office_admin'` yang tidak memiliki grant `module_roles['drive'] === 'admin'` + penempatan kantor induk aktif pada `EmployeeAccessController`/IAM dibersihkan.

### Langkah Eksekusi
```bash
# 1. Dry-run dulu + inspeksi temuan MANUAL_REVIEW_REQUIRED
php artisan drive:migrate-stage3b --dry-run

# 2. (Opsional) Jika ada pengecualian akses sah lintas unit berbasis bukti terdokumentasi:
php artisan drive:migrate-stage3b --dry-run --keep-access-map=/path/keep-access-map.json

# 3. Apply atomik (tambah --confirm-production di production)
php artisan drive:migrate-stage3b --apply [--keep-access-map=...] [--office-admin-map=...]

# 4. Rollback jika diperlukan (tidak pernah menghidupkan kembali privilege legacy)
php artisan drive:migrate-stage3b --rollback=/path/manifest-stage3b.json
```

---

## 3. `drive:migrate-dereporting-keys` — Kanonisasi Key S3 Legacy DeReporting

### Tujuan & Mekanisme
Memindahkan objek lampiran/ringkasan DeReporting dari prefix legacy `units/balai-samarinda/dereporting/...` (ketika form sebenarnya dimiliki oleh unit lain, misalnya `skw-1-berau` atau `skw-2-tenggarong`) ke path kanonik `units/{owningUnitSlug}/dereporting/{formSlug}/...`:
1. Menyalin objek dari key lama ke key kanonik pada disk `drive`.
2. Memverifikasi kesesuaian ukuran & **hash SHA-256** sebelum melakukan mutasi baris `drive_files.s3_key`.
3. Memperbarui `drive_files` dan menghapus key sumber lama **hanya setelah SHA-256 dan DB commit terkonfirmasi**.
4. Menyimpan mapping lengkap di manifest untuk mendukung `--rollback`.

### Langkah Eksekusi
```bash
php artisan drive:migrate-dereporting-keys --dry-run
php artisan drive:migrate-dereporting-keys --apply [--manifest=/path/derep-manifest.json]
php artisan drive:migrate-dereporting-keys --rollback=/path/derep-manifest.json
```

---

## 4. `drive:reconcile-org-folders` — Sinkronisasi 26 Master Lokasi vs `drive_units` & `drive_folders`

### Tujuan & Prinsip Non-Destructive
Memastikan keselarasan penuh struktur `Master Lokasi` (`bmn_locations`: 4 kantor, 14 resort, 8 ruangan Balai) terhadap `drive_units` dan `drive_folders`:
- Membuat folder organisasi yang hilang pada lokasi aktif serta menyelaraskan metadata penaut (`name`, `folder_scope`, `unit_id`, `is_restricted`) secara idempoten.
- Mendeteksi folder `ruangan` / `resor` yatim (`location_id = null`) dan duplikasi folder untuk dimasukkan ke laporan **`manual_review_required` tanpa menghapus data/berkas secara otomatis**.

### Langkah Eksekusi
```bash
# 1. Audit read-only bebas mutasi DB (tetap membuka koneksi SELECT read-only kecuali diblokir TargetEnvironmentGuard pada :5435)
php artisan drive:reconcile-org-folders --dry-run

# 2. Apply sinkronisasi non-destruktif
php artisan drive:reconcile-org-folders --apply [--manifest=/path/org-reconcile.json]
```
*(Untuk database development `:5435`, akses via perintah di atas kini diblokir permanen oleh `TargetEnvironmentGuard`; audit development harus memakai mekanisme read-only terpisah sesuai [stage7-dev-db-readonly-audit-proposal.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage7-dev-db-readonly-audit-proposal.md).)*

---

## 5. Pengamanan Pra-Koneksi Stage 7 (`TargetEnvironmentGuard`) & Resumable Checkpoint

Seluruh 5 perintah administrasi dan migrasi (`drive:dr-reconcile`, `drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders`, dan `drive:backfill-archive`) dilindungi oleh [TargetEnvironmentGuard.php](file:///e:/bksda-superapp/backend/app/Support/Security/TargetEnvironmentGuard.php) sebelum membuka koneksi DB:

- **Blokir Permanen Port `:5435` & Anti-Spoofing `APP_ENV=production`:** Menolak port development `:5435` dan menolak `APP_ENV=production` yang menunjuk host lokal/dev/E2E (`127.0.0.1`, `localhost`, `:5445`, `:5446`), storage non-production (`:9002`, `:9012`, `:9022`, bucket mengandung `e2e`/`dev`), maupun konfigurasi yang masih memiliki `E2E_PROFILE`.
- **Validasi Multi-Faktor Production & `--plan-checksum`:** Untuk target production sah, wajib menyertakan `--target-env`, `--target-host`, `--target-port`, `--target-db`, `--confirm-target=<env>:<host>:<port>:<db>`, serta `--plan-checksum=<sha256>` dari keluaran `--dry-run` sebelum `--apply`.
- **`drive:migrate-dereporting-keys` Checkpoint:** Mendukung `--checkpoint=/path/checkpoint.json` untuk progres resumable serta memverifikasi penghapusan objek S3 lama hanya dilakukan setelah DB commit sukses.

---

## 6. Official Archive Versioning (`2026_11_27_000002_add_official_archive_versioning_to_drive_files`)

Migrasi aditif Stage 7 ([2026_11_27_000002_add_official_archive_versioning_to_drive_files.php](file:///e:/bksda-superapp/backend/database/migrations/2026_11_27_000002_add_official_archive_versioning_to_drive_files.php)) menyediakan retensi historis khusus arsip resmi sistem (`cuti` dan `surat_tugas`):

- **Skema & Invariant DB:** Menambahkan kolom `archive_revision`, `is_current_archive`, `superseded_at`, `superseded_by_file_id`, dan `replacement_reason`; menjaga keutuhan ID, key S3, SHA-256, & lock arsip eksisting; menegakkan partial unique index `drive_files_source_current_unique` (`<= 1` current archive per `(source_module, source_id)`), unique `(source_module, source_id, archive_revision)`, serta constraint PG `CHECK` / trigger SQLite yang melarang `is_current_archive = false` di luar modul `cuti`/`surat_tugas` (melindungi keunikan non-versioned seperti `dereporting`).
- **Rollback Fail-Closed (`down()`):** Diblokir dengan `RuntimeException` selama masih terdapat baris historis (`is_current_archive = false` atau `archive_revision > 1`).
- **Alur Revisi `ArchiveOfficialDocument`:** Menggunakan canonical advisory lock PG + operation manifest lokal + key S3 non-overwrite (`_revN_`) + verifikasi byte/SHA-256 pasca-tulis + transaksi atomik penandaan revisi lama sebagai historis tanpa menghapus objek S3 lama + audit log `drive.archive.revision_created`. Arsip historis read-only (`403` pada modifikasi/share/move/trash/force-delete), disembunyikan dari daftar Drive normal & ZIP, namun tetap dihitung dalam kuota unit dan dapat diaudit via `GET /api/drive/admin/archive-history` oleh Super Admin / Admin Kantor sesuai lingkup kantor.

---

## 7. Additive Quota Reservation & Durable Pending State — Opsi A (`2026_11_27_000003_add_system_archive_reservation_and_pending_table`)

Untuk memastikan pembuatan/revisi arsip resmi tidak melewati kuota kantor, tidak memakai akun dummy atau Super Admin, serta tidak menahan lock transaksi DB selama I/O S3 berlangsung, Stage 7.1 menambahkan migrasi aditif terpisah ([2026_11_27_000003_add_system_archive_reservation_and_pending_table.php](file:///e:/bksda-superapp/backend/database/migrations/2026_11_27_000003_add_system_archive_reservation_and_pending_table.php)) tanpa memodifikasi migrasi historis `2026_11_27_000002`:

1. **System-Owned Reservation pada `drive_uploads`:**
   - Mengubah `drive_uploads.user_id` menjadi `nullable` dan menambah kolom diskriminator `reservation_type` (`'user_upload'` vs `'system_archive'`), beserta index komposit `(unit_id, status, expires_at)` dan `(reservation_type, status, expires_at)`.
   - Menegakkan constraint level basis data (`drive_uploads_owner_type_check` pada PostgreSQL & trigger `BEFORE INSERT/UPDATE` pada SQLite) sehingga `user_id IS NULL` **hanya sah** untuk `reservation_type = 'system_archive'` dan `reservation_type = 'user_upload'` wajib memiliki `user_id IS NOT NULL`. Endpoint API publik maupun upload user menolak `reservation_type = 'system_archive'` dan cleanup upload user tidak membersihkan reservasi sistem aktif.
   - Menggunakan invariant tunggal akuntansi kuota unit:
     `used_bytes + reserved_bytes + incoming_archive_bytes <= quota_bytes`
2. **Lifecycle Konkuren Bebas Lock Selama S3 I/O:**
   - Validasi sumber dokumen -> transaksi DB singkat mereservasi kuota pada `drive_uploads` lalu **melepas lock transaksi DB** -> tulis objek ke S3 menggunakan key non-overwrite -> verifikasi byte & SHA-256 -> revalidasi freshness -> transaksi commit `drive_files` & finalisasi/release reservasi + audit. Bila proses gagal sebelum commit, cleanup menggunakan manifest/staging S3 untuk melepaskan reservasi secara aman.
3. **Tabel `drive_archive_pending` (Status Tertunda Durable):**
   - Mencatat `(source_module, source_id)` (unique), `unit_id` (FK -> `drive_units` `nullOnDelete`), `source_disk`, `source_path`, `target_name`, `expected_source_sha256`, `required_bytes`, `status` (default `'ARCHIVE_PENDING_QUOTA'`), `failure_reason`, `attempts`, `last_attempted_at`, dan `resolved_at`.
   - `down()` bersifat *fail-closed* (menolak rollback selama masih ada baris `ARCHIVE_PENDING_QUOTA` atau reservasi aktif `system_archive` pada `drive_uploads`).
4. **Status Eksekusi Terverifikasi:**
   - Pada snapshot baseline pra-RC, `2026_11_27_000002` dan `000003` telah dijalankan pada PostgreSQL E2E **`:5445` saja**. Pada **Stage 7 Unified RC**, ditambahkan tiga migrasi aditif tanpa mengubah `000002` maupun `000003`:
     - `2026_11_27_000004_harden_pending_archive_revision_and_staging`: mengganti unique `(source_module, source_id)` pada `drive_archive_pending` menjadi revision-aware `(source_module, source_id, source_revision_seq)` + `staging_path`/`staging_sha256`/`is_latest_source_revision`/`superseded_at` + mekanisme `PendingArchiveStagingService` (`DEF-01` teratasi, mempertahankan seluruh revisi A→B→A serta melindungi berkas resmi sebelum replace/delete, termasuk cap `25 MiB`/`512 MiB` & crash recovery).
     - `2026_11_27_000005_create_dr_security_outbox_table`: outbox keamanan durable untuk **`drive:dr-deliver-journal`** & **`drive:dr-generate-manifest`**.
     - `2026_11_27_000006_create_dr_recovery_interlocks_table`: dual-interlock DB + file HMAC (dengan cross-process `flock`) untuk `DrRecoveryGate`.
   - `BackfillArchiveDocuments` (`DEF-06`) diselaraskan untuk memfilter `AssignmentLetter::OFFICIAL_STATUSES` dan mendukung pemulihan penuh dari `staging_path` saat `local` sumber sudah dihapus.
   - **Aturan Wajib Operator Container & Preflight Deployment:** Seluruh eksekusi perintah via Docker **WAJIB** menggunakan **`docker exec -u www-data <container> php artisan ...`** (menjaga paritas UID `www-data` untuk lock & staging lokal), serta sebelum promosi Staging/Production wajib memverifikasi keberadaan template keuangan gitignored **`SPJDIPA.xlsx`** dan **`Folu.xlsx`** di `/var/www/storage/app/templates/` agar terbaca `www-data`. Database development `:5435` dan production **belum dimigrasi**.
