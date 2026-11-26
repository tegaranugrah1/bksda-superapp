# Laporan Stage 3A — AS-IS Characterization, Authorization, Cross-Module, Security Baseline & Rancangan Remediasi Stage 3B (`BKSDA Drive E2E`)

**Tanggal:** 26 November 2026  
**Status Gate:** **`STAGE 3A COMPLETE — MENUNGGU PERSETUJUAN STAGE 3B (STOPPED BEFORE STAGE 3B)`**  
**Basis Kode:** Branch `feat/portal-soft-forest-redesign`, Commit `935e671bccc14a0a2f056c3d967b0e7344e873e8`  
**Perubahan Aplikasi Stage 3A:** **0 perubahan** logic aplikasi/otorisasi/ownership/UI/migrasi production  
**Checksums & Provenance Baseline (Ter-revalidasi):**
- **Patch Tracked Baseline (`18` file):** `backend/storage/e2e/baselines/baseline-tracked.patch` — SHA-256 `4ffe3226ec6c98179cf974210ec59805cefedf6fe4033c64f607674bce0dc79b` (`revalidated_at: 2026-11-26T11:16:27+08:00`, rekonstruksi bersih di temp clone: **`MISMATCHES=0`**).
- **Snapshot Untracked Baseline (`6` file):** `backend/storage/e2e/baselines/untracked-baseline-snapshot.zip` — SHA-256 `efffab50504e32a0fb8a11717a42931ff71d1b17490be5b10affa38db0b7f193`.
- **Metadata Registry Baseline:** `backend/storage/e2e/baselines/baseline-metadata.json`.
- **Run ID Suite Stage 3A Final:**
  - Preflight & Revalidation: `stage2_int_20261126_115009_914d08`, `stage3a_reprov_c1_20261126_115012_7ef7`, `stage3a_reprov_c2_20261126_115013_e8a2`
  - Authz & GAP Characterization: `stage3a_authz_20261126_115014_8f5554` (`27` record evidence ter-redaksi)
  - Cross-Module & AutoArchive: `stage3a_xmod_20261126_115024_b52563` (`3` suite evidence ter-redaksi)
  - Presigned URL & Lifecycle: `stage3a_life_20261126_115027_b17209` (`3` matriks evidence ter-redaksi)

> [!NOTE]
> Seluruh kredensial, password sintetis, Sanctum bearer token, token tautan publik `/drive/s/*`, dan parameter signature AWS/ZIP telah **diredaksi** dari seluruh dokumen serta artefak JSON.  
> Resource limit container Docker E2E (`bksda-e2e-db`: `256m / 0.75 CPU`, `bksda-e2e-rustfs`: `384m / 0.75 CPU`) dicatat strictly sebagai **baseline infrastruktur terisolasi Stage 2/3A**, bukan representasi kapasitas production; full load test dan Disaster Recovery failover (`--profile dr`) tidak dijalankan di Stage 3A.  
> Konflik `Internet Download Manager (IDMan.exe)` pada host Windows dicatat sebagai **prasyarat eksekusi browser Stage 4** tanpa melemahkan CORS atau keamanan aplikasi.

---

## Ringkasan Pemisahan Status AS-IS vs TO-BE

Prinsip wajib Stage 3A memisahkan **AS-IS Characterization** (mengukur dan membuktikan perilaku aktual kode saat ini — termasuk celah keamanan) dari **TO-BE Acceptance** (kepatuhan terhadap target arsitektur Stage 1 Revisi 2):

| Dimensi Pengujian | Status AS-IS Characterization | Status TO-BE Acceptance | Ringkasan |
|---|---|---|---|
| **Infrastruktur & Guard Stage 2 Revalidation** | **PASS** | **PASS** | `22/22` Safety Guard, outbound fail-closed PHP+Node+Browser, env stripping, rekonstruksi 24 file, `0` orphan/incomplete multipart |
| **Existing Backend Regression Baseline** | **PASS** *(baseline terpotret)* | **PARTIAL (`12` non-passing)** | `655/667` PASS (`220/226` scope Drive/IAM/Lokasi/Lifecycle); `1` bug SQLite pada `revokeInactiveUserAccess` + `3` failure pra-existing ST/Notif + `1` BMN Unit + `5` isolated-storage template Keuangan + `2` skipped PG `:5435` |
| **GAP-01 — Admin Kantor & Global Fallback** | **PASS** *(terbukti penuh)* | **FAIL / REQUIREMENT_GAP** | `empty($moduleRoles)` memicu eskalasi Admin Drive global (`Critical`), `VAR-GLOBAL-ADMIN` bypass lintas kantor (`High`), `Unit Manager` ditolak `403` pada 5 aksi admin unitnya |
| **GAP-02 — Privasi Drive Saya** | **PASS** *(terbukti penuh)* | **FAIL** | `SA-01` & Global Admin dapat `list`/`preview`/`download`/`rename`/`share`/`transfer-ownership` Drive Saya pegawai aktif; `preview` tanpa `?download=1` mencatat `0` `AuditLog` |
| **GAP-03 — Manager Resort & Public Link** | **PASS** *(terbukti penuh)* | **REQUIREMENT_GAP** | `Manager Resort` ditolak `403` membuat link publik di folder terbatas, sedangkan `ADM-SKW1` mendapat `201`; `Manager Resort` dapat mencabut link jika punya `canWriteFile` |
| **GAP-04 — Lokasi Nonaktif** | **PASS** *(terbukti penuh)* | **FAIL** | Penonaktifan lokasi tidak membekukan baca/tulis (`mkdir` `201`, upload in-flight `complete` `201`), maupun tautan publik (`200`) |
| **GAP-06 — Presigned URL & Residual Window** | **PASS** *(terukur di RustFS)* | **FAIL** | TTL internal GET `3600s` (60m), Upload PUT/Part `7200s` (120m), Public `900s` (15m); presigned GET RustFS tetap `HTTP 200` pasca-revoke/mutasi/nonaktif hingga TTL habis |
| **AutoArchive Cuti & Surat Tugas** | **PASS** *(terbukti di PG+RustFS)* | **FAIL** | `unit_id=NULL`, masuk Drive Saya pribadi, konsumsi kuota pribadi, invisible ke `ADM-SKW1` (`403`), dapat di-`forceDelete` sepihak oleh pegawai (`200`), terbawa handover |
| **DeReporting Cross-Module** | **PASS** *(terbukti di PG+RustFS)* | **FAIL** | Folder form men-hardcode unit `balai-samarinda`; `shareResponseFolder` menolak `ADM-BALAI` & `ADM-SKW1` (`403`) tetapi mengizinkan Global Admin lintas kantor (`201`) |
| **Isolasi Multi-Kantor & Multi-Resort** | **PASS** | **PASS** *(kantor/resort)* / **REQUIREMENT_GAP** *(ruangan Balai)* | `14/14` resort terisolasi ketat `403`; namun seluruh `8` ruangan Balai bertipe `is_restricted=false` sehingga antar-ruangan intra-Balai return `200` |

---

## 1. Stage 2 Revalidation Report

Seluruh butir revalidasi Stage 2 telah dijalankan ulang dan dibuktikan sebelum maupun saat eksekusi Stage 3A:

1. **E2eSafetyGuard (`INTEGRATION_E2E` & `UNIT_SQLITE`):**
   - `Stage2InfraPreflightE2eTest::live_e2e_infrastructure_passes_all_22_safety_guard_checks` (`backend/storage/e2e/runs/stage2-sg-checklist.json`): **`22/22` checks PASS (`failed_count = 0`)**.
   - `Phase01EnvironmentPreflightTest` (`phpunit.xml`): **`12/12` tests, `70` assertions PASS (`734ms`)**, memverifikasi `UNIT_SQLITE` serta 11 skenario penolakan fail-closed (dev DB/port `:5435`, superuser role, grant schema `public`, bucket dev/prod, endpoint prod, stale `config.php`, frontend `:8000`, leak mail/Reverb/Supabase, salah `E2E_SERVICE_IDENTITY`, dan subproses CLI tanpa `.env.e2e`).
2. **Verifikasi Identitas DB, RustFS, Bucket, dan Credential Aktual:**
   - Live router `:8001` (`GET http://127.0.0.1:8001/__e2e_identity`): **HTTP `200`**, header `X-Bksda-E2e-Service: bksda-drive-e2e-v1`, `app_env: e2e`, `db_database: bksda_superapp_e2e`, `db_port: 5445`, `db_username: bksda_e2e` (least-privilege non-superuser), `drive_bucket: bksda-drive-e2e`, `signer_endpoint: http://127.0.0.1:9012`, `storage_path: E:\bksda-superapp\backend\storage\e2e`, `guard_passed: true`, `failed_count: 0`. Listener `:8001` langsung dihentikan dan diverifikasi `0` socket LISTENING.
   - `bksda-e2e-rustfs` memakai credential aplikasi scoped `bksda_e2e_app_s3`, private bucket `bksda-drive-e2e` + legacy bucket `bksda-e2e-legacy`.
3. **Outbound Network Isolation / Fail-Closed Allowlist Lintas Komponen:**
   - **Laravel HTTP Client & `:8001` Router:** `E2eSafetyGuard::installOutboundAllowlistGuard()` aktif otomatis pada `enforceOrFail()` dan `e2e-server-router.php` (`$app->booted(...)`). Terbukti pada `Stage2InfraPreflightE2eTest::outbound_allowlist_guard_blocks_dev_and_production_hosts_fail_closed` memblokir `http://127.0.0.1:9002/probe`, `https://storage.bksdakaltim.web.id/probe`, dan `https://api.resend.com/emails` dengan exception `FAIL-CLOSED OUTBOUND BLOCKED`.
   - **Node / Next.js E2E (`frontendSpawnEnv`):** Preload `frontend/tests/drive-e2e/helpers/node-outbound-guard.cjs` disuntikkan via `NODE_OPTIONS` di `e2e-env-bridge.cjs`. Terbukti memblokir `fetch('https://storage.bksdakaltim.web.id/probe')`, `fetch('http://127.0.0.1:9002/probe')`, `fetch('http://127.0.0.1:8000/api/health')`, dan `net.connect(5435, '127.0.0.1')` dengan `FAIL-CLOSED NODE OUTBOUND BLOCKED`.
   - **Browser Chromium Playwright:** `attachNetworkIsolationGuard()` di `frontend/tests/drive-e2e/helpers/safety-guard.cjs` diverifikasi predicate & route handler-nya: meloloskan `:3001`/`:8001`/`:9012` dan melakukan `route.abort("blockedbyclient")` + mencatat `aborted_disallowed_origin` untuk `:9002` dan `storage.bksdakaltim.web.id`.
   - **Subproses, Scheduler & Worker:** `phpunit-e2e-bootstrap.php` membersihkan `32` env key sensitif sebelum `bootstrap/app.php` dan mengisolasi `QUEUE_CONNECTION=sync`, `MAIL_MAILER=array`, `BROADCAST_CONNECTION=null`. Uji subproses PHP di `Stage2InfraPreflightE2eTest::subprocess_boot_strips_leaked_dev_credentials_and_env_vars` membuktikan env racun (`APP_ENV=production`, `DB_DATABASE=bksda_superapp`, `DB_PORT=5435`, `DB_USERNAME=postgres`, `RESEND_API_KEY=re_leaked_dummy`, `AWS_ENDPOINT=http://127.0.0.1:9002`) terhapus bersih menjadi runtime `e2e / bksda_superapp_e2e:5445 / bksda_e2e / http://127.0.0.1:9012 / RESEND_API_KEY=''`.
4. **Rekonstruksi Baseline & Temuan Perbaikan BOM/CRLF:**
   - Validasi awal menemukan `baseline-tracked.patch` lama memiliki UTF-8 BOM (`0xEF,0xBB,0xBF`) sehingga `git apply --check` gagal. Diperbaiki dengan `git diff --binary --output=...`, lalu `baseline-metadata.json` diperbarui (`revalidated_at: 2026-11-26T11:16:27+08:00`, patch SHA-256 `4ffe3226...`) dan **rekonstruksi penuh di temp clone (`git -c core.autocrlf=false clone`, `checkout 935e671b...`, `git apply`, `Expand-Archive untracked-baseline-snapshot.zip`) menghasilkan `RECONSTRUCT_24_FILES_OK=true, MISMATCHES=0`** di seluruh 18 file tracked + 6 file untracked.
5. **Pemeliharaan `tsconfig.json` Saat Ada Edit Lokal Belum Commit:**
   - Diekstrak ke `createTsconfigGuard()` di `e2e-env-bridge.cjs` dengan backup ke `backend/storage/e2e/backups/tsconfig.e2e.bak` + proteksi tidak menimpa backup yang sudah ada pasca-crash + listener `exit`/`SIGINT`/`SIGTERM`. Uji simulasi edit lokal sebelum mutasi `.next-e2e/types` mengembalikan SHA-256 identik `100%` (`NODE_TSCONFIG_BROWSER_GUARD_OK=true`).
6. **Audit & Pembersihan 5 Pegawai Bawaan Migrasi (Koreksi Catatan Stage 2):**
   - Audit membuktikan `BmnMasterDataSeeder.php` **tidak** membuat pegawai (`0` pegawai; hanya `26` lokasi + `9` tipe aset BMN). Lima NIP historis (`MMP-034`, `197504192007101002`, `197509192006041011`, `198007132000031002`, `197708081998031004`) berasal dari migrasi historis `2026_10_27_111500_*` & `2026_10_28_100000_*`, memiliki `0` referensi FK di `bksda_superapp_e2e`, dan telah dihapus dari E2E DB sehingga baseline bersih menjadi `employees = 0` (`e2e-db-baseline.json` diperbarui).
7. **Hygiene Lock, Run, Incomplete Multipart, Provision/Cleanup Deterministik 2x & DR Profile:**
   - Uji `deterministic_47_account_reprovision_and_cleanup_twice_leaves_zero_orphans_and_consistent_quotas` menjalankan 2 siklus berturut-turut provision 47 akun → verifikasi nol kebocoran password di JSON → `cleanupRun()` → `scanIntegrity()` + `reconcileQuotas()`: **`0` orphan DB, `0` sisa S3, `0` incomplete multipart upload, `0` stale lock/run, kuota konsisten (`100%`)**.
   - `docker compose --env-file docker/e2e/.env.e2e.docker -f docker-compose.e2e.yml --profile dr config --quiet` exit **`0`**; seluruh container `--profile dr` tetap nonaktif (`bksda-e2e-db` & `bksda-e2e-rustfs` saja yang aktif).

---

## 2. Existing Regression Baseline Report

Seluruh test suite backend dijalankan dalam subproses terisolasi (`DB_PORT=1`, `DB_USERNAME=blocked_e2e_guard`, `AWS_ENDPOINT=http://127.0.0.1:1`, `LARAVEL_STORAGE_PATH=E:\bksda-superapp\backend\storage\e2e`, `RESEND_API_KEY=""`, `php -d memory_limit=512M .\vendor\bin\phpunit --log-junit storage/e2e/runs/stage3a-regression-junit.xml`), lalu diparse menjadi `backend/storage/e2e/runs/stage3a-regression-summary.json`.

### Ringkasan Total Backend vs Cakupan Terinventarisasi

| Cakupan | Suites | Tests | Passed | Failures | Errors | Skipped | Assertions | Durasi |
|---|---|---|---|---|---|---|---|---|
| **Seluruh Backend Regression Suite** | **69** | **667** | **655** | **6** | **4** | **2** | **6.875** | `151,02s` |
| **Cakupan Drive, IAM, Lokasi, Lifecycle & Security (24 Suites)** | **24** | **226** | **220** | **3** | **1** | **2** | **1.982** | — |

### Rincian Per Suite pada Cakupan Terinventarisasi (24 Suites)

| Suite Test | Tests | Passed | Failed | Errors | Skipped | Assertions | Status |
|---|---|---|---|---|---|---|---|
| `StorageBucketPolicyTest` | 1 | 1 | 0 | 0 | 0 | 16 | PASS |
| `UserPermissionFallbackTest` | 9 | 9 | 0 | 0 | 0 | 29 | PASS |
| `AutoArchiveTest` | 4 | 4 | 0 | 0 | 0 | 15 | PASS |
| `DeReportingDriveIntegrationTest` | 4 | 4 | 0 | 0 | 0 | 29 | PASS |
| `DeReportingInternalRBACTest` | 9 | 9 | 0 | 0 | 0 | 24 | PASS |
| `DriveAuditRemediationTest` | 11 | 11 | 0 | 0 | 0 | 93 | PASS |
| `DriveDeepRootSecurityTest` | 5 | 5 | 0 | 0 | 0 | 20 | PASS |
| `Phase01EnvironmentPreflightTest` | 12 | 12 | 0 | 0 | 0 | 70 | PASS |
| `DriveHierarchicalResorRBACTest` | 10 | 10 | 0 | 0 | 0 | 42 | PASS |
| `DriveLayoutAndSecurityRegressionTest` | 28 | 28 | 0 | 0 | 0 | 85 | PASS |
| `DriveRootConcurrencyAndMultipartTest` | 5 | 5 | 0 | 0 | 0 | 21 | PASS |
| `DriveSecurityAndIntegrityTest` | 8 | 8 | 0 | 0 | 0 | 143 | PASS |
| `DriveShareTest` | 4 | 4 | 0 | 0 | 0 | 34 | PASS |
| `DriveTest` | 4 | 4 | 0 | 0 | 0 | 13 | PASS |
| `DriveZipDownloadTest` | 4 | 4 | 0 | 0 | 0 | 19 | PASS |
| `EmployeeAccessLifecycleTest` | 5 | 5 | 0 | 0 | 0 | 34 | PASS |
| `EmployeeLifecycleScheduleTest` | 3 | 3 | 0 | 0 | 0 | 21 | PASS |
| `LocationHierarchyAndDriveSyncTest` | 6 | 6 | 0 | 0 | 0 | 66 | PASS |
| `NotificationBmnLifecycleTest` | 12 | 12 | 0 | 0 | 0 | 148 | PASS |
| `PortalAuthSecurityTest` | 22 | 22 | 0 | 0 | 0 | 518 | PASS |
| `PortalNotificationLifecycleTest` | 28 | 27 | 1 | 0 | 0 | 339 | EXISTING FAILURE |
| `SuratTugasFullSchemaSecurityTest` | 10 | 8 | 2 | 0 | 0 | 77 | EXISTING FAILURE |
| `SuratTugasPostgresConcurrencyTest` | 2 | 0 | 0 | 0 | 2 | 0 | SKIPPED *(PG `:5435` diblokir guard)* |
| `SuratTugasSecurityPentestTest` | 20 | 19 | 0 | 1 | 0 | 126 | EXISTING ERROR *(Drive regression bug)* |

### Daftar Lengkap 12 Test Non-Passing (Baseline Sebelum Perubahan Stage 3B)

