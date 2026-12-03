# SOP Pipeline Pengembangan Fitur & Rilis Produksi 13 Tahap (*Safe-First*)

**ID Dokumen:** `SOP-OPS-01`  
**Berlaku Untuk:** Seluruh modul BKSDA SuperApp (**Portal, Surat Tugas, BMN, Kepegawaian, Keuangan/SPJ, dan BKSDA Drive**)  
**Referensi Terkait:**  
- [07-dr-recovery-and-backup-runbook.md](../testing/drive-e2e/07-dr-recovery-and-backup-runbook.md) — SOP *Fail-Closed DR Recovery Gate*, *Signed Security Manifest*, dan prosedur restore.  
- [08-migration-and-reconciliation-runbook.md](../testing/drive-e2e/08-migration-and-reconciliation-runbook.md) — SOP migrasi data aman, *TargetEnvironmentGuard*, dan rekonsiliasi 26 Master Lokasi.  
- [docker-compose.dokploy.yml](../../docker-compose.dokploy.yml) · [docker-compose.perf-prod.override.yml](../../docker-compose.perf-prod.override.yml) · [docker-compose.dr-trust.override.yml](../../docker-compose.dr-trust.override.yml) — Konfigurasi rilis produksi tunggal Dokploy dan override performa / DR trust.

---

## 1. Prinsip Dasar & Tata Kelola *Safe-First*

1. **Bukti Empiris Wajib:** Setiap tahap pada pipeline ini wajib menghasilkan bukti objektif yang dapat diperiksa ulang (output CLI, ringkasan log ter-sanitasi, JSON hasil uji, commit hash, SHA-256 checksum, atau digest image OCI). Tidak ada status lulus tanpa bukti aktual.
2. **Kosakata Status Baku (Dilarang Manipulasi):** Setiap pemeriksaan pada seluruh tahap dan manifest kandidat hanya boleh berstatus:
   - `PASS` — seluruh kriteria tahap terpenuhi dan terverifikasi empiris.
   - `FAIL` — ada cacat, regresi, pelanggaran keamanan, atau ketidaksesuaian yang harus diperbaiki sebelum lanjut.
   - `BLOCKED` — prasyarat teknis/lingkungan/otorisasi belum tersedia sehingga pengujian tidak dapat dijalankan (mis. belum ada akses jaringan atau belum ada paket pengesahan).
   - `NOT TESTED` — skenario belum dijalankan.
   - **Larangan Keras:** Dilarang mengubah status `BLOCKED` atau `NOT TESTED` menjadi `PASS`, dan dilarang memaksa keputusan `NO-GO` menjadi `GO`.
3. **Kebersihan Rahasia & PII:** Dilarang keras menyimpan, mencetak, atau meng-commit nilai `.env`, `APP_KEY`, password DB/Redis/RustFS, token Sanctum/API, kunci HMAC/private key, maupun data pribadi pegawai (NIP, nama pegawai produksi, nomor HP, isi surat/file) ke log bukti, manifest, atau repositori Git.
4. **Model Role Organisasi Baku:** Seluruh modul BKSDA SuperApp mengacu pada tepat **3 role organisasi inti**:
   - `Super Admin` — pengelola penuh lintas modul dan lintas unit/kantor.
   - `Admin Kantor` — administrator lingkup unit/kantor tertentu (`office_scope` / penempatan unit aktif).
   - `User` — pegawai standar sesuai hak akses modul dan penempatan resminya.
   - *Aturan Konsistensi:* `viewer` dan `editor` adalah **izin berbagi file/folder (*sharing permission*)** di dalam BKSDA Drive, **bukan** role organisasi. Sistem **tidak mengenal** role tambahan di luar 3 role inti tersebut (tidak ada role `Manager Resort`).

---

## 2. Peta Lingkungan Aktual & Batas Isolasi

