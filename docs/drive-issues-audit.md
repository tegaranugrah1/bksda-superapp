# Audit Temuan Masalah — Modul BKSDA Drive

- **Tanggal Audit:** 2026-11-26
- **Cakupan:** Halaman web `http://localhost:3000/drive` (`frontend/src/app/drive/**`), API Drive (`backend/app/Http/Controllers/Api/DriveController.php`, `DriveShareController.php`), otorisasi (`DriveAccess.php`), serta integrasinya dengan modul **Kepegawaian**, **IAM**, **Master Lokasi (BMN)**, dan penyimpanan objek **RustFS (S3)**. *(Catatan: modul BKSDA Drive belum memiliki layar di `mobile/src`.)*
- **Status:** Selesai Diperbaiki & Terverifikasi (2026-11-26) — seluruh `DRV-01` s.d. `DRV-18` diperbaiki penuh; `DRV-19` diperbaiki pada Audit Log, inline audio preview, dan fallback URL lokal (pratinjau dokumen Office `DOCX`/`XLSX`/`PPTX` di browser ditunda sesuai prinsip YAGNI karena memerlukan konverter eksternal).

---

## Ringkasan Temuan

### Berdasarkan Kategori

| Kategori | Rentang ID | Jumlah | Status |
|---|---|---:|---|
| 1. Saat Pegawai Pindah / Mutasi | `DRV-01` – `DRV-04` | 4 | 4 Diperbaiki |
| 2. Saat Pegawai Dinonaktifkan | `DRV-05` – `DRV-07` | 3 | 3 Diperbaiki |
| 3. Saat Pegawai Dihapus | `DRV-08` – `DRV-10` | 3 | 3 Diperbaiki |
| 4. Operasional, UI, Keamanan & Performa Lainnya | `DRV-11` – `DRV-19` | 9 | 8 Diperbaiki, 1 Sebagian (YAGNI Office) |
| **Total** | | **19** | **18 Penuh + 1 Sebagian** |

### Berdasarkan Tingkat Keparahan

| Keparahan | ID Temuan | Jumlah | Status |
|---|---|---:|---|
| Kritis | `DRV-09` | 1 | Diperbaiki |
| Kritis / Tinggi | `DRV-05` | 1 | Diperbaiki |
| Tinggi | `DRV-01`, `DRV-04`, `DRV-06`, `DRV-08`, `DRV-17` | 5 | Diperbaiki |
| Sedang | `DRV-02`, `DRV-03`, `DRV-07`, `DRV-10`, `DRV-11`, `DRV-12`, `DRV-13`, `DRV-15`, `DRV-16`, `DRV-18` | 10 | Diperbaiki |
| Rendah | `DRV-14`, `DRV-19` | 2 | `DRV-14` Diperbaiki, `DRV-19` Sebagian |
| **Total** | | **19** | **Selesai** |

---

## 1. Masalah Saat Pegawai Pindah / Mutasi (Unit, Ruangan, atau Resor)

### `DRV-01` — Tautan publik buatan pegawai di unit/resor lama tidak ikut dicabut saat mutasi
- **Keparahan:** Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Support/Security/DriveAccess.php` (`syncEmployeePlacement`, `revokeUserOrgSharesAndFolderOwnership`)
- **Kondisi Sebelumnya:**
  Pada skenario mutasi (`$unitChanged || $locChanged`), method `revokeUserOrgSharesAndFolderOwnership()` hanya menghapus `drive_shares` di mana pegawai tercatat sebagai **penerima** (`user_id`), tidak mencabut tautan **publik** (`share_type = 'public'`, `created_by`) atas berkas milik unit/resor/lokasi lama.
- **Perbaikan:**
  `revokeUserOrgSharesAndFolderOwnership()` kini mencabut juga `drive_shares` bertipe `public` (`created_by = $userId`) untuk berkas-berkas pada unit/lokasi/resor lama.

---

### `DRV-02` — Kepemilikan berkas (`drive_files.user_id`) di unit/resor lama tidak ikut dialihkan saat mutasi
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Support/Security/DriveAccess.php` (`revokeUserOrgSharesAndFolderOwnership`)
  - `backend/app/Modules/Bmn/Models/Location.php` (`resolveSystemOwnerId`)