| # | Suite & Method | Status | Penyebab & Klasifikasi |
|---|---|---|---|
| 1 | `SuratTugasSecurityPentestTest::test_inactive_real_bearer_is_rejected_before_public_conflict_details` | **ERROR** | **`SQLSTATE[HY000]: no such table: drive_unit_members`** ketika `EmployeeController::destroy()` memanggil `DriveAccess::revokeInactiveUserAccess()` tanpa guard `Schema::hasTable('drive_unit_members')` pada SQLite minimal schema — **Bug nyata lintas modul** |
| 2 | `SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details` | **FAIL** | Pre-existing assertion failure (`1 === 0`, line 158) |
| 3 | `SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token` | **FAIL** | Pre-existing assertion failure (`null === 'Cuti Aktif'`, line 292) |
| 4 | `PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference` | **FAIL** | Pre-existing assertion failure (`0 === 1`, line 389) |
| 5 | `PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated` | **FAIL** | Pre-existing BMN Unit assertion failure (`'/api/bmn/power-of-attorneys//ktp'` bukan `null`, line 36) |
| 6–10 | `KeuanganSpjDipaExcelTest` (4 methods) & `KeuanganSpjTest` (`test_can_export_spj_excel_workbook`) | **FAIL/ERROR** (`5`) | File template `SPJDIPA.xlsx`/`Folu.xlsx` tidak ada di `storage/e2e/app/templates` karena isolasi `LARAVEL_STORAGE_PATH` (diharapkan aman tanpa menyentuh `storage/app/`) |
| 11–12 | `SuratTugasPostgresConcurrencyTest` (`2` methods) | **SKIPPED** (`2`) | Sengaja dilewati karena host `:5435` diblokir oleh env isolasi Stage 3A |

---

## 3. Actual Organization and Account Matrix

Hasil dynamic discovery (`OrganizationDiscovery::discoverAndValidate()`) pada PostgreSQL E2E `bksda_superapp_e2e`:
- **Drive Units:** `4` (`balai-samarinda` [quota `107.374.182.400` B / 100 GiB], `skw-1-berau` [`53.687.091.200` B / 50 GiB], `skw-2-tenggarong` [50 GiB], `skw-3-balikpapan` [50 GiB]).
- **Lokasi Aktif & Folder Ter-sinkron (`26/26`, `orphan_org_folders = 0`):**
  - **4 Kantor (`is_restricted = false`):** `balai-samarinda`, `skw-1-berau`, `skw-2-tenggarong`, `skw-3-balikpapan`.
  - **14 Resort (`is_restricted = true`, `folder_scope = 'resor'`):** SKW I (`resor_01`..`resor_04`, `4`), SKW II (`resor_05`..`resor_09`, `5`), SKW III (`resor_10`..`resor_14`, `5`).
  - **8 Ruangan Balai (`is_restricted = false`, `folder_scope = 'ruangan'`):** `ruang_tu`, `ruang_keuangan`, `ruang_pevh`, `ruang_teknis`, `urusan_evlab`, `urusan_ikn`, `urusan_perlindungan`, `urusan_umum_dan_perlengkapan`.
- **Akun Pengujian Per Eksekusi Suite:**
  - **47 Akun Registry (`AccountRegistryBuilder::provision`):** `1` Super Admin (`SA-01`), `4` Admin Kantor AS-IS (`ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3` sebagai `drive_unit_members.role='manager'`), `8` staf kantor/ruangan (`USR-BALAI-1..2`, `USR-SKW1..3-1..2`), `28` staf resort (`USR-R01-A..USR-R14-B`), plus `6` akun sementara (`TMP-01`..`TMP-06`).
  - **10 Variasi Role Terisolasi (`Stage3aAuthzAndGapCharacterizationTest`):** `VAR-GLOBAL-ADMIN`, `VAR-EMPTY-MODROLES`, `VAR-ADMIN-OTHERMOD`, `VAR-NO-DRIVE-MOD`, `VAR-VIEWER`, `VAR-NO-LOCATION`, `VAR-INACTIVE-USER`, `VAR-DEMOTED-EX-ADMIN`, `VAR-RESORT-MGR`, `VAR-NO-IAM-EMP` (`+4` aktor DeReporting khusus `DR-SKW1-USER`, `DR-SKW1-MGR`, `DR-BALAI-MGR`, `DR-GLOBAL-ADMIN` pada Suite 3).

---

## 4. AS-IS Authorization Matrix

### Inventaris Aktual Seluruh 20 Call Site `DriveAccess::isDriveAdmin()`

| # | Lokasi Sumber | Aksi / Kebijakan yang Dikontrol | Dampak AS-IS |
|---|---|---|---|
| 1 | `DriveAccess.php:136` | Definisi `isDriveAdmin(User)` | `true` untuk `super_admin`, atau `hasModuleAccess('drive')` dengan `module_roles['drive']==='admin'`, **`empty($moduleRoles)` (BUG)**, atau `isAdminFor('drive')` |
| 2 | `DriveAccess.php:157` | `unitRole(User, DriveUnit)` | Mengembalikan `'manager'` di **semua 4 unit** bila `isDriveAdmin` |
| 3 | `DriveAccess.php:241` | `checkFolderAccess()` | Bypass **seluruh** folder org, folder restricted, dan **Drive Saya pegawai aktif** |
| 4 | `DriveAccess.php:348` | `checkFileAccess()` | Bypass **seluruh** file org, file restricted, dan **Drive Saya pegawai aktif** |
| 5 | `DriveController.php:833` | `completeUpload()` | Membolehkan admin global menyelesaikan upload user lain di kantor mana pun |
| 6 | `DriveController.php:1013` | `abortUpload()` | Membolehkan admin global membatalkan upload user lain lintas kantor |
| 7 | `DriveController.php:1366` | `moveFile()` keluar folder restricted | Hanya pemilik atau global `isDriveAdmin` (**menolak `ADM-SKW1`**) |
| 8 | `DriveController.php:1372` | `moveFile()` antar-ruang/ownership | Mengizinkan global `isDriveAdmin` memindah file Drive Saya pegawai ke ruang lain |
| 9 | `DriveController.php:1465` | `moveFolder()` folder induk lokasi | Mengizinkan global `isDriveAdmin` memindah root folder Master Lokasi |
| 10 | `DriveController.php:1473` | `moveFolder()` pindah unit/owner | Bypass transfer ruang/kepemilikan antar unit & Drive Saya |
| 11 | `DriveController.php:1482` | `moveFolder()` folder tree restricted | Hanya global `isDriveAdmin` (menolak Admin Kantor) |
| 12 | `DriveController.php:1571` | `assignManager()` | Hanya global `isDriveAdmin` (**`ADM-SKW1` ditolak `403`** di resortnya sendiri) |
| 13 | `DriveController.php:1638` | `listInactivePersonalOwners()` | Hanya global `isDriveAdmin` & mengembalikan daftar lintas semua kantor (**`ADM-SKW1` ditolak `403`**) |
| 14 | `DriveController.php:1698` | `handoverPersonalDrive()` | Hanya global `isDriveAdmin` lintas kantor (**`ADM-SKW1` ditolak `403`**) |
| 15 | `DriveController.php:1830` | `transferOwnership()` | Mengizinkan global `isDriveAdmin` mengalihkan kepemilikan file/folder Drive Saya pegawai aktif (`200`) |
| 16 | `DriveShareController.php:54` | `createShare(public)` di folder restricted | Mengizinkan Unit Manager ATAU global `isDriveAdmin` (`ADM-SKW1` `201`, `VAR-RESORT-MGR` `403`) |
| 17 | `DriveShareController.php:57` | `createShare(public)` non-restricted | Pemilik, Unit Manager, atau global `isDriveAdmin` |
| 18 | `DriveShareController.php:206` | `deleteShare()` role `'manager'` folder | **Hanya** global `isDriveAdmin` (**`ADM-SKW1` ditolak `403`** mencabut Manager Resort) |
| 19 | `DriveShareController.php:210` | `deleteShare()` umum | Bypass izin hapus share internal/publik milik siapapun lintas kantor |
| 20 | `FormBuilderController.php:918` | `shareResponseFolder()` DeReporting | Hanya creator ATAU global `isDriveAdmin` (**`ADM-BALAI` & `ADM-SKW1` ditolak `403`**) |

*(Catatan Frontend)* `frontend/src/app/drive/page.tsx:150-164` mengulang celah yang sama: `Object.keys(modRoles).length === 0 => return true` dan bila `modRoles` bukan object (`null`) juga `return true`.

### Matriks HTTP AS-IS Aktual

| Aktor Sintetis | List Unit Sendiri | List Unit Lain | Baca Resort Sendiri | Baca Resort Lain | Assign/Revoke Manager Resort | Handover & Inactive Owners | Baca & Ubah Drive Saya Orang Lain | Link Publik File Restricted |
|---|---|---|---|---|---|---|---|---|
| **`SA-01`** (`super_admin`) | `200` | `200` | `200` | `200` | `200` / `200` | `200` | `200` *(tanpa break-glass)* | `201` |
| **`VAR-GLOBAL-ADMIN`** | `200` | **`200` (BYPASS)** | `200` | **`200` (BYPASS)** | **`200` / `200`** | `200` | **`200` (BYPASS)** | `201` |
| **`VAR-EMPTY-MODROLES`** (`pegawai`, `[]`) | `200` | **`200` (ESKALASI)** | `200` | **`200` (ESKALASI)** | **`200` / `200`** | **`200` (ESKALASI)** | **`200` (ESKALASI)** | `201` |
| **`ADM-SKW1`** (`Unit Manager`) | `200` | `403` | `200` | `403` | **`403` / `403` (GAP)** | **`403` (GAP)** | `403` | `201` |
| **`VAR-RESORT-MGR`** (`folder manager`) | `200` | `403` | `200` | `403` | `403` / `403` | `403` | `403` | `403` |
| **`Editor`** (Resort / Kantor) | `200` | `403` | `200` / `403` | `403` | `403` / `403` | `403` | `403` | `403` (restricted) |
| **`VAR-VIEWER`** (`SKW1 viewer`) | `200` | `403` | — | `403` | `403` / `403` | `403` | `403` | `403` |
| **`VAR-NO-DRIVE-MOD`** | **`200` (NO MW)** | `403` | `403`/`200` | `403` | `403` / `403` | `403` | `403` | `403` |
| **`VAR-ADMIN-OTHERMOD`** | `403` | `403` | `403` | `403` | `403` / `403` | `403` | `403` | `403` |
| **`VAR-NO-LOCATION`** | `403` | `403` | `403` | `403` | `403` / `403` | `403` | `403` | `403` |
| **`VAR-INACTIVE-USER`** | `401/403` | `401/403` | `401/403` | `401/403` | `401/403` | `401/403` | `401/403` | `401/403` |

---

## 5. TO-BE Authorization Matrix (Target Model Stage 1 Revisi 2 vs AS-IS)

| Capability Target | Super Admin (`SA-01`) | Admin Kantor (4 kantor, scoped) | Delegated Manager Resort | User Biasa (`editor`) | Viewer / Explicit Share | Status TO-BE Saat Ini |
|---|---|---|---|---|---|---|
| Kelola Unit/Folder Organisasi Kantor Sendiri | Ya (Global) | **Ya (Scoped Kantor + Resorts/Rooms)** | Read+Write+Kelola sub-konten resort | Read/Write sesuai lokasi | Read Only | **FAIL / GAP-01** (`ADM-SKW1` diblokir di 5 aksi admin; Global Admin lintas kantor) |
| Kelola Kantor/Resort Lain | Ya (Global) | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **FAIL** (`VAR-GLOBAL-ADMIN` & `VAR-EMPTY-MODROLES` tembus) |
| Assign / Revoke Manager Resort | Ya (Global) | **Ya (Scoped Kantor)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **REQUIREMENT_GAP** (`ADM-SKW1` dapat `403`) |
| Handover Arsip Pegawai Nonaktif | Ya (Global) | **Ya (Scoped Kantor asal)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **REQUIREMENT_GAP** (`ADM-SKW1` dapat `403`) |
| Akses Drive Saya Pegawai Aktif | **TIDAK (`403` tanpa break-glass/handover)** | **TIDAK (`403`)** | **TIDAK (`403`)** | Hanya milik sendiri / explicit share | Hanya explicit share | **FAIL / GAP-02** (`SA-01` & Global Admin bebas baca/ubah) |
| Angkat Diri jadi Super Admin / Ubah IAM Global | Ya | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | **TIDAK (`403`)** | PASS *(diblokir `EmployeeAccessRequest`)* |
| Akses Modul Drive Wajib `access_modules` | Ya | **Ya (wajib `'drive'`)** | **Ya (wajib `'drive'`)** | **Ya (wajib `'drive'`)** | Explicit policy/wajib | **FAIL** (`VAR-NO-DRIVE-MOD` mendapat `200`) |

---

## 6. Cross-Office & Cross-Resort Isolation Report

Dari `Stage3aAuthzAndGapCharacterizationTest` (`run_id: stage3a_authz_20261126_115014_8f5554`):
- **Cross-Office (`ADM-SKW2` → SKW1):** Ditolak **`403 Forbidden`** pada `GET /api/drive?space=2`, `GET /files/{id}/url`, `PUT /rename`, `DELETE /file/{id}`, `POST /zip-token`, `PUT /star` dengan **`0` perubahan DB/S3/quota/share**.
- **Cross-Resort Seluruh 14 Resort & Anti-Search Leak:** Iterasi dinamis seluruh `14/14` resort membuktikan staf resort pemilik mendapat `200` sedangkan staf resort lain mendapat `403` (`14/14` terisolasi); pencarian `search=skw1-resort-doc` pada unit SKW1 oleh user resort saudara mengembalikan **`0` file**.
- **Ruangan Balai (`8` Ruangan) — Temuan AS-IS Spesifik:**
  - Staf SKW1 (`ADM-SKW1`) terhadap seluruh `8/8` ruangan Balai ditolak **`403 Forbidden`**.
  - Namun antar-ruangan di dalam unit Balai (`USR-BALAI-2` dari `ruang_keuangan` mengakses file di `ruang_tu`), HTTP mengembalikan **`200 OK`** (`TC-ISO-INTRA-BALAI-ROOM`), karena verifikasi database `bmn_locations`/`drive_folders` membuktikan seluruh 8 ruangan Balai dibuat dengan `is_restricted = false`. Apabila kebijakan keamanan menghendaki isolasi ketat antar-ruangan Balai, temuan ini berstatus **`REQUIREMENT_GAP`**.
- **Viewer & Explicit Cross-Office Share:** `VAR-VIEWER` mendapat `200` saat membaca SKW1 (`downloadUrl`), `403` saat `rename` tanpa perubahan DB; penerima explicit share lintas kantor mendapat `200` read, `403` `rename`, dan `403` `assign-manager` (explicit sharing **tidak** memberikan eskalasi privilege administratif).

---

## 7. Drive Saya Privacy Report (`GAP-02`)

Pengujian terhadap file/folder personal (`unit_id = NULL`) milik pegawai aktif `USR-R01-A`:
- **`ADM-SKW1` (Unit Manager unit asal):** Ditolak **`403 Forbidden`** pada listing dan preview file Drive Saya.
- **`SA-01` (`super_admin`) & `VAR-GLOBAL-ADMIN`:**
  - `SA-01`: Listing `GET /api/drive?space=my&folder_id={personalFolderId}` → **`200 OK`**, `GET /api/drive/files/{id}/url` (preview) → **`200 OK`**.
  - `VAR-GLOBAL-ADMIN`: Preview → **`200 OK`**, `PUT /rename` → **`200 OK`**, `POST /shares` (internal share file personal orang lain) → **`201 Created`**, `POST /transfer-ownership` (pengalihan file personal pegawai aktif) → **`200 OK`**.
- **Audit Coverage Celah Privasi:**
  - Pemanggilan `GET /api/drive/files/{id}/url` **tanpa** `?download=1` menghasilkan **`audit_log_delta = 0`** baik pada `AuditLogMiddleware` (`GET` dilewati) maupun `DriveController::downloadUrl` (`if ($request->query('download') === '1')`). Admin global atau Super Admin dapat mem-preview seluruh dokumen pribadi pegawai aktif secara diam-diam tanpa satu baris pun tercatat di `audit_logs`.
  - Hanya saat `?download=1` ditambahkan, `audit_logs` bertambah (`audit_delta = 2` untuk preview/download check yang menggunakan flag tersebut).

---

## 8. Employee Lifecycle Report

Seluruh skenario menggunakan **Sanctum Bearer Token yang diterbitkan sebelum transisi** (`pre-issued token`) + reset guard/cache setiap request (`Stage3aPresignedUrlAndLifecycleTest`, `run_id: stage3a_life_20261126_115027_b17209`):

| Skenario Lifecycle | Hasil API (Pre-Issued Token / Actor) | Dampak DB, Share, Token & Kuota |
|---|---|---|
| Mutasi Intra-Kantor (Resort 2 → Resort 3 di SKW1) | Resort 2 langsung `403`, Resort 3 `200` | Share org & ownership folder/file di Resort 2 otomatis dialihkan ke system owner (`DriveAccess::syncEmployeePlacement`) |
| Mutasi Lintas Kantor (SKW1 Resort 1 → SKW2 Resort) | SKW1 `403`, SKW2 Resort `200` | Keanggotaan `drive_unit_members` lama di SKW1 & share lama dihapus |
| Mutasi Kantor → Resort (`USR-SKW1-1` → R1) | R1 berubah dari `403` → `200` | Mendapat akses folder restricted baru via `location_id` |
| Mutasi Resort → Kantor (`USR-R03-A` → SKW1 Kantor) | R3 berubah dari `200` → `403` | Akses resort lama langsung dicabut `syncEmployeePlacement` |
| Penonaktifan Segera (`diberhentikan`) & Pensiun (`pensiun`) | Token lama langsung `401 Unauthorized` | User `is_active=false`, seluruh PAT dihapus, `drive_unit_members`, `drive_shares`, dan `public` share milik user dihapus; ownership file org → system owner; arsip personal `TMP-03` muncul di `inactive-owners` |
| Penonaktifan Terjadwal (`TMT`) + `employee:apply-lifecycle` | Sebelum TMT masih aktif (`is_active=true`); setelah TMT ≤ today & command dijalankan → pre-token `401` | Kedua `kpg_employees.is_active` & `users.is_active` menjadi `false`, token & akses Drive dicabut |
| Penonaktifan via IAM (`PUT /access` `is_active=false`) | Pre-token langsung `401 Unauthorized` | `users.is_active=false`, token dicabut (`revokeInactiveUserAccess`) |
| Soft Delete (`DELETE /employees/{id}`) & Restore (`POST /restore`) | Soft delete nonaktifkan user + token; Restore pulihkan employee `is_active=true` | Akun user tetap nonaktif sampai diaktifkan eksplisit via IAM (`EmployeeController:523-528`) |
| Force Delete Guard (`DELETE /employees/{id}/force`) | Pegawai pensiun (`inactive_reason='pensiun'`) → **`422 Unprocessable Entity`**; pegawai baru nol-riwayat → **`200 OK`** | Mencegah hilangnya riwayat arsip & integritas data |
| Handover Drive Saya (`POST /drive/admin/handover-personal`) | `SA-01` → `200 OK`; `ADM-SKW1` → **`403`** | Folder `"Arsip Drive - ..."` dibuat di unit tujuan; `unit_id` dan `user_id` file personal berpindah; kuota ruang tujuan divalidasi |
| Reaktivasi Pegawai (`action=reactivate`) | Employee `is_active=true`, **`User::is_active` tetap `false`** | Sesuai kebijakan keamanan: aktivasi portal harus disetujui terpisah melalui IAM |

---

## 9. Admin Lifecycle Report

1. **Mutasi Unit Manager (`ADM-SKW2` dimutasi dari SKW2 ke SKW3):**
   - Pre-issued token `ADM-SKW2` langsung ditolak **`403`** di SKW2 (`drive_unit_members` lama di SKW2 terhapus menjadi `0`), sementara di SKW3 user landing sebagai **`unit.role = 'editor'`** (`200`) — tidak otomatis membawa role manager lintas kantor.
