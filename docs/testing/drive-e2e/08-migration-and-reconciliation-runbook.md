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
# 1. Audit dev/staging/E2E tanpa menyentuh DB
php artisan drive:reconcile-org-folders --dry-run

# 2. Apply sinkronisasi non-destruktif
php artisan drive:reconcile-org-folders --apply [--manifest=/path/org-reconcile.json]
```
*(Untuk database development `:5435`, wajib jalankan `--dry-run` terlebih dahulu dan tunggu peninjauan manual sebelum menyetujui `--apply`.)*
