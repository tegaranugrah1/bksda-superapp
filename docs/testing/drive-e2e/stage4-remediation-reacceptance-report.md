# Laporan Remediasi Terarah & Penerimaan Ulang Stage 4 — BKSDA Drive (`Stage 4 Re-Acceptance Report`)

**Tanggal:** 26 November 2026  
**Skill Acuan:** `ponytail` (`full`), `security-audit`  
**Verdict Stage 4 Re-Acceptance:** **`ACCEPTED FOR STAGE 4 — READY TO PROCEED TO STAGE 5 UPON USER APPROVAL`**  
**Status Produksi:** **`NOT YET PRODUCTION READY`** *(Stage 5 Concurrency/Performance/DR, Stage 6 Remaining Remediation & Regression, dan Stage 7 Final Verification belum dijalankan)*  
**Master Run ID Baru:** `stage4_reaccept_20261126175800` ([stage4-summary.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4_reaccept_20261126175800/stage4-summary.json))  
**Master Run ID Historis Awal (Dipertahankan Utuh):** `stage4_master_20261126080022` ([stage4-summary.json awal](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence-initial-20261126080022/stage4-summary.json) · [laporan awal](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage4-browser-e2e-acceptance-report.md))  
**Gerbang Persetujuan:** **`STOP BEFORE STAGE 5`**

