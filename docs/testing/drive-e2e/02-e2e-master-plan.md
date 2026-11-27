# E2E Master Plan: BKSDA Drive (Stage 1–7 Unified Release Candidate)

- **Tanggal Revisi:** 2026-11-27
- **Basis Kode:** Worktree Unified RC `chore/stage7-prod-sync-check` (berbasis `feat/portal-soft-forest-redesign` + controlled sync `origin/production-server` `3722a84a1e807b714255dffda4adea45f46c2476` + remediasi `DEC-01`–`DEC-07` & `DEF-01`–`DEF-07`)
- **Dokumen Audit:** [01-current-system-audit.md](./01-current-system-audit.md)
- **Status:** **`PRE-REGRESSION SYNCED (UNIFIED RC R1–R8)`** (`FASE 5/6: NOT AUTHORIZED` · `DR_INFRA_PENDING: OPEN` · `PRODUCTION READINESS: NOT READY / NO-GO` · `PRODUCTION DEPLOYMENT: NOT AUTHORIZED`)
- **Prinsip Wajib:** `Safe-First`, `Least Privilege`, `Fail-Closed`, `Multi-Office Isolation`, `Data Integrity`, `Modular`, `Repeatable`, `Auditable`, `Non-Destructive`, `Production-Safe`

---

## 1. Tujuan, Pendekatan AS-IS vs TO-BE, & Arsitektur 4 Layer

Pengujian menyeluruh BKSDA Drive menggunakan pendekatan **Hybrid Full-Stack E2E Testing** (0 dependensi baru sejauh memungkinkan) untuk memvalidasi aplikasi multi-kantor dan multi-resort pada aspek positif, negatif, edge-case, keamanan, konkurensi, performa, dan pemulihan bencana.

Karena ditemukan gap fondasi authorization (`GAP-01`, `GAP-02`, `GAP-03`, `GAP-04`), pengujian **dipisahkan tegas** menjadi dua kategori tanpa memalsukan kelulusan:
1. **AS-IS Characterization Tests (`Stage 3A`):** Menguji dan mendokumentasikan perilaku kode aktual secara jujur (mis. membuktikan isolasi `drive_unit_members: manager` saat ini, sekaligus merekam aksi Admin Kantor/privasi *Drive Saya* yang belum sesuai kebutuhan).
2. **TO-BE Acceptance Tests (`Stage 3C`):** Memvalidasi target authorization model **hanya setelah** desain remediasi disetujui dan diterapkan di **Stage 3B**. Test TO-BE untuk requirement yang belum tersedia **dilarang ditandai `PASS`** (wajib berstatus `NOT_IMPLEMENTED` / `REQUIREMENT_GAP` / `FAIL`).

### Empat Lapisan Pengujian & Konfigurasi Runner Terpisah

Setiap layer menggunakan konfigurasi runner masing-masing agar tidak pernah keliru menjalankan `RefreshDatabase` atau test destruktif ke database yang salah:

| Layer | Konfigurasi Runner Terpisah | Cakupan | Isolasi Target |
|---|---|---|---|
| **Layer 1 — PHPUnit Backend & Authz** | `backend/phpunit.xml` + wrapper guard | Business logic, RBAC 41 akun × 26 lokasi, IAM, lifecycle, inheritance, sharing, quota, edge cases | SQLite `:memory:` (`RefreshDatabase`) + `Storage::fake` |
| **Layer 2 — Real Integration & Storage** | `backend/phpunit.e2e.xml` (tanpa `RefreshDatabase` dev!) | Integrasi nyata Laravel + PostgreSQL + RustFS (single/multipart, SHA-256, `FOR UPDATE`, `RESTRICT` FK, Cross-Module, Presign TTL, Orphan scan) | Docker PostgreSQL `bksda-e2e-db` (`bksda_superapp_e2e`) + Docker RustFS `bksda-e2e-rustfs` (`bksda-drive-e2e`) |
| **Layer 3 — Playwright Browser Full-Stack** | `frontend/tests/drive-e2e/playwright.e2e.cjs` | Browser Chrome nyata multi-context (tanpa mock API): Desktop (`1440×900`) & Mobile (`360×800`, `440×956`), UI `/drive`, `/drive/s/[token]`, `/kepegawaian`, Master Lokasi | Next.js E2E (`127.0.0.1:3001`, `.next-e2e`) ↔ Laravel E2E (`127.0.0.1:8001`, `--env=e2e`) ↔ Docker E2E DB & RustFS |
| **Layer 4 — Concurrency, Perf & Resilience** | `RealFailureRecoveryAndDrTest.php` + `06-concurrency-and-perf-load.cjs` | Race condition paralel nyata, load bertahap 5/10/20/41 user, RustFS/PG failure injection, Backup & Restore terisolasi | Container DR terpisah (`bksda-e2e-db-dr` & `bksda-e2e-rustfs-dr`); **dilarang di shared/dev instance!** |

---

## 2. Target Authorization Model (`GAP-01`, `GAP-02`, `GAP-03`) & Kebijakan Lintas-Kondisi

### A. Hierarki Kewenangan Target (TO-BE)

1. **Super Admin (`1` Akun Terpisah — `SA-01`):**
   - Kewenangan organisasi global atas 4 kantor, seluruh resort/ruangan, Master Lokasi, penugasan Admin Kantor, IAM global, konfigurasi global Drive, audit log global, dan handover arsip nonaktif lintas kantor.
   - **Pembatasan Privasi (`GAP-02`):** Tidak otomatis memiliki akses baca/tulis langsung terhadap isi *Drive Saya* (`unit_id === null`) milik pegawai aktif. Hanya berhak melihat metadata administratif dan penggunaan kuota.
2. **Admin Kantor (`4` Akun — `ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3`):**
   - Kewenangan terbatas **hanya pada kantornya sendiri (`unit_id`)** dan seluruh lokasi level-2 di bawahnya (`room` / `resor`):
     - **BOLEH:** Mengelola folder organisasi di kantornya, mengatur permission & internal sharing folder organisasi di kantornya, *[AS-IS HISTORICAL / SUPERSEDED BY STAGE 3B 3-ROLE POLICY: menunjuk/mencabut Manager Resort pada resort di bawah kantornya]*, melihat metadata kuota/audit scope kantornya, dan melakukan handover arsip pegawai nonaktif yang penempatannya masuk lingkup kantornya.
     - **DILARANG:** Mengelola kantor lain, mengelola resort/ruangan kantor lain, mengangkat dirinya/orang lain menjadi `super_admin`, mengubah IAM global (`users.role`, modul lain), mengelola Admin Kantor lain, memakai internal sharing untuk memperoleh hak administratif lintas-kantor, mengakses *Drive Saya* pegawai aktif tanpa izin sah, maupun menjalankan `forceDestroy` pegawai bila tidak memiliki kewenangan (`super_admin` only).
   - **Rekomendasi Mekanisme Teknis (untuk diputuskan di Stage 3B):** Memanfaatkan `drive_unit_members.role = 'manager'` sebagai sumber kebenaran scope per kantor, membatasi penggunaan `DriveAccess::isDriveAdmin()` (hapus fallback `empty($moduleRoles)` setelah audit migrasi akun existing, batasi fungsi global hanya untuk `super_admin`), menambah endpoint scoped unit management, serta mengaudit 20 backend + 6 frontend call sites `isDriveAdmin`.
