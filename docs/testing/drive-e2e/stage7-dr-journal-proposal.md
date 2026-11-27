# Proposal Durable Tamper-Evident DR Security Journal (`7D`)

**Status:** `DR_INFRA_PENDING: OPEN` — **BELUM DISETUJUI UNTUK DEPLOYMENT PRODUCTION**  
**Tanggal:** 2026-11-27  
**Cakupan:** Menutup celah ketiadaan jurnal keamanan/otorisasi yang tahan terhadap `pg_restore` maupun manipulasi host lokal sebelum deployment production penuh disetujui.

---

## 1. Masalah Inti yang Diselesaikan (`7D`)

Meskipun `DrRecoveryGate` pada Stage 7 telah diperkuat dengan pemisahan 3 kunci kriptografi (`APP_KEY`, `DRIVE_DR_STATE_HMAC_KEY`, `DRIVE_DR_MANIFEST_HMAC_KEY`), init-marker anti-rebootstrap, signed checkpoint, `previous_sequence`, multi-row 2FA decryption check, dan dual-control `--reviewer`, masih tersisa kebutuhan arsitektural **sumber kebenaran eksternal (`DR Security Manifest Source`)** ketika DB production direstore dari snapshot lama:

- Apabila snapshot DB tertinggal beberapa jam/hari terhadap kejadian keamanan terkini (deaktivasi pegawai, pencabutan Admin Kantor via IAM, reset password, pencabutan token, pencabutan public share, handover arsip, atau force-delete berkas), maka **restore DB saja akan menghidupkan kembali hak akses lama (*privilege resurrection*)** kecuali tersedia jurnal keamanan eksternal yang **append-only / tamper-evident** dan berada di luar DB aplikasi.

---

## 2. Perbandingan Tiga Alternatif Infrastruktur Durable Journal

| Aspek | Alternatif A: Bucket S3/RustFS Terpisah + Object Lock WORM + Out-of-Band HMAC | Alternatif B: Append-Only Log Server / Immutable Syslog + Hash-Chain + S3 Mirror | Alternatif C: Dedicated External Security Ledger DB (PostgreSQL Terpisah + WORM Snapshot) |
| --- | --- | --- | --- |
| **Mekanisme Utama** | Bucket khusus `bksda-dr-journal` (berbeda credential & tidak bisa dihapus oleh app credential harian) + hash-chain `prev_entry_sha256` + `hmac_sha256`. | Service kolektor log terpisah di VM Proxmox terisolasi dengan penyimpanan append-only (`chattr +a` / ZFS snapshot periodik) + hash-chain + cerminan ke S3. | Database PostgreSQL kecil terpisah khusus menyimpan event IAM/Drive kritis + replikasi/export manifest berkala ke storage WORM. |
| **Ketahanan vs `pg_restore` App DB** | Tinggi — 100% terpisah dari DB utama & dapat direkonstruksi jadi manifest DR otomatis. | Tinggi — terpisah VM/host dari app DB. | Tinggi — terpisah instance dari app DB. |
| **Ketahanan vs Kompromi Credential App** | Tinggi bila pakai Object Lock (`COMPLIANCE`/`GOVERNANCE`) dan write-only app IAM policy (`s3:PutObject` saja, tanpa `DeleteObject`/`PutBucketPolicy`). | Sangat tinggi karena transport write-only TCP/HTTPS ke host terpisah. | Sedang-Tinggi (perlu role DB insert-only tanpa `DELETE`/`UPDATE`). |
| **Kompleksitas Operasi (Proxmox BKSDA)** | **Rendah–Sedang** (memanfaatkan cluster RustFS/MinIO yang sudah tersedia). | **Sedang–Tinggi** (memerlukan VM/container collector baru + monitoring disk + TLS mTLS). | **Tinggi** (memerlukan maintenance instance Postgres kedua + HA/backup terpisah). |
| **Kesiapan RustFS Lokal Saat Ini** | **Probe E2E `:9012` telah terverifikasi empiris (Stage 7.5)** mendukung S3 Versioning, Object Lock `GOVERNANCE`, `GetObjectRetention`, Legal Hold, serta penolakan `403 AccessDenied` saat hapus tanpa bypass; namun provisioning bucket WORM production, pemisahan kredensial write-only, dan KMS/HSM **belum dilakukan (`DR_INFRA_PENDING: OPEN`)**. | Belum tersedia di repo maupun Dokploy compose. | Belum tersedia di repo maupun Dokploy compose. |
| **Dampak ke Latency Request** | Rendah jika ditulis asinkron + local WAL spool fail-closed / synchronous best-effort dengan outbox sebelum pembukaan sesi baru. | Rendah (shipping terbuffer). | Rendah-Sedang (tambah koneksi DB kedua pada event IAM/share kritis). |