| Lingkungan | Lokasi / Node | Peran Operasional | Aturan Keselamatan & Akses |
|---|---|---|---|
| **Development** | **PC Lokal Operator** | Pengembangan fitur, worktree/branch terpisah, Docker lokal, uji unit/integrasi/kontrak/statis | Wajib memakai data sintetis; perubahan tidak boleh merusak `main` atau worktree lain; `0` secret produksi di repo. |
| **Test 1 (Eksperimen / Lama)** | **VM 109** | Lingkungan eksperimen/uji lama | ***Zero-touch*** kecuali ditugaskan eksplisit untuk eksperimen terpisah; **bukan** sumber migrasi dan bukan gerbang produksi. |
| **Test 2 (Staging Utama)** | **VM 110** | Staging terisolasi paritas produksi (`docker-compose` + Redis + RustFS + Reverb + TLS loopback), uji fungsional, keamanan, upgrade skema, & Capacity Gate | Menggunakan **100% data sintetis** (`0` data/PII produksi), terisolasi dari jaringan produksi (`link_down=1` atau segmentasi disetujui), dan wajib dipantau **watchdog host Proxmox `pve`** sebelum/selama/sesudah uji beban. |
| **Production (LIVE)** | **VM 106** | Layanan aktif pegawai via **Dokploy** + **Cloudflare Tunnel** (`bksdakaltim.web.id` → rencana `bksdakaltim.id`) | ***Zero-touch mutlak*** sepanjang Tahap 1–11. Hanya boleh disentuh pada **Tahap 12** setelah seluruh 12 syarat Tahap 11 menghasilkan **`GO`** dan backup tervalidasi. |

### Tata Kelola *Solo Admin* & Custody Kunci DR (*Compensating Control*)

Karena operasional dikelola oleh *Solo Admin*, pemisahan tugas fisik (*separation of custody*) untuk kunci tanda tangan/HMAC/otoritas DR (**Operational Trust Custody**) dicatat jujur sebagai **compensating control** berikut:
1. **Zona Harian (`Operator PC`):** PC harian terenkripsi/berpassword hanya dipakai untuk operasi harian dan penyiapan artefak tidak sensitif; **tidak boleh** menyimpan seluruh kunci privat DR bersama-sama.
2. **Zona Dingin (Arsip Terenkripsi RAR5 AES-256 di Google Drive Pribadi / *Cold USB Offline*):** Kunci akar/signing eksternal dan arsip manifest DR disimpan dalam **arsip terenkripsi kuat (`Rar.exe -ma5 -hp` RAR5 AES-256 atau `.7z`) di Google Drive pribadi** atau media USB offline terenkripsi; folder mentah lokal **wajib dihapus** segera setelah arsip terverifikasi terunggah/dicabut.
3. **Zona *Break-Glass* (Amplop Fisik Tersegel):** Salinan kredensial darurat (*reviewer/recovery break-glass*) disimpan terpisah dalam amplop fisik terkunci untuk kebutuhan pemulihan darurat atau audit akuntabilitas.
4. **Zero Private Key di Server:** Host VM 106, VM 110, dan container Dokploy **tidak boleh** menyimpan private key penandatangan manifest DR maupun kunci cadangan root secara persisten.

---

## 3. Alur Lengkap Pipeline 13 Tahap

### Tahap 1 — Perencanaan Fitur
- **Cakupan:** Merumuskan masalah bisnis, tujuan fitur, profil pengguna terdampak di modul terkait (Portal / Surat Tugas / BMN / Kepegawaian / Keuangan-SPJ / BKSDA Drive), perbedaan hak akses antara `Super Admin`, `Admin Kantor`, dan `User`, cakupan unit/kantor/resort/ruangan, klasifikasi data terbatas/arsip resmi, serta dampak ketika pengguna dinonaktifkan, dimutasi, atau dicabut aksesnya.
- **Output:** *Feature Brief* dan *Acceptance Criteria* tertulis yang mencakup skenario sukses, batas akses, dan dampak siklus hidup pegawai.
- **Gate:** Ruang lingkup fitur, daftar role terdampak, dan *acceptance criteria* disetujui sebelum masuk audit kode atau penulisan kode.