3. **[AS-IS HISTORICAL / SUPERSEDED BY STAGE 3B 3-ROLE POLICY — Dihapus Total di Stage 3B] Manager Resort (Delegated Permission Opsional pada `drive_shares: manager`):**
   - *[AS-IS HISTORICAL / SUPERSEDED]* Diberikan/dicabut per folder resort tertentu (`assignManager`). Bersifat operasional-terbatas di folder resort tersebut (baca/tulis/organisasi & internal sharing folder resortnya). Pada model final 3-Role (Stage 3B–Stage 7), role `Manager Resort` dan `assignManager` telah dihapus total (`404`).
   - **Kebijakan Public Sharing (`[HISTORICAL CONTEXT — Role Manager Resort dihapus di Stage 3B]` / `GAP-03`):** Pada model 3-Role final, hanya `Admin Kantor` kantor induk atau `Super Admin` yang berhak menerbitkan tautan publik file pada folder terbatas; staf biasa (`[AS-IS Historical: Manager Resort]`) ditolak `403`.
4. **User Biasa (Kantor & Resort):**
   - Akses *Drive Saya* pribadi penuh (`owner`).
   - Akses folder organisasi diturunkan dari penempatan aktif + explicit sharing sesuai kebijakan.

### B. Kebijakan Privasi *Drive Saya*, Handover Multi-Kantor & Exceptional Access (`GAP-02`)

- **Pemisahan Kepemilikan:** *Drive Saya* (`unit_id === null`) pegawai aktif hanya dapat diakses oleh pemilik dan penerima share internal yang sah; Super Admin dan Admin Kantor **ditolak (`403`)** pada seluruh jalur (`listing`, `search`, `preview`, `download`, `ZIP`, `share`, `move`, `rename`, `delete`, dan `presigned URL`), kecuali pembacaan **metadata kuota agregat / laporan administratif** tanpa isi dokumen.
- **Drive Bersama & Mutasi/Nonaktif:** Dokumen organisasi (`unit_id !== null`) adalah milik organisasi dan tetap tinggal di folder kantor/resort asalnya saat pegawai dimutasi atau dinonaktifkan (ownership dialihkan ke system owner/penerus yang sah).
- **Scope Handover Pegawai Nonaktif dengan Riwayat Mutasi Antar-Kantor:**
  - Dokumen organisasi dari kantor lama maupun kantor baru tetap berada pada masing-masing kantor sesuai penempatannya (sudah ditangani otomatis saat mutasi oleh `syncEmployeePlacement`).
  - Isi *Drive Saya* (`unit_id === null`) milik pegawai nonaktif berhak ditangani melalui mekanisme handover teraudit oleh **Admin Kantor penempatan aktif terakhir** pegawai tersebut **atau oleh Super Admin** (khususnya jika arsip pribadi ingin diserahkan ke unit lintas-kantor atau pegawai tercatat pernah berpindah antar-kantor). Admin Kantor dari unit yang bukan penempatan terakhir atau yang tujuan handover-nya berada di luar kantornya wajib ditolak (`403`).
- **Usulan Desain Break-Glass / Exceptional Access (Untuk Review Stage 3B):**
  - Jika suatu saat organisasi mewajibkan akses administratif khusus atas *Drive Saya* pegawai **aktif** (mis. keperluan audit/insiden), akses tidak boleh bypass diam-diam melainkan memakai tiket break-glass: (1) wajib diinisiasi/disetujui `super_admin` (+ opsi dual-control), (2) wajib menyertakan nomor surat/alasan tertulis, (3) dibatasi TTL singkat (mis. maks 1 jam, read-only default), dan (4) mencatat setiap permintaan token, preview, dan download ke `audit_logs` + notifikasi ke audit/pejabat berwenang.

### C. Kebijakan Public Sharing (`GAP-03`), Lokasi Nonaktif (`GAP-04`) & Location-Derived vs Explicit Sharing

- **Matriks Kebijakan Public Sharing:**
  - **Folder Umum (`is_restricted = false`):** Boleh dibuat/dicabut oleh pemilik berkas, `Admin Kantor` kantor tersebut, atau `Super Admin`.
  - **Folder Terbatas (`is_restricted = true`, termasuk seluruh Resort):** **Hanya `Admin Kantor` kantor induk tersebut atau `Super Admin`** yang boleh membuat tautan publik; **staf biasa *[dan AS-IS Historical / Superseded: Manager Resort]* ditolak `403`**.
  - **Lintas Kantor:** `Admin Kantor` unit A ditolak `403` membuat/mencabut tautan publik untuk berkas di unit B atau *Drive Saya* pegawai.
  - **Pasca Mutasi / Perubahan Role / Penonaktifan:** Tautan publik buatan pegawai atas berkas organisasi unit/resort lama otomatis dicabut saat mutasi atau demosi, dan seluruh tautan publik buatan pegawai nonaktif/hapus otomatis non-aktif (`404`).
  - **Kebijakan Global & Per-Kantor:** Toggle global `DRIVE_PUBLIC_SHARE=false` seketika menonaktifkan akses (`404`) seluruh tautan publik yang pernah terbit dan menolak pembuatan link baru (`403`). Kebijakan public sharing **per kantor** saat ini belum ada di sistem (`NOT_IMPLEMENTED` / `REQUIREMENT_GAP`).
- **Kebijakan Lokasi Nonaktif (`GAP-04`):**
  - Saat `bmn_locations.is_active` diubah ke `false`, seluruh operasi tulis/ubah/bagikan/upload/move/create public link oleh user biasa pada folder lokasi tersebut **diblokir (`403`/`422`)**; akses baca/handover arsip lama hanya diizinkan melalui prosedur administratif `Super Admin` / `Admin Kantor` terkait yang tercatat di `audit_logs`. Saat lokasi direaktivasi, izin dievaluasi ulang dari penempatan aktual tanpa menghidupkan share lama yang sudah dicabut.
- **Pembedaan Location-Derived Access vs Explicit Sharing Access:**
  - *Location-derived access* (`employee.location_id`, `resor_code`, `drive_unit_members`) melekat pada jabatan/penempatan aktif dan **otomatis berubah/dicabut** ketika pegawai mutasi lokasi, dipindah ke resort/kantor, didemosi, atau dinonaktifkan.
  - *Explicit sharing access* (`drive_shares` internal) atas folder/file pada **lokasi lama** yang ditinggalkan pegawai saat mutasi ikut dicabut agar tidak ada akses sisa ke lokasi lama; sedangkan *explicit sharing* lintas-unit yang diberikan secara eksplisit ke individu **atas dasar kolaborasi non-jabatan** dapat bertahan selama penerima masih berstatus pegawai/akun aktif dan tidak mewarisi kewenangan administratif. Mantan admin yang dinonaktifkan lalu **direaktivasi** tetap memiliki akun portal nonaktif dan **tidak pernah** mendapatkan kembali `drive_unit_members: manager`, `drive_shares: manager`, maupun `module_roles: admin` secara otomatis.