---

## 3. Rekomendasi Teknis (Alternatif A sebagai Target Utama, atau Hibrida A+Hash-Chain)

1. **Rekomendasi Utama — Alternatif A (Dedicated Append-Only S3 Journal Bucket dengan Object Lock + Hash Chain + Out-of-Band Key):**
   - Menulis segmen event otorisasi (IAM user active/role/module/password reset, `drive_unit_members`, `drive_shares` create/revoke, `drive_files` handover/force-delete/archive-revision) sebagai objek berantai hash (`sequence`, `previous_entry_sha256`, `hmac_sha256`) ke bucket terisolasi **memakai kredensial write-only khusus jurnal** yang terpisah dari kredensial harian Drive (`AWS_DRIVE_BUCKET`).
   - Bucket target mengaktifkan retensi WORM (`Object Lock` + versioning) dan kebijakan IAM menolak `DeleteObject` / `DeleteObjectVersion` untuk role aplikasi maupun operator harian.
   - `DRIVE_DR_STATE_HMAC_KEY`, `DRIVE_DR_MANIFEST_HMAC_KEY`, dan key penandatangan jurnal disimpan di luar DB/object storage (secrets manager / offline key file Proxmox host dengan hak akses `0400`).
2. **Hasil Probe Empiris Object Lock pada RustFS E2E (`http://127.0.0.1:9012`, Image `rustfs/rustfs@sha256:378642b0...`) — Bukan `:9002`/Production:**
   - Pada Workstream `7.5` (`stage7-objlock-probe-d8ae4a2e`, hanya di E2E `:9012` dengan retensi pendek `GOVERNANCE` agar mudah dibersihkan — *bukan* `COMPLIANCE` dan **tidak menyentuh `:9002` maupun production**):
     - `createBucket(ObjectLockEnabledForBucket: true)` -> `200 OK`
     - `getBucketVersioning` -> `Status: "Enabled"` (`200`)
     - `putObjectLockConfiguration(Mode: "GOVERNANCE", Days: 1)` -> `200 OK` (`getObjectLockConfiguration` mengonfirmasi `Rule.DefaultRetention`)
     - `putObject(probe.txt)` -> `200 OK` (`VersionId: "feb539bb-ee08-4e30-9f73-16541e44b911"`); `getObjectRetention` -> `Mode: "GOVERNANCE"` (`RetainUntilDate: "+1 day"`)
     - `putObjectLegalHold(Status: "ON")` & `getObjectLegalHold` -> `Status: "ON"` (`200`)
     - `deleteObject(VersionId)` tanpa bypass / saat Legal Hold aktif -> ditolak **`HTTP 403` (`AccessDenied`: `"Object has a legal hold and cannot be deleted. Remove the legal hold first."`)**
     - Cleanup (`LegalHold=OFF` + `deleteObject(..., BypassGovernanceRetention: true)` + `deleteBucket` `204`) -> `"bucket_cleaned_up": true` (hanya `bksda-drive-e2e` & `bksda-e2e-legacy` tersisa).
   - **Celah Production Tersisa (`DR_INFRA_PENDING: OPEN`):** Kemampuan teknis API Object Lock terbukti di binary E2E `:9012`, namun versi/konfigurasi cluster RustFS production serta bucket eksternal terisolasi, policy IAM write-only jurnal, out-of-band KMS/HSM, dan generator otomatis manifest jurnal **belum diprovisioning maupun diverifikasi di infrastruktur production** — sehingga **`DR_INFRA_PENDING` tetap `OPEN` dan `PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**.

---

## 4. Kriteria Penutupan `DR_INFRA_PENDING`

`DR_INFRA_PENDING` **TETAP `OPEN`** (dan status rilis **`NO-GO`**) hingga seluruh poin di bawah disetujui dan diverifikasi empiris:

1. Pilihan alternatif infrastruktur (`Alternatif A`, `B`, atau `C`) ditetapkan oleh pemangku kepentingan/infrastruktur.
2. Penyimpanan jurnal terbukti bertahan terhadap skenario simulasi `pg_restore` tertinggal + percobaan hapus oleh credential aplikasi/admin harian.
3. Generator otomatis manifest DR dari jurnal terpasang dan diuji menyusun ulang manifest `sequence 1..N` yang lolos `drive:dr-reconcile --apply --plan-checksum=...`.
4. Kunci HSM/Vault/File eksternal `0400` di Proxmox host teruji rotasi & isolasinya.