2. **Mutasi Manager Resort (`USR-R02-B` ditunjuk via `assign-manager` pada Resort 2 lalu dimutasi ke SKW2):**
   - Share `role='manager'` pada Resort 2 terhapus (`0` baris), dan kepemilikan folder Resort 2 (`drive_folders.user_id`) dialihkan keluar dari `USR-R02-B` oleh `syncEmployeePlacement`.
3. **Promosi & Demosi Global Admin (`USR-SKW3-1` melalui `PUT /access`):**
   - Dengan token yang diterbitkan **sebelum** promosi: awalnya ditolak `403` di SKW1 → setelah `role='admin', module_roles=['drive'=>'admin']`, pre-issued token langsung mendapat **`200 OK`** di SKW1 → setelah didemosi ke `role='pegawai', module_roles=['drive'=>'user']`, pre-issued token langsung ditolak **`403`**.
4. **Last-Admin Loss & Pemulihan:**
   - `SA-01` dilindungi dari self-demotion/lockout oleh `EmployeeAccessController:119` (**`403 Forbidden`**).
   - Namun **tidak ada last-admin guard per aplikasi Drive maupun per kantor**: demosi satu-satunya non-super Drive Admin berhasil **`200 OK`**, dan mutasi semua Unit Manager sebuah SKW meninggalkan kantor tersebut tanpa Admin Kantor hingga dipulihkan manual oleh `SA-01`.

---

## 10. Presigned URL Security Report (`GAP-06`)

Pengukuran langsung pada **`bksda-e2e-rustfs` (`http://127.0.0.1:9012`)** **tanpa mengubah TTL**:

| Jenis URL / Operasi | TTL Aktual Terukur | Uji Negatif / Replay | Residual Access Window Pasca-Pencabutan di RustFS |
|---|---|---|---|
| **Internal GET Presigned URL** (`/files/{id}/url`) | **`3600s` (`60 menit`)** | Replay 2x → **`200`, `200`**; tamper `X-Amz-Signature` → **`403`**; expired `-10s` → **`400`** | **Revoke Share:** Laravel `/url` `403`, **RustFS GET tetap `200`**.<br>**Mutasi Lintas Kantor:** Laravel `/url` `403`, **RustFS GET tetap `200`**.<br>**Nonaktif Pegawai:** Bearer token `401`, **RustFS GET tetap `200`**. |
| **Public Share GET Presigned URL** (`/drive/s/{token}/download`) | **`900s` (`15 menit`)** | URL download RustFS `200` | Pasca-nonaktif pembuat: `/drive/s/{token}` `404` *(via unit lifecycle)*, tetapi **RustFS GET URL tetap `200`**. Saat parent folder diubah `is_restricted=true` langsung di DB, **`GET /drive/s/{token}` AS-IS tetap `200`** (`resolveActivePublicShare` tidak memblokir tautan publik existing pada folder restricted!). |
| **Single-Part PUT Upload URL** (`/upload/init`) | **`7200s` (`120 menit`)** | `PUT` direct + `completeUpload` → `201`; `abort` → DB `aborted` | Jika izin tulis dicabut setelah `init`: `PUT` direct ke RustFS tetap **`200`** *(menulis objek sementara)*, tetapi `POST /upload/complete` menggagalkan TOCTOU dengan **`403`** dan **menghapus objek S3** (`s3_exists_after_complete = false`). |
| **Multipart `UploadPart` Presigned URL** (`is_multipart=true`) | **`7200s` (`120 menit`)** | UploadPart PUT + `ETag` + `complete` → `201`; `abort` → `0` incomplete multipart | Terisolasi CORS (`ExposeHeaders: ETag`), abort membersihkan part S3. |
| **Laravel Signed ZIP Route** (`/folders/{id}/zip-token` → `download-zip`) | **`15 menit`** *(HMAC app key)* | Tamper signature Laravel → **`403`**; normal → **`200`** | **Tidak ada residual window**: setiap stream download ZIP mengevaluasi ulang auth (`is_active`, `isEffectiveActive`, `canReadFolder`), sehingga revoke folder share langsung memberi **`403`**. |

---

## 11. Cross-Module Integration Report

1. **IAM & `routes/api.php`:**
   - Endpoint `/api/drive/*` (`routes/api.php:100-127`) tidak menggunakan middleware `module.access:drive`; akibatnya `VAR-NO-DRIVE-MOD` (`access_modules=['kepegawaian']`) tetap dapat mengakses Drive unit kerjanya (`200`).
2. **Kepegawaian → Drive (`DriveAccess::revokeInactiveUserAccess` / `syncEmployeePlacement`):**
   - `EmployeeController::destroy`, `ApplyEmployeeLifecycleCommand`, dan `EmployeeAccessController` memanggil `revokeInactiveUserAccess()`. Pada test existing SQLite minimal schema (`SuratTugasSecurityPentestTest`), ketiadaan `Schema::hasTable('drive_unit_members')` memicu error fatal `SQLSTATE[HY000]: no such table: drive_unit_members`.
3. **Master Lokasi → Drive (`Location::syncDriveFolder`):**
   - Pembuatan lokasi sementara baru tersinkronisasi deterministik ke `drive_folders` (`unit_id`, `location_id`, `is_restricted`). Namun `LocationController::update(['is_active' => false])` tidak menonaktifkan/membekukan folder atau share existing (`GAP-04`).
4. **DeReporting → Drive (`FormBuilderController`):**
   - `resolveDriveFormFolder()` (`line 56`) men-hardcode seluruh formulir ke unit **`balai-samarinda`** (`unit_id = 1`), meski form dibuat oleh staf `SKW I`.
   - Saat public form disubmit dengan lampiran gambar (`laporan-e2e.png`), `2` berkas nyata (`laporan-e2e.png` + `Ringkasan_Laporan.txt`) tersimpan di `bksda-drive-e2e` pada folder Balai.
   - Endpoint `POST /api/dereporting/forms/responses/{id}/share` mengizinkan creator (`201`) dan `DR-GLOBAL-ADMIN` lintas kantor (`201`, meski `module_roles['dereporting']='user'`), tetapi **menolak `403` kedua Unit Manager (`DR-BALAI-MGR` & `DR-SKW1-MGR`)**.
5. **BMN (`s3`) & Persuratan (`local`):**
   - Disk `s3` menulis strictly ke bucket `bksda-e2e-legacy` (`0` objek masuk ke `bksda-drive-e2e`); disk `local` (`cuti_scans/*`, `surat_tugas/*`, `surat_masuk/*`) menulis strictly di bawah `backend/storage/e2e/app/private/`.

---

## 12. AutoArchive Ownership & Quota Report (Cuti & Surat Tugas)

Dari `Stage3aCrossModuleAndAutoArchiveTest` (`run_id: stage3a_xmod_20261126_115024_b52563`) di PostgreSQL E2E + RustFS nyata:

| Aspek Audit | Fakta Aktual Terobservasi (`cuti` & `surat_tugas`) | Source Reference | Status TO-BE |
|---|---|---|---|
| **`unit_id`** | **`NULL`** *(kedua pemanggil mengirim `null`!)* | `EmployeeLeaveRequest.php:159`, `AssignmentLetter.php:96` | **FAIL** |
| **`folder_id`** | **`NULL`** *(muncul di root Drive Saya pegawai)* | `ArchiveOfficialDocument.php:209,221` | **FAIL** |
| **`user_id`** | ID user pegawai/pembuat (`1557`) | `ArchiveOfficialDocument.php:220` | **REQUIREMENT_GAP** |
| **Storage Key RustFS** | `system_archive/{year}/{cuti\|surat_tugas}/{id}_{filename}` (`SHA-256` identik sumber PDF) | `ArchiveOfficialDocument.php:182` | PASS |
| **Kuota Terkonsumsi** | Menambah **`drive_files WHERE unit_id IS NULL`** (`+1.266 B` pada **kuota pribadi pegawai**); kuota unit SKW1 = **`0 B`** | `DriveController.php:1921-1925` | **FAIL** |
| **Idempotency & Duplikasi** | `replaceExisting=false` mempertahankan tepat **1 row**; `replaceExisting=true` me-replace row/nama tanpa duplikasi maupun orphan S3 (`unique(['source_module','source_id'])`) | `ArchiveOfficialDocument.php:156-226` | PASS |
| **Sync Terminating Queue** | Saat `APP_ENV=e2e` (`!runningUnitTests()`) dan `QUEUE_CONNECTION=sync`, `dispatchBestEffort` memakai `app()->terminating(...)` dengan retry `0` & timeout `2s` | `ArchiveOfficialDocument.php:102-126` | PASS |
| **Permission Akses** | Pemilik (`200`), `SA-01` (`200`), **Admin Kantor `ADM-SKW1` ditolak `403`!** | `DriveAccess.php:346-401` | **FAIL** |
| **Dampak Mutasi Pegawai** | File Cuti/ST tetap berada di Drive Saya pribadi (`unit_id=NULL`) dan terbawa ke kantor baru pegawai | `DriveAccess.php:482-539` | **FAIL** |
| **Dampak `forceDelete`** | Pegawai pemilik dapat melakukan trash (`200`) lalu **`DELETE /api/drive/file/{id}/force` (`200`)** — menghapus permanen arsip resmi negara dari DB & RustFS! | `DriveController.php:493-536` | **FAIL** |
| **Dampak Nonaktif & Handover** | Arsip ST resmi muncul dalam `inactive-owners` dan ikut dipindahkan oleh `handoverPersonalDrive` ke `"Arsip Drive - ..."` di Balai (`unit_id=1`) | `DriveController.php:1636-1807` | **REQUIREMENT_GAP** |

---

## 13. Security Findings (`FND-01` .. `FND-10`)

### `FND-01` — Privilege Escalation Admin Drive Global via Empty `module_roles` (`Critical`)
- **Reproduction Steps:** Buat user aktif dengan `role='pegawai'`, `access_modules=['drive']`, `module_roles=[]`. Ambil token Sanctum, lalu kirim `GET /api/drive/files/{skw1ResortFileId}/url` sebagai staf SKW2.
- **Synthetic Actor:** `VAR-EMPTY-MODROLES` (`role=pegawai`, penempatan SKW2, `access_modules=['drive']`, `module_roles=[]`).
- **Synthetic Target:** File folder terbatas resort SKW1 (`#81`, `skw1-resort-doc.pdf`, `SKW I Berau`).
- **Method & Endpoint:** `GET /api/drive/files/{id}/url` (teruji di `Stage3aAuthzAndGapCharacterizationTest`).
- **HTTP Response:** **`200 OK`** (`name: "skw1-resort-doc.pdf"`, `has_url: true`).
- **Database Evidence:** `DriveAccess::isDriveAdmin($user)` mengembalikan **`true`** (`TC-AUTHZ-ISADMIN-VAR-EMPTY-MODROLES`); tidak ada entri `drive_unit_members` atau `drive_shares`.
- **Storage Evidence:** Menghasilkan presigned GET URL valid menuju objek SKW1 di `bksda-drive-e2e`.
- **Expected vs Actual Behavior:** Expected: `403 Forbidden` dan `isDriveAdmin=false`. Actual: `200 OK` dan bypass penuh lintas kantor & Drive Saya pribadi.
- **Related Source Code:** `backend/app/Support/Security/DriveAccess.php:146-148`, `frontend/src/app/drive/page.tsx:157-164`.
- **Root Cause Hypothesis:** Logika fallback legacy `if (empty($moduleRoles)) { return true; }` mengasumsikan semua akun tanpa `module_roles` adalah admin Drive alih-alih menolak privilege admin bila tidak dideklarasikan eksplisit (`'drive' => 'admin'`).
- **Severity:** **Critical**
- **Impact:** Setiap akun pegawai ber-modul `drive` yang memiliki `module_roles` kosong atau null otomatis memperoleh hak Super Admin penuh di Drive (baca/tulis/hapus seluruh 4 kantor, 14 resort, 8 ruangan, serta seluruh Drive Saya pribadi).
- **Remediation Recommendation:** Hapus fallback `empty($moduleRoles)` dan cabang `return true` pada backend (`DriveAccess.php`) dan frontend (`drive/page.tsx`); audit & migrasi data `users.module_roles` sebelum deployment.
- **Regression Test Requirement:** User `role=pegawai`/`admin` dengan `access_modules=['drive']` dan `module_roles=[]` atau `null` wajib mendapat `isDriveAdmin() === false` dan `403` pada folder/file unit lain serta endpoint admin.

### `FND-02` — Bypass Lintas Kantor Global Admin & Ketidaklengkapan Kewenangan Admin Kantor (`High`)
- **Reproduction Steps:** (a) Login sebagai `VAR-GLOBAL-ADMIN` (Balai), akses `GET /api/drive?space={skw2}` dan `POST /api/drive/folders/{skw1ResortId}/assign-manager`. (b) Login sebagai `ADM-SKW1` (`unit_role=manager` di SKW1), akses `assign-manager`, `DELETE /shares/{mgrShareId}`, `GET /admin/inactive-owners`, `POST /files/{id}/move`, dan `POST /transfer-ownership` pada SKW1.
- **Synthetic Actor:** `VAR-GLOBAL-ADMIN` (Balai) dan `ADM-SKW1` (Unit Manager SKW I).
- **Synthetic Target:** Folder SKW2 (`space=3`), folder Resort SKW1 (`#10`), manager share, inactive owners SKW1.
- **Method & Endpoint:** `GET /api/drive?space=3`, `POST /api/drive/folders/10/assign-manager`, `DELETE /api/drive/shares/{id}`, `GET /api/drive/admin/inactive-owners`.
- **HTTP Response:** `VAR-GLOBAL-ADMIN` → **`200 OK`** di SKW1 & SKW2; `ADM-SKW1` → **`403 Forbidden`** pada kelima aksi admin kantornya sendiri.
- **Database Evidence:** `VAR-GLOBAL-ADMIN` menimpa `drive_folders.user_id` & membuat `drive_shares(role='manager')` di SKW1; `ADM-SKW1` gagal mengubah DB.
- **Storage Evidence:** N/A (aksi metadata & otorisasi).
- **Expected vs Actual Behavior:** Expected: Admin Kantor terkurung pada kantor + resort bawahannya (SKW I `4` resort) dan ditolak `403` di kantor lain. Actual: hanya ada global `isDriveAdmin` vs `Unit Manager` yang terlalu sempit.
- **Related Source Code:** `DriveAccess.php:136-188`, `DriveController.php:1366,1465,1571,1638,1698,1830`, `DriveShareController.php:206`.
- **Root Cause Hypothesis:** Seluruh gate manajemen folder, manager resort, dan handover terikat pada boolean global tunggal `isDriveAdmin()` tanpa konsep `office_admin` per `drive_unit_id`.
- **Severity:** **High**
- **Impact:** Pelanggaran isolasi multi-kantor bagi Admin Kantor yang ber-role `admin` modul Drive, serta ketidakmampuan Unit Manager menjalankan administrasi kantornya secara mandiri.
- **Remediation Recommendation:** Terapkan capability-based authorization (`canAdminUnit`, `canAssignFolderManager`, `canHandoverOffice`, dll.) dengan `office_ids` scope yang membatasi Admin Kantor strictly ke unit/resort kantornya dan hanya `super_admin` yang global.
- **Regression Test Requirement:** Matriks tes 4 kantor × 14 resort memverifikasi Admin SKW1 penuh di SKW1 & `403` di Balai/SKW2/SKW3.

### `FND-03` — Ketiadaan Middleware `module.access:drive` pada Rute `/api/drive/*` (`High`)
- **Reproduction Steps:** Provision `VAR-NO-DRIVE-MOD` dengan `access_modules=['kepegawaian']` (tanpa `'drive'`) di SKW1, lalu panggil `GET /api/drive?space={skw1UnitId}`.
- **Synthetic Actor:** `VAR-NO-DRIVE-MOD` (`role=pegawai`, `access_modules=['kepegawaian']`, lokasi SKW1).
- **Synthetic Target:** `GET /api/drive?space=2` (`SKW I Berau`).
- **Method & Endpoint:** `GET /api/drive?space=2`.
- **HTTP Response:** **`200 OK`**.
- **Database Evidence:** `users.access_modules = ["kepegawaian"]`, tetap diloloskan oleh `DriveAccess::unitRole()` berdasarkan `kpg_employees.location_id`.
- **Storage Evidence:** Dapat me-listing metadata berkas unit SKW1.
- **Expected vs Actual Behavior:** Expected: `403 Forbidden` jika modul `drive` belum dicentang di IAM (sesuai kontrol akses modul `DeReporting` & `Keuangan`). Actual: `200 OK`.
- **Related Source Code:** `backend/routes/api.php:100-127`, `DriveAccess.php:155-188`.
- **Root Cause Hypothesis:** Group route Drive di `routes/api.php` hanya dilindungi `auth:sanctum`, tanpa `module.access:drive` (dan `DriveAccess::unitRole` tidak memeriksa `hasModuleAccess('drive')`).
- **Severity:** **High**
- **Impact:** Pencabutan akses modul `drive` lewat IAM gagal memblokir akses API Drive pegawai selama akun masih aktif.
- **Remediation Recommendation:** Konfirmasi kebijakan Stage 3B: pasang middleware/guard `hasModuleAccess('drive')` di rute `/api/drive/*` (atau selaraskan sebagai layanan dasar aktif dengan IAM yang konsisten).
- **Regression Test Requirement:** Aktor tanpa `'drive'` pada `access_modules` menerima `403` (kecuali jalur explicit exception yang disetujui).

### `FND-04` — Pelanggaran Privasi Drive Saya Pegawai Aktif & Blankspot Audit Preview (`High`)
- **Reproduction Steps:** Pegawai aktif `USR-R01-A` membuat folder & mengunggah `personal-notes.txt` (`unit_id=NULL`). `SA-01` memanggil `GET /api/drive?space=my&folder_id={id}` dan `GET /files/{id}/url` (tanpa `?download=1`). `VAR-GLOBAL-ADMIN` memanggil `url`, `PUT /rename`, `POST /shares`, `POST /transfer-ownership`.
- **Synthetic Actor:** `SA-01` & `VAR-GLOBAL-ADMIN` (dibandingkan `ADM-SKW1`).
- **Synthetic Target:** Drive Saya pegawai aktif `USR-R01-A` (file `#84`).
- **Method & Endpoint:** `GET /api/drive?space=my&folder_id=...`, `GET /api/drive/files/84/url`, `PUT /rename`, `POST /shares`, `POST /transfer-ownership`.
- **HTTP Response:** `SA-01` & `VAR-GLOBAL-ADMIN` = **`200`/`201`**; `ADM-SKW1` = **`403`**.
- **Database Evidence:** `audit_logs` bertambah **`0`** saat `SA-01` mem-preview file personal (`/url` tanpa `?download=1`), sedangkan kepemilikan & nama file personal berhasil diubah admin global.
- **Storage Evidence:** Menghasilkan presigned GET URL valid isi file pribadi di `bksda-drive-e2e`.
- **Expected vs Actual Behavior:** Expected: Konten Drive Saya pegawai aktif tertutup (`403`) bagi Admin/Super Admin tanpa mekanisme handover/break-glass teraudit; seluruh preview & akses admin wajib diaudit. Actual: bypass terbuka tanpa jejak audit preview.
- **Related Source Code:** `DriveAccess.php:241,348`, `DriveController.php:1078-1092,1830`, `AuditLogMiddleware.php:200-250`.
- **Root Cause Hypothesis:** `isDriveAdmin()` memberi akses baca/tulis tanpa membedakan `unit_id IS NULL` (pribadi) vs `unit_id IS NOT NULL` (organisasi); audit download hanya terpicu saat query `?download=1`.
- **Severity:** **High**
- **Impact:** Kerahasiaan dokumen pribadi pegawai aktif tidak terlindungi dan akses baca oleh admin tidak meninggalkan audit trail.
- **Remediation Recommendation:** Cabut akses `isDriveAdmin` / `super_admin` atas item personal (`unit_id IS NULL`) milik user aktif (kecuali explicit share oleh pemilik atau handover nonaktif), serta audit setiap panggilan `/url` dan endpoint sensitif.
- **Regression Test Requirement:** Super Admin & Admin Kantor mendapat `403` pada file personal pegawai aktif (preview/download/rename/move/share/transfer); setiap access metadata/handover tercatat di `audit_logs`.