### Tahap 2 — Audit *Source Code* & Sistem Eksisting
- **Cakupan:** Menelusuri kode eksisting pada frontend (`frontend/`), backend (`backend/` — API routes, controller, FormRequest, service, middleware, policy, Event/Listener), skema database (relasi, foreign key, indeks, *check constraint*, jumlah migrasi aktif), integrasi RustFS (upload/download/presigned URL/archive versioning), *queue worker*, *scheduler*, Laravel Reverb WebSocket, mekanisme isolasi unit/kantor/resort/ruangan, *test suite baseline*, serta fitur lain yang berpotensi terdampak — untuk **menggunakan ulang** pola/helper yang ada dan mencegah duplikasi logika.
- **Output:** Catatan audit kode (*impacted files*), peta ketergantungan lintas modul, daftar risiko regresi, dan baseline hasil test sebelum perubahan.
- **Gate:** Seluruh file terdampak, ketergantungan skema, dan risiko regresi dipahami tuntas sebelum satu baris kode pun diubah.

### Tahap 3 — *Requirement* & Desain Teknis
- **Cakupan:** Menyusun matriks rancangan lengkap lintas 8 aspek:
  1. **UI/UX:** Alur layar, validasi form, *loading/empty/error state*, kepatuhan token desain (`DESIGN.md`) & aksesibilitas.
  2. **Backend:** Batasan service/domain, transaksi DB atomik (`DB::transaction`), kunci baris (*pessimistic/optimistic lock* bila menyentuh kuota/saldo/arsip).
  3. **Database:** Tabel/kolom/indeks/constraint baru (prinsip *additive / expand-migrate-contract*), strategi migrasi aman tanpa *downtime* atau *row lock* panjang, serta strategi mitigasi bila gagal.
  4. **API:** Kontrak request/response, kode status HTTP (`200/201/400/401/403/404/409/422/429/503`), paginasi, dan *rate limiter*.
  5. **Security:** Autentikasi (`auth:sanctum`), RBAC 3 role + modul akses, isolasi unit/kantor & privasi *Drive Saya*, validasi input di *trust boundary*, serta pencatatan audit log / `dr_security_outbox`.
  6. **Storage (RustFS):** Kontrol akses objek S3, *path-style* key kanonik, verifikasi MIME/size/SHA-256, lifecycle staging vs permanen, dan penghapusan aman.
  7. **Reliability:** *Idempotency key*, retry aman pada job/ekspor, penanganan kegagalan dependensi (DB/Redis/RustFS/Reverb), serta kepatuhan *DR Recovery Gate*.
  8. **Testing:** Rencana pengujian unit, fitur, kontrak API, izin lintas role/unit, serta regresi.
- **Output:** Dokumen desain teknis, kontrak API & DB, model ancaman (*threat model*), dan rencana pengujian (*test plan*).
- **Gate:** Desain konsisten dengan arsitektur BKSDA SuperApp dan terbukti tidak melemahkan kontrol keamanan, isolasi unit, maupun DR gate eksisting.

### Tahap 4 — Implementasi di *Local Development*
- **Cakupan:** Eksekusi kode di worktree/branch Git lokal terpisah mengikuti urutan wajib berikut (tanpa *refactor* besar di luar ruang lingkup):
  1. Backend domain & *business logic*
  2. Database migration & relasi model
  3. *Authorization*, middleware & *policy*
  4. API endpoint & integrasi RustFS/storage
  5. Frontend & UI/UX
  6. Audit log, event, queue job, & notifikasi real-time (Reverb)
  7. Dokumentasi teknis, `.env.example` (0 secret), & *feature flag* bila diperlukan.
- **Output:** Perubahan kode terstruktur dan test otomatis baru/terkait pada worktree lokal.
- **Gate:** Fitur berjalan lengkap di lingkungan lokal Docker tanpa merusak alur fitur lama dan menjaga jumlah file migrasi bersih/konsisten.

