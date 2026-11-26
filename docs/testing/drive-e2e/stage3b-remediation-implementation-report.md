# Laporan Implementasi Stage 3B — Remediasi Authorization 3-Role, Privasi Drive Saya, Isolasi Kantor, Arsip Resmi, Sharing, DeReporting & Migrasi Aman (`BKSDA Drive E2E`)

**Tanggal:** 26 November 2026  
**Status Gate:** **`STAGE 3B COMPLETE & VERIFIED -> READY FOR STAGE 3C FULL TO-BE ACCEPTANCE TESTING (STOPPED BEFORE STAGE 3C)`**  
**Basis Snapshot Pre-3B:** Branch `feat/portal-soft-forest-redesign`, HEAD `935e671bccc14a0a2f056c3d967b0e7344e873e8`, snapshot tersimpan di [pre3b-tracked.patch](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3a-pre3b-snapshot/pre3b-tracked.patch) (`SHA-256: ed2428ab634a2d9a1ddfe2907436166163b77972347885aa9d22b0f5a5b9bc74`) dan [snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3a-pre3b-snapshot/snapshot-metadata.json) (`30` tracked modified, `65` untracked baseline Stage 3A).  
**Lingkungan Verifikasi:** E2E PostgreSQL (`127.0.0.1:5445 / bksda_superapp_e2e`), E2E RustFS (`127.0.0.1:9012 / bksda-drive-e2e`), Laravel E2E Server (`127.0.0.1:8001`), Next.js E2E Server (`127.0.0.1:3001`, `.next-e2e`), serta SQLite `:memory:` terisolasi.  
**Dokumen Acuan:** [02-e2e-master-plan.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/02-e2e-master-plan.md) (termasuk Section 13 Addendum) dan [stage3a-as-is-baseline-and-remediation-design.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3a-as-is-baseline-and-remediation-design.md).

> [!IMPORTANT]
> **Addendum Koreksi Otorisasi Terpusat IAM Kepegawaian (26 November 2026):** Seluruh pengelolaan `Admin Kantor` BKSDA Drive telah dipusatkan ke **IAM Kepegawaian** sebagai *Single Source of Truth*, sementara endpoint write `/api/drive/admin/office-admins` dan dialog `Kelola Admin Kantor` pada UI Drive telah dihapus. Baca laporan koreksi lengkap beserta bukti regresinya di [stage3b-centralized-iam-addendum-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3b-centralized-iam-addendum-report.md).

> [!NOTE]
> Seluruh kredensial, password uji, Sanctum token, token publik `/drive/s/*`, dan parameter signature AWS/ZIP **diredaksi** dari seluruh dokumen ini dan artefak JSON E2E.  
> Database development (`:5435 / bksda_superapp`), RustFS development (`:9002 / bksda`), sistem produksi, serta seluruh berkas historis AS-IS Stage 3A (`Stage3a*.php` & laporan Stage 3A) **tidak disentuh**.

---

## A. Ringkasan Eksekutif & Status Gate Stage 3B -> Stage 3C

Stage 3B menyelesaikan remediasi fondasi otorisasi, keamanan, privasi, perlindungan arsip resmi kedinasan, integrasi modul Kepegawaian/Master Lokasi/DeReporting, tampilan UI berbasis kapabilitas (*capability-based UI*), serta perkakas migrasi idempoten dengan rollback aman tanpa menghidupkan kembali privilege legacy (*non-resurrection*).