### `FND-05` — Arsip Resmi Negara (AutoArchive Cuti & Surat Tugas) Tersimpan di Drive Pribadi & Dapat Dihapus Permanen Sepihak (`High`)
- **Reproduction Steps:** Simpan PDF cuti & surat tugas di `local`, jalankan `EmployeeLeaveRequest::archiveSuratIzin($userId)` & `ArchiveOfficialDocument::dispatchSync('surat_tugas', ...)`. Inspeksi `drive_files`, kuota pribadi vs unit, akses `ADM-SKW1`, serta `DELETE /api/drive/file/{id}` + `DELETE /force` oleh pegawai pemilik.
- **Synthetic Actor:** `USR-SKW1-1` (pemilik arsip), `ADM-SKW1` (Admin Kantor), `SA-01`.
- **Synthetic Target:** Rekaman `drive_files` `source_module IN ('cuti', 'surat_tugas')` & objek `system_archive/2026/...`.
- **Method & Endpoint:** `ArchiveOfficialDocument` + `GET /api/drive/files/{id}/url` + `DELETE /api/drive/file/{id}/force`.
- **HTTP Response:** `ADM-SKW1` GET = **`403`**; pemilik DELETE & Force Delete = **`200 OK`**.
- **Database Evidence:** `unit_id = null`, `folder_id = null`, `user_id = 1557`; kuota pribadi bertambah `1.266 B`, kuota SKW1 tetap `0 B`; setelah `forceDelete`, baris `drive_files` terhapus permanen (`null`).
- **Storage Evidence:** File resmi `system_archive/2026/cuti/3_sk-cuti-e2e.pdf` terhapus permanen dari RustFS (`exists = false`).
- **Expected vs Actual Behavior:** Expected: Arsip resmi Cuti & Surat Tugas ber-`unit_id` unit kerja/kepegawaian, memakai kuota organisasi, dapat dibaca Admin Kantor berwenang, dan terkunci dari `trash`/`forceDelete` sepihak. Actual: masuk ruang personal dan dapat dimusnahkan pemiliknya sendiri.
- **Related Source Code:** `EmployeeLeaveRequest.php:153-162`, `AssignmentLetter.php:90-98`, `ArchiveOfficialDocument.php:185-235`, `DriveController.php:379,493`.
- **Root Cause Hypothesis:** Kedua pemanggil melempar `$unitId = null` dan controller Drive tidak memberi proteksi read-only/anti-delete terhadap record dengan `source_module IN ('cuti','surat_tugas')`.
- **Severity:** **High**
- **Impact:** Hilangnya integritas arsip dinas saat pegawai dimutasi/pensiun atau menghapus file di Drive Saya, pemborosan kuota pribadi, serta ketidaksinkronan kepemilikan organisasi.
- **Remediation Recommendation:** Migrasikan penyimpanan ke folder/unit organisasi terstruktur (atau folder Arsip Kepegawaian per kantor), kunci `rename`/`move`/`trash`/`forceDelete` oleh user biasa bila `source_module` terproteksi, dan sediakan script migrasi data `unit_id IS NULL`.
- **Regression Test Requirement:** Arsip Cuti & Surat Tugas tercatat dengan `unit_id != NULL`, kuota unit bertambah (pribadi `0`), `trash`/`forceDelete` oleh pegawai ditolak `403`, dan mutasi/handover tidak menggeser arsip resmi ke folder pribadi.

### `FND-06` — Residual Window Presigned URL RustFS (`60m`/`120m`) & Public Link Bertahan Saat Folder Di-Restrict (`Medium`)
- **Reproduction Steps:** Terbitkan internal presigned GET (`3600s`) dan public presigned GET (`900s`), lalu: (a) cabut share internal; (b) mutasi pegawai lintas kantor; (c) nonaktifkan pegawai; (d) set `is_restricted=true` pada folder induk di DB. Panggil ulang URL S3 & `/api/drive/s/{token}` ke RustFS nyata.
- **Synthetic Actor:** Pemegang URL presigned S3 / penerima link publik sebelum pencabutan hak.
- **Synthetic Target:** File `#...` di `bksda-drive-e2e` via `http://127.0.0.1:9012` dan `/api/drive/s/{token}`.
- **Method & Endpoint:** `GET <presigned RustFS S3 URL>`, `GET /api/drive/s/{token}`.
- **HTTP Response:** Laravel API (`/url`, `zip-token`) = **`403`** / **`401`**; **RustFS GET S3 langsung = `200 OK`** pada semua 4 skenario; `/api/drive/s/{token}` pasca direct `is_restricted=true` = **`200 OK`**.
- **Database Evidence:** Share/role/aktivasi sudah terhapus/nonaktif di PostgreSQL, `drive_folders.is_restricted = true`.
- **Storage Evidence:** RustFS meloloskan `GET` hingga `X-Amz-Expires` (`3600s` internal / `900s` public) habis karena sifat stateless S3 pre-signed URL.
- **Expected vs Actual Behavior:** Expected: Residual window diminimalkan (TTL ketat `60-120s` download / `300s` preview; opsional stream proxy untuk file restricted) dan `resolveActivePublicShare()` wajib menolak jika ancestor kini `is_restricted=true`. Actual: jendela `60 menit` & public link masih `200` jika `is_restricted` diubah di luar `Location::syncDriveFolder`.
- **Related Source Code:** `DriveController.php:696,741,787,1068`, `DriveShareController.php:297,313-348`.
- **Root Cause Hypothesis:** TTL signed URL terlalu longgar (`+60 minutes`, `+120 minutes`) dan `resolveActivePublicShare` tidak lengkap memvalidasi ancestor `is_restricted` pada semua jalur mutasi DB.
- **Severity:** **Medium**
- **Impact:** Pegawai yang baru dipecat/dimutasi tetap dapat mengunduh dokumen hingga 1 jam dengan URL yang disimpan sebelumnya; tautan publik lama di folder yang diperketat masih bisa resolusi jika flag folder diubah langsung.
- **Remediation Recommendation:** Perketat TTL presigned URL sesuai fungsi (`+5 minutes` preview, `+2 minutes` download, `+15 minutes` init PUT), dan tambahkan guard ancestor `is_restricted` + `location.is_active` di `resolveActivePublicShare()`.
- **Regression Test Requirement:** Verifikasi TTL query parameter baru serta `/api/drive/s/{token}` return `404` seketika setelah ancestor folder menjadi restricted.

### `FND-07` — Folder Master Lokasi Nonaktif Tetap Bisa Ditulisi, Diselesaikan Upload In-Flight & Link Publik (`Medium`)
- **Reproduction Steps:** Inisialisasi upload pada folder `resor_01` + terbitkan link publik → `PUT /api/locations/{resor01Id}` dengan `is_active=false` oleh `SA-01` → staf `USR-R01-A` memanggil `GET /url`, `POST /drive/folders`, `POST /upload/complete`, dan anonim memanggil `GET /api/drive/s/{token}`.
- **Synthetic Actor:** `USR-R01-A` & Anonim (setelah lokasi dinonaktifkan `SA-01`).
- **Synthetic Target:** Lokasi nonaktif `resor_01` (folder `#10`).
- **Method & Endpoint:** `PUT /api/locations/{id}`, `GET /api/drive/files/{id}/url`, `POST /api/drive/folders`, `POST /api/drive/upload/complete`, `GET /api/drive/s/{token}`.
- **HTTP Response:** `mkdir` = **`201`**, in-flight `complete` = **`201`**, read = **`200`**, public link = **`200`**.
- **Database Evidence:** `bmn_locations.is_active = false`, namun subfolder baru & `drive_files` baru tetap tersimpan ke folder lokasi nonaktif.
- **Storage Evidence:** Objek upload in-flight tetap dikomit permanen ke `bksda-drive-e2e`.
- **Expected vs Actual Behavior:** Expected: Penonaktifan lokasi harus mengunci operasi tulis baru & upload complete (`403/423`) serta menonaktifkan/membatasi link publik, sementara arsip tetap dapat dibaca Admin Kantor. Actual: status `location.is_active` tidak pernah diperiksa pada RBAC Drive.
- **Related Source Code:** `LocationController.php:270-335`, `Location.php:292-388`, `DriveAccess.php:268-298`.
- **Root Cause Hypothesis:** Tidak ada kolom/cek status `location.is_active` di `DriveAccess::checkFolderAccess()` maupun pencabutan public share otomatis pada event deaktivasi lokasi.
- **Severity:** **Medium**
- **Impact:** Lokasi yang sudah dibubarkan/ditutup secara administratif masih terus menerima penulisan data baru dan eksposur tautan publik tanpa kendali.
- **Remediation Recommendation:** Periksa `location.is_active` di `DriveAccess` (read-only bagi Admin Kantor/Super Admin, deny write bagi user biasa, cabut tautan publik ketika lokasi dinonaktifkan).
- **Regression Test Requirement:** Uji GAP-04 memastikan `mkdir`, `initUpload`, `completeUpload`, dan `public-share` gagal saat lokasi `is_active=false` dan pulih terkontrol saat `is_active=true`.

### `FND-08` — DeReporting Men-Hardcode Unit Balai Samarinda & Bypass Cross-Office di `shareResponseFolder` (`Medium`)
- **Reproduction Steps:** Buat `DynamicForm` oleh `DR-SKW1-USER` (penempatan SKW1) → submit public response berfoto → uji `POST /api/dereporting/forms/responses/{id}/share` oleh Creator, `DR-SKW1-MGR`, `DR-BALAI-MGR`, dan `DR-GLOBAL-ADMIN`.
- **Synthetic Actor:** `DR-SKW1-USER`, `DR-SKW1-MGR`, `DR-BALAI-MGR`, `DR-GLOBAL-ADMIN`.
- **Synthetic Target:** `DynamicForm` (`dr_forms`), folder Drive `"Formulir DeReporting"`, `shareResponseFolder`.
- **Method & Endpoint:** `POST /api/dereporting/forms`, `POST /api/dereporting/public-forms/{slug}/submit`, `POST /api/dereporting/forms/responses/{id}/share`.
- **HTTP Response:** Creator = `201`; `DR-SKW1-MGR` = **`403`**; `DR-BALAI-MGR` = **`403`**; `DR-GLOBAL-ADMIN` = **`201`**.
- **Database Evidence:** `drive_folders.unit_id = 1` (`balai-samarinda`), meskipun creator form berasal dari unit `2` (`skw-1-berau`).
- **Storage Evidence:** Lampiran tersimpan di path `units/balai-samarinda/dereporting/...` pada `bksda-drive-e2e`.
- **Expected vs Actual Behavior:** Expected: Admin Kantor terkait berwenang membantu sharing dalam scope unit formulir; Global Drive Admin lintas kantor dilarang. Actual: Unit Manager ditolak `403` semua, sedangkan Global Admin lintas kantor lolos `201`.
- **Related Source Code:** `FormBuilderController.php:53-80,912-966`.
- **Root Cause Hypothesis:** `resolveDriveFormFolder()` men-hardcode `'balai-samarinda'` dan `shareResponseFolder()` memanggil `DriveAccess::isDriveAdmin($user)` tanpa scope unit.
- **Severity:** **Medium**
- **Impact:** Tidak cocok dengan model multi-kantor Stage 3B; berpotensi memutus wewenang admin DeReporting bila `isDriveAdmin` dihapus globalnya.
- **Remediation Recommendation:** Gunakan capability scoped per unit folder response (`canManageUnit`) atau `isDeReportingAdmin`/office scope yang jelas pada `shareResponseFolder()`.
- **Regression Test Requirement:** Unit test & E2E memverifikasi Admin Kantor lokasi form/Balai berwenang sesuai scope, sedangkan Admin Kantor luar ditolak `403`.

### `FND-09` — Tidak Ada Guard Last-Admin Drive/Kantor & Error `revokeInactiveUserAccess` di Schema Parsial (`Medium`)
- **Reproduction Steps:** (a) Demosi satu-satunya user `module_roles['drive']='admin'` non-super via `PUT /access` (sukses `200`). (b) Jalankan `SuratTugasSecurityPentestTest` (SQLite tanpa migrasi penuh Drive) saat `EmployeeController::destroy` memanggil `DriveAccess::revokeInactiveUserAccess()`.
- **Synthetic Actor:** `SA-01` (terhadap `USR-SKW3-1`) & skenario `EmployeeController::destroy()`.
- **Synthetic Target:** User admin Drive non-super tunggal & tabel `drive_unit_members`.
- **Method & Endpoint:** `PUT /api/kepegawaian/employees/{id}/access` & `DELETE /api/kepegawaian/employees/{id}`.
- **HTTP Response:** Demosi = **`200`** (zero non-super Drive admin tersisa); SQLite minimal-schema destroy = **`500 Error`** (`no such table: drive_unit_members`).
- **Database Evidence:** `drive_unit_members` & `users.module_roles['drive']` bisa kosong 0 admin untuk seluruh kantor tanpa warning/block.
- **Storage Evidence:** N/A.
- **Expected vs Actual Behavior:** Expected: Ada peringatan/last-admin guard atau recovery rule jelas per kantor (selain Super Admin fallback), dan `revokeInactiveUserAccess` aman (`Schema::hasTable` check) ketika dipanggil lintas modul. Actual: SQL error pada migrasi parsial dan zero admin floor per kantor.
- **Related Source Code:** `EmployeeAccessController.php:119-125`, `DriveAccess.php:470-477`.
- **Root Cause Hypothesis:** Self-demote guard hanya memeriksa `$user->id === $request->user()->id` untuk `super_admin`; `revokeInactiveUserAccess` mengasumsikan seluruh tabel `drive_*` selalu ada tanpa defensive check seperti `Location.php:294`.
- **Severity:** **Medium**
- **Impact:** Potensi kekosongan admin kantor saat restrukturisasi/mutasi massal, dan kegagalan test/error DB bila tabel Drive belum termigrasi di konteks modular.
- **Remediation Recommendation:** Tambahkan `Schema::hasTable(...)` guard pada `DriveAccess::revokeInactiveUserAccess()` dan kebijakan last-admin / peringatan saat mencabut Admin Kantor terakhir sebuah `drive_unit_id`.
- **Regression Test Requirement:** `SuratTugasSecurityPentestTest` berbalik PASS pada Stage 3B; test nonaktif/demosi admin terakhir kantor teruji deterministik.

### `FND-10` — Seluruh 8 Ruangan Balai `is_restricted=false` & Shared Unnamed `throttle` Cache Bucket (`Low`)
- **Reproduction Steps:** Login `USR-BALAI-2` (`ruang_keuangan`) → `GET /api/drive/files/{tuRoomFileId}/url`. Pada uji terpisah, panggil `10+` endpoint tulis ber-`throttle:60,1` lalu `DELETE /api/drive/trash/empty` (`throttle:10,1`) untuk user sama dalam 1 menit.
- **Synthetic Actor:** `USR-BALAI-2` (`ruang_keuangan`), `ADM-SKW1`.
- **Synthetic Target:** File `ruang_tu` Balai & `DELETE /api/drive/trash/empty`.
- **Method & Endpoint:** `GET /api/drive/files/{id}/url`, `DELETE /api/drive/trash/empty`.
- **HTTP Response:** Intra-Balai cross-room = **`200 OK`**; `emptyTrash` setelah beberapa request rename/trash/share user sama = **`429 Too Many Requests`**.
- **Database Evidence:** Tabel `bmn_locations`/`drive_folders` memverifikasi 8 ruangan Balai seluruhnya `is_restricted = false`.
- **Storage Evidence:** File di ruang TU terbaca dari akun ruang Keuangan.
- **Expected vs Actual Behavior:** Evaluasi ulang kebijakan ruang Balai (buka intra-Balai vs terisolasi seperti resort); setiap endpoint `throttle:10,1` wajib diberi named key (argumen ke-3) agar tidak berbagi bucket counter yang sama.
- **Related Source Code:** `BmnMasterDataSeeder.php`, `backend/routes/api.php:101-127`.
- **Root Cause Hypothesis:** Seeder ruangan Balai memakai `is_restricted=false`; `routes/api.php` menulis `throttle:10,1` & `throttle:60,1` tanpa parameter limiter name ke-3.
- **Severity:** **Low**
- **Impact:** Aktivitas normal upload/rename/trash bisa membuat `emptyTrash` atau `shares` terkena false `429`; isolasi ruangan Balai bergantung klarifikasi bisnis.
- **Remediation Recommendation:** Beri named key unik per operasi pada route Drive (`throttle:10,1,drive_empty_trash`, dll.) dan tetapkan keputusan final flag `is_restricted` ruangan Balai pada Stage 3B.
- **Regression Test Requirement:** Verifikasi 15x `rename` tidak menyebabkan `429` pada panggilan ke-1 `emptyTrash`.

---

## 14. GAP Verification Report (`GAP-01` .. `GAP-06`)

| ID | Nama GAP | Bukti Pengujian Aktual (Run ID & Assertions) | Verdict Stage 3A |
|---|---|---|---|
| **GAP-01** | Admin Kantor vs Global Fallback | Terbukti: `empty($moduleRoles)` eskalasi ke global admin (`Critical`); `VAR-GLOBAL-ADMIN` bypass lintas kantor (`High`); `ADM-SKW1` ditolak `403` pada assign/revoke manager, move restricted, inactive-owners, handover, transfer-ownership; `VAR-NO-DRIVE-MOD` mendapat `200` | **CONFIRMED** (`AS-IS PASS` / `TO-BE FAIL+GAP`) |
| **GAP-02** | Privasi Drive Saya | Terbukti: `SA-01` & `VAR-GLOBAL-ADMIN` bisa list folder, preview (`200`, `0` audit), download, rename, share, transfer ownership file pribadi pegawai aktif; `ADM-SKW1` `403` | **CONFIRMED** (`AS-IS PASS` / `TO-BE FAIL`) |
| **GAP-03** | Manager Resort & Public Link | Terbukti: `VAR-RESORT-MGR` mendapat `403` saat membuat public link file di folder restricted (sedangkan `ADM-SKW1` mendapat `201`), dan `ADM-SKW1` mendapat `403` mencabut Manager Resort (`206`) | **CONFIRMED** (`AS-IS PASS` / `TO-BE REQUIREMENT_GAP`) |
| **GAP-04** | Lokasi Nonaktif | Terbukti: penonaktifan `resor_01` (`is_active=false`) membiarkan baca `200`, `mkdir` `201`, in-flight upload `complete` `201`, dan public link `200` tanpa pembekuan | **CONFIRMED** (`AS-IS PASS` / `TO-BE FAIL`) |
| **GAP-05** | Infrastructure Gaps Stage 2 | Terbukti: `22/22` SG PASS, outbound guard 4 layer aktif, env stripping subproses PASS, rekonstruksi 24 file `MISMATCHES=0`, 5 legacy employees bersih, `tsconfig` guard & 2x reprovisi deterministik PASS | **RESOLVED** (`READY`) |
| **GAP-06** | Presigned URL & Residual Access Window | Terbukti pada RustFS nyata: internal GET `3600s`, public GET `900s`, upload PUT/Part `7200s`, ZIP Laravel `15m`; RustFS GET tetap `200` setelah revoke/mutasi/nonaktif; direct restrict folder masih membiarkan `GET /s/{token}` `200`; TOCTOU complete upload menolak `403` & menghapus S3 | **CONFIRMED** (`AS-IS PASS` / `TO-BE FAIL`) |