### Tahap 5 — Pengujian Lokal & CI
- **Cakupan:** Menjalankan verifikasi berlapis mencakup:
  - *Unit Test*, *Integration Test*, dan *API/Contract Test*
  - *Migration Test* (uji migrasi maju pada skema dari rilis produksi terakhir + integritas constraint & data eksisting)
  - *RBAC & Unit Isolation Test* (`Super Admin` vs `Admin Kantor` vs `User` lintas 4 kantor / 14 resort / 8 ruangan + isolasi *Drive Saya*)
  - *Regression Test*, *Security Test* (IDOR, XSS, CSRF/CORS, mass assignment, path traversal, auth fail-closed), dan *Frontend Test* + *Production Build Check* (`npm run build` / Compose check).
  - Wajib menguji jalur **sukses**, **gagal**, **akses ditolak (`403`)**, **data kosong/tidak valid (`422`)**, **sesi kedaluwarsa (`401`)**, dan **kegagalan integrasi**.
- **Output:** Laporan hasil uji lokal & daftar temuan perbaikan.
- **Gate:** `0` blocker dan `0` regresi pada modul terdampak; pengujian apa pun yang belum dijalankan tetap dicatat jujur sebagai `NOT TESTED`.

### Tahap 6 — *Security Scanning* & *Candidate Release Freeze*
- **Cakupan:**
  1. *Static analysis* & audit dependensi backend (`composer audit`) serta frontend (`npm audit --omit=dev`) tanpa memodifikasi `composer.lock` / `package-lock.json` secara diam-diam.
  2. Pemindaian statis kebocoran secret, token, password, atau private key di seluruh berkas terlacak Git serta verifikasi keamanan konfigurasi container/image.
  3. Verifikasi delta migrasi (additive/non-destructive) & validasi sintaks `docker-compose.dokploy.yml` (+ override terkait).
  4. Pembentukan **Candidate Artifact Freeze**: pencatatan commit hash final, git tag lokal kandidat (mis. `rc-next-YYYYMMDD`), digest image OCI ter-pin, SHA-256 berkas Compose/SOP/lockfile, daftar risiko yang diterima (*accepted risks*), serta pembuatan `candidate-release-manifest.json` + `SHA256SUMS.txt` di direktori arsip luar repo.
  - **Aturan Pembekuan:** Setelah kandidat dikunci (*frozen*), setiap perubahan sekecil apa pun pada kode atau konfigurasi **wajib melahirkan candidate baru dengan commit/tag baru dan bukti ulang**.
- **Output:** Kandidat rilis *immutable* (git tag lokal + image digest + `candidate-release-manifest.json` + `SHA256SUMS.txt`).
- **Gate:** Seluruh artefak teridentifikasi, dapat diverifikasi checksum/digest-nya, dan bebas kebocoran secret.

### Tahap 7 — Deployment ke STAGING (VM 110)
- **Cakupan:**
  1. Jalankan *preflight* host Proxmox `pve` (`MemAvailable`, `SwapUsed`, `delta SwapUsed`, `pswpin/pswpout`, PSI memory/I/O, `0` task backup/restore aktif, di luar jendela backup).
  2. Kirim & muat artefak kandidat identik ke **VM 110** (mis. via ISO air-gap jika tanpa jaringan publik, lalu eject dan hapus ISO sementara dari `pve`).
  3. Jalankan stack paritas produksi penuh (DB, Redis, RustFS, Backend, Queue, Reverb, Scheduler, Nginx, Frontend) menggunakan **100% data sintetis** (`0` data/PII produksi).
  4. Pastikan isolasi port publik tetap terjaga (`127.0.0.1` loopback atau NIC staging terisolasi sesuai persetujuan), tanpa mengaktifkan konektivitas/layanan yang belum disetujui.
  5. Pastikan **VM 106**, **VM 109**, dan **VM 100** tetap ***zero-touch***.