---

## 3. Organisasi & Account Matrix (41 Baseline + 6 Temporary)

Rumus otomatis dari discovery `bmn_locations` (**4 Kantor + 14 Resort + 8 Ruangan Balai = 26 Lokasi Aktif**):

$$\text{Total Baseline} = 1 + (3 \times 4) + (2 \times 14) = \mathbf{41\text{ akun}}$$

- **Identitas Sintetis:** NIP sintetis valid 18 digit sesuai aturan `EmployeeRequest` (tidak dipakai sebagai pengaman tunggal cleanup — cleanup memakai `E2E_RUN_ID`, Account Registry, & exact IDs) + email `...@e2e.bksda.invalid`.
- **Cakupan 26 Lokasi Tanpa Menambah Akun Permanen Ruangan Balai:**
  - `1` Super Admin (`SA-01`)
  - `4` Admin Kantor (`ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3` — Unit 1 s.d. 4)
  - `8` User Kantor (`USR-BALAI-1..2`, `USR-SKW1-1..2`, `USR-SKW2-1..2`, `USR-SKW3-1..2`)
  - `28` User Resort (`USR-R01-A/B` s.d. `USR-R14-A/B`, 2 user untuk setiap 14 resort aktif)
  - `6` Akun Sementara (`TMP-01`..`TMP-06`: pegawai baru tanpa IAM, pensiun langsung + handover multi-kantor + reaktivasi, TMT terjadwal, IAM `is_active=false`, soft-delete/force-delete, Admin Kepegawaian lintas modul)
  - **Coverage Seluruh 8 Ruangan Balai:** Diuji penuh (`positive` & `negative` saat `is_restricted` di-toggle) dengan melakukan **rotasi penempatan sementara** terhadap user Balai/fixture independen di Fase 05 & Fase 08 sehingga semua 26 lokasi memiliki positive + negative coverage 100%.
- **Account Registry:** Setiap test run membangkitkan registry terstruktur (`storage/e2e/runs/{E2E_RUN_ID}/account-registry.json` & mutakhirkan `03-organization-and-account-matrix.md`) memuat `Test ID`, `user_id`, `employee_id`, `nip`, `role`, `module_roles`, `office_scope`, `resort_scope`, `initial_permissions`, `lifecycle_status`, dan skenario. *(Detail tabel lengkap ke-47 akun tetap mengacu pada komposisi `SA-01`, `ADM-*`, `USR-BALAI-*`, `USR-SKW1..3-*`, `USR-R01..R14-A/B`, dan `TMP-01..06` seperti versi Stage 1 sebelumnya.)*

---

## 4. Rencana Isolasi Docker & Environment E2E (`docker-compose.e2e.yml`)

Menggunakan Docker (`29.4.0`) dan Docker Compose (`v5.1.1`) dengan stack yang **sepenuhnya terpisah** dari `docker-compose.yml` dev (`bksda-db` `:5435`, `bksda-rustfs` `:9002`), dan **terlarang keras menghentikan/merestart service dev**:

| Layanan / Komponen | Identitas E2E Terpisah | Konfigurasi & Isolasi |
|---|---|---|
| **Compose File & Network** | `docker-compose.e2e.yml` (`project: bksda-e2e`) | Network bridge terisolasi **`bksda-e2e-net`**; zero network sharing dengan `bksda-db` / `bksda-rustfs` dev. |
| **PostgreSQL Fungsional** | Service `e2e-db` (`postgres:15-alpine`) | Host port `127.0.0.1:5445`, DB **`bksda_superapp_e2e`**, user non-superuser **`bksda_e2e`** (hanya punya privilege pada `bksda_superapp_e2e`, `REVOKE ALL ON SCHEMA public FROM PUBLIC` + grant eksplisit terukur), volume terpisah `e2e-db-data`. |
| **PostgreSQL DR / Failure** | Service `e2e-db-dr` (`postgres:15-alpine`) | Host port `127.0.0.1:5446`, DB **`bksda_superapp_e2e_dr`**, volume terpisah `e2e-db-dr-data`, khusus simulasi failure & verifikasi restore Fase 20 tanpa mengganggu `e2e-db` atau `bksda-db` dev. |
| **RustFS Fungsional** | Service `e2e-rustfs` (`rustfs/rustfs:latest`) | API `127.0.0.1:9012`, Console `127.0.0.1:9013`, kredensial khusus **`bksda_e2e_s3`**, bucket **`bksda-drive-e2e`** (dan bucket terpisah **`bksda-e2e-legacy`** untuk pengujian lintas-modul `s3`), volume terpisah `e2e-rustfs-data`. |
| **RustFS DR / Failure** | Service `e2e-rustfs-dr` (`rustfs/rustfs:latest`) | API `127.0.0.1:9022`, Console `127.0.0.1:9023`, volume `e2e-rustfs-dr-data` — khusus fault injection RustFS down/timeout & restore objek DR di Fase 20 (bukan service dev!). |
| **Laravel Backend E2E** | `127.0.0.1:8001` (`--env=e2e` / `backend/.env.e2e`) | `APP_ENV=e2e`, `APP_KEY` terpisah, `APP_DEBUG=false`, `FILESYSTEM_DISK=s3` (`bksda-e2e-legacy`), `DRIVE_BUCKET=bksda-drive-e2e`, `AWS_ENDPOINT=http://127.0.0.1:9012`, `STORAGE_PUBLIC_ENDPOINT=http://127.0.0.1:9012`, `MAIL_MAILER=array`, `QUEUE_CONNECTION=sync` (atau worker DB E2E terkontrol di `e2e` queue), `CACHE_STORE=file` (`storage/e2e/cache`), `SESSION_DRIVER=file` (`storage/e2e/sessions`), `BROADCAST_CONNECTION=null`, log di `storage/e2e/logs/`, temp uploads di `storage/e2e/uploads/`, backups di `storage/e2e/backups/`. |
| **Next.js Frontend E2E** | `127.0.0.1:3001` (`frontend/.env.e2e.local`) | `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:8001`, `NEXT_PUBLIC_API_URL=http://127.0.0.1:8001/api`, `NEXT_PUBLIC_E2E_MODE=true`, **`NEXT_DIST_DIR=.next-e2e`** (terpisah dari `.next` dev `:3000`). |
| **Aturan Fallback Shared Instance** | *(Hanya jika Docker terisolasi tidak bisa dijalankan)* | Wajib user PG least-privilege + audit `PUBLIC` schema grants + audit policy bucket RustFS (jika scoped credential RustFS tidak didukung, **wajib** tetap memakai `e2e-rustfs` terpisah), dan **dilarang keras** menjalankan destructive failure test di shared instance. |

---

## 5. Revised `E2eSafetyGuard` & Manajemen Siklus Hidup Data Uji

