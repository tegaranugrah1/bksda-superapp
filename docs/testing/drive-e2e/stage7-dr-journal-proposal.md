# Proposal Durable Tamper-Evident DR Security Journal (`Alternatif A1` & Offline Key Management)

**Status:** `DR_INFRA_PENDING: OPEN` — **BELUM DISETUJUI UNTUK DEPLOYMENT PRODUCTION**  
**Tanggal:** 27 November 2026 *(Revisi R8)*  
**Cakupan:** Menutup celah ketiadaan jurnal keamanan/otorisasi independen yang tahan terhadap `pg_restore` maupun kompromi host runtime sebelum deployment production disetujui.

---

## 1. Masalah Inti, `5` Kunci Kriptografi DR & Perbaikan Completeness (`REV-05`)

Meskipun `DrRecoveryGate` telah diperkeras dengan dual-interlock DB (`000006`) + file lokal, anti-rebootstrap, wipe sesi/epoch (`DEF-03`), uji dekripsi 2FA seluruh baris, dan dual-control `--reviewer`, pemulihan DB dari snapshot lama tetap memerlukan **sumber kebenaran eksternal (`DR Security Journal`)**:

1. **Pemisahan `5` Kunci Kriptografi DR (Strict Trust Boundary):**
   - `APP_KEY` (+ `APP_PREVIOUS_KEYS`): enkripsi aplikasi & 2FA;
   - `DRIVE_DR_STATE_HMAC_KEY`: penandatanganan statefile & dual-interlock lokal;
   - `DRIVE_DR_JOURNAL_SIGNING_KEY` (+ `DRIVE_DR_JOURNAL_KEY_ID` / `DRIVE_DR_JOURNAL_PREVIOUS_KEYS`): penandatanganan batch outbox oleh delivery worker (`php artisan drive:dr-deliver-journal`);
   - `DRIVE_DR_MANIFEST_HMAC_KEY`: kunci penandatanganan offline manifest DR oleh operator (`--signing-key-file`, **TIDAK BOLEH** ada di container runtime aplikasi);
   - `DRIVE_DR_CUTOFF_SIGNING_KEY` (+ `DRIVE_DR_CUTOFF_KEY_ID` / `DRIVE_DR_CUTOFF_PREVIOUS_KEYS`): kunci otoritas independen untuk `authoritative_incident_cutoff` (`--cutoff-key-file`), **TIDAK BOLEH** ada di runtime aplikasi maupun delivery worker online.
2. **Pemisahan `online_checkpoint` vs `authoritative_incident_cutoff` (`R1` / `REV-05`):**
   - `drive:dr-deliver-journal --seal-checkpoint` hanya membuktikan drain outbox hingga `T_seal` (`online_checkpoint` yang ditulis oleh proses delivery yang sama).
   - `drive:dr-generate-manifest` **dilarang** menaikkan status menjadi `COMPLETE` hanya dari `online_checkpoint` ketika bukti independen post-incident cutoff tidak tersedia: ketiadaan bukti independen menghasilkan status fail-closed **`UNKNOWN` (`unverified_post_checkpoint_tail`)**, menolak `--sign`, dan menahan Recovery Gate tetap **`LOCKED`**. Status `COMPLETE` hanya sah bila seluruh rantai batch terverifikasi terhadap `authoritative_incident_cutoff` independen.

---

## 2. Perbandingan Alternatif Infrastruktur Durable Journal

