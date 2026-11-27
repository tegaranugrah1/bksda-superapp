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

- **Field Wajib Header:** `manifest_version`, `manifest_id`, `sequence` (bilangan bulat monotonik), `source_env`, `target_env`, `target_db`, `generated_at`, `expires_at`, `app_key_fingerprint`, `payload_sha256`, `signature` (`HMAC-SHA256` menggunakan kunci eksternal `DRIVE_DR_MANIFEST_HMAC_KEY` atau opsi `--signing-key-file`; opsi plaintext `--signing-key` dilarang agar secret tidak muncul di daftar proses).
- **Payload Aksi Rekonsiliasi Otoritatif:** Sinkronisasi penonaktifan user & pencabutan token (`remember_token`, `sessions`, `dr_recovery_epoch`), mutasi/demosi IAM Kepegawaian (`users.access_modules`, `module_roles`, `drive_unit_members`), mutasi unit/resor/ruangan pegawai (`kpg_employees`), penonaktifan lokasi Master Lokasi (`bmn_locations` + penguncian `drive_folders.is_restricted`), penguncian folder terbatas, pencabutan `drive_shares` internal/publik, handover kepemilikan *Drive Saya*, rotasi reset password, serta penghapusan paksa file sensitif beserta objek S3 terkait.
- **Guard Penolakan Otomatis (`8` lapis):**
  1. Manifest tidak ada atau gagal dibaca.
  2. Signature HMAC-SHA256 tidak cocok (`--signing-key-file` salah / tanpa kunci eksternal).
  3. `payload_sha256` tidak cocok dengan payload (indikasi tampering).
  4. Manifest kedaluwarsa (`now > expires_at`).
  5. Ketidakcocokan `target_env` atau `target_db` terhadap lingkungan/DB target.
  6. Ketidakcocokan `app_key_fingerprint` atau kegagalan uji dekripsi `two_factor_secret` (`encrypted` cast).
  7. Pelanggaran anti-rollback: `sequence < min_sequence` dari checkpoint sebelumnya, atau `sequence == min_sequence` dengan `manifest_id`/`checksum` berbeda. Eksekusi ulang dengan `manifest_id` + `checksum` identik berjalan **idempoten aman**.

> [!CAUTION]
> **Aturan `APP_KEY` & `2FA`:** Jangan merotasi `APP_KEY` tanpa menyertakan kunci sumber backup di `APP_PREVIOUS_KEYS`. Kegagalan dekripsi `two_factor_secret` akan memblokir pembukaan layanan pada tahap verifikasi `APP_KEY` compatibility.

---

## 3. Prosedur Operasional Resmi Pemulihan DR (Step-by-Step)

*(Seluruh eksekusi perintah CLI di dalam container Dokploy/prodlike **WAJIB** menggunakan `docker exec -u www-data <container> php artisan ...` agar paritas kepemilikan lockfile & staging tetap pada user `www-data`.)*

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
*(Sertakan `--signing-key-file=/path/aman/manifest.key` atau set env eksternal `DRIVE_DR_MANIFEST_HMAC_KEY` yang tidak berasal dari dump DB.)*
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

## 4. Hardening DR Recovery Gate, `5` Kunci Kriptografi & Queue/Reverb Safety Stage 7

Pembaruan Stage 7 menambah lapisan keamanan fail-closed lintas backend container, CLI, antrean job, Reverb, dan Hermes Agent:

1. **Pemisahan `5` Kunci Kriptografi DR (`APP_KEY`, `DRIVE_DR_STATE_HMAC_KEY`, `DRIVE_DR_JOURNAL_SIGNING_KEY`, `DRIVE_DR_MANIFEST_HMAC_KEY`, `DRIVE_DR_CUTOFF_SIGNING_KEY`):**
   - `DrRecoveryGate::validateStateHmacKey()` menolak `DRIVE_DR_STATE_HMAC_KEY` yang kosong, identik dengan `APP_KEY`, atau identik dengan `DRIVE_DR_MANIFEST_HMAC_KEY`.
   - File state DR & dual-interlock dilindungi `state_hmac_sha256` memakai `DRIVE_DR_STATE_HMAC_KEY` (`--state-key-file` atau env eksternal; plaintext `--state-key` dilarang).
   - Worker delivery online memakai `DRIVE_DR_JOURNAL_SIGNING_KEY` (+ `_KEY_ID`/`_PREVIOUS_KEYS`), sedangkan `DRIVE_DR_MANIFEST_HMAC_KEY` dan `DRIVE_DR_CUTOFF_SIGNING_KEY` dikelola sebagai **offline key (`0400`)** di luar container runtime & worker delivery (`manifest_hmac_key_present_in_runtime: false`, `cutoff_key_present_in_runtime: false`). *(KMS/HSM/Vault diposisikan sebagai opsi peningkatan terpisah, bukan syarat wajib.)*
2. **Fail-Closed `production` State Missing/Corrupt & Bootstrap Marker:**
   - Saat `APP_ENV=production`, ketiadaan state file DR maupun marker rusak dianggap **terkunci (`isLocked() === true`, HTTP `503`)**.
   - Operator wajib menginisialisasi instance baru melalui `docker exec -u www-data <backend> php artisan drive:dr-reconcile --init-bootstrap=fresh_install|existing_adoption ...` yang selalu memulai pada status `RECOVERY_LOCKED` dan menulis marker anti-rebootstrap (`initMarkerPath()`).
3. **Kontinuitas Sequence, Uji Dekripsi Multi-Row 2FA, Dual-Control & Empirical Reopen Checks:**
   - `verifySignedManifest()` menolak lompatan sequence (`manifest_sequence_gap` bila `sequence > min_sequence + 1` atau `previous_sequence` tidak cocok) serta menguji dekripsi *seluruh baris* non-kosong `two_factor_secret` dan `two_factor_recovery_codes`.
   - Pembukaan gate (`--reopen`) pada `production` atau dengan `--require-dual-control` mewajibkan `--reviewer` berbeda dari `--operator`, memeriksa HMAC checkpoint (`signCheckpoint`/`verifyCheckpoint`), serta menolak secara empiris apabila masih ada token aktif pra-cutoff, token user nonaktif, atau konfigurasi storage tidak sah.