### A. Validasi Runtime Efektif (22 Cek Fail-Closed `E2eSafetyGuard`)
Sebelum operasi tulis/migrasi/test berjalan, `E2eSafetyGuard` (PHP & Node.js) **menghentikan proses dengan exit code 1** bila salah satu gagal:
1. `app()->environment()` / `APP_ENV` wajib `'testing'` atau `'e2e'`.
2. Deteksi **stale config cache**: tolak jalan jika `app()->configurationIsCached()` (`bootstrap/cache/config.php` ada).
3. Query runtime PostgreSQL aktual (`SELECT current_database(), current_user, usesuper FROM pg_user ...`): wajib `current_database() === 'bksda_superapp_e2e'` (atau `':memory:'` di Layer 1 SQLite), `usesuper === false`, tidak punya privilege `CONNECT`/`CREATE`/`INSERT`/`DELETE` pada database `bksda_superapp`, dan cek `PUBLIC` schema grants aman.
4. Verifikasi **semua disk Laravel yang terdefinisi**:
   - `drive`: bucket === `'bksda-drive-e2e'`, endpoint loopback `:9012`.
   - `drive_signer`: bucket === `'bksda-drive-e2e'`, endpoint loopback `:9012`.
   - `s3`: bucket === `'bksda-e2e-legacy'`, endpoint loopback `:9012`.
   - `supabase`: endpoint/bucket kosong atau terblokir dari eksternal.
   - `local` & `public`: root berada di bawah direktori E2E/testing, bukan storage dev aktif.
5. Verifikasi runtime `filesystems.disks.*.key` memakai kredensial E2E, bukan kredensial dev/prod.
6. Verifikasi `mail.default` (`array`/`log`), `session.driver` + `session.files` (`storage/e2e/sessions`), `cache.default` + path (`storage/e2e/cache`), `queue.default` + tabel/koneksi terisolasi, `broadcasting.default === 'null'`, scheduler tidak memicu notifikasi nyata ke luar.
7. Verifikasi `APP_URL === 'http://127.0.0.1:8001'`, `FRONTEND_URL === 'http://127.0.0.1:3001'`, `NEXT_PUBLIC_BACKEND_URL === 'http://127.0.0.1:8001'`, `NEXT_PUBLIC_API_URL === 'http://127.0.0.1:8001/api'`, serta respon `/api/health` membawa `E2E_SERVICE_IDENTITY` / marker E2E terkonfirmasi di header/konfig.
8. **Production Domain & Host Blocklist:** gagalkan eksekusi jika URL/endpoint mengandung domain selain `127.0.0.1`/`localhost` atau cocok regex `bksdakaltim\.(web\.id|net|ksdae\.kehutanan\.go\.id)` atau `supabase\.co`.
9. **Negative Self-Test Wajib `E2eSafetyGuard`:** `Phase01EnvironmentPreflightTest` wajib menyertakan 6 negative unit/integration test yang membuktikan `E2eSafetyGuard` melempar fatal block pada skenario: salah DB (`bksda_superapp`), salah bucket (`bksda`/`bksda-drive`), kredensial superuser/terlarang, endpoint prod/dev (`9002`/`storage.bksdakaltim.web.id`), stale `config.php` cache, dan Frontend menunjuk backend dev `:8000`.

### B. Cleanup, Run Manifest, Lock & Verifikasi Data Dev Tanpa Dev Credential
- **Tidak bergantung pada prefix NIP `9900*`** dan **tidak bergantung pada `finally` saja**:
  - Setiap eksekusi menghasilkan **`E2E_RUN_ID`**, mengambil **Run Lock** (`storage/e2e/locks/e2e.lock` / file flock) agar dua proses test tidak saling membersihkan data.
  - Seluruh akun, employee ID, folder ID, file ID, upload ID, share ID, dan **exact S3 object keys** dicatat pada **`run-manifest.json`** (`Account Registry + Fixture Manifest`).
  - Pre-run memeriksa `stale run` / eksekusi terdahulu yang terputus (**interrupted-run recovery**) dan membersihkannya memakai manifest tepat sebelum run baru; post-run membersihkan seluruh entitas berdasarkan **exact IDs & exact S3 object keys** di manifest, lalu melakukan verifikasi orphan DB/RustFS = `0`.
- **Proteksi & Observasi Lingkungan Dev:** Test runner E2E **sama sekali tidak memegang kredensial DB/RustFS development**. Isolasi container + kredensial non-superuser menjadi benteng utama; verifikasi read-only opsional bahwa environment dev tidak terpengaruh dijalankan terpisah oleh operator/script observer read-only eksternal bila diperlukan, tanpa pernah memberikan secret dev ke proses test runner.

---

## 6. Perluasan Skenario 22 Fase (Mencakup Seluruh Kondisi Persetujuan 3–13)

Semua perluasan tetap terintegrasi rapi ke dalam 22 fase yang ada:

- **Fase 01–04 (Preflight, Master Organisasi, Provisioning, Auth & IAM):**
  - Negative test `E2eSafetyGuard`; dynamic discovery 26 lokasi; duplicate location code & invalid parent-child hierarchy; uji nonaktif & reaktivasi lokasi (`GAP-04`); akun aktif yang **tidak memiliki `'drive'` di `access_modules`** (`module_roles` vs `CheckModuleAccess`); skenario IAM dengan **`TWO_FACTOR_ENFORCE=true`** untuk admin/user yang sudah & belum setup 2FA (`423 must_setup_2fa` vs lolos setelah confirm 2FA).
- **Fase 05–06 (Role & Scope Matrix & Drive Provisioning):**
  - Matrix otomatis `AS-IS` vs `TO-BE` meliputi seluruh 4 kantor, seluruh **14 resort** (`positive` & `negative`), dan seluruh **8 ruangan Balai** (`positive` & `negative` melalui rotasi penempatan & toggle `is_restricted`); cegah manipulasi `role`, `module_roles`, `drive_unit_members`, dan akses *Drive Saya* aktif oleh Super Admin/Admin Kantor (`GAP-01`/`GAP-02`).
- **Fase 07–11 (File Ops, Inheritance, Isolasi Kritis, Sharing, Presigned URLs):**
  - Seluruh 11 skenario Presigned URL lifecycle: (1) GET URL sebelum mutasi, (2) GET URL sebelum permission revoke, (3) GET URL sebelum penonaktifan pegawai, (4) Public download URL setelah public link dicabut, (5) PUT URL setelah hilang permission, (6) PUT URL setelah folder dihapus/dipindah, (7) Multipart part URL setelah upload dibatalkan, (8) `completeUpload` setelah mutasi/demosi, (9) `completeUpload` setelah folder menjadi `is_restricted`, (10) ZIP token setelah permission berubah, (11) URL expiration & replay.
  - Uji & ukur residual window presigned URL pada RustFS nyata, sertakan evaluasi teknis pemendekan TTL (mis. 5 menit vs syarat multipart/file besar jaringan lambat) dan opsi authenticated download gateway + reauthorization `completeUpload` + cleanup object yatim pasca revoke.
  - Uji penghapusan/restore lokasi, guard restore restricted folder ke root lebih terbuka atau saat parent terhapus, pemindahan folder restricted & guard orphan saat lokasi dihapus, Cross-Module Integration (`DeReporting`, `AutoArchive` Cuti/Surat Tugas + cek `unit_id`/kuota/disk, `BMN` isolation di disk `s3`, `Persuratan` disk `local`).