- **Output:** Laporan deployment staging, status seluruh container (`running`, `0` restart, `0` OOM), log migrasi DB, dan bukti kecocokan digest/commit.
- **Gate:** Staging VM 110 menjalankan kandidat yang persis sama dengan artefak beku tanpa menyentuh lingkungan terlindungi mana pun.

### Tahap 8 — *Functional, Security & Regression Testing* di STAGING
- **Cakupan:** Pengujian end-to-end terintegrasi di VM 110 menggunakan cohort sintetis yang merepresentasikan struktur organisasi lengkap (**4 kantor, 14 resort, 8 ruangan Balai**):
  - *Authentication* (login, logout, rotasi/batas token Sanctum, 2FA jika aktif)
  - Sinkronisasi IAM modul Kepegawaian (`access_modules`, `module_roles`, penempatan unit/lokasi, penonaktifan pegawai -> pencabutan token & akses otomatis)
  - RBAC & *Unit Isolation* (`Super Admin`, `Admin Kantor`, `User`)
  - BKSDA Drive (folder/file, *sharing permission* `viewer`/`editor`, arsip resmi terproteksi, star, trash/restore, reservasi/pending archive)
  - Modul bisnis lain: **Surat Tugas**, **BMN**, **Keuangan/SPJ** (termasuk ekspor Excel DIPA/FOLU), serta **Portal**
  - *Audit log*, *DR security outbox*, *journal watermark*, dan gladi bersih upgrade skema dari versi produksi saat ini ke versi kandidat.
- **Output:** Laporan pengujian fungsional, keamanan, dan regresi staging beserta segel bukti checksum.
- **Gate:** `0` temuan kritis/tinggi pada keamanan maupun integritas data lintas modul.

### Tahap 9 — *Environment, DR & Performance Acceptance*

#### Sub-Tahap 9A — *Environment Acceptance*
- **Cakupan:** Verifikasi kondisi jaringan & integrasi eksternal yang mewakili topologi nyata: DNS/private network antar-layanan, terminasi HTTPS/TLS, koneksi WebSocket `wss://` (upgrade HTTP/1.1 → RFC 6455 + ping/pong), atribut *secure cookie* (`HttpOnly`, `Secure`, `SameSite`), pengujian alur browser end-to-end nyata, dan pembuktian *presigned URL* RustFS end-to-end (upload & download via browser/klien).
- **Aturan Wajib:** Uji pada jaringan terisolasi (`link_down=1` / HTTP loopback lokal) **tidak boleh** dipakai untuk menggantikan atau mengklaim kelulusan 9A.
- **Output:** Laporan penerimaan lingkungan (`9A`) lengkap dengan status aktual tiap jalur TLS/WSS/cookie/presigned URL.
- **Gate:** Seluruh jalur runtime TLS, cookie, WSS, dan presigned storage terbukti bekerja utuh.

#### Sub-Tahap 9B — *Disaster Recovery Acceptance*
- **Cakupan:** Uji pemulihan bencana nyata sesuai [07-dr-recovery-and-backup-runbook.md](../testing/drive-e2e/07-dr-recovery-and-backup-runbook.md):
  - Konsistensi backup PostgreSQL (`pg_dump`/`pg_restore`) + objek RustFS
  - Restore ke target DB/storage terisolasi
  - Penguncian otomatis *Fail-Closed DR Recovery Gate* (`RECOVERY_LOCKED` / `503`)
  - Validasi *Signed Security Manifest* & signature HMAC eksternal + perlindungan anti-rollback (`sequence`)
  - Verifikasi kompatibilitas dekripsi `two_factor_secret` (`APP_KEY` / `APP_PREVIOUS_KEYS`)
  - Rekonsiliasi & pembukaan layanan dual-control (`--reopen`) dan kesiapan **Operational Trust Custody nyata** (Cold USB offline + amplop *break-glass*, bukan kunci uji sintetis).