| Aspek | Alternatif A1 (Disetujui sebagai Target Rancangan): Penyimpanan Fisik Independen WORM Object Lock + Offline Key Management | Alternatif B: Append-Only Log Server / Immutable Syslog + Hash-Chain | Alternatif C: Dedicated External Security Ledger DB (PostgreSQL Terpisah) |
|---|---|---|---|
| **Mekanisme Utama** | Bucket khusus `bksda-dr-journal` pada **penyimpanan fisik terpisah** + S3 Object Lock WORM + hash-chain `prev_entry_sha256` + `hmac_sha256` + offline manifest/cutoff keys (`0400`). | Service kolektor log di VM terisolasi (`chattr +a` / ZFS snapshot) + hash-chain. | PostgreSQL kedua khusus event IAM/Drive + export WORM berkala. |
| **Ketahanan vs `pg_restore` & Kompromi App** | Tinggi — 100% terpisah dari DB utama, write-only `s3:PutObject` untuk worker online, dan penolakan hapus WORM (`403 AccessDenied`). | Tinggi bila mTLS & kolektor terpisah dikelola ketat. | Sedang-Tinggi (perlu maintenance instance PG kedua). |
| **Kompleksitas Operasi (Proxmox BKSDA)** | **Rendah–Sedang**; `KMS/HSM/Vault` diposisikan sebagai **opsi peningkatan terpisah**, **bukan syarat wajib** selama offline key management (`0400` di host operator terpisah) diterapkan ketat. | Sedang–Tinggi (VM kolektor baru + mTLS). | Tinggi (HA/backup DB kedua). |
| **Kesiapan RustFS Lokal Saat Ini** | **Probe E2E `:9012` telah terverifikasi (`11/11`)**: Versioning, Object Lock `GOVERNANCE`/`COMPLIANCE`, Legal Hold, `PutBucketPolicy` block root bypass (`403 AccessDenied`); namun **bucket WORM fisik terpisah di production belum diprovisioning (`DR_INFRA_PENDING: OPEN`)**. | Belum tersedia. | Belum tersedia. |

---

## 3. Spesifikasi Target Alternatif A1 & Probe Empiris `:9012`

1. **Arsitektur Target A1 (Independent Physical Storage + Offline Key Management):**
   - `DrSecurityOutboxService` (`000005`) merekam 15 jenis mutasi keamanan kritis secara atomik ke `dr_security_outbox` dengan `pg_advisory_xact_lock(7042005)`.
   - `php artisan drive:dr-deliver-journal` mengirim batch berantai ke bucket WORM `bksda-dr-journal` memakai kredensial write-only (`s3:PutObject` saja; tanpa `s3:DeleteObject` / `s3:PutBucketPolicy` / `s3:PutObjectLegalHold`).
   - `php artisan drive:dr-generate-manifest` dijalankan secara out-of-band memakai file kunci offline (`DRIVE_DR_MANIFEST_HMAC_KEY` & verifikasi `authoritative_incident_cutoff` oleh `DRIVE_DR_CUTOFF_SIGNING_KEY`, hak akses `0400` di host/media terpisah; *KMS/HSM/Vault bersifat opsi peningkatan opsional di masa depan*).
2. **Hasil Probe Empiris Object Lock pada RustFS E2E (`http://127.0.0.1:9012` — Bukan `:9002`/Production):**
   - Container probe terisolasi `bksda-stage7-worm-probe` (`11/11`) mengonfirmasi `CreateBucket(ObjectLockEnabledForBucket=true)`, Versioning `Enabled`, `PutObjectLockConfiguration`, `PutObjectLegalHold=ON`, `PutBucketPolicy` penolakan delete root (`policy_blocks_root=true`), serta penolakan `DeleteObject` dengan **`HTTP 403 AccessDenied`**, diikuti teardown bersih `down -v`.

---

## 4. Kriteria Penutupan `DR_INFRA_PENDING`

`DR_INFRA_PENDING` **TETAP `OPEN`** (dan status rilis **`NO-GO`**) hingga seluruh poin di bawah disetujui dan diverifikasi empiris pada infrastruktur target nyata:

1. Bucket WORM Object Lock **Alternatif A1** terprovisioned di penyimpanan fisik independen di luar host aplikasi/DB primer (bukan co-located dengan RustFS harian).
2. Pemisahan kredensial IAM/STS nyata terverifikasi (`app` harian vs `journal_writer` write-only vs `journal_reader` recovery) sehingga kredensial aplikasi/writer tidak dapat menghapus atau menimpa segmen jurnal.
3. Offline key management `0400` untuk `DRIVE_DR_MANIFEST_HMAC_KEY` dan `DRIVE_DR_CUTOFF_SIGNING_KEY` terisolasi dari seluruh container runtime (`manifest_hmac_key_present_in_runtime: false`, `cutoff_key_present_in_runtime: false`) dan teruji rotasi (`_PREVIOUS_KEYS`). *(KMS/HSM/Vault merupakan opsi peningkatan terpisah.)*
4. End-to-end DR simulation pada target Staging `VM 100` membuktikan `drive:dr-deliver-journal` -> insiden DB -> `authoritative_incident_cutoff` -> `drive:dr-generate-manifest --sign` -> `drive:dr-reconcile --apply --plan-checksum=...` -> `--reopen --require-dual-control`.