---

## 15. Bug & Requirement Gap Register

| ID Register | Kategori | Sumber | Deskripsi Singkat | Prioritas | Target Stage |
|---|---|---|---|---|---|
| `REG-01` | **Security Bug** | `FND-01` | `empty($moduleRoles)` (BE+FE) mengangkat pegawai biasa ke Global Drive Admin | **P0 Critical** | Stage 3B |
| `REG-02` | **Architecture / Security** | `FND-02` | `isDriveAdmin()` bersifat global; tidak ada scope `office_admin` 4 kantor | **P0 High** | Stage 3B |
| `REG-03` | **Security Bug** | `FND-03` | `/api/drive/*` belum menegakkan entitlement modul `'drive'` (`200` tanpa modul) | **P1 High** | Stage 3B |
| `REG-04` | **Privacy / Security** | `FND-04` | Drive Saya pegawai aktif dapat diakses & diubah Super/Global Admin tanpa break-glass; preview tanpa AuditLog | **P0 High** | Stage 3B |
| `REG-05` | **Data Integrity / Security** | `FND-05` | AutoArchive Cuti & Surat Tugas ber-`unit_id=NULL`, kuota pribadi, bisa di-`forceDelete` user | **P1 High** | Stage 3B |
| `REG-06` | **Requirement Gap** | `GAP-01/03` | Unit Manager kurang kemampuan Admin Kantor target (assign/revoke manager, handover, restricted move); aturan link publik Manager Resort | **P1 High** | Stage 3B |
| `REG-07` | **Security Bug** | `FND-06` | TTL presigned URL terlalu panjang (`60m`/`120m`) + `resolveActivePublicShare` abai pada direct restrict folder | **P1 Medium** | Stage 3B |
| `REG-08` | **Functional / Security Bug** | `FND-07` | Lokasi nonaktif (`is_active=false`) gagal membekukan penulisan Drive & link publik | **P1 Medium** | Stage 3B |
| `REG-09` | **Integration Gap** | `FND-08` | DeReporting hardcode Balai Samarinda & `shareResponseFolder` memakai global admin bypass | **P2 Medium** | Stage 3B |
| `REG-10` | **Reliability / Regression Bug** | `FND-09` | `revokeInactiveUserAccess()` error di SQLite tanpa tabel `drive_unit_members`; tiada last-admin guard kantor | **P2 Medium** | Stage 3B |
| `REG-11` | **Policy Clarification / Low Bug** | `FND-10` | 8 ruangan Balai `is_restricted=false` + unnamed `throttle` collision di `routes/api.php` | **P3 Low** | Stage 3B |
| `REG-12` | **Pre-Existing Baseline Fails** | `Sec 2` | `SuratTugasFullSchemaSecurityTest` (2), `PortalNotificationLifecycleTest` (1), `PowerOfAttorneyResourceTest` (1) | Audit Terpisah | Stage 3B/Pararel |

---

## 16. Test Execution Summary

| Layer | Suite | Method / Kasus Uji | Assertions | AS-IS Execution Status | TO-BE Compliance Verdict |
|---|---|---|---|---|---|
| **Layer 1** | Full Existing Backend Regression (69 suites) | `667` (`226` scope terinventarisasi) | `6.875` (`1.982` scope) | `655` PASS / `6` FAIL / `4` ERR / `2` SKIP *(terisolasi)* | `1` Drive cross-module bug (`SuratTugasSecurityPentestTest`) |
| **Layer 1** | `Phase01EnvironmentPreflightTest` | `12` (`1` positive + `11` negative SG) | `70` | **`12/12` PASS** | **PASS** |
| **Layer 2** | `Stage2InfraPreflightE2eTest` | `6` (SG-01..22, discovery, reprovisi 2x, env strip, outbound block) | `299` | **`6/6` PASS** | **PASS** |
| **Layer 2** | `Stage3aAuthzAndGapCharacterizationTest` | `1` suite / `27` evidence records | `157` | **`1/1` PASS** | Karakterisasi membuktikan **GAP-01..04** & **FND-01..04,07,10** |
| **Layer 2** | `Stage3aPresignedUrlAndLifecycleTest` | `1` suite / GAP-06 + Sec 7 matrix | `108` | **`1/1` PASS** | Karakterisasi membuktikan **GAP-06** & **FND-06,09** |
| **Layer 2** | `Stage3aCrossModuleAndAutoArchiveTest` | `1` suite / AutoArchive+DeReporting+BMN | `57` | **`1/1` PASS** | Karakterisasi membuktikan **FND-05,08** |
| **Node+Browser** | Node Guard + `createTsconfigGuard` + Playwright mock | `3` group checks | — | **`PASS`** | **PASS** |
| **TOTAL STAGE 3A E2E (`phpunit.e2e.xml`)** | **4 suites** | **9 tests** | **521** | **`100% PASS` (`24,602s`)** | Baseline AS-IS terkunci; siap Stage 3B |

---

## 17. Evidence & Reproduction Steps

Seluruh artefak JSON ter-redaksi tersimpan di `backend/storage/e2e/runs/` (diabaikan Git):
- Summary Regresi 69 Suite: `backend/storage/e2e/runs/stage3a-regression-summary.json` (dari `stage3a-regression-junit.xml`).
- Checklist Safety Guard: `backend/storage/e2e/runs/stage2-sg-checklist.json`.
- Evidence Authz, 20 Sites, Variasi Role, Multi-Office & GAP-01..04: `backend/storage/e2e/runs/stage3a-evidence-authz-gaps.json` (`run_id: stage3a_authz_20261126_115014_8f5554`).
- Evidence GAP-06 Presigned URL & Employee/Admin Lifecycle: `backend/storage/e2e/runs/stage3a-evidence-presigned-lifecycle.json` (`run_id: stage3a_life_20261126_115027_b17209`).
- Evidence Cross-Module & AutoArchive Ownership/Quota: `backend/storage/e2e/runs/stage3a-evidence-cross-module-autoarchive.json` (`run_id: stage3a_xmod_20261126_115024_b52563`).

**Perintah Reproduksi Stage 3A:**
```powershell
# 1. Layer-1 Preflight
cd backend
.\vendor\bin\phpunit tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php --testdox

# 2. Layer-2 Seluruh Suite E2E Stage 3A (Real PG :5445 & RustFS :9012)
.\vendor\bin\phpunit -c phpunit.e2e.xml --testdox

# 3. Audit Regresi Eksisting Terisolasi (blokir dev PG/S3 via process env)
$env:DB_PORT="1"; $env:DB_USERNAME="blocked_e2e_guard"; $env:DB_PASSWORD="blocked_e2e_guard"
$env:AWS_ENDPOINT="http://127.0.0.1:1"; $env:STORAGE_PUBLIC_ENDPOINT="http://127.0.0.1:1"
$env:LARAVEL_STORAGE_PATH="E:\bksda-superapp\backend\storage\e2e"
php -d memory_limit=512M .\vendor\bin\phpunit --log-junit storage/e2e/runs/stage3a-regression-junit.xml
```

---

## 18. Database & RustFS Integrity Report

Verifikasi live pasca eksekusi penuh seluruh suite `phpunit.e2e.xml` (`IntegrityAndCleanupService::scanIntegrity()` + `reconcileQuotas()` + kueri langsung PostgreSQL):

- **PostgreSQL `bksda_superapp_e2e` (`127.0.0.1:5445`):**
  - `users = 1` (`e2e_system_owner` non-aktif), `kpg_employees = 0` (`non_baseline_employees = 0`), `drive_folders = 26`, `bmn_locations = 26`, `non_org_drive_folders = 0`.
  - Seluruh tabel transaksional & lintas modul = **`0`**: `drive_files=0`, `drive_uploads=0`, `drive_shares=0`, `drive_stars=0`, `drive_unit_members=0`, `personal_access_tokens=0`, `dr_forms=0`, `dr_form_responses=0`, `st_assignment_letters=0`, `kpg_employee_leave_requests=0`, `bmn_assets=0`, `portal_notifications=0`, `audit_logs=0`.
  - **`orphan_db_count = 0`**.
- **RustFS `bksda-drive-e2e` & `bksda-e2e-legacy` (`127.0.0.1:9012`):**
  - `s3_drive_leftovers = []` (hanya marker `.e2e-service-identity.json`), `s3_legacy_leftovers = []`, `s3_drive_multiparts = 0`, `s3_legacy_multiparts = 0`.
  - **`orphan_s3_count = 0`, `incomplete_multipart_count = 0`**.
- **Quota & Hygiene Runtime:**
  - `reconcileQuotas()`: `consistent = true`, `negative_file_sizes = 0`, `negative_upload_sizes = 0`, `active_reservations = 0`, `stale_unclosed_uploads = 0`, `unit_mismatches = []`, `over_quota_units = []`, `over_quota_users = []`, `units_checked = 4`, `personal_owners_checked = 0`.
  - `stale_lock_count = 0`, `stale_runs = []`, **`integrity.clean = true`**.

---

## 19. Cleanup Verification Report

Setiap eksekusi suite Stage 3A membersihkan resource secara deterministik melalui manifest + `pending-resources.ndjson` pada blok `finally`:

| Suite / Run ID | Status | S3 Deleted | Multipart Aborted | Local Deleted | DB Rows Cleaned (Ringkasan) |
|---|---|---|---|---|---|
| `stage2_int_20261126_115009_914d08` | `cleaned` | `2` | `0` | `0` | `users=47, employees=47, unit_members=45` |
| `stage3a_reprov_c1_20261126_115012_7ef7` | `cleaned` | `0` | `0` | `0` | `users=47, employees=47, unit_members=45` |
| `stage3a_reprov_c2_20261126_115013_e8a2` | `cleaned` | `0` | `0` | `0` | `users=47, employees=47, unit_members=45` |
| `stage3a_authz_20261126_115014_8f5554` | `cleaned` | `11` | `0` | `0` | `users=56, employees=57, folders=4, files=7, uploads=11, shares=4, stars=1, unit_members=46, tokens=28, audits=59` |
| `stage3a_xmod_20261126_115024_b52563` | `cleaned` | `6` | `0` | `3` | `users=51, employees=51, dr_forms=1, dr_resps=1, st=1, cuti=1, histories=2, notifs=1, temp_loc=1, folders=4, files=3, shares=2, tokens=6, audits=11` |
| `stage3a_life_20261126_115027_b17209` | `cleaned` | `7` | `0` | `0` | `users=47, employees=47, histories=14, folders=2, files=4, uploads=7, shares=1, unit_members=38, tokens=9, audits=43` |

*(Catatan: selama penulisan awal Suite 1, tertemukan bug manifest cleanup pada subfolder yang mewarisi `location_id` induknya karena `IntegrityAndCleanupService` mengevaluasi `whereNotNull('parent_id')` setelah me-reset `parent_id = null`. Bug tersebut telah diperbaiki dengan mengumpulkan `$deletableFolderIds` sebelum update dan memperketat `scanIntegrity()`.)*

---

## 20. Proposed Remediation Plan untuk Stage 3B (Bagian 13)

Bagian ini menyusun rancangan teknis perbaikan untuk **12 area remediasi** hasil pembuktian Stage 3A sebelum implementasi Stage 3B dimulai. Semua desain berpegang pada prinsip:
- **Simple & Centralized (`/ponytail`)**: perubahan diletakkan terpusat di [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) dan policy/controller bersama agar tidak menduplikasi logika antar-endpoint.
- **Fail-Closed (`/security-audit`)**: hilangnya `module_roles`, error lookup, atau batas scope yang ambigu wajib menolak akses (`false` / HTTP `403`), bukan fallback ke admin global.
- **Zero Auto-Execution**: seluruh simbol/konfigurasi/migrasi baru pada bagian ini berstatus **[USULAN STAGE 3B]** dan **tidak diimplementasikan pada Stage 3A**.

---

### Ringkasan Matriks 12 Area & Prioritas Implementasi

| # | Area Remediasi | Bug/Gap Kunci Stage 3A | Prioritas | Ketergantungan Utama |
|---|---|---|---|---|
| 1 | Office-scoped Admin Kantor | Perlu pembeda eksplisit Super Admin vs Admin Kantor + Manager Resort di `drive_unit_members` | **P0 (Critical)** | Area 2, Area 4 |
| 2 | Global Admin Drive fallback | `empty($moduleRoles)` → `true` di BE (`DriveAccess.php:146-148`) & FE (`page.tsx:160,163`) | **P0 (Critical)** | - |
| 3 | Privasi Drive Saya | Admin & fallback global dapat melewati batas folder/file personal tanpa handover sah | **P0 (Critical)** | Area 2, Area 4, Area 9 |
| 4 | Capability-based authorization | 20 titik `isDriveAdmin()` biner + `/api/drive/*` tanpa `module.access:drive` | **P0 (Critical)** | Area 1, Area 2 |
| 5 | Manager Resort | 8 ruangan Balai (`is_restricted=false`) terbuka intra-Balai vs 14 resort (`is_restricted=true`); delegasi resort perlu batas tegas | **P1 (High)** | Area 1, Area 4 |
| 6 | Public sharing policy | `resolveActivePublicShare()` (`DriveShareController.php:313-348`) tidak menolak folder/unit saat `is_restricted=true` diaktifkan | **P0 (Critical)** | Area 4 |
| 7 | Lokasi nonaktif | Penonaktifan `Location` berisiko meninggalkan folder/akses aktif tanpa status read-only/beku | **P1 (High)** | Area 4, Area 8 |
| 8 | Admin lifecycle | Mutasi/demosi/nonaktif Admin Kantor atau Manager Resort lewat lifecycle & IAM berisiko menyisakan privilege atau folder yatim | **P0 (Critical)** | Area 1, Area 4, Area 9 |
| 9 | Scoped handover | Serah terima (`transfer-ownership` / `handover-personal`) wajib dikunci per kantor untuk Admin Kantor atau lintas kantor khusus Super Admin | **P0 (Critical)** | Area 1, Area 3, Area 4 |
| 10 | AutoArchive organization ownership | Cuti & Surat Tugas (`unit_id=NULL`, `folder_id=NULL`), DeReporting hardcode `balai-samarinda`, bisa `forceDelete` sepihak oleh pegawai | **P1 (High)** | Area 4, Area 7 |
| 11 | Presigned URL mitigation | TTL internal `3600s` (`+60m`), upload `7200s` (`+120m`), publik `900s` (`+15m`); URL pre-issued tetap HTTP `200` di RustFS setelah revoke/mutasi hingga TTL habis | **P1 (High)** | Area 6, Area 12 |
| 12 | Audit coverage | `AuditLog::create` hanya tercatat saat `?download=1` (`DriveController.php:1078-1092`), bukan saat panggilan default `/api/drive/files/{id}/url` (preview/inline), public share access/revoke, atau `403`; plus crash SQLite di `revokeInactiveUserAccess()` | **P1 (High)** | Area 4, Area 11 |

---

### Area 1 — Office-scoped Admin Kantor

1. **Existing behavior**:
   - `DriveAccess::isDriveAdmin()` (`backend/app/Support/Security/DriveAccess.php:136`) mengembalikan boolean global tanpa parameter unit/kantor.
   - `drive_unit_members.role = 'manager'` terisolasi antar 4 unit (`balai-samarinda`, `skw-1`, `skw-2`, `skw-3`) pada operasi folder/member biasa, namun tidak dapat menjalankan `shareResponseFolder()` (`FormBuilderController.php:918` → HTTP `403`) serta tidak memiliki cakupan administratif lengkap untuk folder organisasi, arsip nonaktif, dan delegasi resort dalam satu flag otorisasi yang jelas.
2. **Target behavior**:
   - Hanya **1 Super Admin** yang memiliki otoritas global lintas 4 kantor.
   - **4 Admin Kantor** (1 per unit organisasi: Balai, SKW 1, SKW 2, SKW 3) memiliki kewenangan penuh hanya di dalam unit/kantor masing-masing dan lokasi turunan di bawahnya (termasuk mengelola folder organisasi, permission, penugasan Manager Resort, sharing unit sesuai kebijakan, metadata kuota, serta handover/arsip pegawai nonaktif di unitnya).
   - Admin Kantor dilarang mutlak (`HTTP 403`) mengelola unit lain, resort unit lain, mengubah IAM global, mengangkat diri menjadi Super Admin, atau mengakses `Drive Saya` pegawai aktif di luar mekanisme handover/izin sah.