- **Kondisi Sebelumnya:**
  Saat mutasi atau penonaktifan, `revokeUserOrgSharesAndFolderOwnership()` hanya mengalihkan `drive_folders.user_id` dan belum mengalihkan `drive_files.user_id` milik organisasi, serta `resolveSystemOwnerId()` belum mengecualikan ID user yang sedang dinonaktifkan/dipindahkan.
- **Perbaikan:**
  Kepemilikan `drive_files.user_id` pada cakupan unit/lokasi lama atau seluruh item organisasi saat nonaktif ikut dialihkan ke `Location::resolveSystemOwnerId($userId)` (memprioritaskan `super_admin` aktif selain `$userId`).

---

### `DRV-03` — Mutasi massal akibat pemindahan Master Lokasi tidak menyinkronkan penuh akses Drive
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Modules/Bmn/Controllers/LocationController.php` (`update`)
- **Kondisi Sebelumnya:**
  Pembaruan lokasi tingkat Balai/Seksi mengubah `satuan_kerja` pegawai via mass query tanpa `DriveAccess::syncEmployeePlacement()`, sedangkan relokasi Ruangan/Resor hanya mengirim `drive_unit_id` tanpa `satuan_kerja` / `resor` lama.
- **Perbaikan:**
  Cabang Balai/Seksi memicu `DriveAccess::syncEmployeePlacement()` + `clearCache()` saat `drive_unit_id` berubah; cabang Ruangan/Resor mengirim konteks `drive_unit_id`, `satuan_kerja`, dan `resor` lama secara presisi tanpa memutus akses atas folder resor yang ikut pindah.

---

### `DRV-04` — Penunjukan ulang Admin/Manager Resor tidak mencabut akses Manager sebelumnya
- **Keparahan:** Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`assignManager`)
  - `backend/app/Http/Controllers/Api/DriveShareController.php` (`deleteShare`)
- **Kondisi Sebelumnya:**
  `assignManager()` menunjuk Manager baru tanpa menghapus entri `drive_shares` dengan `role = 'manager'` milik manager sebelumnya pada folder tersebut.
- **Perbaikan:**
  `assignManager()` dijalankan dalam transaksi DB dengan menghapus `drive_shares` (`share_type = 'internal'`, `role = 'manager'`) milik user lain pada folder tersebut terlebih dahulu, plus `DriveAccess::clearCache()`, dan `deleteShare()` membatasi pencabutan manager folder khusus bagi Admin Drive.

---

## 2. Masalah Saat Pegawai Dinonaktifkan (Pensiun, Keluar, TMT Otomatis, atau via IAM)

### `DRV-05` — Penonaktifan otomatis per TMT (`employee:apply-lifecycle`) tidak menyinkronkan Drive
- **Keparahan:** Kritis / Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Console/Commands/ApplyEmployeeLifecycleCommand.php`
  - `backend/app/Support/Security/DriveAccess.php` (`revokeInactiveUserAccess`)
  - `backend/app/Http/Controllers/Api/DriveShareController.php` (`resolveActivePublicShare`)
- **Kondisi Sebelumnya:**
  Scheduler `employee:apply-lifecycle` menonaktifkan pegawai/user dan menghapus token Sanctum tanpa membersihkan keanggotaan Drive, link publik, maupun kepemilikan folder/file organisasi. `resolveActivePublicShare()` juga belum memblokir tautan buatan pembuat nonaktif sebelum cron jalan.
- **Perbaikan:**
  Ditambahkan `DriveAccess::revokeInactiveUserAccess($user)` yang dipanggil pada hook `User::updated` (ketika `is_active` menjadi `false`) dan secara eksplisit di `ApplyEmployeeLifecycleCommand`. Sebagai pertahanan berlapis, `resolveActivePublicShare()` menolak 404 jika pembuat tautan nonaktif atau melewati TMT.

