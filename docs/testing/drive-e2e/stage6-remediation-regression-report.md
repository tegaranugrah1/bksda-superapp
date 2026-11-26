# Laporan Pelaksanaan Stage 6 — Remaining Remediation, DR Security Reconciliation, Quota/Audit UI & Full Regression

**Tanggal:** 26 November 2026  
**Branch:** `feat/portal-soft-forest-redesign` (commit dasar `079032aacca88ed97fc3e7c0c2787891b556f940`, disiapkan sebagai commit lokal — **belum di-push**)  
**Skill Acuan:** `ponytail` (`full`), `security-audit`  
**Baseline Snapshot:** `stage5-post-execution-snapshot` (`237` berkas terarsip, `0` mismatch)  
**Status Stage 6:** **`STAGE 6 EXECUTION: COMPLETE`**  
**Status Kesiapan Rilis Produksi:** **`NOT READY`** · **DR Infrastruktur:** **`DR_INFRA_PENDING`** · **`STOP BEFORE STAGE 7`**

> [!IMPORTANT]
> **Kepatuhan Arsitektur Final & Perlindungan Lingkungan:**
> - **IAM Kepegawaian** ([EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)) sebagai *Single Source of Truth*, **Master Lokasi** ([LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php)), **DriveAccess** ([DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)), topologi **`26` lokasi (`4` kantor, `14` resor, `8` ruangan Balai)**, **`41` akun baseline + `6` sementara**, serta model **3 role (`Super Admin`, `Admin Kantor`, `User`)** tetap dipertahankan tanpa penambahan role maupun IAM paralel.
> - **Zero edit** pada berkas terproteksi: [DESIGN.md](file:///e:/bksda-superapp/DESIGN.md), [backend/Dockerfile](file:///e:/bksda-superapp/backend/Dockerfile), [docker-compose.dokploy.yml](file:///e:/bksda-superapp/docker-compose.dokploy.yml), [composer.json](file:///e:/bksda-superapp/backend/composer.json), [package.json](file:///e:/bksda-superapp/frontend/package.json), dan [package-lock.json](file:///e:/bksda-superapp/frontend/package-lock.json).
> - Database development (`:5435`), RustFS development (`:9002`), layanan `:8000`/`:3000`, serta data produksi tidak disentuh sedikit pun. Container DR (`:5446`/`:9022`) dan port uji (`:8001`/`:8002`/`:3001`) berhenti bersih setelah verifikasi.

---

## 1. Ringkasan Eksekutif & Keputusan Resmi Stage 6

Seluruh **8 workstream Stage 6 (`6A`–`6H`)** telah dijalankan, diuji berurutan terhadap **Layer 1 (SQLite)**, **Layer 2 (PostgreSQL `:5445` + RustFS `:9012`)**, **Layer 3 (Playwright Browser UI penuh)**, dan **Layer 4 (Concurrency, Load, Fault Injection & Isolated DR `:5446`/`:9022`/`:8002`)** tanpa menyisakan defect terbuka pada cakupan remediasi Stage 6:

- **Workstream `6A` (IAM Concurrency Locking & 2FA Recovery CAS):** `Employee::lockEmployeeAndUser()` mengunci `kpg_employees` terlebih dahulu lalu `users` via `username = nip`, `EmployeeController` / `EmployeeAccessController` / `ApplyEmployeeLifecycleCommand` / `AuthController` memakai kunci transaksi kanonik tersebut, `AuthController::login2Fa()` memakai Compare-And-Swap atas `two_factor_recovery_codes`, serta `UserAccessChanged` mewarisi `Dispatchable`.
- **Workstream `6B` (Validator Streaming & Batas Aman `128M`):** `DriveFileValidator` meniadakan `TypeError` `null` pada `.dbf`, berpindah ke `\XMLReader` streaming + `LIBXML_PARSEHUGE` + pemblokiran `DOCTYPE`/`ENTITY` (XXE), serta menerapkan `json_validate($content, 128)` dengan batas aman terukur **`MAX_JSON_INSPECT_BYTES = 10485760` (`10 MiB`)** di bawah `PHP memory_limit=128M`. `DriveController::completeUpload()` kini merekam rincian `stage_timings` terukur hingga `500 MiB`.
- **Workstream `6C` (Retensi Arsip Cuti `DISETUJUI` Opsi A & Advisory Lock PG):** `ArchiveOfficialDocument` menggunakan `pg_advisory_lock(hashtext(?))`/`pg_advisory_unlock` alih-alih transaksi bersarang agar invarian `DB::transactionLevel() === 0` (`SuratTugasFullSchemaSecurityTest`) tetap terjaga; pengajuan cuti berstatus `DISETUJUI` kini mempertahankan arsip resmi (`is_locked_archive=true`) berikut objek RustFS saat dibatalkan/di-soft-delete/scan diganti, dan `BackfillArchiveDocuments` diperbaiki ke model `EmployeeLeaveRequest`.
- **Workstream `6D` (Opsi B — Fail-Closed DR Recovery Gate & `drive:dr-reconcile`):** [DrRecoveryGate.php](file:///e:/bksda-superapp/backend/app/Support/Security/DrRecoveryGate.php), [EnforceDrRecoveryGate.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/EnforceDrRecoveryGate.php), guard `Queue::before`, kunci console command mutasi, serta perintah resmi `php artisan drive:dr-reconcile` (`--enter-recovery`, `--dry-run`, `--apply`, `--reopen`, `--manifest`, `--signing-key`, `--target-env`, `--target-db`, `--checkpoint`, `--operator`, `--storage-isolated`, `--confirm-manual-review`) telah berfungsi dan lulus pada isolasi DR `:5446`/`:9022`/`:8002`.
- **Workstream `6E` (Migrasi Legacy & Rekonsiliasi Organisasi):** `drive:migrate-stage3b` (penghapusan `manager` redudan dengan dukungan `--keep-access-map`, pembersihan `office_admin` tanpa grant IAM, flag `MANUAL_REVIEW_REQUIRED`), `drive:migrate-dereporting-keys`, serta `drive:reconcile-org-folders` teruji idempoten + rollback aman (eksekusi uji hanya pada `:5445`).
- **Workstream `6F` (`4` Existing Test Failures & Scoped Throttles):** Ke-4 kegagalan pra-eksis pada `phpunit.xml` terselesaikan (`PowerOfAttorneyResourceTest`, `PortalNotificationLifecycleTest`, `SuratTugasFullSchemaSecurityTest`, beserta keselarasan kontrak `EmployeeLeaveRequestTest` atas Opsi A & `KN-02`), dan 6 modul non-Drive memakai prefix throttle eksplisit argumen ke-3 (`CrossModuleRateLimiterTest`).
- **Workstream `6G` (Kebijakan Kuota Opsi A & Modal UI Kuota/Audit di `/drive`):** Mutasi kuota (`PUT /api/drive/admin/units/{unitId}/quota`) dikunci khusus **Super Admin** (dengan `lockForUpdate()` & lantai `used + reserved` HTTP `422`); **Admin Kantor** memperoleh `can_view_office_quota = true`, `can_manage_quota = false`, pantauan read-only melalui `GET /api/drive/admin/quotas` dan modal terintegrasi `/drive` ([DriveQuotaModal.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveQuotaModal.tsx) & [DriveAuditLogModal.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/_components/DriveAuditLogModal.tsx) mengikuti `Soft Forest Workspace`), sementara `GET /api/drive/admin/audit-logs` kini memfilter di SQL sebelum paginasi, mengecualikan berkas pribadi *Drive Saya*, dan meredaksi nilai sensitif. Ke-7 berkas uji kuota yang disetujui telah disesuaikan.
- **Workstream `6H` (Regresi Berurutan Layer 1–4):** **Seluruh Layer 1–4 lulus (`0` FAIL, `0` regresi baru, `0` orphan DB/S3, kuota konsisten)**. `stage4/run-stage4.cjs` menuntaskan **`12/12` suite modular** (`50 PASS, 0 FAIL, 0 ERROR, 6 NOT_IMPLEMENTED, 1 PARTIALLY_IMPLEMENTED, 1 BACKEND_ONLY, 1 ENVIRONMENT_BLOCKER`), meningkat dari `48 PASS` pada Stage 4 karena `TC-409-03` dan `TC-412-01` kini **PASS**.

**Mengapa Production Readiness tetap `NOT READY`?**
1. **Stage 7 Belum Dijalankan:** Pengujian kapasitas HTTP multi-worker (`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`) dengan `Nginx + PHP-FPM + Redis + PostgreSQL + RustFS` belum dieksekusi (masih `SINGLE_WORKER_HTTP_BASELINE`).
2. **`DR_INFRA_PENDING`:** Sesuai keputusan **Opsi B**, *External Durable Security Journal* (WORM object lock / KMS / penyimpanan jurnal lintas-zona terpisah dari DB/host aplikasi) dirancang di laporan ini sebagai prasyarat infrastruktur Stage 7 / Pra-Produksi.
3. **Verifikasi Operasional Pra-Deploy:** Sinkronisasi manual dev `:5435` dan konfirmasi variabel produksi (`NEXT_PUBLIC_STORAGE_ORIGIN`, secret Dokploy, kebijakan bucket privat RustFS) menunggu gerbang Stage 7.

---

## 2. Rincian Implementasi per Workstream (`6A`–`6G`)

| Workstream | Perubahan Utama Terverifikasi | Bukti Uji Langsung |
|---|---|---|
| **6A — Concurrency IAM & 2FA CAS** | `Employee::lockEmployeeAndUser()` pada `EmployeeAccessController`, `EmployeeController`, `ApplyEmployeeLifecycleCommand`, & `AuthController`; Compare-And-Swap `two_factor_recovery_codes`; `UserAccessChanged` (`Dispatchable`). | `Stage5ConcurrencyE2eTest` (`1/1 PASS`, `196` asersi — kasus `4D` `split_brain_resurrection: false`, `concurrent_login_vs_deactivate`, `concurrent_login_vs_change_password`, `canonical_lock_contention_serialization` `600,26 ms`) + `PortalAuthSecurityTest`. |
| **6B — Validator Streaming & Boundary** | Guard null `.dbf` (`dbf_unverifiable_or_too_large`), `\XMLReader` streaming + `LIBXML_PARSEHUGE` + blokir XXE/DOCTYPE/ENTITY, `json_validate(..., 128)` + `MAX_JSON_INSPECT_BYTES = 10485760`, helper `extractTopLevelJsonType()`, `stage_timings` pada `DriveController::completeUpload()`, & toleransi tampilan di `DriveUploadDialog.tsx`. | `Stage5StorageResilienceE2eTest` (`-d memory_limit=512M`, `1/1 PASS`, `300` asersi) termasuk uji subproses `-d memory_limit=128M`, + `Stage4RemediationSecurityTest`. |
| **6C — Retensi Cuti `DISETUJUI` (Opsi A)** | Lock advisory PostgreSQL (`pg_advisory_lock`/`unlock`) pada `ArchiveOfficialDocument` menjaga `DB::transactionLevel() === 0`; cancel/delete/replace scan cuti `DISETUJUI` tidak menyentuh `drive_files` `is_locked_archive=true` maupun objek RustFS; `BackfillArchiveDocuments` diarahkan ke `EmployeeLeaveRequest`. | `AutoArchiveTest` (`4/4 PASS`), `Stage6ArchiveRetentionAndBackfillE2eTest` (`1/1 PASS`, `62` asersi), `stage4-09-autoarchive.cjs` (`PASS: 3`, `leave_request_id: 154`, `archive_retained_on_disetujui_delete: true`), & `EmployeeLeaveRequestTest`. |
| **6D — Fail-Closed DR Gate (Opsi B)** | `DrRecoveryGate` (file state + HMAC/SHA-256 terikat per `databaseIdentityKey()`), middleware `EnforceDrRecoveryGate` (HTTP `503`), guard `Queue::before`, guard scheduler/command, `DriveDrReconcileCommand` (`nextval()` sequence-safe pada user DR non-superuser, `--reopen` verifikasi target identity). | `DrRecoveryReconciliationTest` (`4/4 PASS`, `62` asersi SQLite) + `Stage5BackupRestoreAndDrSecurityE2eTest` (`1/1 PASS`, `141` asersi di `:5446`/`:9022`/`:8002`, `gate_after_restore = 503`, `gate_after_restart = 503`, `7/7` penolakan manifest invalid, `11/11` fail-closed pasca-rekonsiliasi). |
| **6E — Legacy Migration & Org Folders** | `DriveAccess::hasActiveStandardPlacementInUnit()`; `drive:migrate-stage3b` (hapus `manager` redudan, pertahankan akses sah via `--keep-access-map`, hapus `office_admin` tanpa IAM grant, tandai `MANUAL_REVIEW_REQUIRED`); perintah baru `drive:migrate-dereporting-keys` & `drive:reconcile-org-folders`. | `Stage6MigrationAndReconciliationE2eTest` (`1/1 PASS`, `70` asersi), `Stage3bSharingStorageDeReportingAndMigrationTest` (`1/1 PASS`, `72` asersi), `Stage3cCommandsMigrationAndCrossModuleTest` (`1/1 PASS`, `92` asersi). |
| **6F — Existing Failures & Throttles** | Perbaikan `PowerOfAttorneyResource::resolveKtpUrl()`, `EmployeeLeaveRequestController::cleanupLeaveNotifications()` (jaga baris riwayat `availability='unavailable'`), `AssignmentLetterController::checkConflicts()` (batasi visibilitas detail konflik hanya untuk `super_admin` atau pemegang modul `surat_tugas`/`kepegawaian` aktif), serta prefix argumen ke-3 `throttle:` pada `CMS`, `DeReporting`, `Inventory`, `Kepegawaian`, `Keuangan`, `SuratTugas`. | Layer 1 Full Backend `phpunit.xml`: **`690/692 PASS, 0 FAIL, 0 ERROR`** (tepat `2` PG-only skipped yang lulus `2/2` di `:5445`) + `CrossModuleRateLimiterTest` (`2/2 PASS`, `14` asersi). |
| **6G — Quota Opsi A & Modal UI `/drive`** | `DriveAccess::canManageOfficeQuota()` (khusus Super Admin), `canViewOfficeQuota()`, `capabilitiesFor()`; route `GET /api/drive/admin/quotas`; hardening `PUT /api/drive/admin/units/{unitId}/quota` (`lockForUpdate`, lantai `used+reserved`); SQL filter+redaksi `GET /api/drive/admin/audit-logs` tanpa *Drive Saya*; UI `DriveQuotaModal.tsx` & `DriveAuditLogModal.tsx` di `drive/page.tsx`. | `DriveQuotaAndAuditPolicyTest` (lulus dalam Feature run `13/13 PASS, 241` asersi), `tsc` & `eslint` exit `0`, `stage6-quota-audit-ui.cjs` (`suite_passed: true`, `PASS: 1`), & `stage4-12-security-negative.cjs` `TC-412-01` (`PASS`). |

---

## 3. Hasil Regresi Penuh Berurutan (`Workstream 6H` — Layer 1 s.d. Layer 4)

Seluruh pengujian dijalankan **berurutan satu per satu** tanpa tumpang-tindih terhadap PG `:5445` / RustFS `:9012`:

| Layer | Perintah / Suite Terverifikasi | Hasil Aktual Terbaru | Catatan Teknis |
|---|---|---|---|
| **Targeted 6G & Core Security** | `phpunit -c backend/phpunit.xml DriveQuotaAndAuditPolicyTest DriveCentralizedIamAuthorizationTest DrRecoveryReconciliationTest CrossModuleRateLimiterTest` | **`13/13 PASS` (`241` asersi, `4.67 s`)** | Verifikasi Feature PHPUnit pasca-edit akhir `6G` |
| **Layer 1 (SQLite Full)** | `php backend/vendor/bin/phpunit -c backend/phpunit.xml` | **`692` tes: `690 PASS`, `2 SKIPPED (PG-only)`, `0 FAIL`, `0 ERROR` (`7.511` asersi, `191,04 s`)** | Ke-4 existing failure Stage 4–5 seluruhnya sembuh (`0` regresi) |
| **Layer 2 (SQLite Guard)** | `phpunit -c backend/phpunit.xml Phase01EnvironmentPreflightTest.php` | **`20/20 PASS` (`99` asersi, `1,16 s`)** | Catatan: bila dijalankan dengan `-c phpunit.e2e.xml`, test `UNIT_SQLITE` gagal karena `phpunit.e2e.xml` memaksa `APP_ENV=e2e` PG `:5445` sesuai desain |
| **Layer 2 (`DriveIntegrationE2E`)** | `phpunit -c backend/phpunit.e2e.xml --testsuite DriveIntegrationE2E` | **`9/9 PASS` (`485` asersi, `29,43 s`)** | `Stage2InfraPreflightE2eTest` + `3` suite Stage 3B |
| **Layer 2 (`Stage3cAcceptanceE2E`)** | `phpunit -c backend/phpunit.e2e.xml --testsuite Stage3cAcceptanceE2E` | **`5/5 PASS` (`731` asersi, `78,52 s`)** | Seluruh 5 suite modular Stage 3C pada PG `:5445` + RustFS `:9012` |
| **Layer 2 (ST PG Concurrency)** | `phpunit -c backend/phpunit.e2e.xml SuratTugasPostgresConcurrencyTest.php` | **`2/2 PASS` (`10` asersi, `0,40 s`, `0` skipped)** | 2 tes PG-only dari Layer 1 terverifikasi nyata di `:5445` |
| **Layer 2 (Stage 6C E2E)** | `phpunit -c backend/phpunit.e2e.xml Stage6ArchiveRetentionAndBackfillE2eTest.php` | **`1/1 PASS` (`62` asersi, `5,75 s`)** | Retensi arsip `DISETUJUI`, backfill `EmployeeLeaveRequest`, S3 utuh |
| **Layer 2 (Stage 6E E2E)** | `phpunit -c backend/phpunit.e2e.xml Stage6MigrationAndReconciliationE2eTest.php` | **`1/1 PASS` (`70` asersi, `4,26 s`)** | `drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders` |
| **Layer 3 (Frontend Static)** | `cd frontend; npx tsc --noEmit; npx eslint src/app/drive --max-warnings=0` | **`Exit 0` (`0` error, `0` warning)** | Termasuk `DriveQuotaModal.tsx`, `DriveAuditLogModal.tsx`, `page.tsx` |
| **Layer 3 (Stage 2 Smoke)** | `node frontend/tests/drive-e2e/stage2-infra-smoke.cjs` | **`PASS`** (`integrity.clean: true`, `26/26 org_folders`, `.next` tidak berubah) | Upload single & multipart presigned Chromium + RustFS |
| **Layer 3 (Stage 4 Browser)** | `node frontend/tests/drive-e2e/stage4/run-stage4.cjs` | **`12/12 suites PASS`: `50 PASS`, `0 FAIL`, `0 ERROR`, `6 NOT_IMPLEMENTED`, `1 PARTIALLY_IMPLEMENTED`, `1 BACKEND_ONLY`, `1 ENVIRONMENT_BLOCKER`** | Run awal sempat 1x timeout transien di `stage4-03-personal-drive.cjs:138`; uji mandiri `stage4-03` (`4/4 PASS`) & re-run penuh `run-stage4.cjs` lulus **`12/12`**, `post_run_clean: true`, `post_run_quotas_consistent: true` |
| **Layer 3 (Stage 6G Modal UI)** | `node frontend/tests/drive-e2e/stage6-quota-audit-ui.cjs` | **`suite_passed: true` (`PASS: 1`, `0` error/overflow/orphan)** | 3 role, read-only Admin Kantor, filter audit, dark mode, mobile `390x844` |
| **Layer 4 (`5-B` Concurrency)** | `phpunit -c backend/phpunit.e2e.xml Stage5ConcurrencyE2eTest.php` | **`1/1 PASS` (`196` asersi, `63,71 s`, `43/43` record `PASS`)** | Multi-subproses PHP + barrier + overlap PG `:5445`; kasus `4D` lulus (`split_brain_resurrection: false`) |
| **Layer 4 (`5-C` Storage/Val)** | `php -d memory_limit=512M ... Stage5StorageResilienceE2eTest.php` | **`1/1 PASS` (`300` asersi, `169,26 s`, `23` record)** | Stream s.d. `500 MiB` (`33,96 s`), `128M` JSON/KML & batas `50 MiB` terukur |
| **Layer 4 (`5-D` Fault Injection)** | `phpunit -c backend/phpunit.e2e.xml Stage5FaultInjectionE2eTest.php` | **`1/1 PASS` (`51` asersi, `51,02 s`, `6 PASS, 1 BLOCKED`)** | `host_or_volume_disk_full_simulation = BLOCKED` demi keamanan host Windows |
| **Layer 4 (`5-E` Backup & DR)** | `phpunit -c backend/phpunit.e2e.xml Stage5BackupRestoreAndDrSecurityE2eTest.php` | **`1/1 PASS` (`141` asersi, `45,23 s`, `PASS_WITH_DR_INFRA_PENDING`)** | Gate `503`, `7/7` tolak manifest buruk, `8/8` restore guard, `11/11` fail-closed pasca-rekonsiliasi, DR mati bersih |
| **Layer 4 (`5-C` HTTP Load)** | `node frontend/tests/drive-e2e/stage5/stage5-load-performance.cjs` | **`ok: true` (`SINGLE_WORKER_HTTP_BASELINE`, `0%` HTTP error, `5 -> 41 VU`)** | `5VU:4.07 rps`, `10VU:4.82 rps`, `20VU:4.92 rps`, `41VU:4.46 rps`, `40/40` isolasi lintas-kantor bersih, `integrity_clean: true` |

**Verifikasi Kebersihan Final (`scanIntegrity()` & `reconcileQuotas()`):**
- `integrity.clean = true`, `orphan_db_count = 0`, `orphan_s3_count = 0`, `incomplete_multipart_count = 0`, `stale_lock_count = 0`, seluruh `16` tabel DB `0` orphan, `4` unit + `4` kantor + `14` resor + `8` ruangan (`26/26` lokasi & `26/26` folder organisasi utuh).
- `quotas.consistent = true`, `units_checked = 4`, `unit_mismatches = []`, `negative_file_sizes = 0`, `active_reservations = 0`.

---

## 4. Defect Register Stage 4–6 & Keterbatasan Operasional Tersisa

### A. Daftar Defect yang Ditutup pada Stage 6 (`CLOSED`)

| ID Defect | Asal Stage | Akar Masalah | Resolusi Stage 6 & Status |
|---|---|---|---|
| `4D` `FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION` | Stage 5 (`5-B`) | `EmployeeAccessController::update()` mengecek status aktif di luar transaksi kunci. | `CLOSED` (`6A`) — `Employee::lockEmployeeAndUser()` (`kpg_employees -> users`) + `UserAccessChanged`. |
| `DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB` | Stage 5 (`5-C`) | `DriveFileValidator` memuat `49–50 MiB` JSON/XML utuh via `file_get_contents`/`DOMDocument`. | `CLOSED` (`6B`) — `\XMLReader` streaming + `MAX_JSON_INSPECT_BYTES = 10 MiB` via `json_validate(..., 128)`. |
| `DEFECT_VALIDATOR_DBF_NULL_TEMP_TYPEERROR` | Stage 5 (`5-C`) | Pemanggilan `readBoundedBytes(?string)` dengan argumen `null` tanpa guard pada `.dbf`. | `CLOSED` (`6B`) — Guard `null` eksplisit (`dbf_unverifiable_or_too_large`). |
| `TC-409-03` Arsip Cuti `DISETUJUI` Terhapus & `BackfillArchiveDocuments` Bug | Stage 4 (`4-09`) | Delete/cancel cuti `DISETUJUI` menghapus arsip resmi; `BackfillArchiveDocuments` merujuk class `EmployeeLeave` usang. | `CLOSED` (`6C` Opsi A) — Arsip `DISETUJUI` terkunci dipertahankan; backfill memakai `EmployeeLeaveRequest`. |
| `DR SECURITY RECONCILIATION REQUIREMENT GAP` *(Tier Gate & Tooling)* | Stage 5 (`5-E`) | Belum ada mekanisme produk resmi mengunci akses & menyinkronkan keamanan pasca-`pg_restore`. | `CLOSED_BY_OPSI_B` (`6D`) — Fail-closed `DrRecoveryGate` + `drive:dr-reconcile` signed manifest (`DR_INFRA_PENDING` untuk jurnal WORM eksternal). |
| `Office Admin Legacy & DeReporting Keys & Org Folders` | Stage 4 Backlog | `drive:migrate-stage3b` belum menyapu `manager`/`office_admin` tanpa IAM grant; key S3 DeReporting legacy; konsistensi `26` folder. | `CLOSED` (`6E`) — Upgrade `drive:migrate-stage3b` + `drive:migrate-dereporting-keys` + `drive:reconcile-org-folders`. |
| `4 Pre-Existing Non-Drive PHPUnit Failures` | Stage 3C–5 | Gagal pra-eksis pada `PowerOfAttorneyResourceTest`, `PortalNotificationLifecycleTest`, & 2x `SuratTugasFullSchemaSecurityTest`. | `CLOSED` (`6F`) — Seluruh 4 test & root-cause controller/resource/notification diperbaiki (`0 FAIL` dari `692` tes). |
| `Unprefixed Throttles Across 6 Modules` | Stage 4 Backlog | `throttle:` di `CMS`, `DeReporting`, `Inventory`, `Kepegawaian`, `Keuangan`, `SuratTugas` berbagi bucket limiter global. | `CLOSED` (`6F`) — Argumen ke-3 prefix unik ditambahkan + `CrossModuleRateLimiterTest` (`2/2 PASS`). |
| `Quota & Audit Log Admin UI` (`BACKEND_ONLY` `TC-412-01`) | Stage 4 (`4-12`) | Belum tersedia antarmuka kelola kuota & pantau log audit di Drive. | `CLOSED` (`6G` Opsi A) — `DriveQuotaModal.tsx` (SA edit / Admin Kantor read-only) & `DriveAuditLogModal.tsx` di `/drive`. |

### B. Keterbatasan Operasional, Pengecualian Lingkungan & Backlog Menuju Stage 7

1. **Json/GeoJSON Inspection Cap (`10 MiB` pada `PHP memory_limit=128M`):** File `.json`/`.geojson` > `10.485.760 B` (`10 MiB`) dan arsip/GIS kompleks > `50 MiB` (`zip`, `docx`, `xlsx`, `kmz`, `gpkg`, `kml`) ditolak HTTP `422` terkontrol (`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION`); file `.shp` divalidasi header 100 byte.
2. **`DR_INFRA_PENDING` (External Durable Security Journal):** Jurnal ketahanan eksternal berbasis WORM/KMS lintas-zona dijadwalkan sebagai prasyarat Stage 7 / Produksi (rancangan pada Bagian 7).
3. **`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`:** Benchmark Stage 5/6 masih pada PHP built-in CLI single-worker (`SINGLE_WORKER_HTTP_BASELINE`); wajib diuji di lingkungan Nginx + PHP-FPM + Redis pada Stage 7. *(Catatan jujur metrik limiter login di `stage5-load-performance.cjs`: `login_invalid_form_422` = `422` `passed: true`, sementara `login_per_user_5_per_min` (`[422 x 5, 429]`, `throttled_at_6th: true`) dan `login_per_ip_30_per_min` (`422` x 30 -> `[429, 429]`) tetap melaporkan flag JSON `passed: false` karena assertion historis skrip Stage 5 mengecek `401`, sedangkan Laravel `AuthController::login()` secara sah mengembalikan `ValidationException` `422` untuk kredensial salah).*
4. **Sisa Fitur `NOT_IMPLEMENTED` / `BACKEND_ONLY` di Stage 4–5:**
   - `BACKEND_ONLY` (1): `TC-410-02` (`DeReporting Share Response Folder UI` — API backend `POST /api/dereporting/forms/responses/{id}/share` berfungsi, tombol UI responses belum dibuat).
   - `NOT_IMPLEMENTED` (6 + upload URL refresh): `TC-401-07` (`UserAccessChanged` WebSocket auto-push), `TC-402-05` (`?file_id=` deep-link), `TC-405-06` (`Upload Cancel In-Progress`), `TC-405-07` (`Select-all / Bulk Multi-select UI`), `TC-405-08` (`Desktop Right-Click Context Menu` — digantikan `DropdownMenu` `?`), `TC-410-03` (`Galeri Foto DeReporting`), & `Presigned Upload URL Refresh` (> `900s`).
   - `PARTIALLY_IMPLEMENTED` (1): `TC-405-09` (`Manual Upload Retry UI`).
   - `ENVIRONMENT_BLOCKER` (1): `TC-411-02` `firefox_pdf_download` pada host Windows karena hook OS `IDMan.exe` (WebKit `2370` & Chromium multi-viewport `PASS` penuh), plus `host_or_volume_disk_full_simulation = BLOCKED` demi keamanan host Windows.

---

## 5. Test Contract Change Register (Audit Transparansi Pengujian Stage 6)

Setiap perubahan kontrak/ekspetasi uji pada test existing dilakukan **atas persetujuan eksplisit rancangan Stage 6**, dicatat di sini tanpa menyembunyikan riwayat:

| # | Berkas Test yang Diperbarui | Perubahan Kontrak & Alasan Sah |
|---|---|---|
| **1** | [DriveCentralizedIamAuthorizationTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveCentralizedIamAuthorizationTest.php) | Menyesuaikan matriks kuota dengan **Kebijakan Kuota Opsi A** (`Super Admin` mutasi `PUT quota -> 200`; `Admin Kantor` pantau `GET /api/drive/admin/quotas -> 200`, mutasi `PUT -> 403`, `can_manage_quota=false`, `can_view_office_quota=true`) serta memindahkan probe mutasi admin pra/pasca-demosi ke `POST /api/drive/files/{peerUnitFileId}/shares` (`share_type='public'`) yang masih sah dimiliki Admin Kantor aktif. |
| **2** | [Stage3bAuthzPrivacyAndOfficeIsolationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bAuthzPrivacyAndOfficeIsolationTest.php) | Memperbarui probe `PUT quota` Admin Kantor menjadi `403` (`GET quotas -> 200`), serta menguji mutasi Admin Kantor pra/pasca-pencabutan memakai `POST /shares` `public` atas berkas rekan satu unit. |
| **3** | [Stage3cIamAndAuthzMatrixTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cIamAndAuthzMatrixTest.php) | Memperbarui matriks kemampuan `capabilitiesFor()`, penolakan `403` pada `PUT quota` oleh Admin Kantor, & validasi mutasi `POST /shares` `public` pada berkas unit milik `user_id != actor_id` sebelum vs sesudah demosi/mutasi. |
| **4** | [Stage5ConcurrencyE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5ConcurrencyE2eTest.php) | Memperbarui kasus `4F` (`admin_op_during_role_revoke`) agar probe mutasi konkuren Admin Kantor memanggil `POST /api/drive/files/{skw1PeerFile}/shares` (`201` saat sah, `403` seketika pasca-demosi) ditambah verifikasi pasca-demosi `GET quotas = 403` & `PUT quota = 403`. |
| **5** | [Stage5BackupRestoreAndDrSecurityE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5BackupRestoreAndDrSecurityE2eTest.php) | Memperbarui kasus rekonsiliasi DR `#2` (`2_demoted_adm_skw1`) ke probe `POST /api/drive/files/{skw1AdminFile}/shares` (`share_type='public'`, berkas milik `SA-01` di unit SKW I -> `403` pasca-rekonsiliasi DR) dan `#2b` (`GET /api/drive/admin/quotas -> 403`). |
| **6** | [stage4-01-auth-iam.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-01-auth-iam.cjs) | Memperbarui skenario demosi UI/API Admin Kantor (`TC-401-06`) untuk memverifikasi `can_manage_quota=false`, `can_view_office_quota=true`, `GET quotas -> 200 -> 403`, `PUT quota -> 403`, serta mutasi `POST /shares` `public` pada berkas unit rekan (`201 -> 403`). |
| **7** | [stage4-12-security-negative.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage4/stage4-12-security-negative.cjs) | Mengubah `TC-412-01` menjadi `PASS` memverifikasi matriks penuh kuota Opsi A (`SA PUT=200, ADM own=403, ADM cross=403, USER=403`; `SA/ADM GET=200, cross/USER=403`) & API `GET /api/drive/admin/audit-logs` (`SA/ADM=200, USER=403`). |
| **8** | [SuratTugasFullSchemaSecurityTest.php](file:///e:/bksda-superapp/backend/tests/Feature/SuratTugasFullSchemaSecurityTest.php) | Menyelaraskan kasus `test_public_conflict_detail_role_module_permission_matrix_and_expired_token` dengan perbaikan keamanan `AssignmentLetterController::checkConflicts()` (hanya `super_admin` atau pemegang modul `surat_tugas`/`kepegawaian` aktif yang boleh melihat `conflicts`; user modul lain disensor aman). |
| **9** | [EmployeeLeaveRequestTest.php](file:///e:/bksda-superapp/backend/tests/Feature/EmployeeLeaveRequestTest.php) | Menyelaraskan test delete/cancel/notifikasi (`311–360`, `410–445`) terhadap dua kebijakan Stage 6C: (1) Opsi A — hapus cuti `DISETUJUI` mempertahankan arsip resmi `is_locked_archive=true` & objek S3 (sedangkan `PENGAJUAN` dibersihkan aman); (2) Invarian `KN-02` `PortalNotificationLifecycleTest` — riwayat `PortalNotification` dipertahankan dengan `reference_id = null` & `data.availability = 'unavailable'` alih-alih di-delete. |
| **10** | [Stage3bSharingStorageDeReportingAndMigrationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bSharingStorageDeReportingAndMigrationTest.php) | Memperbarui baris uji migrasi (`baris 379`) agar sesuai aturan Stage 6E: anggota legacy `manager` dengan penempatan aktif di unit sama dihapus bersih karena sudah tercakup standar oleh lokasi; bukti akses non-standar lintas unit dipertahankan eksplisit via `--keep-access-map`. |
| **11** | [Stage3cCommandsMigrationAndCrossModuleTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cCommandsMigrationAndCrossModuleTest.php) | Memperbarui baris uji `drive:migrate-stage3b` (`213–223`) agar sesuai perilaku Stage 6E (tanpa konversi otomatis `manager -> viewer` secara buta; tetap menghormati `--keep-access-map` dan melaporkan item tanpa bukti ke `MANUAL_REVIEW_REQUIRED`). |

---

## 6. Benchmark Memori Validator `128M` & Rincian Timing Upload `500 MiB` (`Stage5StorageResilienceE2eTest`)

### A. Ringkasan Empiris Batas Validasi pada `PHP memory_limit=128M`

Sumber: `stage5-storage-resilience.json` (`run_id`: `stage3c_stage5_storage_20261126_230444_edfbfc`):
- **Penetapan Konstanta `MAX_JSON_INSPECT_BYTES = 10485760` (`10 MiB`):** Laravel ter-boot pada CLI `-d memory_limit=128M` memakai ~`24,52 MiB` RAM dasar. Mempertahankan batas inspeksi JSON/GeoJSON di `10 MiB` memungkinkan parsing zero-copy PHP `8.5` via native `json_validate($content, 128)` + `extractTopLevelJsonType()` secara paralel (`concurrent_json_statuses: [201, 201, 201]`) dan menolak file melebihi batas dengan **`HTTP 422`** (`json_inspect_limit_exceeded`) + pembersihan staging/reservasi otomatis.
- **Matriks Hasil Empiris (`json_128m_validation_and_kml_streaming` & `temp_file_exts_50mib_boundary`):**
  - `geojson @ 9,5 MiB (many objects)` di `128M` -> **`HTTP 201`** (lulus bebas OOM).
  - `geojson @ 10.484.736 B` & **`10.485.760 B` (tepat `10 MiB`)** -> **`HTTP 201`**.
  - `geojson @ 10.485.761 B` (`10 MiB + 1 B`) & `geojson @ 49 MiB / 50 MiB` di `128M` -> **`HTTP 422`** terkontrol (`exit=0`, `oom=false`, staging `aborted` bersih).
  - `kml @ 49 MiB` di `128M` & `kml @ 52.428.800 B` (`50 MiB`) -> **`HTTP 201`** (melalui streaming `\XMLReader`), sedangkan `kml @ 52.428.801 B` (`50 MiB + 1 B`) -> **`HTTP 422`**.
  - `zip`, `docx`, `xlsx`, `kmz`, `gpkg` (`<= 50 MiB` -> `201`; `> 50 MiB` -> `422`), `shp` (`<= 51 MiB` -> `201` via 100-byte header), `.dbf` tanpa temp path -> `422` (`dbf_unverifiable_or_too_large`).

### B. Progresi Per-Tahap Upload Nyata Hingga `500 MiB` (`stage_timings` di `DriveController::completeUpload`)

| Ukuran Berkas | Mode / Parts | Init (ms) | S3 PUT (ms) | `complete_ms` | `head_size` | `stream_hash` | `validator` | `promote` (S3 Copy) | `db_commit` | `cleanup` | Total E2E (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `1 KiB` | Single (1) | `144,65` | `6,01` | `142,12` | `9,19` | `10,78` | `0,09` | `27,00` | `15,89` | `8,96` | **`293,70`** |
| `1 MiB` | Single (1) | `59,04` | `11,12` | `171,44` | `6,09` | `33,42` | `0,05` | `57,39` | `14,49` | `8,49` | **`242,60`** |
| `10 MiB` | Single (1) | `65,83` | `89,93` | `636,06` | `7,40` | `156,99` | `0,04` | `376,60` | `23,76` | `10,73` | **`792,82`** |
| `25 MiB` | Single (1) | `75,56` | `190,85` | `1630,48` | `6,35` | `367,78` | `0,05` | `1168,03` | `18,02` | `9,60` | **`1897,98`** |
| `49 MiB` | Single (1) | `77,92` | `424,53` | `2737,43` | `7,38` | `691,78` | `0,04` | `1945,17` | `21,54` | `13,22` | **`3240,96`** |
| `50 MiB` | Single (1) | `77,87` | `540,53` | `3435,08` | `9,15` | `742,14` | `0,05` | `2586,20` | `16,43` | `8,04` | **`4054,51`** |
| `51 MiB` | Multipart (3) | `105,45` | `592,43` | `3654,44` | `11,62` | `769,39` | `0,05` | `2761,26` | `14,80` | `8,72` | **`4353,37`** |
| `100 MiB` | Multipart (4) | `82,29` | `939,46` | `5573,72` | `5,58` | `1289,31` | `0,04` | `4190,60` | `17,92` | `7,67` | **`6596,36`** |
| `250 MiB` | Multipart (10) | `118,24` | `4155,30` | `15526,23` | `9,30` | `3641,05` | `0,05` | `11754,41` | `17,27` | `10,53` | **`19800,67`** |
| **`500 MiB`** | **Multipart (20)** | `143,71` | `5848,34` | `27970,44` | `8,18` | `6971,37` | `0,04` | **`20854,40`** *(61,4%)* | `16,62` | `10,28` | **`33963,72`** |

**Temuan Bottleneck Utama Stage 6B (`stage_timings`):** Operasi server-side S3 `copy()` (`promote_ms = 20,85 s` dari total `33,96 s`, `61,4%`) disusul `stream_hash_ms = 6,97 s` (`20,5%`) mendominasi latensi finalisasi `500 MiB`; validator sendiri konstan di `0,04 ms`.

---

## 7. Arsitektur External Durable Security Journal (`DR_INFRA_PENDING`) & Aturan `APP_KEY`

### A. Status `DR_INFRA_PENDING` dan Desain Target Produksi (Prasyarat Stage 7 / Produksi)
Implementasi Stage 6 (`Opsi B`) mengamankan jendela pemulihan melalui `DrRecoveryGate` fail-closed + `drive:dr-reconcile` berbasis *signed manifest* HMAC-SHA256 dan kontrol anti-rollback (`min_sequence`). Agar ketahanan DR produksi tidak bergantung pada penulisan manual manifest pada saat insiden mendadak, Stage 7 / Infrastruktur Produksi wajib menambahkan:
1. **External Append-Only WORM Journal Store:** Setiap event mutasi keamanan kritis (`IAM access update`, `employee deactivate/mutate`, `password reset`, `share revoke`, `folder is_restricted`, `location deactivate`, `handover`, `force-delete` file sensitif) dipancarkan ke stream jurnal eksternal yang disimpan di bucket Object Lock WORM terpisah (`Retention Mode: COMPLIANCE`) atau log WORM lintas-zona, di luar jangkauan host DB maupun RustFS utama.
2. **Envelope Signing dengan KMS / HSM Terpisah:** Setiap segmen jurnal + manifest konsolidasi periodik ditandatangani oleh KMS eksternal; kunci verifikasi hanya membaca dari secret manager runtime recovery (tidak pernah bersumber dari backup database yang sedang di-restore).
3. **Alur Otomatisasi Manifest DR:** Pada skenario DR nyata, worker agregator menyusun *signed manifest* deterministik dari event WORM pasca `t_backup` hingga `t_disaster`, lalu operator tetap mengeksekusi `php artisan drive:dr-reconcile --dry-run` -> review manual -> `--apply` -> isolasi storage -> `--reopen`.

### B. Aturan Pelestarian `APP_KEY` & `APP_PREVIOUS_KEYS` untuk Cast `encrypted` (2FA)
- Kolom `two_factor_secret` pada `User` menggunakan Laravel `encrypted` cast. **Dilarang keras melakukan rotasi `APP_KEY` secara otomatis** saat prosedur DR tanpa menyertakan kunci lama di `APP_PREVIOUS_KEYS`.
- `DrRecoveryGate::verifyAppKeyCompatibilityFor2fa()` memverifikasi sampel `two_factor_secret` terenkripsi milik user yang ada di DB restore sebelum `--apply`/`--reopen` mengizinkan gate dibuka; `drive:dr-reconcile` menolak membuka kembali layanan apabila dekripsi 2FA gagal atau terjadi kecocokan kunci yang salah.

---

## 8. Checklist Ekstensi Dokploy `php:8.4-fpm-alpine` & Proposal Benchmark Stage 7

### A. Audit Ekstensi & Konfigurasi Saat Ini ([backend/Dockerfile](file:///e:/bksda-superapp/backend/Dockerfile) & [docker-compose.dokploy.yml](file:///e:/bksda-superapp/docker-compose.dokploy.yml))

*Catatan: Berkas Dockerfile & Compose Dokploy **tidak dimodifikasi** selama Stage 6 sesuai batas ruang lingkup.*

| Kategori | Kondisi Terverifikasi di [backend/Dockerfile](file:///e:/bksda-superapp/backend/Dockerfile) & [docker-compose.dokploy.yml](file:///e:/bksda-superapp/docker-compose.dokploy.yml) | Catatan Readiness Stage 7 / Produksi |
|---|---|---|
| **Base Image & Runtime** | `php:8.4-fpm-alpine` (+ `nginx` standalone di image & service `nginx-backend` terpisah di Dokploy). Host E2E Windows memakai PHP `8.5.3` -> terdapat selisih minor versi PHP `8.4` vs `8.5` yang wajib diverifikasi di Stage 7. | Verifikasi paritas perilaku seluruh test PHPUnit pada image Linux `php:8.4-fpm-alpine` di Stage 7. |
| **Ekstensi PHP Terpasang** | Eksplisit via `docker-php-ext-install`: `pdo_pgsql`, `pgsql`, `zip`, `intl`, `mbstring`, `bcmath`, `pcntl`, `opcache`, `gd`. Core built-in standar Alpine mencakup `xml`, `xmlreader`, `libxml`, `json`, `hash`, `openssl`, `fileinfo`, `curl`. System tools: `poppler-utils`, `zip`, `unzip`. | **`redis` PHP extension (phpredis) / `predis` belum terpasang**, sehingga Dokploy saat ini memakai `CACHE_STORE=database` & `QUEUE_CONNECTION=database`. |
| **Memory & Upload Limit** | Memakai default `php.ini-production` (`memory_limit=128M`), `opcache.memory_consumption=128`, `upload_max_filesize=20M`, `post_max_size=25M` (tidak membatasi presigned upload langsung ke RustFS). | Berkat optimasi Stage 6B (`MAX_JSON_INSPECT_BYTES=10 MiB` + `\XMLReader`), validasi Drive aman di `memory_limit=128M`; bila ingin memperlonggar batas GeoJSON/kontainer, perhatikan naikkan FPM memory budget. |
| **Pekerja Latar & WS** | Service terpisah `queue` (`php artisan queue:work --tries=3 --backoff=10 --max-time=3600 --sleep=3`), `scheduler` (`schedule:work`), dan `reverb` (`8080`). | Tambahkan env wajib `DRIVE_DR_MANIFEST_HMAC_KEY`, `DRIVE_DR_GATE_PATH` (volume persisten terpisah dari DB), serta verifikasi `NEXT_PUBLIC_STORAGE_ORIGIN`. |

### B. Proposal `PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK` (Stage 7)
1. **Topologi Target:** Replika stack `nginx-backend` + `php:8.4-fpm` (`pm=dynamic`, uji profil `20–32` FPM worker) + `PostgreSQL 15` (`max_connections >= 100`) + `Redis` (atau pembandingan empiris `CACHE_STORE=database` vs `redis` untuk rate limiter multi-worker) + `RustFS` + `queue:work`.
2. **Skenario Uji:** Re-run skrip `5 -> 10 -> 20 -> 41+` VU konkuren termasuk burst upload multipart `50 MiB–500 MiB`, uji contention counter throttle paralel (`>= 32` worker simultan), uji pemblokiran `DrRecoveryGate` pada worker web + `queue:work` + `schedule:work` secara nyata, serta pengukuran throughput RPS non-serial (dibanding baseline serial Stage 5/6 `~4,46–4,92 RPS`).

---

## 9. Ringkasan Peta Kepatuhan 22 Fase Pasca-Stage 6 & Syarat Masuk Stage 7

- **Fase 01–22 (Seluruh `22` Fase):** Terlacak tuntas dengan pemetaan lengkap pada [05-test-case-catalog.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/05-test-case-catalog.md) (Fase `04, 07, 10, 11, 14, 15, 18, 19, 20, 21, 22` terverifikasi langsung pada remediasi Stage 6; `0` FAIL & `0` ERROR pada L1–L4).
- **Gerbang Masuk Stage 7 (Final Verification & Production Readiness):**
  1. Persetujuan User memulai Stage 7 & penyediaan infrastruktur *External Durable Security Journal* (`DR_INFRA_PENDING`).
  2. Eksekusi benchmark multi-worker HTTP (`Nginx + php-fpm + Redis/PG + RustFS`).
  3. Peninjauan & rekonsiliasi manual database development `:5435` (`drive:reconcile-org-folders --dry-run` dulu) serta verifikasi seluruh konfigurasi environment produksi (`NEXT_PUBLIC_STORAGE_ORIGIN`, secret Dokploy, kebijakan bucket privat).

---

**Verdict Akhir Stage 6:** **`STAGE 6 COMPLETE · 0 REGRESSIONS · PRODUCTION = NOT READY (DR_INFRA_PENDING)` · `STOP BEFORE STAGE 7`**.