3. **Root cause**:
   - Arsitektur aktual hanya mengenal dua kutub: `isDriveAdmin()` (global) dan `drive_unit_members` (`member` / `manager`), tanpa representasi terpadu "Admin Unit / Admin Kantor yang terikat ke `unit_id` (dan subtree lokasi kantor tersebut)".
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Memperluas skema/interpretasi otoritas unit pada `DriveAccess` menjadi jenjang eksplisit: `Super Admin` (global), `office_admin` (atau peran scoped di `drive_unit_members` + binding unit kantor dari penempatan `Employee`), `resort_manager` (lokasi/resort tertentu), dan `editor`/`viewer`.
   - `[USULAN STAGE 3B]` Menambahkan helper terpusat di `DriveAccess.php`, misalnya `isSuperAdmin(User $user): bool` dan `managedUnitIds(User $user): array` serta `canAdministerUnit(User $user, int $unitId): bool` untuk menggantikan pemakaian `isDriveAdmin()` pada seluruh aksi administratif per kantor.
   - `[USULAN STAGE 3B]` Di UI (`DrivePage` & modal manajemen), memfilter opsi unit/lokasi pada Admin Kantor agar hanya menampilkan unit yang dikelolanya.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php)
   - [DriveUnit.php](file:///e:/bksda-superapp/backend/app/Models/DriveUnit.php)
   - [page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx)
   - [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx)
6. **Database migration**:
   - `[USULAN STAGE 3B]` Menambah migrasi non-destruktif (misal memperluas nilai `role` yang diizinkan atau indeks pada `drive_unit_members` untuk peran `office_admin` / `resort_manager` plus opsional `location_id` nullable terindeks bila delegasi Manager Resort ditempel di tabel yang sama agar tidak membuat tabel baru yang tidak perlu).
7. **Existing account migration strategy**:
   - Akun pemilik peran Super Admin global (`users.role = 'super_admin'` / admin utama) tetap menjadi Super Admin tunggal.
   - Akun existing dengan `module_roles['drive'] = 'admin'` pada level unit/balai/seksi diaudit melalui dry-run script sebelum migrasi: jika pegawai terikat pada salah satu kantor (Balai/SKW 1/SKW 2/SKW 3) dan bukan Super Admin organisasi, petakan menjadi `office_admin` untuk unit kantornya; yang hanya mengelola resort dipetakan menjadi `resort_manager`.
8. **Data migration strategy**:
   - Backfill `drive_unit_members` untuk memastikan setiap unit memiliki `office_admin` yang sah berdasarkan daftar akun admin unit hasil approval pemilik sistem, tanpa mengubah `user_id` pemilik folder/file existing secara sembarangan.
9. **Backward compatibility**:
   - `unitRole()` tetap mendukung nilai legacy `'manager'` selama masa transisi dengan memetakannya melalui helper kemampuan terpusat agar UI/test lama yang belum ter-update tidak mendadak putus, sambil menghentikan bypass lintas kantor.
10. **Rollback strategy**:
    - Fitur baru diaktifkan di balik toggle/migration reversible; migrasi database disertai method `down()` untuk mengembalikan constraint enum/kolom, dan backup tabel `drive_unit_members` + `users.module_roles` diambil sebelum backfill Stage 3B.
11. **Security impact**:
    - Menutup celah eskalasi horizontal antar 4 kantor ketika akun diberi `admin` di modul Drive, sekaligus menjaga agar Admin Kantor tetap bisa melayani unitnya sendiri tanpa perlu hak Super Admin global.
12. **Cross-module impact**:
    - Berinteraksi langsung dengan IAM (`User::module_roles`, `EmployeeAccessController`), Kepegawaian (`Employee` placement/mutasi), Master Lokasi (`Location` parent-child), dan DeReporting (`FormBuilderController::shareResponseFolder()`).
13. **Regression test plan**:
    - Mengubah AS-IS `GAP-01` menjadi suite TO-BE di `DriveAccess` + `DriveController` + `FormBuilderController`: verifikasi `SUPADM` lintas 4 unit `200`, `ADM-BALAI/SKW1/SKW2/SKW3` `200` pada unit sendiri & `403` pada 3 unit lain serta resort unit lain, plus gagal eskalasi IAM/SuperAdmin (`403`).
14. **Implementation priority**: **P0 — Critical** (fondasi seluruh isolasi multi-kantor).

---

### Area 2 — Global Admin Drive fallback

1. **Existing behavior**:
   - `DriveAccess::isDriveAdmin()` (`backend/app/Support/Security/DriveAccess.php:146-148`) mengembalikan `true` ketika `$moduleRoles` pada user dengan role `admin` bernilai kosong (`[]` atau `null`).
   - `frontend/src/app/drive/page.tsx:160,163` mengulangi logika yang sama persis (`Object.keys(modRoles).length === 0` → `return true`, fallback akhir → `return true`).
2. **Target behavior**:
   - `empty($moduleRoles)` (atau `module_roles` non-array / kunci `'drive'` tidak ada / bukan hak eksplisit) **wajib fail-closed (`false`)** baik di backend maupun frontend. Hanya Super Admin eksplisit atau capability eksplisit yang sah yang boleh memperoleh hak admin global.
3. **Root cause**:
   - Asumsi warisan (legacy) sebelum adanya granularitas `module_roles` bahwa akun `users.role = 'admin'` tanpa `module_roles` berarti "Admin Semua Modul termasuk Drive".
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menghapus cabang `if (empty($moduleRoles)) return true;` di `DriveAccess.php:146-148` dan menggantinya dengan pengecekan eksplisit `superadmin` atau role Drive eksplisit sesuai kapabilitas.
   - `[USULAN STAGE 3B]` Menghapus `return true` pada `Object.keys(modRoles).length === 0` (`page.tsx:160`) dan fallback akhir (`page.tsx:163`) menjadi `false`, serta menyinkronkan flag kemampuan dari payload backend (`me` / capabilities endpoint) daripada menebak dari `module_roles` di klien.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [User.php](file:///e:/bksda-superapp/backend/app/Models/User.php)
   - [page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx)
6. **Database migration**:
   - Tidak memerlukan perubahan skema database; cukup audit/backfill JSON `users.module_roles` bagi akun admin legacy yang sah.
7. **Existing account migration strategy**:
   - Sebelum menonaktifkan fallback, jalankan script inventarisasi seluruh `users` dengan `role = 'admin'` dan `module_roles IS NULL OR module_roles = '[]'`: akun yang memang membutuhkan Drive diberi nilai eksplisit (`office_admin` sesuai penempatannya), sedangkan akun admin modul non-Drive (misal BMN/Cuti) dibiarkan tanpa kunci `'drive'` sehingga otomatis tercabut dari admin Drive.
8. **Data migration strategy**:
   - Tidak ada migrasi tabel file/folder; hanya pemutakhiran eksplisit `users.module_roles` yang dicatat ke `AuditLog`.
9. **Backward compatibility**:
   - Berdampak sengaja (breaking security fix) terhadap akun `role='admin'` dengan `module_roles=[]`: perilaku sebelumnya memang rentan (false allow). Dokumentasikan pada catatan rilis Stage 3B agar setiap admin legacy memiliki `module_roles` eksplisit.
10. **Rollback strategy**:
    - Backup snapshot kolom `users.role, users.module_roles` ke JSON/tabel arsip sebelum backfill; rollback kode pada 2 titik (`DriveAccess.php` dan `page.tsx`) bersifat sangat lokal jika terjadi masalah sementara audit akun diselesaikan.
11. **Security impact**:
    - Mengeliminasi **privilege escalation kritikal** di mana admin modul non-Drive (mis. admin BMN/Persuratan tanpa akses Drive) dapat menjadi Admin Drive global hanya karena `module_roles=[]`.
12. **Cross-module impact**:
    - Menyentuh modul IAM (`EmployeeAccessController` / manajemen `User::module_roles`) untuk memastikan form pemberian akses selalu menuliskan key modul secara eksplisit dan tidak mengosongkan `module_roles` ke `[]` saat role `admin` dipilih.
13. **Regression test plan**:
    - Test `Role::admin` + `module_roles = []` → `403` pada seluruh aksi admin & cross-unit; test frontend state `isDriveAdmin` → `false` untuk user `module_roles = {}`.
14. **Implementation priority**: **P0 — Critical** (perbaikan paling cepat dan paling berdampak tinggi).

---

### Area 3 — Privasi Drive Saya

1. **Existing behavior**:
   - Folder/file personal (`unit_id IS NULL` & `location_id IS NULL`) secara desain milik pribadi pegawai, namun karena adanya `isDriveAdmin()` pada `checkFolderAccess()` (`DriveAccess.php:241`), `checkFileAccess()` (`DriveAccess.php:348`), dan jalur upload/download/delete/share di `DriveController` (`833, 1013, 1366, 1372, ...`) + fallback `empty($moduleRoles)`, akun berstatus Admin Global atau admin non-Drive berpotensi membaca/mengubah item personal di luar handover yang sah.
2. **Target behavior**:
   - `Drive Saya` (`unit_id IS NULL` milik pegawai **aktif**) bersifat **privat mutlak** terhadap Admin Kantor maupun Manager Resort, dan tidak boleh diakses secara diam-diam oleh Admin lain kecuali:
     a) Pemilik men-share secara eksplisit (`drive_shares`), atau
     b) Pegawai sudah nonaktif / memasuki mekanisme `handover-personal` resmi oleh Admin Kantor berwenang / Super Admin (yang tercatat di `AuditLog`).
   - Super Admin pun sedapat mungkin dibatasi pada jalur handover/investigasi ber-audit atau kebijakan read-only terkontrol, bukan akses harian tanpa jejak.
3. **Root cause**:
   - Pengecekan akses di `DriveAccess.php` mencampur otoritas folder organisasi dan folder personal ke satu jalur `isDriveAdmin()` tanpa membedakan apakah sumber daya berstatus `personal` (`unit_id === null`) milik user aktif atau aset organisasi.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Memisahkan evaluasi `checkFolderAccess()` dan `checkFileAccess()` secara tegas antara `unit_id !== null` (organisasi) dan `unit_id === null` (personal): pada aset personal user aktif, admin unit/kantor **tidak mendapat bypass otomatis**; akses non-pemilik hanya diizinkan lewat explicit share atau handover pasca-nonaktif.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
6. **Database migration**:
   - Tidak wajib menambah tabel baru jika memakai status `owner.is_active` + penanda `archived_at` / handover pada audit/tabel folder; bila diperlukan metadata status pengambilalihan arsip personal (`handed_over_at`, `handed_over_to_user_id`), tambah kolom nullable pada migrasi Stage 3B.
7. **Existing account migration strategy**:
   - Tidak ada perubahan akun; setiap pengguna tetap mempertahankan kepemilikan (`user_id`) item `Drive Saya` miliknya.
8. **Data migration strategy**:
   - Mengaudit item personal existing milik akun yang sudah nonaktif agar siap masuk antrean handover kantor terkait tanpa mengubah item personal milik pegawai aktif.
9. **Backward compatibility**:
   - Jika ada skrip/admin yang sebelumnya mengandalkan akses langsung ke folder `Drive Saya` pegawai aktif tanpa share/handover, perilaku itu sengaja diblokir (`403`) sesuai kebijakan privasi Master Plan.
10. **Rollback strategy**:
    - Logika pemisahan personal-vs-organisasi terenkapsulasi di `DriveAccess::checkFolderAccess` / `checkFileAccess`, sehingga rollback kebijakan cukup pada satu method terpusat tanpa menyentuh tabel data file.
11. **Security impact**:
    - Mencegah kebocoran dokumen pribadi pegawai aktif oleh admin kantor atau admin modul lain; menjaga asas least privilege dan privasi.
12. **Cross-module impact**:
    - Sangat terkait dengan **Area 10 (AutoArchive)**: karena dokumen dinas (Cuti, Surat Tugas) tidak boleh lagi dibuang ke ruang `Drive Saya` personal (`unit_id=NULL`), pemisahan privasi `Drive Saya` menjadi aman tanpa menyembunyikan dokumen dinas dari kantor.
13. **Regression test plan**:
    - `ADM-BALAI`, `ADM-SKW1`, `MGR-RES1` mengakses file personal pegawai aktif milik kantornya maupun kantor lain via `list/show/download/upload/delete/share` → wajib HTTP `403`.
14. **Implementation priority**: **P0 — Critical**.

---

### Area 4 — Capability-based authorization

1. **Existing behavior**:
   - Ditemukan **20 titik `isDriveAdmin()`** (`DriveAccess.php`: 4 titik di baris `136, 157, 241, 348`; `DriveController.php`: 11 titik di baris `833, 1013, 1366, 1372, 1465, 1473, 1482, 1571, 1638, 1698, 1830`; `DriveShareController.php`: 4 titik di baris `54, 57, 206, 210`; `FormBuilderController.php`: 1 titik di baris `918`) plus **duplikasi di FE** (`page.tsx:150-164`).
   - Route `/api/drive/*` (`backend/routes/api.php:100-127`) hanya dilindungi `auth:sanctum` dan `throttle`, belum memakai `module.access:drive` (berbeda dengan DeReporting yang memakai `module.access:dereporting` di `DeReporting/Routes/api.php:34`).
2. **Target behavior**:
   - Keputusan otorisasi tidak lagi bertanya *"apakah user ini admin biner?"*, melainkan *"apakah user ini punya capability X terhadap target resource Y (dengan unit/lokasi/owner Z)?"* — misalnya: `viewFolder`, `writeFolder`, `manageUnitMembers`, `manageOfficeAdmins`, `assignResortManager`, `manageQuota`, `sharePublic`, `handoverPersonal`, `manageGlobalSettings`.
   - Endpoint `/api/drive/*` wajib dilindungi pemeriksaan akses modul (`module.access:drive` atau kebijakan akses pegawai aktif terpusat — dengan memperhatikan endpoint public share `/api/drive/s/{token}` tetap terpisah di luar middleware autentikasi).
3. **Root cause**:
   - Pertumbuhan fitur Drive secara inkremental yang terus menambah pemanggilan `DriveAccess::isDriveAdmin($user)` di controller dan view, sehingga aturan privasi, scope kantor, dan hak modul tidak terikat pada satu kontrak capability.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Mengganti pemakaian langsung `isDriveAdmin()` di 16 titik controller (`DriveController`, `DriveShareController`, `FormBuilderController`) dengan method semantik terpusat di `DriveAccess` (misal `authorizeUnitAction($user, $action, $unitId, $locationId = null)` dan `canSharePublicly($user, $folder, $file)`).
   - `[USULAN STAGE 3B]` Memasang middleware akses modul pada group `/api/drive/*` terautentikasi di `routes/api.php` (memastikan pengecualian hanya untuk public share `/s/{token}` yang memang anonim, serta memverifikasi pegawai lintas modul seperti Cuti/ST/DeReporting jika mengakses Drive lewat endpoint API langsung).
   - `[USULAN STAGE 3B]` Mengekspos ringkasan `capabilities` hasil komputasi backend agar `frontend/src/app/drive/page.tsx` dan `DriveFileList.tsx` (`75, 150, 329`) merender tombol sesuai izin riil backend tanpa menebak ulang logika otorisasi di klien.
5. **Affected files**:
   - [api.php](file:///e:/bksda-superapp/backend/routes/api.php)
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php)
   - [page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx)
   - [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx)
6. **Database migration**:
   - Tidak wajib menambah tabel permission baru (sesuai `/ponytail`, gunakan pemetaan konstan/tabel di `DriveAccess` berbasis role existing + `drive_unit_members` agar ringan, deterministik, dan zero bloat).
7. **Existing account migration strategy**:
   - Verifikasi seluruh pengguna aktif memiliki entri akses modul `drive` yang sesuai (atau pastikan user role `'user'` default memang diizinkan oleh `module.access:drive` untuk `Drive Saya` sebelum middleware dipasang ke route group).
8. **Data migration strategy**:
   - Tidak ada migrasi data file.
9. **Backward compatibility**:
   - API response `/api/drive/*` mempertahankan struktur existing, hanya menambah field opsional `capabilities` untuk UI dan memperketat HTTP `403` pada rute yang sebelumnya bocor karena tanpa `module.access:drive` atau bypass admin biner.
10. **Rollback strategy**:
    - Wrapper deprecated sementara pada helper internal di `DriveAccess` jika diperlukan sebelum penghapusan total `isDriveAdmin()`, dan penghapusan middleware `module.access:drive` dapat dilakukan pada 1 baris route jika ada modul internal terautentikasi yang terdampak tak terduga (lalu ditutup lagi setelah fix caller).
11. **Security impact**:
    - Menjamin konsistensi otorisasi pada ke-20 titik kode backend + frontend sehingga tidak ada endpoint controller yang tertinggal memakai bypass lama.
12. **Cross-module impact**:
    - Pastikan modul DeReporting (`shareResponseFolder()`), Persuratan, Cuti, dan BMN yang berinteraksi dengan Drive tidak memanggil controller Drive secara salah konteks; gunakan service backend terotorisasi atau permission capability yang cocok.
13. **Regression test plan**:
    - Uji matriks 47 akun × setiap capability pada ke-20 titik pemanggilan (folder CRUD, upload/download/forceDelete, unit member assign, quota update, transfer ownership, handover personal, public share, DeReporting shareResponseFolder), plus uji user nonaktif/tanpa akses modul `drive` ke `/api/drive/*` → `403`.
14. **Implementation priority**: **P0 — Critical**.

---

### Area 5 — Manager Resort

1. **Existing behavior**:
   - Pada topology aktual: 14 resort memiliki `is_restricted = true` (terisolasi `403` lintas resort meski satu unit SKW), sedangkan 8 ruangan Balai (`Sub Bagian TU`, `PEH`, `Polhut`, `PPNS`, `Perencanaan`, `Keuangan`, `BMN`, `Kepegawaian`) memiliki `is_restricted = false` sehingga terbuka untuk sesama anggota unit Balai (`200`).
   - Manager Resort saat ini ditugaskan secara opsional, namun batas antara kewenangan Manager Resort (lingkup resort/lokasi tempatnya ditugaskan) vs Admin Kantor (lingkup 1 unit/kantor penuh) vs Manager Balai untuk ruangan kerja belum ditegaskan sebagai capability terstruktur.
2. **Target behavior**:
   - **Manager Resort** berstatus delegasi opsional dari Super Admin atau Admin Kantor unit induknya, hanya berwenang mengelola konten, subfolder, dan pembagian akses di dalam **folder lokasi/resort yang didelegasikan padanya** (dalam unit kantornya).
   - Manager Resort tidak boleh mengelola resort lain, tidak boleh mengelola folder induk kantor, tidak boleh mengangkat Admin Kantor, dan tidak boleh melakukan handover akun pegawai di luar cakupan resort/tanpa kewenangan Admin Kantor.
   - 8 ruangan Balai (`is_restricted = false`) tetap terisolasi dari 3 SKW (`403`), dan aturan keterbukaan intra-Balai vs pembatasan ruangan sensitif (`Keuangan`, `Kepegawaian`) diputuskan eksplisit lewat kebijakan `is_restricted` & permission folder.
3. **Root cause**:
   - `drive_unit_members` mengikat membership ke `unit_id` dan tidak menyimpan ikatan spesifik `location_id` untuk pendelegasian tingkat resort; kontrol resort saat ini bertumpu pada `Employee->location_id` yang cocok dengan `DriveFolder->location_id` plus `is_restricted = true`.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menambahkan evaluasi eksplisit manager lokasi (`isLocationManager(User $user, DriveFolder $folder)`) di `DriveAccess.php` yang memverifikasi penugasan aktif pada resort terkait dan kecocokan unit induknya (`Location::effectiveDriveUnitId()` / `DriveUnit.slug`).
   - `[USULAN STAGE 3B]` Membatasi `assign-manager` / delegasi resort agar Admin Kantor hanya dapat menunjuk pegawai aktif dari kantor/unit yang sama dan hanya untuk lokasi di bawah kantornya (validasi di backend + AuditLog).
   - `[USULAN STAGE 3B]` Mengonfirmasi bersama pemilik sistem apakah 8 ruangan Balai memang diinginkan tetap `is_restricted = false` untuk kolaborasi intra-Balai atau sebagian ruangan (seperti `Keuangan` / `Kepegawaian`) perlu dijadikan `is_restricted = true`.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [Location.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Location.php)
6. **Database migration**:
   - `[USULAN STAGE 3B]` Opsional kolom `location_id` (nullable, FK ke `bmn_locations`) pada `drive_unit_members` atau tabel/kolom delegasi folder resort jika delegasi Manager Resort perlu menunjuk user di luar penempatan lokasi fisiknya atau mendukung lebih dari satu resort di unit yang sama.
7. **Existing account migration strategy**:
   - Pegawai berposisi `MGR-RES*` yang selama ini diuji/didaftarkan diperiksa penempatannya pada `kpg_employees.location_id` dan dimapping sebagai Manager Resort pada lokasi tersebut oleh Admin Kantor / migrasi awal.
8. **Data migration strategy**:
   - Tidak memindahkan folder 14 resort atau 8 ruangan Balai; hanya memastikan setiap folder resort konsisten terikat pada `unit_id` kantor induk dan `location_id` resort yang benar.
9. **Backward compatibility**:
   - Mempertahankan isolasi ketat `is_restricted = true` pada 14 resort dan akses berbasis penempatan bagi anggota resort biasa.
10. **Rollback strategy**:
    - Kolom `location_id` opsional bersifat nullable dengan migrasi `down()` sederhana; aturan delegasi dapat dikembalikan ke cek penempatan tunggal bila perlu.
11. **Security impact**:
    - Mencegah Manager Resort melakukan eskalasi ke level Admin Kantor atau mengakses resort saudara di dalam satu SKW yang sama.
12. **Cross-module impact**:
    - Bergantung pada `Master Lokasi` (`Location.php:292-388`) untuk relasi hierarki resort → SKW/Balai dan `Kepegawaian` saat mutasi pegawai antar-resort.