- **Fase 12–16 (Search/Views, Mutasi, Transfer Admin, Nonaktif, Handover):**
  - Lengkap 14 skenario tambahan Employee & Admin Lifecycle: Admin Kantor dimutasi antar-kantor, Admin Kantor dipindah ke resort, Admin Kantor dinonaktifkan/pensiun/dihapus, *[AS-IS HISTORICAL / SUPERSEDED BY STAGE 3B 3-ROLE POLICY: Manager Resort dimutasi, Manager Resort kehilangan izin saat sesi aktif]*, **last Admin Kantor kehilangan wewenang + recovery oleh Super Admin**, reaktivasi mantan admin tanpa mengembalikan role admin/manager lama, **handover arsip pegawai dengan riwayat mutasi beberapa kantor**, upload reservation (`DriveUpload`) sebelum mutasi, multipart upload sedang berjalan saat permission dicabut, dan pembedaan **location-derived access vs explicit sharing** pasca pindah lokasi/role.
- **Fase 17–19 (Trash/Quota, Concurrency & Security Abuse):**
  - Race condition paralel nyata (`bksda-e2e-db` + `bksda-e2e-rustfs`), cross-module `DeReporting`/`AutoArchive` concurrency, security hardening & XSS/CSRF/CORS/SQLi/polyglot/direct RustFS `403`.
- **Fase 20 (Backup, Restore & Disaster Recovery Terisolasi):**
  - Simulasi gangguan pada `e2e-rustfs-dr` / `e2e-db-dr` (**bukan** service dev); snapshot konsisten DB (`pg_dump` saat controlled quiescence / pause worker) + sinkronisasi objek RustFS (`bksda-drive-e2e`) + **Backup Manifest & SHA-256 Checksum per file**; restore ke target terisolasi **`bksda_superapp_e2e_dr`** & **`bksda-drive-e2e-dr`**; verifikasi pasca-restore meliputi SHA-256 seluruh file, object count, metadata/permission/ownership/quota/audit consistency, kebijakan public link & token sesi pasca-restore, serta pencatatan **RPO & RTO observasi**.
- **Fase 21–22 (Browser Full-Stack, Performance & Audit/Cleanup):**
  - Playwright Chrome nyata multi-context (tanpa mock): **browser smoke coverage seluruh 4 kantor dan seluruh 14 resort**, deep UI journey representatif (Desktop `1440×900` + Mobile `360×800`, `440×956`), serta performance load bertahap 5/10/20/41 users.
  - Perluasan Audit Log (`preview`, `download issuance` vs evaluasi `actual download`, `ZIP`, public link create/revoke/access, failed admin ops, role/scope/admin transfer, permission change, handover, restore, force delete, 0 secret/presigned signature/token leakage) + exact cleanup & 0-orphan reconciliation.

---

## 7. Release Readiness Framework (4 Status Terpisah)

| Gerbang Status | Kriteria Penentuan | Aturan Ketat |
|---|---|---|
| **1. Test Infrastructure Readiness** | Docker E2E terpisah aktif, 22 validasi `E2eSafetyGuard` PASS + 6 negative self-test guard PASS, zero akses ke dev/prod. | Wajib `READY` sebelum Stage 3. |
| **2. AS-IS Baseline Verification** | Suite AS-IS selesai memotret kondisi aktual, semua temuan terklasifikasi, bukti tersimpan. | **Keberhasilan AS-IS test memotret bug/gap BUKAN kelulusan rilis aplikasi.** |
| **3. TO-BE Acceptance Readiness** | Seluruh skenario target authorization, *Drive Saya* privasi, scoped Admin Kantor, public link policy, lifecycle admin/resort, dan mandatory security/integrity tests dijalankan pasca Stage 3B. | `BLOCKED` / `SKIPPED` / `NOT_IMPLEMENTED` / `REQUIREMENT_GAP` pada mandatory requirement **tidak boleh dianggap `PASS`**. |
| **4. Production Release Readiness** | `0` unresolved `P0`, `0` unresolved `P1` penghalang rilis, `0` unauthorized access / admin escalation / cross-office / cross-resort leakage, `0` orphan DB/storage, `0` quota discrepancy, `0` corruption, `100%` mandatory security + lifecycle + data integrity + environment safety acceptance tests `PASS`, & `0` perubahan dev/prod. | Jika ada 1 saja kriteria mandatory gagal/gap → **`NOT READY`**. |

---

## 8. Revised Execution Order & Daftar File Khusus Stage 2

### Urutan Tahapan Baru (Dengan Early Remediation Gate)

```text
Stage 1 (Saat Ini): Revised Audit & Planning (01 & 02.md)
   │  [GATE: Review & Konfirmasi User]
   ▼
Stage 2: Isolated Test Infrastructure (`docker-compose.e2e.yml`, `.env.e2e`, `E2eSafetyGuard` + Self-Tests, Registry/Manifest/Cleanup, Preflight)
   │  [GATE: Persetujuan Hasil & Preflight Stage 2 sebelum Stage 3]
   ▼
Stage 3A: AS-IS Characterization, Cross-Module & Security Baseline Test (Layer 1 & 2)
   │
   ▼
Stage 3B: Early Authorization & Privacy Remediation Gate (`GAP-01`..`GAP-04`, Review & Approval User atas Migration Plan & Desain)
   │
   ▼
Stage 3C: TO-BE Backend & Real PostgreSQL+RustFS Integration Testing (Layer 1 & 2)
   │
   ▼
Stage 4: Layer 3 Playwright Browser Full-Stack E2E (Desktop + Mobile, Smoke 4 Kantor & 14 Resort + Deep Journey)
   │
   ▼
Stage 5: Layer 4 Concurrency, Load Baseline (5/10/20/41), Fault Injection & Backup/Restore DR E2E
   │
   ▼
Stage 6: Remaining Remediation & Regression Suite
   │
   ▼
Stage 7: Final Verification, Zero-Orphan/Cleanup Proof, 4-Gate Release Readiness Report
```

### Daftar File yang Akan Dibuat / Disiapkan Khusus di Stage 2 (Zero Production Code Change Kecuali Knob Non-Prod Terkonfirmasi)