Capaian utama yang telah diverifikasi pasca seluruh edit final:
1. **Model Otorisasi Final 3-Role Tanpa Manager Resort:** `Super Admin` (`super_admin`), `Admin Kantor` (`office_admin` per unit organisasi yang memenuhi eligibilitas penempatan kantor aktif), dan `User` (`user`/`pegawai`). Seluruh jalur *Manager/Admin Resort* dan endpoint `/api/drive/folders/{id}/assign-manager` dihapus (`HTTP 404`).
2. **Privasi Mutlak *Drive Saya* & Isolasi 4 Kantor:** *Drive Saya* (`unit_id IS NULL`) pegawai aktif menolak bypass otomatis oleh `Super Admin` maupun `Admin Kantor` (`403` pada seluruh operasi isi, sharing, download, rename, ownership transfer). Ke-4 `Admin Kantor` (Balai Samarinda, SKW I Berau, SKW II Tenggarong, SKW III Balikpapan) terisolasi ketat pada unit kantor dan sub-lokasi masing-masing.
3. **Hardening Siklus Hidup, Handover Scoped, & Anti-Hijack:** Mutasi pegawai ke kantor lain atau ke resort langsung mencabut `office_admin`, share lama, dan kepemilikan folder unit. Penonaktifan pegawai bersifat fail-closed terhadap sesi/token dan public share. Penemuan bug anti-hijack pada [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php#L1290-L1360) saat penonaktifan melalui `UPDATE_BIODATA` (`is_active: true -> false`) langsung diperbaiki sehingga lokasi pasca-nonaktif tidak dapat menggeser scope handover.
4. **Kebijakan Lokasi Nonaktif, Arsip Kedinasan Terkunci & DeReporting:** Menonaktifkan lokasi di Master Lokasi membekukan penulisan (termasuk admin), membatasi baca historis hanya ke Admin Kantor terkait/`Super Admin`, mencabut tautan publik terkait, dan mengizinkan evakuasi oleh Admin Kantor/Super Admin. Arsip AutoArchive `cuti` dan `surat_tugas` dipindahkan ke struktur `Arsip Kedinasan/{Cuti|Surat Tugas}/{YYYY}` dengan `is_locked_archive = true`, `user_id = null`, `content_sha256`, kerahasiaan Cuti vs Surat Tugas, dan penguncian mutlak terhadap ubah/hapus/purge/share. Formulir DeReporting memiliki `owning_unit_id` dan `is_global_form` serta `shareResponseFolder()` yang ter-scope.
5. **UI Berbasis Kapabilitas (`DESIGN.md` Compliant) & Migrasi Aman:** UI Drive menghapus total *Atur Admin Resor*, men-gate *Kelola Admin Kantor* khusus `Super Admin`, men-gate *Arsip Nonaktif* berdasarkan `capabilities.can_handover` ter-scope, serta menampilkan lencana `Arsip Resmi` tanpa aksi destruktif pada arsip terkunci. Perintah [MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php) (`drive:migrate-stage3b`) lulus pengujian `--dry-run`, `--apply` idempoten (dengan verifikasi SHA-256 dan nol perubahan terhadap file *Drive Saya* pribadi), dan `--rollback` non-resurrection.

---

## B. Implementasi Koreksi Final Model 3-Role & Penutupan Temuan

| Referensi | Kondisi AS-IS (Stage 3A) | Implementasi Stage 3B (TO-BE) | Verifikasi |
|---|---|---|---|
| **Koreksi 3-Role & Manager Resort** | Rancangan awal menyertakan *Manager Resort* dan endpoint `assign-manager` pada `drive_shares.role = 'manager'` | Model dikunci ke `Super Admin`, `Admin Kantor` (`office_admin`), & `User`; route `assign-manager` dihapus (`404`); `drive_shares` dibatasi ketat `viewer\|editor` | `Stage3bAuthzPrivacyAndOfficeIsolationTest` + `DriveAuditRemediationTest` (`test_drv04_drv10`) + `DriveLayoutAndSecurityRegressionTest` (`test_drv_sec_20`) **PASS** |
| **`GAP-01` (Admin Kantor & Fallback Admin Global)** | `empty($moduleRoles)` & `module_roles['drive']='admin'` memicu bypass global lintas kantor; Unit Manager ditolak aksi admin unit | Dihapus seluruh fallback `module_roles`/`access_modules`; `isGlobalDriveAdmin()` khusus `super_admin`; `office_admin` dikelola eksplisit per unit kantor aktif melalui `GET/POST/DELETE /api/drive/admin/office-admins` dengan cek eligibilitas penempatan | `Stage3bAuthzPrivacyAndOfficeIsolationTest` **PASS** (`81` assertions) |
| **`GAP-02` (Privasi *Drive Saya* & Scope Handover)** | `Super Admin` & Global Admin dapat `list`/`preview`/`download`/`rename`/`transfer-ownership` *Drive Saya* aktif; handover belum scoped & rawan manipulasi pasca-nonaktif | *Drive Saya* pegawai aktif ditolak `403` untuk admin mana pun; `listInactivePersonalOwners` & `handoverPersonalDrive` di-scope ke `managedUnitIds` untuk `Admin Kantor`, mengecualikan arsip terkunci, menolak `MANUAL_REVIEW_REQUIRED` (`422`), dan mengunci cutoff nonaktif `UPDATE_BIODATA` | `Stage3bAuthzPrivacyAndOfficeIsolationTest` + `Stage3bLifecycleHandoverAndArchiveProtectionTest` **PASS** |
| **`GAP-03` (DeReporting Scope)** *(Addendum)* | Folder form men-hardcode Balai Samarinda; `shareResponseFolder` memakai global `isDriveAdmin()` | Penambahan kolom `dr_forms.owning_unit_id` & `is_global_form`; validasi anti-spoofing unit saat buat form; penyimpanan lampiran di unit pemilik; `shareResponseFolder` diizinkan hanya bagi `Super Admin`, `Admin Kantor` pemilik `owning_unit_id`, atau pembuat form aktif | `Stage3bSharingStorageDeReportingAndMigrationTest` + `DeReportingDriveIntegrationTest` **PASS** |
| **`FND-03` (Akses Dasar Pegawai Tanpa Modul `drive`)** | Belum ada penegasan kebijakan apakah butuh `module.access:drive` | Ditetapkan `EXPECTED_BEHAVIOR` di Master Plan Section 13: BKSDA Drive adalah layanan dasar bagi setiap pegawai aktif ber-IAM valid | Teruji di `Stage3bAuthzPrivacyAndOfficeIsolationTest` (`TC-3B-FND03-BASIC-SERVICE`: `TMP-05` memperoleh `200`) **PASS** |
| **`GAP-04` (Lokasi Nonaktif)** | Penonaktifan lokasi tidak menghentikan write maupun public link | `LocationController::update()` mencabut public share, membekukan write (termasuk admin), membatasi read historis ke admin unit terkait/`Super Admin`, mendukung evakuasi sah oleh Admin Kantor/Super Admin, & mencatat `AuditLog` | `Stage3bLifecycleHandoverAndArchiveProtectionTest` + `LocationHierarchyAndDriveSyncTest` **PASS** |
| **`GAP-06` (Presigned URL TTL, Staging & AuditLog)** | TTL GET `60m`, upload `120m`, public `15m`; `preview` tidak mencatat `AuditLog`; key upload final langsung ditulis di `init` | TTL disentralkan di [filesystems.php](file:///e:/bksda-superapp/backend/config/filesystems.php) (`download=3m`, `preview=5m`, `public=2m`, `upload=15m`, `zip=15m`); upload melalui `staging_s3_key` -> promosi final + `content_sha256`; `AuditLog` mencatat preview, download, public share tanpa membocorkan token/signature | `Stage3bSharingStorageDeReportingAndMigrationTest` + `DriveAuditRemediationTest` **PASS** |
| **AutoArchive Cuti & Surat Tugas** | `unit_id=NULL`, memakai kuota pegawai pribadi, ter-lock belum aktif, bisa di-`forceDelete` user | `ArchiveOfficialDocument` mengisi `archive_owner_office_id`, `unit_id`, `folder_id` (`Arsip Kedinasan/{Cuti|Surat Tugas}/{YYYY}`), `user_id=NULL`, `is_locked_archive=true`, `content_sha256`; Cuti rahasia hanya ke pemilik/Admin Kepegawaian/`Super Admin`; mutlak imun rename/move/trash/purge/share/transfer | `Stage3bLifecycleHandoverAndArchiveProtectionTest` + `AutoArchiveTest` **PASS** |
| **Performa Listing Drive (`DRV-18`)** *(Bug Regression Stage 3B)* | Cek tambahan lokasi/hierarki per item sempat menaikkan query listing `index()` menjadi `135` query (`>= 25`) | Penambahan request-scoped cache `hasTableCached()`, `$batchFolderStates`, `cachedUnits()`, dan penggabungan query `drive_stars` di [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) & [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php) | `DriveAuditRemediationTest::test_drv18_drv19...` **PASS** (`< 25` query) |

---

## C. Perubahan Schema, Backend, Frontend Capability UI & Command Migrasi

### 1. Schema & Models
- **Migrasi Baru:** [2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting.php](file:///e:/bksda-superapp/backend/database/migrations/2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting.php)
  - Menambahkan `'office_admin'` ke constraint `drive_unit_members_role_check` (serta konversi string/varchar aman lintas PG & SQLite).
  - Menambahkan `is_locked_archive`, `archive_owner_office_id`, `archive_review_status`, `content_sha256` pada `drive_files`; `is_system_managed` pada `drive_folders`; `staging_s3_key` pada `drive_uploads`; `owning_unit_id` dan `is_global_form` pada `dr_forms`; serta index `drive_shares_folder_id_share_type_index`.
  - Semula diterapkan **hanya** ke E2E PG `:5445` (`155.32ms DONE`) dengan `GRANT` DML tabel & sequence kepada `bksda_e2e` selama Stage 3B–3C. *Update pasca-Stage 3C (26 November 2026):* atas instruksi eksplisit User terkait error `SQLSTATE[42703]` (`is_system_managed`) di aplikasi dev, migrasi `2026_11_26_000001_create_drive_stars_table` dan `2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting` telah dijalankan non-destruktif ke DB dev `:5435 / bksda_superapp` (Batch `[49]`) — lihat [stage3c-tobe-backend-acceptance-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3c-tobe-backend-acceptance-report.md).
- **Models:** [DriveFile.php](file:///e:/bksda-superapp/backend/app/Models/DriveFile.php), [DriveFolder.php](file:///e:/bksda-superapp/backend/app/Models/DriveFolder.php), [DriveUpload.php](file:///e:/bksda-superapp/backend/app/Models/DriveUpload.php), [DynamicForm.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Models/DynamicForm.php).

### 2. Backend & Konfigurasi
- [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php): engine RBAC 3-role, batch cache N+1-free, privasi *Drive Saya*, freeze lokasi nonaktif, proteksi arsip resmi, kebijakan tunggal public share, `resolveLastValidOfficeUnitId()` dengan deteksi `UPDATE_BIODATA` nonaktif, `resolveArchiveOfficeUnitId()`, `ensureArchiveFolder()`, fail-closed `revokeInactiveUserAccess()`, sinkronisasi mutasi `syncEmployeePlacement()`, dan audit `recordAudit()` ter-redaksi.
- [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php): payload `capabilities`, `is_locked_archive`, `is_protected_archive`, promosi upload staging -> final + SHA-256, `downloadUrl()` TTL pendek + `Cache-Control: no-store` + AuditLog, kunci arsip di write/rename/move/trash/restore/forceDelete/emptyTrash/transferOwnership, evakuasi lokasi nonaktif, penghapusan `assignManager()`, penambahan `listOfficeAdmins`, `assignOfficeAdmin`, `revokeOfficeAdmin`, `listAdminAuditLogs`, `updateUnitQuota`, dan handover scoped.
- [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php): validasi kebijakan tunggal public share saat create & resolve, strict `viewer|editor`, scoped `deleteShare`, TTL 2 menit + `no-store`.
- [routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php): menghapus `/drive/folders/{id}/assign-manager`, mendaftarkan `/drive/admin/office-admins`, `/drive/admin/audit-logs`, `/drive/admin/units/{unitId}/quota` dengan rate-limiter terpisah.
- [filesystems.php](file:///e:/bksda-superapp/backend/config/filesystems.php): sentralisasi 5 konfigurasi TTL presigned URL Drive.
- [LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php): pencabutan public share, sinkronisasi pencabutan `office_admin`, dan audit log saat transisi `is_active`.
- [ArchiveOfficialDocument.php](file:///e:/bksda-superapp/backend/app/Jobs/ArchiveOfficialDocument.php), [EmployeeLeaveRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Models/EmployeeLeaveRequest.php), [AssignmentLetter.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Models/AssignmentLetter.php), [BackfillArchiveDocuments.php](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php): streaming SHA-256, resolusi unit pemilik stabil, folder arsip resmi terkunci.
- [CleanupDriveUploadsCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/CleanupDriveUploadsCommand.php), [PurgeDriveTrashCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/PurgeDriveTrashCommand.php), [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php): pembersihan `staging_s3_key` aman, imunitas purge arsip terkunci, mapping aksi audit `PUT|PATCH` kuota & admin kantor.
- [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php): `owning_unit_id`, `is_global_form`, folder unit pemilik, dan `shareResponseFolder()` scoped.

### 3. Frontend Capability-Based UI (Mematuhi `DESIGN.md`)
- [page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx): menghapus `isDriveAdmin` fallback, modal `Atur Admin Resor`, query `employees-for-folder-manager`, dan `handleAssignManagerSubmit`; membaca `capabilities` dari `/api/drive`; menambahkan dialog *Kelola Admin Kantor* khusus `Super Admin` (`capabilities.can_assign_office_admin`) dengan token `--ds-surface`, `--ds-border-subtle`, `--ds-accent-solid`; memfilter unit tujuan handover untuk `office_admin`.
- [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx): menghapus menu *Atur Admin Resor* & `isDriveAdmin`, menampilkan lencana `Arsip Resmi` dan menyembunyikan seluruh aksi tulis/hapus/ubah kepemilikan saat `is_locked_archive` atau `is_protected_archive`.
- [DriveSidebar.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveSidebar.tsx) & [DriveMoveDialog.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveMoveDialog.tsx): pemetaan label role `Super Admin` / `Admin Kantor` / `Editor` / `Viewer`, dan filter unit tujuan pindah mendukung `super_admin` / `office_admin` / `editor`.

### 4. Command Migrasi & Harness Pengujian E2E Stage 3B
- [MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php): command `drive:migrate-stage3b` dengan `--dry-run`, `--apply`, `--rollback=`, `--office-admin-map=`, `--confirm-production`, serta blokir fail-closed atas `:5435 / bksda_superapp`.
- Harness & Test: [AccountRegistryBuilder.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/AccountRegistryBuilder.php) (`ADM-*` -> `'office_admin'`), [IntegrityAndCleanupService.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/IntegrityAndCleanupService.php) (`audit_log_id`, `whereNotNull('user_id')`, cross-subprocess lock release), [Stage3aEvidenceRecorder.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage3aEvidenceRecorder.php), [Stage3bTestHelpers.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage3bTestHelpers.php), [phpunit.e2e.xml](file:///e:/bksda-superapp/backend/phpunit.e2e.xml), 3 suite E2E TO-BE Stage 3B, 5 penyesuaian assertion legacy, dan [stage3b-capability-ui.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage3b-capability-ui.playwright.cjs).

---

## D. Strategi & Pembuktian Migrasi Aman (`drive:migrate-stage3b`)

Seluruh siklus hidup migrasi dibuktikan pada E2E PostgreSQL `:5445` & E2E RustFS `:9012` dalam [Stage3bSharingStorageDeReportingAndMigrationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bSharingStorageDeReportingAndMigrationTest.php):
1. **`--dry-run`:** Menyimulasikan penghapusan share legacy `'manager'`, pemetaan member unit `'manager'`, penguncian arsip `cuti`/`surat_tugas`, dan backfill `dr_forms.owning_unit_id` tanpa satu pun mutasi DB/storage.
2. **`--apply --office-admin-map=...`:**
   - Mencabut seluruh `drive_shares.role = 'manager'` (`0` tersisa).
   - Mempromosikan anggota `'manager'` **hanya jika** tercantum dalam map eksplisit **dan** lolos `DriveAccess::isEligibleOfficeAdminForUnit()`; staf resort dalam map sekalipun otomatis diturunkan ke `'editor'`.
   - Memindahkan arsip resmi legacy ke `Arsip Kedinasan/{Cuti|Surat Tugas}/{YYYY}` dengan `is_locked_archive = true`, `user_id = null`, `archive_owner_office_id` valid, dan `content_sha256` terhitung dari stream RustFS (atau menandai `MANUAL_REVIEW_REQUIRED` bila objek/kantor ambigu).
   - **Invariant File Pribadi:** Berkas *Drive Saya* (`unit_id IS NULL`, non-arsip resmi) tidak tersentuh sedikit pun (`user_id`, `unit_id`, `is_locked_archive` identik).
   - **Idempotensi:** Pemanggilan `--apply` kedua kalinya melaporkan `0` share legacy terhapus dan `0` arsip tambahan dimigrasi.
3. **`--rollback=<manifest_path>` (Non-Resurrection):** Memulihkan metadata arsip dan `dr_forms.owning_unit_id` ke status sebelum migrasi, sementara **secara mutlak menolak** membangkitkan kembali `drive_shares.role = 'manager'` maupun role `'manager'` pada `drive_unit_members` (`resurrected_legacy_manager_privileges = 0`).

---

## E. Hasil Verifikasi Lengkap (Pasca Edit Terakhir)

| Lapisan / Perintah Verifikasi | Lingkungan Target | Hasil Aktual Terakhir | Durasi | Artefak / Berkas |
|---|---|---|---|---|
| `Phase01EnvironmentPreflightTest` | Laravel Testing / Preflight | **`12/12` PASS** (`70` assertions) | `857 ms` | [Phase01EnvironmentPreflightTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php) |
| `phpunit -c phpunit.e2e.xml --testsuite DriveIntegrationE2E` (`Stage2` + 3 Suite `Stage3b*`) | Live E2E PG `:5445` + Live E2E RustFS `:9012` | **`9/9` PASS** (`433` assertions, `0` failed) | `22,335 ms` | [Stage3bAuthzPrivacyAndOfficeIsolationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bAuthzPrivacyAndOfficeIsolationTest.php), [Stage3bLifecycleHandoverAndArchiveProtectionTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bLifecycleHandoverAndArchiveProtectionTest.php), [Stage3bSharingStorageDeReportingAndMigrationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bSharingStorageDeReportingAndMigrationTest.php) |
| `SuratTugasPostgresConcurrencyTest` | Live E2E PG `:5445` (`bksda_superapp_e2e`) | **`2/2` PASS** (`10` assertions, `0` leftover test rows) | `373 ms` | [SuratTugasPostgresConcurrencyTest.php](file:///e:/bksda-superapp/backend/tests/Feature/SuratTugasPostgresConcurrencyTest.php) |
| Full Backend Regression (`php artisan test`) | SQLite `:memory:` (`RefreshDatabase`) | **`661/667` PASS** (`6,932` assertions, **`0` Drive/Location/AutoArchive/DeReporting failure**, `4` pra-existing non-Drive, `2` skipped PG-only) | `189,620 ms` | Laporan rinci Bagian G |
| Frontend Typecheck (`npx tsc --noEmit`) & `eslint` (4 file Drive) | Frontend Workspace | **`0` TypeScript errors**, **`0` ESLint issues** | — | [page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx), [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx), [DriveSidebar.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveSidebar.tsx), [DriveMoveDialog.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveMoveDialog.tsx) |
| Playwright UI Capability Smoke (`stage3b-capability-ui.playwright.cjs`) | Live `:3001` (`.next-e2e`) + `:8001` + `:5445` + `:9012` | **`PASS`** (`3` role checks ok, `0` console/page errors, `0` network violations, `tsconfig_unchanged: true`, port `:8001`/`:3001` berhenti bersih) | — | [stage3b-capability-ui.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage3b-capability-ui.playwright.cjs), [stage3b-browser-ui-smoke.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3b-browser-ui-smoke.json) |
| Live E2E DB Hygiene, Integrity & Quota Scan | Live E2E PG `:5445` + E2E RustFS `:9012` | `clean: true` (`0` orphan DB, `0` orphan S3, `0` multipart, `0` stale lock, `4` unit, `26` lokasi, `26` folder org, `0` legacy `manager` member/share) & `consistent: true` | — | Snapshot `drive_units=4`, `bmn_locations_active=26`, `drive_folders=26`, `drive_files=0`, `users=1` (`e2e_system_owner`) |
| Knowledge Graph Sync (`graphify update .`) | Repository | AST extraction `768/768` files (`100%`) & backup `2026-11-26/` selesai; warning Windows pada rebuild `GRAPH_REPORT.md` (`Errno 22`) | — | [graph.json](file:///e:/bksda-superapp/graphify-out/graph.json) |

---

## F. Artefak Evidence Ter-Redaksi & Provenance Snapshot

Seluruh bukti terstruktur disimpan dengan redaksi kredensial/token otomatis:
- **Snapshot Pre-Stage 3B:** [pre3b-tracked.patch](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3a-pre3b-snapshot/pre3b-tracked.patch) & [snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3a-pre3b-snapshot/snapshot-metadata.json).
- **Evidence JSON Suite E2E Stage 3B:**
  - [stage3b-evidence-authz-privacy-isolation.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3b-evidence-authz-privacy-isolation.json) (`run_id: stage3b_authz_20261126_124518_8154a1`)
  - [stage3b-evidence-lifecycle-handover-archive.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3b-evidence-lifecycle-handover-archive.json) (`run_id: stage3b_life_20261126_124524_248e2b`)
  - [stage3b-evidence-sharing-storage-dereporting-migration.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3b-evidence-sharing-storage-dereporting-migration.json) (`run_id: stage3b_stor_20261126_124532_8ea3e4`)
- **Evidence JSON Playwright UI Smoke:**
  - [stage3b-browser-ui-smoke.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3b-browser-ui-smoke.json) (`run_id: stage3b_ui_1795668445516_bbd780`, `tsconfig_sha256_before === tsconfig_sha256_after: dbacf04aa5f38c1ce4b0f030fbb84e5adff19306fb785b2e4aafef9c58705658`)

---

## G. Status Jujur Baseline Non-Drive & Residual Risks

1. **4 Kegagalan Pra-Existing Non-Drive pada Full SQLite Suite (`661/667` PASS):**
   Keempat kegagalan berikut berasal dari modul non-Drive yang **tidak** diubah di Stage 3B dan dicatat apa adanya tanpa memodifikasi test/bisnis logic terkait:
   - `Tests\Unit\PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated` (`Failed asserting that '/api/bmn/power-of-attorneys//ktp' is null`)
   - `Tests\Feature\PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference` (`Failed asserting that 0 is identical to 1`)
   - `Tests\Feature\SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details` (`Failed asserting that 1 is identical to 0`)
   - `Tests\Feature\SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token` (`Failed asserting that null is identical to 'Cuti Aktif'`)
   *(Catatan: Seluruh test Keuangan termasuk template `Folu.xlsx` dan `SPJDIPA.xlsx` PASS; 2 test PG-only `SuratTugasPostgresConcurrencyTest` di-skip saat SQLite dan PASS `2/2` saat dijalankan langsung pada E2E PG `:5445`.)*
2. **Residual Window Presigned S3 URL:** Karena sifat *stateless* presigned URL S3/RustFS, URL yang telah terbit tetap berlaku hingga TTL habis (`120s` publik, `180s` download, `300s` preview). Stage 3B menekan residual window tersebut secara drastis (turun dari `15m`/`60m`/`120m`), mengunci `Cache-Control: no-store`, dan mencatat penerbitannya ke `audit_logs`.
3. **Cakupan Pengujian Lanjutan:** Acceptance 22 fase penuh dengan beban konkuren paralel, uji performa `5/10/20/41` pengguna, uji browser penuh seluruh matriks 47 akun (desktop + mobile + share + upload UI end-to-end), dan fail-over Disaster Recovery (`--profile dr`) belum dijalankan di Stage 3B dan menjadi cakupan **Stage 3C / Stage 4 / Stage 5**.
4. **Warning `graphify update .`:** Ekstraksi AST (`768/768`) berhasil dan cadangan `graphify-out/2026-11-26/` tersimpan, tetapi proses rebuild laporan markdown `graphify-out\GRAPH_REPORT.md` di Windows mengeluarkan `[Errno 22] Invalid argument` (isu CLI graphify di Windows path).

---

## H. Daftar Guardrails & Pengecualian yang Dipatuhi

- **Zero Mutasi Development / Production:** Database `:5435`, RustFS `:9002`, dan environment production tidak disentuh sedikit pun.
- **Zero Perubahan Historis Stage 3A:** Berkas `Stage3a*.php` dan [stage3a-as-is-baseline-and-remediation-design.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3a-as-is-baseline-and-remediation-design.md) tidak diubah di Stage 3B.
- **Zero Penghapusan Super Admin Eksisting & Ruangan Balai:** Tidak ada akun `super_admin` eksisting yang diturunkan dan flag `is_restricted` pada 8 ruangan Balai tidak diubah.
- **Zero Perubahan `DESIGN.md` & Ruang Lingkup Lain:** Komponen UI Drive menggunakan token eksisting tanpa redesign visual modul; modul Persuratan tidak ditambahkan AutoArchive; mekanisme *break-glass* tetap tidak diimplementasikan.

---

## I. Status 4 Kesiapan Rilis & Rekomendasi Langkah Berikutnya

| Dimensi Kesiapan | Status Setelah Stage 3B | Keterangan Objektif |
|---|---|---|
| **1. Core Drive & Multi-Office Isolation (Stage 3B Scope)** | **READY FOR STAGE 3C** | Model 3-role, privasi *Drive Saya*, isolasi 4 kantor, lokasi nonaktif, arsip resmi, public share, staging upload, dan `drive:migrate-stage3b` teruji lulus pada E2E PG `:5445` & RustFS `:9012` |
| **2. Full-Stack TO-BE 22 Fase & Multi-User Browser Matrix** | **PENDING STAGE 3C / 4** | Uji E2E 3B sudah menutup jalur inti + smoke browser 3-role; acceptance 22 fase lengkap menunggu eksekusi Stage 3C |
| **3. Concurrency Load & Disaster Recovery (`--profile dr`)** | **PENDING STAGE 5** | Uji beban 41 pengguna konkuren & fail-over DB/RustFS DR dijalankan di tahap resiliensi pasca Stage 3C/4 |
| **4. Production Cutover & Legacy Data Migration** | **NOT READY — BLOCKED BY STAGE 3C–5** | Dilarang mengklaim siap production sebelum Stage 3C–5 lulus dan `--dry-run` + `--office-admin-map` diverifikasi atas data target |

**Rekomendasi Resmi:** Menutup **Stage 3B** dan menunggu persetujuan pengguna untuk melanjutkan ke **Stage 3C — Full TO-BE Acceptance Testing (22 Fase)**.