---

### `DRV-06` — Penonaktifan akun lewat modul IAM dan middleware `EnsureAccountSecure` tidak menyinkronkan Drive
- **Keparahan:** Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Models/User.php` (`booted`)
  - `backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php` (`update`)
  - `backend/app/Http/Middleware/EnsureAccountSecure.php`
- **Kondisi Sebelumnya:**
  Penonaktifan akun user di IAM maupun oleh `EnsureAccountSecure` tidak memicu pembersihan keanggotaan dan share Drive.
- **Perbaikan:**
  Hook `User::updated` otomatis memanggil `DriveAccess::revokeInactiveUserAccess()` saat `is_active` diubah ke `false`, dan `EmployeeAccessController::update()` turut memanggilnya eksplisit di dalam transaksi.

---

### `DRV-07` — Berkas di "Drive Saya" milik pegawai nonaktif terjebak tanpa mekanisme handover
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`listInactivePersonalOwners`, `handoverPersonalDrive`)
  - `backend/routes/api.php`, `frontend/src/app/drive/page.tsx`
- **Kondisi Sebelumnya:**
  Admin Drive tidak punya cara meninjau atau mengambil alih berkas di *Drive Saya* (`unit_id IS NULL`) milik pegawai nonaktif.
- **Perbaikan:**
  Ditambahkan endpoint admin `GET /api/drive/admin/inactive-owners` dan `POST /api/drive/admin/handover-personal` (pengecekan kuota atomik, memindahkan pohon folder/file pribadi ke folder `"Arsip Drive - ..."` pada penerima aktif/unit terbatas, serta mencabut share lama) beserta modal UI **"Arsip Nonaktif"** di `/drive`.

---

## 3. Masalah Saat Pegawai Dihapus (Soft Delete & Hapus Permanen)

### `DRV-08` — Soft delete pegawai (`EmployeeController::destroy`) tidak mencabut akses dan tautan publik Drive
- **Keparahan:** Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php` (`destroy`)
- **Kondisi Sebelumnya:**
  Soft delete pegawai hanya menonaktifkan user dan mencabut token, tanpa memanggil pembersihan Drive.
- **Perbaikan:**
  `EmployeeController::destroy()` kini memanggil `DriveAccess::revokeInactiveUserAccess($user)` di dalam transaksi database bersama penonaktifan akun.

---