1. `docker-compose.e2e.yml` — definisi container terisolasi `e2e-db`, `e2e-db-dr`, `e2e-rustfs`, `e2e-rustfs-dr`, network `bksda-e2e-net`, & volume khusus.
2. `backend/.env.e2e.example` (dan `.env.e2e` ter-gitignore) serta `frontend/.env.e2e.example` (dan `.env.e2e.local`).
3. `backend/phpunit.e2e.xml` — konfigurasi PHPUnit terpisah khusus Layer 2 PostgreSQL + RustFS E2E.
4. `backend/tests/Support/DriveE2E/`:
   - `E2eSafetyGuard.php` (22 validasi runtime efektif + fail-closed blocker)
   - `OrganizationDiscovery.php` (auto-discovery dinamis `bmn_locations` & `drive_units`)
   - `AccountRegistryBuilder.php` (41 baseline + 6 temporary + manifest registry)
   - `SyntheticFixtureFactory.php` (fixtures valid & security + SHA-256 manifest)
   - `IntegrityAndCleanupService.php` (Run Lock, Interrupted-Run Recovery, Exact-ID/Key Cleanup, Orphan Scanner, Quota Reconciliation)
5. `backend/tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php` — termasuk 6 negative self-test terhadap `E2eSafetyGuard`.
6. `frontend/tests/drive-e2e/helpers/`:
   - `safety-guard.cjs`
   - `e2e-env-bridge.cjs`
   - `fixtures.cjs`
7. Dokumentasi infrastruktur & katalog Stage 2:
   - `docs/testing/drive-e2e/03-organization-and-account-matrix.md`
   - `docs/testing/drive-e2e/04-role-and-permission-matrix.md`
   - `docs/testing/drive-e2e/05-test-case-catalog.md`
   - `docs/testing/drive-e2e/06-environment-and-safety.md`

*(Suite pengujian Layer 1–4 lainnya di `backend/tests/Feature/DriveE2E/`, `backend/tests/Integration/DriveE2E/`, dan `frontend/tests/drive-e2e/01..06` akan dibuat pada Stage 3–5 sesuai tahapan.)*

---

## 9. Risiko & Blocker Tersisa Sebelum Memulai Stage 2

