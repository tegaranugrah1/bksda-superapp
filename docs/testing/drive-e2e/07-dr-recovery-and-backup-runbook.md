# SOP Fail-Closed Disaster Recovery Gate, Signed Manifest & Rekonsiliasi DR (`07-dr-recovery-and-backup-runbook`)

**Tanggal:** 26 November 2026  
**Berlaku Mulai:** Stage 6 (`Workstream 6D` — Opsi B)  
**Komponen Kode:** [DrRecoveryGate.php](file:///e:/bksda-superapp/backend/app/Support/Security/DrRecoveryGate.php) · [EnforceDrRecoveryGate.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/EnforceDrRecoveryGate.php) · [DriveDrReconcileCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/DriveDrReconcileCommand.php) · [backup_restore_dr.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/backup_restore_dr.php)

---

## 1. Prinsip Arsitektur Fail-Closed Recovery Gate

Pemulihan snapshot `pg_dump`/`pg_restore` secara inheren mewarisi status keamanan masa lalu (`t_backup`): user nonaktif bisa tampak aktif, Admin Kantor yang sudah didemosi masih memegang peran lama, tautan berbagi yang dicabut kembali muncul, atau arsip terhapus masih tercatat di basis data. Karena itu:

1. **State Recovery Tersimpan di Luar Database Backup:** `DrRecoveryGate` menyimpan state gate dalam berkas JSON terlindungi checksum SHA-256 pada storage runtime lokal yang terikat ke identitas `databaseIdentityKey()` (`connection|host|port|database`), **tidak pernah bergantung pada tabel DB hasil restore**.
2. **Permukaan yang Diblokir Saat Gate Aktif (`HTTP 503 Service Unavailable` / Runtime Exception):**
   - Seluruh HTTP API publik maupun terautentikasi: login (`/api/login`), 2FA (`/api/login/2fa`), token Bearer existing (`/api/user`, `/api/me/*`), Web Drive (`/api/drive/*`), Mobile API, public sharing (`/api/drive/s/{token}`), finalisasi upload (`/api/drive/upload/complete`), serta health endpoint saat gate aktif.
   - Seluruh worker antrean (`Queue::before` di [AppServiceProvider.php](file:///e:/bksda-superapp/backend/app/Providers/AppServiceProvider.php)) dan jadwal/command mutasi latar (`employee:apply-lifecycle`, `drive:cleanup-uploads`, `drive:purge-trash`, `archive:backfill-documents`, `bmn:notify-deadlines`, `drive:migrate-stage3b`).
3. **Fail-Closed Saat State Korup atau Hilang:** Apabila file state gate tidak terbaca, checksum SHA-256 tidak cocok, atau struktur JSON cacat, middleware dan command otomatis menganggap sistem **terkunci (`locked`)** sampai operator resmi menyelesaikan rekonsiliasi.

---

## 2. Skema *Signed Security Manifest* & Perlindungan Anti-Rollback

Perintah `php artisan drive:dr-reconcile` hanya memproses manifest JSON yang tervalidasi penuh oleh `DrRecoveryGate::verifySignedManifest()`:

- **Field Wajib Header:** `manifest_version`, `manifest_id`, `sequence` (bilangan bulat monotonik), `source_env`, `target_env`, `target_db`, `generated_at`, `expires_at`, `app_key_fingerprint`, `payload_sha256`, `signature` (`HMAC-SHA256` menggunakan kunci eksternal `DRIVE_DR_MANIFEST_HMAC_KEY` atau opsi `--signing-key`).
- **Payload Aksi Rekonsiliasi Otoritatif:** Sinkronisasi penonaktifan user & pencabutan token, mutasi/demosi IAM Kepegawaian (`users.access_modules`, `module_roles`, `drive_unit_members`), mutasi unit/resor/ruangan pegawai (`kpg_employees`), penonaktifan lokasi Master Lokasi (`bmn_locations` + penguncian `drive_folders.is_restricted`), penguncian folder terbatas, pencabutan `drive_shares` internal/publik, handover kepemilikan *Drive Saya*, rotasi reset password, serta penghapusan paksa file sensitif beserta objek S3 terkait.
- **Guard Penolakan Otomatis (`7` lapis):**
  1. Manifest tidak ada atau gagal dibaca.
  2. Signature HMAC-SHA256 tidak cocok (`--signing-key` salah / tanpa kunci eksternal).
  3. `payload_sha256` tidak cocok dengan payload (indikasi tampering).
  4. Manifest kedaluwarsa (`now > expires_at`).
  5. Ketidakcocokan `target_env` atau `target_db` terhadap lingkungan/DB target.
  6. Ketidakcocokan `app_key_fingerprint` atau kegagalan uji dekripsi `two_factor_secret` (`encrypted` cast).
  7. Pelanggaran anti-rollback: `sequence < min_sequence` dari checkpoint sebelumnya, atau `sequence == min_sequence` dengan `manifest_id`/`checksum` berbeda. Eksekusi ulang dengan `manifest_id` + `checksum` identik berjalan **idempoten aman**.

> [!CAUTION]
> **Aturan `APP_KEY` & `2FA`:** Jangan merotasi `APP_KEY` tanpa menyertakan kunci sumber backup di `APP_PREVIOUS_KEYS`. Kegagalan dekripsi `two_factor_secret` akan memblokir pembukaan layanan pada tahap verifikasi `APP_KEY` compatibility.

---

## 3. Prosedur Operasional Resmi Pemulihan DR (Step-by-Step)

### Tahap 1 — Isolasi & Penguncian Pra-Restore
1. Aktifkan recovery gate fail-closed sebelum membuka lalu lintas maupun menjalankan restore:
   ```bash
   php artisan drive:dr-reconcile --enter-recovery --operator="nama.operator"
   ```
2. Isolasi kredensial atau akses eksternal sementara pada bucket Object Storage (`RustFS`) selama jendela recovery agar tidak ada presigned URL residual atau kredensial lama yang dapat diakses langsung melewati gate aplikasi.
3. Jalankan `pg_restore` / sinkronisasi objek RustFS pada target DR yang terisolasi dan write-quiesced (uji E2E menggunakan profil `DISASTER_RECOVERY_E2E` `:5446`/`:9022` via [backup_restore_dr.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/backup_restore_dr.php)).
4. Pastikan recovery gate tetap terverifikasi **terkunci (`503`)** pasca-`pg_restore` maupun pasca-restart proses PHP-FPM/worker.

### Tahap 2 — Dry-Run & Verifikasi Signed Manifest
Jalankan dry-run terlebih dahulu tanpa mengubah basis data/storage:
```bash
php artisan drive:dr-reconcile --dry-run \
  --manifest=/path/ke/dr-security-manifest.json \
  --target-env=production \
  --target-db=bksda_superapp \
  --operator="nama.operator"
```
*(Sertakan `--signing-key=...` atau set env eksternal `DRIVE_DR_MANIFEST_HMAC_KEY` yang tidak berasal dari dump DB.)*
Periksa keluaran JSON untuk memastikan `manifest_id`, `sequence`, daftar akun/share/lokasi/file terdampak, serta validitas dekripsi 2FA seluruhnya bersih.

### Tahap 3 — Apply Rekonsiliasi & Checkpoint Atomik
Terapkan rekonsiliasi secara atomik dan idempoten dengan checkpoint:
```bash
php artisan drive:dr-reconcile --apply \
  --manifest=/path/ke/dr-security-manifest.json \
  --checkpoint=/path/persisten/dr-reconcile-checkpoint.json \
  --target-env=production \
  --target-db=bksda_superapp \
  --operator="nama.operator"
```
**Catatan Hak Akses PG:** Implementasi stage-6 `DriveDrReconcileCommand` memakai `nextval()` yang berjalan aman dengan role aplikasi non-superuser (`GRANT USAGE, SELECT ON ALL SEQUENCES` tanpa `UPDATE` privilege yang dibutuhkan `setval()`).

### Tahap 4 — Review Manual & Pembukaan Gate (`--reopen`)
Gate **tidak terbuka otomatis** setelah `--apply`. Operator wajib menyelesaikan checklist review manual, mengonfirmasi isolasi/pemulihan kebijakan storage endpoint, lalu menjalankan `--reopen` dengan menuliskan identitas target eksplisit:
```bash
php artisan drive:dr-reconcile --reopen \
  --checkpoint=/path/persisten/dr-reconcile-checkpoint.json \
  --target-env=production \
  --target-db=bksda_superapp \
  --operator="nama.operator" \
  --storage-isolated \
  --confirm-manual-review
```

---

## 4. Keterbatasan Saat Ini (`DR_INFRA_PENDING`)
Mekanisme Stage 6 (`Opsi B`) mengandalkan *signed security manifest* yang dipasok dari jalur kontrol eksternal pada saat pemulihan. Untuk operasional produksi penuh, penyediaan infrastruktur *External Durable Security Journal* (WORM bucket + KMS eksternal) menjadi syarat wajib di Stage 7 sebelum deployment produksi.