### `DRV-09` — Hapus permanen pegawai (`EmployeeController::forceDestroy`) berisiko error 500 akibat FK `ON DELETE RESTRICT`
- **Keparahan:** Kritis | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Modules/Kepegawaian/Models/Employee.php` (`hasOperationalHistory`)
  - `backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php` (`forceDestroy`)
- **Kondisi Sebelumnya:**
  `hasOperationalHistory()` tidak mengecek `drive_files` dan `drive_folders`, sehingga `$targetUser->forceDelete()` menabrak FK `restrictOnDelete()` dan melempar SQL error 500.
- **Perbaikan:**
  `Employee::hasOperationalHistory()` kini mengecek `drive_files` dan `drive_folders` sehingga `forceDestroy()` menolak dengan HTTP `422` yang aman. Untuk pegawai tanpa arsip Drive, `forceDestroy()` membersihkan sesi `DriveUpload` dan memanggil `revokeInactiveUserAccess()` sebelum `$targetUser->forceDelete()`.

---

### `DRV-10` — Penunjukan Admin Resor bagi pegawai tanpa akun membuat akun user bayangan (`@bksda.local`)
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`assignManager`)
- **Kondisi Sebelumnya:**
  `assignManager()` langsung membuat `User` nonaktif dengan email dummy `<nip>@bksda.local` bila NIP belum punya akun.
- **Perbaikan:**
  Pembuatan akun bayangan dihapus; `assignManager()` mewajibkan akun aktif terdaftar dan mengembalikan HTTP `422` agar penerbitan akun mengikuti alur resmi modul IAM.

---

## 4. Masalah Operasional, UI, Keamanan & Performa Drive Lainnya

### `DRV-11` — Pengecekan `isDriveAdmin` di frontend terlalu longgar
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `frontend/src/app/drive/page.tsx`
- **Kondisi Sebelumnya:**
  `isDriveAdmin` di frontend hanya mengecek `access_modules.includes("drive")` tanpa memeriksa `module_roles.drive`.
- **Perbaikan:**
  Logika `isDriveAdmin` diselaraskan 1:1 dengan `DriveAccess::isDriveAdmin()` (memeriksa `module_roles.drive === "admin"` dengan kompatibilitas legacy saat `module_roles` kosong).

---

### `DRV-12` — Dialog "Pindahkan ke..." (`DriveMoveDialog`) hanya menampilkan folder pada direktori aktif saat ini
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `frontend/src/app/drive/_components/DriveMoveDialog.tsx`
  - `frontend/src/app/drive/page.tsx`
- **Kondisi Sebelumnya:**
  Dialog pindah lokasi hanya menampilkan daftar folder di direktori saat ini tanpa navigasi naik/turun atau lintas ruang.
- **Perbaikan:**
  `DriveMoveDialog` kini dilengkapi pemilihan ruang (`Drive Saya` & unit dengan hak tulis), breadcrumb navigasi naik tingkat, penjelajahan subfolder dinamis via `GET /drive`, serta pengiriman `destination_unit_id` untuk folder maupun berkas.

---

### `DRV-13` — Ketimpangan fitur UI vs. Backend (Alihkan Kepemilikan Folder, Berbagi Folder, Kosongkan Sampah)
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `frontend/src/app/drive/_components/DriveFileList.tsx`, `DriveShareDialog.tsx`, `frontend/src/app/drive/page.tsx`
  - `backend/app/Http/Controllers/Api/DriveShareController.php` (`listFolderShares`, `createFolderShare`)
  - `backend/app/Http/Controllers/Api/DriveController.php` (`emptyTrash`), `backend/routes/api.php`
- **Perbaikan:**
  1. Menu **"Alihkan Kepemilikan"** ditambahkan pada dropdown Folder di `DriveFileList`.
  2. Ditambahkan API `GET/POST /api/drive/folders/{id}/shares` dan UI berbagi folder internal pada `DriveShareDialog` (aksi **"Bagikan Folder"**).
  3. Ditambahkan API `DELETE /api/drive/trash/empty` dan tombol/dialog konfirmasi **"Kosongkan Sampah"** di `/drive`.

---

### `DRV-14` — Status "Berbintang" (`is_starred`) bersifat global di Drive Bersama dan terikat izin tulis
- **Keparahan:** Rendah | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/database/migrations/2026_11_26_000001_create_drive_stars_table.php`
  - `backend/app/Http/Controllers/Api/DriveController.php` (`index`, `toggleStar`, `forceDelete`, `emptyTrash`)
- **Perbaikan:**
  Dibuat tabel pivot per-user `drive_stars` (dengan backfill data existing), `toggleStar()` cukup memvalidasi hak baca (`canReadFolder`/`canReadFile`, sehingga `viewer` dapat memberi bintang), dan daftar/filter *Berbintang* dipisahkan per pengguna.

---

### `DRV-15` — Potensi *orphan object* di RustFS ketika penghapusan objek storage gagal saat `forceDelete`
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`deleteStorageObjectSafely`, `forceDelete`, `emptyTrash`)
  - `backend/app/Console/Commands/PurgeDriveTrashCommand.php`
- **Perbaikan:**
  `forceDelete()`, `emptyTrash()`, dan `PurgeDriveTrashCommand` wajib memastikan penghapusan objek di disk `drive` berhasil (atau objek memang sudah tidak ada) sebelum menghapus baris database; jika storage gagal, sistem mengembalikan HTTP `502` / melewati item agar tidak menyisakan *orphan object* di RustFS.

---