4. **Startup Guard, UID Parity `www-data`, Dual-Interlock (`000006`), Reverb DR-Lock & Queue Pause Safety:**
   - [backend/Dockerfile](file:///E:/bksda-superapp-stage7-sync/backend/Dockerfile) & [docker-compose.dokploy.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.dokploy.yml) (`restart: always`; target produksi aktif; [docker-compose.prod.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.prod.yml) berstatus legacy deprecated tanpa Reverb; [docker-compose.stage7-prodlike.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.stage7-prodlike.yml) `restart: unless-stopped`) menjalankan `drive:dr-reconcile --status` sebelum `migrate --force`, **sementara `php-fpm` tetap melayani `HTTP 503`** melalui `EnforceDrRecoveryGate`.
   - **UID Parity & Aturan Wajib `docker exec -u www-data`:** Seluruh container worker (`reverb`, `queue`, `scheduler`) berjalan sebagai **`user: www-data`** dan menunggu `backend` `service_healthy` (`grep -q php-fpm /proc/1/comm`). Setiap perintah Artisan (`docker exec -u www-data <container> php artisan ...`) **wajib** memakai `-u www-data` agar `dr-recovery-gate.lock` dan staging lokal tidak dimiliki `root:root`.
   - **Reverb Wrapper Runtime (`reverb-dr-wrapper.sh`):** Selama `DrRecoveryGate` `LOCKED`, wrapper memutus klien WS aktif, menghentikan listener port Reverb, dan memblokir `/api/broadcasting/auth` (`503`) + 3 broadcast event (`PortalNotificationCreated`, `UserAccessChanged`, `AdminInboxChanged`) hingga `--reopen`.
   - **Dual-Interlock + Cross-Process `flock` & Persistent Local Staging Backup:** `DrRecoveryGate` membungkus critical section read-modify-write dengan cross-process `flock` pada lockfile terpisah + dual-interlock DB (`000006`); `--apply` menyapu `sessions`, file sesi, `remember_token`, & menaikkan `dr_recovery_epoch` (`401 reason=dr_session_revoked`). Backup & restore DR mencakup persistent local staging (`app/private/archive-pending` & `app/archive-ops`, Check-5b SHA-256).
   - **Queue Pause & Durable Outbox (`000005`):** `Looping` & `Queue::before` melakukan `release(60)` tanpa menambah `attempts`. Mutasi keamanan direkam ke `dr_security_outbox` (`pg_advisory_xact_lock(7042005)`), dikirim via **`php artisan drive:dr-deliver-journal`**, dan direkonstruksi via **`php artisan drive:dr-generate-manifest`** — yang memisahkan `online_checkpoint` dari `authoritative_incident_cutoff` (tanpa cutoff otoritatif independen, status wajib fail-closed `UNKNOWN` & menolak `--sign`).
   - **Probe Object Lock Disposable (`bksda-stage7-worm-probe`):** Memverifikasi WORM (`PutBucketPolicy` block root `policy_blocks_root=true`, `COMPLIANCE`/`GOVERNANCE` & Legal Hold `403 AccessDenied`). **Status resmi tetap `DR_INFRA_PENDING: OPEN` · `PRODUCTION DEPLOYMENT: NOT AUTHORIZED`.**
5. **Hermes Agent HTTP 503 Handling ([client.ts](file:///E:/bksda-superapp-stage7-sync/hermes-agent/assistant/src/superapp/client.ts), [stateMachine.ts](file:///E:/bksda-superapp-stage7-sync/hermes-agent/assistant/src/conversation/stateMachine.ts)):**
   - HTTP `503` recovery mode melempar `SuperAppMaintenanceError` dengan zero retry mutasi, mempertahankan sesi percakapan serta `idempotency_key`, dan membalas pesan pemeliharaan terstandar dalam Bahasa Indonesia.

---

## 5. Status Keterbatasan Infrastruktur (`DR_INFRA_PENDING: OPEN`) & Batas Verifikasi DR Stage 7

- **Cakupan Verifikasi DR Terisolasi (`Stage5BackupRestoreAndDrSecurityE2eTest` `:5446`/`:9022`/`:8002` + `R4`):** Menguji `8/8` fail-closed negative restore guard, HTTP `503` pasca-restore & restart, `7/7` manifest cacat ditolak, `11/11` mutasi rekonsiliasi tertutup, **backup/restore persistent local staging non-empty** (`archive-pending` + `archive-ops` + Check-5b SHA-256), dan teardown bersih.
- **Verifikasi Probe Object Lock RustFS E2E (`:9012` — bukan `:9002`):** Kemampuan S3 Object Lock `GOVERNANCE`/`COMPLIANCE` + Legal Hold + `PutBucketPolicy` pada container E2E `:9012` terverifikasi dengan cleanup bersih (`bucket_cleaned_up: true`).
- **Status Infrastruktur Resmi:** Penyediaan *External Durable Security Journal* **Alternatif A1** (bucket WORM Object Lock pada penyimpanan fisik independen di luar cluster aplikasi + pemisahan kredensial IAM + offline key management `0400` untuk `DRIVE_DR_MANIFEST_HMAC_KEY` & `DRIVE_DR_CUTOFF_SIGNING_KEY`; *KMS/HSM opsional*) **masih berstatus `DR_INFRA_PENDING: OPEN`**, **`FASE 5/6: NOT AUTHORIZED`**, dan **`PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**. Spesifikasi lengkap tertuang pada [stage7-dr-journal-proposal.md](file:///E:/bksda-superapp-stage7-sync/docs/testing/drive-e2e/stage7-dr-journal-proposal.md).