13. **Regression test plan**:
    - Uji 14 resort × 3 SKW: `MGR-RES1` di Resort `1A` dapat mengelola subfolder `1A` (`200`), ditolak di Resort `1B` (`403`), ditolak mengelola folder unit SKW1 (`403`), ditolak melakukan handover pegawai keluar resort (`403`); sedangkan `ADM-SKW1` tetap dapat mengelola resort di bawah SKW1 (`200`) dan ditolak di SKW2/SKW3/Balai (`403`).
14. **Implementation priority**: **P1 — High**.

---

### Area 6 — Public sharing policy

1. **Existing behavior**:
   - `Stage3aPresignedUrlAndLifecycleTest` membuktikan bahwa ketika suatu folder diubah menjadi `is_restricted = true` secara langsung (`DB/model`), pemegang token public share yang sudah terbit **masih dapat mengakses** `GET /api/drive/s/{token}` dengan HTTP `200` (`GAP` teramati di `resolveActivePublicShare()`, `DriveShareController.php:313-348`).
   - Pembuatan/pencabutan public share juga memanggil `DriveAccess::isDriveAdmin()` pada `DriveShareController.php:54,57,206,210`.
2. **Target behavior**:
   - `resolveActivePublicShare()` wajib menolak (HTTP `403`/`404`/`410` fail-closed) jika folder/unit/lokasi terkait berubah menjadi `is_restricted = true`, `is_active = false`, atau terarsip/dihapus setelah link diterbitkan — bukan hanya mengecek kolom `drive_shares`.
   - Penerbitan dan pencabutan public share tunduk pada capability eksplisit: unit/folder terlarang tidak dapat di-public-share sembarang anggota, dan Admin Kantor hanya dapat mencabut/mengelola public share di dalam unitnya sendiri.
   - Public share pada folder organisasi yang mengandung data sensitif atau resort `is_restricted = true` diblokir oleh kebijakan (kecuali diizinkan eksplisit dengan batas kadaluarsa wajib).
3. **Root cause**:
   - `resolveActivePublicShare()` (`DriveShareController.php:313-348`) memvalidasi atribut milik `DriveShare` (`revoked_at`, `expires_at`, password, batas unduhan) dan status eksistensi file/folder, tetapi tidak memeriksa ulang atribut kebijakan dinamis pada folder induk/unit/lokasi target (`is_restricted`, lokasi nonaktif, kepemilikan pembuat share nonaktif).
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menambah pemeriksaan kebijakan target di dalam `resolveActivePublicShare()`: mengecek rantai ancestor folder (`is_restricted`, status aktif `DriveUnit`/`Location`), serta apakah pembuat share masih berwenang/aktif sesuai kebijakan kantor (atau link organisasi tetap sah hanya bila diterbitkan oleh pejabat berwenang unit selama folder tidak restricted).
   - `[USULAN STAGE 3B]` Memperketat endpoint pembuatan share di `DriveShareController` agar memblokir public share ke folder `is_restricted = true` dan mengaudit setiap akses publik, pembuatan, dan pencabutan token.
5. **Affected files**:
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
6. **Database migration**:
   - Opsional kolom kebijakan pada `drive_shares` atau `drive_units` (misal alasan pencabutan otomatis / batas maksimal masa berlaku `expires_at` publik) jika disepakati pada review Stage 3B.
7. **Existing account migration strategy**:
   - Audit seluruh `drive_shares` publik yang masih aktif sebelum Stage 3B go-live; link yang menunjuk folder `is_restricted = true` atau lokasi nonaktif otomatis dinonaktifkan oleh resolver dan opsional ditandai `revoked_at`.
8. **Data migration strategy**:
   - Pembersihan/pencabutan ter-audit link public share yang melanggar kebijakan `is_restricted = true` atau milik akun nonaktif (bila kebijakan menetapkan share pribadi nonaktif harus berhenti).
9. **Backward compatibility**:
   - Link publik yang sah pada folder non-restricted dan aktif tetap berfungsi normal (`200`); hanya link yang melanggar restriksi/status nonaktif yang berhenti bekerja (fail-closed).
10. **Rollback strategy**:
    - Pemeriksaan restriksi pada `resolveActivePublicShare()` berada dalam 1 fungsi tunggal sehingga sangat mudah disesuaikan bila ada pengecualian kebijakan per folder.
11. **Security impact**:
    - Menutup kebocoran berkelanjutan apabila sebuah folder di-set `is_restricted = true` (atau unit/lokasi dinonaktifkan) setelah sebelumnya pernah dibuka sebagai public link.
12. **Cross-module impact**:
    - Berdampak pada modul DeReporting (`shareResponseFolder()` yang menerbitkan share folder respons formulir) dan Master Lokasi (`Location` nonaktif).
13. **Regression test plan**:
    - Buat public share pada folder non-restricted (`201`) → `GET /api/drive/s/{token}` (`200`) → ubah folder / parent menjadi `is_restricted = true` atau nonaktifkan lokasi → `GET /api/drive/s/{token}` dan endpoint download publik wajib menolak (`403`/`404`) + tercatat di audit log; verifikasi `ADM-SKW1` bisa mencabut share SKW1 dan `403` mencabut share SKW2.
14. **Implementation priority**: **P0 — Critical**.

---

### Area 7 — Lokasi nonaktif

1. **Existing behavior**:
   - Sinkronisasi `Location` (`backend/app/Models/Location.php:292-388`, `LocationController.php:270-335`) membuat dan menyelaraskan folder organisasi dengan lokasi aktif. Penonaktifan lokasi dan dampak turunannya terhadap upload baru, pembuatan share baru, akses anggota ter-assign, dan visibilitas arsip unit belum dikunci sebagai mode beku/read-only terpadu.
2. **Target behavior**:
   - Ketika `Location` (resort, ruangan Balai, atau kantor SKW) ditandai nonaktif (`is_active = false`):
     - Folder dan arsip di Drive **tidak dihapus permanen** (preservasi arsip negara/organisasi).
     - Folder lokasi nonaktif otomatis masuk status **read-only / frozen** untuk anggota non-admin: upload baru, pembuatan folder baru, rename/delete, dan pembuatan public share baru **ditolak (`403`/`422`)**.
     - Anggota yang masih menunjuk ke lokasi nonaktif tidak mendapat hak tulis; akses baca hanya tersedia bagi Admin Kantor induk (untuk lingkup unitnya) dan Super Admin untuk keperluan audit/evakuasi arsip.
3. **Root cause**:
   - Kebijakan sinkronisasi Master Lokasi → Drive sebelumnya berfokus pada provisioning/pembuatan folder saat lokasi dibuat atau diubah namanya, belum mendefinisikan status beku terpadu saat `is_active = false`.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menambahkan pengecekan status `location?->is_active` dan `unit?->is_active` di `DriveAccess.php` sebagai gate tulis/share/upload terpusat dan memblokir public share aktif jika lokasi berstatus nonaktif.
   - `[USULAN STAGE 3B]` Di observer/handler `Location.php` / `LocationController.php`, saat `is_active` berubah menjadi `false`, cabut delegasi manajer lokasi yang sifatnya sementara / bekukan share publik terkait dan catat event ke `AuditLog`.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - [Location.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Location.php)
   - [LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php)
6. **Database migration**:
   - Opsional kolom status sinkronisasi / `is_archived` pada `drive_folders` jika ingin menghindari join berulang ke `bmn_locations`, atau cukup menggunakan relasi `folder->location?->is_active` yang di-eager-load (lebih sederhana & single-source-of-truth sesuai `/ponytail`).
7. **Existing account migration strategy**:
   - Pegawai yang masih ber-penempatan di lokasi nonaktif wajib segera dimutasi oleh Kepegawaian atau dibekukan akses tulisnya di Drive.
8. **Data migration strategy**:
   - Periksa seluruh `drive_folders` yang merujuk `bmn_locations` dengan `is_active = false` dan cabut public share aktif yang menunjuk ke sana.
9. **Backward compatibility**:
   - File historis dan struktur folder tetap utuh dan dapat dibaca/dievakuasi Admin Kantor/Super Admin; tidak ada kehilangan data.
10. **Rollback strategy**:
    - Mengaktifkan kembali `Location::is_active = true` secara otomatis membuka kembali folder tersebut (kecuali public share yang terlanjur dicabut demi keamanan harus dibuat ulang secara sadar).
11. **Security impact**:
    - Mencegah lokasi yang sudah ditutup/dibubarkan menjadi "shadow bucket" tanpa pengawasan untuk mengunggah file atau menyimpan public link.
12. **Cross-module impact**:
    - Terhubung dengan `Master Lokasi` (`Location.php`), `Kepegawaian` (validasi agar pegawai tidak dipindah ke lokasi nonaktif), dan `AutoArchive` (penempatan dokumen bila lokasi tujuan sudah nonaktif harus fallback ke unit kantor induk, bukan gagal silent).
13. **Regression test plan**:
    - Nonaktifkan 1 resort SKW1 → user resort coba upload/mkdir/share (`403`), akses public share yang sudah ada (`403`/`404`), `ADM-SKW1` tetap bisa list/read arsip resort (`200`), `ADM-SKW2` ditolak (`403`).
14. **Implementation priority**: **P1 — High**.

---

### Area 8 — Admin lifecycle

1. **Existing behavior**:
   - Pengelolaan lifecycle pegawai dan IAM terjadi lewat `EmployeeController` (`467-617, 802-884`), `EmployeeAccessController` (`119-125`), dan `ApplyEmployeeLifecycleCommand` (`27-88`), serta memanggil `DriveAccess::revokeInactiveUserAccess()` dan `syncEmployeePlacement()`.
   - Pada AS-IS, `revokeInactiveUserAccess()` gagal pada environment SQLite partial-table (`no such table: drive_unit_members` — teramati di `SuratTugasSecurityPentestTest`), dan siklus khusus untuk **penggantian/demosi/mutasi Admin Kantor & Manager Resort** (termasuk penolakan demosi Admin Kantor terakhir tanpa pengganti, atau mutasi Admin Kantor ke kantor lain tanpa mencabut peran admin di kantor lama) belum dijamin terpusat.
2. **Target behavior**:
   - Setiap mutasi penempatan, perubahan jabatan, demosi modul `drive`, atau penonaktifan Admin Kantor / Manager Resort secara atomik:
     1) Mencabut peran administratif dan token/akses unit kantor asal (`drive_unit_members`) serta mengembalikan kepemilikan folder organisasi (`drive_folders.user_id`) jika diperlukan ke `DriveAccess::systemOwnerId()`/pengganti tanpa membiarkan privilege lama terbawa ke kantor baru.
     2) Menolak/memperingatkan jika sebuah unit kehilangan satu-satunya Admin Kantor tanpa pengganti atau mekanisme eskalasi Super Admin, sambil menjamin Super Admin selalu bisa mengambil alih dan menunjuk pengganti baru.
     3) Membersihkan keanggotaan resort saat user pindah resort/kantor (`syncEmployeePlacement`).
     4) Aman pada lingkungan migrasi parsial (`Schema::hasTable` guard).
3. **Root cause**:
   - Perubahan `users.module_roles` di `EmployeeAccessController` dan mutasi lokasi di `EmployeeController` / `ApplyEmployeeLifecycleCommand` berjalan di modul IAM/Kepegawaian dengan hook parsial ke `DriveAccess`, tanpa kontrak atomik lengkap untuk pencabutan admin unit lama, mutasi lintas kantor, dan guard skema DB.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menambah helper terpusat `DriveAccess::reconcileUserDriveRoleChange(User $user, ?int $oldUnitId, ?int $newUnitId, ?string $reason)` yang dipanggil pada mutasi penempatan, perubahan IAM `module_roles`, dan lifecycle penonaktifan/reaktivasi.
   - `[USULAN STAGE 3B]` Memastikan `revokeInactiveUserAccess()` memeriksa `Schema::hasTable('drive_unit_members')` (dan tabel Drive terkait) sebelum kueri agar tidak memicu crash pada modul non-Drive yang menjalankan migration parsial.
   - `[USULAN STAGE 3B]` Saat Admin Kantor dimutasi ke kantor lain (`SKW 1` → `SKW 2`), otomatis mencabut peran `office_admin` pada `SKW 1` (dan delegasi resort terkait) serta membatalkan seluruh token Sanctum atau memaksa penyegaran privilege bila kebijakan IAM menghendaki, dan mencatat event di `AuditLog`.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)
   - [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php)
   - [ApplyEmployeeLifecycleCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/ApplyEmployeeLifecycleCommand.php)
6. **Database migration**:
   - Tidak perlu tabel baru; memanfaatkan transaksi DB saat mutasi `users`, `kpg_employees`, dan `drive_unit_members`.
7. **Existing account migration strategy**:
   - Rekonsiliasi sekali jalan antara `kpg_employees` (pegawai nonaktif/mutasi historis) dan `drive_unit_members` untuk memastikan tidak ada user nonaktif atau user yang sudah pindah kantor masih tercatat aktif sebagai `manager`/`office_admin` di unit lama.
8. **Data migration strategy**:
   - Mengalihkan `drive_folders.user_id` folder organisasi yang masih menunjuk user nonaktif/lama ke `DriveAccess::systemOwnerId()` atau admin unit aktif agar integritas kepemilikan tetap konsisten.
9. **Backward compatibility**:
   - `syncEmployeePlacement()` dan `revokeInactiveUserAccess()` tetap mempertahankan signature yang ada; penambahan guard `Schema::hasTable` justru memperbaiki kompatibilitas unit test yang sudah patah.
10. **Rollback strategy**:
    - Logika pembersihan unit terisolasi di helper `DriveAccess` + audit trail lengkap; jika perlu penyesuaian aturan mutasi admin (misal grace period), cukup ubah di service tersebut.
11. **Security impact**:
    - Menutup celah klasik *"stale admin privilege after transfer/demotion"* di mana bekas Admin Kantor yang sudah pindah ke unit lain atau diturunkan menjadi user biasa masih memegang akses administratif di kantor lama.
12. **Cross-module impact**:
    - Memperbaiki langsung bug `SuratTugasSecurityPentestTest` (`no such table: drive_unit_members`) serta mengamankan sinkronisasi IAM (`EmployeeAccessController`) dan scheduler (`ApplyEmployeeLifecycleCommand`).
13. **Regression test plan**:
    - Skenario pergantian admin penuh: `ADM-SKW1` memicu akses SKW1 (`200`) → `ADM-SKW1` dimutasi ke SKW2 atau didemosi → akses admin SKW1 wajib `403`, token lama tercabut/terbatas, Super Admin menunjuk `ADM-SKW1-NEW` (`200`), admin baru mengelola SKW1 (`200`) dan tetap `403` ke SKW2/3/Balai; + pastikan `SuratTugasSecurityPentestTest` kembali PASS.
14. **Implementation priority**: **P0 — Critical**.

---

### Area 9 — Scoped handover

1. **Existing behavior**:
   - Endpoint `transfer-ownership` dan `handover-personal` di `DriveController` (`1465, 1473, 1482, 1571`) serta `AuditLogMiddleware` (`234, 237, 240`) memakai `DriveAccess::isDriveAdmin()` global untuk memeriksa hak serah terima.
   - Akibatnya pada AS-IS, otorisasi handover bersifat biner (semua admin global atau ditolak sama sekali untuk Admin Kantor yang tidak memiliki `isDriveAdmin=true`), serta belum memverifikasi bahwa target pegawai asal (`source`) benar-benar berada pada unit kantor yang dikelola Admin Kantor tersebut dan/atau berstatus nonaktif.
2. **Target behavior**:
   - **Admin Kantor** hanya dapat menjalankan `handover-personal` / `transfer-ownership` untuk pegawai **nonaktif (atau dalam proses mutasi/pensiun resmi)** yang berada **di unit/kantor yang dikelolanya**, ke folder arsip unit kantornya atau ke penerus yang aktif di unit tersebut.
   - Admin Kantor dilarang (`403`) melakukan handover atas akun di kantor lain, atau memaksa handover atas akun pegawai aktif di luar ketentuan handover resmi.
   - **Super Admin** dapat melakukan handover lintas kantor apabila diperlukan secara organisasional.
   - Setiap handover wajib mencatat `source_user_id`, `target_user_id`, `target_unit_id`, jumlah file/folder, serta memutakhirkan rekonsiliasi kuota kedua pihak secara atomik dalam transaksi DB.
3. **Root cause**:
   - Controller handover tidak melakukan validasi pasangan `(actor.managed_units, source.employee_unit, target_destination_unit, source.is_inactive)`.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Membuat guard `DriveAccess::canHandoverUser(User $actor, User $sourceUser, ?DriveUnit $targetUnit): bool` yang memvalidasi status nonaktif `sourceUser` (atau status mutasi keluar sesuai aturan), kecocokan unit kantor `actor` vs `sourceUser` (kecuali Super Admin), dan integritas unit tujuan.
   - `[USULAN STAGE 3B]` Memastikan perubahan kepemilikan memindahkan file organisasi/handover dengan menjaga kuota personal sumber & tujuan tetap konsisten (`reconcileQuotas` nol selisih) dan mengembalikan HTTP `200`/`403` deterministik.
5. **Affected files**:
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php)
6. **Database migration**:
   - Opsional kolom audit handover pada tabel arsip / `AuditLog` (tabel existing sudah memiliki kolom `AuditLog` memadai).
7. **Existing account migration strategy**:
   - Tidak ada migrasi akun khusus; hanya verifikasi unit induk pegawai nonaktif agar pemetaan `sourceUser -> unit_id` tidak bernilai null saat pegawai nonaktif masih terikat pada lokasi/kantor terakhirnya.
8. **Data migration strategy**:
   - Memastikan file/folder milik akun yang sebelumnya di-handover atau yatim sebelum Stage 3B sudah dihitung dalam kuota unit/pemilik baru.
9. **Backward compatibility**:
   - Signature request endpoint `transfer-ownership` & `handover-personal` dipertahankan agar frontend yang memanggil tetap kompatibel, hanya memperketat validasi scope unit & audit.
10. **Rollback strategy**:
    - Handover dijalankan dalam `DB::transaction` dengan log sebelum/sesudah sehingga jejak transfer dapat diaudit dan helper otorisasi di `DriveAccess` mudah disesuaikan bila ada aturan transisi antar-kantor.
11. **Security impact**:
    - Menjamin tidak ada Admin Kantor yang bisa "mencuri" arsip personal pegawai kantor lain maupun pegawai aktif di kantornya sendiri, sambil tetap menyediakan prosedur resmi serah terima aset pegawai pensiun/resign di kantor masing-masing.
12. **Cross-module impact**:
    - Terkait erat dengan `Kepegawaian` (`Employee.is_active`, `EmployeeController` mutasi/pensiun) dan `AutoArchive` (karena arsip dinas seharusnya sudah di folder organisasi unit sejak awal, sehingga yang tersisa di handover adalah arsip kerja personal).
13. **Regression test plan**:
    - Nonaktifkan pegawai di `SKW 1`: `ADM-SKW1` menjalankan `handover-personal` → `200` + kuota ter-rekonsiliasi + audit log lengkap; `ADM-SKW2` & `ADM-BALAI` & `MGR-RES1` menjalankan handover akun tersebut → `403`; `ADM-SKW1` coba handover pegawai **aktif** di `SKW 1` → `403`.
14. **Implementation priority**: **P0 — Critical**.

---

### Area 10 — AutoArchive organization ownership