> [!IMPORTANT]
> **Arsitektur Final yang Dipertahankan:**
> - **IAM Kepegawaian** ([EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)) sebagai *Single Source of Truth* identitas, role, dan penunjukan/pencabutan `Admin Kantor`.
> - **Master Lokasi** ([LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php)) sebagai *Single Source of Truth* topologi `26` lokasi (`4` kantor, `14` resor, `8` ruangan Balai).
> - **DriveAccess** ([DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)) sebagai *authorization enforcement engine*.
> - **Tiga Role Tunggal:** `Super Admin`, `Admin Kantor`, dan `User` (zero *Manager Resort* / *Admin Resort*).
> - **PostgreSQL E2E (`:5445`)** + **RustFS E2E (`:9012`)** terisolasi penuh; database development (`:5435 / bksda_superapp`), RustFS development (`:9002`), layanan `:8000`/`:3000`, production, dan [DESIGN.md](file:///e:/bksda-superapp/DESIGN.md) **sama sekali tidak tersentuh**.

---

## 1. Ringkasan Eksekutif & Verdict Resmi Stage 4 Re-Acceptance

Pelaksanaan **Stage 4 Targeted Remediation & Re-Acceptance Addendum** berhasil menutup seluruh **7 cacat Stage 4 (`ST4-DEF-01` s.d. `ST4-DEF-07`)**, menghilangkan seluruh **hardcode path/query DeReporting** beserta bug determinisme urutan unit di PostgreSQL, serta melakukan provisioning binary **Playwright Firefox `1555`** dan **WebKit `2370`** (Opsi B) tanpa mengubah dependency proyek.

Pada **Full Master Run 12 Suite** (`stage4_reaccept_20261126175800`, 26 November 2026 `09:58:07.793Z` s.d. `10:08:06.640Z`):
- Seluruh **12/12 suite** berstatus `suite_passed: true` dan `execution_status: PASS` dengan `cleanup_status: cleaned`.
- Ringkasan kasus uji: **`48 PASS`**, **`0 FAIL`**, **`0 ERROR`**, **`1 KNOWN_DEFECT`** (*pre-existing Stage 3C/Stage 6 P1*: penghapusan cuti `DISETUJUI` di `stage4-09`), **`6 NOT_IMPLEMENTED`**, **`1 PARTIALLY_IMPLEMENTED`**, **`2 BACKEND_ONLY`**, dan **`1 ENVIRONMENT_BLOCKER`** (`pdf_download` Firefox `1555` yang dicegat `IDMan.exe` OS host).
- **Unduhan nyata browser & verifikasi SHA-256/`PK`:** Lulus **`PASS`** penuh di Playwright **WebKit `2370`** (PDF internal, Folder ZIP, PDF Public Share ber-password, PNG) serta Chromium `1223` (`51 MiB TXT` multipart download) dan Firefox `1555` (PNG download) meskipun `IDMan.exe` tetap aktif di host Windows.
- **Kebersihan & Integritas:** `0` *page errors*, `0` unintended HTTP `5xx`, `0` *network violations*, `0` orphan DB, `0` orphan RustFS, `0` incomplete multipart, `0` stale lock/run, kuota `consistent: true`, `0` secret leak, dan `0` listener tersisa pada port `:3001`/`:8001`.
- **Regresi Backend & Frontend Pasca-Edit Final:** `npx tsc --noEmit` (Exit `0`), `npx eslint` 9 file frontend (Exit `0`), Targeted SQLite `28/28 PASS` (`593` assertions; serta `88/88 PASS`, `835` assertions lintas 11 suite Drive/security), Real PG `:5445` + RustFS `:9012` `Stage3cAcceptanceE2E` (`5/5 PASS`, `725` assertions), `DriveIntegrationE2E` (`9/9 PASS`, `465` assertions), `SuratTugasPostgresConcurrencyTest` (`2/2 PASS`, `10` assertions, `0` skipped), dan **Full Default PHPUnit** (`676` test: `670 PASS`, `7289` assertions, **`0` new failure**, hanya `4` untouched pre-existing non-Drive SQLite Stage 6 failures + `2` PG-only skipped yang sudah `PASS` di `:5445`).

| Dimensi Evaluasi | Verdict Resmi | Catatan Batasan Transparan |
|---|---|---|
| **Gerbang Stage 4 Re-Acceptance** | **`ACCEPTED FOR STAGE 4`** | Seluruh `7` defect `ST4-DEF-01..07` + DeReporting terverifikasi `PASS` pada browser nyata & backend; tersisa `1` `ENVIRONMENT_BLOCKER` terisolasi pada Firefox `1555` `pdf_download` akibat `IDMan.exe` host (tidak menghalangi penerimaan Stage 4 karena alur download browser nyata + SHA-256 tervalidasi di WebKit `2370` & Chromium `1223`). |
| **Kesiapan Memulai Stage 5** | **`READY TO PROCEED TO STAGE 5 UPON USER APPROVAL`** | Stage 5 belum dijalankan (**`STOP BEFORE STAGE 5`**). |
| **Kesiapan Rilis Production** | **`NOT YET PRODUCTION READY`** | Wajib menuntaskan Stage 5 (Load/Concurrency/DR), Stage 6 (P1 retensi cuti `DISETUJUI`, `BackfillArchiveDocuments --module=cuti`, rekonsiliasi folder dev `:5435`, migrasi S3 legacy DeReporting & `office_admin`, UI Quota/Audit Log, 4 tes non-Drive Stage 6, 6 modul throttle unprefixed), serta Stage 7. |

---

## 2. Snapshot Pra-Remediasi & Safety Preflight

1. **Snapshot Baseline Pra-Remediasi (`stage4-pre-remediation-snapshot`):**
   - Lokasi: [snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage4-pre-remediation-snapshot/snapshot-metadata.json), dibuat pada `2026-11-26T16:36:11.850756+08:00` sebelum perubahan kode apa pun.
   - Branch: `feat/portal-soft-forest-redesign`, HEAD SHA: `935e671bccc14a0a2f056c3d967b0e7344e873e8`.
   - Mencakup tracked patch (`51` file pada patch), `untracked-archive`, baseline docs, bukti awal Stage 4 (`stage4-initial-evidence`), dan `checksums.sha256` (`142` entri checksum).
   - Verifikasi rekonstruibilitas (`reconstructibility_verified`): **`true`**.
2. **Preservasi Bukti Historis Awal:**
   - Master run awal `stage4_master_20261126080022` beserta `26` screenshot historis dan `12` JSON hasil dipertahankan utuh di [stage4-evidence-initial-20261126080022](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence-initial-20261126080022/stage4-summary.json).
3. **Verifikasi Profil Isolasi & Checksum File Kritis:**
   - Profil `INTEGRATION_E2E` / `BROWSER_E2E`: PostgreSQL E2E `127.0.0.1:5445` (`bksda_superapp_e2e`), RustFS E2E `127.0.0.1:9012` (`bksda-drive-e2e` & `bksda-e2e-legacy`), Laravel E2E `:8001`, Next.js E2E `:3001` (`.next-e2e`).
   - Checksum SHA-256 diverifikasi ulang sesudah Full Master Run & **tidak berubah**:
     - [frontend/package.json](file:///e:/bksda-superapp/frontend/package.json): `2576E7571C42F689CCFB503F475B6AC5D1A7E0ABBC8DC43CB215582E3A6CE049`
     - [frontend/package-lock.json](file:///e:/bksda-superapp/frontend/package-lock.json): `967D7985F87A336BEFED31400C9E85FFF07AA429305138D12FAB693A8DF80EE1`
     - [frontend/tsconfig.json](file:///e:/bksda-superapp/frontend/tsconfig.json): `DBACF04AA5F38C1CE4B0F030FBB84E5ADFF19306FB785B2E4AAFEF9C58705658`

---

## 3. Akar Masalah, Remediasi, & Perbandingan Sebelum/Sesudah (`ST4-DEF-01` s.d. `ST4-DEF-07` & DeReporting)

### `ST4-DEF-01` (P1) — Portal HTTP `423` Deadlock, Mandatory 2FA Lock, Dashboard Cache & Token Revocation
- **Akar Masalah:** `portal/page.tsx` melakukan *early return* pada tampilan `"Gagal memuat data..."` sebelum me-render `MandatoryChangePasswordModal` & `TwoFactorSetupModal`; `portal/page.tsx` sempat mem-hydrate `bksda_portal_dashboard_cache` sebelum validasi state keamanan backend; `TwoFactorSetupModal` belum memiliki *mandatory non-dismiss lock* + tombol `Keluar`; dan pasca `changePassword` `200`, frontend sempat memanggil `fetchDashboard()` dengan token yang sudah sengaja direvokasi oleh `AuthController::changePassword()` (sesuai kontrak `PortalAuthSecurityTest.php:565`), memicu `401` liar dan timeout saat kewajiban ganda aktif.
- **Remediasi:**
  - [portal/page.tsx](file:///e:/bksda-superapp/frontend/src/app/portal/page.tsx): Mendeklarasikan state gate (`forcePasswordChangeOpen`, `setup2FaOpen`, `securityGateReason`) sebelum `fetchDashboard`; menghapus pra-hidrasi cache sebelum respons dashboard tervalidasi; merender shell modal keamanan sebelum early-return `!data`; menghentikan polling notifikasi selama security gate aktif; menyikapi HTTP `423` berdasarkan `reason` backend (`must_change_password` / `must_setup_2fa`).
  - [SecurityModals.tsx](file:///e:/bksda-superapp/frontend/src/app/portal/_components/SecurityModals.tsx): Menambahkan proteksi non-dismiss (`showCloseButton={!isMandatory}`, pencegahan Escape dan outside-click) serta tombol `"Keluar"` (logout bersih ke `/login`) pada `ChangePasswordModal` dan `TwoFactorSetupModal` mode wajib (mode opsional dipertahankan); pada sukses `changePassword`, memanggil `authStore.logout()` dan navigasi bersih ke `/login` agar selaras dengan revokasi seluruh token backend tanpa memicu request `401`.
  - [api.ts](file:///e:/bksda-superapp/frontend/src/lib/api.ts) & [auth-store.ts](file:///e:/bksda-superapp/frontend/src/lib/auth-store.ts): Meng-invalidate `bksda_portal_dashboard_cache` saat `login()` dan saat HTTP `423`; mengarahkan rute non-`/portal` yang terkena `423` ke `/portal` tanpa melewati `EnsureAccountSecure`.
- **Sebelum -> Sesudah (`TC-401-03B`, `TC-401-05A`, `TC-401-05B`):** `FAIL` ([stage4-01-portal-423-deadlock.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence-initial-20261126080022/screenshots/stage4-01-portal-423-deadlock.png)) -> **`PASS`** ([stage4-01-portal-423-pw-modal.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-01-portal-423-pw-modal.png), [stage4-01-mandatory-2fa-recovery-masked.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-01-mandatory-2fa-recovery-masked.png)): modal wajib tidak bisa di-Escape/klik luar, nol flash cache akun lama, kewajiban ganda `password -> /login -> re-login -> 423 must_setup_2fa -> TwoFactorSetupModal` selesai berurutan, tombol `Keluar` bersih, dan refresh/direct URL tetap terjaga `423`.

### `ST4-DEF-02` (P1) — Public Share HTTP `401` Salah Sandi & `429` Rate Limit
- **Akar Masalah:** Interceptor global `api.ts` pada HTTP `401` mengeksekusi `authStore.logout()` dan `window.location.href = "/login"` untuk semua endpoint kecuali `/login` & `/logout`, sehingga pengunjung anonim di `/drive/s/[token]` ter-redirect ke `/login` saat memasukkan sandi salah (`401`).
- **Remediasi:**
  - [api.ts](file:///e:/bksda-superapp/frontend/src/lib/api.ts): Menambahkan `isPublicDriveShareUrl()` untuk mengecualikan endpoint `/drive/s/*` dari global 401 auto-logout & redirect (endpoint internal berautentikasi tetap ter-redirect ke `/login`).
  - [drive/s/[token]/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/s/%5Btoken%5D/page.tsx): Menampilkan error inline `passwordError` dan toast untuk `401` maupun `429` (`Too Many Attempts`) tanpa meninggalkan halaman.
- **Sebelum -> Sesudah (`TC-407-01B`):** `FAIL` ([stage4-07-wrong-pw-redirect-bug.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence-initial-20261126080022/screenshots/stage4-07-wrong-pw-redirect-bug.png)) -> **`PASS`** ([stage4-07-wrong-pw-stays-on-page.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-07-wrong-pw-stays-on-page.png)): tetap di `/drive/s/[token]`, error `401` & `429` tampil inline, retry dengan sandi benar sukses mengunduh file, dan sesi user internal pada tab terpisah tidak ikut logout.

### `ST4-DEF-03` (P2) — Tabrakan Bucket `ThrottleRequests` & Duplicate Request React StrictMode
- **Akar Masalah:** Rute `routes/api.php` tanpa parameter ke-3 pada `throttle:` berbagi kunci hash `sha1($user->id)` antara `/me/dashboard`, `/me`, `/portal/notifications`, `/locations`, `/logout`, `/login/2fa`, dan endpoint `2FA` (`throttle:5,1`), diperparah oleh double-invoke `useEffect` pada React StrictMode di `TwoFactorSetupModal`.
- **Remediasi:**
  - [routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php): Menambahkan prefix bucket unik pada seluruh rute throttle unprefixed dalam scope (`auth_login_2fa`, `auth_email_verify`, `auth_forgot_password`, `auth_reset_password`, `webhook_resend`, `auth_me`, `portal_dashboard`, `mobile_dashboard`, `auth_logout`, `portal_my_assets`, `portal_notifications_read`, `portal_notifications_write`, `auth_email_resend`, `admin_email_read`, `admin_email_write`, `admin_email_test`, `me_2fa_enable`, `me_2fa_confirm`, `me_2fa_disable`, `locations_read`, `locations_write`).
  - [SecurityModals.tsx](file:///e:/bksda-superapp/frontend/src/app/portal/_components/SecurityModals.tsx): Menambahkan *session-keyed single-flight lock* (`pending2FaEnable`) & state `"error"` dengan tombol `"Coba Lagi"` / `"Keluar"` sambil tetap mempertahankan React StrictMode aktif.
  - **Audit Lintas Modul (Dicatat ke Backlog Stage 6 sesuai izin):** Ditemukan rute `throttle:` tanpa argumen ke-3 di 6 file modul lain di luar scope addendum: [CMS/routes/public.php:16](file:///e:/bksda-superapp/backend/app/Modules/CMS/routes/public.php#L16), [DeReporting/routes/api.php:19,22,25,26,57](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/routes/api.php#L19-L57), [Inventory/routes/api.php:43](file:///e:/bksda-superapp/backend/app/Modules/Inventory/routes/api.php#L43), [Kepegawaian/routes/api.php:12,14,16,99,105](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/routes/api.php#L12-L105), [Keuangan/routes/api.php:9,16,26,27,29](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/routes/api.php#L9-L29), dan [SuratTugas/routes/api.php:7,11,16,21,23,25](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/routes/api.php#L7-L25). Seluruh rute auth/portal utama (`login`, `login/2fa`, `me`, `dashboard`, `logout`, `2FA`) kini terisolasi penuh dan tidak terpengaruh modul tersebut.
- **Sebelum -> Sesudah (`TC-401-05C`, `TC-401-05D`):** `FAIL` & `KNOWN_DEFECT` -> **`PASS`** ([stage4-01-2fa-setup-masked.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-01-2fa-setup-masked.png)): `enable_2fa_calls` teramati tepat `1` kali di StrictMode, `24` panggilan portal bootstrap tidak mengurangi kuota `5/menit` `/me/2fa/enable`, `429` tetap aktif pada hit ke-6 per-user, dan User B maupun `/me/dashboard` tetap `200`.

### `ST4-DEF-04` (P2) — CSP `frame-src` Preview PDF Environment-Aware (Opsi A)
- **Akar Masalah:** `next.config.ts` tidak memasukkan origin storage RustFS/S3 pada direktif CSP `frame-src`, sehingga `<iframe>` pratinjau PDF di `DrivePreviewModal` diblokir browser.
- **Remediasi:**
  - [next.config.ts](file:///e:/bksda-superapp/frontend/next.config.ts): Menambahkan helper `extractStrictOrigin()` & `frameSrcDirective` berbasis lingkungan (Opsi A — fail-closed, **zero wildcard `*`**):
    - **E2E (`isExplicitE2e`):** Hanya mengizinkan `http://(localhost|127.0.0.1):9012` saat `NODE_ENV !== 'production'` dan `NEXT_PUBLIC_E2E_MODE === 'true'`. Origin `:9012` tidak terbawa ke production.
    - **Development (`isDev && !isExplicitE2e`):** Menggunakan exact origin `NEXT_PUBLIC_STORAGE_URL` dengan default `http://localhost:9002`.
    - **Production (`NODE_ENV === 'production'`):** Memprioritaskan exact HTTPS origin dari `NEXT_PUBLIC_STORAGE_ORIGIN` / `NEXT_PUBLIC_STORAGE_URL`, dengan fallback hostname teraudit dari `docker-compose.dokploy.yml` & `deploy/nginx.conf`: `https://storage.bksdakaltim.web.id` dan `https://storage.bksdakaltim.net`.
- **Catatan Wajib Konfirmasi Sebelum Deploy Production:** Hostname produksi eksak (`https://storage.bksdakaltim.web.id` vs `https://storage.bksdakaltim.net`) **harus dikonfirmasi** via variabel `NEXT_PUBLIC_STORAGE_ORIGIN` pada build/deployment production agar hanya host storage aktif yang diizinkan di `frame-src`.
- **Sebelum -> Sesudah (`TC-405-03B`):** `FAIL` ([stage4-05-preview-pdf-csp-blocked.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence-initial-20261126080022/screenshots/stage4-05-preview-pdf-csp-blocked.png)) -> **`PASS`** ([stage4-05-preview-pdf.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-05-preview-pdf.png)): iframe PDF terender dengan `csp_blocked: false`, `console_errors: []`, tervalidasi di Chromium `1223`, Firefox `1555`, dan WebKit `2370`.

### `ST4-DEF-05` & `ST4-DEF-06` (P3) — Strict Allowlist + Validator Independen 47 Format & Alias WAV (`Opsi A`)
- **Akar Masalah:** `DriveController::completeUpload()` hanya mengizinkan `audio/wav` (menolak `audio/x-wav` dari PHP `finfo`) dan tidak melakukan validasi silang *extension-to-MIME* maupun inspeksi kontainer/OLE/XML-GIS/Shapefile/GeoPackage, sehingga file seperti PDF berkedok `.jpg` atau kontainer rusak lolos `HTTP 201`.
- **Remediasi:**
  - [DriveFileValidator.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveFileValidator.php) *(baru)* & [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php): Mengimplementasikan **Strict Extension-to-MIME Allowlist + Independent Structural Validation** untuk **47 ekstensi operasional** dengan pemetaan *canonical MIME* (termasuk normalisasi `audio/x-wav`/`audio/vnd.wave`/`audio/wave` -> `audio/wav`):
    - Pembacaan header `64 KiB` dan spooling sementara terbatas hanya untuk berkas kontainer/GIS/JSON berukuran `<= 50 MiB` (`52428800` byte, *fail-closed* bila melebihi batas inspeksi kontainer, `@unlink` pada `finally`).
    - Penolakan PE (`MZ...PE\0\0`), ELF (`\x7FELF`), Mach-O, skrip shebang (`#!/`), active tags (`<!doctype html`, `<html`, `<script`, `<svg`, `<foreignobject`, `<?php`), **24 ekstensi terlarang** (termasuk **`.xml` generik**, `.html`, `.htm`, `.xhtml`, `.svg`, `.svgz`, `.php`, `.phtml`, `.phar`, `.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.sh`, `.js`, `.mjs`, `.dll`, `.scr`, `.com`, `.jar`, `.apk`, `.iso`), ZIP bomb (`>2000` entri, `>256 MiB` uncompressed, atau rasio kompresi `>100x`), Zip-Slip path traversal, XXE (`LIBXML_NONET` + tolak `<!DOCTYPE`/`<!ENTITY`), OLE non-Office (wajib UTF-16LE directory stream `WordDocument`/`Workbook`/`Book`/`PowerPoint Document`), GeoJSON non-spasial, SQLite biasa berkedok `.gpkg` (wajib tabel OGC `gpkg_contents` & `gpkg_spatial_ref_sys`), dan `.shp`/`.shx`/`.dbf`/`.prj`/`.cpg` tidak valid.
    - Setiap penolakan `422` otomatis menghapus objek staging di RustFS (`cleanupFailedUpload`) dan membebaskan reservasi kuota (`status='aborted'`).
  - [DriveUploadDialog.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveUploadDialog.tsx): Menyelaraskan atribut `accept` dan keterangan UI sesuai 47 ekstensi yang didukung (sekadar bantuan UX pemilihan berkas; backend tetap *enforcement authority*).
- **Sebelum -> Sesudah (`TC-405-01B`, `TC-412-02B`):** `KNOWN_DEFECT` -> **`PASS`**: WAV `audio/x-wav` disimpan sebagai `audio/wav` dengan paritas SHA-256; seluruh probe berbahaya/mismatch (`pdf_as_jpg`, `pe_as_pdf`, `corrupt_docx`, `xxe_kml`, `invalid_shp`, serta 17 kasus di `Stage4RemediationSecurityTest`) ditolak `HTTP 422` dengan staging S3 terhapus dan reservasi kuota kembali `0`.

### `ST4-DEF-07` (P3) — Error Handling Rename `DriveFileList` & `drive/page.tsx`
- **Akar Masalah:** `drive/page.tsx::handleRename` melempar ulang (`throw err`) setelah menampilkan `toast.error`, sedangkan `DriveFileList::handleRenameSubmit` hanya menggunakan `try/finally` tanpa `catch`, memicu *unhandled promise rejection* (`pageerror`).
- **Remediasi:** [drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx) & [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx) diubah agar `handleRename` mengembalikan `Promise<string | null>` pasca `1x` `toast.error`, menampilkan `renameError` inline di modal, mempertahankan modal tetap terbuka untuk retry, dan mereset status loading di `finally` (`0` unhandled rejection).
- **Sebelum -> Sesudah (`TC-412-04B`):** `KNOWN_DEFECT` (katalog diselaraskan dari ringkasan awal yang sempat menyebut `FAIL`) -> **`PASS`** ([stage4-12-fault-recovery.png](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage4-evidence/screenshots/stage4-12-fault-recovery.png)): network abort + HTTP `500` + retry sukses bersih dengan `page_errors_count: 0`, `single_toast_verified: true`, dan state DB konsisten.

### Remediasi DeReporting Hardcode & Bug Determinisme PostgreSQL (`FormBuilderController.php` & `DriveAccess.php`)
- **Akar Masalah:** `FormBuilderController::exportCsv()` masih melakukan hardcode `?space=1` pada kolom tautan CSV; `FormBuilderController::submitPublic()` masih meletakkan `Ringkasan_Laporan.txt` ke prefix statis `units/balai-samarinda/dereporting/...`; dan di PostgreSQL, `DriveAccess::managedUnitIds()` bagi global admin tidak memakai `ORDER BY id`, sehingga pasca update MVCC pada `drive_units`, query formulir global tanpa `owning_unit_id` sempat memilih `SKW II (id=3)` alih-alih `Balai (id=1)`.
- **Remediasi:**
  - [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php): Memakai `space={$respUnitId}` aktual pada `exportCsv()`; menyimpan `Ringkasan_Laporan.txt` pada key dinamis `units/{$unitSlug}/dereporting/{$form->slug}/...` di `submitPublic()`; membatasi `resolveCreatorDefaultUnitId()` agar hanya memakai `$managed[0]` bagi admin kantor non-global berunit tunggal; menambatkan form global (`is_global_form=true`) secara deterministik ke `balai-samarinda` ketika `owning_unit_id` kosong.
  - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php#L493-L508): Menambahkan `->orderBy('id')` & `sort($ids)` di `managedUnitIds()`.
- **Catatan Legacy Migration Mapping (Non-Destruktif):** Objek historis DeReporting yang terlanjur tercatat ber-prefix lama tidak dipindahkan secara otomatis di pengembangan maupun produksi; usulan audit mapping dan migrasi aman disiapkan terpisah pada Bagian 11.

---

## 4. Daftar Lengkap File yang Dimodifikasi / Ditambahkan

Dibandingkan terhadap snapshot `stage4-pre-remediation-snapshot` (total **32 file** kode/test/dokumen di luar `graphify-out/`):

| Kategori | Status | Path File |
|---|---|---|
| **Backend Prod (5)** | Baru | [backend/app/Support/Security/DriveFileValidator.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveFileValidator.php) |
| Backend Prod | Diubah | [backend/app/Http/Controllers/Api/DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php) |
| Backend Prod | Diubah | [backend/app/Modules/DeReporting/Controllers/FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php) |
| Backend Prod | Diubah | [backend/app/Support/Security/DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) |
| Backend Prod | Diubah | [backend/routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php) |
| **Frontend Prod (9)** | Diubah | [frontend/next.config.ts](file:///e:/bksda-superapp/frontend/next.config.ts) |
| Frontend Prod | Diubah | [frontend/src/lib/api.ts](file:///e:/bksda-superapp/frontend/src/lib/api.ts) |
| Frontend Prod | Diubah | [frontend/src/lib/auth-store.ts](file:///e:/bksda-superapp/frontend/src/lib/auth-store.ts) |
| Frontend Prod | Diubah | [frontend/src/app/portal/page.tsx](file:///e:/bksda-superapp/frontend/src/app/portal/page.tsx) |
| Frontend Prod | Diubah | [frontend/src/app/portal/_components/SecurityModals.tsx](file:///e:/bksda-superapp/frontend/src/app/portal/_components/SecurityModals.tsx) |
| Frontend Prod | Diubah | [frontend/src/app/drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx) |
| Frontend Prod | Diubah | [frontend/src/app/drive/_components/DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx) |
| Frontend Prod | Diubah | [frontend/src/app/drive/_components/DriveUploadDialog.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveUploadDialog.tsx) |
| Frontend Prod | Diubah | [frontend/src/app/drive/s/[token]/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/s/%5Btoken%5D/page.tsx) |
| **Backend Test & Support (5)** | Baru | [backend/tests/Feature/Stage4RemediationSecurityTest.php](file:///e:/bksda-superapp/backend/tests/Feature/Stage4RemediationSecurityTest.php) |
| Backend Test & Support | Diubah | [backend/tests/Feature/DriveRootConcurrencyAndMultipartTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveRootConcurrencyAndMultipartTest.php) |
| Backend Test & Support | Diubah | [backend/tests/Feature/DriveSecurityAndIntegrityTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveSecurityAndIntegrityTest.php) |
| Backend Test & Support | Diubah | [backend/tests/Support/DriveE2E/IntegrityAndCleanupService.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/IntegrityAndCleanupService.php) |
| Backend Test & Support | Diubah | [backend/tests/Support/DriveE2E/stage4_bridge_action.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/stage4_bridge_action.php) |
| **Frontend Playwright E2E (9)** | Diubah | [frontend/tests/drive-e2e/helpers/safety-guard.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/helpers/safety-guard.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/helpers/stage4-runtime.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/helpers/stage4-runtime.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/run-stage4.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/run-stage4.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-01-auth-iam.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-01-auth-iam.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-05-file-operations.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-05-file-operations.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-07-public-link.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-07-public-link.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-10-dereporting.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-10-dereporting.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-11-responsive-accessibility.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-11-responsive-accessibility.cjs) |
| Frontend Playwright E2E | Diubah | [frontend/tests/drive-e2e/stage4/stage4-12-security-negative.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-12-security-negative.cjs) |
| **Dokumentasi (4)** | Diubah | [docs/testing/drive-e2e/05-test-case-catalog.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/05-test-case-catalog.md) |
| Dokumentasi | Diubah | [docs/testing/drive-e2e/02-e2e-master-plan.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/02-e2e-master-plan.md) |
| Dokumentasi | Diubah | [docs/testing/drive-e2e/stage4-browser-e2e-acceptance-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage4-browser-e2e-acceptance-report.md) *(notice banner addendum)* |
| Dokumentasi | Baru | [docs/testing/drive-e2e/stage4-remediation-reacceptance-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage4-remediation-reacceptance-report.md) |

*(Selain itu, [graphify-out/](file:///e:/bksda-superapp/graphify-out/GRAPH_REPORT.md) diperbarui melalui `graphify update .` pasca seluruh modifikasi kode: `17347 nodes`, `34082 edges`, `1109 communities`.)*

---

## 5. Matriks Validasi 47 Format File Didukung & Penolakan Format Berbahaya

[DriveFileValidator.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveFileValidator.php) mengimplementasikan validasi **47 ekstensi operasional valid** (dari 48 kandidat awal; **`.xml` generik dipertahankan diblokir** demi mencegah XXE/active content) beserta pembedaan tegas antara **Supported Upload**, **Supported Download**, dan **Supported Inline Preview** ([DriveController.php:1237-1252](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php#L1237-L1252) & [DrivePreviewModal.tsx:57-61](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DrivePreviewModal.tsx#L57-L61)):

| Kategori | Ekstensi Valid (47) | Canonical MIME & Mekanisme Validasi Independen | Inline Preview (`is_inline`) | Hasil Uji (`Stage4RemediationSecurityTest` & Stage 4 E2E) |
|---|---|---|---|---|
| **Dokumen (6)** | `pdf`, `doc`, `docx`, `odt`, `txt`, `rtf` | `pdf`: `%PDF-1.x`/`2.x`; `doc`: OLE + UTF-16LE `WordDocument`; `docx`: ZIP + `[Content_Types].xml` & `word/document.xml` (tolak inner dangerous ext); `odt`: ZIP + `mimetype` `application/vnd.oasis.opendocument.text` & `content.xml`; `txt`: non-null text; `rtf`: `{\rtf`. | `pdf` **Ya** (`<iframe>` CSP); lainnya Download / fallback preview | **PASS** (termasuk `pdf`, `txt`, `docx` E2E SHA-256 & 6 unit test fixture) |
| **Spreadsheet (4)** | `xls`, `xlsx`, `ods`, `csv` | `xls`: OLE + `Workbook`/`Book`; `xlsx`: ZIP + `xl/workbook.xml`; `ods`: ZIP + ODF spreadsheet mimetype & `content.xml`; `csv`: `text/csv` / `text/plain` non-binary. | Fallback + Download aman (`attachment`) | **PASS** (termasuk `xlsx` E2E + 4 unit test fixture) |
| **Presentasi (3)** | `ppt`, `pptx`, `odp` | `ppt`: OLE + `PowerPoint Document`; `pptx`: ZIP + `ppt/presentation.xml`; `odp`: ZIP + ODF presentation mimetype & `content.xml`. | Fallback + Download aman | **PASS** (3 unit test fixture) |
| **Gambar (8)** | `jpg`, `jpeg`, `png`, `webp`, `gif`, `bmp`, `tif`, `tiff` | Magic bytes ketat per format + `finfo` (`\xFF\xD8\xFF`, `\x89PNG`, `RIFF..WEBP`, `GIF87a/89a`, `BM` + DIB header `bmp`, `II*\0` / `MM\0*`). SVG & SVGZ **tetap diblokir**. | `jpg/jpeg/png/webp/gif`: **Ya** (`<img>`); `bmp/tif/tiff`: fallback/download | **PASS** (termasuk `png`, `jpg` E2E + 8 unit test fixture) |
| **Audio (6)** | `mp3`, `wav`, `m4a`, `aac`, `ogg`, `flac` | `mp3` (ID3 + MPEG sync); `wav` (`RIFF..WAVE`, normalisasi `audio/x-wav`/`audio/vnd.wave`/`audio/wave` -> **`audio/wav`**); `m4a` (`ftyp`); `aac` (ADTS/ADIF/`ftyp`); `ogg` (`OggS`); `flac` (`fLaC`). | `mp3/wav/m4a/ogg`: **Ya** (`<audio>`); `aac/flac`: fallback/download | **PASS** (termasuk `TC-405-01B` E2E `.wav` `audio/x-wav -> audio/wav` + 6 fixture) |
| **Video (5)** | `mp4`, `mov`, `avi`, `mkv`, `webm` | `mp4` (`ftyp` non-`qt  `); `mov` (QuickTime atoms); `avi` (`RIFF..AVI `); `mkv`/`webm` (EBML `\x1A\x45\xDF\xA3` + doctype `matroska`/`webm`). | `mp4`: **Ya** (`<video>`); `webm` tag video UI jika `video/*`; `mov/avi/mkv`: download | **PASS** (5 unit test fixture) |
| **Arsip (3)** | `zip`, `rar`, `7z` | `zip`: `ZipArchive::CHECKCONS`, max `2000` entri, max `256 MiB` uncompressed, max rasio `100x`, anti Zip-Slip path traversal; `rar`: `Rar!\x1A\x07`; `7z`: `7z\xBC\xAF\x27\x1C`. *(ZIP kontainer `<=50 MiB` diinspeksi penuh.)* | Fallback + Download | **PASS** (termasuk `zip` E2E + anti Zip-Slip + 3 fixture) |
| **GIS & Spasial (11)** | `kml`, `kmz`, `gpx`, `geojson`, `shp`, `shx`, `dbf`, `prj`, `cpg`, `gpkg`, `gml` | `kml/gpx/gml`: `DOMDocument::loadXML` dengan **`LIBXML_NONET`**, tolak `<!DOCTYPE`/`<!ENTITY` & dangerous markup, verifikasi root/NS OGC; `kmz`: ZIP (`<=500` entri) + wajib `.kml` valid tanpa ext berbahaya; `geojson`: JSON valid + GeoJSON `type` standar; `shp/shx`: magic `9994`, panjang kata = `size/2`, versi `1000`, `shapeType` sah; `dbf`: versi DBF, ukuran header/record, terminator `0x0D`; `prj`: WKT CRS sah (`GEOGCS`/`PROJCS`/dll.); `cpg`: charset label `<=64` byte; `gpkg`: SQLite 3 + wajib tabel `gpkg_contents` & `gpkg_spatial_ref_sys`. | Fallback + Download *(tidak ada map viewer baru per kebijakan addendum)* | **PASS** (termasuk `kml`, `geojson` valid E2E, tolak `xxe.kml` & `invalid.shp` `422` E2E + 11 valid & invalid unit test fixture) |
| **Data Terstruktur (1)** | `json` *(valid)* · **`xml` *(diblokir)* ** | `json`: valid syntax + non-null JSON MIME/text; `.xml` generik **tetap ditolak di `BLOCKED_EXTS`** dengan pesan keamanan standar `HTTP 422`. | Fallback + Download | **PASS** (`data.json` valid PASS; `blocked.xml` -> `422`) |

**Penolakan Keamanan Wajib (`HTTP 422` + S3 Staging Purge + Release Kuota):** `DriveFileValidator::BLOCKED_EXTS` memblokir `24` ekstensi (`html`, `htm`, `xhtml`, `svg`, `svgz`, `xml`, `php`, `phtml`, `phar`, `exe`, `msi`, `bat`, `cmd`, `ps1`, `vbs`, `sh`, `js`, `mjs`, `dll`, `scr`, `com`, `jar`, `apk`, `iso`), disertai deteksi PE/ELF/Mach-O/shebang (`hasExecutableSignature`), active tags (`hasActiveContentTags`), serta *fail-closed inspection ceiling* `50 MiB` (`52428800` byte) untuk kontainer/GIS/JSON. *(Catatan: Extension-to-MIME & inspeksi struktur bukan pengganti antivirus; tidak ada engine AV baru sesuai instruksi.)*

---

## 6. Perbandingan Hasil Master Run Stage 4 (Before vs After)

Perbandingan lengkap **Master Run Awal** (`stage4_master_20261126080022`) vs **Master Run Re-Acceptance** (`stage4_reaccept_20261126175800`):

| Suite | Master Run Awal (`stage4_master_20261126080022`) | Master Run Re-Acceptance (`stage4_reaccept_20261126175800`) | Perubahan Kasus & Status Cleanup (`Re-Acceptance`) |
|---|---|---|---|
| **01 Auth & IAM** | `PASS: 6, FAIL: 3, KNOWN_DEFECT: 1, NOT_IMPLEMENTED: 1` (`60.9s`, `ok: false`) | **`PASS: 10, NOT_IMPLEMENTED: 1`** (`85.8s`, **`ok: true`**) | `ST4-DEF-01` & `ST4-DEF-03` **PASS** (`+4 PASS`); hanya WebSocket `TC-401-07` `NOT_IMPLEMENTED`; `exec: PASS`, `clean` |
| **02 Portal Navigation** | `PASS: 4, NOT_IMPLEMENTED: 1` (`30.4s`, `ok: true`) | **`PASS: 4, NOT_IMPLEMENTED: 1`** (`35.9s`, **`ok: true`**) | Stabil (`TC-402-05` `?file_id=` `NOT_IMPLEMENTED`); `exec: PASS`, `clean` |
| **03 Personal Drive** | `PASS: 4` (`23.4s`, `ok: true`) | **`PASS: 4`** (`25.7s`, **`ok: true`**) | Stabil penuh (privasi mutlak `403` SA/Admin & CRUD); `exec: PASS`, `clean` |
| **04 Office & Resort** | `PASS: 3` (`44.7s`, `ok: true`) | **`PASS: 3`** (`41.1s`, **`ok: true`**) | Stabil (`41` akun × `26` lokasi × `3` role); `exec: PASS`, `clean` |
| **05 File Operations** | `PASS: 3, FAIL: 1, KNOWN_DEFECT: 1, ENV_BLOCKER: 2, NOT_IMPLEMENTED: 3, PARTIAL: 1` (`84.3s`, `ok: false`) | **`PASS: 7, NOT_IMPLEMENTED: 3, PARTIAL: 1`** (`155.8s`, **`ok: true`**) | `ST4-DEF-04` (PDF CSP), `ST4-DEF-05` (WAV), PDF+ZIP download WebKit `2370` + `http_transport 200` + `10` tipe + `51 MiB` **PASS** (`+4 PASS`); `exec: PASS`, `clean` |
| **06 Internal Sharing** | `PASS: 3` (`17.5s`, `ok: true`) | **`PASS: 3`** (`18.1s`, **`ok: true`**) | Stabil (FILE-only public link policy); `exec: PASS`, `clean` |
| **07 Public Link** | `PASS: 2, FAIL: 1, ENV_BLOCKER: 1` (`40.1s`, `ok: false`) | **`PASS: 4`** (`76.1s`, **`ok: true`**) | `ST4-DEF-02` & public PDF download WebKit `2370` **PASS** (`+2 PASS`, `0` blocker!); `exec: PASS`, `clean` |
| **08 Lifecycle & Handover** | `PASS: 3` (`15.7s`, `ok: true`) | **`PASS: 3`** (`17.0s`, **`ok: true`**) | Stabil (`401` token nonaktif, handover scoped, mutasi, sinkron lokasi); `exec: PASS`, `clean` |
| **09 AutoArchive** | `PASS: 2, KNOWN_DEFECT: 1` (`17.4s`, `ok: true`) | **`PASS: 2, KNOWN_DEFECT: 1`** (`12.7s`, **`ok: true`**) | `TC-409-03` (`DISETUJUI` delete) tetap jujur `KNOWN_DEFECT` untuk Stage 6 P1; `exec: PASS`, `clean` |
| **10 DeReporting** | `PASS: 1, BACKEND_ONLY: 1, NOT_IMPLEMENTED: 1` (`11.9s`, `ok: true`) | **`PASS: 1, BACKEND_ONLY: 1, NOT_IMPLEMENTED: 1`** (`21.6s`, **`ok: true`**) | Diperluas menguji `Balai`/`SKW I`/`II`/`III`/Global, `exportCsv`, S3 key, & mutasi creator (`PASS`); `exec: PASS`, `clean` |
| **11 Responsive & Cross-Browser** | `PASS: 2, ENV_BLOCKER: 1` (`34.1s`, `ok: true`) | **`PASS: 2, ENV_BLOCKER: 1`** (`62.2s`, **`ok: true`**) | **WebKit `2370` kini `PASS`** penuh! **Firefox `1555`** lulus active guard/preview/PNG/no-overflow, tetapi `pdf_download` diblokir `IDMan.exe` (`ENV_BLOCKER`); `exec: PASS`, `clean` |
| **12 Security & Negative** | `PASS: 3, KNOWN_DEFECT: 2, BACKEND_ONLY: 1` (`15.9s`, `ok: true`) | **`PASS: 5, BACKEND_ONLY: 1`** (`28.0s`, **`ok: true`**) | `ST4-DEF-06` & `ST4-DEF-07` **PASS** (`+2 PASS`); `exec: PASS`, `clean` |
| **TOTAL KESELURUHAN** | `36 PASS, 5 FAIL, 5 KNOWN_DEFECT, 6 NOT_IMPLEMENTED, 4 ENV_BLOCKER, 1 PARTIAL, 2 BACKEND_ONLY` · **`all_suites_passed: false`** | **`48 PASS, 0 FAIL, 0 ERROR, 1 KNOWN_DEFECT, 6 NOT_IMPLEMENTED, 1 PARTIAL, 2 BACKEND_ONLY, 1 ENV_BLOCKER`** · **`all_suites_passed: true`** | **`+12 PASS`, `-5 FAIL`, `-4 KNOWN_DEFECT`, `-3 ENV_BLOCKER`**, **`0` `page_errors`**, **`0` HTTP `5xx`**, **`0` `network_violations`**, **`12/12` `cleaned`** |

---

## 7. Account Coverage Matrix (47 Akun Uji Utama)

Diperoleh langsung dari [AccountRegistryBuilder.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/AccountRegistryBuilder.php) dan hasil sweep nyata pada `stage4_reaccept_20261126175800` (*pengujian memakai pendekatan sweep per-akun terhadap penempatan induk/asing + cakupan representatif UI, dan **tidak mengklaim** matriks Cartesian penuh pada seluruh aksi browser UI untuk setiap pasangan akun × lokasi*):

| Kelompok Akun | Kode & Jumlah | Cakupan Organisasi (26 Lokasi) | Peran Organisasi (3 Role) | Bagaimana Diuji di Stage 4 Re-Acceptance |
|---|---|---|---|---|
| **Super Admin (1)** | `SA-01` (`1`) | Global (`balai-samarinda` + akses sah ke `4` unit) | `super_admin` (`module_roles['drive'] = 'admin'`) | Sweep API `TC-404-01` (akses ke seluruh 4 unit, ditolak `403` untuk *Drive Saya* pegawai aktif di `TC-403-03`); login UI & kelola IAM/Share/Handover/DeReporting di `stage4-01/02/04/06/08/10/12`. |
| **Admin Kantor (4)** | `ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3` (`4`) | 1 kantor masing-masing (`balai-samarinda`, `skw-1-berau`, `skw-2-tenggarong`, `skw-3-balikpapan`) | `office_admin` (IAM SSoT `drive => 'admin'` + 1 baris `drive_unit_members`) | Sweep API `TC-404-01`: `200` unit induk + `role === 'office_admin'`, `403` seluruh `3` unit asing; UI `ADM-SKW1` melihat tepat `4` resor SKW I (`TC-404-02`), handover scoped `ADM-SKW3`, DeReporting `ADM-SKW2`/`ADM-SKW1`. |
| **Staf Kantor Balai (2)** | `USR-BALAI-1` (`ruang_tu`), `USR-BALAI-2` (`ruang_keuangan`) (`2`) | Balai Samarinda (ruangan Balai) | `user`/`pegawai` (`unit_role: 'editor'`, non-admin) | Sweep API `TC-404-01`; `USR-BALAI-1` diuji penuh di UI Chrome/Firefox (`stage4-03/05/06/11`), `USR-BALAI-2` diuji pada sharing lintas user, *Drive Saya* privasi, isolasi throttle `2FA`, dan browser WebKit `TC-411-03`. |
| **Staf Kantor SKW I–III (6)** | `USR-SKW1-1/2`, `USR-SKW2-1/2`, `USR-SKW3-1/2` (`6`) | Kantor induk `SKW I`, `SKW II`, `SKW III` | `user`/`pegawai` (`unit_role: 'editor'`, non-admin) | Sweep API `TC-404-01` (`space=my` `200`, unit sendiri `200`, 3 unit asing `403`, non-`office_admin`); `USR-SKW1-1` dipakai verifikasi UI folder terbatas & `USR-SKW2-1` pada cross-office isolation. |
| **Polhut Resort (28)** | `USR-R01-A/B` s.d. `USR-R14-A/B` (`2` per resort × `14` resort = `28`) | Seluruh `14` resort aktif (`SKW I = 4`, `SKW II = 5`, `SKW III = 5`) | `user`/`pegawai` (`unit_role: 'editor'`, **0 Manager/Admin Resort**) | Sweep API `TC-404-01` terhadap **seluruh `41` akun baseline**: memverifikasi `role !== 'office_admin'`, `role !== 'resort_manager'`, `200` unit induk, `403` pada 3 unit lain; serta smoke browser isolasi UI resor vs kantor (`TC-404-02`) & rotasi 8 ruangan Balai/14 resor pada L2 `Stage3cAcceptanceE2E`. |
| **`TMP-01` (`USR-BARU`)** | `1` (`resor_01`) | `SKW I` (`resor_01`) | `pegawai` | Siklus awal pegawai baru / `must_change_password` & HTTP `423` gate di `stage4-01`. |
| **`TMP-02` (`USR-MUTASI`)** | `1` (`resor_05`) | `SKW II` -> mutasi lokasi | `pegawai` | Mutasi pegawai & admin lintas kantor (`TC-408-02`: hak kantor lama gugur tanpa auto-promosi di tujuan). |
| **`TMP-03` (`USR-NONAKTIF`)** | `1` (`resor_10`) | `SKW III` (`resor_10`) | `pegawai` | Penonaktifan (`is_active=false`), pencabutan token (`401`), & *Handover* `Arsip Nonaktif` ke `ADM-SKW3` (`TC-408-01`). |
| **`TMP-04` (`ADM-PENGGANTI`)** | `1` (`balai-samarinda`) | Balai Samarinda | `pegawai` -> promosi `office_admin` | Promosi & revokasi `Admin Kantor` melalui `EmployeeAccessController` (IAM SSoT), uji `2FA` wajib (`TWO_FACTOR_ENFORCE=true`), & revokasi 2-context (`stage4-01`, `TC-401-06`). |
| **`TMP-05` (`IAM-NONDRIVE`)** | `1` (`balai-samarinda`) | Balai Samarinda (`access_modules: ['kepegawaian']`) | `pegawai` (`unit_role: null`) | Verifikasi kebijakan **IAM Layanan Dasar Drive (`FND-03`)**: pegawai aktif tetap bisa membuka Drive unit & pribadi namun ditolak `403` atas eskalasi admin/lintas-unit. |
| **`TMP-06` (`USR-SEC-2FA`)** | `1` (`balai-samarinda`) | Balai Samarinda | `pegawai` -> promosi `Admin Kantor` | Pengujian utama `ST4-DEF-01` (wajib ganti sandi + wajib 2FA berurutan, promosi token aktif, modal non-dismiss, StrictMode single-flight `2FA`, TOTP & recovery login) di `stage4-01`. |
| **TOTAL AKUN SINTETIS** | **`47` (`41` + `6`)** | **`26` lokasi (`4` kantor, `14` resor, `8` ruangan)** | **`3` Role** | **`100%` akun uji & datanya dibersihkan (`non_baseline_users: 0`, `non_baseline_employees: 0`) sesudah run.** |

---

## 8. Browser Compatibility, Status IDM & WebKit, & Isolasi Jaringan Firefox

### A. Provisioning Browser & Versi Terpasang (Opsi B)
Berdasarkan [browsers.json](file:///e:/bksda-superapp/frontend/node_modules/playwright-core/browsers.json) Playwright `1.64.1`, biner kompatibel **`firefox-1555`**, **`ffmpeg-1013`**, dan **`webkit-2370`** telah diunduh dari distribusi resmi Playwright ke `%LOCALAPPDATA%\ms-playwright` tanpa mengubah `package.json`, `package-lock.json`, atau dependency npm. *(Catatan: Chromium menggunakan lokal `chromium-1223\chrome-win64\chrome.exe`; revisi `1555` & `2370` menggunakan default Playwright.)*

### B. Matriks Kompatibilitas 3 Engine & Isolasi Jaringan Empiris (`stage4_reaccept_20261126175800`)

| Engine Browser | Route Isolation (`active_route_guard`) | Uji Blokir Outbound (`https://example.com/...`) | Login, Folder, Upload, Preview IMG & PDF (`0` CSP Error) | Completed Browser Download + SHA-256/`PK` (Saat `IDMan.exe` Aktif) | Responsif Mobile (`360x800` / `440x956`) & Overflow | Status Final Stage 4 |
|---|---|---|---|---|---|---|
| **Chromium `1223`** | `true` (`context.route` aktif) | Terblokir penuh | **PASS** (10 tipe + `51 MiB` multipart, `iframe` PDF CSP bersih) | **`51 MiB TXT`: PASS** (`sha256: cfdc93...`); PDF & ZIP **tercetak `ENVIRONMENT_BLOCKER` (IDM)** pada Chromium, tetapi **PASS** via WebKit `2370` & HTTP `200` | **`PASS`** (`1440x900`, `360x800`, `440x956` Light/Dark, `0` horizontal overflow) | **`PASS`** (`TC-411-01`, `TC-405-*`, `TC-407-*`) |
| **Firefox `1555`** | **`true`** *(route handler aktif kompatibel pada `1555`!)* | **`BLOCKED: NS_ERROR_FAILURE`** (`probePage.goto`) | **PASS** (login, buat folder, upload, preview PNG & PDF `0` CSP error) | **PNG `69 B`: PASS** (`sha256: b1ff9c...`); **PDF: `ENVIRONMENT_BLOCKER`** (`IDMan.exe` PID `16832` timeout `10000ms` / `25000ms`) | Desktop `1440px` `hasOverflow: false`; `mobile_resize_supported: false` (headless Windows `1555` menolak resize dalam 5s) | **`ENVIRONMENT_BLOCKER`** (`TC-411-02`, khusus `pdf_download` akibat IDM) |
| **WebKit `2370`** | **`true`** (`context.route` aktif) | **`BLOCKED: Blocked by Web Inspector`** (`probePage.goto`) | **PASS** (login, buat folder, upload, preview PNG & PDF `0` CSP error) | **PNG `69 B` (`b1ff9c...`), PDF `662 B` (`087393...`), PDF `653 B` (`f447bb...`), Folder ZIP `270 B` (`c687c9...`), Public Link PDF `649 B` (`b48e20...`): SEMUA `PASS`!** | **`PASS`** (`viewportWidthChecked: 360`, `mobile_resize_supported: true`, `hasOverflow: false`) | **`PASS`** (`TC-411-03`, `TC-405-04/05`, `TC-407-01`) |

### C. Distingsi 4 Tahap Akses Objek & Status `IDMan.exe` Host Windows
Sesuai aturan pelaporan empat tahap:
1. **Preview URL Issuance:** `GET /api/drive/files/{id}/url` mengembalikan presigned `inline` + audit `preview_url_issuance` (`PASS`).
2. **Download URL Issuance:** `GET /url?download=1`, `POST /zip-token`, `POST /drive/s/{token}/download` mengeluarkan URL download bertanda tangan + audit `download_url_issuance` (`PASS`).
3. **Actual Object Access:** HTTP `GET` ke presigned S3 / ZIP stream mengembalikan `200 OK`, cocok `SHA-256` & header ZIP `PK` (`PASS`).
4. **Completed Browser Download:** Pada host Windows uji, `IDMan.exe` (PID `16832`) aktif tanpa dimatikan dan tanpa modifikasi Registry/CORS/IDM. IDM mengintersepsi stream `.pdf`/`.zip` pada **Chromium `1223`** dan `.pdf` pada **Firefox `1555`**, namun **Playwright WebKit `2370`** tidak terintersepsi IDM sehingga membuktikan seluruh *completed browser download* nyata di Stage 4 (`TC-405-04`, `TC-405-05`, `TC-407-01`, `TC-411-03`).
- **Pengajuan Konfigurasi Opsional (Terpisah):** Apabila eksekusi di host Windows ini ingin membuat Firefox `1555` `pdf_download` juga `PASS`, dibutuhkan penambahan pengecualian URL `127.0.0.1` / `localhost` pada pengaturan IDM secara terpisah atas persetujuan User.

---

## 9. Hasil Regresi Frontend, Backend Terarah, Real PostgreSQL/RustFS, & Full PHPUnit

Seluruh kategori hasil dilaporkan terpisah secara jujur sesuai §6 persetujuan addendum:

| Jenis Pemeriksaan | Scope & Profil | Hasil & Angka Persis | Status |
|---|---|---|---|
| **Frontend TypeScript (`npx tsc --noEmit`)** | Seluruh workspace frontend | Exit `0` (`0` errors) pasca seluruh edit frontend | **`PASS`** |
| **Frontend ESLint (`npx eslint`)** | Seluruh `9` file frontend yang diubah (`api.ts`, `auth-store.ts`, `next.config.ts`, `portal/*`, `drive/*`, `drive/s/[token]`) | Exit `0` (`0` errors, `0` warnings) pasca seluruh edit frontend | **`PASS`** |
| **Backend Targeted SQLite (11 Suite Drive/IAM/Security)** | `Stage4RemediationSecurityTest`, `DriveCentralizedIamAuthorizationTest`, `DriveAuditRemediationTest`, `DriveSecurityAndIntegrityTest`, `DriveDeepRootSecurityTest`, `DriveRootConcurrencyAndMultipartTest`, `DriveTest`, `DriveShareTest`, `DriveZipDownloadTest`, `DriveHierarchicalResorRBACTest`, `DriveLayoutAndSecurityRegressionTest` | **`88 tests, 88 passed, 835 assertions`** (`20,563ms`) sebelum polish akhir `DriveAccess`/`FormBuilderController` | **`PASS`** |
| **Backend Targeted SQLite Re-Run (4 Suite Kunci Pasca-Edit Final)** | `Stage4RemediationSecurityTest` (termasuk `4` test / `248` assertions untuk `DriveFileValidator`, throttle, DeReporting), `DriveCentralizedIamAuthorizationTest`, `DriveSecurityAndIntegrityTest`, `DriveAuditRemediationTest` | **`28 tests, 28 passed, 593 assertions`** (`9,460ms`) pasca edit final `DriveAccess.php` & `FormBuilderController.php` | **`PASS`** |
| **Integration `Stage3cAcceptanceE2E` (`:5445` PG + `:9012` RustFS)** | 5 suite TO-BE Stage 3C (`INTEGRATION_E2E`) pasca edit final | **`5 tests, 5 passed, 725 assertions`** (`67,419ms`) | **`PASS`** |
| **Integration `DriveIntegrationE2E` (`:5445` PG + `:9012` RustFS)** | 9 suite Stage 2 preflight + Stage 3B TO-BE (`INTEGRATION_E2E`) pasca edit final | **`9 tests, 9 passed, 465 assertions`** (`27,633ms`) | **`PASS`** |
| **PostgreSQL-Only `SuratTugasPostgresConcurrencyTest` (`:5445`)** | `php vendor/bin/phpunit -c phpunit.e2e.xml tests/Feature/SuratTugasPostgresConcurrencyTest.php` pasca edit final (`task-11246`) | **`2 tests, 2 passed, 10 assertions, 0 skipped`** (`465ms`) | **`PASS`** |
| **Full Default PHPUnit (`php vendor/bin/phpunit`, SQLite, `task-11246`)** | Seluruh suite backend default pasca edit final (`297,259ms`) | **`676 tests, 670 passed, 7289 assertions, 4 failed, 2 skipped`** — **`0` new regression** | **`PASS (Drive/Scope) / 4 Existing Non-Drive Baseline Failures`** |

### Rincian Pemisahan 4 Existing Failure & 2 Skipped pada Full Default PHPUnit (`task-11246`)
Keempat test gagal di bawah **bukan bagian dari modul Drive / remediasi Stage 4**, tidak diubah maupun dilemahkan assertion-nya, pesan kegagalannya identik persis sebelum dan sesudah remediasi Stage 4, dan tetap masuk Backlog Stage 6:
1. **`Tests\Unit\PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated`** ([PowerOfAttorneyResourceTest.php:11](file:///e:/bksda-superapp/backend/tests/Unit/PowerOfAttorneyResourceTest.php#L11)): gagal asser bahwa `'/api/bmn/power-of-attorneys//ktp'` adalah `null` (*existing non-Drive BMN resource contract*).
2. **`Tests\Feature\PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference`** ([PortalNotificationLifecycleTest.php:380](file:///e:/bksda-superapp/backend/tests/Feature/PortalNotificationLifecycleTest.php#L380)): gagal asser `0 === 1` pada riwayat notifikasi Surat Tugas (*existing Stage 6 backlog*).
3. **`Tests\Feature\SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details`** ([SuratTugasFullSchemaSecurityTest.php:141](file:///e:/bksda-superapp/backend/tests/Feature/SuratTugasFullSchemaSecurityTest.php#L141)): test mengharapkan token user (`$user->tokens()->count() === 0`) tercabut saat modul dicabut IAM, sedangkan kebijakan Centralized IAM Stage 3B mempertahankan sesi hidup sambil memblokir akses dengan `HTTP 403` (*existing Stage 6 alignment*).
4. **`Tests\Feature\SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token`** ([SuratTugasFullSchemaSecurityTest.php:281](file:///e:/bksda-superapp/backend/tests/Feature/SuratTugasFullSchemaSecurityTest.php#L281)): `conflicts.0.keterangan` bernilai `null` bukannya `'Cuti Aktif'` (*existing non-Drive Surat Tugas Stage 6 backlog*).
- **2 Skipped Default SQLite Tests:** Merupakan kedua test di `SuratTugasPostgresConcurrencyTest` yang menuntut PostgreSQL; telah diverifikasi **lulus nyata `2/2 PASS` (`10` assertions)** pada E2E PostgreSQL `:5445` (`task-11246`).

---

## 10. Integritas Database, RustFS, Kuota, Manifest Cleanup & Kebersihan Lingkungan

Hasil audit pasca-Master Run (`stage4_reaccept_20261126175800/stage4-summary.json` & pengecekan runtime):
- **Database E2E (`:5445 / bksda_superapp_e2e`):** `post_run_integrity.clean: true`, `orphan_db_count: 0` (seluruh `16` kategori non-baseline `0`: `non_baseline_users: 0`, `drive_files: 0`, `drive_uploads: 0`, `drive_shares: 0`, `dr_forms: 0`, `st_assignment_letters: 0`, `kpg_employee_leave_requests: 0`, dll.).
- **Topologi Organisasi Utuh:** `drive_units: 4`, `offices: 4`, `resorts: 14` (`4 + 5 + 5`), `rooms: 8`, `total_active_locations: 26`, `synced_org_folders: 26`, `orphan_org_folders: 0`.
- **RustFS E2E (`:9012`):** `orphan_s3_count: 0`, `s3_drive_leftovers: []`, `s3_legacy_leftovers: []`, `incomplete_multipart_count: 0`.
- **Rekonsiliasi Kuota:** `post_run_quotas.consistent: true`, `negative_file_sizes: 0`, `negative_upload_sizes: 0`, `active_reservations: 0`, `stale_unclosed_uploads: 0`, `unit_mismatches: []`, `units_checked: 4`.
- **Manifest & Stale Lock:** Setiap suite melaporkan secara terpisah `execution_status` & `cleanup_status` (memenuhi aturan bahwa manifest `cleaned` tidak menutupi kegagalan test); `stale_lock_count: 0`, `stale_runs: []`.
- **Listener, Proses & Redaksi Rahasia:** `0` listener TCP pada port `3001` & `8001`; `0` proses Playwright (`firefox.exe`/`Playwright.exe`) tertinggal; `0` kebocoran sandi/token/TOTP secret/presigned signature pada seluruh laporan & JSON re-acceptance.

---

## 11. Updated RTM 22 Fase & Consolidated Remaining Stage 6 Backlog

### A. Pembaruan RTM 22 Fase (Pasca Stage 4 Re-Acceptance)
Ringkasan status terkini **22 Fase** (rincian lengkap tercantum di [05-test-case-catalog.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/05-test-case-catalog.md)):
- **Fase `01`–`03`, `05`–`06`, `08`–`09`, `13`–`17`:** **`PASS`** penuh di Layer 1, Layer 2, dan Layer 3 (`3` role tanpa Manager/Admin Resor; privasi *Drive Saya* `403`; handover & mutasi bersih).
- **Fase `04` (Auth, IAM, 2FA `423`, Throttle):** **`PASS`** penuh `TC-401-01..06` (termasuk `ST4-DEF-01` & `ST4-DEF-03`); `TC-401-07` WebSocket `UserAccessChanged` tercatat jujur `NOT_IMPLEMENTED` (`BROADCAST_CONNECTION=null`).
- **Fase `07` (Operasi File & Validasi):** **`PASS`** `TC-405-01..05` (termasuk `ST4-DEF-04`, `ST4-DEF-05`, `ST4-DEF-06`, 47 format, `51 MiB` multipart, PDF/ZIP download WebKit `2370`); `TC-405-06..08` `NOT_IMPLEMENTED`, `TC-405-09` `PARTIALLY_IMPLEMENTED`.
- **Fase `10` (Cross-Module):** **`PASS Core`** (`TC-409-01/02`, `TC-410-01` DeReporting Balai/SKW I–III/Global + `exportCsv` + key S3 + imutabilitas); `TC-409-03` hapus cuti `DISETUJUI` tercatat **`KNOWN_DEFECT`** (Backlog Stage 6 P1); `TC-410-02` `BACKEND_ONLY`; `TC-410-03` `NOT_IMPLEMENTED`.
- **Fase `11` (Sharing Internal & Public Link):** **`PASS`** penuh `TC-406-01..03` & `TC-407-01..03` (termasuk `ST4-DEF-02`, `FILE-Only` public share policy, & unduh WebKit `2370`).
- **Fase `12` (Search, Star, Views):** **`PASS`** `TC-402-01..04`; `TC-402-05` `?file_id=` `NOT_IMPLEMENTED`.
- **Fase `18` (Concurrency `FOR UPDATE`):** **`PASS Baseline L2`** (`2/2` di `:5445` + Stage 3C Suite 4); Load penuh Layer 4 **`PENDING_NEXT_STAGE` (Stage 5)**.
- **Fase `19` (Security Abuse & Validasi `422`):** **`PASS`** `TC-412-02A/02B/03/04A/04B` (termasuk `ST4-DEF-06` & `ST4-DEF-07`); `TC-412-01` Quota & Audit Log UI **`BACKEND_ONLY`**.
- **Fase `20` (Backup/Restore DR `5446`/`9022`):** **`PENDING_NEXT_STAGE` (Stage 5)**.
- **Fase `21` (Cross-Engine Browser & Load):** L3 Chromium `1223` & WebKit `2370` **`PASS`**, Firefox `1555` active guard/preview/PNG **`PASS`** dengan `pdf_download` `ENVIRONMENT_BLOCKER` (IDM); L4 Load `5->41` **`PENDING_NEXT_STAGE` (Stage 5)**.
- **Fase `22` (Audit Log, Redaksi & 0-Orphan):** **`PASS L2+L3`** (`0` leak, `0` orphan DB/S3, `0` violation); L4 **`PENDING_NEXT_STAGE` (Stage 5)**.

### B. Consolidated Remaining Stage 6 Backlog (Tetap Dipertahankan Utuh)
1. **P1 — Production Release Blocker:**
   - Hentikan penghapusan arsip resmi `is_locked_archive=true` saat cuti berstatus `DISETUJUI` dihapus (`TC-409-03`: `EmployeeLeaveController`, `EmployeeLeaveRequestController`).
   - Perbaiki model sumber `BackfillArchiveDocuments --module=cuti` (`EmployeeLeave` -> `EmployeeLeaveRequest` di [BackfillArchiveDocuments.php:75](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php#L75)).
2. **Migration & Environment Reconciliation Blocker:**
   - **Audit & Rekonsiliasi Organisasi Database Development (`:5435 / bksda_superapp`):** Temuan `26` baris `bmn_locations` vs `1` baris `drive_folders` di database development (tidak tersentuh di Stage 4).
   - **Legacy `office_admin` tanpa IAM Grant:** Perluasan `drive:migrate-stage3b` untuk memindai `whereIn('role', ['manager', 'office_admin'])` dan memvalidasi terhadap `users.module_roles['drive'] === 'admin'`.
   - **Proposal Audit Mapping & Migrasi Aman Key S3 Legacy DeReporting (Baru):** Sebelum atau selama Stage 6, buat perintah dry-run/apply teraudit mengacu pola [MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php) (`--dry-run` / `--apply` / `--rollback=<manifest>` / `--confirm-production` + larangan menyentuh `:5435` tanpa otorisasi terpisah):
     1. Inventarisasi baris `drive_files` dengan `source_module = 'dereporting'` dan `s3_key LIKE 'units/balai-samarinda/dereporting/%'` sementara `drive_files.unit_id != <balai_unit_id>` (atau formulir induk `dr_forms.owning_unit_id != <balai_unit_id>`).
     2. Hasilkan manifest JSON pemetaan `source_key -> target_key` (`units/{actual_unit_slug}/dereporting/...`), eksistensi objek di S3/RustFS, dan ukuran/checksum SHA-256 sumber.
     3. Pada `--apply` (hanya pasca persetujuan migrasi data asli & backup snapshot), salin objek ke `target_key`, verifikasi `size_bytes`/checksum di tujuan, perbarui `drive_files.s3_key` dalam transaksi DB, simpan manifest untuk `--rollback` atomik, dan baru bersihkan `source_key` setelah verifikasi sukses.
3. **Pre-Existing Non-Drive Failures & Cross-Module Throttles:**
   - Selaraskan `4` existing failure non-Drive (`PowerOfAttorneyResourceTest:11`, `PortalNotificationLifecycleTest:380`, `SuratTugasFullSchemaSecurityTest:141` & `:281`).
   - Tambahkan prefix argumen ke-3 unik pada rute `throttle:` unprefixed di 6 modul luar scope (`CMS`, `DeReporting`, `Inventory`, `Kepegawaian`, `Keuangan`, `SuratTugas`).
4. **Operational UI & Feature Gaps (Jangan Diperluas Sebelum Stage 6):**
   - Wajib/Prioritas Stage 6: **`Quota Management UI`** (`BACKEND_ONLY`), **`Drive Audit Log UI`** (`BACKEND_ONLY`).
   - Gap UX / Enhancement Non-Blocker Stage 5: `DeReporting Share Response Folder UI` (`TC-410-02`, `BACKEND_ONLY`), `Upload Cancel In-Progress` (`TC-405-08`), `Manual Upload Retry` per-item (`TC-405-09`, `PARTIALLY_IMPLEMENTED`), `Deep-link File (?file_id=)` (`TC-402-05`), `Shared by Me`, `WebSocket UserAccessChanged` (`TC-401-07`), plus backlog produk opsional (`Multi-select`, `Right-click Context Menu`, `DeReporting Photo Gallery UI`, `Copy`, `Folder Upload`, `Recent Files`, `Version History`, `File Locking`, `Thumbnail`, `Server-side Sort`, `Content-Hash Duplicate Check`).
   - **Kebijakan Tetap:** `Public Folder Link` tetap **`OUT_OF_SCOPE`** (*FILE-only policy*).
5. **Defense-in-Depth & Production Hosting:**
   - Evaluasi *authenticated download gateway* / TTL sub-menit terhadap residual presigned URL untuk dokumen arsip sensitif.
   - Konfirmasi exact production storage hostname (`https://storage.bksdakaltim.web.id` vs `https://storage.bksdakaltim.net`) via `NEXT_PUBLIC_STORAGE_ORIGIN` sebelum deploy production.

---

## 12. Prasyarat Masuk Stage 5 (`STOP BEFORE STAGE 5`)

Stage 5 (**Layer 4 — Concurrency Nyata, Beban Bertahap `5 -> 10 -> 20 -> 41` User, Fault Injection, & Backup/Restore DR pada `:5446` & `:9022`**) siap dimulai **hanya setelah** User memberikan persetujuan eksplisit untuk melangkah ke Stage 5, dengan prasyarat:
1. Profil isolasi Stage 5 tetap memblokir `:5435`, `:9002`, `:8000`, `:3000`, dan production; container DR menggunakan profile terpisah (`e2e-db-dr:5446`, `e2e-rustfs-dr:9022`).
2. Jika ingin menghilangkan 1-satunya `ENVIRONMENT_BLOCKER` Firefox `1555` (`IDMan.exe` OS interception PDF) pada run Windows mendatang, ajukan konfigurasi pengecualian localhost pada IDM secara terpisah *(bukan blocker Stage 5 karena WebKit `2370` & Chromium `1223` sudah terverifikasi)* .
3. Catatan bahwa hasil benchmark Stage 5 dilakukan di lingkungan E2E terisolasi dan backlog P1 Stage 6 wajib diselesaikan sebelum status rilis menjadi *Production Ready*.

**`STOP BEFORE STAGE 5`** — Menunggu keputusan User untuk memulai Stage 5.
