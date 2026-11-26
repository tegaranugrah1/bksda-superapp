# Stage 1 — Audit Sistem Aktual BKSDA Drive (Revisi 2)

- **Tanggal Audit:** 2026-11-26
- **Branch Aktif:** `feat/portal-soft-forest-redesign`
- **Git Commit Baseline:** `935e671bccc14a0a2f056c3d967b0e7344e873e8` (`935e671b`)
- **Status Dokumen:** Stage 1 Read-Only Audit (Revisi) — **Belum ada eksekusi test maupun perubahan aplikasi di tahap ini**
- **Prinsip Pengujian:** `Safe-First`, `Least Privilege`, `Fail-Closed`, `Multi-Office Isolation`, `Data Integrity`, `Modular`, `Repeatable`, `Auditable`, `Non-Destructive`, `Production-Safe`
- **Dokumen Pasangan:** [02-e2e-master-plan.md](./02-e2e-master-plan.md)

---

## 1. Reproducible Baseline: Git Commit & Perubahan Lokal `DRV-01` s.d. `DRV-19`

Seluruh audit ini berdiri di atas commit `935e671bccc14a0a2f056c3d967b0e7344e873e8` **ditambah** perubahan lokal remediasi audit Drive (`DRV-01`–`DRV-19`, tercatat di [docs/drive-issues-audit.md](file:///e:/bksda-superapp/docs/drive-issues-audit.md)) yang saat ini **belum di-commit**:

- **18 file termodifikasi (`M`):**
  - Backend (13 file): `ApplyEmployeeLifecycleCommand.php`, `PurgeDriveTrashCommand.php`, `DriveController.php`, `DriveShareController.php`, `AuditLogMiddleware.php`, `User.php`, `LocationController.php`, `Location.php`, `EmployeeAccessController.php`, `EmployeeController.php`, `Employee.php`, `DriveAccess.php`, `backend/routes/api.php`.
  - Frontend (5 file): `DriveFileList.tsx`, `DriveMoveDialog.tsx`, `DrivePreviewModal.tsx`, `DriveShareDialog.tsx`, `frontend/src/app/drive/page.tsx`.
- **3 file utama baru yang belum di-track (`??`):**
  - `backend/database/migrations/2026_11_26_000001_create_drive_stars_table.php`
  - `backend/tests/Feature/DriveAuditRemediationTest.php`
  - `docs/drive-issues-audit.md`
  *(Serta pembaruan artefak knowledge graph `graphify-out/` dan `frontend/AGENTS.md`.)*
- **Aturan Wajib:** Perubahan `DRV-01` s.d. `DRV-19` **tidak boleh dihapus atau ditimpa** selama penyiapan dan pelaksanaan pengujian E2E. Untuk reprodusibilitas lintas Stage, diff lokal baseline disarankan untuk dibekukan/di-commit terlebih dahulu atau dicatat sebagai referensi patch baseline.

---

## 2. Ringkasan Arsitektur BKSDA Drive Saat Ini

BKSDA Drive adalah subsistem penyimpanan awan berbasis **Laravel API + Next.js Web + PostgreSQL + RustFS (S3-compatible)**. Fitur Drive saat ini hanya tersedia di antarmuka web ([frontend/src/app/drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx) dan [s/[token]/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/s/%5Btoken%5D/page.tsx)) dan belum terdapat di aplikasi `mobile/`.

```text
[Browser Web Next.js]
   ├── /drive & /drive/s/[token]
   │      ├── API Request (/api/drive/* via rewrite proxy) ──▶ [Laravel Backend]
   │      │                                                        ├── Auth & Security: auth:sanctum + EnsureAccountSecure + AuditLogMiddleware
   │      │                                                        ├── RBAC Engine: DriveAccess.php (withRequestCache, WeakMap)
   │      │                                                        ├── Organisasi: bmn_locations <-> drive_units <-> kpg_employees
   │      │                                                        ├── IAM: users (role, access_modules, module_roles, permissions, is_active, 2FA)
   │      │                                                        └── Presigner: disk `drive_signer` (PUT/GET 15m/60m)
   │      └── Direct Upload (PUT single / multipart) & Download ──▶ [RustFS S3 Storage]
   │                                                                   ├── Bucket `bksda-drive` (disk `drive` & `drive_signer`)
   │                                                                   └── Bucket `bksda` (disk `s3` legacy: BMN photos/docs, CMS, foto profil)
```

### Integrasi Antar-Komponen & Storage Disks

| Komponen / Modul | Sumber Kode Utama | Storage Disk yang Dipakai | Hubungan ke BKSDA Drive |
|---|---|---|---|
| **Master Lokasi** | [Location.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Location.php), [LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php) | Metadata DB (`bmn_locations`) | Single Source of Truth 4 kantor (`balai`/`seksi` → `drive_units`) dan 22 lokasi level-2 (`room`/`resor` → `Location::syncDriveFolder()`). Update lokasi menyinkronkan folder & `DriveAccess::syncEmployeePlacement()`. |
| **Kepegawaian** | [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php), [Employee.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Models/Employee.php) | Foto profil: default disk (`s3` / `local`). Scan cuti: disk `local` (`cuti_scans/*`). | `store()` otomatis membuat `User` **nonaktif** (`is_active=false`, `@bksda.local`). `update()` menyinkronkan mutasi ke Drive. `destroy()`, `updateLifecycle()`, `employee:apply-lifecycle` mencabut akses & link publik Drive. `forceDestroy()` memeriksa `hasOperationalHistory()` (termasuk `drive_files` & `drive_folders`). |
| **IAM & Auth** | [EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php), [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php), [EnsureAccountSecure.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/EnsureAccountSecure.php) | Metadata DB (`users`, `personal_access_tokens`) | Hanya `super_admin` yang boleh mengubah akses IAM (`/employees/{id}/access`). Hook `User::updated` memanggil `DriveAccess::revokeInactiveUserAccess()` saat `is_active` → `false`. `EnsureAccountSecure` memblokir `403` jika akun/TMT nonaktif, `423` jika `must_change_password` atau wajib 2FA (`TWO_FACTOR_ENFORCE`). |
| **BKSDA Drive API** | [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php), [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php), [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) | `drive` (backend S3 ops) & `drive_signer` (presigned URL). Bucket `DRIVE_BUCKET`. | Rute di [routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php#L44-L128) memakai `auth:sanctum` **tanpa `module.access:drive`**, sehingga akun aktif yang tidak mencantumkan `'drive'` di `access_modules` tetap bisa mengakses *Drive Saya* dan Drive Kantor penempatannya. |
| **BMN** | `AssetController`, `AssetPhotoController`, `AssetDocumentController`, `PowerOfAttorneyController` | `config('filesystems.default')` (`s3`) dan `local` (`bmn/power-of-attorneys/ktp`) | Berbagi Master Lokasi (`bmn_locations`), `bmnClearance` saat penonaktifan pegawai, namun **tidak menyimpan dokumen di disk `drive`**. Tetap harus diverifikasi bahwa isolasi disk `drive` vs `s3` terjaga saat testing. |
| **DeReporting** | [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php#L716-L945) | **`drive`** (`units/balai-samarinda/dereporting/{slug}/...`) | Submit publik menulis file & `Ringkasan_Laporan.txt` ke disk `drive` (`source_module='dereporting'`, `unit_id=1`). `shareResponseFolder()` membagikan folder respons ke user/unit memakai pengecekan `DriveAccess::isDriveAdmin($user) \|\| form.created_by === $user->id`. |
| **AutoArchive (Cuti & Surat Tugas)** | [ArchiveOfficialDocument.php](file:///e:/bksda-superapp/backend/app/Jobs/ArchiveOfficialDocument.php), [BackfillArchiveDocuments.php](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php), [EmployeeLeaveRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Models/EmployeeLeaveRequest.php#L153), [AssignmentLetter.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Models/AssignmentLetter.php#L88) | Sumber: **`local`** → Tujuan: **`drive`** (`system_archive/{year}/{module}/{id}_{name}`) | **Temuan Audit Penting:** Pemanggilan `dispatchBestEffort` pada Surat Tugas & Cuti dan `dispatchSync` pada `drive:backfill-archive` melewatkan **`unit_id = null`** dan **`user_id = $userId`**. Akibatnya arsip resmi masuk ke namespace *Drive Saya* pembuat (`unit_id IS NULL`), ikut memotong kuota pribadi pegawai tsb, terdeteksi sebagai arsip pribadi di `inactive-owners`, dan memblokir `forceDestroy` (`422`) walaupun dokumen kedinasan seharusnya milik organisasi (`unit_id !== null`). |
| **Persuratan (`SuratMasuk` / `SuratKeluar`)** | `SuratMasukController.php`, `SuratKeluarController.php`, `SuratMasuk.php` | **`local`** | Terverifikasi **belum terhubung** ke disk `drive` maupun `ArchiveOfficialDocument` (tetap menggunakan `Storage::disk('local')`). |
| **Audit Log & Scheduler** | [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php), [routes/console.php](file:///e:/bksda-superapp/backend/routes/console.php) | Tabel `audit_logs` | Middleware hanya mencatat `POST`/`PUT`/`PATCH`/`DELETE` (melewati seluruh `GET` kecuali log manual di `DriveController::downloadUrl(?download=1)`). Scheduler: `app:monitor-health` (5m), `drive:cleanup-uploads` (1h), `drive:purge-trash` (02:00), `employee:apply-lifecycle` (00:01). |

---

## 3. Discovery Organisasi & Potret Lingkungan Dev Lokal

Hasil query **read-only** terhadap PostgreSQL lokal (`127.0.0.1:5435`, DB `bksda_superapp`) dan RustFS (`127.0.0.1:9002`):

- **Kantor Aktif (4):** Balai BKSDA Samarinda (`unit_id=1`, `balai`, `100 GB`), SKW I Berau (`unit_id=2`, `seksi`, `50 GB`), SKW II Tenggarong (`unit_id=3`, `seksi`, `50 GB`), SKW III Balikpapan (`unit_id=4`, `seksi`, `50 GB`). Nonaktif: **0**.
- **Resort Aktif (14):** `resor_01`–`resor_04` (di bawah SKW I), `resor_05`–`resor_09` (di bawah SKW II), `resor_10`–`resor_14` (di bawah SKW III). Seluruhnya berstatus **`is_restricted = true`**. Nonaktif: **0**.
- **Ruangan Balai Aktif (8):** `urusan_evlab`, `urusan_ikn`, `ruang_tu` (Urusan Kepegawaian), `ruang_keuangan` (Urusan Keuangan), `urusan_perlindungan`, `ruang_pevh` (Urusan Program dan Perencanaan), `ruang_teknis` (Urusan Teknis), `urusan_umum_dan_perlengkapan`. Seluruhnya saat ini **`is_restricted = false`**. Nonaktif: **0**.
- **Total Lokasi Aktif di `bmn_locations`:** **26 lokasi**.
- **Inkonsistensi Minor Sumber Seeder:** Di `BksdaConstants::RESORS`, `resor_14` bernama `'Resor 14. Ibu Kota Nusantara (IKN)'`, sedangkan di DB & `BmnMasterDataSeeder.php` bernama `'Resor 14. Ibu Kota Nusantara'`. Penanda kanonik tetap `code = 'resor_14'` dan `location_id`.

### Potret & Batasan Infrastruktur Lokal Saat Ini

- **Docker Engine (`29.4.0`) & Compose (`v5.1.1`) tersedia dan berjalan:** Saat ini container dev yang aktif adalah `bksda-db` (`postgres:15-alpine`, `127.0.0.1:5435`), `bksda-rustfs` (`rustfs/rustfs:latest`, `127.0.0.1:9002–9003`), `bksda-pgadmin` (`127.0.0.1:5050`), serta beberapa container proyek lain. **Service dev ini tidak boleh dihentikan/direstart untuk pengujian E2E.**
- **Kondisi DB Dev (`bksda_superapp`):**
  - Belum ada DB khusus E2E; PostgreSQL `bksda-db` baru berisi `bksda_superapp` dan `postgres`.
  - RustFS `bksda-rustfs` baru berisi 1 bucket (`bksda`); belum ada bucket `bksda-drive` maupun `bksda-drive-e2e`.
  - DB dev memiliki **1 pending migration** (`2026_11_26_000001_create_drive_stars_table`), baru memiliki `1` folder root organisasi di `drive_folders`, `0` row `drive_files`, `0` row `drive_unit_members`, `1` pegawai aktif `unmapped` (`location_id = NULL`), `2` akun `super_admin` (`modules=["kepegawaian","bmn","inventory","dereporting","surat"]`), `0` user dengan modul `drive`, dan `11.268` row `audit_logs`.
  - **`.env` Dev Berbahaya Jika Terbawa ke E2E:** `STORAGE_PUBLIC_ENDPOINT` pada `.env` dev menunjuk ke **`https://storage.bksdakaltim.web.id`** (produksi).
- **Temuan Konfigurasi Frontend E2E ([frontend/next.config.ts](file:///e:/bksda-superapp/frontend/next.config.ts) & [frontend/src/lib/api.ts](file:///e:/bksda-superapp/frontend/src/lib/api.ts)):**
  1. `next.config.ts` L6–7 mengunci CSP `connect-src` dev hanya pada port `:8000`, `:9000`, `:9002`. Menjalankan RustFS E2E di port terpisah (mis. `:9012`) akan **diblokir CSP browser** saat upload presigned PUT jika tidak diparameterisasi untuk mode E2E non-production.
  2. `next.config.ts` belum mengatur `distDir: process.env.NEXT_DIST_DIR || '.next'`, sehingga menjalankan server Next.js E2E (`:3001`) paralel dengan dev (`:3000`) berisiko menimpa folder `.next`.
  3. `api.ts` L48–64 mengubah setiap `NEXT_PUBLIC_API_URL` ber-host `localhost`/`127.0.0.1` menjadi same-origin `"/api"`, yang diteruskan oleh `rewrites()` di `next.config.ts` L74–84 menggunakan `NEXT_PUBLIC_BACKEND_URL`. Maka kedua env var (`NEXT_PUBLIC_BACKEND_URL` **dan** `NEXT_PUBLIC_API_URL`) harus sama-sama mengarah ke backend E2E `:8001`!

---

## 4. Audit Menyeluruh `DriveAccess::isDriveAdmin()` & Existing RBAC Model

Saat ini RBAC Drive terbagi ke 7 lapisan (`users.role`, `users.module_roles`, `drive_unit_members.role`, auto-match `kpg_employees.location_id`, `drive_shares` internal, `drive_shares` publik, dan creator ownership `user_id`).

Hasil grep seluruh workspace menemukan **20 call sites backend** dan **6 referensi frontend** untuk `isDriveAdmin`:

| Lokasi File & Baris | Fungsi / Perilaku Saat Ini | Dampak Jika Scope Admin Kantor Diterapkan (`GAP-01` & `GAP-02`) |
|---|---|---|
| `DriveAccess.php:136–153` | Definisi `isDriveAdmin($user)`: `true` bila `role === 'super_admin'`, atau `drive ∈ access_modules` dan (`module_roles['drive'] === 'admin'` **atau `empty($moduleRoles)`** atau `isAdminFor('drive')`). | **Fallback `empty($moduleRoles)` berbahaya:** akun legacy yang cuma diberi `access_modules=['drive']` tanpa `module_roles` otomatis menjadi Admin Drive global. Harus diaudit di prod dan disiapkan migration script sebelum fallback dihapus. |
| `DriveAccess.php:157` | `unitRole()`: jika `isDriveAdmin($user)` → langsung return `'manager'` pada **seluruh** `DriveUnit`. | Melanggar batas kantor: Admin Drive global langsung jadi `manager` di Balai, SKW I, SKW II, dan SKW III sekaligus. |
| `DriveAccess.php:241, 348` | `checkFolderAccess()` & `checkFileAccess()`: jika `isDriveAdmin($user)` → langsung `return true` tanpa mengecek `$folder->unit_id` atau `$file->unit_id`. | Membuka akses **penuh tanpa batas** atas seluruh folder/file *Drive Saya* (`unit_id === null`) milik seluruh pegawai aktif (`GAP-02`). |
| `DriveController.php:833, 1013` | `completeUpload()` & `abortUpload()`: `isDriveAdmin` boleh membatalkan/menyelesaikan upload milik user lain (termasuk upload pribadi `unit_id === null`). | Perlu dibatasi ke `super_admin` / scope unit yang sah untuk item unit, tidak boleh menyentuh upload pribadi orang lain. |
| `DriveController.php:1366, 1372, 1465, 1473, 1482` | `moveFile()` & `moveFolder()`: `isDriveAdmin` boleh memindahkan file/folder antar ruang, keluar dari folder terbatas, dan memindahkan root folder ber-`location_id`. | Untuk Admin Kantor: boleh hanya di dalam `unit_id` kantornya (tidak boleh memindahkan folder organisasi ke kantor lain atau keluar hierarki ke *Drive Saya*). Pemindahan antar-kantor / root `location_id` harus dibatasi ke `super_admin` atau sesuai kebijakan. |
| `DriveController.php:1571` | `assignManager()`: hanya izinkan `isDriveAdmin($user)`. | Menolak Unit Manager (`403`), padahal dalam target model Admin Kantor berhak menunjuk/mencabut Manager Resort dalam kantornya sendiri (dan dilarang di kantor lain). |
| `DriveController.php:1638, 1698` | `listInactivePersonalOwners()` & `handoverPersonalDrive()`: hanya cek `isDriveAdmin($user)`, menampilkan & memindahkan arsip seluruh pegawai nonaktif lintas semua unit. | Target model: Super Admin melihat/menangani global; Admin Kantor hanya melihat & menangani pegawai nonaktif yang berada dalam scope kantornya dengan validasi tujuan unit juga dalam scope-nya. |
| `DriveController.php:1830` | `transferOwnership()`: `isDriveAdmin` dapat mengalihkan ownership file/folder siapa pun (termasuk *Drive Saya* pribadi aktif!). | Admin Kantor & Super Admin tidak boleh sewenang-wenang mengambil/mengalihkan ownership *Drive Saya* pegawai **aktif**. |
| `DriveShareController.php:54, 57, 206, 210` | `createShare()` (public link & restricted public link) dan `deleteShare()` (revoke `manager` share atau share apapun). | Harus dipisah: `super_admin` global, Admin Kantor ter-scope di kantornya, dan `Manager Resort` tidak otomatis berhak membuat public link pada folder terbatas (`GAP-03`). |
| `FormBuilderController.php:918` | `shareResponseFolder()` (modul **DeReporting**): `if (! DriveAccess::isDriveAdmin($user) && form.created_by !== $user->id)`. | Menunjukkan `isDriveAdmin()` juga dipakai oleh modul eksternal! Perubahan definisi `isDriveAdmin` wajib memelihara kompatibilitas DeReporting Balai (`unit_id = 1`). |
| `frontend/src/app/drive/page.tsx:150, 635, 723` & `DriveFileList.tsx:75, 150, 329` | Hitung `isDriveAdmin` di client-side (meniru fallback `Object.keys(modRoles).length === 0`) untuk menampilkan tombol `"Arsip Nonaktif"` & menu `"Atur Admin Resor"`. | **Migration Plan Impact:** Saat Admin Kantor ber-scope diterapkan, backend perlu mengirimkan capability flags per unit/global (mis. `can_manage_unit`, `can_assign_manager`, `can_handover`) agar UI tidak hanya mengandalkan `module_roles.drive === 'admin'`. |

### Rencana Migrasi Akun Existing Sebelum Mengubah Fallback `isDriveAdmin`
- Saat ini di DB dev: tidak ada user non-`super_admin` yang memiliki `'drive'` di `access_modules`.
- Namun sebelum Stage 3B/3C menghapus fallback `empty($moduleRoles)` atau mengubah arti `module_roles['drive'] = 'admin'`, wajib disiapkan audit query + migrasi data untuk memeriksa akun production mana pun yang memiliki `'drive'` di `access_modules` tanpa `module_roles['drive']` atau dengan `role = 'admin'`, memetakan siapa yang tetap menjadi `Super Admin` / `Admin Kantor` tertentu ke tabel `drive_unit_members`, dan menjaga kompatibilitas tanpa menurunkan akses sah secara mendadak.

---

## 5. Daftar Gap & Perbedaan vs Target Kebutuhan Multi-Kantor

| ID | Klasifikasi | Kondisi Aktual vs Kebutuhan Target | Dampak & Penanganan pada E2E |
|---|---|---|---|
| **`GAP-01`** | **P0/P1 Architectural Gap** | `isDriveAdmin()` masih global; `drive_unit_members` (`manager`) terisolasi per unit tetapi belum punya API/UI manajemen anggota dan ditolak `403` pada `assignManager`, `deleteShare(manager)`, `inactive-owners`, `handover-personal`. | **Keputusan Disetujui:** Stage 2–3A menjalankan **AS-IS Characterization Test** memakai `drive_unit_members: manager` untuk 4 Admin Kantor (membuktikan isolasi lintas-kantor sekaligus mendokumentasikan aksi ter-scope yang masih `403` sebagai gap), lalu masuk **Stage 3B Approval & Remediation** sebelum **Stage 3C TO-BE Acceptance Test**. |
| **`GAP-02`** | **P1 Privacy Gap** | `DriveAccess.php:241,348` memberi `isDriveAdmin` bypass penuh membaca & menulis *Drive Saya* (`unit_id === null`) milik pegawai aktif tanpa mekanisme handover, exceptional reason, batas waktu, atau audit `GET` preview. | Diuji di Stage 3A (AS-IS mencatat perilaku bypass aktual pada listing/search/preview/download/ZIP/share/move/rename/delete/presign) dan diperbaiki/diverifikasi di Stage 3B–3C sesuai kebijakan privasi *Drive Saya* & desain break-glass opsional. |
| **`GAP-03`** | **P1 Authorization & Policy Gap** | `DriveShareController.php:51–56` hanya mengecek `unitRole === 'manager'`, bukan `drive_shares.role = 'manager'` (Manager Resort). Secara kebijakan baru, Manager Resort **tidak otomatis** berhak mempublikasikan dokumen di folder terbatas. | Diuji di Stage 3A & 3C agar kebijakan siapa berhak buat/cabut link publik (Super Admin, Admin Kantor per scope, larangan Manager Resort & lintas-kantor pada restricted) tervalidasi eksplisit. |
| **`GAP-04`** | **P1 Lifecycle Lokasi Gap** | Lokasi nonaktif (`bmn_locations.is_active = false`) tidak mengunci operasi baca/tulis/upload/share di folder Drive terkait. | Diuji di Fase 02/06 (Stage 3A mencatat gap) dan ditindaklanjuti di Stage 3B/Stage 6 dengan kebijakan blokir operasi normal + akses arsip administratif baca/handover yang sah. |
| **`GAP-05`** | **P1 Test Infrastructure Gap** | `drive-security-ui.playwright.cjs` & `drive-agentic-root.playwright.cjs` ternyata HTML mock offline (`page.setContent`); `location-hierarchy-drive-sync.playwright.cjs` berjalan di DB dev; `.env` lokal menunjuk ke `STORAGE_PUBLIC_ENDPOINT` produksi; `next.config.ts` butuh knob `distDir` & CSP non-prod E2E. | Diselesaikan lewat **Stage 2 — Docker Compose & Environment E2E Terisolasi Penuh** + `E2eSafetyGuard` fail-closed + Layer 3 Playwright live penuh tanpa mock. |
| **`GAP-06`** | **P2 Contract & Presign Gap** | (a) File `0 B` ditolak `422` (`min:1`). (b) Duplicate filename diizinkan (UUID `s3_key`). (c) **Presigned URL residual window:** GET (60m/15m) & PUT (2 jam) masih dapat dipakai langsung ke RustFS setelah permission dicabut hingga TTL habis. (d) Login limiter (`30/mnt per IP`, `5/mnt per username|IP`) memengaruhi 41 akun simultan di loopback. | Diuji eksplisit di Fase 04, 07, 11, dan didokumentasikan opsi mitigasi TTL (kandidat 5 menit dengan mempertimbangkan file besar/multipart) atau authenticated download gateway. |

---

## 6. Inventarisasi Existing Test Coverage & Celah Pengujian

### A. Existing Coverage
- **Backend PHPUnit Feature & Unit teraudit (`SQLite :memory:` + `Storage::fake`):** **101 metode test Feature + 10 metode test Unit = 111 metode test** pada 16 file terkait Drive/IAM/Lokasi/Lifecycle (`DriveTest` [4], `DriveShareTest` [4], `DriveSecurityAndIntegrityTest` [8], `DriveHierarchicalResorRBACTest` [10], `DriveDeepRootSecurityTest` [5], `DriveRootConcurrencyAndMultipartTest` [5], `DriveLayoutAndSecurityRegressionTest` [28], `DriveZipDownloadTest` [4], `DriveAuditRemediationTest` [11], `LocationHierarchyAndDriveSyncTest` [6], `EmployeeAccessLifecycleTest` [5], `EmployeeLifecycleScheduleTest` [3], `DeReportingDriveIntegrationTest` [4], `AutoArchiveTest` [4], ditambah `tests/Unit/StorageBucketPolicyTest.php` [1] dan `tests/Unit/UserPermissionFallbackTest.php` [9]). *(Dari keseluruhan repository backend saat baseline: **624 metode Feature** di 63 file + **14 metode Unit** di 5 file = **638 metode PHPUnit**.)*
- **Catatan Penting Perhitungan:** **Jumlah metode PHPUnit tidak sama dengan jumlah skenario aktual** (beberapa metode menjalankan beberapa skenario dalam satu fungsi, sedangkan matriks 26 lokasi, integrasi PostgreSQL+RustFS nyata, dan browser full-stack belum teruji).
- **Frontend Playwright (3 file):** Hanya [location-hierarchy-drive-sync.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/location-hierarchy-drive-sync.playwright.cjs) yang live full-stack (di DB dev); [drive-security-ui.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/drive-security-ui.playwright.cjs) & [drive-agentic-root.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/drive-agentic-root.playwright.cjs) hanyalah mock `page.setContent(...)`.

### B. Fitur Eksisting yang Belum Memiliki Test Memadai
1. Matriks penuh **26 lokasi** (seluruh 4 kantor + seluruh 14 resort + seluruh 8 ruangan Balai via rotasi penempatan) pada seluruh endpoint, bukan hanya folder listing.
2. Integrasi nyata **PostgreSQL + RustFS** (presigned PUT/GET, multipart nyata, SHA-256 checksum, private bucket anti-anonim, `FOR UPDATE` & `RESTRICT` FK nyata, orphan scan).
3. Lifecycle Admin Kantor & Manager Resort (mutasi Admin Kantor ke kantor lain/resort, nonaktif/pensiun/hapus Admin Kantor, last admin loss & recovery, reaktivasi mantan admin tidak menghidupkan role admin lama, handover lintas-kantor).
4. Edge case presigned URL & upload in-flight (GET/PUT/part/complete/ZIP URL yang terbit sebelum mutasi/demosi/nonaktif/restricted, residual access window).
5. Lokasi nonaktif/reaktivasi, penghapusan lokasi vs guard orphan, parent-child invalid, restore restricted folder ketika parent hilang, rotasi seluruh 8 ruangan Balai & toggle restricted per jenis lokasi.
6. Integrasi lintas modul dengan IAM 2FA aktif, user tanpa modul `drive` pada `access_modules`, AutoArchive (`cuti`/`surat_tugas`), DeReporting, dan BMN.
7. Browser full-stack nyata pada `/drive` & `/drive/s/[token]` untuk semua kantor & resort + desktop/mobile (`360×800`, `440×956`).
8. Concurrency paralel nyata, performance baseline (5/10/20/41 user), dan Disaster Recovery (fault injection RustFS/PG + backup-restore terisolasi dengan manifest & checksum).

---

## 7. Audit Fitur yang Belum Diimplementasikan (`NOT_IMPLEMENTED` & `PARTIAL`)

| Fitur (Bagian 9 & 13) | Status | Bukti Source Code | Risiko | Catatan Penanganan |
|---|---|---|---|---|
| Admin Kantor ber-scope (`assignManager`, scoped handover, API `drive_unit_members`) | `PARTIAL` / `REQUIREMENT_GAP` | `DriveAccess.php` global; belum ada rute `drive_unit_members` | **P0/P1** | Uji AS-IS (`Stage 3A`) → Remediasi (`Stage 3B`) → Uji TO-BE (`Stage 3C`) |
| Blokir akses langsung Super Admin ke *Drive Saya* pegawai aktif + exceptional break-glass | `REQUIREMENT_GAP` | `DriveAccess.php:241,348` | **P1** | Uji AS-IS (`Stage 3A`) → Remediasi (`Stage 3B`) → Uji TO-BE (`Stage 3C`) |
| AutoArchive unit scope (`ArchiveOfficialDocument` mengisi `unit_id = null` ke namespace pribadi) | `PARTIAL` / `REQUIREMENT_GAP` | `ArchiveOfficialDocument.php`, `EmployeeLeaveRequest.php:159`, `AssignmentLetter.php:88` | **P1** | Catat di Fase Cross-Module & evaluasi perbaikan agar arsip resmi tidak terhitung milik pribadi |
| Kebijakan lokasi nonaktif mengunci folder Drive | `NOT_IMPLEMENTED` | `DriveAccess.php` tidak cek `location.is_active` | **P1** | Uji AS-IS → Ajukan di `Stage 3B` |
| Audit log preview/unauthorized GET & actual object download | `PARTIAL` | `AuditLogMiddleware` skip `GET`; hanya ada issuance log saat `?download=1` | **P2** | Bedakan *Download URL Issuance* vs *Actual Download*; catat kebutuhan gateway/S3 log |
| Kuota per pegawai & per kantor (UI/API management) | `PARTIAL` | Kolom & enforcement ada; belum ada endpoint/UI pengubah kuota | **P2** | Backlog manajemen kuota |
| Public sharing policy per kantor | `NOT_IMPLEMENTED` | Hanya env global `DRIVE_PUBLIC_SHARE` | **P2** | Catat `REQUIREMENT_GAP` di Fase 11 |
| Backup & restore otomatis terintegrasi | `NOT_IMPLEMENTED` | Belum ada command/script di repo | **P2** | Fase 20 pakai `pg_dump`/`pg_restore` + sinkronisasi RustFS di env DR E2E |
| Storage monitoring bucket RustFS | `NOT_IMPLEMENTED` | `HealthMonitorCommand` hanya cek disk OS lokal | **P2** | Backlog infrastruktur |
| Malware scanning | `NOT_IMPLEMENTED` | Hanya blocklist ekstensi + MIME allowlist + tag scan | **P2** | Catat `REQUIREMENT_GAP` di Fase 19 |
| Retention policy arsip aktif/nonaktif | `PARTIAL` | Baru ada retensi sampah 30 hari (`drive:purge-trash`) | **P3** | Backlog tata kelola |
| Copy file/folder, Upload folder, Download multiple non-ZIP, Public folder link, Recent files, Shared by me, Thumbnail, Server-side sort | `NOT_IMPLEMENTED` | Tidak ada route/method di `DriveController`/`DriveShareController` & UI | **P3** | Wajib bertanda `NOT_IMPLEMENTED`, dilarang fake PASS |
| File version history, Resumable upload lintas-reload, Sharing notification, File locking, Duplicate file detection (content hash) | `NOT_IMPLEMENTED` | Belum ada tabel/logika di sistem | **P3** | Masuk backlog rekomendasi |

---

## 8. Risiko Keamanan & Integritas Data Teridentifikasi

| ID Risiko | Severity | Deskripsi Risiko (Verified) | Mitigasi |
|---|---|---|---|
| **`RSK-01`** | **P0** | **`STORAGE_PUBLIC_ENDPOINT` di `.env` dev mengarah ke domain produksi** & belum ada isolasi DB/bucket E2E. | Isolasi penuh via Docker Compose E2E (`bksda-e2e-db`, `bksda-e2e-rustfs`), user PG least-privilege `bksda_e2e`, `E2eSafetyGuard` runtime, & zero dev credentials. |
| **`RSK-02`** | **P0** | **`DriveAccess::isDriveAdmin()` bersifat global & memiliki fallback `empty($moduleRoles)`**, berisiko membuka eskalasi lintas-kantor. | Uji AS-IS terlebih dahulu lalu perbaiki di gerbang **Stage 3B** sebelum Stage 3C dilanjutkan. |
| **`RSK-03`** | **P1** | **Super Admin dapat mengakses langsung isi *Drive Saya* pegawai aktif** tanpa prosedur handover/break-glass maupun log `GET` preview. | Uji pada semua jalur (list/search/preview/download/ZIP/share/move/rename/delete/presign), tangani di Stage 3B. |
| **`RSK-04`** | **P1** | **Lokasi nonaktif (`is_active=false`) tidak memblokir operasi Drive.** | Uji di Fase 02/06 dan usulkan remediasi kebijakan di Stage 3B. |
| **`RSK-05`** | **P1** | **AutoArchive Cuti/Surat Tugas (`unit_id = null`, `user_id = $userId`)** memakan kuota pribadi pegawai & menghalangi `forceDestroy`. | Audit di Fase Cross-Module & usulkan penyesuaian scoping unit/sistem arsip. |
| **`RSK-06`** | **P1** | **Residual access window Presigned URL (PUT 2h, GET 60m, Public 15m):** URL yang terbit sebelum mutasi/revoke tetap bisa dipakai langsung ke RustFS sampai TTL habis. | Uji pembuktian langsung di Fase 07/11/18 + evaluasi TTL 5 menit / download gateway dengan memperhitungkan file besar & multipart. |
| **`RSK-07`** | **P1** | **Manager Resort (`drive_shares: manager`) vs kebijakan public link:** saat ini ditolak `403`, dan tidak boleh dibuka tanpa kebijakan tegas. | Tetapkan kebijakan eksplisit di master plan & validasi pada Fase 05/11/14. |
| **`RSK-08`** | **P2** | **Auditor & Monitoring Blindspot:** `GET` preview, unauthorized `GET`, dan actual RustFS download vs URL issuance tidak tercatat di `audit_logs`. | Dokumentasikan di Fase 22 + evaluasi storage access log / download gateway. |
| **`RSK-09`** | **P2** | **`next.config.ts` CSP (`connect-src`) dan `distDir`** belum diparameterisasi untuk mode E2E non-production pada port `:3001` & RustFS `:9012`. | Minta persetujuan penambahan env knob non-production saja di `next.config.ts` saat penyiapan Stage 2/4. |
| **`RSK-10`** | **P2** | **Playwright UI test Drive lama memakai HTML mock** (`page.setContent`) sehingga tidak mendeteksi regresi aplikasi nyata. | Bangun Layer 3 Playwright Live Full-Stack pada infrastruktur E2E terisolasi. |
| **`RSK-11`** | **P2** | **Rate limiter login (`30/mnt per IP`, `5/mnt per username|IP`)** tetap aktif; pengujian paralel 41 akun dari loopback perlu manajemen sesi yang sah tanpa mematikan limiter. | Verifikasi `429` di Fase 04, lalu gunakan pacing/token sesi terkelola pada fase lain. |