1. **Existing behavior**:
   - `EmployeeLeaveRequest.php:153-162`, `AssignmentLetter.php:90-98`, dan `ArchiveOfficialDocument.php:156-235` menyimpan arsip Cuti dan Surat Tugas dengan `unit_id = NULL` dan `folder_id = NULL` (masuk ke `Drive Saya` personal pegawai dengan `user_id` pegawai). Akibatnya pada `Stage3aCrossModuleAndAutoArchiveTest`:
     - File mengonsumsi kuota personal pegawai.
     - Admin Kantor (`ADM-SKW1`) maupun Super Admin organisasi tidak melihatnya sebagai arsip unit (`403` oleh Admin Kantor).
     - Pegawai dapat melakukan `forceDelete` sepihak (`200`) terhadap arsip surat dinas yang telah diterbitkan.
   - `FormBuilderController.php:53-80` meng-hardcode seluruh folder `Formulir DeReporting` ke slug `balai-samarinda` (`unit_id = 1`) meskipun pembuat/pemilik formulir berasal dari `SKW 1`, dan `shareResponseFolder()` (`918`) memakai `DriveAccess::isDriveAdmin()` sehingga `ADM-BALAI` & `ADM-SKW1` ditolak `403` sementara global admin bypass `201`.
2. **Target behavior**:
   - Arsip resmi dinas (Cuti, Surat Tugas, Persuratan Resmi, dan Respons DeReporting) **dimiliki oleh organisasi/unit terkait** (`unit_id` sesuai kantor pegawai / pembuat form, bukan `NULL`), ditempatkan dalam folder terstruktur unit (`Arsip Cuti`, `Arsip Surat Tugas`, `Formulir DeReporting`), tidak mengonsumsi kuota pribadi pegawai (menggunakan kuota unit/organisasi atau exempt arsip dinas ter-audit), dan **terproteksi dari `forceDelete` / edit sepihak oleh pegawai biasa** (read-only bagi pegawai yang bersangkutan, dikelola hanya oleh pejabat/admin berwenang atau kebijakan retensi).
   - DeReporting menyelesaikan unit tujuan berdasarkan lokasi/unit kantor pemilik form/unit pengampu (dengan fallback ke unit resmi bila global), dan `shareResponseFolder()` memakai otorisasi capability kantor yang benar (`ADM-SKW1` bisa untuk form SKW1, ditolak `403` untuk form Balai).
3. **Root cause**:
   - AutoArchive di modul Cuti, Surat Tugas, dan Persuratan sebelumnya dibuat untuk "menaruh file di root Drive user" (`unit_id=null, folder_id=null`) agar user mudah melihatnya, sebelum model kepemilikan unit + folder organisasi lengkap dan sebelum perlindungan arsip dinas dari `forceDelete` ditegakkan.
   - `FormBuilderController` menanam slug statis `'balai-samarinda'` pada saat awal rilis DeReporting.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Menambahkan penanda/kebijakan pada `DriveFile` (misal kolom boolean eksplisit `is_locked_archive` atau pengecekan metadata `source_module` Cuti/ST/Persuratan/DeReporting) agar `DriveController::forceDelete()` (`493-536`), `trash()`, dan `rename/move` **menolak (`403`) penghapusan/perubahan sepihak oleh pegawai biasa** atas arsip resmi dinas.
   - `[USULAN STAGE 3B]` Mengubah resolver folder di `EmployeeLeaveRequest`, `AssignmentLetter`, dan `ArchiveOfficialDocument` agar meletakkan arsip pada folder organisasi di `unit_id` kantor pegawai (dengan tetap memberi akses baca kepada pegawai pemilik/penerima tugas melalui share/izin baca khusus, tanpa mencaplok kuota personal).
   - `[USULAN STAGE 3B]` Mengganti hardcode `'balai-samarinda'` di `FormBuilderController::resolveDriveFormFolder()` (`53-80`) dengan resolusi unit dari `DynamicForm` / pembuat formulir (`employee->location->effectiveDriveUnitId()`) dan menyamakan otorisasi `shareResponseFolder()` (`918`) dengan Admin Kantor dari unit pemilik formulir + Super Admin.
5. **Affected files**:
   - [EmployeeLeaveRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Models/EmployeeLeaveRequest.php)
   - [AssignmentLetter.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Models/AssignmentLetter.php)
   - [ArchiveOfficialDocument.php](file:///e:/bksda-superapp/backend/app/Jobs/ArchiveOfficialDocument.php)
   - [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php)
   - [DynamicForm.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Models/DynamicForm.php)
   - [DriveFile.php](file:///e:/bksda-superapp/backend/app/Models/DriveFile.php)
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
6. **Database migration**:
   - `[USULAN STAGE 3B]` Tambah kolom boolean ringan `is_locked_archive` (default `false`) pada `drive_files` untuk membedakan arsip dinas terkunci dari file upload biasa secara cepat dan eksplisit bersama kolom existing `source_module` / `source_id`.
7. **Existing account migration strategy**:
   - Karena pemakaian kuota pribadi dihitung dinamis dari `drive_files WHERE unit_id IS NULL` (`DriveController.php:1921-1924`), pemindahan arsip dinas historis ke `unit_id` organisasi otomatis membebaskan kuota personal pegawai.
8. **Data migration strategy**:
   - Script backfill opsional/terjadwal (dengan backup terlebih dahulu) memetakan arsip historis Cuti & Surat Tugas (`unit_id IS NULL`) ke folder organisasi `unit_id` kantor terakhir pegawai terkait serta menyetel `is_locked_archive = true`, sedangkan file pribadi pegawai (`upload manual`) tidak disentuh sama sekali.
9. **Backward compatibility**:
   - Pegawai tetap dapat melihat/mengunduh surat cuti/surat tugasnya sendiri melalui endpoint/tab akses arsip atau izin baca terkait; yang berubah hanyalah mereka tidak lagi bisa menghapus (`forceDelete`) catatan dinas milik negara dan admin kantornya dapat mengauditnya.
10. **Rollback strategy**:
    - Simpan mapping `(file_id, old_unit_id, old_folder_id)` dalam tabel/log migrasi sementara sehingga lokasi folder bisa dipulihkan jika dibutuhkan, dan kolom `is_locked_archive` mudah di-drop di `down()`.
11. **Security impact**:
    - Mencegah **penghilangan barang bukti / arsip surat resmi (`forceDelete`)** oleh pegawai serta mencegah kebocoran/pencampuran formulir DeReporting milik SKW 1 ke unit Balai.
12. **Cross-module impact**:
    - Menyentuh modul Kepegawaian (Cuti), Surat Tugas, Persuratan (`ArchiveOfficialDocument`), DeReporting (`FormBuilderController`), dan rekonsiliasi kuota Drive.
13. **Regression test plan**:
    - Generate AutoArchive Cuti & Surat Tugas untuk pegawai `SKW 1` → file tersimpan di folder organisasi `unit_id = SKW 1`, kuota personal pegawai tidak berkurang, `ADM-SKW1` bisa melihat/mengunduh (`200`), `ADM-SKW2` ditolak (`403`), pegawai pemilik surat mencoba `forceDelete` → ditolak (`403`), nonaktifkan pegawai → arsip dinas tetap utuh di SKW 1; buat formulir DeReporting oleh pegawai `SKW 1` → masuk folder unit `SKW 1` (bukan Balai), `ADM-SKW1` bisa `shareResponseFolder` (`200`/`201`), `ADM-BALAI` ditolak (`403`).
14. **Implementation priority**: **P1 — High**.

---

### Area 11 — Presigned URL mitigation

1. **Existing behavior**:
   - Terukur pada `Stage3aPresignedUrlAndLifecycleTest` + source code:
     - Upload init/part URL TTL: **120 menit (`7200s`)** (`DriveController.php:696,741,787`).
     - Internal download/preview GET URL TTL: **60 menit (`3600s`)** (`DriveController.php:1068`).
     - Public share GET URL TTL: **15 menit (`900s`)** (`DriveShareController.php:297`) dan ZIP bulk download TTL: **15 menit (`900s`)** (`DriveController.php:1125`).
   - Sesuai sifat kriptografi S3/RustFS presigned URL, URL yang **sudah terlanjur diterbitkan** tetap merespons HTTP `200 OK` langsung dari RustFS sampai TTL berakhir meskipun pada backend akses folder sudah diubah, public share sudah dicabut, pegawai dimutasi/dinonaktifkan, atau bahkan file di-soft-delete (`DriveController` baru menghapus objek fisik RustFS saat `forceDelete`).
2. **Target behavior**:
   - Memperpendek jendela paparan maksimum (**residual TTL window**):
     - Internal download/preview URL & Public share download URL diturunkan ke TTL sangat singkat yang realistis bagi browser/player (misal **2–5 menit (`120s–300s`)** yang dapat dikonfigurasi via env tanpa mengganggu streaming/download).
     - Upload init/part URL diturunkan ke TTL yang proporsional per part (misal **15–30 menit**) agar multipart tidak berlarut-larut, disertai cleanup berkala part kadaluarsa.
   - Menghindari caching presigned URL di frontend maupun HTTP cache headers (`Cache-Control: no-store, private` pada seluruh endpoint penerbit presigned URL API).
   - Mendokumentasikan secara jujur bahwa di dalam rentang TTL singkat tersebut (misal ≤120–300 detik), S3 presigned URL adalah token bearer kriptografis yang tidak bisa dicabut oleh server S3 tanpa mengganti key/proxy; mitigasi penghapusan akses jangka panjang berasal dari **pemendekan TTL + pemblokiran penerbitan URL baru di backend (`403`) + jadwal sweep object fisik setelah `forceDelete`**.
3. **Root cause**:
   - TTL default (+60 menit GET dan +120 menit PUT) terlalu longgar untuk dokumen internal/terbatas, dan endpoint JSON tidak seluruhnya memasang `Cache-Control: no-store`.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Mengekstrak konstanta/konfigurasi TTL di `config/filesystems.php` atau `config/drive.php` dengan nilai default aman (misal GET `180s` / 3 menit, Public `120s` / 2 menit, Upload Part `900s` / 15 menit) sambil mendukung override teruji.
   - `[USULAN STAGE 3B]` Memastikan response penerbit presigned URL di `DriveController` & `DriveShareController` selalu mengirimkan header `Cache-Control: no-store, no-cache, must-revalidate, private` dan tidak men-cache URL di state persisten frontend (`localStorage`/`sessionStorage`).
   - `[USULAN STAGE 3B]` Untuk file berklasifikasi tinggi atau saat pencabutan darurat bila suatu hari diperlukan, menyediakan opsi streaming ter-otorisasi lewat backend hanya jika diizinkan kebijakan performa (opsional, bukan pengganti langsung S3 multipart kecuali diputuskan khusus).
5. **Affected files**:
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - `backend/config/filesystems.php` (atau config Drive terkait)
   - [DriveFileList.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveFileList.tsx)
6. **Database migration**:
   - Tidak ada migrasi database.
7. **Existing account migration strategy**:
   - Tidak ada dampak ke akun existing.
8. **Data migration strategy**:
   - Tidak ada migrasi data S3; signature baru otomatis memakai TTL lebih pendek untuk setiap permintaan baru setelah deploy.
9. **Backward compatibility**:
   - Pemegang UI yang membuka tab file >3–5 menit sebelum mengklik "Download" atau "Preview" cukup meminta URL presigned segar saat aksi klik (atau frontend me-refresh presigned URL tepat saat klik, bukan prefetch di awal render daftar file). Periksa UI agar upload multi-part besar tetap menyelesaikan tiap part di bawah batas TTL part.
10. **Rollback strategy**:
    - Karena TTL akan dibaca dari `config`/env dengan default terstruktur, kenaikan sementara TTL (jika misalnya ada koneksi lambat di resort terpencil yang butuh >3 menit untuk download file besar) dapat disetel via konfigurasi tanpa ubah kode inti.
11. **Security impact**:
    - Memperkecil jendela residual akses setelah mutasi, pencabutan share, atau penonaktifan pegawai dari **60 menit** menjadi **≤ 2–3 menit** (reduksi risiko hingga ~95%), plus mencegah kebocoran URL lewat cache proxy/browser.
12. **Cross-module impact**:
    - Frontend preview/download (PDF/image viewer) harus meminta presigned URL on-demand saat dibuka agar tidak kedaluwarsa saat halaman diam di layar pengguna.
13. **Regression test plan**:
    - Uji TTL header/query `X-Amz-Expires` untuk internal GET, public GET, dan multipart PUT sesuai konfigurasi baru; uji bahwa setelah revoke/mutasi/nonaktif, permintaan URL baru langsung `403`, response JSON memiliki `Cache-Control: no-store`, dan setelah TTL lewat RustFS mengembalikan `400`/`403`.
14. **Implementation priority**: **P1 — High**.

---

### Area 12 — Audit coverage

1. **Existing behavior**:
   - `DriveController.php:1078-1092` baru menuliskan `AuditLog::create(...)` **hanya** apabila query `?download=1` disertakan. Pemanggilan `GET /api/drive/files/{id}/url` default (tanpa `?download=1`, yaitu mode preview/inline yang dipakai viewer UI untuk memperoleh URL presigned S3) **tidak mencatat `AuditLog`** sama sekali.
   - Public share download/view (`/api/drive/s/{token}`), pembuatan & pencabutan public share, penolakan otorisasi (`403`) di endpoint Drive, dan peristiwa pencabutan akses akibat lifecycle tidak konsisten tercatat sebagai event audit Drive yang terstruktur.
   - `DriveAccess::revokeInactiveUserAccess()` (`DriveAccess.php:470-477`) langsung mengkueri `drive_unit_members` tanpa `Schema::hasTable()`, menimbulkan error `SQLSTATE[HY000]: no such table: drive_unit_members` di `SuratTugasSecurityPentestTest`.
2. **Target behavior**:
   - **Setiap penerbitan URL unduh/preview** (`/api/drive/files/{id}/url`, baik `inline` maupun `?download=1`), akses file melalui public share, pembuatan/pencabutan share, transfer kepemilikan/handover, delegasi/pencabutan manajer/admin unit, perubahan status `is_restricted`/lokasi nonaktif, serta kegagalan otorisasi sensitif (`403`) wajib meninggalkan jejak audit terstruktur (`actor_id` / `anonymous_share_token_id`, `action`, `unit_id`, `file_id`/`folder_id`, `ip`, hasil/status, tanpa pernah membocorkan password, token mentah, atau signature S3 ke payload log).
   - `DriveAccess::revokeInactiveUserAccess()` aman di semua konfigurasi migrasi parsial.
3. **Root cause**:
   - Logging unduhan diletakkan di dalam cabang `if ($request->query('download') === '1')` di `DriveController::downloadUrl()`, bukan sebelum respon JSON dikembalikan untuk seluruh penerbitan link; selain itu `AuditLogMiddleware` berfokus pada endpoint mutasi (`POST`/`PUT`/`DELETE`) dan `revokeInactiveUserAccess()` tidak memakai guard tabel.
4. **Proposed changes**:
   - `[USULAN STAGE 3B]` Memindahkan pencatatan `AuditLog` pada `DriveController::downloadUrl()` agar terekam setiap kali otorisasi lulus dan URL presigned diterbitkan (membedakan mode `'preview_inline'` vs `'download_attachment'` lewat metadata, tanpa menyimpan `url`/`X-Amz-Signature`).
   - `[USULAN STAGE 3B]` Menambahkan audit event ringkas pada aksi `DriveShareController` (`share.public_access`, `share.public_download`, `share.created`, `share.revoked`, `share.denied_restricted`), event handover/mutasi unit, dan penolakan otorisasi kritikal (rate-limited/terhindar dari spam log bila diperlukan).
   - `[USULAN STAGE 3B]` Menambahkan guard `if (!Schema::hasTable('drive_unit_members'))` (dan tabel Drive relevan lain) pada awal `DriveAccess::revokeInactiveUserAccess()` dan method lifecycle sejenis.
5. **Affected files**:
   - [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
   - [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
   - [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)
   - [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php)
6. **Database migration**:
   - Tidak perlu tabel baru (gunakan tabel `audit_logs` existing); pastikan panjang kolom/indeks pada `audit_logs` mendukung pola event baru dan query inspeksi cepat.
7. **Existing account migration strategy**:
   - Tidak berlaku (hanya berlaku untuk pencatatan aktivitas ke depan).
8. **Data migration strategy**:
   - Tidak ada ubahan pada entri `audit_logs` historis (sifat audit log append-only tetap terjaga).
9. **Backward compatibility**:
   - Log lama tetap valid dan query viewer audit existing tetap berfungsi; penambahan field metadata bersifat aditif.
10. **Rollback strategy**:
    - Logging audit tambahan memakai helper aman `try/catch` atau service pencatat audit agar kegagalan penulisan metadata tambahan (misal di environment test tertentu tanpa tabel audit) tidak merusak ketersediaan aplikasi — kecuali pada operasi administratif kritis sesuai kebijakan fail-closed bila diwajibkan.
11. **Security impact**:
    - Menutup **blind spot forensik** utama: saat ini penyerang/pengguna internal yang membuka/mengunduh ratusan file lewat mode preview (`/api/drive/files/{id}/url` tanpa `?download=1`) atau via public share tidak terlacak jejak penerbitan URL-nya di `audit_logs`.
12. **Cross-module impact**:
    - Membantu investigasi lintas modul (Kepegawaian mutasi, DeReporting share, Surat Tugas) dalam satu linimasa `audit_logs` yang utuh dan memperbaiki error lintas modul `SuratTugasSecurityPentestTest`.
13. **Regression test plan**:
    - Panggil `GET /api/drive/files/{id}/url` **tanpa** `?download=1` → verifikasi record `audit_logs` bertambah dan payload log bebas `X-Amz-Signature`/`Bearer`; akses `GET /api/drive/s/{token}` → tercatat di `audit_logs`; picu `403` cross-office → tercatat; jalankan `SuratTugasSecurityPentestTest` → **0 error** `no such table`.
14. **Implementation priority**: **P1 — High**.

---

## 21. Stage 3A Gate Status & Keputusan

| Item Gate | Status | Keterangan |
|---|---|---|
| Stage 2 Revalidation & Safety Guards | **PASS** | `bksda_superapp_e2e` bersih (`users=1`, `employees=0`, `folders=26`, `locations=26`), 24 file baseline ter-rekonstruksi `0 mismatch`, Node/TSConfig/Browser outbound guards tervalidasi, live `:8001` probe `guard_passed: true`, dev/prod `0` tersentuh |
| Backend Regression Baseline (69 suites) | **TERCATAT** | `69 suites / 667 tests / 6,875 assertions` (`655 passed, 6 failed, 4 errors, 2 skipped`); scope Drive/IAM/Lokasi `24 suites / 226 tests` (`220 passed, 3 failed, 1 error, 2 skipped`) |
| Stage 3A AS-IS Characterization Suites | **PASS** | `phpunit.e2e.xml`: **4 suites, 9 tests, 521 assertions PASS** (`0 failures, 0 errors`); `Phase01EnvironmentPreflightTest`: **12 tests, 70 assertions PASS** |
| Post-Run Hygiene, Quotas & Graphify | **PASS** | `clean: true` (`0` orphan DB/S3, `0` multipart/locks), `consistent: true` (4 unit, `0` negatif), `graphify update .` exit `0`, zero perubahan kode aplikasi/bisnis |
| Deliverable #1..#20 & Redaksi Rahasia | **LENGKAP** | Seluruh 20 deliverable & 12 area × 14 item rancangan Stage 3B terdokumentasi di file ini |
| Status Stage 3B | **STOPPED BEFORE STAGE 3B** | **Menunggu review dan persetujuan eksplisit user atas rancangan Bagian 20 (12 area) sebelum mengubah satu baris pun kode aplikasi, kebijakan `DriveAccess`, migrasi DB, atau UI.** |