1. **Blocker Konfigurasi Next.js E2E ([frontend/next.config.ts](file:///e:/bksda-superapp/frontend/next.config.ts)):** `next.config.ts` perlu izin penambahan parameter non-production opsional saat `NODE_ENV !== 'production'` (`distDir: process.env.NEXT_DIST_DIR || '.next'` dan tambahan endpoint RustFS E2E `:9012` / Backend E2E `:8001` via env `E2E_CONNECT_SOURCES` pada CSP `connect-src`) agar UI Playwright `:3001` dapat mengunggah ke RustFS E2E tanpa memicu blokir CSP dan tanpa menimpa `.next` dev. *(Opsi sementara untuk Stage 2 murni adalah belum menyentuh `next.config.ts` hingga menjelang Stage 4, atau menerapkannya sebagai patch isolasi non-prod atas persetujuan Anda.)*
2. **RustFS Bucket/User Scope Policy:** Apakah `rustfs/rustfs:latest` lokal mendukung pembuatan IAM access key terpisah ber-scope 1 bucket `bksda-drive-e2e` akan diuji langsung saat menyalakan container `e2e-rustfs` di Stage 2; isolasi container terpisah (`bksda-e2e-rustfs` di port `:9012`) menjamin **tidak ada risiko menyentuh bucket dev `bksda` sama sekali**.
3. **Kesiapan Memori Host Docker:** Menambah 2 Postgres + 2 RustFS ringan di Docker paralel dengan container eksisting membutuhkan cek resource ringan saat Stage 2 preflight (`e2e-db-dr` dan `e2e-rustfs-dr` dapat disetel on-demand profile `dr` agar hemat RAM saat Stage 2–4).
4. **Persetujuan Lanjut Stage 2:** Eksekusi Stage 2 baru akan dimulai setelah Anda menyetujui revisi dokumen ini serta penggunaan port E2E (`5445`, `5446`, `9012–9013`, `9022–9023`, `8001`, `3001`).

---

## 10. Ringkasan Tambahan Persetujuan Stage 2 & Kebijakan Target

Bagian ini mendokumentasikan keputusan arsitektural resmi yang ditetapkan pada persetujuan Stage 1 Revisi 2 -> Stage 2 untuk dijadikan acuan evaluasi **Stage 3B** dan acceptance test **Stage 3C** (tanpa mengubah business logic maupun authorization model pada Stage 2).

---

## 11. Keputusan IAM & Akses BKSDA Drive (Target Stage 3B–3C)

1. **Drive sebagai Layanan Dasar Pegawai Aktif:** Setiap pegawai aktif yang memiliki akun IAM yang sah (`is_active = true` dan modul `'drive'` aktif sesuai kebijakan organisasi) berhak memperoleh ruang *Drive Saya* pribadi, serta mengakses *Drive Bersama* sesuai penempatan lokasi (`bmn_locations`) dan permission unit/folder (`drive_unit_members`, `drive_shares`).
2. **Pemisahan Hak Dasar vs Privilege Administratif:** Akses dasar pegawai ke *Drive Saya* dan *Drive Bersama* tidak otomatis memberikan administrative privilege atas kantor, resort, maupun arsip pengguna lain.
3. **Penolakan Akun Nonaktif & Kebijakan `FND-03` (Drive Layanan Dasar IAM):**
   - Akun pegawai/user dengan `is_active = false` wajib ditolak di seluruh jalur autentikasi, sesi API, share link pribadi, maupun upload/download.
   - Selaras dengan klasifikasi resmi **`FND-03` (`EXPECTED_BEHAVIOR`)** pada Bagian 13, setiap pegawai aktif ber-IAM sah (`is_active = true`) tetap memperoleh layanan dasar *Drive Saya* & *Drive Bersama* penempatan meskipun `'drive'` tidak tercantum di `access_modules`, sedangkan eskalasi administratif/lintas-unit tanpa IAM grant tetap ditolak (`403`).
4. **Penutupan Celah Eskalasi `module_roles` Kosong:** Nilai `module_roles` yang kosong (`null`/`[]`/`{}`) tidak boleh diperlakukan sebagai fallback Admin Drive global; penetapan peran administratif harus eksplisit.
5. **Penugasan Admin Kantor Eksplisit & Ber-Scope:** Penugasan `Admin Kantor` (Balai Samarinda, SKW I Berau, SKW II Tenggarong, SKW III Balikpapan) harus bersifat eksplisit dan terikat pada scope kantor masing-masing beserta seluruh lokasi turunannya (ruangan Balai / resort bawahan), tanpa hak administratif lintas kantor atau bypass langsung atas *Drive Saya* pegawai aktif.

---

## 12. Rencana Evaluasi 11 Aspek AutoArchive (Cuti & Surat Tugas) untuk Stage 3B

Pada implementasi saat ini, fitur AutoArchive (`ArchiveOfficialDocument`, dipicu oleh `EmployeeLeaveRequest` dan `AssignmentLetter`) mengarsipkan dokumen ke `DriveFile`/`DriveFolder` dengan `unit_id = null` dan `user_id` milik pegawai bersangkutan (`RSK-05`). Pada **Stage 3B**, evaluasi dan rancangan perbaikan wajib meninjau 11 aspek berikut sebelum mengubah implementasi maupun memigrasikan data existing:

1. **Ownership:** Dokumen kedinasan (Surat Cuti & Surat Tugas) berstatus arsip organisasi milik unit/instansi atau akun sistem organisasi non-pribadi, bukan aset pribadi pegawai.
2. **Unit Scope:** Penentuan `unit_id` kantor pemilik arsip (Balai/SKW I/SKW II/SKW III) berdasarkan kebijakan tata naskah organisasi, bukan semata-mata penempatan pegawai saat ini atau `unit_id = null`.
3. **Archive Folder Mapping:** Pemetaan struktur folder arsip kedinasan resmi per tahun/jenis dokumen/unit di bawah *Drive Bersama* atau ruang arsip organisasi khusus agar deterministik dan terhindar dari duplikasi nama folder ad-hoc.
4. **Source Document:** Keterlacakan asal dokumen (`source_type`, `source_id`, nomor surat, checksum, dan relasi FK/metadata) antara modul Kepegawaian/Surat Tugas dengan record `drive_files`.
5. **Idempotency:** Penguncian kunci idempoten ketika job/event AutoArchive berjalan ulang akibat retry, re-approval, atau regenerasi PDF agar tidak menggandakan file arsip maupun menggelembungkan pemakaian storage.
6. **Quota:** Arsip kedinasan resmi tidak seharusnya memotong kuota pribadi pegawai (`users.drive_quota_bytes`) sehingga pegawai tidak terblokir mengunggah berkas kerja dan admin tetap dapat `forceDestroy` user uji bila diperlukan.
7. **Retention:** Kebijakan masa simpan arsip resmi terpisah dari purge Trash 30 hari dan tidak ikut terhapus saat pegawai dimutasi atau dinonaktifkan.
8. **Permission:**
   - Arsip **Cuti** harus memiliki pembatasan akses ketat sesuai kerahasiaan data kepegawaian (pegawai terkait untuk salinan pribadinya, Admin Kepegawaian/Admin Kantor sesuai scope, Super Admin; tidak terbuka ke seluruh anggota unit umum).
   - Arsip **Surat Tugas** mengikuti kebijakan akses dokumen kedinasan unit penerbit/pelaksana yang sah.
9. **Audit:** Pencatatan lengkap di `audit_logs` saat pembuatan arsip otomatis, penolakan akses ke arsip sensitif, serta unduhan dokumen arsip kedinasan.
10. **Migration Strategy:** Dokumen AutoArchive existing (`unit_id = null`) di lingkungan production tidak boleh dipindahkan atau diubah secara otomatis tanpa audit inventaris, pemetaan kantor/unit historis, validasi checksum, dan persetujuan migrasi terpisah.
11. **Rollback Strategy:** Prosedur rollback atomik (snapshot metadata sebelum migrasi, mapping ID asal <-> tujuan, dan verifikasi zero-data-loss pada RustFS) apabila migrasi arsip historis perlu dikembalikan.

---

## 13. Addendum Koreksi Final Stage 3B — Simplifikasi Model 3-Role, Penutupan `GAP-03` & Status `FND-03`

Addendum ini mendokumentasikan pembaruan kebijakan resmi hasil persetujuan Stage 3B yang menggantikan referensi sebelumnya mengenai *Manager Resort*:

1. **Simplifikasi Model Organisasi menjadi 3 Role Saja:**
   - **Super Admin (`super_admin`):** Administrasi global lintas 4 kantor, seluruh 14 resort & 8 ruangan Balai, penunjukan/pencabutan `Admin Kantor`, konfigurasi global, kuota global, audit administratif global, serta handover lintas kantor sesuai kebijakan. Tidak memiliki bypass otomatis atas *Drive Saya* (`unit_id IS NULL`) pegawai aktif.
   - **Admin Kantor (`office_admin` pada `drive_unit_members`):** Terikat ketat pada tepat satu unit kantor yang dikelola dan lokasi turunannya sesuai *Master Lokasi* aktif (Balai Samarinda + 8 ruangan, SKW I + 4 resort, SKW II + 5 resort, SKW III + 5 resort). Gugur otomatis apabila pegawai dimutasi ke kantor lain, ke resort, atau ke lokasi nonaktif.
   - **User (`user`/`pegawai`):** Pegawai biasa kantor/resort/ruangan dengan akses penuh *Drive Saya* pribadi dan akses *Drive Bersama* berdasarkan penempatan aktif serta *explicit share*.
   - **Penghapusan Total Manager/Admin Resort:** Tidak ada role *Manager Resort*, *Admin Resort*, *Manager Ruangan*, ataupun delegated administrative role tingkat resort/ruangan. Permission resource pada `drive_shares` hanya `viewer` atau `editor` (ditambah `owner` secara kepemilikan), dan endpoint legacy `/api/drive/folders/{id}/assign-manager` dihapus (`404`).
2. **Klasifikasi `FND-03` sebagai `EXPECTED_BEHAVIOR`:** BKSDA Drive merupakan layanan dasar bagi setiap pegawai aktif dengan akun IAM sah; pembatasan `module.access:drive` tidak diterapkan agar pegawai aktif tanpa flag modul `'drive'` tetap memperoleh layanan *Drive Saya* dan *Drive Bersama* sesuai penempatan.
3. **Penutupan `GAP-03` (DeReporting Scope):** Tabel `dr_forms` diperluas dengan `owning_unit_id` dan `is_global_form`. Form non-global menampung respons lampiran ke Drive unit pemilik formulir, dan `POST /api/dereporting/forms/responses/{id}/share` dibatasi ketat pada `Super Admin`, `Admin Kantor` pemilik `owning_unit_id`, atau pembuat form yang efektif aktif.
4. **Pemisahan Konfigurasi E2E:** Suite `DriveIntegrationE2E` pada [backend/phpunit.e2e.xml](file:///e:/bksda-superapp/backend/phpunit.e2e.xml) menjalankan `Stage2InfraPreflightE2eTest` beserta 3 suite TO-BE Stage 3B, sedangkan 3 berkas historis AS-IS Stage 3A dipertahankan utuh di suite terpisah `HistoricalStage3aAsIs`.

---

## 14. Koreksi Resmi Roadmap 7 Tahap, Centralized IAM SSoT & Kebijakan Final Pra-Stage 3C

Bagian ini mengunci pembaruan resmi menjelang eksekusi **Stage 3C** (tetap mempertahankan `22` fase pengujian, `4` layer Hybrid Full-Stack E2E, `26` lokasi organisasi, dan `47` akun pengujian):

1. **Roadmap Resmi 7 Tahap:**
   - **Stage 1:** Audit & Planning.
   - **Stage 2:** Isolated Test Infrastructure.
   - **Stage 3A:** AS-IS Characterization.
   - **Stage 3B:** Authorization, Security, Privacy, Data Integrity Remediation & Centralized IAM.
   - **Stage 3C:** Full TO-BE Backend & Real Integration Acceptance (Layer 1 & Layer 2).
   - **Stage 4:** Browser Full-Stack E2E (Layer 3).
   - **Stage 5:** Concurrency, Performance & Disaster Recovery (Layer 4).
   - **Stage 6:** Remaining Remediation & Regression.
   - **Stage 7:** Final Verification & Production Readiness.
2. **Centralized IAM Kepegawaian (*Single Source of Truth*):** Seluruh penunjukan dan pencabutan `Admin Kantor` dikelola eksklusif melalui `EmployeeAccessController` (`PUT /api/kepegawaian/employees/{employee}/access`) dengan penegakan *fail-closed conjunction* (`users.module_roles['drive'] === 'admin'` dan tepat `1` baris `drive_unit_members.role = 'office_admin'` pada kantor induk aktif yang layak). Tidak ada endpoint write atau dialog UI independen di Drive.
3. **Final IAM Session & Token Policy:** Pencabutan hak modul maupun demosi Admin menjaga token/sesi tetap hidup sambil langsung menolak endpoint tercabut (`HTTP 403`), promosi Admin mewajibkan penegakan `2FA` bila `TWO_FACTOR_ENFORCE=true` bahkan atas token lama, dan penonaktifan akun/pegawai maupun reset password mencabut seluruh token (`HTTP 401`).
4. **Kebijakan Public Sharing (FILE-Only):** Public link `/drive/s/{token}` hanya diizinkan untuk **FILE** sesuai `DriveAccess::evaluatePublicSharePolicy()`; folder hanya mendukung sharing internal (`viewer` | `editor`).

---

## 15. Status Eksekusi Stage 4 Targeted Remediation & Re-Acceptance Addendum

- **Stage 1 (Audit & Planning):** `DONE`
- **Stage 2 (Isolated Test Infrastructure):** `DONE` (`Phase01EnvironmentPreflightTest` `12/12 PASS`, `Stage2InfraPreflightE2eTest` `6/6 PASS`)
- **Stage 3A (AS-IS Characterization):** `DONE` (`HistoricalStage3aAsIs` diarsipkan sebagai acuan historis)
- **Stage 3B (Authorization, Security, Privacy, Data Integrity Remediation & Centralized IAM):** `DONE`
- **Stage 3C (Full TO-BE Backend & Real Integration Acceptance):** `DONE` (`Stage3cAcceptanceE2E` `5/5 PASS`, `DriveIntegrationE2E` `9/9 PASS`, `SuratTugasPostgresConcurrencyTest` `2/2 PASS` di PG `:5445`)
- **Stage 4 (Browser Full-Stack E2E — Eksekusi Awal):** `EXECUTED — NOT YET ACCEPTED` (`stage4_master_20261126080022`; diarsipkan di `stage4-evidence-initial-20261126080022`)
- **Stage 4 Targeted Remediation & Re-Acceptance Addendum:** `DONE` (`stage4_reaccept_20261126175800` — `12/12` suite lulus, `48 PASS`, `0 FAIL`, `0 ERROR`, `1 KNOWN_DEFECT`, `6 NOT_IMPLEMENTED`, `1 PARTIALLY_IMPLEMENTED`, `2 BACKEND_ONLY`, `1 ENVIRONMENT_BLOCKER` host OS `IDMan.exe` pada Firefox `1555` `pdf_download`; rincian pada [stage4-remediation-reacceptance-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage4-remediation-reacceptance-report.md))
- **Stage 5 (Concurrency, Performance & Disaster Recovery):** `DONE` (`Stage5Layer4E2E` `4/4 PASS` `526` assertions, `SINGLE_WORKER_HTTP_BASELINE` `5->41 VU` `0%` error, stream s.d. `500 MiB`, fault injection, backup/restore & `11/11` DR security reconciliation terisolasi `:5446`/`:9022`/`:8002`, `0` orphan DB/S3, `0` regresi baru; mencatat blocker `4D` split-brain resurrection, `DriveFileValidator` `128M` OOM & `.dbf` `TypeError`, serta `DR SECURITY RECONCILIATION REQUIREMENT GAP` -> **`NOT READY FOR PRODUCTION`** · **`STOP BEFORE STAGE 6`**; rincian pada [stage5-concurrency-performance-dr-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage5-concurrency-performance-dr-report.md))
- **Stage 6 (Remaining Remediation & Regression):** `DONE` — Workstreams `6A`–`6H` selesai tanpa regresi (`phpunit.xml` `690/692` PASS / `0 FAIL` / `2` PG-only lulus di `:5445`; `DriveIntegrationE2E` `9/9`, `Stage3cAcceptanceE2E` `5/5`, `Stage6ArchiveRetentionAndBackfillE2eTest` `1/1`, `Stage6MigrationAndReconciliationE2eTest` `1/1`; `Stage5Layer4E2E` `4/4` termasuk DR fail-closed gate & `drive:dr-reconcile`; `stage4/run-stage4.cjs` `12/12` `50 PASS`; `stage6-quota-audit-ui.cjs` `PASS: 1`; `scanIntegrity()` `clean: true` `0` orphan; rincian pada [stage6-remediation-regression-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage6-remediation-regression-report.md), [07-dr-recovery-and-backup-runbook.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/07-dr-recovery-and-backup-runbook.md), dan [08-migration-and-reconciliation-runbook.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/08-migration-and-reconciliation-runbook.md)) — **`STAGE 6 COMPLETE` · `DR_INFRA_PENDING` · `PRODUCTION = NOT READY` · `STOP BEFORE STAGE 7`**.
- **Stage 7 (Unified Release Candidate — `7.1`–`7.7` + `DEC-01`–`DEC-07` + Remediasi `R1`–`R8`):** `PRE-REGRESSION DOCS SYNCED (MENUNGGU 1X COMMIT-BOUND REGRESSION FINAL RC)` — Workstreams `7.1`–`7.7` disatukan pada worktree `chore/stage7-prod-sync-check` bersama remediasi `DEF-01`–`DEF-07` & `R1`–`R8` (migrasi `000004` revision-aware pending/staging & `R3` cap/crash-recovery/stale-job tests, `000005` `dr_security_outbox` + `drive:dr-deliver-journal` + `drive:dr-generate-manifest` pemisahan `online_checkpoint` vs `authoritative_incident_cutoff` & `R6` PG concurrency, `000006` `dr_recovery_interlocks` dual-interlock + `flock` cross-process + wipe `sessions`/`remember_token`/`dr_recovery_epoch`, `BackfillArchiveDocuments` `OFFICIAL_STATUSES`, Dokploy `always` vs `prodlike` `unless-stopped` ber-paritas `user: www-data` + `reverb-dr-wrapper.sh` `R5`, backup non-empty local staging `R4`, `SPJDIPA.xlsx`/`Folu.xlsx` preflight, serta revisi proposal Dev DB `:5435` `Q01`–`Q31` + RustFS `:9002`). Snapshot eksternal menjaga working tree bersih (`git_dirty: false`); hasil final commit-bound dicatat di laporan penerimaan eksternal (`CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`). **Status Resmi: `FASE 5/6: NOT AUTHORIZED` · `PRODUCTION READINESS: NOT READY / NO-GO` · `DR_INFRA_PENDING: OPEN` · `PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**.