- **Output:** Laporan DR Drill (`9B`) dan daftar verifikasi custody kunci nyata.
- **Gate:** Restore berhasil tanpa kebocoran akses lama (`t_backup`), gate fail-closed terbukti aman, dan prosedur pembukaan kembali teruji.

#### Sub-Tahap 9C — *Performance & Resilience Acceptance*
- **Cakupan:** Capacity Gate bertahap pada profil runtime paritas produksi (non-throttled) di bawah pemantauan watchdog host Proxmox `pve`: waktu respons (`p50/p95/p99`), *throughput* RPS, pemakaian RAM/CPU/koneksi DB (`pg_stat_activity`), pool PHP-FPM (`pm.max_children`), Redis hit/memory, stabilitas `queue` & `scheduler`, koneksi WebSocket Reverb konkuren, upload/download simultan RustFS, serta ketahanan (*resilience*) saat salah satu dependensi melambat/restart.
- **Output:** Laporan Capacity Gate (`9C`) + telemetri host `pve` pre/during/post.
- **Gate:** Memenuhi ambang batas SLO kapasitas tanpa error 5xx server, tanpa *rate-limit false positive* pada user terpisah, dan tanpa membebani host `pve`.

### Tahap 10 — UAT (*User Acceptance Testing*) & Persetujuan Bisnis
- **Cakupan:** Pengujian terstruktur menggunakan skenario bisnis yang disepakati bersama pengguna representatif (`Super Admin`, `Admin Kantor`, `User`) dan pemilik proses bisnis (pada model *solo admin*, pemilik sistem merangkap penanggung jawab persetujuan skenario operasional BKSDA Kalimantan Timur).
- **Output:** Berita acara / laporan UAT, daftar catatan minor (jika ada), dan tanda persetujuan rilis.
- **Gate:** `0` temuan blocker; seluruh alur utama disetujui layak pakai oleh pegawai.

### Tahap 11 — *Production Readiness* & *Go / No-Go*
- **Cakupan:** Audit kepatuhan menyeluruh terhadap **12 Syarat Wajib Rilis Produksi**:
  1. **Source Code Freeze:** Commit hash & tag kandidat terkunci tanpa perubahan tertunda.
  2. **Artifact Digest & Checksum:** Image OCI, compose file, dan `SHA256SUMS.txt` terverifikasi identik.
  3. **Testing Lengkap (Tahap 5 & 8):** Seluruh uji fungsional, RBAC, isolasi unit, dan regresi berstatus `PASS`.
  4. **Database Migration Teruji:** Gladi bersih migrasi dari versi live VM 106 ke kandidat lulus `0` error dan `0` kehilangan data.
  5. **Backup Terverifikasi:** Jadwal dan hasil backup Proxmox + DB + RustFS terbaru valid dan dapat direstore.
  6. **DR & Custody Siap (9B):** Runbook DR, key HMAC terpisah, *Cold USB*, dan *break-glass* siap pakai di produksi.
  7. **Security Bebas Blocker:** Audit dependensi, secret scan, dan uji keamanan bebas temuan Critical/High terbuka.
  8. **Environment Diterima (9A):** TLS, WSS, *secure cookie*, browser E2E, dan presigned storage terverifikasi nyata.
  9. **Performance Sesuai Kapasitas (9C):** Capacity Gate paritas produksi lulus tanpa degradasi atau tekanan host `pve`.
  10. **UAT Disetujui (Tahap 10):** Pengesahan bisnis/operasional selesai tanpa temuan blocker.
  11. **Operations, Monitoring & Rollback Siap:** Checklist env Dokploy VM 106 lengkap, tim pemantau siap, skenario rollback & recovery gate siap dieksekusi.
  12. **Approval & Maintenance Window:** Persetujuan resmi pemilik sistem dan jendela pemeliharaan di luar jam kerja pegawai ditetapkan.
