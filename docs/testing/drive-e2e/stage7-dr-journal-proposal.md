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
| **Kesiapan RustFS Lokal Saat Ini** | RustFS existing perlu verifikasi dukungan S3 Object Lock (`Compliance/Governance`) pada versi image `rustfs/rustfs:latest`; sementara file/env JSON HMAC saat ini **tidak** WORM. | Belum tersedia di repo maupun Dokploy compose. | Belum tersedia di repo maupun Dokploy compose. |
| **Dampak ke Latency Request** | Rendah jika ditulis asinkron + local WAL spool fail-closed / synchronous best-effort dengan outbox sebelum pembukaan sesi baru. | Rendah (shipping terbuffer). | Rendah-Sedang (tambah koneksi DB kedua pada event IAM/share kritis). |

---

## 3. Rekomendasi Teknis (Alternatif A sebagai Target Utama, atau Hibrida A+Hash-Chain)

1. **Rekomendasi Utama — Alternatif A (Dedicated Append-Only S3 Journal Bucket dengan Object Lock + Hash Chain + Out-of-Band Key):**
   - Menulis segmen event otorisasi (IAM user active/role/module/password reset, `drive_unit_members`, `drive_shares` create/revoke, `drive_files` handover/force-delete/archive-revision) sebagai objek berantai hash (`sequence`, `previous_entry_sha256`, `hmac_sha256`) ke bucket terisolasi **memakai kredensial write-only khusus jurnal** yang terpisah dari kredensial harian Drive (`AWS_DRIVE_BUCKET`).
   - Bucket target mengaktifkan retensi WORM (`Object Lock` + versioning) dan kebijakan IAM menolak `DeleteObject` / `DeleteObjectVersion` untuk role aplikasi maupun operator harian.
   - `DRIVE_DR_STATE_HMAC_KEY`, `DRIVE_DR_MANIFEST_HMAC_KEY`, dan key penandatangan jurnal disimpan di luar DB/object storage (secrets manager / offline key file Proxmox host dengan hak akses `0400`).
2. **Celah yang Harus Diverifikasi Sebelum Implementasi `7D`:**
   - Verifikasi empiris apakah versi `rustfs/rustfs` di server BKSDA Kaltim mendukung `PutObjectLockConfiguration` & `GetObjectRetention` secara stabil, atau perlu bucket S3-kompatibel eksternal (mis. MinIO/Ceph/object storage terpisah dengan Object Lock penuh).

---

## 4. Kriteria Penutupan `DR_INFRA_PENDING`

`DR_INFRA_PENDING` **TETAP `OPEN`** (dan status rilis **`NO-GO`**) hingga seluruh poin di bawah disetujui dan diverifikasi empiris:

1. Pilihan alternatif infrastruktur (`Alternatif A`, `B`, atau `C`) ditetapkan oleh pemangku kepentingan/infrastruktur.
2. Penyimpanan jurnal terbukti bertahan terhadap skenario simulasi `pg_restore` tertinggal + percobaan hapus oleh credential aplikasi/admin harian.
3. Generator otomatis manifest DR dari jurnal terpasang dan diuji menyusun ulang manifest `sequence 1..N` yang lolos `drive:dr-reconcile --apply --plan-checksum=...`.
4. Kunci HSM/Vault/File eksternal `0400` di Proxmox host teruji rotasi & isolasinya.