### `DRV-16` — Unduh folder ZIP terpotong diam-diam saat melampaui batas keamanan
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`requestZipToken`, `downloadFolderZip`, `traverseFolderForZip`)
  - `frontend/src/app/drive/page.tsx`
- **Perbaikan:**
  `requestZipToken()` melakukan preflight dengan helper penjelajah bersama dan mengembalikan `truncated`, `included_files`, `skipped_files`, dan `warning` (ditampilkan via `toast.warning` di frontend), serta `downloadFolderZip()` menyisipkan file `PERINGATAN_ARSIP_TERPOTONG.txt` di dalam arsip ZIP bila terpotong.

---

### `DRV-17` — Tautan publik tetap aktif ketika berkas dipindahkan ke folder terbatas (`is_restricted`)
- **Keparahan:** Tinggi | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Http/Controllers/Api/DriveController.php` (`moveFile`, `moveFolder`)
  - `backend/app/Http/Controllers/Api/DriveShareController.php` (`createShare`)
  - `backend/app/Modules/Bmn/Models/Location.php` (`syncDriveFolder`)
- **Perbaikan:**
  Pemindahan berkas/folder ke folder terbatas dan pengaktifan `is_restricted` via Master Lokasi otomatis mencabut tautan publik yang ada; pembuatan tautan publik baru atas berkas di folder terbatas dibatasi khusus untuk Manager Unit atau Admin Drive.

---

### `DRV-18` — Endpoint `GET /api/drive` belum menerapkan pagination dan berpotensi menimbulkan N+1 query RBAC
- **Keparahan:** Sedang | **Status:** Diperbaiki
- **Lokasi Kode:**
  - `backend/app/Support/Security/DriveAccess.php` (`withRequestCache`)
  - `backend/app/Http/Controllers/Api/DriveController.php` (`index`)
  - `frontend/src/app/drive/page.tsx`
- **Perbaikan:**
  Ditambahkan `DriveAccess::withRequestCache()` untuk preload keanggotaan unit & share internal per-request tanpa memicu N+1 query RBAC, serta pagination backend opsional (`per_page` & `page`, metadata `meta.has_more`) bersama tombol **"Muat Lebih Banyak"** (`per_page=60`) di UI.

---

### `DRV-19` — Audit Log aktivitas Drive, keterbatasan preview browser, dan fallback domain publik
- **Keparahan:** Rendah | **Status:** Diperbaiki Sebagian (YAGNI Pratinjau Office)
- **Lokasi Kode:**
  - `backend/app/Http/Middleware/AuditLogMiddleware.php`, `backend/app/Http/Controllers/Api/DriveController.php` (`downloadUrl`)
  - `backend/app/Http/Controllers/Api/DriveShareController.php` (`resolveFrontendUrl`)
  - `frontend/src/app/drive/_components/DrivePreviewModal.tsx`
- **Perbaikan:**
  1. `AuditLogMiddleware` mencatat label aksi deskriptif seluruh operasi mutasi Drive (`complete`, `zip-token`, `shares`, `trash/empty`, `force`, `move`, `assign-manager`, `transfer-ownership`, `handover-personal`, `drive/s/*/download`), dan `downloadUrl(?download=1)` mencatat `Drive Download File` ke `audit_logs`.
  2. `DriveShareController` menurunkan fallback URL dari `config('app.frontend_url')` / `$request->getSchemeAndHttpHost()` tanpa hardcode domain produksi.
  3. `DrivePreviewModal` mendukung pratinjau langsung audio (`audio/*`) menggunakan `<audio controls>` native; pratinjau dokumen Office (`DOCX`/`XLSX`/`PPTX`) tetap menggunakan unduhan langsung (YAGNI).

---

## Ringkasan Verifikasi Akhir (2026-11-26)

- **Backend PHPUnit** (`DriveAuditRemediationTest` + 12 suite Drive/Lifecycle/Security existing): **160 passed, 0 failed, 958 assertions**.
- **Frontend TypeScript & ESLint** (`npx tsc --noEmit` dan `npx eslint` untuk `src/app/drive/page.tsx` dan komponen terkait): **0 errors**.