- **Output:** Lembar keputusan biner **`GO`** atau **`NO-GO`** dengan rincian status ke-12 syarat.
- **Gate:** Keputusan **`GO`** hanya sah jika **seluruh 12 syarat berstatus terpenuhi**. Bila ada satu saja yang belum lulus/masih `NOT TESTED`/`BLOCKED`, keputusan wajib **`NO-GO`**.

### Tahap 12 — *Production Deployment* (VM 106)
- **Cakupan:** Eksekusi cutover di **VM 106** di luar jam kerja operasional pegawai:
  1. Ambil & validasi **backup penuh sebelum deploy** (snapshot Proxmox VM 106 + dump PostgreSQL + verifikasi sinkronisasi RustFS).
  2. Verifikasi seluruh env wajib di panel **Dokploy Web UI** (karena kolom `compose.env` terenkripsi `enc:v1:...` — **dilarang** mengubah env via SQL/disk; pastikan `autoDeploy = false` sebelum `git push`, `APP_KEY` tetap identik, serta lengkapi `REDIS_PASSWORD`, `DRIVE_BUCKET`, `DRIVE_DR_STATE_HMAC_KEY`, `REVERB_APP_*`, `NEXT_PUBLIC_REVERB_APP_KEY` identik `REVERB_APP_KEY`, dan `DR_TRUST_*_PUBLIC_DIR`). Untuk mount 2-jalur DR trust via `docker-compose.dr-trust.override.yml`, pasang Custom Command Dokploy (tanpa awalan `docker `) yang menyertakan `-f docker-compose.dokploy.yml -f docker-compose.dr-trust.override.yml` dan siapkan mountpoint kosong `/opt/bksda-dr-trust/registry/external` (`root:root 0755`).
  3. Deploy kandidat **identik** secara manual melalui Dokploy (`docker-compose.dokploy.yml`); seluruh perintah Artisan di container `backend` (Alpine) wajib dijalankan via `docker exec -u www-data` (`uid=82`).
  4. Terapkan migrasi skema aman (pola *expand-migrate-contract*) dan **1× bootstrap DR Gate `OPEN`** bila beralih dari rilis pra-DR (`--init-bootstrap=existing_adoption` → signed manifest `--dry-run`/`--apply` → dual-control `--reopen` → `php artisan migrate --force`). **Dilarang mengandalkan `php artisan migrate:rollback`** untuk membalikkan migrasi skema produksi yang besar/berisiko merusak data; jika gagal, lakukan *restore* backup pra-deploy dan aktifkan DR Recovery Gate.
  5. Jalankan *health check* container (`0` restart) & *smoke test* read-only terlebih dahulu, lalu aktifkan fitur / buka layanan.
  6. Validasi di produksi: RBAC 3 role, isolasi unit, presigned RustFS, `queue:work`, `schedule:work`, koneksi `wss://` Reverb, dan integritas halaman Portal/Modul.
  7. Catat versi commit/tag, digest, waktu mulai/selesai, dan operator dalam log perubahan produksi.
- **Output:** Catatan deployment produksi lengkap dan bukti *post-deploy smoke check*.
- **Gate:** Seluruh layanan sehat, fitur berfungsi sesuai kontrak, dan tidak ada error kritis pasca-cutover.

### Tahap 13 — *Post-Release Monitoring & Maintenance*
- **Cakupan:**
  - **Pemantauan intensif pasca-rilis:** Rasio HTTP `4xx`/`5xx`, log error Laravel/Next.js, latensi respons & beban CPU/RAM VM 106 + host `pve`, koneksi PostgreSQL (`pg_stat_activity`), backlog/failed jobs di `queue`, jadwal `scheduler`, kestabilan kanal Reverb WebSocket, integritas/ketersediaan objek RustFS, lonjakan gagal login, entri audit log & `dr_security_outbox`, serta masukan langsung dari pegawai pengguna.
  - **Prosedur Darurat:** Aktivasi *fail-closed* `drive:dr-reconcile --enter-recovery`, penonaktifan *feature flag*, atau restore dari backup pra-deploy tervalidasi sesuai [07-dr-recovery-and-backup-runbook.md](../testing/drive-e2e/07-dr-recovery-and-backup-runbook.md).
  - **Maintenance Berkala:** Pembaruan patch keamanan dependensi & base image terjadwal (melalui siklus Pipeline Tahap 1–12 baru), verifikasi restore backup berkala, serta latihan (*drill*) pemulihan DR terjadwal.
- **Output:** Laporan stabilitas pasca-rilis dan catatan log pemeliharaan berkala.
- **Gate:** Layanan stabil di produksi dan setiap kebutuhan perbaikan berikutnya kembali masuk melalui **Tahap 1** sebagai siklus fitur/rilis baru.

---

## 4. Checklist Cepat Template Fitur Baru (1 Halaman)

Salin dan isi checklist ini untuk setiap fitur baru pada **Portal · Surat Tugas · BMN · Kepegawaian · Keuangan/SPJ · BKSDA Drive**:

- **Nama Fitur & Modul:** `________________________` | **Worktree/Branch:** `__________________` | **Target Candidate Tag:** `____________`
- [ ] **T1 — Perencanaan:** *Feature brief*, dampak `Super Admin` / `Admin Kantor` / `User`, cakupan unit & lifecycle pegawai disetujui.
- [ ] **T2 — Audit Kode:** File backend/frontend/DB/RustFS/queue/Reverb terdampak dipetakan; helper/pola eksisting dipakai ulang; baseline test tercatat.
- [ ] **T3 — Desain Teknis:** Kontrak API, skema DB aditif/migrasi aman, threat model, isolasi unit, storage key, & rencana uji lengkap.
- [ ] **T4 — Implementasi Lokal:** Kode ditulis sesuai urutan 7 langkah di worktree terpisah; `0` secret hardcode; `.env.example` sinkron.
- [ ] **T5 — Uji Lokal & CI:** Unit, integrasi, kontrak, migrasi maju, RBAC 3 role, isolasi unit, skenario gagal (`401/403/422`), & build frontend `PASS`.
- [ ] **T6 — Security Scan & Freeze:** `composer audit`, `npm audit --omit=dev`, secret scan, tag lokal, manifest & `SHA256SUMS.txt` tersegel (`Status: ____`).
- [ ] **T7 — Deploy Staging VM 110:** Preflight host `pve` aman, 100% data sintetis, port terisolasi, VM 106/109/100 *zero-touch* (`Status: ____`).
- [ ] **T8 — Uji Lintas Modul Staging:** Auth, IAM Kepegawaian, RBAC, Drive, ST, BMN, Keuangan/SPJ, outbox/audit, & gladi bersih migrasi (`Status: ____`).
- [ ] **T9A — Env Acceptance:** Private net/DNS, TLS, `wss://`, *secure cookie*, browser E2E, & presigned URL RustFS nyata (`Status: ____`).
- [ ] **T9B — DR Acceptance:** Backup/restore DB+RustFS, manifest + HMAC, anti-rollback, dekripsi 2FA, `--reopen`, & custody nyata (`Status: ____`).
- [ ] **T9C — Performance Acceptance:** Capacity Gate paritas produksi + watchdog host `pve` (`Status: ____`).
- [ ] **T10 — UAT & Persetujuan:** Uji skenario bisnis `Super Admin`/`Admin Kantor`/`User` disetujui tanpa blocker (`Status: ____`).
- [ ] **T11 — Readiness & Go/No-Go:** Ke-12 syarat terverifikasi terpenuhi (`Keputusan: GO / NO-GO`).
- [ ] **T12 — Production Deploy (VM 106):** Backup pra-deploy valid, checklist env Dokploy lengkap, bootstrap/migrasi aman, smoke check (`Status: ____`).
- [ ] **T13 — Post-Release Monitoring:** 4xx/5xx, latensi, queue/scheduler/WSS, RustFS, audit log, & feedback pegawai terpantau (`Status: ____`).
