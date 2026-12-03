# 🔄 HANDOFF — Progress Tracker

> **TUJUAN FILE INI:**
> File ini adalah "memori" antar sesi chat AI.
> AI WAJIB membaca file ini di awal, dan meng-UPDATE file ini sebelum sesi berakhir.

---

## 🚀 Status Produksi & Baseline Terkini (3 Desember 2026)

- **Produksi Live (VM 106):** Berjalan pada kandidat **`rc-next-20261202-r3`** (`1497d7ea`, `140` migrasi database PostgreSQL 15, `9/9` container `running` termasuk `redis:7.4-alpine`, `reverb`, `queue`, `scheduler`), **DR Recovery Gate berstatus `OPEN`** (`recovery_epoch = 1`), domain aktif **`bksdakaltim.web.id`** / **`api.bksdakaltim.web.id`** / **`storage.bksdakaltim.web.id`** (`bksdakaltim.net` sudah dipensiunkan).
- **Peta Cabang Git (`origin` & `E:\bksda-superapp`):**
  - `development`: branch pengembangan rutin aktif (dimulai dari baseline `1497d7ea`; ikuti SOP `docs/operations/01-feature-delivery-and-release-pipeline.md` mulai **Tahap 1**).
  - `main`: cermin stabil terbaru (`1497d7ea`).
  - `production-server`: branch target deploy Dokploy VM 106 (`1497d7ea`, **`autoDeploy = false`**).
  - `keuangan`: branch milik rekan tim (**jangan disentuh / dihapus** hingga siap di-merge).
- **Aturan Wajib Operasional VM 106 (Dokploy v0.30.10):**
  1. **DILARANG merotasi `APP_KEY` VM 106** sembarangan (terikat `DrRecoveryGate::appKeyFingerprint()` dan dekripsi kolom `two_factor_*`). Seluruh secret runtime DR (`REDIS_PASSWORD`, `DRIVE_DR_STATE_HMAC_KEY`, `DRIVE_DR_JOURNAL_SIGNING_KEY`) serta `REVERB_APP_KEY`/`REVERB_APP_SECRET`/`NEXT_PUBLIC_REVERB_APP_KEY` baru sudah dirotasi dan terpasang di panel Environment Dokploy pada cutover 3 Desember 2026.
  2. **Jangan mengubah `compose.env` lewat SQL atau mengedit `.env` di disk VM 106** (`compose.env` terenkripsi `enc:v1:...` di DB Dokploy — selalu ubah lewat **Dokploy Web UI -> Environment**).
  3. **Custom Command & Mount DR Trust:** Proyek Dokploy (`NHopvCCPRWNefcpfD7PeK`) memakai `compose.command` eksplisit `compose -p bksdasuperapp-bksdasuperapp-einhoc --env-file .env -f docker-compose.dokploy.yml -f docker-compose.dr-trust.override.yml up -d --build --remove-orphans` dan 2 bind mount `ro` dari `/opt/bksda-dr-trust/registry` & `/opt/bksda-dr-trust/external` (jangan hapus direktori mountpoint kosong `/opt/bksda-dr-trust/registry/external`).
  4. **Semua perintah Artisan di container `backend` (Alpine)** wajib memakai `docker exec -u www-data` (`uid=82`), dan **`0` kunci privat/HMAC Zona 2** (`manifest.key`, `cutoff.key`, `private-keys.json`) boleh disimpan permanen di VM 106.

---

## 🔐 CATATAN WAJIB SEBELUM `git push` / PR / `merge` & REDEPLOY PRODUKSI

> [!CAUTION]
> **Ingatkan & pastikan hal ini setiap kali akan menjalankan `git push`, membuat PR, `merge`, atau redeploy ke produksi:**
>
> 1. **Jaga integritas secret & `APP_KEY` pada environment server produksi (Dokploy & VM Hermes):**
>    - Pastikan `APP_KEY` eksisting VM 106 **tidak berubah** pada redeploy normal, dan seluruh variabel `:?` wajib di `docker-compose.dokploy.yml` (`REDIS_PASSWORD`, `DRIVE_BUCKET=bksda`, `DRIVE_DR_STATE_HMAC_KEY`, `REVERB_APP_KEY`, `REVERB_APP_SECRET`, `NEXT_PUBLIC_REVERB_APP_KEY` identik dengan `REVERB_APP_KEY`, serta `DR_TRUST_*_PUBLIC_DIR`) tetap terisi di Dokploy Web UI sebelum redeploy.
>    - Bila memindahkan/memulai ulang `hermes-agent`, pastikan `POSTGRES_PASSWORD` dan `REDIS_PASSWORD` di `.env` VM 108 terisi.
> 2. **Verifikasi bucket policy RustFS:** Pastikan bucket policy RustFS untuk prefix `private/*` dan `surat-tugas/*` tidak memiliki akses *anonymous public read*.
> 3. **Detail SOP Rilis 13 Tahap:** Lihat `docs/operations/01-feature-delivery-and-release-pipeline.md` dan `docs/SECURITY_AUDIT_REPORT.md`.

---

## ⚠️ GIT WORKFLOW — WAJIB DIIKUTI SETIAP ISSUE

> **DILARANG SHORTCUT!** Setiap issue WAJIB mengikuti flow ini TANPA PENGECUALIAN:

```bash
# STEP 0 — Buat GitHub Issue (jika belum ada)
gh issue create --title "feat(module): nama issue" --body "deskripsi" --label "frontend" # atau backend

# STEP 1 — Ambil state terbaru & buat branch
git pull origin main
git checkout -b issue/XXX-nama-issue

# STEP 2 — Kerjakan kode sesuai spec di docs/issues/XXX-*.md

# STEP 3 — CEK IDE WARNINGS (WAJIB! 2-3x sebelum commit)
cd frontend; npm run lint -- --max-warnings=0   # wajib 0
cd frontend; npx tsc --noEmit                   # wajib 0 error
cd frontend; npm run build                       # wajib clean
# Periksa juga IDE Warning All di VS Code Problems tab (Ctrl+Shift+M)!
# Tailwind v4: bg-gradient-to-* → bg-linear-to-*, flex-shrink-0 → shrink-0, dll

# STEP 4 — Commit (HINDARI git add . — selalu specify folder)
git add frontend/src/components/ frontend/src/app/bmn/ # contoh
git commit -m "feat(module): deskripsi (#<nomor_gh_issue>)"

# STEP 5 — Push & PR
git push -u origin issue/XXX-nama-issue
gh pr create --title "feat(module): deskripsi (#XXX)" --body "Closes #<nomor_gh_issue>" --base main

# STEP 6 — Merge & cleanup (setelah PR di-test & di-approve)
gh pr merge <PR_NUMBER> --merge --delete-branch
git checkout main; git pull origin main

# STEP 7 — Update HANDOFF.md & progress.md lalu push
git add docs/HANDOFF.md docs/progress.md
git commit -m "docs: update HANDOFF.md and progress.md - issue #XXX selesai"
git push origin main
```

> ❌ **DILARANG** mulai mengerjakan issue tanpa `gh issue create` terlebih dahulu!
# 🔄 HANDOFF — Progress Tracker

> **TUJUAN FILE INI:**
> File ini adalah "memori" antar sesi chat AI.
> AI WAJIB membaca file ini di awal, dan meng-UPDATE file ini sebelum sesi berakhir.

---

## ⚠️ GIT WORKFLOW — WAJIB DIIKUTI SETIAP ISSUE

> **DILARANG SHORTCUT!** Setiap issue WAJIB mengikuti flow ini TANPA PENGECUALIAN:

```bash
# STEP 0 — Buat GitHub Issue (jika belum ada)
gh issue create --title "feat(module): nama issue" --body "deskripsi" --label "frontend" # atau backend

# STEP 1 — Ambil state terbaru & buat branch
git pull origin main
git checkout -b issue/XXX-nama-issue

# STEP 2 — Kerjakan kode sesuai spec di docs/issues/XXX-*.md

# STEP 3 — CEK IDE WARNINGS (WAJIB! 2-3x sebelum commit)
cd frontend; npm run lint -- --max-warnings=0   # wajib 0
cd frontend; npx tsc --noEmit                   # wajib 0 error
cd frontend; npm run build                       # wajib clean
# Periksa juga IDE Warning All di VS Code Problems tab (Ctrl+Shift+M)!
# Tailwind v4: bg-gradient-to-* → bg-linear-to-*, flex-shrink-0 → shrink-0, dll

# STEP 4 — Commit (HINDARI git add . — selalu specify folder)
git add frontend/src/components/ frontend/src/app/bmn/ # contoh
git commit -m "feat(module): deskripsi (#<nomor_gh_issue>)"

# STEP 5 — Push & PR
git push -u origin issue/XXX-nama-issue
gh pr create --title "feat(module): deskripsi (#XXX)" --body "Closes #<nomor_gh_issue>" --base main

# STEP 6 — Merge & cleanup (setelah PR di-test & di-approve)
gh pr merge <PR_NUMBER> --merge --delete-branch
git checkout main; git pull origin main

# STEP 7 — Update HANDOFF.md & progress.md lalu push
git add docs/HANDOFF.md docs/progress.md
git commit -m "docs: update HANDOFF.md and progress.md - issue #XXX selesai"
git push origin main
```

> ❌ **DILARANG** mulai mengerjakan issue tanpa `gh issue create` terlebih dahulu!
> ❌ **DILARANG** skip cek IDE warning — Tailwind v4 warnings **harus 0** sebelum commit!
> ❌ **DILARANG** commit langsung ke `main` tanpa PR!
> ❌ **DILARANG** `git add .` — selalu specify folder (`frontend/src/...` atau `backend/...`)!

---

## Status Saat Ini

- [x] **Stage 7 Unified Release Candidate (`7.1`–`7.7` + `R1`–`R8`, 27 November 2026 — `PRE-REGRESSION DOCS SYNCED · FASE 5/6: NOT AUTHORIZED · DR_INFRA_PENDING: OPEN · PRODUCTION READINESS: NOT READY / NO-GO · PRODUCTION DEPLOYMENT: NOT AUTHORIZED`)**: Penyatuan & remediasi Stage 7 pada worktree terisolasi `E:\bksda-superapp-stage7-sync` (`chore/stage7-prod-sync-check`, tanpa menyentuh `DESIGN.md`, `000002`, `000003`, `:5435`, `:9002`, `production-server`, maupun `origin`):
  - **`7.1` (`727f50e4`, `HISTORICAL_PASS`) & `7.2` (`b6ff389a`, `3722a84a`):** `2026_11_27_000003` Opsi A, ST↔Cuti 3-tier, bounded validator, `TargetEnvironmentGuard`, `.web.id`, & controlled merge `8` konflik + `12` auto-merge.
  - **Unified RC (`R1`–`R8`):** Migrasi aditif `000004`–`000006`, `R1` `online_checkpoint` vs `authoritative_incident_cutoff` (`drive:dr-deliver-journal` & `drive:dr-generate-manifest` menolak false `COMPLETE`/`--sign`), `R2` `flock` cross-process dual-interlock + fault tests, `R3` pending archive caps/crash-recovery/stale-job tests, `R4` backup/restore non-empty local staging (`archive-pending` + `archive-ops`), `R5` Reverb DR-lock (`reverb-dr-wrapper.sh`) + `user: www-data` + `service_healthy` pada `dokploy` (`always`) & `prodlike` (`unless-stopped`) + `docker exec -u www-data`, `R6` PG outbox concurrency, `R7` `idmwfp` detection + `trusted-runner-manifest.json`, preflight `SPJDIPA.xlsx`/`Folu.xlsx`, `DEC-06` Web-First + `OPTIONAL_BACKLOG`, serta `R8` revisi proposal `:5435` (`Q01`–`Q31` + `audit_ro_stage7` restricted views) & RustFS `:9002` (`s3:ListBucket`-only, `PROPOSAL_ONLY`).
  - Rincian & `Gate #1`–`#23` di [`docs/testing/drive-e2e/stage7-final-production-readiness-report.md`](testing/drive-e2e/stage7-final-production-readiness-report.md); hasil commit-bound final dicatat di laporan penerimaan eksternal (`CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`).
- [x] **BKSDA Drive Hybrid Full-Stack E2E Stage 6 — Remaining Remediation, DR Security Reconciliation, Quota/Audit UI & Full Regression (`6A`–`6H`, 26 November 2026 — `STAGE 6 COMPLETE · DR_INFRA_PENDING · PRODUCTION = NOT READY · STOP BEFORE STAGE 7`)**: Menyelesaikan seluruh 8 workstream Stage 6 dengan prinsip `/ponytail` dan `/security-audit` serta komitmen 3-role & IAM SSoT: **(6A)** `Employee::lockEmployeeAndUser()` (`kpg_employees -> users`) menutup defect `4D` `FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION` + CAS recovery codes `AuthController::login2Fa()` + `UserAccessChanged` (`Dispatchable`); **(6B)** `DriveFileValidator` streaming `\XMLReader` (`LIBXML_PARSEHUGE`, blokir XXE), guard null `.dbf`, `json_validate(..., 128)` dengan batas aman **`MAX_JSON_INSPECT_BYTES = 10 MiB` (`10.485.760 B`)** pada `memory_limit=128M` + `stage_timings` upload hingga `500 MiB`; **(6C Opsi A)** lock advisory PostgreSQL di `ArchiveOfficialDocument` + retensi arsip resmi cuti `DISETUJUI` (`is_locked_archive=true`) & perbaikan model `EmployeeLeaveRequest` pada `BackfillArchiveDocuments`; **(6D Opsi B)** fail-closed `DrRecoveryGate` + `EnforceDrRecoveryGate` (`503`) + guard `Queue::before`/scheduler + `php artisan drive:dr-reconcile` signed manifest (`7/7` penolakan manifest cacat, `11/11` fail-closed di DR `:5446`/`:9022`/`:8002`, `DR_INFRA_PENDING` untuk External WORM Security Journal Stage 7); **(6E)** `drive:migrate-stage3b` (`--keep-access-map`, hapus `manager` redudan & `office_admin` yatim, `MANUAL_REVIEW_REQUIRED`), `drive:migrate-dereporting-keys`, & `drive:reconcile-org-folders`; **(6F)** seluruh 4 pre-existing backend failures disembuhkan + prefix argumen ke-3 `throttle:` pada 6 modul; **(6G Opsi A)** mutasi kuota khusus Super Admin, `GET /api/drive/admin/quotas` read-only bagi Admin Kantor (`can_view_office_quota=true`, `can_manage_quota=false`, `PUT quota=403`), SQL filter/redaksi `GET /api/drive/admin/audit-logs`, modal UI `DriveQuotaModal.tsx` & `DriveAuditLogModal.tsx` terintegrasi di `/drive`, serta pembaruan 7 berkas uji kuota yang disetujui; **(6H Regresi Penuh Layer 1–4 Berurutan)** `phpunit.xml` **`692` tes (`690 PASS`, `2` PG-only skipped yang lulus `2/2` di `:5445`, `0 FAIL`)**, `DriveIntegrationE2E` `9/9`, `Stage3cAcceptanceE2E` `5/5`, `Stage6ArchiveRetentionAndBackfillE2eTest` `1/1`, `Stage6MigrationAndReconciliationE2eTest` `1/1`, `Stage5Layer4E2E` (`Concurrency 196 asersi`, `StorageResilience 300 asersi 500 MiB`, `FaultInjection 51`, `BackupRestoreDR 141`), `stage5-load-performance.cjs` `5->41 VU` (`0%` error), `tsc` & `eslint` exit `0`, `stage2-infra-smoke.cjs` `PASS`, **`stage4/run-stage4.cjs` `12/12` modular suites `PASS` (`50 PASS, 0 FAIL, 0 ERROR`, `TC-409-03` & `TC-412-01` `PASS`)**, `stage6-quota-audit-ui.cjs` `PASS: 1`, `scanIntegrity()` `clean: true` (`0` orphan DB/S3), `reconcileQuotas()` `consistent: true`, nol perubahan pada `DESIGN.md`/`Dockerfile`/`docker-compose.dokploy.yml`/`composer.json`/`package*.json` maupun `:5435`. Rincian pada [`docs/testing/drive-e2e/stage6-remediation-regression-report.md`](testing/drive-e2e/stage6-remediation-regression-report.md), [`07-dr-recovery-and-backup-runbook.md`](testing/drive-e2e/07-dr-recovery-and-backup-runbook.md), dan [`08-migration-and-reconciliation-runbook.md`](testing/drive-e2e/08-migration-and-reconciliation-runbook.md).
- [x] **BKSDA Drive Hybrid Full-Stack E2E Stage 5 — Concurrency, Performance, Fault Injection & Disaster Recovery (`Layer 4`, 26 November 2026 — `STAGE 5 COMPLETED / PRODUCTION = NOT READY / STOP BEFORE STAGE 6`)**: Menyelesaikan snapshot baseline pra-Stage 5 `stage4-post-reacceptance-snapshot` (empiris reconstructible `211/211`), revalidasi `22/22` `E2eSafetyGuard` across `4` profil (`INTEGRATION_E2E`, `PERFORMANCE_E2E`, `BROWSER_E2E`, `DISASTER_RECOVERY_E2E` — `Phase01EnvironmentPreflightTest` `20/20 PASS`), serta infrastruktur DR terisolasi (`bksda-e2e-db-dr:5446` `bksda_e2e_dr`, `bksda-e2e-rustfs-dr:9022` `bksda_e2e_dr_app_s3` bucket private `bksda-drive-e2e-dr` / `bksda-e2e-legacy-dr`, Laravel DR `:8002` via `e2e-dr-server-router.php` & `backend/.env.e2e.dr` ter-gitignore). Eksekusi empiris `Stage5Layer4E2E` (`4/4 PASS`, `526` assertions) + `stage5-load-performance.cjs`: **(1)** `Stage5ConcurrencyE2eTest` `35/36 PASS` multi-subprocess PHP + barrier + overlap PG `:5445`, mengungkap `1` defect P1 (`4D` `EmployeeAccessController::update()` TOCTOU split-brain resurrection); **(2)** HTTP load `5->41 VU` (`SINGLE_WORKER_HTTP_BASELINE`: `0%` error, `40/40` isolasi lintas-kantor bersih, `8` rate-limiter memblokir `429`), dengan `PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK` tercatat ke backlog; **(3)** Stream `1 KiB->500 MiB` + SHA-256 + `Range 206` (`1 GiB` = `SKIPPED_SAFETY_CEILING`), `47/47` format & `24/24` blokir, `50 MiB` validator matrix (`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION` + defect P1 `DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB` & `.dbf` null `TypeError`), presigned 5 TTL + `NOT_IMPLEMENTED` upload URL refresh; **(4)** Fault injection PG/RustFS/crash (`1` `BLOCKED` host disk-full), backup/active-skew, `8/8` fail-closed negative restore guard, RPO (`id=1081` absen), RTO (`8.99 s`), & `11/11` rekonsiliasi keamanan DR (mencatat `DR SECURITY RECONCILIATION REQUIREMENT GAP` sebagai blocker P1). Regresi penuh 9 suite berurutan pasca-edit: `0` regresi baru (`phpunit.xml`: `684` tes, `678 PASS`, tepat `4` existing non-Drive failures, `2` PG-only skipped yang `PASS` di `:5445`), `scanIntegrity()` `clean: true` (`0` orphan DB/S3), `reconcileQuotas()` `consistent: true`, `0` perubahan kode produk/`DESIGN.md`/package manifest. Rincian lengkap dan rekomendasi sizing runtime produksi tercantum pada [`docs/testing/drive-e2e/stage5-concurrency-performance-dr-report.md`](testing/drive-e2e/stage5-concurrency-performance-dr-report.md).
- [x] **BKSDA Drive Hybrid Full-Stack E2E Stage 1–4 + Centralized IAM SSoT + Stage 4 Targeted Remediation & Re-Acceptance (26 November 2026 — `ACCEPTED FOR STAGE 4 / STOP BEFORE STAGE 5`)**: Menyelesaikan infrastruktur E2E terisolasi (`:5445` PG, `:9012` RustFS, `:8001`, `:3001`, dev `:5435` & production tidak tersentuh), Centralized IAM Kepegawaian SSoT + 3-role (`Super Admin`, `Admin Kantor`, `User`, nol *Manager Resort*) pada `26` lokasi (`4` kantor, `14` resor, `8` ruangan Balai), serta remediasi seluruh cacat Stage 4 (`ST4-DEF-01` s.d. `ST4-DEF-07`, `DriveFileValidator` 47 format + blokir `.xml`/24 ext berbahaya, CSP `frame-src` env-aware, `exportCsv`/S3 key DeReporting dinamis + determinisme PG `orderBy('id')`). Master run `stage4_reaccept_20261126175800` lulus **12/12 suite** (`48 PASS, 0 FAIL, 0 ERROR, 1 KNOWN_DEFECT` `TC-409-03` cuti `DISETUJUI`, `6 NOT_IMPLEMENTED`, `1 PARTIALLY_IMPLEMENTED`, `2 BACKEND_ONLY`, `1 ENVIRONMENT_BLOCKER` Firefox `1555` `pdf_download` akibat `IDMan.exe` OS; WebKit `2370` `PASS` penuh termasuk download SHA-256/`PK`, `0` orphan DB/S3, kuota konsisten). Regresi pasca-edit final: `tsc` & `eslint` `0` error/warning; targeted SQLite `28/28` & `88/88`; PG `:5445` `Stage3cAcceptanceE2E` `5/5`, `DriveIntegrationE2E` `9/9`, `SuratTugasPostgresConcurrencyTest` `2/2`; full default PHPUnit `676` tes (`670 PASS`, `0` regresi baru, `4` untouched non-Drive Stage 6 failures, `2` PG-only skipped). **Status Produksi: `NOT YET PRODUCTION READY` (`STOP BEFORE STAGE 5`)**. Prasyarat Stage 5 (`e2e-db-dr:5446`, `e2e-rustfs-dr:9022`, load `5->41`) & Backlog Stage 6 (P1 retensi cuti `DISETUJUI`, `BackfillArchiveDocuments --module=cuti`, rekonsiliasi dev `:5435`, migrasi key S3 legacy DeReporting & `office_admin`, UI Quota/Audit, 4 non-Drive baseline test, 6 modul throttle unprefixed, serta konfirmasi `NEXT_PUBLIC_STORAGE_ORIGIN` sebelum deploy production) terdokumentasi lengkap pada [`docs/testing/drive-e2e/stage4-remediation-reacceptance-report.md`](testing/drive-e2e/stage4-remediation-reacceptance-report.md).

- [x] **Security Audit Putaran 1 s.d. 9 (`SEC-01` s.d. `SEC-74`) + `/ponytail-audit` (#1 s.d. #17) + Pemisahan Policy Dev LAN vs Production (22 November 2026)**: Audit keamanan sembilan putaran (*Claude Bug Hunter*, `/security-audit`, & *REA* `analyze_javascript_application`, termasuk Putaran 9 pada `frontend/src/lib/{utils.ts,bmn-media.ts,print-window.ts}`, `hermes-agent/assistant/src/{index.ts,conversation/stateMachine.ts,gateway/evolution.ts}`, dan `mobile/src/lib/files/{share.ts,documentSanitize.ts}`) disertai audit kompleksitas `/ponytail-audit` lintas seluruh monorepo menemukan dan memperbaiki **74 temuan terbukti** + **pembersihan bloat/duplikasi `/ponytail-audit`** ([`docs/SECURITY_AUDIT_REPORT.md`](SECURITY_AUDIT_REPORT.md)). Putaran 1–8 mengamankan Drive/KTP/Hermes/Keuangan/BMN/Inventory/CMS/Surat/Kepegawaian/DeReporting/Auth/Locations (`SEC-01`..`SEC-68`) beserta konsolidasi `SpreadsheetSanitizer` (#11), `FormatsSpjExcel` (#1), `VisumSpdDocument.tsx` -> `print-window.ts` (#12), dan `LikePattern` (#14) serta catatan split `MealAllowanceController`/`DriveController` (#13). Putaran 9 (`SEC-69`..`SEC-74` + `/ponytail-audit` #15/#16/#17) menambahkan: pembatasan origin `localhost`/HTTP plaintext/port wildcard di `cors.php` & `sanctum.php` saat `APP_ENV=production` (`SEC-69`); wajib `ensureCmsAdmin()` pada bacaan `index()`/`show()` CMS, GET-purity `WebsiteController::show()`, guard UUID/integer `tahun` bebas `22P02`, dan `throttle:120,1` endpoint publik CMS & `/public-forms/{slug}` (`SEC-70`); pemulihan `activeEmployeeRule()` pada ST non-draft di `AssignmentLetterRequest`, eliminasi `$request->input()` mentah, `LikePattern` di `AssignmentLetterController`, & header ketat `myDownload()` (`SEC-71`); guard tabrakan WhatsApp pegawai aktif & unik email case-insensitive di `AuthController::updateProfile()` serta guard `is_string($raw)` + batas IP di `RateLimiter::for('login')` (`SEC-72`); blokir SSRF lanjutan geotag BMN (desimal/hex/octal/`::ffff:`/trailing-dot/userinfo), masking error & batas upload/loan BMN (`LoanService` `DomainException`), `throttle:60,1` & `DomainException` Inventory, serta konsolidasi sisa `LikePattern` termasuk `MobileDashboardController`, `LeaveTypeController`, `StTaskTypeController`, & `StExpenseTemplateService` (`/ponytail-audit` #16 + pencatatan rule pegawai aktif/TMT bersama #17) (`SEC-73`); serta penghapusan cabang eksperimental `Element.prototype.setHTML` + pengetatan YouTube `new URL()`/URI DOMPurify di `frontend/src/lib/utils.ts` (`/ponytail-audit` #15), sanitasi nama file & `noopener noreferrer` pada unduhan web `mobile/src/lib/files/share.ts`, dan `encodeURIComponent(instanceName)`, validasi JID/panjang pesan, serta alur konfirmasi `AWAITING_ST_CONFIRMATION` atomik (`compareDelete`) pada `hermes-agent` (`SEC-74`). Verifikasi akhir Putaran 9: `php -l` 30 berkas PHP 0 error, `frontend/` `npx tsc --noEmit` keluar kode `0`, Hermes TS (`@types/node` lokal) `FILTERED_DIAGNOSTICS=0` (tanpa `hermes-agent/assistant/node_modules`), Jest `mobile/src/lib/files/__tests__/share.test.ts` lulus **11/11** (`8.698 s`), dan 14 suite PHPUnit keamanan/modul (`Pass9SecurityAuditTest` + 13 suite regresi) lulus **225/225** (2.365 asersi, 47.262 ms). **Ingat checklist wajib sebelum `git push`/PR/`merge`/redeploy di bagian paling atas berkas ini.**
- [x] Phase 222: BMN Granular RBAC & Proteksi Unit Kerja. Mengunci pembuatan Unit Kerja baru hanya untuk Super Admin (ditolak 403 untuk Admin di `LocationController.php` dan di-hide di `bmn/settings/page.tsx`), mengunci hapus permanen aset `bmn.asset.force_delete` murni untuk Super Admin, mengaktifkan mode Read-Only menyeluruh untuk user biasa di seluruh modul BMN (`/bmn/assets`, `/bmn/loans`, `/bmn/auction-candidates`, `/bmn/auction-batches`, `/bmn/settings`), memproteksi endpoint transisi lelang dengan middleware `permission:bmn.auction.update`, serta memperbaiki fallback permission pada `useRole.ts` dan `User.php`. Unit test (9/9) & Feature test (7/7) lulus 100%, tsc 0 error.
- [x] Issue #436: Secure Private Storage for Vehicle Documents. PR #436 merged ke `main` (commit `aa18730`). Mengamankan file dokumen kendaraan sensitif (BPKB/STNK) dengan menyimpannya di folder private `private/bmn-documents/`, memblokir akses langsung di Nginx, dan membatasi akses inline preview/view ke pengguna terautentikasi lewat endpoint `/api/bmn/assets/{id}/photo/{type}/view` dengan pengecekan hak akses `bmn.view`. Validasi linter, tsc, dan build pass.
- [x] Issue #434: Descriptive Audit Logging for Observability. PR #435 merged ke `main` (commit `8c0d29c`). Menambahkan pemetaan aksi otomatis `determineAction` pada `AuditLogMiddleware.php` untuk melacak aktivitas sensitif (seperti soft deletes, bulk actions BMN, perubahan wewenang hak akses, login sukses/gagal) dan menyimpannya sebagai properti `_action` di dalam JSON payload. Validasi PHP linter, lint, tsc, dan build pass.
- [x] Issue #432: Secure Private Storage Folders. PR #433 merged ke `main` (commit `9ebe98f`). Mengkonfigurasi filter Nginx di `nginx.conf` untuk memblokir (`403 Forbidden`) akses langsung eksternal ke folder `/storage/private/dereporting/` dan `/storage/surat-tugas/`, sehingga dokumen rahasia hanya dapat diakses secara streaming melalui Laravel controller yang terautentikasi. Validasi docker compose config, lint, tsc, dan build pass.
- [x] Issue #430: Enforce Content Security Policy (CSP). PR #431 merged ke `main` (commit `1cdd77d`). Mengaktifkan enforce mode pada CSP di `next.config.ts` (mengubah header key dari `Content-Security-Policy-Report-Only` menjadi `Content-Security-Policy`) untuk memblokir script/sumber daya tidak sah secara aktif di production. Validasi tsc, lint, dan build pass.
- [x] Issue #427 (Follow-up): Local Dev CSRF Proxy & Production Cookie Fix. PR #429 merged ke `main` (commit `a74c0ef`). Menyelesaikan error CSRF di development via Next.js proxy rewrites, serta mengatasi session expired langsung di production dengan mengkonfigurasi Sanctum stateful domains, CORS allowed origins, secure cookies, dan session domain secara tepat.
- [x] Issue #427: SPA CSRF Token Fix. PR #428 squash merged ke `main` (commit `a2d221a`). Menyelesaikan error `419 CSRF token mismatch` pada login SPA lintas asal dengan secara manual melampirkan header `X-XSRF-TOKEN` ke request interceptor Axios di `api.ts`. Validasi tsc, lint, dan build pass.
- [x] Issue #425: Migrasi Auth ke Sanctum SPA HttpOnly Cookie Authentication (Fase 3). PR #426 squash merged ke `main` (commit `80072f0`). Mendaftarkan `$middleware->statefulApi()` di backend, mengaktifkan `sanctum/csrf-cookie` di CORS, memicu session cookie di `AuthController.php`, dan memperbarui frontend (`login/page.tsx`, `auth-store.ts`, `proxy.ts`) untuk mengambil cookie CSRF terlebih dahulu serta melacak status otentikasi melalui cookie `bksda_logged_in` alih-alih token mentah di browser storage. Validasi tsc, lint, dan build pass.
- [x] Issue #423: Implementasi BMN Granular Permissions (Fase 4). PR #424 squash merged ke `main` (commit `4774492`). Menambahkan kolom `permissions` (JSON) ke tabel `users`, membuat middleware `CheckPermission` untuk autentikasi API BMN granular, dan menambahkan checklist izin BMN di form akses pegawai `EmployeeAccessSheet.tsx`. Modul BMN sepenuhnya terlindungi oleh izin granular (view, create, update, dispose, force_delete, import.review, import.approve, document.generate, document.delete, document.history.view) baik di frontend maupun backend. Validasi tsc, lint, dan build pass.
- [x] Issue #402: Generate BA Pemakaian BMN per pegawai di `/bmn/reports`. PR #403 squash merged ke `main` (commit `2d02cbe`). Backend menambah tabel `bmn_usage_agreements` + API `GET/POST/DELETE /api/bmn/usage-agreements` dan snapshot pihak pertama/pihak kedua/aset. Frontend `/bmn/reports` dirombak menjadi workspace bertab: `Export Laporan`, `Generate Dokumen`, dan `Riwayat Dokumen` yang fully functional.
- [x] Issue #400: Rombak layout dokumentasi foto detail aset BMN. PR #401 squash merged ke `main` (commit `6c7f1fd`) dan deployed ke Dokploy. Slot utama sekarang `Foto Geotag`, `Tampak Depan` (kolom baru `foto_depan_path`), `Tampak Belakang`, `Tampak Kiri`, `Tampak Kanan`. Di bawah `Tampak Depan` ada input manual lokasi/ruangan barang yang menyimpan ke `lokasi_spesifik`; tidak auto-fill dari `lokasi_ruang/resor`. Migration `foto_depan_path` sudah applied. VPS tambah swap 2GB. Smoke test via IP baru `15.134.31.68` clean; DNS masih perlu update A record dari `15.135.114.1` ke `15.134.31.68`.
- [x] Issue #398: BMN Import Review approve per changed field. PR #399 squash merged ke `main` (commit `cc2f84f`). Backend tambah `toggle-field-selection`; approve hanya apply kolom `changed_fields[field].selected !== false` dan mencatat history hanya untuk field yang di-apply; frontend tambah checkbox per kolom diff + indikator `Kolom disetujui: X/Y`. Validasi clean: PHP syntax, route:list, eslint 0 warning, tsc, build 59/59. Belum deploy production.
- [x] Create GitHub issue #334 for BMN Aset Akan Di Lelang and BA Koreksi Kondisi document workflow.
- [x] Add BMN sidebar route `/bmn/auction-candidates` for Rusak Berat assets with search, pagination, bulk select, and process/print document flow.
- [x] Generate BA Koreksi Perubahan Kondisi BMN preview/print using `header-terbaru.png`, tuned A4 margins, two-page print output, and lampiran table layout.
- [x] Align ST Builder NIP and tembusan font size with the main letter font for FOLU and non-FOLU layouts.
- [x] Commit, PR, merge issue #334.
- [x] Deploy issue #334 to SSH production server.
- [x] Issue #336: Add reorder panel for selected assets in auction-candidates page (drag-and-drop + ↑↓ buttons, no_polisi shown if available). PR #337 merged to main.
- [x] Issue #338: Add SK Penghentian Penggunaan BMN document (KOP+Menimbang+Mengingat, MEMUTUSKAN+TTD+Tembusan, Lampiran tabel). Branch `issue/338-sk-penghentian-bmn` siap PR.
- [x] Issue #338: Fix print layout SK Penghentian — margin bawah semua halaman untuk BSrE footer, Mengingat paginate per nomor, TTD/tembusan rapi, dan lampiran paginate stabil.
- [x] Issue #338: PR #339 merged ke `main` (merge commit `1ddfb1a`). Deploy ke SSH ditunda.
- [x] Issue #340: Refactor auction-candidates page into smaller components. PR #341 merged.
- [x] Issue #342: Editable BA builder + toggle BA/SK visibility + editable KAP field. PR #343 merged.
- [x] Issue #344: BA Koreksi lampiran pagination + margin bawah. PR #345 merged ke `main` (merge commit `db598ca`); branch `issue/344-ba-lampiran-pagination` deleted.
- [x] Issue #346: Widen TTD spacing in BA and SK documents (vertical spacing around `${ttd_pengirim}` placeholder). PR #347 merged ke `main` (merge commit `fa24541`).
- [x] Issue #348: Align colons in SK Ditetapkan/Pada tanggal block. PR #349 merged ke `main` (merge commit `b29e5f5`).
- [x] Issue #350: Add SK Builder panel beside SK preview (Menimbang/Mengingat/Memutuskan/Tembusan editable + Kepala Balai picker dari kepegawaian). PR #351 merged ke `main` (merge commit `b833a20`).
- [x] Issue #352: Add continuation words at page breaks in SK document. Branch `issue/352-sk-continuation-words` siap PR/merge.
- [x] Issue #354: Add SK Panitia Penghapusan BMN document. PR #355 merged ke `main` (merge commit `c353bee`); remote branch deleted.
- [x] Issue #356: Add 5 supporting documents for auction candidates (SPTJ Nilai Limit, SPTJM, SP Tidak Ganggu Tugas, SK Kebenaran Dokumen, BA Pemeriksaan BMN). PR #357 merged ke `main` (merge commit `1b88d7c`); remote branch deleted.
- [x] Issue #358: Add `no_mesin` field for motor vehicles with no_polisi (migration + model + resource + request + UI conditional + auto-fill SK Kebenaran). PR #359 merged ke `main` (merge commit `bed9cce`); remote branch deleted.
- [x] Issue #361: Add lampiran with asset table and dual-column TTD to BA Pemeriksaan document. PR #362 merged ke `main` (merge commit `6b2ac4a`); remote branch deleted.
- [x] Issue #360: Add Apply BMN Penghapusan template button to ST builder (one-click preset Menimbang + Dasar + Klasifikasi + Untuk freeform). PR #363 merged ke `main` (merge commit `270394d`); remote branch deleted.
- [ ] Issue #364: Generate ST Pemeriksaan button on auction-candidates redirects to ST create with prefilled template. **WIP — siap testing user. Branch `issue/364-generate-st-pemeriksaan` pushed.**
- [x] Issue #365: Refactor auction-candidates page.tsx (1184 → 288 lines) into hooks + section components. PR #366 merged ke `main` (merge commit `d90a519`); remote branch deleted.
- [x] Issue #364: Finalize BMN Penghapusan template state (independent templateType from sumberDana, top-of-sidebar Apply/Reset card, list badge). PR #367 merged ke `main` (merge commit `560f752`); remote branch deleted.
- [x] Issue #364: Finalize BMN Penghapusan template state (independent templateType from sumberDana, top-of-sidebar Apply/Reset card, list badge). PR #367 merged ke `main` (merge commit `560f752`); remote branch deleted.
- [x] Issue #368: Cleanup auction-candidates layout (PageHeader simplified, DocumentActions card baru, DocumentNumberInputs collapsible, SelectedAssetsBanner Cetak-only) + fix bug Total Rusak Berat (dedicated count query). PR #369 merged ke `main` (merge commit `e2dee79`); remote branch deleted.
- [x] **Production Deploy Batch (2026-05-23)**: Server pulled main `60151b2 → e2dee79` (39 commit batch: #346, #348, #350, #352, #354, #356, #358, #360, #361, #364, #365, #368). Backend + frontend rebuilt. Migrations applied: #358 `no_mesin`, #364 `template_type`. Production healthy: login HTTP 200, /bmn/auction-candidates HTTP 307 (protected, expected).
- [x] Issue #370: Add SK Tim Penilai (Panitia Penaksir Harga BMN) document with print pagination (continuation words, BSrE safe area). PR #371 merged ke `main` (merge commit `5a9a9de`); remote branch deleted.
- [x] Issue #372: Add Nota Dinas KSDAE and Surat Permohonan KPKNL documents (2-page each: portrait + landscape lampiran). PR #373 merged ke `main` (merge commit `abecc91`); remote branch deleted.
- [x] Issue #374: Align Surat Permohonan KPKNL page 1 print content + Nota Dinas/KPKNL landscape lampiran pagination. PR #375 merged ke `main` (merge commit `776722a`); remote branch deleted.
- [x] Issue #376: Add Kertas Kerja Analisis Nilai Taksiran BMN per selected auction asset. PR #377 merged ke `main` (merge commit `878a311`); remote branch deleted.
- [x] Issue #378: Make BA Pemeriksaan lampiran landscape and paginate final TTD page. PR #379 merged ke `main` (merge commit `550944f`); remote branch deleted; deployed to production.
- [x] **Production Deploy Batch (2026-05-27)**: Server pulled main `e2dee79 -> 550944f` (issue #370, #372, #374, #376, #378). Frontend rebuilt/recreated. Production healthy: login HTTP 200, `/bmn/auction-candidates` HTTP 307 (protected, expected).
- [x] Issue #380: Change KOP `header-new.png → header-terbaru.png` for 4 documents (BA Pemeriksaan, SK Kebenaran, KPKNL, Nota Dinas) + unify nomor format with `/B/` for SK Penghentian/Panitia + make KAP editable for all 11 documents (default `KAP.06.01`, special `KAP.05.01` for SK Penghentian/Panitia) + clear all default numbers. PR #381 merged ke `main` (merge commit `79a4278`); remote branch deleted.
- [x] Issue #382: Add global Kepala Balai picker at `/bmn/auction-candidates` (sorted alpha dropdown from kepegawaian API, auto-UPPERCASE name + auto-format NIP) + replace hardcoded BA Koreksi name/NIP + change default to mixed case `M. ARI WIBAWANTO, S.Hut., M.Sc.`. PR #383 merged ke `main` (merge commit `94f9a19`); remote branch deleted.
- [x] Issue #384: Add "Beda Hari" template for ST Builder + Create. PR #385 merged ke `main` (merge commit `f8b6d56`); remote branch deleted. Dropdown 3 template (Default, Penghapusan BMN, Beda Hari). Saat Beda Hari aktif: field "Kepada" jadi "Daftar nama terlampir.", input tanggal global di-hide diganti banner info, tiap pegawai dapet input tanggal mulai/selesai sendiri, halaman 2 lampiran auto-generate (meta + tabel 4 kolom + TTD Kepala Balai). Print PDF lampiran sudah di-fine-tune: konten naik, meta digeser kiri, posisi TTD mengikuti halaman 1, tabel fixed-layout, kolom Nama/NIP diperbesar, tanggal nowrap.
- [x] Issue #386: Add searchable ST Penandatangan picker + persist signer fields. PR #387 merged ke `main` (merge commit `ac6f5d9`); remote branch deleted. ST Create dan Builder edit sekarang bisa cari pegawai penandatangan dari API kepegawaian, auto-fill nama/NIP, tetap editable manual, default tetap `M. Ari Wibawanto, S.Hut., M.Sc.` / `19740514 199903 1 001`. Backend tambah migration `penandatangan_nama` + `penandatangan_nip`.
- [x] **Production Deploy Batch (2026-05-28)**: Server pulled main `550944f -> 7d5212b` (issue #380, #382, #384, #386 + docs). Backend + frontend rebuilt/recreated. Migration applied: #386 `2026_05_28_161500_add_penandatangan_to_st_assignment_letters_table.php` (`penandatangan_nama`, `penandatangan_nip`). Production healthy: login HTTP 200, `/bmn/auction-candidates` HTTP 307 redirect ke `/login` (protected, expected).
- [x] Issue #396: Security hardening menyeluruh hasil audit. PR #397 merged ke `main` (commit `6c06307`).
- [x] Issue #394: Refactor modul BMN auction-candidates. PR #395 merged ke `main` (commit `057a575`).
- [x] Issue #392: Refactor modul kepegawaian. PR #393 merged ke `main` (commit `f326ed3`).
- [x] Issue #390: Make ST Builder Untuk items editable + one-day activity task type. PR #391 merged ke `main` (commit `de9da95`).
- [x] Issue #388: Add PLH template for ST Builder. PR #389 merged ke `main` (commit `ad179a9`).
- [x] Issue #386: Searchable ST Penandatangan picker. PR #387 merged ke `main` (commit `ac6f5d9`).
- [x] Issue #384: Add Beda Hari template for ST Builder. PR #385 merged ke `main` (commit `f8b6d56`).
- [x] Issue #382: Add global Kepala Balai picker. PR #383 merged ke `main` (commit `94f9a19`).
- [x] Issue #380: KOP unification + editable KAP. PR #381 merged ke `main` (commit `79a4278`).
- [x] Issue #378: BA Pemeriksaan landscape. PR #379 merged ke `main` (commit `550944f`).
- [x] Issue #376: Kertas Kerja Analisis Nilai Taksiran. PR #377 merged ke `main` (commit `878a311`).
- [x] Issue #374: Align Surat Permohonan KPKNL. PR #375 merged ke `main` (commit `776722a`).
- [x] Issue #372: Add Nota Dinas KSDAE and Surat Permohonan KPKNL. PR #373 merged ke `main` (commit `abecc91`).
- [x] Issue #370: Add SK Tim Penilai. PR #371 merged ke `main` (commit `5a9a9de`).
- [x] Issue #368: Cleanup auction-candidates layout. PR #369 merged ke `main` (commit `e2dee79`).
- [x] Issue #364: Finalize BMN Penghapusan template. PR #367 merged ke `main` (commit `560f752`).
- [x] Issue #365: Refactor auction-candidates page. PR #366 merged ke `main` (commit `d90a519`).
- [x] Issue #360: Add Apply BMN Penghapusan template button. PR #363 merged ke `main` (commit `270394d`).
- [x] Issue #361: Add lampiran with asset table to BA Pemeriksaan. PR #362 merged ke `main` (commit `6b2ac4a`).
- [x] Issue #358: Add `no_mesin` field. PR #359 merged ke `main` (commit `bed9cce`).
- [x] Issue #356: Add 5 supporting documents. PR #357 merged ke `main` (commit `1b88d7c`).
- [x] Issue #354: Add SK Panitia Penghapusan BMN. PR #355 merged ke `main` (commit `c353bee`).
- [x] Issue #352: Add continuation words in SK. PR #353 (ready).
- [x] Issue #350: Add SK Builder panel. PR #351 merged ke `main` (commit `b833a20`).
- [x] Issue #348: Align colons in SK. PR #349 merged ke `main` (commit `b29e5f5`).
- [x] Issue #346: Widen TTD spacing. PR #347 merged ke `main` (commit `fa24541`).
- [x] Issue #344: BA Koreksi lampiran pagination. PR #345 merged ke `main` (commit `db598ca`).
- [x] Issue #342: Editable BA builder. PR #343 merged ke `main`.
- [x] Issue #340: Refactor auction-candidates components. PR #341 merged ke `main`.
- [x] Issue #338: Add SK Penghentian Penggunaan BMN. PR #339 merged ke `main` (commit `1ddfb1a`).
- [x] Issue #336: Add reorder panel. PR #337 merged ke `main`.
- [x] Issue #334: BMN Aset Akan Di Lelang workflow. PR merged ke `main`.
- [x] **Migrasi VPS ke Dokploy (Selesai)**:
  - [x] Backup data & Wipe VPS.
  - [x] Install Dokploy, setup domain, HTTPS, & DNS.
  - [x] Restore database, application via Docker Compose, rustfs files.
  - [x] Deploy, smoke test, & cleanup.

| Field | Value |
|-------|-------|
| **Issue Terakhir Selesai** | BMN Vehicle Document Uploads (BPKB & STNK) |
| **Issue Sedang Dikerjakan** | - |
| **Branch Aktif** | main |
| **Commit Terakhir di Main** | (PR merge commit) |
| **Commit Production Server** | Dokploy compose auto-build |
| **Status** | Local tests & linting verified. BPKB/STNK uploads with multi-page preview and secure streaming functional. |
| **Model Terakhir** | Antigravity |
| **Timestamp** | 2026-06-22T09:55:00+08:00 |

### Issue #358 Summary:
- [x] Migration `2026_05_22_163000_add_no_mesin_to_bmn_assets_table.php` — kolom `no_mesin` nullable string `after('no_stnk')`.
- [x] `Asset` model `$fillable` + `AssetResource` (expose) + `UpdateAssetRequest` validation.
- [x] Frontend `bmn/assets/[id]/page.tsx` — `EditableRow` + `DetailRow` "No Mesin" conditional render (mirror pattern `no_rangka`).
- [x] `AuctionAsset` interface ditambah `no_mesin?: string | null`.
- [x] `SkKebenaranDokumenDocument.tsx` kolom Nomor Mesin auto-fill dari `asset.no_mesin || ""` (tetap editable inline).
- [x] Local DB migration applied (127.09ms).
- [x] Validation clean: `php -l`, `npx eslint --max-warnings=0`, `npx tsc --noEmit`, `npm run build`.

### Issue #356 Summary:
- [x] Tambah 5 dokumen pendukung lelang BMN di `/bmn/auction-candidates`.
- [x] **Surat Pernyataan Tanggung Jawab Nilai Limit** (`SM.41/K.18/TU/KAP.06.01/MM/YYYY`) — pernyataan kebenaran nilai limit penjualan.
- [x] **Surat Pernyataan Tanggung Jawab Mutlak / SPTJM** (`SPTJM.202/K.18/TU/KAP.06.01/MM/YYYY`) — pernyataan tanggung jawab mutlak atas usulan pemindahtanganan.
- [x] **Surat Pernyataan Tidak Mengganggu Kelancaran Tugas** (`SM.40/K.18/TU/KAP.06.01/MM/YYYY`) — pernyataan bahwa pemindahtanganan tidak ganggu tugas dinas.
- [x] **SK Kebenaran Fotokopi Dokumen Kepemilikan** (`KT.200/K.18/TU/KAP.06.01/MM/YYYY`) — tabel 6 kolom (No, Nomor Dokumen, Merk/Tipe, Nomor Mesin, Nomor Rangka, Nomor Polisi). Kolom editable inline. Mapping dari `no_identitas`, `merk_tipe`, `no_rangka`, `no_polisi`. Nomor Mesin default kosong (belum ada di DB).
- [x] **BA Pemeriksaan BMN** (`BA.158/K.18/TU/KAP.06.01/MM/YYYY`) — daftar 4 pemeriksa default editable (DHENY MARDIONO, HERYANTO SUMANBOWO, HARDI PURNAMA, TEGAR ANUGRAH), select pegawai dari API `/kepegawaian/employees/select`, input Nomor ST + Tanggal ST, spelled date, **tanpa TTD Kepala Balai**.
- [x] Pattern reuse: `SkPenghentianDocument` style — KOP `header-new.png`, Bookman Old Style 11pt, A4 dengan margin bottom 28mm untuk BSrE.
- [x] Tombol di action bar dan banner: blue (SPTJ Limit), purple (SPTJM), pink (SP Tugas), cyan (SK Kebenaran), orange (BA Pemeriksaan).
- [x] Validasi clean: `npm run lint --max-warnings=0`, `npx tsc --noEmit`, `npm run build` (59/59 static pages).

### Issue #354 Summary:
- [x] Tambah dokumen SK Panitia Penghapusan BMN di `/bmn/auction-candidates`.
- [x] Tambah defaults `sk-panitia-defaults.ts` untuk Menimbang, Mengingat, Memutuskan, Tembusan, dan Susunan Panitia.
- [x] Tambah susunan panitia editable dengan employee search dari `/kepegawaian/employees/select`.
- [x] Default nomor 1 lampiran adalah Kepala Balai `M. ARI WIBAWANTO, S.HUT., M.SC.` sebagai `Penanggung Jawab`.
- [x] Judul halaman 1 menampilkan `PADA BALAI KONSERVASI SUMBER DAYA ALAM KALIMANTAN TIMUR`.
- [x] Lampiran panitia memecah `Kalimantan Timur` ke baris bawah pada jabatan Kepala Balai.
- [x] Pagination SK Panitia memakai safe area BSrE/BSSN, continuation words, dan margin top halaman lanjutan.
- [x] `KETIGA + TTD + Tembusan` tetap satu group supaya TTD tidak jatuh sendiri tanpa kalimat pengantar.
- [x] Sub-item `a/b/c/d` di `KEDUA` dirender grid agar alignment stabil.
- [x] Full validation clean: `npm run lint -- --max-warnings=0`, `npx tsc --noEmit`, `npm run build`, `git diff --check`.

### Next Steps:
- [x] Issue #390 (ST Builder Untuk items editable) merged + deployed ke SSH production.
- [ ] (Opsional) Manual browser smoke test pada production untuk fitur #388 (PLH) + #390 (Untuk editable + one-day activity).

---

**UPDATE SESI ANTIGRAVITY (2026-06-22 - BMN Vehicle Document Uploads MERGED):**
- **Status**: SELESAI & MERGED. Fitur upload dokumen kendaraan (BPKB & STNK) berupa file PDF/Gambar untuk aset BMN berjenis Alat Angkutan Bermotor telah diimplementasikan lengkap baik di backend maupun frontend.
- **Implementasi**:
  - **Backend**: Membuat migrasi kolom dokumen kendaraan, controller `AssetDocumentController` untuk CRUD dokumen secara aman di private storage, `PdfPreviewService` menggunakan `pdftoppm` (poppler-utils) untuk generate preview dari halaman pertama PDF menjadi JPEG, dan `VehicleDocumentPathService` untuk standardisasi file path. Menambahkan `poppler-utils` di `Dockerfile`.
  - **Frontend**: Menambahkan BPKB/STNK cards di `PhotoGallery` dan `AssetDetail`, serta overlay pratinjau multi-halaman lewat Lightbox.
  - **Bug Fix**: Memperbaiki issue pratinjau broken page 2, 3, 4 dengan membuat `referrerPolicy` pada tag Lightbox `<img>` menjadi kondisional (`no-referrer` hanya untuk Google Drive, dan `undefined` untuk local backend agar header `Referer` terkirim untuk autentikasi Sanctum).
- **Validation**: `npx tsc --noEmit` & `npm run lint` clean. `php artisan test` clean (14 tests passed).

---

**UPDATE SESI CLAUDE (2026-05-29 - Issue #390 MERGED + DEPLOYED):**
- **Status**: MERGED + DEPLOYED. PR #391 merged ke `main` (merge commit `de9da95`). Remote branch deleted. Production server pulled `7d5212b -> de9da95`, backend + frontend rebuilt/recreated, no migrations needed. Production healthy.
- **GitHub**:
  - Issue: #390 `feat(kepegawaian): make ST Builder Untuk items editable`
  - PR: #391 merged → merge commit `de9da95`
  - Branch: `issue/390-st-builder-untuk-items` (deleted local + remote)
- **Implementation summary** (9 commits di branch sebelum merged, dikerjakan oleh AI Codex):
  - **Editable Untuk items**: dynamic list dengan add/remove, mirror behavior dari Menimbang/Dasar.
  - **Editor placement**: dipindah ke bawah input tanggal di sidebar.
  - **One-day activity task type**: task type baru untuk kegiatan 1 hari.
  - **Auto-detect same-date** tasks sebagai one-day di builder.
  - **Skip auto biaya** untuk one-day tasks.
  - **Journey fields tetap editable** untuk same-date tasks (asal/tujuan).
  - **Biaya line editable**: biaya sekarang masuk ke untuk items dan editable, bukan auto-generated lagi.
  - **Persist via `maksud_tujuan`**: custom Untuk items disimpan di `maksud_tujuan` dan diparse saat re-open ST.
- **Files modified (2)**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx` (+296/-46)
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx` (+19/-3)
  - Total: +293 / -55 lines
- **Validation** (sebelum merge):
  - `npm run lint -- --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean
- **Production deploy steps (oleh Claude Sonnet 4.5)**:
  1. SSH ke `ec2-user@15.135.114.1` — pulled `7d5212b -> de9da95` (8 files, +968/-97 termasuk #388 yang sebelumnya belum deploy).
  2. `docker-compose build backend frontend` — both images rebuilt successfully.
  3. `docker-compose up -d backend frontend` — containers recreated.
  4. `php artisan migrate --force` → `Nothing to migrate`.
  5. Container status: `bksda-backend` Up, `bksda-frontend` Up, others Up 10-11 days.
  6. Production health: `https://bksdakaltim.net/login` → HTTP 200.
- **Catatan**: Issue #388 (PLH template) yang sebelumnya merged tapi belum di-deploy ikut ke-deploy bersamaan di batch ini.

---

**UPDATE SESI CODEX (2026-05-29 - Issue #388 MERGED):**
- Issue #388 selesai: commit `b10af55`, PR #389 merged ke `main` pada merge commit `ad179a9`.
- Remote branch `issue/388-st-plh-template` sudah dihapus/pruned.
- Tidak ada deploy/push ke SSH production sesuai instruksi user.
- Perbaikan akhir setelah user test: tombol Inbox reuse draft PLH existing, draft PLH menyimpan nomor/kode/tanggal surat, auto-select pegawai PLH stabil saat query pegawai lambat.
- Validation clean: `npm run lint -- --max-warnings=0`, `npx tsc --noEmit`, `npm run build`, `php -l` controller/request.
- Next issue yang akan dibuat: item "Untuk" di ST Builder harus bisa ditambah/dikurangi seperti Menimbang dan Dasar.


**UPDATE SESI CODEX (2026-05-28 - Issue #384 SELESAI: ST "Beda Hari" template):**
- **Status**: MERGED + DEPLOYED (PR #385 -> `f8b6d56`) ke `main`. Remote branch `issue/384-st-template-beda-hari` deleted. Production app commit setelah batch deploy: `7d5212b`.
- **GitHub**:
  - Issue: #384 `feat(kepegawaian): add Beda Hari template for ST Builder with attached daftar pegawai` (closed)
  - PR: #385 merged -> merge commit `f8b6d56`
- **Summary**: Dropdown template ST sekarang punya Default, Penghapusan BMN, dan Beda Hari. Mode Beda Hari mengubah Kepada menjadi "Daftar nama terlampir.", menyembunyikan tanggal global, menambahkan tanggal per pegawai, menghitung rentang Untuk dari MIN/MAX tanggal pegawai, dan membuat halaman lampiran otomatis.
- **Print final**: lampiran PDF sudah di-fine-tune: halaman naik, meta `Lampiran/Nomor/Tanggal` digeser kiri, TTD Kepala Balai mengikuti posisi halaman 1, tabel fixed-layout, kolom Nama/NIP diperbesar, tanggal nowrap untuk bulan panjang seperti September.
- **Production deploy**: included in 2026-05-28 batch deploy (`550944f` -> `7d5212b`), frontend rebuilt/recreated, production health checks passed.
- **Validation clean**:
  - `npm run lint -- --max-warnings=0`
  - `npx tsc --noEmit`
  - `npm run build` (59/59 static pages)
- **Catatan**: `employeeDates` masih state frontend; persist backend bisa jadi issue terpisah kalau dibutuhkan.

---
**UPDATE SESI CODEX (2026-05-28 - Issue #386 SELESAI: Searchable ST Penandatangan picker):**
- **Status**: MERGED + DEPLOYED (PR #387 -> `ac6f5d9`) ke `main`. Remote branch `issue/386-editable-st-penandatangan` deleted. Production app commit setelah batch deploy: `7d5212b`.
- **GitHub**:
  - Issue: #386 `feat(kepegawaian): make ST penandatangan editable` (closed)
  - PR: #387 merged -> merge commit `ac6f5d9`
- **Summary**: Section Penandatangan di ST Create dan ST Builder edit sekarang punya search pegawai dari API `/kepegawaian/employees/select`. Klik hasil pencarian auto-fill nama + NIP, tetapi dua input tetap bisa diedit manual.
- **Default**: `M. Ari Wibawanto, S.Hut., M.Sc.` dan `19740514 199903 1 001`.
- **Backend**: tambah kolom `penandatangan_nama` dan `penandatangan_nip` di `st_assignment_letters`, model fillable, validation, direct store, dan approve/update flow.
- **Production deploy**: EC2 pulled `main` dari `550944f` ke `7d5212b`, backend + frontend rebuilt/recreated, migration `2026_05_28_161500_add_penandatangan_to_st_assignment_letters_table.php` applied, `/login` HTTP 200, `/bmn/auction-candidates` HTTP 307 redirect ke `/login` (expected protected route).
- **Validation clean**:
  - `php -l` SuratTugas controller/model/request/migration
  - `npx eslint "src/app/kepegawaian/surat-tugas/**/*.{ts,tsx}" --max-warnings=0`
  - `npx tsc --noEmit`
  - `npm run build` (59/59 static pages)

---
**UPDATE SESI CLAUDE (2026-05-28 - Issue #382 SELESAI: Global Kepala Balai picker):**
- **Objective**: Sediakan picker Kepala Balai dari daftar pegawai yang reflect ke semua dokumen di `/bmn/auction-candidates`. BA Koreksi yang sebelumnya hardcoded juga ikut.
- **Status**: MERGED + DEPLOYED (PR #383 → `94f9a19`) ke `main`. Remote branch deleted. Production app commit setelah batch deploy: `7d5212b`.
- **GitHub**:
  - Issue: #382 `feat(bmn): add global Kepala Balai picker for all auction documents`
  - PR: #383 merged → merge commit `94f9a19`
  - Branch: `issue/382-kepala-balai-picker` (deleted local + remote)
- **New file**: `_components/KepalaBalaiPicker.tsx`
  - Card baru dengan icon `UserCheck` dan judul "Penandatangan Kepala Balai".
  - Dropdown pakai API `/kepegawaian/employees/select` dengan `useQuery` (`staleTime: 5 menit`).
  - List sorted alfabetis berdasarkan `nama_lengkap` atau `name`.
  - Saat user pilih pegawai: nama auto-UPPERCASE, NIP auto-format spasi via `formatNip`.
  - Preview Nama (UPPERCASE) + NIP (mono font) di card di bawah dropdown.
- **Default updated** (`sk-defaults.ts`):
  - Sebelum: `M. ARI WIBAWANTO, S.HUT., M.SC.` (UPPERCASE penuh)
  - Sesudah: `M. ARI WIBAWANTO, S.Hut., M.Sc.` (mixed case sesuai referensi user)
  - NIP tetap: `19740514 199903 1 001`
- **BA Koreksi (was hardcoded)**:
  - 3 lokasi hardcoded sebelumnya: tabel identitas Nama+NIP, TTD halaman 1, `AttachmentSignature` lampiran.
  - Sekarang `BaKoreksiDocument` import `SkKepalaBalai` type dan terima prop `kepalaBalai`.
  - `AttachmentSignature` jadi typed `({ kepalaBalai }: { kepalaBalai: SkKepalaBalai })`.
  - `BaLampiranPageContent` ditambah prop `kepalaBalai` untuk forward ke `AttachmentSignature`.
  - Tetap editable inline lewat `contentEditable` (untuk override per dokumen).
- **BaKoreksiSection**: forward `kepalaBalai` prop dari page.tsx.
- **page.tsx**:
  - Import `KepalaBalaiPicker` dari `_components/`.
  - Render picker di antara `<DocumentNumberInputs>` dan `<SelectedAssetsBanner>` — selalu visible sebelum/saat user pilih aset.
  - Pakai existing state `sk.kepalaBalai` dan `sk.setKepalaBalai` (dari `useSkBuilderState`), jadi picker baru share state yang sama dengan picker di SkBuilder dan dengan semua dokumen lain.
  - `BaKoreksiSection` ditambah prop `kepalaBalai={sk.kepalaBalai}`.
- **10 dokumen lain** (SK Penghentian, SK Panitia, SK Tim Penilai, BA Pemeriksaan, SK Kebenaran, SPTJ Limit, SPTJM, SP Tugas, Nota Dinas, Permohonan KPKNL): sudah pakai `kepalaBalai` state shared, jadi otomatis reflect ke picker baru tanpa perubahan tambahan.
- **Files modified (4)**:
  - `_lib/sk-defaults.ts`
  - `_components/BaKoreksiDocument.tsx`
  - `_components/sections/BaKoreksiSection.tsx`
  - `page.tsx`
- **Files new (1)**:
  - `_components/KepalaBalaiPicker.tsx`
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)

---

---

**UPDATE SESI CLAUDE (2026-05-28 - Issue #380 SELESAI: KOP unification + editable KAP for all):**
- **Objective**: 
  1. Ganti KOP 4 dokumen (BA Pemeriksaan, SK Kebenaran, Permohonan KPKNL, Nota Dinas KSDAE) dari `/header-new.png` ke `/header-terbaru.png` agar konsisten dengan BA Koreksi.
  2. Tambah `/B/` di format nomor SK Penghentian dan SK Panitia (sebelumnya tidak punya).
  3. Buat KAP editable di semua dokumen (sebelumnya hanya BA Koreksi).
  4. Kosongkan semua default nomor agar user wajib isi sendiri.
- **Status**: MERGED + DEPLOYED (PR #381 → `79a4278`) ke `main`. Remote branch deleted. Production app commit setelah batch deploy: `7d5212b`.
- **GitHub**:
  - Issue: #380 `fix(bmn): change KOP to header-terbaru.png for 4 auction documents`
  - PR: #381 merged → merge commit `79a4278`
  - Branch: `issue/380-kop-header-terbaru` (deleted local + remote)
- **KOP Changes**:
  - 4 dokumen ubah dari `/header-new.png` ke `/header-terbaru.png`: BaPemeriksaanDocument, SkKebenaranDokumenDocument, PermohonanKpknlDocument, NotaDinasDocument.
  - 6 dokumen lain tetap pakai `/header-new.png`: SpTugas, Sptjm, SptjLimit, SkTimPenilai, SkPenghentian, SkPanitia (sesuai instruksi user).
- **Format Nomor Unified** (semua 11 dokumen):
  - Format: `{prefix}.{nomor}/K.18/TU/{KAP}/B/{MM}/{YYYY}`
  - Sebelumnya SK Penghentian dan SK Panitia pakai `getSkNumberSuffix()` yang return `K.18/TU/KAP.05/{MM}/{YYYY}` (tanpa `/B/`).
  - Sekarang inline build dengan `kap` parameter dan suffix `/B/`.
  - `getSkNumberSuffix` masih ada di `auction-helpers.ts` tapi tidak dipakai oleh dokumen-dokumen ini lagi.
  - `getTimPenilaiNumberSuffix` di-inline dan dihapus dari SkTimPenilaiDocument.
- **Editable KAP everywhere**:
  - Hooks `useDocumentNumbers` ditambah 11 pasang state KAP: `baKap`, `skKap`, `skPanitiaKap`, `skTimPenilaiKap`, `sptjLimitKap`, `sptjmKap`, `spTugasKap`, `skKebenaranKap`, `baPemeriksaanKap`, `notaDinasKap`, `permohonanKpknlKap`.
  - Default KAP: 9 dokumen → `KAP.06.01`, 2 SK (Penghentian/Panitia) → `KAP.05.01`.
  - Panel UI `DocumentNumberInputs` punya 2 input editable per dokumen: nomor (placeholder `____`) + KAP.
  - Document components terima prop `kap: string` dan pakai itu di builder fungsi.
  - Section wrappers (9 file) forward `kap` prop dari `page.tsx` ke document.
- **Default values cleared**:
  - Semua state nomor default kosong: `baNumber`, `skNumber`, `skPanitiaNumber`, `skTimPenilaiNumber`, `sptjLimitNumber`, `sptjmNumber`, `spTugasNumber`, `skKebenaranNumber`, `baPemeriksaanNumber`, `notaDinasNumber`, `permohonanKpknlNumber`.
  - Placeholder `____` muncul saat kosong.
- **File diubah (23)**:
  - 1 hook: `useDocumentNumbers.ts`
  - 1 panel UI: `DocumentNumberInputs.tsx`
  - 11 Document components: BaPemeriksaan, SkKebenaran, PermohonanKpknl, NotaDinas, SkPenghentian, SkPanitia, SkTimPenilai, SpTugas, Sptjm, SptjLimit (BaKoreksi tidak diubah)
  - 9 Section wrappers: BaPemeriksaan, NotaDinas, PermohonanKpknl, SkKebenaran, SkPanitia, SkPenghentian, SkTimPenilai, SpTugas, SptjLimit, Sptjm
  - `page.tsx` (forward 11 kap props)
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)

---

**UPDATE SESI CODEX (2026-05-27 - Issue #378 MERGED + DEPLOYED: BA Pemeriksaan lampiran landscape):**
- **Objective**: Ubah lampiran BA Pemeriksaan BMN menjadi A4 landscape dan paginasi manual saat aset banyak.
- **Status**: MERGED + DEPLOYED (PR #379 -> `550944f`). Remote branch deleted.
- **GitHub**:
  - Issue: #378 `fix(bmn): make BA Pemeriksaan lampiran landscape`
  - PR: #379 `fix(bmn): align BA pemeriksaan lampiran pagination (#378)` merged
  - Branch: `issue/378-ba-pemeriksaan-lampiran-landscape` deleted on remote
- **Changes sejauh ini**:
  - `BaPemeriksaanDocument.tsx` sekarang memakai named print pages: halaman utama portrait dan halaman lampiran `ba-pem-landscape`.
  - Lampiran BA Pemeriksaan dirender sebagai halaman A4 landscape (`297mm`) dengan tabel selebar area landscape.
  - Tabel aset dipaginasi manual, mirip pola Nota Dinas/KPKNL; halaman terakhir membawa aset + tanda tangan, halaman sebelumnya hanya tabel.
  - Untuk banyak aset, halaman terakhir dibatasi maksimal 6 aset; minimal 1 aset tetap ikut bersama blok TTD.
  - Lampiran BA Pemeriksaan yang berisi 7 aset atau lebih dipaksa turun minimal 1 aset bersama TTD, agar TTD tidak muncul sendiri di halaman baru.
  - Paginasi final page mempertimbangkan estimasi tinggi teks nama/merk/no polisi/kondisi; kalau 6 aset terlalu tinggi, final page otomatis dikurangi agar TTD tetap satu halaman dengan aset.
  - Kapasitas halaman lanjutan BA Pemeriksaan diturunkan menjadi 12 aset per halaman agar browser print tidak mendorong satu aset sendirian ke halaman berikutnya.
  - Baris `Lampiran` di meta lampiran berisi teks editable `PEMERIKSAAN BARANG MILIK NEGARA BERUPA ALAT ANGKUTAN BERMOTOR` dan dibuat satu baris penuh.
  - Tabel lampiran menambahkan row nomor kolom `1` sampai `11` hanya pada halaman lanjutan, bukan halaman lampiran pertama.
  - Kolom `Nilai Buku` selalu menampilkan `-` rata tengah.
  - Shared `AssetLampiranLandscapeTable.tsx` untuk Nota Dinas/KPKNL juga diubah agar row nomor kolom `1` sampai `11` tidak tampil pada halaman lampiran pertama.
  - Kapasitas halaman lanjutan Nota Dinas/KPKNL diturunkan menjadi 10 aset dan paginator menghindari sisa 1 aset sendirian di halaman tengah.
  - Blok TTD lampiran tidak memakai `${ttd_pengirim}`; tetap menampilkan pelaksana kegiatan/pemeriksa dan Kepala Balai.
  - TTD final page memakai grid landscape: pelaksana kegiatan di kiri (pemeriksa 2 kolom) dan Kepala Balai di kanan.
- **Files changed**:
  - Modified: `frontend/src/app/bmn/auction-candidates/_components/BaPemeriksaanDocument.tsx`
  - Modified: `frontend/src/app/bmn/auction-candidates/_components/AssetLampiranLandscapeTable.tsx`
- **Production deploy**:
  - Server: `ssh -i bksda-superapp.pem ec2-user@15.135.114.1`
  - App path: `/home/ec2-user/bksda-superapp`
  - Pulled `main` from `e2dee79` to `550944f`.
  - Rebuilt frontend: `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend: `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` Up, `https://bksdakaltim.net/login` HTTP 200, and `/bmn/auction-candidates` HTTP 307 protected redirect.
- **Validation terakhir**:
  - `npx eslint "src/app/bmn/auction-candidates/_components/BaPemeriksaanDocument.tsx" --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean (59/59 static pages).

---

**UPDATE SESI CODEX (2026-05-27 - Issue #376 MERGED: Kertas Kerja Analisis Nilai Taksiran BMN):**
- **Objective**: Tambah form/preview Kertas Kerja Analisis Penentuan Nilai Taksiran BMN untuk setiap aset yang dipilih di `/bmn/auction-candidates`.
- **Status**: MERGED (PR #377 -> `878a311`) ke `main`. Remote branch deleted. Belum deploy ke SSH.
- **GitHub**:
  - Issue: #376 `feat(bmn): add asset worksheet form for auction candidates`
  - PR: #377 `feat(bmn): add asset worksheet form (#376)` merged
  - Branch: `issue/376-asset-worksheet-form` deleted on remote
- **Changes sejauh ini**:
  - `AssetTable` dan `ReorderPanel` diberi tombol buka Kertas Kerja per aset terpilih; nomor kertas kerja auto mengikuti urutan aset terpilih.
  - `page.tsx` menambahkan state `worksheetAssetId`, mapping nomor kertas kerja, dan render `KertasKerjaAssetSection`.
  - Komponen baru `KertasKerjaAssetSection.tsx` berisi panel editor kiri + preview/cetak dokumen.
  - Kop preview/cetak memakai `frontend/public/logo_kemenhut.png` hasil copy dari root `logo_kemenhut.png`.
  - Identifikasi aset auto-fill dari `AuctionAsset`: nama objek, lokasi, merk/tipe, no polisi, NUP, tahun perolehan.
  - Checkbox jenis kendaraan (`Roda 2 atau 3`, `Roda 4 atau lebih`), dokumen kepemilikan (`BPKB`, `STNK`, `Lainnya`, `Tidak ada`), masa berlaku (`Masih Berlaku`, `Habis Masa`), dan kondisi kendaraan.
  - `Penggunaan Kendaraan`, `Pemilik Dokumen`, fisik kendaraan, tanggal, dan panitia bisa diedit dari panel kiri.
  - Data hasil lelang default 3 baris; tombol `Tambah Baris` menambah baris ke data hasil lelang dan penyesuaian sekaligus; baris bisa dihapus tetapi minimal 3.
  - Panitia Penaksir bisa dipilih dari data pegawai (`useEmployeeOptions` / `/kepegawaian/employees/select`) dan tetap bisa diedit manual.
  - Font/spacing tabel cetak dipadatkan agar lebih mendekati target 1 halaman.
  - Update lanjutan: kategori lokasi editable di panel kiri; kondisi kendaraan radio tunggal mengubah `faktorLimit`; checkbox print diberi gap; dokumen kepemilikan memakai row khusus agar satu baris; summary nilai diganti grid kecil; tanggal Samarinda dan label Panitia Penaksir disejajarkan dengan kolom tanda tangan.
  - Update perhitungan: titik dua kolom kiri dibuat sejajar dengan dokumen kepemilikan; `Total` penyesuaian sekarang hasil jumlah persen Tipe+Merek+Waktu+Lokasi+Tahun Pembuatan; `Nilai taksiran` per row = `Harga Lelang * (1 + Total%/100)`; total nilai taksiran dan rata-rata dihitung dari hasil otomatis tersebut.
  - Update layout summary: nilai total/rata-rata/limit/pembulatan diposisikan seperti referensi dengan nominal di kanan; row limit memakai `x` dan faktor (`0,7`) di kolom terpisah; default lokasi/tanggal memakai tanggal hari ini.
  - Final tweaks: nomor polisi tampil langsung (mis. `KT 1989 BZ`) khusus aset `ALAT ANGKUTAN BERMOTOR` yang punya `no_polisi`; garis kanan logo dihapus dan logo diperbesar; kolom tabel disesuaikan; input/textarea table dibuat tidak terlihat saat print; teks panjang di `Tipe` turun baris dan row ikut membuka tinggi.
- **Known issue terakhir dari user**:
  - Tidak ada blocker yang diketahui setelah merge; belum deploy ke production.
- **Files changed / added**:
  - Modified: `frontend/src/app/bmn/auction-candidates/page.tsx`
  - Modified: `frontend/src/app/bmn/auction-candidates/_components/AssetTable.tsx`
  - Modified: `frontend/src/app/bmn/auction-candidates/_components/ReorderPanel.tsx`
  - Added: `frontend/src/app/bmn/auction-candidates/_components/KertasKerjaAssetSection.tsx`
  - Added: `frontend/public/logo_kemenhut.png`
- **Validation terakhir**:
  - `npx eslint "src/app/bmn/auction-candidates/**/*.{ts,tsx}" --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean (59/59 static pages).

---

**UPDATE SESI CODEX (2026-05-27 - Issue #374 SELESAI: Permohonan KPKNL print content + lampiran pagination):**
- **Objective**: Sesuaikan halaman 1 Surat Permohonan KPKNL dengan referensi user dan rapikan lampiran landscape Nota Dinas/KPKNL saat aset banyak.
- **Status**: MERGED (PR #375 -> `776722a`) ke `main`. Remote branch deleted. **Belum deploy ke SSH**.
- **GitHub**:
  - Issue: #374 `fix(bmn): align Surat Permohonan KPKNL print content`
  - PR: #375 `fix(bmn): align KPKNL request print content (#374)` merged -> merge commit `776722a`
- **Changes**:
  - Recipient block changed to `Kepada Yth, / Kantor KPKNL Samarinda / di / Samarinda`.
  - Body paragraph changed to reference wording; removed Kabupaten Berau, total nilai perolehan, and nilai taksiran wording from page 1.
  - Default KPKNL location changed to `Samarinda` while Nota Dinas keeps `Kota Samarinda dan Kabupaten Berau`.
  - Added `Kepala Balai,` label above `${ttd_pengirim}` in KPKNL page 1.
  - Removed unused total nilai taksiran control/state from Permohonan KPKNL builder panel.
  - Shared `AssetLampiranLandscapeTable` now paginates landscape lampiran manually for Nota Dinas and KPKNL.
  - Added column-number row `1` through `11` above the lampiran table header.
  - Continuation pages repeat the table header; final page includes total row and TTD only.
  - Landscape lampiran keeps compact top spacing with bottom safe area for BSrE/BSSN footer.
- **Validation**:
  - `npm run lint -- --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean (59/59 static pages).

---

**UPDATE SESI CLAUDE (2026-05-27 - Issue #372 SELESAI: Nota Dinas KSDAE & Surat Permohonan KPKNL):**
- **Objective**: Tambah dokumen ke-12 & ke-13 di /bmn/auction-candidates: Nota Dinas Permohonan KSDAE dan Surat Permohonan Persetujuan KPKNL. Kedua dokumen 2 halaman (portrait page 1 + landscape lampiran page 2).
- **Status**: MERGED (PR #373 → `abecc91`) ke `main`. Remote branch deleted. **Belum deploy ke SSH** (sesuai permintaan user).
- **GitHub**:
  - Issue: #372 `feat(bmn): add Nota Dinas KSDAE and Surat Permohonan KPKNL documents`
  - PR: #373 merged → merge commit `abecc91`
  - Branch: `issue/372-nota-dinas-kpknl` (deleted)
- **Struktur dokumen**:
  - **Nota Dinas KSDAE** (`ND.270/K.18/TU/KAP.06.01/B/MM/YYYY`):
    - Halaman 1 portrait: KOP + title "NOTA DINAS" + Nomor (tanpa underline) + meta grid (Yth/Dari/Perihal/Lampiran/Tanggal) + 2 body paragraphs (indent 2.5em) + TTD (tanpa label "Kepala Balai,") + Tembusan (conditional numbering)
    - Halaman 2 landscape: lampiran tabel 10 kolom (No, Kode Barang, NUP, Nama Barang, Merk/Type, No Polisi, Tahun Perolehan, Nilai Perolehan, Nilai Taksiran, Kondisi, Keterangan)
  - **Surat Permohonan KPKNL** (`S.331/K.18/TU/KAP.06.01/B/MM/YYYY`):
    - Halaman 1 portrait: KOP + meta grid (Nomor/Sifat/Lampiran/Perihal + Tanggal) + Yth block + 2 body paragraphs (indent 2.5em) + TTD + Tembusan
    - Halaman 2 landscape: lampiran tabel 10 kolom (sama dengan Nota Dinas)
- **Shared component**: `AssetLampiranLandscapeTable.tsx` — reusable landscape table dengan prefix-aware CSS (nd- atau pkpknl-), 10 kolom, auto-fill dari assets, jumlah row, TTD Kepala Balai
- **State management**: `useNotaKpknlBuilderState.ts` — perihal, lampiran, lokasi, tembusan (SkBuilderItem[]), kesimpulan, nilaiTaksiran
- **Body paragraph formatting**:
  - Indent 2.5em untuk "Dalam rangka..." dan "Demikian..." paragraphs
  - Nilai perolehan + nilai taksiran dengan terbilang lowercase + suffix `,-`
  - Lokasi inline editable di dalam paragraph pertama
- **Tembusan conditional numbering**: jika 1 item → tanpa nomor, jika 2+ → numbered list `1.`, `2.`, dst
- **TTD format**: tanpa label "Kepala Balai,", hanya `${ttd_pengirim}` placeholder + nama (tidak bold) + NIP
- **Lampiran landscape**:
  - Tabel 10 kolom dengan column widths optimized (Kode Barang 10%, Keterangan 13%)
  - `whiteSpace: nowrap` untuk Kode Barang, Tahun Perolehan, Nilai Perolehan/Taksiran cells
  - Jumlah row dengan background gray
  - TTD Kepala Balai di kanan bawah
- **numberToWords() fix**: Handle Juta/Miliar/Triliun correctly (sebelumnya hanya sampai Ribu, causing 246 million → "dua ratus empat puluh enam ribu..." instead of "dua ratus empat puluh enam juta...")
- **File baru (8)**:
  - `_lib/nota-kpknl-defaults.ts` — interfaces + defaults
  - `_hooks/useNotaKpknlBuilderState.ts` — state hook
  - `_components/AssetLampiranLandscapeTable.tsx` — shared landscape table
  - `_components/NotaDinasDocument.tsx` — Nota Dinas document
  - `_components/PermohonanKpknlDocument.tsx` — Permohonan KPKNL document
  - `_components/sections/NotaDinasSection.tsx` — section editor Nota Dinas
  - `_components/sections/PermohonanKpknlSection.tsx` — section editor Permohonan KPKNL
- **File diubah (7)**:
  - `_lib/auction-helpers.ts` — fixed numberToWords for millions/billions
  - `_hooks/useDocumentToggles.ts` — showNotaDinas + showPermohonanKpknl flags
  - `_hooks/useDocumentNumbers.ts` — notaDinasNumber + permohonanKpknlNumber
  - `_components/DocumentActions.tsx` — 2 tombol baru (lime + violet), grid 3×4
  - `_components/DocumentNumberInputs.tsx` — 2 panel input baru, label "12 dokumen"
  - `_components/SelectedAssetsBanner.tsx` — 2 tombol Cetak baru
  - `page.tsx` — wire imports, hooks, props, render sections
- **Print window CSS**: Both documents have full print CSS with `@page` A4 portrait/landscape, margin BSrE safe area, body paragraph `text-indent: 2.5em`
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)

---

**UPDATE SESI CLAUDE (2026-05-23 - Issue #370 SELESAI: SK Tim Penilai dengan print pagination):**
- **Objective**: Tambah dokumen ke-11 di /bmn/auction-candidates: SK Pembentukan Panitia Penaksir Harga BMN. Mirror struktur SK Panitia tapi konteks penaksir harga.
- **Status**: MERGED (PR #371) ke `main` (merge commit `5a9a9de`). Remote branch deleted. **Belum deploy ke SSH** (sesuai permintaan user).
- **GitHub**:
  - Issue: #370 `feat(bmn): add SK Tim Penilai (Panitia Penaksir Harga BMN) document`
  - PR: #371 merged → merge commit `5a9a9de`
  - Branch: `issue/370-sk-tim-penilai` (deleted)
- **Perbedaan vs SK Panitia**:
  - Nomor: `SK.107/K.18/TU/KAP.06.01/B/MM/YYYY` (vs `KAP.05` di SK Panitia)
  - Title: "PEMBENTUKAN PANITIA PENAKSIR HARGA BMN PADA BALAI KSDA KALIMANTAN TIMUR"
  - Menimbang: 1 paragraph (vs 2 items)
  - Mengingat: **13 peraturan** (vs 8) — tambah PP 71/2010, PMK 246/2014, PMK 173/2020, PMK 122/2023, KMK 375/2024
  - Memutuskan: **4 keputusan (KESATU, KEDUA, KETIGA, KEEMPAT)** dengan interface baru `SkTimPenilaiMemutuskan` (5 fields)
  - Tabel lampiran: **4 kolom** (No, Nama/NIP, Jabatan dalam Kegiatan, Keterangan) — vs 3 kolom di Panitia
  - Default susunan: 3 anggota (Ketua/Sekretaris/Anggota) — tanpa Kepala Balai sebagai Penanggung Jawab
- **File baru (7)**:
  - `_lib/sk-tim-penilai-defaults.ts` — interface `TimPenilaiAnggota` (4 fields), `SkTimPenilaiMemutuskan` (5 fields), defaults
  - `_hooks/useSkTimPenilaiBuilderState.ts`
  - `_hooks/useTimPenilaiList.ts`
  - `_components/SkTimPenilaiBuilder.tsx` — varian SkBuilder dengan textarea KEEMPAT + ring emerald
  - `_components/SkTimPenilaiDocument.tsx` — CSS prefix `sktp-`, baris KEEMPAT, tabel 4 kolom, JS print pagination
  - `_components/TimPenilaiEditor.tsx` — list editor + field Keterangan
  - `_components/sections/SkTimPenilaiSection.tsx` — preview wrapper
- **File diubah (6)**:
  - `_hooks/useDocumentToggles.ts` — `showSkTimPenilai` flag + `handleProcessSkTimPenilai`
  - `_hooks/useDocumentNumbers.ts` — `skTimPenilaiNumber` (default `"107"`)
  - `_components/DocumentActions.tsx` — tombol baru "SK Tim Penilai" (emerald), grid 3-col × 3-row
  - `_components/DocumentNumberInputs.tsx` — input panel SK Tim Penilai, label "10 dokumen"
  - `_components/SelectedAssetsBanner.tsx` — tombol Cetak SK Tim Penilai conditional
  - `page.tsx` — wire imports, hooks, props, render `<SkTimPenilaiSection>`
- **Print pagination (mirror SK Panitia)**:
  - `@page` A4 dengan `margin: 0`, padding-bottom 28mm di halaman utama untuk safe area BSrE/BSSN footer
  - Halaman lanjutan padded 18mm di atas
  - JS pagination setelah window load: split jadi halaman A4 eksplisit, ukur tinggi setiap blok
  - `firstPageContentH=264mm`, `continuationContentH=251mm`, `markerReserveH=9mm`
  - **Sambungan kata** di pojok kanan bawah saat blok berikutnya tidak fit: `{nomor}. {first_word}.....` atau `LABEL.....`
  - Blok yang dipaginate: Menimbang items → Mengingat items → MEMUTUSKAN+Menetapkan group → KESATU → KEDUA → KETIGA → KEEMPAT+TTD+Tembusan group
  - Lampiran tetap halaman terpisah via `page-break-before: always`
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)

---

**UPDATE SESI CLAUDE (2026-05-23 - Issue #368 SELESAI + PRODUCTION DEPLOY BATCH):**
- **Objective Issue #368**: Cleanup tampilan halaman /bmn/auction-candidates yang berantakan + fix bug Total Rusak Berat yang ikut perPage.
- **Status**: MERGED (PR #369 → `e2dee79`) + DEPLOYED ke production.
- **GitHub**:
  - Issue: #368 `fix(bmn): cleanup auction-candidates layout and fix Total Rusak Berat count`
  - PR: #369 merged → merge commit `e2dee79`
  - Branch: `issue/368-cleanup-auction-layout` (deleted)
- **Bug fix**:
  - Tile "Total Rusak Berat" sebelumnya pakai `response?.total || assets.length` — kalau response.total undefined, fallback ke jumlah row di halaman aktif (10 saat perPage=10, atau jumlah yang tampil saat "Semua").
  - Solusi: dedicated count query `bmn-auction-candidates-count` di `useAuctionAssets` dengan `per_page=1`. Response Laravel paginate tetap include total metadata, response kecil tapi angka stabil. Independent dari pagination.
  - New `totalRusakBerat: number` di `UseAuctionAssetsResult`.
- **UI cleanup**:
  - **PageHeader**: simplify ke title + subtitle + tombol Reset Pilihan saja (hapus 8 Generate buttons yang berdesakan).
  - **DocumentActions** (NEW): card "Generate Dokumen Lelang" di bawah summary tiles, grid 4-kolom × 2-baris untuk 8 Generate buttons. Disable rules sama (5 disabled saat 0 aset, 3 always enabled).
  - **DocumentNumberInputs**: collapsible card "Pengaturan Nomor Surat" (default tertutup). Saat dibuka: grid 3-kolom compact + sub-card "Referensi Surat Tugas" untuk No ST + Tgl ST.
  - **SelectedAssetsBanner**: hapus 8 Generate buttons (duplikat header). Hanya tampilkan tombol Cetak yang aktif (berdasarkan show flags). Pesan kontekstual.
  - Spacing reduced from `space-y-8` to `space-y-6` for tighter layout.
- **Behavior preservation**: Class names, IDs section preview, layouts identical. Print handlers unchanged. `_lib/`, Document components, hooks lain (kecuali useAuctionAssets) untouched.
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)

### Production Deploy Batch (2026-05-23)
- **Scope**: 39 commit batch dari `60151b2` (issue #344) → `e2dee79` (issue #368). Mencakup issue #346, #348, #350, #352, #354, #356, #358, #360, #361, #364, #365, #368.
- **Server**: `ssh -i bksda-superapp.pem ec2-user@15.135.114.1`, app path `/home/ec2-user/bksda-superapp`.
- **Steps executed**:
  1. `git fetch origin && git pull origin main` di server (39 commit fast-forward).
  2. `docker-compose -f docker-compose.prod.yml --env-file .env.prod build backend frontend` (build kedua image).
  3. `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d backend frontend` (recreate containers).
  4. `docker exec bksda-backend php artisan migrate --force` — applied 2 migrations:
     - `2026_05_22_163000_add_no_mesin_to_bmn_assets_table` (34.46ms)
     - `2026_05_23_100000_add_template_type_to_st_assignment_letters_table` (16.41ms)
- **Verification**:
  - `bksda-backend` Up 35s, `bksda-frontend` Up 35s, nginx + db + rustfs all healthy.
  - `https://bksdakaltim.net/login` → HTTP 200.
  - `https://bksdakaltim.net/bmn/auction-candidates` → HTTP 307 (protected, expected).
  - `migrate:status` confirms kedua migration `Ran` (batch 4).
- **Known issues (carried over)**:
  - Server working tree masih punya untracked `backend/seed_admin.php` (peninggalan lama, tidak diutak-atik).

---

**UPDATE SESI CLAUDE (2026-05-23 - Issue #364 SELESAI: BMN Penghapusan template finalize):**
- **Objective**: Refactor finalisasi template BMN Penghapusan dengan templateType state independent dari sumberDana, tombol pindah ke paling atas sidebar, badge di list ST, dan print fix global TTD.
- **Status**: MERGED (PR #367) ke `main` (merge commit `560f752`). Branch deleted. Local migration applied.
- **GitHub**:
  - Issue: #364 `feat(kepegawaian): finalize BMN Penghapusan template state with reset support and ST list badge`
  - PR: #367 merged → merge commit `560f752`
  - Branch: `issue/364-st-template-bmn` (deleted)
  - WIP lama branch `issue/364-generate-st-pemeriksaan` dihapus karena scope berubah (tidak ada redirect dari modul BMN — modul Kepegawaian yang buat ST).
- **Backend**:
  - New migration `2026_05_23_100000_add_template_type_to_st_assignment_letters_table.php` — kolom `template_type` (nullable string max:50) `after('kode_surat')`.
  - `AssignmentLetter` model `$fillable` ditambah `template_type`.
  - `AssignmentLetterRequest` validation rule `'template_type' => 'nullable|string|max:50'`.
  - `AssignmentLetterController` `store()` dan `update()` simpan `template_type`.
- **Frontend Template state**:
  - **Hapus opsi `bmn`** dari `SUMBER_DANA_OPTIONS` di builder (tidak diperlukan lagi).
  - **`templateType` state independent** dari sumberDana di builder + create page.
  - `buildBiayaText()` return `''` saat `templateType === 'bmn-pemeriksaan'` regardless of sumberDana.
  - `buildUntukText()` paksa freeform mode tanpa date suffix saat templateType BMN.
  - `STBuilderPreview` item ke-3 Untuk pakai "7 (tujuh) hari" (tanpa "kerja") saat `isBmnTemplate`.
- **Tombol pindah ke paling atas sidebar** (builder + create):
  - Card terpisah PALING ATAS, sebelum "Nomor Surat" (warna orange).
  - Saat `templateType=null`: tombol "Apply Template BMN Penghapusan".
  - Saat `templateType='bmn-pemeriksaan'`: badge "Template Aktif: BMN Penghapusan" + tombol "Hapus Template".
- **applyBmnTemplate defaults baru**: `klasifikasi=KAP.05`, `sumberDana=dl1`, `tanggalMulai=tanggalSelesai=today` (1 hari default), Menimbang 2 items + Dasar 8 peraturan, freeform Untuk dengan kalimat default.
- **resetBmnTemplate**: hanya `setTemplateType(null)`, state lain dibiarkan supaya user bisa revert manual.
- **Print fix global**:
  - `handlePrint` di create page disync dengan builder full CSS rules (KOP, surat-content, untuk-entry break-inside, @page margin 3cm/0.7cm).
  - Wrap `Demikian + TTD + Tembusan` jadi `.penutup-ttd-group` dengan `pageBreakInside: avoid`. **Rule GLOBAL** untuk semua ST (bukan hanya BMN).
  - CSS rule `.penutup-ttd-group` di builder + create print handlers.
- **Badge "Template BMN" di ST list**:
  - Inbox: badge orange di list cards (di bawah `maksud_tujuan`) dan detail panel (pill di samping status).
  - History (AssignmentHistoryTab): badge orange di table cell di samping `nomor_surat`.
  - `AssignmentLetter` (inbox) dan `SuratTugasItem` (history) interface ditambah `template_type`.
- **Out of Scope (sesuai konfirmasi user)**:
  - TIDAK ada tombol "Generate ST Pemeriksaan" di /bmn/auction-candidates.
  - TIDAK ada redirect dari modul BMN.
- **Validation**:
  - `php -l` clean (4 file PHP).
  - `npx eslint --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean (59/59 static pages).
  - Local DB migration applied — kolom `template_type` ada.
- **Production deploy notes**:
  - Wajib `php artisan migrate` di backend container production setelah pull `main` agar kolom `template_type` tersedia.

---

**UPDATE SESI CLAUDE (2026-05-23 - Issue #365 SELESAI: Refactor auction-candidates page.tsx):**
- **Objective**: Halaman `/bmn/auction-candidates/page.tsx` sudah 1184 baris dengan banyak state, handler, query, JSX. Susah baca, susah edit, rentan bug regresi. Refactor jadi hooks + section components dengan zero behavior change.
- **Status**: MERGED (PR #366) ke `main` (merge commit `d90a519`). Branch deleted.
- **GitHub**:
  - Issue: #365 `refactor(bmn): split auction-candidates page.tsx into smaller components and hooks`
  - PR: #366 merged → merge commit `d90a519`
  - Commit: `4af100c`
- **Result**: `page.tsx` 1184 → 288 baris (~75% reduction). 23 file baru.
- **New hooks (`_hooks/`)**:
  - `useAuctionAssets.ts` — query + selection + ordering + drag-drop
  - `useDocumentToggles.ts` — 8 show flags + handleProcess* + resetAllShows + scroll
  - `useDocumentNumbers.ts` — 11 number/date states (BA, SK, SPTJ, ST, dll)
  - `useEmployeeOptions.ts` — sorted employees dari kepegawaian API
  - `usePemeriksaList.ts` — pemeriksa CRUD + select pegawai (BA Pemeriksaan)
  - `usePanitiaList.ts` — susunan panitia CRUD + select pegawai (SK Panitia)
  - `useSkBuilderState.ts` — SK Penghentian state (menimbang/mengingat/memutuskan/kepalaBalai/tembusan)
  - `useSkPanitiaBuilderState.ts` — SK Panitia state
- **New UI components (`_components/`)**:
  - `PageHeader.tsx` — title + 9 action buttons
  - `SearchBar.tsx` — search input + filter badge + loading spinner
  - `DocumentNumberInputs.tsx` — semua 9 panel input nomor surat
  - `SelectedAssetsBanner.tsx` — banner "X aset dipilih" + Generate + Cetak buttons
  - `AssetTable.tsx` — tabel + pagination
  - `PemeriksaEditor.tsx` / `PanitiaEditor.tsx` — list editors with employee select
- **Section wrappers (`_components/sections/`)**: 8 section components (BaKoreksi, SkPenghentian, SkPanitia, SptjLimit, Sptjm, SpTugas, SkKebenaran, BaPemeriksaan)
- **Behavior preservation**:
  - Class names, IDs anchor (`*-preview`), layouts identical.
  - Existing Document components, `SkBuilder`, `ReorderPanel`, `SummaryTile` UNTOUCHED.
  - `_lib/` files UNTOUCHED.
  - Print handlers (`handlePrintBa`, `handlePrintSk`, dll) unchanged — tetap di page.tsx, dipanggil dengan `orderedSelectedAssets` dan `skNumber` sama seperti original.
  - Disable rules, validation toasts, scroll behavior identical.
  - `kepalaBalai` shared between SK Penghentian dan SK Panitia (single source dari `useSkBuilderState`).
  - Side effect rules dipertahankan: search/perPage/Reset reset orderedIds + showDocument; toggleSelect reset showDocument; toggleSelectAll reset showDocument hanya saat deselect-all.
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)
- **Pattern reference**: Issue #340 (refactor sebelumnya yang split page.tsx jadi 6 file).

---

**UPDATE SESI CLAUDE (2026-05-22 - Issue #364 WIP: Generate ST Pemeriksaan redirect + Untuk fix + Print fix + TTD group rule):**
- **Objective**: Tombol di `/bmn/auction-candidates` yang redirect ke ST create dengan auto-fill template BMN Penghapusan. Plus fix bug: format Untuk freeform vs structured, cetak rusak, TTD jatuh sendiri ke halaman 2.
- **Status**: WIP. Branch `issue/364-generate-st-pemeriksaan` di-push (commit `8523646`). Belum PR — menunggu user testing besok.
- **GitHub**:
  - Issue: #364 `feat(bmn+kepegawaian): Generate ST Pemeriksaan button redirects to ST create with prefilled template`
  - Branch: `issue/364-generate-st-pemeriksaan`
  - Commit WIP: `8523646`
- **Accomplishments**:
  - **Tombol indigo "Generate ST Pemeriksaan"** di action bar dan banner `/bmn/auction-candidates`. Onclick redirect ke `/kepegawaian/surat-tugas/create?template=bmn-pemeriksaan`.
  - **ST create page** detect query param `template=bmn-pemeriksaan` saat mount, apply via useEffect dengan `templateAppliedRef` (one-shot):
    - Klasifikasi `KAP.05`
    - Sumber Dana `bmn` (label "BMN Penghapusan (tanpa biaya)" — opsi baru di SUMBER_DANA_OPTIONS)
    - Menimbang 2 items + Dasar 8 peraturan (sama persis dengan template di builder)
    - Mode freeform: clear `activityPrefix/kotaAsal/kotaTujuan/tempatKegiatan`, set `namaKegiatan` ke template default
  - **buildBiayaText**: return empty saat `sumberDana === 'bmn'` agar baris biaya skip.
  - **buildUntukText fix di create page**: support mode freeform (sebelumnya hardcode "dari ... ke ... dalam rangka..."). Saat sumberDana `bmn`, paksa freeform tanpa peduli activityPrefix/kotaAsal — dan TIDAK render suffix "selama X hari".
  - **handlePrint create page synced dengan builder**: full CSS rules (KOP `header-new.png`, `surat-content` margin, `untuk-entry` break-inside avoid, `@page` margin 3cm/0.7cm, dll) sehingga cetak/save PDF tidak rusak lagi.
  - **STBuilderPreview**: text laporan tertulis conditional — `bmn` pakai "7 (tujuh) hari" (tanpa "kerja"), default tetap "7 (tujuh) hari kerja".
  - **Rule global TTD (semua ST)**: bungkus `Demikian + TTD + Tembusan` jadi satu group `.penutup-ttd-group` dengan `pageBreakInside: avoid`. Kalau TTD tidak fit halaman, seluruh blok (termasuk kalimat Demikian) turun ke halaman berikutnya. CSS rule ditambahkan di kedua print handler (builder + create).
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/page.tsx` — useRouter import, ClipboardList icon, `handleGenerateStPemeriksaan` handler, tombol indigo di action bar + banner
  - `frontend/src/app/kepegawaian/surat-tugas/create/page.tsx` — `bmn` option, buildBiayaText, buildUntukText (forced freeform), template useEffect, handlePrint synced, sumberDana prop ke STBuilderPreview, `.penutup-ttd-group` di print CSS
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx` — wrap Demikian+TTD+Tembusan jadi `.penutup-ttd-group`, conditional laporan text
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx` — `.penutup-ttd-group` di print CSS
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)
- **Known Issues / Pending Testing**:
  - User akan test besok: format Untuk freeform (harus 1 baris saja, tanpa "selama X hari"), preview cetak, save PDF, dan rule TTD-not-orphaned.
  - Belum PR / merge — menunggu user testing besok.
- **Next Steps Besok**:
  - User test di browser (refresh, klik tombol indigo, cek Untuk format, cek cetak, cek TTD pagination).
  - Kalau ada bug → fix dulu di branch yang sama.
  - Kalau OK → PR + merge + update HANDOFF.md.

---

**UPDATE SESI CLAUDE (2026-05-22 - Issue #360 + #361 SELESAI: BA lampiran + ST BMN template):**
- **Objective**: BA Pemeriksaan butuh halaman lampiran (tabel aset + TTD 2 kolom), dan butuh format ST khusus (BMN Penghapusan) yang bisa di-generate sekali klik di ST Builder.
- **Status**: KEDUANYA MERGED ke `main`. Branches deleted.
- **GitHub**:
  - Issue #361: `feat(bmn): add lampiran (asset table + dual-column TTD) to BA Pemeriksaan document`
  - PR #362 merged → merge commit `6b2ac4a`
  - Issue #360: `feat(kepegawaian): add BMN Penghapusan template for ST builder`
  - PR #363 merged → merge commit `270394d`
- **Issue #361 Accomplishments (BA Pemeriksaan lampiran)**:
  - `BaPemeriksaanDocument` punya halaman lampiran terpisah dengan `page-break-before: always`.
  - Header lampiran (Lampiran/Nomor/Tanggal) editable inline.
  - Tabel 11 kolom: No, Kode Barang, NUP, Nama Barang, Merk/Type, No Polisi, Tahun Perolehan, Nilai Perolehan, Nilai Buku, Nilai Taksiran, Kondisi. Semua sel `contentEditable`.
  - TTD dual-column: kiri Pelaksana Kegiatan (2x2 grid pemeriksa), kanan Mengetahui Kepala Balai. Ruang paraf ~5.5rem.
  - Tombol Generate BA Pemeriksaan + handler check minimal 1 aset terpilih.
  - `break-inside: avoid` untuk row tabel + TTD block.
- **Issue #360 Accomplishments (ST BMN template)**:
  - Tambah opsi `bmn` di `SUMBER_DANA_OPTIONS` (label "BMN Penghapusan (tanpa biaya)", biayaText kosong).
  - `buildBiayaText()` return "" untuk `sumberDana === 'bmn'` — tidak render baris biaya.
  - Function `applyBmnTemplate()` set `klasifikasi=KAP.05`, `sumberDana=bmn`, `headerTitle=KEPALA BALAI,`, Menimbang (2 items), Dasar (8 peraturan), Untuk freeform dengan placeholder `{tanggal_pemeriksaan}`, reset tembusan.
  - Tombol orange "Apply Template BMN Penghapusan" di sidebar ST Builder di atas Sumber Dana select.
  - `STBuilderPreview` filter empty string di Untuk list (`.filter(item => item && item.trim())`) supaya baris biaya kosong tidak ter-render.
- **Validation (kedua issue)**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)
- **Next Steps**:
  - [ ] Deploy batch BMN ke SSH production saat user siap.

---

**UPDATE SESI CLAUDE (2026-05-22 - Issue #356 SELESAI: 5 dokumen pendukung lelang BMN):**
- **Objective**: Tambah 5 dokumen pendukung untuk proses lelang BMN di halaman `/bmn/auction-candidates`.
- **Status**: MERGED (PR #357) ke `main` (merge commit `1b88d7c`). Remote branch deleted.
- **GitHub**:
  - Issue: #356 `feat(bmn): add 5 supporting documents for auction candidates`
  - PR: #357 `feat(bmn): add 5 supporting documents for auction candidates (#356)` - merged to `main`
  - Branch: `issue/356-bmn-supporting-documents` (deleted)
  - Commit: `c7ce25b feat(bmn): add 5 supporting documents for auction candidates (#356)`
  - Merge commit: `1b88d7c`
- **Accomplishments**:
  - **SPTJ Nilai Limit** (`SM.41/...`) — 1 halaman statis, pernyataan tanggung jawab nilai limit penjualan + TTD Kepala Balai.
  - **SPTJM** (`SPTJM.202/...`) — 1 halaman statis, tanggung jawab mutlak atas usulan + TTD Kepala Balai.
  - **SP Tidak Mengganggu Tugas** (`SM.40/...`) — 1 halaman statis, pernyataan tidak ganggu tugas dinas + TTD Kepala Balai.
  - **SK Kebenaran Dokumen** (`KT.200/...`) — judul 4 baris, tabel 6 kolom dengan contentEditable di seluruh sel; data otomatis dari `no_identitas`, `merk_tipe`, `no_rangka`, `no_polisi`. Pangkat/Gol = `Pembina Muda Tk.I / IV b`. Nomor Mesin default kosong (field belum ada di DB, di-handle inline-edit).
  - **BA Pemeriksaan BMN** (`BA.158/...`) — daftar pemeriksa editable (4 default + Add/Remove), select pegawai dari API kepegawaian, input Nomor ST + Tanggal ST. Spelled date (Hari ini Kamis tanggal Dua Puluh Satu...). **Tidak ada TTD Kepala Balai** sesuai template resmi.
  - Pattern reuse: setiap dokumen pakai `window.open()` + inject HTML/CSS print, KOP `/header-new.png`, Bookman Old Style 11pt, A4 dengan `@page margin: 0 0 28mm 0` untuk BSrE.
  - Tombol di action bar + banner: blue (SPTJ Limit), purple (SPTJM), pink (SP Tugas), cyan (SK Kebenaran), orange (BA Pemeriksaan).
  - Panel input nomor surat baru di top section (grid 2/3 kolom) untuk 5 dokumen baru, ditambah field input Nomor ST + Tanggal ST untuk BA Pemeriksaan.
  - Helper `resetAllShows()` agar mutually exclusive antar dokumen.
- **Key Files Created**:
  - `frontend/src/app/bmn/auction-candidates/_components/SptjLimitDocument.tsx`
  - `frontend/src/app/bmn/auction-candidates/_components/SptjmDocument.tsx`
  - `frontend/src/app/bmn/auction-candidates/_components/SpTugasDocument.tsx`
  - `frontend/src/app/bmn/auction-candidates/_components/SkKebenaranDokumenDocument.tsx`
  - `frontend/src/app/bmn/auction-candidates/_components/BaPemeriksaanDocument.tsx`
  - `frontend/src/app/bmn/auction-candidates/_lib/pemeriksa-defaults.ts`
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/page.tsx`
  - `frontend/src/app/bmn/auction-candidates/_lib/auction-helpers.ts`
- **Validation**:
  - `npx eslint "src/app/bmn/auction-candidates/**/*.{ts,tsx}" --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (59/59 static pages)
- **Constraints Honored**:
  - Tidak ada migration backend (Nomor Mesin di-handle inline-edit di SK Kebenaran).
  - Tidak ada perubahan di luar folder `auction-candidates/`.
- **Next Steps**:
  - [ ] Deploy batch BMN terbaru (issue #336, #338, #342, #344, #346, #348, #350, #352, #354, #356) ke SSH production saat user siap.

---

### Issue #352 Summary:
- [x] Ganti pendekatan lama JS page-boundary detection menjadi halaman A4 eksplisit khusus print.
- [x] Continuation word menampilkan item berikutnya di pojok kanan bawah, contoh `9. Peraturan.....`, `MEMUTUSKAN.....`, `KETIGA.....`.
- [x] `Mengingat` dipaginate per item, sehingga jumlah peraturan 3, 6, 9, 10, dan 11 tetap stabil.
- [x] `MEMUTUSKAN + Menetapkan` dibuat satu kesatuan, terpisah dari `KESATU`.
- [x] `KETIGA + TTD + Tembusan` dibuat satu kesatuan agar TTD tidak terpotong sendiri.
- [x] Validasi clean: eslint file SK, `npx tsc --noEmit`, dan `git diff --check`.

---

**UPDATE SESI CODEX (2026-05-21 - Issue #352 SELESAI: SK continuation words):**
- **Objective**: Tambah kata lanjutan di pojok kanan bawah halaman SK saat konten turun halaman, sambil menjaga margin bawah untuk teks BSrE/BSSN otomatis.
- **Status**: DONE, siap PR/merge dari branch `issue/352-sk-continuation-words`.
- **Accomplishments**:
  - SK utama di print window dipaginate menjadi halaman A4 eksplisit agar Chrome print/PDF tidak mengandalkan page break otomatis yang sulit diprediksi.
  - Unit `Mengingat` diukur per item; item yang turun halaman memunculkan continuation word item berikutnya pada halaman sebelumnya.
  - `MEMUTUSKAN + Menetapkan` dijaga sebagai satu unit, sedangkan `KESATU`, `KEDUA`, dan `KETIGA` tetap unit terpisah.
  - `KETIGA + TTD + Tembusan` dijaga sebagai unit agar tanda tangan tidak terpotong halaman.
  - Margin bawah halaman utama tetap menyediakan ruang untuk teks tanda tangan elektronik BSrE/BSSN.
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/_components/SkPenghentianDocument.tsx`
  - `docs/HANDOFF.md`
  - `docs/progress.md`
- **Validation**:
  - `npx eslint "src/app/bmn/auction-candidates/_components/SkPenghentianDocument.tsx" --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `git diff --check -- frontend/src/app/bmn/auction-candidates/_components/SkPenghentianDocument.tsx` clean
- **Next Steps**:
  - PR, merge ke `main`, hapus branch issue #352.

---

**UPDATE SESI CODEX (2026-05-20 - Issue #344 SELESAI: BA Koreksi lampiran pagination):**
- **Objective**: Finalisasi dokumen BA Koreksi Kondisi BMN di halaman `/bmn/auction-candidates`, terutama print/PDF lampiran dengan pagination tabel, margin bawah untuk footer BSrE/BSSN, dan blok TTD agar tidak terpotong.
- **Status**: MERGED (PR #345) ke `main`.
- **GitHub**:
  - Issue: #344 `fix(bmn): BA Koreksi lampiran pagination and bottom margin like SK`
  - PR: #345 `fix(bmn): paginate BA lampiran by measured rows (#344)`
  - Merge commit: `db598ca`
  - Branch `issue/344-ba-lampiran-pagination` deleted setelah merge.
- **Accomplishments**:
  - Lampiran BA memakai measured row pagination berbasis tinggi row aktual, bukan fixed count.
  - Urutan resmi dokumen dijaga: semua `I. Sebelum` selesai dulu, baru `II. Sesudah`.
  - Halaman lanjutan tidak mengulang label `I. Sebelum` / `II. Sesudah`; baris nomor kolom `1 2 3 ...` muncul di atas header tabel.
  - Tabel memakai fixed layout dan word wrapping yang lebih stabil untuk nama barang panjang.
  - Halaman terakhir menghitung tinggi blok TTD (`Kepala Balai`, `${ttd_pengirim}`, nama, NIP) agar tidak pecah halaman.
  - Margin bawah 28mm tetap dipertahankan untuk ruang footer BSrE/BSSN.
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/_components/BaKoreksiDocument.tsx`
  - `docs/HANDOFF.md`
  - `docs/progress.md`
- **Validation**:
  - `npx eslint "src/app/bmn/auction-candidates/_components/BaKoreksiDocument.tsx" --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean
  - Full `npm run lint -- --max-warnings=0` masih terblokir issue lama yang tidak terkait di `portal` dan `EmployeeAccessSheet`.
- **Next Steps**:
  - Deploy issue #336, #338, #342, dan #344 ke SSH production saat user sudah siap.

---

**UPDATE SESI CODEX (2026-05-20 - Issue #338: SK Penghentian BMN print layout final):**
- **Objective**: Finalisasi dokumen SK Penghentian Penggunaan BMN di halaman `/bmn/auction-candidates`, terutama print/PDF dengan ruang footer BSrE/BSSN.
- **Status Issue #338**: DONE, siap PR dari branch `issue/338-sk-penghentian-bmn`.
- **Accomplishments**:
  - Struktur Menimbang/Mengingat diubah dari tabel bersarang menjadi grid/block agar halaman cetak memecah per item, bukan menurunkan seluruh bagian.
  - Margin bawah untuk footer BSrE/BSSN dijaga pada halaman utama dan lampiran.
  - Blok TTD dan tembusan dirapikan: tidak ikut bold, rata kiri, dan spacing lebih stabil.
  - Lampiran dipaginate eksplisit: halaman pertama maksimal 15 aset, halaman tengah maksimal 17 aset, halaman terakhir maksimal 10 aset dan boleh kurang dari 10.
  - Angka kolom 1-10 hanya tampil di halaman lampiran lanjutan, bukan halaman lampiran pertama.
  - Preview layar SK di `/bmn/auction-candidates` disamakan dengan style print agar tidak rusak saat generate dokumen.
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/page.tsx`
  - `docs/HANDOFF.md`
  - `docs/progress.md`
- **Validation**:
  - `npx eslint "src/app/bmn/auction-candidates/page.tsx" --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean
- **Next Steps**:
  - Create PR for issue #338.
  - Deploy ke SSH setelah PR merged dan disetujui.

---

**UPDATE SESI (2026-05-20 - Issue #338 SELESAI: SK Penghentian Penggunaan BMN print layout):**
- **Objective**: Fix print layout SK Penghentian — Mengingat paginate per nomor, margin bawah BSrE, TTD/tembusan rapi, lampiran pagination stabil.
- **Status**: MERGED (PR #339) ke `main`. Deploy ke SSH ditunda.
- **GitHub**:
  - Issue: #338 `feat(bmn): add SK Penghentian Penggunaan BMN document`
  - PR: #339 merged ke `main`
  - Merge commit: `1ddfb1a`
- **Accomplishments** (diselesaikan AI lain setelah handoff dari Kiro):
  - Struktur Menimbang/Mengingat diubah dari tabel bersarang ke grid/block — hanya item berikutnya yang turun, bukan seluruh bagian
  - TTD/Tembusan tidak bold, rata kiri, spacing rapi
  - Lampiran pagination: halaman pertama max 15 aset, tengah max 17, terakhir max 10
  - Lampiran continuation header hanya muncul di halaman lanjutan
  - `@page { margin-bottom: 28mm }` untuk BSrE footer safe area di semua halaman
  - Preview screen disamakan dengan CSS print
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/page.tsx`
- **Next Steps**:
  - [ ] Deploy issue #336 + #338 ke SSH production
  - [ ] Lanjut fitur berikutnya di /bmn/auction-candidates

---

**UPDATE SESI KIRO (2026-05-20 - Issue #336 + #338: Reorder Panel & SK Penghentian BMN):**
- **Objective**: Tambah fitur reorder aset terpilih (#336) dan dokumen SK Penghentian Penggunaan BMN (#338) di halaman `/bmn/auction-candidates`.
- **Status Issue #336**: MERGED (PR #337) ke `main`. Deploy ke SSH ditunda.
- **Status Issue #338**: Branch `issue/338-sk-penghentian-bmn` aktif, **BELUM PR**. Preview OK, print layout masih bermasalah.
- **GitHub**:
  - Issue #336: `feat(bmn): reorder selected assets before generating BA Koreksi`
  - PR #337: merged ke `main`
  - Issue #338: `feat(bmn): add SK Penghentian Penggunaan BMN document`
  - Branch: `issue/338-sk-penghentian-bmn`
- **Accomplishments Issue #336**:
  - Ganti state `selectedIds` (Set) → `orderedIds` (array) untuk menjaga urutan
  - Panel "Urutan Aset Terpilih" dengan drag-and-drop native + tombol ↑↓
  - Nomor urut merah (1, 2, 3, ...) per aset
  - Tampilkan `no_polisi` jika ada
  - Dokumen BA Koreksi menggunakan urutan dari panel
- **Accomplishments Issue #338**:
  - Tambah input Nomor SK (format `SK.____/K.18/TU/KAP.05/MM/YYYY`)
  - Tombol "Generate SK Penghentian" (amber) di action bar dan banner
  - Preview SK 3 halaman: KOP+Judul+Menimbang+Mengingat → MEMUTUSKAN+TTD+Tembusan → Lampiran tabel
  - KOP pakai `header-new.png` (sama dengan ST Builder)
  - Tabel lampiran: No, Kode Barang, NUP, Nama, Merk/Type, No Polisi, Tahun, Nilai, Kondisi, Keterangan + baris Jumlah
  - Print window pakai CSS eksplisit (tidak bergantung Tailwind)
  - Label Menimbang/Mengingat/Menetapkan/KESATU/KEDUA/KETIGA: tidak bold (sesuai dokumen resmi)
  - Halaman 1+2 digabung jadi satu artikel agar Menimbang+Mengingat+MEMUTUSKAN mengalir natural
  - `sk-mengingat-row { break-inside: avoid }` agar tiap item Mengingat tidak terpotong di tengah
- **Known Issues / Masalah Belum Selesai**:
  - **Mengingat masih turun semua ke halaman baru** saat cetak — `break-inside: avoid` pada `sk-mengingat-row` belum efektif di print window. Perlu investigasi lebih lanjut mengapa `break-inside` tidak berlaku.
  - **Margin bawah** (`@page { margin-bottom: 28mm }`) sudah ditambahkan tapi belum terverifikasi efektif karena masalah Mengingat belum selesai.
- **Key Files Modified**:
  - `frontend/src/app/bmn/auction-candidates/page.tsx`
- **Validation**:
  - `npx eslint --max-warnings=0` clean
  - `npx tsc --noEmit` clean
  - `npm run build` clean (terakhir dijalankan sebelum perubahan print CSS terbaru)

---

**UPDATE SESI CODEX (2026-05-19 - Issue #334: BMN Auction Candidates & BA Koreksi Kondisi Document):**
- **Objective**: Add a BMN `Aset Akan Di Lelang` sidebar page and the first auction/disposal document: `BERITA ACARA KOREKSI PERUBAHAN KONDISI BARANG MILIK NEGARA`.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #334 `feat(bmn): add auction candidate assets page`
  - PR: #335 `feat(bmn): add auction candidate document workflow (#334)` - merged to `main`
  - Branch: `issue/334-bmn-auction-candidates`
  - Commit: `814eb6a feat(bmn): add auction candidate document workflow (#334)`
  - Merge commit: `135ef77`
- **Accomplishments**:
  - Added BMN sidebar menu `Aset Akan Di Lelang` at `/bmn/auction-candidates`.
  - Built a candidate page that filters BMN assets by `Rusak Berat`, supports search, pagination, bulk select, and a process/preview flow.
  - Added BA Koreksi Kondisi document preview and print/save-PDF workflow with two A4 pages.
  - Used `frontend/public/header-terbaru.png` for the official letterhead.
  - Tuned page 1 body, signature spacing, `${ttd_pengirim}`, and page 2 lampiran/table/signature spacing based on user print-preview checks.
  - Matched ST Builder NIP and tembusan font size to the main letter text for both FOLU and non-FOLU layouts.
- **Key Files Modified**:
  - `frontend/src/app/bmn/layout.tsx`
  - `frontend/src/app/bmn/auction-candidates/page.tsx`
  - `frontend/public/header-terbaru.png`
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx`
- **Validation**:
  - `npx eslint "src/app/bmn/auction-candidates/page.tsx" "src/app/bmn/layout.tsx" "src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx" --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
  - Full `npm run lint -- --max-warnings=0` remains blocked by unrelated pre-existing lint issues in `portal` and `EmployeeAccessSheet` files.
- **Production Deploy**:
  - Server pulled `main` to `135ef77`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` and `bksda-nginx` containers are up.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.
  - Verified `https://bksdakaltim.net/bmn/auction-candidates` returns HTTP 307 to login because the route is protected.
- **Known Issues / Risks**:
  - Untracked local helper/credential files still exist and were intentionally not staged (`bksda-superapp.pem`, `service-account.json`, import/test scripts, and `frontend/public/header.png`).
  - Server still has pre-existing untracked `backend/seed_admin.php`.

---

**UPDATE SESI CODEX (2026-05-19 - Issue #332: ST Builder TTE Placeholder & Tembusan Numbering):**
- **Objective**: Fix Surat Tugas Builder print/PDF alignment for Srikandi TTE placement and non-FOLU tembusan numbering.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #332 `fix(kepegawaian): align TTE placeholder and tembusan numbering`
  - PR: #333 `fix(kepegawaian): align TTE placeholder and tembusan (#332)` - merged to `main`
  - Branch: `issue/332-st-builder-tte-tembusan`
  - Commit: `8b79cab fix(kepegawaian): align TTE placeholder and tembusan (#332)`
  - Merge commit: `c67aca5`
- **Accomplishments**:
  - Shifted `${ttd_pengirim}` anchor to the right and tuned its vertical position for both FOLU and non-FOLU layouts.
  - Increased signature placeholder height to reserve space for large Srikandi TTE/QR overlays so they do not cover the Kepala Balai name/NIP.
  - Kept non-FOLU tembusan aligned with the signature/NIP area after the signature spacing change.
  - Changed non-FOLU tembusan numbering: one recipient renders without a number; two or more recipients render numbered rows. FOLU tembusan remains numbered.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx" --max-warnings=0` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
  - Full `npm run lint -- --max-warnings=0` remains blocked by unrelated pre-existing lint issues in `portal` and `EmployeeAccessSheet` files.
- **Production Deploy**:
  - Server pulled `main` to `c67aca5`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` and `bksda-nginx` containers are up.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.

---

**UPDATE SESI ANTIGRAVITY (2026-05-19 - Issue #330: Add No Rangka Field):**
- **Objective**: Add `no_rangka` (Chassis Number) field specifically for motor vehicles that have a license plate.
- **Status**: Ready for PR and deployment.
- **GitHub**:
  - Issues: #330
  - Branch: `feat/330-add-no-rangka`
- **Accomplishments**:
  - Added a new migration for `no_rangka` in the `bmn_assets` table.
  - Updated the backend `Asset` model, `AssetResource`, and crucial validation rules in `UpdateAssetRequest.php`.
  - Implemented conditional rendering in the frontend `page.tsx` so that `no_rangka` is only editable/visible under `Kendaraan & Sertifikat` when the asset is a vehicle and has a `no_polisi`.
- **Key Files Modified**:
  - `backend/database/migrations/2026_05_19_134552_add_no_rangka_to_bmn_assets_table.php`
  - `backend/app/Modules/Bmn/Models/Asset.php`
  - `backend/app/Modules/Bmn/Resources/AssetResource.php`
  - `backend/app/Modules/Bmn/Requests/UpdateAssetRequest.php`
  - `frontend/src/app/bmn/assets/[id]/page.tsx`

---

**UPDATE SESI ANTIGRAVITY (2026-05-19 - Issue #329: BPKB & STNK Upload & Prod Fix):**
- **Objective**: Implement vehicle document (BPKB/STNK) uploads and fix missing "Pilih Semua" buttons in the production environment.
- **Status**: MERGED to `main` and DEPLOYED to Prod.
- **GitHub**:
  - Issues: #329
  - Branch: `feat/329-upload-bpkb-stnk`
- **Accomplishments**:
  - Executed migration to add 4 BPKB and 2 STNK slots in `bmn_assets`.
  - Updated `Asset` model `$fillable` and `forceDeleted` handler to support the new file paths.
  - Refactored `PhotoGallery.tsx` and `page.tsx` to conditionally display a "Dokumen Kendaraan" section for `ALAT ANGKUTAN BERMOTOR` only.
  - Repositioned the "No BPKB" field from the Dokumen tab to the Identitas BMN tab.
  - Resolved a production bug on `bksdakaltim.net` where Issue #324 features were missing. The root cause was an outdated backend Docker image which was then fully rebuilt using `docker-compose build backend`.
- **Key Files Modified**:
  - `backend/database/migrations/2026_05_19_112752_add_bpkb_stnk_photos_to_bmn_assets_table.php`
  - `backend/app/Modules/Bmn/Models/Asset.php`
  - `backend/app/Modules/Bmn/Controllers/AssetPhotoController.php`
  - `frontend/src/app/bmn/assets/[id]/_components/PhotoGallery.tsx`
  - `frontend/src/app/bmn/assets/[id]/page.tsx`

---

**UPDATE SESI ANTIGRAVITY (2026-05-19 - Issue #326 & #328: BMN Disposal Invalid Date Fix & RustFS Cleanup):**
- **Objective**: Fix "Invalid Date" display for disposed assets and ensure physical files are deleted from RustFS on permanent deletion.
- **Status**: MERGED to `main`.
- **GitHub**:
  - Issues: #326 `fix(bmn): disposal page shows Invalid Date`
  - PRs: #327 (Invalid Date Fix), #328 (RustFS Cleanup)
  - Branches: `issue/326-disposal-invalid-date`, `fix/326-cleanup-force-delete`
- **Root Causes**:
  - `AssetResource.php` omitted `deleted_at`, causing frontend to pass `undefined` to `new Date()`.
  - `AssetController::bulkForceDelete` used query builder deletion, bypassing Eloquent model events, which left orphaned files in S3.
- **Accomplishments**:
  - Included `deleted_at` in `AssetResource`.
  - Added null safety and correct `id-ID` locale date formatting in `bmn/disposal/page.tsx`.
  - Added `booted` method to `Asset` model listening to `forceDeleted` event to delete all 5 photo paths from storage.
  - Refactored `bulkForceDelete` to fetch models and loop over them to trigger the `forceDeleted` events.
- **Key Files Modified**:
  - `backend/app/Modules/Bmn/Resources/AssetResource.php`
  - `frontend/src/app/bmn/disposal/page.tsx`
  - `backend/app/Modules/Bmn/Models/Asset.php`
  - `backend/app/Modules/Bmn/Controllers/AssetController.php`
- **Validation**:
  - `npx eslint "src/app/bmn/disposal/page.tsx"` clean.
  - `npx tsc --noEmit` clean.
  - `php -l` on modified backend files clean.
- **Next Steps**:
  - [x] Deploy BMN disposal fix & RustFS cleanup to production.
  - [ ] Inventory module improvements.
  - [ ] DeReporting module improvements.

---

**UPDATE SESI CODEX (2026-05-19 - Issue #320: Production Storage Proxy + Employee ST Link):**
- **Objective**: Fix production profile photo SSL errors and employee-detail ST create route 404.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #320 `fix(production): route storage through main domain and fix employee ST link`
  - PR: #321 `fix(production): proxy storage and employee ST link (#320)` - merged to `main`
  - Branch: `issue/320-prod-storage-and-st-link`
  - Commit: `d940ecc fix(production): proxy storage and employee ST link (#320)`
  - Merge commit: `36298ca`
- **Root Causes**:
  - Profile photos used `https://storage.bksdakaltim.net/...`, but the active certificate does not match that subdomain, causing `ERR_CERT_COMMON_NAME_INVALID`.
  - Employee assignment history linked to `/surat-tugas/create?employee_id=...`, but the dashboard route is `/kepegawaian/surat-tugas/create`.
- **Accomplishments**:
  - Changed production storage URL to same-origin `https://bksdakaltim.net/storage`.
  - Added HTTPS `/storage/` proxy in `deploy/nginx.conf` to RustFS bucket `bksda`.
  - Updated `docker-compose.prod.yml` backend `AWS_URL` and frontend `NEXT_PUBLIC_STORAGE_URL`.
  - Kept frontend API build arg on `https://bksdakaltim.net/api`.
  - Added Next Image remote patterns for `bksdakaltim.net/storage`, `www.bksdakaltim.net/storage`, and legacy `storage.bksdakaltim.net`.
  - Fixed employee detail history CTA to `/kepegawaian/surat-tugas/create?employee_id=...`.
  - Added `employee_id` query handling in ST create page so the selected employee is auto-added.
  - Replaced `any` in `AssignmentLetterHistory` preview state with typed preview data while touching the file.
- **Key Files Modified**:
  - `deploy/nginx.conf`
  - `docker-compose.prod.yml`
  - `frontend/next.config.ts`
  - `frontend/src/app/kepegawaian/_components/AssignmentLetterHistory.tsx`
  - `frontend/src/app/kepegawaian/surat-tugas/create/page.tsx`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/_components/AssignmentLetterHistory.tsx" "src/app/kepegawaian/surat-tugas/create/page.tsx" "next.config.ts"` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
  - `php -l backend/app/Http/Controllers/Api/AuthController.php` clean.
  - `php -l backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php` clean.
- **Production Deploy**:
  - Server pulled `main` to `36298ca`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated `backend`, `frontend`, and `nginx` services with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d backend frontend nginx`.
  - Reloaded nginx inside `bksda-nginx`.
  - Verified backend env `AWS_URL=https://bksdakaltim.net/storage`.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.
  - Verified `https://bksdakaltim.net/kepegawaian/surat-tugas/create?employee_id=78` returns HTTP 200.
  - Verified legacy `https://storage.bksdakaltim.net/...` still has SSL trust error, so new same-origin URLs are required.
- **Known Issues / Risks**:
  - Untracked local helper/credential files still exist and were intentionally not staged (`bksda-superapp.pem`, `service-account.json`, import/deploy test scripts).
  - Server working tree still has pre-existing untracked `backend/seed_admin.php`; previous local `docker-compose.prod.yml` diff was incorporated into repo and is now clean.
- **Next Steps**:
  - [ ] Re-test production employee detail photo upload and portal profile photo upload.
  - [ ] Re-test employee detail -> Buat Surat Tugas opens `/kepegawaian/surat-tugas/create?employee_id=...` and auto-selects employee.
  - [ ] Import BMN Excel in production.
  - [ ] Continue styling public sub-pages (/kawasan, /tsl, /galeri, /publikasi).

---

**UPDATE SESI CODEX (2026-05-19 - Issue #318: ST Builder Bottom Print Margin):**
- **Objective**: Keep the improved bottom print spacing from the BSrE footer test, but remove the temporary BSrE footer text from final output.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #318 `fix(surat-tugas): remove BSrE test footer from print`
  - PR: #319 `fix(surat-tugas): reserve bottom print margin (#318)` - merged to `main`
  - Branch: `issue/318-remove-bsre-test-footer`
  - Commit: `e91f546 fix(surat-tugas): reserve bottom print margin (#318)`
  - Merge commit: `83f89c6`
- **Accomplishments**:
  - Removed the temporary BSrE footer test from the final diff.
  - Kept the larger print bottom margin for ST Builder print output.
  - `@page` margin is now `3cm 1cm 1.9cm 1.55cm`.
  - `@page :first` margin is now `0.7cm 1cm 1.9cm 1.55cm`.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx" "src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx"` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
- **Production Deploy**:
  - Server pulled `main` to `83f89c6`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` and `bksda-nginx` containers are up.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.
- **Known Issues / Risks**:
  - Untracked local helper/credential files still exist and were intentionally not staged (`bksda-superapp.pem`, `service-account.json`, import/deploy test scripts).
  - Server working tree still has pre-existing local changes not touched by this deploy: modified `docker-compose.prod.yml` and untracked `backend/seed_admin.php`.
- **Next Steps**:
  - [ ] Re-test ST Builder print preview spacing on production.
  - [ ] Import BMN Excel in production.
  - [ ] Continue styling public sub-pages (/kawasan, /tsl, /galeri, /publikasi).

---

**UPDATE SESI CODEX (2026-05-18 - Issue #316: ST Builder Untuk Print Pagination):**
- **Objective**: Fix FOLU print layout where the entire `Untuk` section moves to the next page when there are 2 employees, leaving unused space on the previous page.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #316 `fix(surat-tugas): allow Untuk section to paginate in FOLU print`
  - PR: #317 `fix(surat-tugas): allow Untuk print pagination (#316)` - merged to `main`
  - Branch: `issue/316-untuk-print-pagination`
  - Commit: `43c6c92 fix(surat-tugas): allow Untuk print pagination (#316)`
  - Merge commit: `76589fa`
- **Root Cause**:
  - The `Untuk` section was still rendered as nested table rows.
  - Print CSS has global `tr { page-break-inside: avoid; break-inside: avoid; }`, so Chrome treated the outer `Untuk` row as one unbreakable block and pushed it fully to page 2.
- **Accomplishments**:
  - Refactored `Untuk` from nested table rows to grid/block layout, matching the previous `Kepada` pagination fix.
  - Added `.untuk-section` and `.untuk-list` to print CSS with `break-inside: auto`.
  - Added `.untuk-entry` with `break-inside: avoid` so each numbered item stays intact while the list can paginate between items.
  - Verified build path locally for the changed files.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx`
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx" "src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx"` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
- **Production Deploy**:
  - Server pulled `main` to `76589fa`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` and `bksda-nginx` containers are up.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.
- **Known Issues / Risks**:
  - Untracked local helper/credential files still exist and were intentionally not staged (`bksda-superapp.pem`, `service-account.json`, import/deploy test scripts).
  - Server working tree still has pre-existing local changes not touched by this deploy: modified `docker-compose.prod.yml` and untracked `backend/seed_admin.php`.
- **Next Steps**:
  - [ ] Re-test FOLU print preview with 2 employees on production.
  - [ ] Import BMN Excel in production.
  - [ ] Continue styling public sub-pages (/kawasan, /tsl, /galeri, /publikasi).

---

**UPDATE SESI CODEX (2026-05-18 - Issue #314: ST Builder FOLU Funding Normalization):**
- **Objective**: Fix ST Builder edit mode so Surat Tugas submitted from `/surat-tugas` with `Dana Kerjasama FOLU` opens as FOLU instead of falling back to DIPA.
- **Status**: MERGED + DEPLOYED to production EC2.
- **GitHub**:
  - Issue: #314 `fix(surat-tugas): normalize FOLU funding in ST Builder`
  - PR: #315 `fix(surat-tugas): normalize FOLU funding in builder (#314)` - merged to `main`
  - Branch: `issue/314-folu-funding-builder`
  - Commit: `b7720de fix(surat-tugas): normalize FOLU funding in builder (#314)`
  - Merge commit: `f4a34ba`
- **Accomplishments**:
  - Added source-funding normalization in ST Builder so saved labels like `Dana Kerjasama FOLU`, `Dana Kerjasama FOLU NC 2&3`, and internal value `folu` all map to the Builder option `folu`.
  - Fixed the user-reported case where Inbox detail showed `Dana Kerjasama FOLU`, but clicking **Edit Surat Tugas** showed `DIPA`.
  - Added FOLU Menimbang helper that extracts kawasan names from `Tempat Spesifik` or from activity text containing `di ...`.
  - FOLU Menimbang now becomes: `bahwa dalam upaya menjaga kelestarian keanekaragaman hayati di [kawasan], perlu dilakukan kegiatan pengamanan dan perlindungan melalui Patroli SMART;` when the activity contains Smart Patrol/Patroli.
  - Applied the same FOLU Menimbang sync to direct ST create page and ST Builder edit flow.
  - Preserved manually edited Menimbang text by only auto-updating default/generated FOLU text.
- **Example Covered**:
  - `Melaksanakan perjalanan dinas dari Samarinda ke Kabupaten Kutai Barat dalam rangka melaksanakan Smart Patrol/Patroli Perlindungan Kawasan Konservasi di Suaka Margasatwa Kelian` + FOLU now generates Menimbang with `di Suaka Margasatwa Kelian`.
  - `Melaksanakan Smart Patrol/Patroli Perlindungan dan Pengamanan Kawasan Konservasi di Cagar Alam Muara Kaman Sedulang` + FOLU now generates Menimbang with `di Cagar Alam Muara Kaman Sedulang`.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx`
  - `frontend/src/app/kepegawaian/surat-tugas/create/page.tsx`
  - `frontend/src/lib/letter-utils.ts`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx" "src/app/kepegawaian/surat-tugas/create/page.tsx" "src/lib/letter-utils.ts"` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
- **Production Deploy**:
  - Server: `ssh -i bksda-superapp.pem ec2-user@15.135.114.1`
  - App path: `/home/ec2-user/bksda-superapp`
  - Pulled `main` to `f4a34ba`.
  - Rebuilt frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod build frontend`.
  - Recreated frontend with `docker-compose -f docker-compose.prod.yml --env-file .env.prod up -d frontend`.
  - Verified `bksda-frontend` and `bksda-nginx` containers are up.
  - Verified `https://bksdakaltim.net/login` returns HTTP 200.
- **Known Issues / Risks**:
  - Untracked local helper/credential files still exist and were intentionally not staged (`bksda-superapp.pem`, `service-account.json`, import/deploy test scripts).
  - Server working tree still has pre-existing local changes not touched by this deploy: modified `docker-compose.prod.yml` and untracked `backend/seed_admin.php`.
- **Next Steps**:
  - [ ] Re-test Inbox -> Edit Surat Tugas for submitted FOLU letters on production.
  - [ ] Import BMN Excel in production.
  - [ ] Continue styling public sub-pages (/kawasan, /tsl, /galeri, /publikasi).

---

**UPDATE SESI CODEX (2026-05-18 - Issue #312 Merge):**
- PR #313 for Issue #312 was merged into `main`.
- Merge commit: `f17c1049378f9b86b92c4cf2ff9e29982995adec`.
- Branch cleanup was handled by GitHub CLI.

**UPDATE SESI CODEX (2026-05-18 - Issue #312: ST Builder Print Layout Stabilization):**
- **Objective**: Stabilize ST Builder print output for FOLU and DIPA letters after production fixes.
- **Status**: READY FOR PR - local print tuning completed, pending PR review/merge and production deploy.
- **Accomplishments**:
  - KOP surat halaman 1 no longer cropped in Chrome print preview.
  - KOP is isolated from the main letter content so content margins do not affect the header.
  - Main letter content is wrapped in `.surat-content` for consistent left/right margins across page breaks.
  - Page 2+ keeps top margin via `@page` while page 1 gets a smaller top margin for KOP.
  - `Kepada` block was refactored from a single large table row into block/grid layout.
  - Employee entries now paginate per employee (`.employee-entry { break-inside: avoid }`) instead of moving the entire `Kepada` list to the next page.
  - Verified scenarios discussed in session: FOLU, DIPA, 1 employee, 4 employees, 7 employees, and 11 employees no longer force the whole employee list down.
- **Final Print CSS State**:
  - `@page { size: A4; margin: 3cm 1cm 1cm 1.55cm; }`
  - `@page :first { margin: 0.7cm 1cm 1cm 1.55cm; }`
  - `.kop-surat` remains outside `.surat-content` and uses print-only sizing/spacing.
  - `.surat-content { margin-left: 1.25cm; width: calc(100% - 2.2cm); margin-right: 0.95cm; }`
  - `.kepada-list` may break across pages, `.employee-entry` avoids splitting inside an employee.
- **Known Issues / Risks**:
  - Full project lint still has pre-existing errors outside this change (`AssignmentLetterHistory.tsx`, `portal/page.tsx`, `portal/surat-tugas/[id]/page.tsx`).
  - Only touched ST Builder print layout; untracked local deployment/import helper files and secrets were intentionally not staged.
  - Need production deploy after PR merge.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx`
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx`
  - `docs/HANDOFF.md`
  - `docs/progress.md`
- **Validation**:
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx"` clean.
  - `npx eslint "src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx"` clean.
  - `npx tsc --noEmit` clean.
  - `npm run build` clean.
  - Full `npm run lint -- --max-warnings=0` not clean due to unrelated pre-existing files noted above.
- **Next Steps**:
  - [ ] Push branch and open PR for issue #312.
  - [ ] Merge PR after review/testing.
  - [ ] Deploy ST Builder print fix to production.
  - [ ] Import BMN Excel in production.
  - [ ] Continue styling public sub-pages (/kawasan, /tsl, /galeri, /publikasi).

---

**UPDATE SESI KIRO (2026-05-17 Sore - Phase 37: Production Deployment to AWS EC2):**
- **Objective**: Deploy BKSDA SuperApp to production on AWS EC2 with domain bksdakaltim.net.
- **Status**: 🔄 IN PROGRESS — server running, DNS propagating
- **Accomplishments**:
  - **EC2 Instance**: t3.micro, Amazon Linux 2023, 30GB storage, ap-southeast-2
  - **Docker Setup**: Docker 25.0 + Docker Compose 5.1 installed
  - **All Containers Running**: PostgreSQL, RustFS, Backend (PHP-FPM), Frontend (Next.js), Nginx, Certbot
  - **Database Migrated**: All migrations pass (fixed ST migration order issue)
  - **Storage Ready**: RustFS bucket created with public-read policy
  - **Admin User Seeded**: `198001012005011001` / `Bksda2026!` (super_admin)
  - **DNS Configured** (Biznet NeoDNS):
    - A record: `@` → `15.135.114.1`
    - A record: `api` → `15.135.114.1`
    - CNAME: `www` → `bksdakaltim.net.`
  - **Frontend Accessible**: http://www.bksdakaltim.net ✅ (http://bksdakaltim.net waiting DNS propagation)
  - **Migration Fix**: Moved ST alter migrations to module folder (was running before create table)
  - **Security**: Added bksda-superapp.pem and service-account.json to .gitignore
- **Known Issues (to fix next session)**:
  - [ ] `https://bksdakaltim.net` — SSL not yet configured (need Let's Encrypt certbot)
  - [ ] `http://bksdakaltim.net` (without www) — DNS may still be propagating
  - [ ] API returns 500 on login — need to investigate (APP_KEY is set, likely CORS or Sanctum config)
  - [ ] Need to add `storage` subdomain DNS record for RustFS public access
  - [ ] Need to seed employee data (import Excel) on production
- **Server Details**:
  - IP: `15.135.114.1`
  - SSH: `ssh -i bksda-superapp.pem ec2-user@15.135.114.1`
  - App path: `/home/ec2-user/bksda-superapp`
  - Docker Compose: `docker-compose -f docker-compose.prod.yml --env-file .env.prod`
  - Admin login: `198001012005011001` / `Bksda2026!`
- **Key Files Created**:
  - `backend/Dockerfile` — PHP 8.2 FPM Alpine
  - `frontend/Dockerfile` — Multi-stage Next.js standalone
  - `docker-compose.prod.yml` — All 7 services
  - `deploy/nginx.conf` — Reverse proxy (frontend + API + storage)
  - `deploy/nginx-backend.conf` — PHP-FPM upstream
  - `deploy/setup.sh` — Setup script
- **Next Steps (for next session)**:
  - [ ] Verify DNS propagation for root domain
  - [ ] Setup SSL with Let's Encrypt (certbot)
  - [ ] Fix API 500 error (investigate Laravel logs on server)
  - [ ] Configure CORS for production domain
  - [ ] Add `storage.bksdakaltim.net` DNS record
  - [ ] Import BMN Excel data on production
  - [ ] Test all modules end-to-end on production
  - [ ] Update nginx.conf with SSL server blocks

---

---

**UPDATE SESI KIRO (2026-05-17 - Phase 36: RustFS Storage + Kepegawaian + Portal):**
- **Objective**: Migrate all file storage to RustFS (S3-compatible), enhance Kepegawaian module, fix Portal surat tugas visibility.
- **Accomplishments**:
  - **RustFS Object Storage** (Issue #127):
    - Added RustFS container to Docker Compose (API :9002, Console :9003)
    - Installed `league/flysystem-aws-s3-v3` for Laravel S3 driver
    - Migrated ALL modules from local disk to S3/RustFS
    - Created `php artisan storage:setup` command for bucket creation
    - Organized files per-entity: `bmn-photos/{asset-name}/`, `employees/{name}/foto-profil/`, `surat-tugas/{nomor}/`
    - Created `docs/RUSTFS-GUIDE.md` documentation
  - **BMN Hybrid Geotag Upload** (Issue #126):
    - Endpoint `POST /api/bmn/assets/{id}/geotag` now accepts file upload OR URL
    - Frontend: upload button + link input for geotag (mutual exclusive)
    - Migration: added `foto_geotag_path` column
    - Route changed from PUT to POST (multipart requires POST)
  - **Kepegawaian Enhancements**:
    - Fixed 500 error on employee create (NIP unique validation)
    - Dropdown Pangkat/Golongan (PNS I/a-IV/e + PPPK I-XVII + "Tidak ada pangkat")
    - Dropdown Penempatan (Kantor Balai + SKW I/II/III + 14 Resor)
    - Auto-create user account on employee create (default password: 123)
    - Editable biodata in employee detail (all fields with dropdowns)
    - Admin password reset button (`POST /employees/{id}/reset-password`)
    - Photo upload in employee detail + portal profile
    - Bulk update satuan_kerja (151 employees renamed)
    - Removed password reset from Access Sheet (duplicate)
  - **Portal Fixes**:
    - Surat tugas now visible for pegawai (`/api/surat-tugas/my` endpoint)
    - Formal letter preview (SuratTugasLetterPreview component)
    - Click outside to close preview
    - Print via new window (clean A4, no CSS conflicts)
    - ST count badge on initial load (not lazy)
    - Profile photo upload from portal
  - **Module Access Fix**:
    - `CheckModuleAccess` middleware supports multiple modules (OR logic)
    - Surat Tugas accessible by `kepegawaian` OR `surat_tugas` module access
  - **Upload Restrictions**:
    - Surat Tugas dasar surat: PDF only (no more PNG/JPG)
    - Download: detect file type from blob response
- **Key Files Created**:
  - `backend/app/Console/Commands/StorageSetupCommand.php`
  - `backend/app/Modules/Bmn/Migrations/2026_05_14_100000_add_foto_geotag_path_to_bmn_assets.php`
  - `frontend/src/components/SuratTugasLetterPreview.tsx`
  - `frontend/src/app/portal/surat-tugas/[id]/page.tsx`
  - `docs/RUSTFS-GUIDE.md`
  - `docs/issues/126-bmn-hybrid-geotag-upload.md`
  - `docs/issues/127-rustfs-object-storage.md`
- **Key Files Modified**:
  - `docker-compose.yml` — RustFS service
  - `backend/.env` / `.env.example` — S3 config
  - `backend/app/Modules/Bmn/Controllers/AssetPhotoController.php` — S3 + per-asset folders
  - `backend/app/Modules/Bmn/Resources/AssetResource.php` — Storage::url()
  - `backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php` — full rewrite (photo, create, reset)
  - `backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php` — myLetters, myShow, folder structure
  - `backend/app/Modules/SuratTugas/Routes/api.php` — /my endpoints, multi-module access
  - `backend/app/Http/Middleware/CheckModuleAccess.php` — variadic module support
  - `backend/app/Http/Controllers/Api/AuthController.php` — updatePhoto, updateProfile
  - `frontend/src/app/portal/page.tsx` — ST preview, fetch on load, photo upload
  - `frontend/src/app/kepegawaian/employees/[id]/page.tsx` — editable biodata, photo, reset pw
  - `frontend/src/app/kepegawaian/employees/create/page.tsx` — dropdowns
  - `frontend/src/app/kepegawaian/_components/AssignmentLetterHistory.tsx` — letter preview
  - `frontend/src/app/kepegawaian/_components/EmployeeAccessSheet.tsx` — removed pw reset
- **Next Steps**:
  - [ ] Style public sub-pages (/kawasan, /tsl, /galeri, /publikasi)
  - [ ] Deployment preparation (Vercel frontend + VPS backend + RustFS)
  - [ ] Mobile app spec (BMN + Kepegawaian)

---

## ⚠️ FITUR YANG DIMATIKAN SEMENTARA

### Google Sheets Sync (Surat Tugas) — DISABLED
- **File**: `backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php`
- **Apa yang dimatikan**:
  1. `appendSuratTugas()` — saat pegawai submit ST baru, data TIDAK lagi dikirim ke Google Sheets.
  2. `updateSuratTugas()` — saat admin approve/update status ST, data TIDAK lagi di-sync ke Google Sheets.
- **Alasan**: Dimatikan sementara atas permintaan user (belum dibutuhkan / menghindari error saat dev).
- **Cara mengaktifkan kembali**: Uncomment kedua blok yang ditandai `[DISABLED] Google Sheets` di file controller di atas.
- **Service file masih ada**: `backend/app/Services/GoogleSheetsService.php` (tidak dihapus, hanya tidak dipanggil).

---

**UPDATE SESI KIRO (2026-05-17 - Phase 35b: CMS Editor Fixes & Public Detail Page Redesign):**
- **Objective**: Fix CMS editor issues (React 19 compat, 405 save, alignment) and redesign public berita detail page matching bksdakaltim.ksdae.kehutanan.go.id.
- **Accomplishments**:
  - **CMS Editor Fixes**:
    - Fixed HTTP 405 on edit save — use `POST + _method=PUT` for multipart FormData (PR #311)
    - Fixed edit page not loading data — unwrap `res.data.data` from API response
    - Fixed React Query cache — invalidate edit cache after update
    - Added justify alignment to Quill toolbar
    - Fixed light/dark mode on editor + form inputs
    - Replaced `react-quill` with `react-quill-new` (React 19 `findDOMNode` fix)
  - **CMS Admin UX**:
    - Removed "Urutan" field from Profil, Links, Categories forms
    - Replaced all `window.confirm()` with toast confirmation
    - Changed CrudFormDrawer from sidebar to **centered dialog modal**
    - Fixed textarea dark-only styling
  - **File Upload Fix**: Changed storage from `private` disk to `public` disk
  - **Public Berita Detail Page** — redesigned matching bksdakaltim.ksdae.kehutanan.go.id:
    - Hero banner gelap (thumbnail background + gradient overlay)
    - Breadcrumb (Beranda / Informasi)
    - Judul uppercase overlay
    - Thumbnail besar dengan date badge kuning (tanggal + bulan)
    - Metadata row (tanggal, author, views, sumber)
    - Sidebar "Informasi Terbaru" (thumbnail + timestamp + judul)
    - Content area dengan `&nbsp;` → regular space replacement for clean justify
  - **Quill Alignment CSS**: Added rules to `style.css` (last-loaded) + inline `<style>` tags
  - **Overflow fix**: `overflow-wrap: break-word` + `max-width: 100%` on images
- **Key Files Modified**:
  - `frontend/src/app/(publik)/informasi/[slug]/page.tsx` — REWRITE (bksdakaltim design)
  - `frontend/src/app/(publik)/page/[slug]/page.tsx` — alignment CSS
  - `frontend/src/app/cms/informasi/create/page.tsx` — Quill upgrade + light mode
  - `frontend/src/app/cms/informasi/[id]/page.tsx` — 405 fix + data loading + cache
  - `frontend/src/app/cms/_components/CrudFormDrawer.tsx` — centered dialog + file upload fix
  - `frontend/src/app/cms/_components/CrudPageFactory.tsx` — toast confirm
  - `frontend/src/app/cms/profil/page.tsx` — removed urutan
  - `frontend/src/app/cms/links/page.tsx` — removed urutan
  - `frontend/src/app/cms/categories/page.tsx` — removed urutan
  - `frontend/public/assets/css/style.css` — Quill alignment rules appended
  - `frontend/src/app/globals.css` — Quill alignment CSS
  - `backend/app/Modules/CMS/Traits/AdminCrudTrait.php` — public disk upload
- **GitHub PRs**: #311 ✅ MERGED (405 fix)
- **Next Steps**:
  - [ ] Style sub-pages (/kawasan, /tsl, /galeri, /publikasi) matching bksdakaltim design
  - [ ] CMS: populate initial content (profil, kawasan, TSL)
  - [ ] Homepage: test with real CMS data
  - [ ] Deployment preparation

---

**UPDATE SESI KIRO (2026-05-16 Malam - Phase 35: Public Website & CMS Upgrade):**
- **Objective**: Build public-facing website for bksda-superapp matching superapp-inventory design, fix CMS admin issues.
- **Accomplishments**:
  - **Backend Public API**:
    - Added `GET /api/cms/public/home` — aggregate homepage endpoint (banners, news, tsls, kawasans, photos, videos, profil, kepala, website)
    - Added `GET /api/cms/public/page/{slug}` — generic CMS page renderer for profil pages (sejarah, organisasi, kepala-balai)
    - PR #307 ✅ MERGED
  - **Homepage Premium Design** (matching superapp-inventory):
    - Full-screen banner carousel (90vh, auto-rotate 6s, CSS animations)
    - Profil section with Bootstrap grid
    - TSL tabbed wildlife gallery (circular thumbnails)
    - YouTube video carousel with thumbnail navigation
    - Photo marquee gallery (infinite horizontal scroll)
    - News grid (headline + sidebar layout with gold accent)
    - Kepala Balai sambutan section
    - Static assets copied (Bootstrap CSS, style.css, responsive.css, flaticon, Font Awesome, images)
    - PR #308 ✅ MERGED, PR #310 ✅ MERGED
  - **Public Pages**:
    - `/profil` — Hub page with 3 cards (Sejarah, Organisasi, Kepala Balai)
    - `/page/[slug]` — Generic CMS page renderer with prose styling + breadcrumbs
    - PR #309 ✅ MERGED
  - **PublicLayout Component** (`src/components/layout/PublicLayout.tsx`):
    - Full header: top bar (alamat, jam, telepon, sosmed) + sticky navigation + search + CTA
    - Mobile drawer menu with accordion sub-items
    - 4-column dark footer with gold accent, WhatsApp float
    - Hardcoded menu (tidak pakai menu management)
  - **Navbar Hardcoded** — Menu items: Beranda, Profil (dropdown: Sejarah, Organisasi, Kepala Balai), TSL, Kawasan, Informasi, Galeri, Publikasi
  - **CMS Admin Fixes**:
    - Replaced `react-quill` with `react-quill-new` (React 19 compatibility — `findDOMNode` error fixed)
    - Added justify alignment to Quill toolbar (`{ align: [] }`)
    - Fixed editor light/dark mode styling
    - Fixed edit page not loading data (unwrap API response `res.data.data`)
    - Fixed file upload: changed from `private` disk to `public` disk (`storage/app/public/cms/`)
    - Created `.env.local` with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_STORAGE_URL`
    - Removed "Urutan" field from Profil, Links, Categories pages
    - Replaced all `window.confirm()` with toast confirmation (sonner)
    - Changed CrudFormDrawer from sidebar slide to **centered dialog modal**
    - Fixed textarea dark-mode-only styling to dual-mode
  - **Pre-existing Fix**: Portal page TypeScript error (string vs number id comparison)
  - **Google Sheets Sync**: Disabled temporarily in AssignmentLetterController
- **Key Files Created/Modified**:
  - `backend/app/Modules/CMS/Controllers/Public/PublicController.php` — 2 new methods (home, pageShow)
  - `backend/app/Modules/CMS/Routes/public.php` — 2 new routes
  - `backend/app/Modules/CMS/Traits/AdminCrudTrait.php` — public disk upload
  - `frontend/src/components/layout/PublicLayout.tsx` — NEW (full layout component)
  - `frontend/src/app/page.tsx` — REWRITE (premium homepage)
  - `frontend/src/app/(publik)/layout.tsx` — uses PublicLayout
  - `frontend/src/app/(publik)/profil/page.tsx` — NEW
  - `frontend/src/app/(publik)/page/[slug]/page.tsx` — NEW
  - `frontend/src/app/(publik)/_components/PublicNavbar.tsx` — hardcoded menu
  - `frontend/src/app/cms/_components/CrudFormDrawer.tsx` — dialog modal
  - `frontend/src/app/cms/_components/CrudPageFactory.tsx` — toast confirm
  - `frontend/src/app/cms/informasi/create/page.tsx` — Quill upgrade + light mode
  - `frontend/src/app/cms/informasi/[id]/page.tsx` — Quill upgrade + data fix
  - `frontend/src/app/cms/informasi/page.tsx` — toast confirm
  - `frontend/src/app/cms/profil/page.tsx` — removed urutan
  - `frontend/src/app/cms/links/page.tsx` — removed urutan
  - `frontend/src/app/cms/categories/page.tsx` — removed urutan
  - `frontend/public/assets/` — CSS, fonts, images (from superapp-inventory)
- **GitHub PRs**: #307, #308, #309, #310 ✅ ALL MERGED
- **Next Steps**:
  - [ ] Style sub-pages (informasi, kawasan, tsl, galeri, publikasi) to match superapp-inventory design
  - [ ] Public page `/hubungi-kami` — contact form integration
  - [ ] CMS: Website settings page (logo, alamat, sosmed) — populate data
  - [ ] CMS: Seed initial content (profil sejarah/organisasi, kawasan, TSL, dll)
  - [ ] Fix public sub-pages to use PublicLayout (currently some use old PublicNavbar/Footer)
  - [ ] Deployment preparation

**UPDATE SESI ANTIGRAVITY (2026-05-16 Sore - Phase 34: Portal Dashboard Refinement & Data Integrity):**
- **Objective**: Refine the BKSDA SuperApp Portal dashboard to ensure accurate asset tracking, data security for Surat Tugas, and a polished user experience.
- **Accomplishments**:
  - **Data Integrity & Security**: 
    - **ST Security**: Added `employee_id` filter to `AssignmentLetterController` to prevent data leakage in the portal dashboard.
    - **BMN Asset Logic**: Enhanced `AssetController` with fuzzy name matching (`pengguna` column) and title-agnostic search to ensure assets appear for employees even if NIP links are missing.
    - **Deduplication**: Implemented frontend logic in `portal/page.tsx` to exclude assets currently appearing in "Pinjaman Aktif" from the "Aset Saya" list.
  - **UI Refinement**:
    - **Rich Metadata**: Updated asset cards to show Merk/Tipe, NUP Lama, and No. Polisi (for vehicles).
    - **Dashboard Badges**: Added dynamic counts (badges) to all tabs (Aset Saya, Pinjaman Aktif, Surat Tugas) for immediate visibility.
    - **Fuzzy Search Helper**: Added `formatMerkTipe` utility to clean up redundant brand/model strings.
  - **Linting & Stability**:
    - Fixed React Hook ordering issue in `portal/page.tsx`.
    - Resolved `@typescript-eslint/no-explicit-any` warnings in the portal component.
- **Key Files Modified**:
  - `backend/app/Modules/Kepegawaian/Controllers/AssignmentLetterController.php` (Security filter)
  - `backend/app/Modules/BMN/Controllers/AssetController.php` (Fuzzy search logic)
  - `frontend/src/app/portal/page.tsx` (UI, Filtering, Badges, Types)
- **Next Steps**:
  - Create Pull Request for `feature/module-themes` (merging Phase 33 & 34).
  - Preparation for Production / Server Deployments.

---
| **GitHub Issues** | #305 (BMN Loan + Dark Mode), Phase 32 (Dark Mode Finalization) |
| **Admin Login** | Username: `198001012005011001` / Password: `Bksda2026!@#` |

---

**UPDATE SESI ANTIGRAVITY (2026-05-16 Sore - Phase 33: Module Themes & Fluid Layouts):**
- **Objective**: Standardize BKSDA SuperApp branding with distinct module colors and unify layout sizing across all modules to a fluid standard (`p-6 md:p-10`).
- **Accomplishments**:
  - **Color Branding System**: 
    - **Kepegawaian**: Migrated from generic emerald/slate to **Blue** (`blue-600`, `blue-50`) to establish a formal HR identity.
    - **Inventory**: Migrated from emerald to **Orange/Amber** (`orange-600`, `amber-500`) for clear differentiation from BMN.
    - **BMN**: Maintained identity as **Emerald** (green).
    - **CMS** & **DeReporting**: Verified they are correctly utilizing **Teal** and **Violet** respectively.
  - **Layout Standardization**:
    - Removed restrictive wrappers (`max-w-7xl`, `max-w-5xl`) in main layout containers.
    - Applied standard fluid padding `className="p-6 md:p-10 space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500"` to all sub-pages in Kepegawaian and BMN.
    - Verified DeReporting and CMS already adhere to this fluid standard.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/` (All components: AssignmentHistoryTab, AccessSheet, Builder, etc.)
  - `frontend/src/app/inventory/` (Mass replacement of emerald/teal to orange/amber across all pages)
  - `frontend/src/app/bmn/` (All page wrappers updated to `p-6 md:p-10`)
- **Next Steps**:
  - Create Pull Request for `feature/module-themes`.
  - API & Frontend Integrations / Testing.

---

**UPDATE SESI ANTIGRAVITY (2026-05-16 Siang - Phase 32: Full Dark Mode Finalization):**
- **Objective**: Complete the dark mode migration across ALL remaining modules — eliminate all hardcoded `slate` colors and ensure every page works in both light and dark themes.
- **Accomplishments**:
  - **Phase 1 — Module-wide Audit & Fix (CMS, DeReporting, Kepegawaian, BMN core)**:
    - CMS: Dashboard, Layout, CrudPageFactory, CrudFormDrawer, Informasi — converted from dark-only to dual-mode.
    - DeReporting: Dashboard, Internal page, FilteredReportTable — fixed light mode issues.
    - Kepegawaian: ST Builder, ST Create, ST Inbox — full dual-mode support.
    - BMN core: Dashboard, Layout, Assets list, Loans, Loans/create, Maintenances, Disposal — migrated from `slate` to `zinc` with `dark:` variants.
    - Portal: Full dark mode refinement.
    - Inventory: Items page, Dashboard — dual-mode.
  - **Phase 2 — Targeted Remaining Pages**:
    - `bmn/import-review/page.tsx` — Light-only → dual-mode (header, upload section, batch history cards).
    - `bmn/reports/page.tsx` — Light-only → dual-mode (header, report cards, icon backgrounds).
    - `bmn/assets/[id]/page.tsx` — slate → zinc (hero card, quick stats, tabs, history tab).
    - `bmn/assets/[id]/_components/DetailSection.tsx` — Full refactor of **all 8 sub-components** (DetailRow, EditableRow, CurrencyRow, EditableCurrencyRow, EditableSelectRow, EditableEmployeeRow, AreaRow, BadgeRow).
    - `bmn/assets/[id]/_components/PhotoGallery.tsx` — Full dark mode (container, header, empty slots, verified banner, labels, action buttons, geotag input).
    - `inventory/transactions/page.tsx` — Dark-only → dual-mode (filter bar, table, pagination footer).
    - `inventory/stock-out/page.tsx` — Dark-only → dual-mode (form, labels, inputs, select, buttons).
    - `inventory/stock-in/page.tsx` — Dark-only → dual-mode (form, labels, inputs, select, buttons).
    - `kepegawaian/surat-tugas/builder/[id]/page.tsx` — Kota input field fixed (missed in Phase 31).
  - **Design Standard Adopted**:
    - Background: `bg-white dark:bg-zinc-900` or `bg-zinc-50 dark:bg-zinc-950`
    - Text: `text-zinc-900 dark:text-white` or `text-zinc-500 dark:text-zinc-400`
    - Borders: `border-zinc-200 dark:border-zinc-800`
    - Hover: `hover:bg-zinc-50 dark:hover:bg-zinc-800/30`
    - Accent badges: `bg-emerald-50 dark:bg-emerald-500/10`
  - **Build Verified**: `npx next build` → exit code 0 ✅
- **Key Files Modified (31 files total)**:
  - `frontend/src/app/bmn/assets/[id]/page.tsx`
  - `frontend/src/app/bmn/assets/[id]/_components/DetailSection.tsx`
  - `frontend/src/app/bmn/assets/[id]/_components/PhotoGallery.tsx`
  - `frontend/src/app/bmn/import-review/page.tsx`
  - `frontend/src/app/bmn/reports/page.tsx`
  - `frontend/src/app/bmn/{page,layout,assets/page,loans/page,loans/create/page,maintenances/page,disposal/page}.tsx`
  - `frontend/src/app/inventory/{page,items/page,transactions/page,stock-in/page,stock-out/page}.tsx`
  - `frontend/src/app/kepegawaian/surat-tugas/{builder/[id]/page,create/page,inbox/page}.tsx`
  - `frontend/src/app/dereporting/{page,internal/page,_components/FilteredReportTable}.tsx`
  - `frontend/src/app/cms/{page,layout,informasi/page,_components/CrudPageFactory,_components/CrudFormDrawer}.tsx`
  - `frontend/src/app/portal/page.tsx`
- **Dark Mode Status (COMPLETE)**:
  - [x] Portal Dashboard
  - [x] BMN — All pages (Dashboard, Assets, Asset Detail, DetailSection, PhotoGallery, Loans, Create, Import Review, Reports, Maintenances, Disposal)
  - [x] Inventory — All pages (Dashboard, Items, Transactions, Stock-In, Stock-Out)
  - [x] Kepegawaian — All pages (ST Inbox, ST Create, ST Builder)
  - [x] DeReporting — All pages (Dashboard, Internal, FilteredReportTable)
  - [x] CMS — All pages (Dashboard, Layout, Informasi, CrudPageFactory, CrudFormDrawer)

---

**UPDATE SESI ANTIGRAVITY (2026-05-16 - Phase 31: BMN Loan Optimization & Comprehensive Dark Mode):**
- **Objective**: Modernize BMN Loan UI and implement full Dark Mode support across core modules.
- **Accomplishments**:
  - **BMN Loan Module Overhaul**: 
    - Rewrote `/bmn/loans` to match the Assets catalog UI (Emerald theme, clean header, inline search/filter).
    - Fixed Vehicle Icon bug in select tables (only shows for assets with valid plate numbers).
    - Standardized Action Buttons in `/bmn/loans/create` (consistent variants and emerald colors).
  - **Comprehensive Dark Mode Support**:
    - Added `dark:` utility classes across:
      - **Portal Dashboard** (`/portal`): Full support for all cards, header, and profile sidebar.
      - **BMN Module**: Assets list, Asset details (all 5 tabs), Loan list, and Loan creation form.
      - **Inventory Sidebar**: Smooth transitions between light/dark for the main navigation.
    - Automated mapping of ~20 common utility classes (bg-white, border-slate-200, etc.) via Node.js patch script.
  - **Performance & Cleanup**:
    - Reduced DOM nesting in BMN tables.
    - Cleaned up hardcoded `bg-white` and `text-slate-900` in favor of theme-aware classes.
- **Key Files Modified**:
  - `frontend/src/app/portal/page.tsx`
  - `frontend/src/app/bmn/assets/page.tsx`
  - `frontend/src/app/bmn/assets/[id]/page.tsx`
  - `frontend/src/app/bmn/loans/page.tsx`
  - `frontend/src/app/bmn/loans/create/page.tsx`
  - `frontend/src/app/inventory/_components/InventorySidebar.tsx`
- **Next Steps**:
  - [x] ~~Audit Dark Mode in minor modules (DeReporting, Kepegawaian, CMS)~~ ✅ Phase 32
  - [x] ~~Verify form validation behavior in dark mode~~ ✅ Phase 32
  - [x] ~~Fine-tune Emerald color contrast for accessibility in dark mode~~ ✅ Phase 32

---

**UPDATE SESI KIRO (2026-05-13 - Phase 27: BMN Import Review/Diff/Approve + Fixes):**
- **Objective**: Implement Import Review/Diff/Approve flow + fix create form + disposal page upgrade.
- **Accomplishments**:
  - **Import Review/Diff/Approve** (full feature):
    - Backend: staging table (`bmn_import_batches` + `bmn_import_staging`), `ImportReviewController` (6 endpoints), `AssetStagingImport` class
    - Frontend: `/bmn/import-review` (upload + batch history), `/bmn/import-review/[batchId]` (diff table, select/deselect, approve/reject)
    - Diff detection: compare ALL 80 fields, normalize numbers (no false positive .00), detect soft-deleted assets as "update" (restore)
    - Approve: upsert logic (restore trashed + update, or insert new)
    - After approve → redirect to `/bmn/assets` with cache invalidation
  - **DB Rename** (migration):
    - `nama_pemilik` → `nama` (match Excel header "Nama")
    - `nama_pengguna_bmn` → `nama_pengguna` (match Excel header "Nama Pengguna")
  - **AssetImportDialog** rewritten → now uses import-review flow (upload → redirect to review page)
  - **Disposal Page** upgraded:
    - Checkbox select (single + all)
    - Bulk Restore button
    - Bulk Force Delete button (with confirmation)
    - Pagination (10/50/100 per page)
  - **Confirm Dialog**: Replaced all `window.confirm()` with `useConfirm()` hook (proper modal)
  - **Toast position**: Moved from top-right to bottom-right (less intrusive)
  - **Create Form** improvements:
    - Added: NUP Lama (optional), Tipe for Kendaraan, No BPKB for Kendaraan
    - Added: Step 5 "Foto" — link geotag URL + upload 4 sisi (depan/belakang/kiri/kanan)
    - Auto-fill on save: `merk_tipe`, `tahun_perolehan`, `nilai_perolehan_pertama`, `nama`, 9x "Tidak" defaults
    - Removed: "Keterangan" field (not in 80 columns)
    - Removed: duplicate "Nama Pengguna" from Step 3
    - Added: "Intra/Extra" dropdown in Step 3
  - **Detail Page**: Added missing fields — `nama`, `tahun_perolehan`, `kode_kab_kota`, `kode_provinsi`, `nama_pengguna` (separate from pengguna)
- **Key Files Created**:
  - `backend/app/Modules/Bmn/Migrations/2026_05_13_120000_create_bmn_import_batches_table.php`
  - `backend/app/Modules/Bmn/Migrations/2026_05_13_130000_rename_nama_pemilik_and_nama_pengguna_bmn.php`
  - `backend/app/Modules/Bmn/Models/ImportBatch.php`
  - `backend/app/Modules/Bmn/Models/ImportStaging.php`
  - `backend/app/Modules/Bmn/Controllers/ImportReviewController.php`
  - `backend/app/Modules/Bmn/Imports/AssetStagingImport.php`
  - `frontend/src/app/bmn/import-review/page.tsx`
  - `frontend/src/app/bmn/import-review/[batchId]/page.tsx`
- **Key Files Modified**:
  - `backend/app/Modules/Bmn/Routes/api.php` — 6 new routes + bulk-restore + bulk-force-delete
  - `backend/app/Modules/Bmn/Controllers/AssetController.php` — bulkRestore, bulkForceDelete
  - `backend/app/Modules/Bmn/Models/Asset.php` — renamed fields
  - `backend/app/Modules/Bmn/Resources/AssetResource.php` — renamed fields
  - `backend/app/Modules/Bmn/Imports/AssetImport.php` — renamed fields
  - `backend/app/Modules/Bmn/Exports/AssetExport.php` — renamed fields
  - `backend/app/Modules/Bmn/Requests/StoreAssetRequest.php` — renamed fields
  - `backend/database/seeders/BmnAssetSeeder.php` — renamed field
  - `frontend/src/app/bmn/layout.tsx` — added Import Review sidebar link
  - `frontend/src/app/bmn/assets/page.tsx` — useConfirm + invalidate disposal cache
  - `frontend/src/app/bmn/assets/[id]/page.tsx` — added missing fields in detail
  - `frontend/src/app/bmn/assets/create/page.tsx` — full rewrite (5 steps, foto, auto-fill)
  - `frontend/src/app/bmn/disposal/page.tsx` — full rewrite (select, restore, force delete, pagination)
  - `frontend/src/app/bmn/_components/AssetImportDialog.tsx` — redirect to import-review
  - `frontend/src/components/providers.tsx` — toast position bottom-right
- **API Endpoints (new)**:
  - `GET /api/bmn/import-review` — list batches
  - `POST /api/bmn/import-review/upload` — upload & parse to staging
  - `GET /api/bmn/import-review/{batchId}` — batch detail + rows
  - `POST /api/bmn/import-review/{batchId}/approve` — apply selected rows
  - `POST /api/bmn/import-review/{batchId}/reject` — discard batch
  - `POST /api/bmn/import-review/toggle-selection` — select/deselect rows
  - `POST /api/bmn/assets/bulk-restore` — restore soft-deleted assets
  - `POST /api/bmn/assets/bulk-force-delete` — permanently delete assets
- **Next Steps**:
  - [ ] STNK Countdown — tanggal_pajak_stnk + tanggal_ganti_plat + countdown badge
  - [ ] Edit inline di detail page
  - [ ] Tembusan field di ST builder & preview
  - [ ] Multi-page testing (surat panjang)
  - [ ] Signature integration
  - [ ] Apply RBAC to Inventory, DeReporting, CMS

---

**UPDATE SESI KIRO (2026-05-12 - Phase 26: BMN Module Full Upgrade):**
- **Objective**: Upgrade BMN module — dashboard, 80 kolom, photo gallery, bulk ops, export/import.
- **Accomplishments**:
  - Dashboard real API, assets table (bulk delete, pagination, filters, export with/without NUP Lama)
  - Asset detail: hero card + tabs + all 80 columns + photo gallery (lightbox + keyboard nav + ZIP download)
  - Database: 80 kolom migration + 5 foto kolom + seed 1613 aset dari ASET.xlsx
  - Import rewrite: handle all 80 columns + auto UUID + batch insert
  - Export rewrite: all 80 columns + option include/exclude NUP Lama
  - Photo system: upload 4 sisi + geotag link + download individual/batch ZIP + copy link
  - All sub-pages rewritten: loans (return action), maintenance, disposal, reports
  - Route conflict fix, per_page param, page persist in URL
- **In Progress (belum selesai)**:
  - [x] Create page: form dinamis per jenis BMN (Kendaraan/Tanah/Bangunan/Peralatan) ✅ DONE
  - [ ] STNK: tanggal_pajak_stnk + tanggal_ganti_plat + countdown badge
  - [ ] Import Review/Diff/Approve (upload → compare → approve)
  - [ ] Dashboard alert: kendaraan pajak expired
  - [ ] Edit inline di detail page
  - [ ] Dashboard alert: kendaraan pajak expired
  - [ ] Edit inline di detail page
- **Data Analysis**:
  - 8 kolom organisasi LOCKED: Kode Satker, Nama Satker, Kode KPKNL, Uraian KPKNL, Uraian Kanwil DJKN, Nama K/L, Nama E1, Nama Korwil
  - 4 mode form: Kendaraan (No Polisi, Merk, Tipe, STNK), Tanah (Luas, Sertifikat), Bangunan (Luas, Lantai), Peralatan (Merk, Tipe)
- **Next Steps (Global)**:
  - [x] ~~Tembusan field di ST builder & preview~~ ✅ PR #296
  - [x] ~~Multi-page testing (surat panjang)~~ ✅ PR #297
  - [x] ~~Signature integration~~ ❌ DROPPED (lewat aplikasi lain)
  - [x] ~~Apply RBAC to Inventory, DeReporting, CMS~~ ✅ PR #298
  - [x] ~~Bulk edit kondisi~~ ✅ Done
  - [x] ~~Mobile responsive sidebar (semua modul)~~ ✅ PR #304
  - [ ] Inventory module improvements
  - [ ] DeReporting module improvements

---

**UPDATE SESI KIRO (2026-05-12 - Phase 24: Portal Dashboard Redesign):**
- **Objective**: Redesign portal dashboard UI/UX — modern, clean, functional.
- **Accomplishments**:
  - **Complete UI Rewrite** (`/portal`):
    - Header: minimal dengan logo, user info, logout.
    - Sidebar Profile: avatar, status aktif, NIP, jabatan, unit kerja, email, telepon, ganti password.
    - Welcome Banner: gradient emerald, greeting berdasarkan waktu, tanggal hari ini.
    - Module Grid: 5 modul (Kepegawaian, BMN, Persediaan, DeReporting, CMS) — compact cards, filtered by `access_modules`.
    - 3 Tabs: Pinjaman Aktif, Aset Saya, **Surat Tugas** (NEW).
  - **Tab Surat Tugas** (baru):
    - Fetch ST dengan status `approved` dari API `/surat-tugas`.
    - Tampilkan nomor surat, maksud tujuan, tanggal.
    - Tombol **View** (link ke `/verifikasi/surat-tugas/[id]`).
    - Tombol **Download** (unduh file jika tersedia).
  - **Scalable Module Grid**:
    - Modul baru cukup tambah 1 entry di array `moduleCards`.
    - Auto-filter berdasarkan `access_modules` user.
    - Super admin → semua modul tampil.
- **Key Files Modified**:
  - `frontend/src/app/portal/page.tsx` — REWRITE (295 lines, was 707 lines)
- **Commits**:
  ```
  0923c36 feat(portal): redesign dashboard UI/UX with module grid + surat tugas tab (#283) [PR #284]
  ```
- **Next Steps**:
  - Tembusan field di builder & preview
  - Multi-page testing (surat panjang)
  - Signature integration (digital/scan)

---

**UPDATE SESI KIRO (2026-05-12 - Phase 23: Nomor Surat + Klasifikasi + Template + State Fix):**
- **Objective**: Fix public form 500 error, Google Sheets integration, nomor surat format, auto-klasifikasi, template dasar update, inbox state management.
- **Accomplishments**:
  - **Public Form 500 Fix**:
    - Migration: `created_by` → nullable (public form tanpa auth).
    - Migration: `tempat_tujuan` → nullable.
  - **Google Sheets Integration Fix**:
    - Path fix: `base_path('../service-account.json')` (file di root, bukan backend/).
    - SSL fix: `Http::withoutVerifying()` + custom httpHandler (Windows dev environment).
    - Sheet name fix: "Form Responses 1" (bukan "Sheet1").
    - Config `services.php` updated.
  - **Sumber Dana Labels** (public form):
    - Value yang dikirim sekarang label lengkap: "DIPA", "Dana Kerjasama KJA", dll (bukan lowercase id).
  - **Nomor Surat Format** (Issue #277, PR #278):
    - Format: `ST.{nomor}/K.18/TU/{klasifikasi}/B/{bulan}/{tahun}`
    - `K.18/TU` dan `/B` fixed (tidak bisa diedit), user hanya isi `nomor` dan `klasifikasi`.
    - Auto-fill: jika nama kegiatan mengandung "konflik" → klasifikasi = `KSA.03.01`.
    - Auto-fill: menimbang[a] = "bahwa dalam rangka kegiatan penanganan konflik satwa, perlu penyelamatan;"
    - Applied to Create page + Builder page.
    - Builder: auto-detect saat load dari inbox (cek `maksud_tujuan` + default menimbang template).
  - **Template Dasar Update** (Issue #279, PR #280):
    - Peraturan Menteri: "Nomor 13 Tahun 2021" → "**Nomor 4 Tahun 2025**"
    - "Lingkungan Hidup dan Kehutanan" → "**Kehutanan**"
    - DIPA tanggal: "23 Desember 2025" → "**24 April 2026**"
    - Semua "and" → "dan" (bahasa Indonesia).
  - **Inbox State Fix** (Issue #281, PR #282):
    - Detail panel sekarang auto-clear/auto-select setelah delete/restore/forceDelete.
    - `useMemo` untuk sync `selectedLetter` dengan list aktual.
    - Cleanup unused imports.
- **Key Files Modified**:
  - `backend/app/Modules/SuratTugas/Migrations/2026_05_12_110000_make_created_by_nullable_on_st_assignment_letters.php` — NEW
  - `backend/app/Services/GoogleSheetsService.php` — path + SSL + sheet name fix
  - `backend/config/services.php` — sheet name default
  - `frontend/src/app/surat-tugas/page.tsx` — sumber dana labels
  - `frontend/src/app/kepegawaian/surat-tugas/create/page.tsx` — nomor surat format + auto-klasifikasi + template dasar
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx` — nomor surat format + auto-klasifikasi + template dasar + konflik detection on load
  - `frontend/src/app/kepegawaian/surat-tugas/inbox/page.tsx` — state management fix
- **Commits**:
  ```
  d5a5c3f fix(surat-tugas): auto-refresh detail panel after delete (#281)
  a1b266c fix(surat-tugas): detect default menimbang template and override for konflik
  771a32b fix(surat-tugas): force menimbang auto-fill for konflik - remove kode_surat condition
  2f87acc fix(surat-tugas): auto-fill klasifikasi on builder load when kegiatan contains konflik (#277)
  077768f fix(surat-tugas): update template Dasar sesuai data terbaru (#279) [PR #280]
  3970231 feat(surat-tugas): auto-fill klasifikasi + fix nomor surat format (#277) [PR #278]
  3925d16 fix(surat-tugas): fix public submit 500 error + Google Sheets integration + sumber dana labels
  ```
- **Next Steps**:
  - Tembusan field di builder & preview
  - Multi-page testing (surat panjang)
  - Signature integration (digital/scan)

---

**UPDATE SESI KIRO (2026-05-11 Sore):**
- **Objective**: Fix Surat Tugas print template + Builder approval flow.
- **Accomplishments**:
  - **Print Template Fix (STBuilderPreview.tsx)**:
    - Rewrite total mengikuti reference `superapp-inventory` — pakai `table-layout: fixed`, `tableLayout: "fixed"`, inline styles.
    - Font: Bookman Old Style 11pt, line-height 1.25.
    - Padding: `0.4cm 1cm 1cm 3cm` (match reference).
    - Kop surat di `<thead>` agar repeat di multi-page.
    - "SURAT TUGAS" tanpa underline, "M. Ari Wibawanto" tanpa underline.
    - `${ttd_pengirim}` placeholder visible (tidak italic).
    - Label "Nama" tidak bold, hanya value nama pegawai yang bold.
    - Nomor surat format: `ST.{nomor}/{kode}/{bulan}/{tahun}`.
  - **Builder Approval Flow (3 tombol)**:
    - **Simpan Draft** — save data via `PUT /surat-tugas/{id}/approve` tanpa ubah status.
    - **Ajukan Persetujuan** — set status `pending` (Menunggu Persetujuan Kasubag).
    - **Cetak / Download** — print window untuk download/kirim via WA.
  - **Backend `approve` endpoint** — semua field nullable, status opsional (default: tidak ubah status).
  - **Backend `updateStatus`** — sekarang terima `pending` sebagai status valid.
  - **History page** — tambah status `draft`, tombol "Setujui & Terbitkan" (✓) untuk item pending.
  - **Inbox page** — tambah status `draft`, label update ("Menunggu Persetujuan", "Diterbitkan").
  - **Nomor surat kosong** — builder & create page tidak auto-fill nomor surat (user isi manual).
  - **Nomor surat terbawa** — fetchAndParse sekarang parse `nomor_surat` dan `kode_surat` dari API.
  - **404 handling** — builder redirect ke inbox jika surat sudah dihapus.
  - **Inbox auto-refresh** — `staleTime: 0` + `refetchOnWindowFocus: true`.
- **Key Files Modified**:
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/STBuilderPreview.tsx` — REWRITE
  - `frontend/src/app/kepegawaian/surat-tugas/builder/[id]/page.tsx` — flow + print CSS
  - `frontend/src/app/kepegawaian/surat-tugas/create/page.tsx` — nomor surat kosong
  - `frontend/src/app/kepegawaian/_components/AssignmentHistoryTab.tsx` — status + approve button
  - `frontend/src/app/kepegawaian/surat-tugas/inbox/page.tsx` — status labels + auto-refresh
  - `backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php` — approve + updateStatus
- **Flow Surat Tugas (Final)**:
  ```
  Pegawai submit (/surat-tugas) → status: draft
  → Masuk Inbox Admin → klik "Proses" → Builder
  → Admin isi nomor, detail → "Simpan Draft" (save tanpa ubah status)
  → Admin cetak → kirim ke Kasubag via WA
  → Admin klik "Ajukan Persetujuan" → status: pending
  → Di History: badge "Menunggu Persetujuan" (kuning)
  → Kasubag ACC → Admin klik ✓ di History → status: approved ("Diterbitkan")
  ```
- **Handoff**: Print template sudah match reference. Flow approval sudah 3-step (draft → pending → approved). Next: PLH & Tanda Setuju field, tembusan, multi-page testing, signature integration.

---

**UPDATE SESI KIRO #275 (2026-05-11 Sore - Seed Pegawai):**
- **Objective**: Seed 151 data pegawai BKSDA Kaltim ke database.
- **Accomplishments**:
  - Seed 118 PNS + 33 MMP (total 151 pegawai).
  - 33 MMP tanpa NIP → generate placeholder `MMP-001` s/d `MMP-033`, hidden di frontend.
  - Tambah kolom `resor` (nullable) di `kpg_employees` untuk detail penempatan.
  - Fix employee select limit: 50 → 200 agar semua pegawai muncul di form publik.
  - Merge branch `issue/274-st-builder-premium` ke branch ini agar semua fitur ST tersedia.
  - Restore sidebar navigation kepegawaian (Inbox, Buat ST, Riwayat).
- **Struktur Organisasi BKSDA Kaltim**:
  ```
  Kantor Balai KSDA Kalimantan Timur
  ├── Urusan Umum dan Perlengkapan
  ├── Urusan Kepegawaian
  ├── Urusan Program dan Perencanaan
  ├── Urusan Keuangan
  ├── Urusan Evlab
  ├── Urusan Teknis
  ├── Urusan Perlindungan
  └── Urusan IKN
  
  Seksi KSDA Wilayah I (Berau)
  ├── Resor 01. Berau
  ├── Resor 02. Pulau Semama dan Pulau Sangalaki
  ├── Resor 03. Tanjung Selor
  └── Resor 04. Tarakan
  
  Seksi KSDA Wilayah II (Tenggarong)
  ├── Resor 05. Samarinda
  ├── Resor 06. Padang Luway
  ├── Resor 07. Muara Kaman Sedulang
  ├── Resor 08. Sangatta
  └── Resor 09. Suaka Badak Kelian
  
  Seksi KSDA Wilayah III (Balikpapan)
  ├── Resor 10. Balikpapan
  ├── Resor 11. Teluk Adang
  ├── Resor 12. Teluk Apar
  ├── Resor 13. Paser
  └── Resor 14. Ibu Kota Nusantara
  ```
- **Next Steps**:
  - Tambah field tembusan di builder & preview
  - Multi-page testing (surat panjang)
  - Signature integration (digital/scan)
- **GitHub**: Issue #275, PR #276 ✅ MERGED

---

**UPDATE SESI #315 (2026-05-11):**
- **Objective**: Standardizing Surat Tugas Inbox and PDF Template.
- **Accomplishments**:
  - **Inbox UI**: Restored `max-w-7xl` wrapper, `rounded-[2.5rem]` card design, and standardized header typography.
  - **PDF Builder**:
    - Re-engineered the template for perfect colon (`:`) alignment using a fixed-width (100px) label system.
    - Implemented high-fidelity header (Kop Surat) with negative margins for full-width bleed.
    - Enforced `text-align: justify` and `text-justify: inter-word` globally for formal document aesthetics.
    - Standardized Employee formatting: **Bold** names and correctly formatted NIP.
  - **Print Fixes**:
    - Injected self-contained CSS into the `handlePrint` function to solve the absence of Tailwind in the print window.
    - Forced the signatory block (TTD) to the right using `margin-left: 9cm` in the print CSS.
    - Added semantic classes (`label-col`, `signatory-block`, `header-container`) as a bridge between React and print CSS.
- **Key Files**: `STBuilderPreview.tsx`, `builder/[id]/page.tsx`, `inbox/page.tsx`.
- **Handoff**: The PDF preview and physical print output are now perfectly synchronized. Next step: multi-page testing and dynamic signature integration.

---

### ✅ Phase 10 Completed Tasks

| # | Task | Status | GitHub |
|---|------|--------|--------|
| 1 | Route Restructure (move modules to root level) | ✅ DONE | PR #252 |
| 2 | Portal Dashboard (`/portal`) | ✅ DONE | PR #252 |
| 3 | Backend API `/api/me/dashboard` | ✅ DONE | PR #252 |
| 4 | ModuleSwitcher Update (→ `/portal`) | ✅ DONE | PR #252 |
| 5 | ThemeToggle + User Profile di semua layouts | ✅ DONE | PR #252 |

### ⏳ Pending TODOs (After Phase 11)

| Priority | Task | Status |
|----------|------|--------|
| HIGH | BMN Import/Export upgrade | ✅ DONE (PR #258) |
| HIGH | Inventory Bulk Operations upgrade | ✅ DONE (PR #259) |
| MEDIUM | AuthSync Component (cross-tab session) | ✅ DONE |
| MEDIUM | InteractiveKawasanMap Upgrade | ✅ DONE |
| MEDIUM | Inventory Trash/Restore upgrade | ✅ DONE |
| LOW | letter-utils.ts | ✅ DONE |
| HIGH | Audit Middleware | ✅ DONE (Phase 19) |
 
 ### ✅ EmployeeAccessSheet Implementation (Issue #255)
 
 **Files Created:**
 - `frontend/src/app/kepegawaian/_components/EmployeeAccessSheet.tsx` - NEW side-panel component
   - Features: Role Selection, Multi-module access, Password reset/set.
 
 **Files Modified:**
 - `frontend/src/app/kepegawaian/page.tsx` - Integrated sheet with "UserCog" button.
 
 **Validation:**
 - TypeScript: 0 errors
 - ESLint: 0 errors in new component
 - Build: Success (Dry run)

### ✅ RouteGuard Implementation (Issue #253)

**Files Created:**
- `frontend/src/components/RouteGuard.tsx` - NEW component with useMemo-based access checking

**Files Modified:**
- `frontend/src/app/bmn/layout.tsx` - Added RouteGuard (requiredModule="bmn")
- `frontend/src/app/inventory/layout.tsx` - Added RouteGuard (requiredModule="inventory")
- `frontend/src/app/kepegawaian/layout.tsx` - Added RouteGuard (requiredModule="kepegawaian")
- `frontend/src/app/dereporting/layout.tsx` - Added RouteGuard (requiredModule="dereporting")
- `frontend/src/app/cms/layout.tsx` - Added RouteGuard (requiredModule="cms") + ModuleSwitcher + ThemeToggle
- `frontend/src/components/module-switcher.tsx` - Added CMS Panel option, fixed active state, removed unused imports
- `frontend/src/proxy.ts` - Fixed authenticated /login redirect to /portal, added /portal and /cms to protected routes

**Bug Fixes:**
- Fixed ModuleSwitcher: shows active module name and icon based on current route
- Fixed /login redirect: authenticated users → /portal (not /)
- Fixed /portal: now protected route
- Fixed /cms: now protected route with ModuleSwitcher

**Validation:**
- TypeScript: 0 errors (Verified via npx tsc --noEmit ✅)
- Build: Success
- ESLint: 0 errors (13 pre-existing warnings in public pages - out of scope)

### ✅ BMN Import/Export Upgrade (Phase 13 - Issue #258)

**Backend Integration (`maatwebsite/excel`):**
- **Exports**: Refactored `ExportController` using dedicated Export classes (`AssetExport`, `LoanExport`, `MaintenanceExport`) for cleaner architecture.
- **Imports**: Implemented `AssetImport` with `ToModel` and `WithValidation` to handle bulk BMN asset registration via Excel.
- **API**: Registered `POST /api/bmn/assets/import` with file upload support.

**Frontend UI (`shadcn/ui`):**
- **Components**: Created `AssetImportDialog.tsx` in `src/app/bmn/_components/` with progress tracking and error handling.
- **Integration**: Added "Impor Excel" button to `BmnAssetsPage` for seamless bulk operations.

**Bugfixes & Compatibility:**
- **Module Resolution**: Fixed 'Cannot find module' error in `page.tsx` using absolute path aliases.
- **Missing Utilities**: Restored `cn` import in `EmployeeAccessSheet.tsx` to fix build errors.
- **Next.js 15 Support**: Updated `BmnAssetFormPage` to support asynchronous `params` prop using `React.use()`.

**Validation:**
- **TypeScript**: 0 errors (Verified via `npx tsc --noEmit` ✅)
- **Import/Export**: Verified functional with Excel files.
- **Git**: Merged into `main` branch. ✅

### ✅ Inventory Bulk Operations Upgrade (Phase 14 - Issue #259)

**Backend Integration (`maatwebsite/excel`):**
- **Exports**: Created `ItemExport` and `TransactionExport` classes to handle bulk data extraction for Katalog Barang and Stock Mutations.
- **Imports**: Implemented `ItemImport` with automatic category mapping and validation for mass item registration.
- **Controllers**: Created dedicated `ExportController` for Inventory and updated `ItemController` with import capabilities.
- **API**: Registered endpoints for `/export/items`, `/export/transactions`, and `/items/import`.

**Frontend UI (`shadcn/ui`):**
- **Components**: Created `InventoryImportDialog.tsx` in `src/app/inventory/_components/` with format guidance and upload feedback.
- **Integration**: Added "Impor Excel" and "Ekspor Excel" buttons to `InventoryItemsPage`.
- **History**: Added "Ekspor" button to `TransactionsHistoryPage` with dynamic type filtering (All/In/Out).

**Validation:**
- **TypeScript**: 0 errors (Verified via `npx tsc --noEmit` ✅)
- **Build**: Build-ready and verified.
- **Git**: Merged into `main` branch. ✅

### URL Structure (After Phase 10 Route Restructure)

```
# Landing Page
localhost:3000/                        → Landing page BKSDA

# Login
localhost:3000/login/                  → Login page → redirect ke /portal/

# Portal Admin (Personal Dashboard - SETELAH LOGIN)
localhost:3000/portal/                  → Personal Dashboard
  - Module grid cards berdasarkan access_modules user
  - Tab: Pinjaman Aktif, Aset Saya
  - Profile sidebar dengan edit profile & change password
  - Greeting berdasarkan waktu

# Modules (ROOT LEVEL - standalone)
localhost:3000/bmn/                    → BMN Module
localhost:3000/inventory/              → Inventory Module
localhost:3000/dereporting/           → DeReporting Module
localhost:3000/kepegawaian/           → Kepegawaian Module
localhost:3000/surat-tugas/           → Surat Tugas (admin)

# CMS Admin
localhost:3000/cms/                    → CMS Dashboard
localhost:3000/cms/informasi/          → CRUD Berita
localhost:3000/cms/kawasan/           → CRUD Kawasan
dst...

# Public Website (route group: (publik))
localhost:3000/informasi/              → Berita
localhost:3000/kawasan/               → Kawasan
localhost:3000/tsl/                    → TSL
localhost:3000/galeri/                → Galeri
localhost:3000/publikasi/             → Publikasi
localhost:3000/hubungi-kami/          → Kontak
localhost:3000/verifikasi/surat-tugas/[id]/ → QR Verification
```

---
## ⚠️ STATUS TERKINI (Phase 8 CMS Module)

### ✅ SELESAI (18/18 issues Phase 8):
**#091 - Backend CMS Migrations** (16 tabel CMS dalam 4 migration files)
- GitHub: Issue #91, PR #168 merged ✅

**#092 - Backend CMS Models** (17 Eloquent models untuk 16 tabel CMS)
- 17 models: Category, Website, Kepala, Menu, Informasi, Profil, Kawasan, Tsl, Photo, Video, Pesan, Link, Jenis, Buku, Leaflet(STI), Poster(STI), Regulasi
- Pola: Standar, Relasional(belongsTo/hasMany), Rekursif(Menu), STI(Leaflet/Poster)
- GitHub: Issue #92, PR #169 merged ✅

### 🔧 BUGFIX AUDIT (dilakukan sebelum #093):
**Masalah ditemukan oleh audit Phase 1-8:**
1. ✅ FIXED: `EkternalController.php` — duplikat dead code di luar class body (parse error line 126)
2. ✅ FIXED: Duplikat controller file — hapus `EkternalController.php` (lama), keep `EksternalController.php` (baru)
3. ✅ FIXED: `EksternalController.php` import `Eksternal` model padahal class sebenarnya `Ekternal` → fixed to `Ekternal`
4. ✅ FIXED: `Routes/api.php` import `EkternalController` padahal class aktif adalah `EksternalController` → fixed
5. ✅ FIXED: `EksternalController.php` missing `destroy()` method padahal routes memanggil-nya → added
6. ✅ All PHP files: 0 syntax errors (full scan)
7. ✅ Frontend ESLint: 0 errors

### ⚠️ CATATAN PENAMAAN (Ekternal vs Eksternal):
- **Database table**: `dr_ekternals` (tanpa 's')
- **Model class**: `Ekternal` (file: `Models/Ekternal.php`) — matches DB
- **Controller class**: `EksternalController` (file: `Controllers/EksternalController.php`) — berbeda!
- **FormRequest**: `StoreEksternalRequest` — dengan 's'
- **Routes**: menggunakan `EksternalController` dan `/eksternals` prefix
- **DECISION**: Biarkan seperti ini untuk sekarang. Inkonsistensi minor yang tidak menyebabkan error karena `$table` sudah eksplisit

**#093 - Backend CMS Service Provider** (dual-path routing)
- `Providers/CMSServiceProvider.php` — public route + admin route + migration loading
- `Routes/public.php` — endpoint website pengunjung (tanpa auth)
- `Routes/admin.php` — endpoint admin CMS (auth:sanctum + module.access:cms)
- Registered in `bootstrap/providers.php`
- GitHub: Issue #93, PR #170 merged ✅

**#094 - Backend CMS Public Controller** (etalase website untuk rakyat — read-only)
- `Controllers/Public/PublicController.php` — 20+ metode GET untuk 10 entitas konten
- Entitas: Website, Kepala, Menu, Informasi, Profil, Kawasan, TSL, Photo, Video, Link, Category, Buku, Leaflet, Poster, Regulasi
- Filter: Semua query pakai `is_published=true` atau `scopePublished()`
- Select: Semua query list pakai `->select([...])` eksplisit (kolom sensitif disembunyikan)
- Views counter: `informasiShow()` memanggil `->increment('views_count')`
- GitHub: Issue #94, PR #172 merged ✅

**#095 - Backend CMS Admin Controllers** (armada controller dengan Trait Injection)
- `Traits/AdminCrudTrait.php` — 136 lines, 5 CRUD methods generik + handleFileUpload (UUID masking)
- 10 Controller Ringan: Profil, Kawasan, Tsl, Photo, Video, Link, Leaflet, Poster, Category, Jenis (masing-masing ~14 baris)
- 5 Controller Khusus: Informasi (+togglePublish, eager load), Buku (+jenis eager load), Regulasi (+tahun filter), Website (singleton pattern), Pesan (custom logic)
- DRY: Trait mengeliminasi ~600 baris kode repetitif
- GitHub: Issue #95, PR #174 merged ✅

**#096 - Backend CMS Routes** (99 endpoint API - dual public/admin routing)
- `Routes/public.php` — 21 endpoint GET (website, kepala, menus, categories, links, informasi, profil, kawasan, tsl, photos, videos, buku, leaflet, poster, regulasi)
- `Routes/admin.php` — 78 endpoint CRUD via apiResource + custom (togglePublish, markAsRead)
- Total: 99 routes confirmed via `php artisan route:list --path=cms`
- Also created: KepalaController & MenuController (missing from #095)
- GitHub: Issue #96, PR #176 merged ✅

**#097 - Frontend CMS Layout & Dashboard** (Sidebar 14 link + Dashboard 8 metrik)
- `frontend/src/app/(dashboard)/cms/layout.tsx` — Sidebar dengan SIDEBAR_SECTIONS (4 groups: Umum, Institusi, Media, Publikasi), warna teal
- `frontend/src/app/(dashboard)/cms/page.tsx` — Dashboard dengan 8 stat cards via React Query parallel fetch (Promise.all)
- GitHub: Issue #177, PR #178 merged ✅

**#098 - Frontend CMS Informasi** (Full CRUD Berita dengan Rich Text Editor)
- `frontend/src/app/(dashboard)/cms/informasi/page.tsx` — Tabel daftar berita dengan toggle publish, search, pagination
- `frontend/src/app/(dashboard)/cms/informasi/create/page.tsx` — Form tulis berita baru dengan ReactQuill (dynamic import ssr:false)
- `frontend/src/app/(dashboard)/cms/informasi/[id]/page.tsx` — Form edit berita dengan pre-filled data
- GitHub: Issue #179, PR #180 merged ✅

**#099 - Frontend CMS Reusable CRUD** (Mesin Cetak Halaman Otomatis)
- `_components/types.ts` — Interface CrudColumn, CrudField, CrudPageConfig
- `_components/CrudPageFactory.tsx` — Komponen factory untuk tabel + pagination + search
- `_components/CrudFormDrawer.tsx` — Drawer form generik dengan dukungan file upload multipart
- 12 halaman CRUD ultra-tipis (15-30 baris per halaman): kawasan, profil, tsl, photos, videos, links, buku, leaflet, poster, regulasi, categories, kepala
- GitHub: Issue #181, PR #182 merged ✅

**#100 - Frontend CMS Special Pages** (Website Settings, Pesan Inbox, Menu Builder)
- `website/page.tsx` — Singleton settings form untuk konfigurasi website
- `pesan/page.tsx` — Inbox dengan filter tabs dan aksi mark read/delete
- `menus/page.tsx` — CRUD menu builder menggunakan CrudPageFactory
- GitHub: Issue #183, PR #184 merged ✅

**#101 - Frontend Public Layout** (Kerangka Website Publik)
- `(website)/_components/PublicNavbar.tsx` — Navbar responsif dengan menu dari API + hamburger mobile
- `(website)/_components/PublicFooter.tsx` — Footer 3 kolom (Tentang, Kontak, Link Terkait)
- `(website)/layout.tsx` — Layout pembungkus dengan SEO metadata
- GitHub: Issue #185, PR #186 merged ✅

**#102 - Frontend Landing Page** (Homepage BKSDA)
- `page.tsx` — Landing page dengan Hero, Berita, Kawasan, TSL, Sambutan Kepala
- GitHub: Issue #187, PR #188 merged ✅

**#103 - Frontend Informasi Pages** (Portal Berita Publik)
- `informasi/page.tsx` — Daftar berita dengan filter kategori tab + pencarian debounced + pagination
- `informasi/[slug]/page.tsx` — Detail berita dengan konten HTML + sidebar berita terkait
- Menggunakan axios (publik, bukan auth api)
- Format tanggal Indonesia
- GitHub: Issue #103, PR #191 merged ✅

**#104 - Frontend Kawasan Pages** (Peta Interaktif Konservasi)
- `kawasan/page.tsx` — Daftar kawasan dengan grid kartu + peta overview Leaflet
- `kawasan/[slug]/page.tsx` — Detail kawasan dengan thumbnail + deskripsi + peta zoom
- `_components/KawasanMap.tsx` — Komponen peta dual-mode (single/multi marker)
- SSR-safe dengan `next/dynamic({ ssr: false })`
- Leaflet icon fix via CDN unpkg
- GitHub: Issue #192, PR #193 merged ✅

**#105 - Frontend TSL Pages** (Ensiklopedia Spesies Dilindungi)
- `tsl/page.tsx` — Daftar spesies dengan tab Satwa/Tumbuhan + pencarian debounced + pagination
- `tsl/[slug]/page.tsx` — Detail spesies dengan foto + nama latin italic + kartu IUCN
- Badge IUCN berwarna: CR (merah), EN (oranye), VU (kuning), NT (biru), LC (hijau)
- GitHub: Issue #194, PR #195 merged ✅

**#106 - Frontend Galeri Pages** (Pameran Foto & Video)
- `galeri/page.tsx` — Tab Foto/Video + Masonry Grid + Lightbox + YouTube Embed
- CSS Masonry \`columns-4\` untuk galeri foto
- Lightbox modal dengan \`e.stopPropagation()\` agar tidak close saat klik gambar
- Fungsi \`extractYoutubeId()\` menangani berbagai format URL YouTube
- GitHub: Issue #196, PR #197 merged ✅

**#107 - Frontend Publikasi Pages** (Perpustakaan Digital)
- `publikasi/page.tsx` — 4 tab (Buku, Leaflet, Poster, Regulasi) + grid kartu + download
- \`PublikasiCard\`: Komponen kartu universal dengan spacer flexbox
- Metadata varian per tipe (penulis/penerbit untuk buku, nomor/tahun untuk regulasi)
- GitHub: Issue #198, PR #199 merged ✅

**#108 - Frontend Hubungi Kami** (Halaman Kontak)
- `hubungi-kami/page.tsx` — Form kirim pesan dengan validasi (nama, email, telepon, subjek, pesan)
- POST ke \`/cms/public/pesan\` API endpoint
- Success state dengan animasi CheckCircle
- Layout 2 kolom: info kontak + placeholder peta di kiri, form di kanan
- GitHub: Issue #200, PR #201 merged ✅

### 📝 SEMUA ISSUE PHASE 8 SELESAI (18/18) ✅

### 📊 FILE SUMMARY PHASE 8:
**Backend CMS Migrations (#091):**
- `backend/app/Modules/CMS/Migrations/2024_01_01_000001_create_cms_foundation_tables.php` (cms_categories, cms_website, cms_kepala, cms_menus)
- `backend/app/Modules/CMS/Migrations/2024_01_01_000002_create_cms_content_tables.php` (cms_informasi, cms_profil, cms_kawasan, cms_tsl)
- `backend/app/Modules/CMS/Migrations/2024_01_01_000003_create_cms_media_tables.php` (cms_photos, cms_videos, cms_pesan, cms_links)
- `backend/app/Modules/CMS/Migrations/2024_01_01_000004_create_cms_publication_tables.php` (cms_jenis, cms_buku, cms_leaflet, cms_regulasi)

### File yang Dibuat/Diubah (Phase 8 - CMS)
```
# BACKEND — Issue #091 (Migrations)
backend/app/Modules/CMS/Migrations/2024_01_01_000001_create_cms_foundation_tables.php  ← [NEW] #091
backend/app/Modules/CMS/Migrations/2024_01_01_000002_create_cms_content_tables.php     ← [NEW] #091
backend/app/Modules/CMS/Migrations/2024_01_01_000003_create_cms_media_tables.php       ← [NEW] #091
backend/app/Modules/CMS/Migrations/2024_01_01_000004_create_cms_publication_tables.php ← [NEW] #091

# BACKEND — Issue #092 (17 Models)
backend/app/Modules/CMS/Models/Category.php       ← [NEW] #092 - belongsTo parent rekursif
backend/app/Modules/CMS/Models/Website.php         ← [NEW] #092 - singleton, tanpa SoftDeletes
backend/app/Modules/CMS/Models/Kepala.php          ← [NEW] #092 - scope active()
backend/app/Modules/CMS/Models/Menu.php            ← [NEW] #092 - self-referencing parent/children
backend/app/Modules/CMS/Models/Informasi.php       ← [NEW] #092 - belongsTo Category, scope active()
backend/app/Modules/CMS/Models/Profil.php          ← [NEW] #092 - cast json
backend/app/Modules/CMS/Models/Kawasan.php         ← [NEW] #092 - float casts lat/lng
backend/app/Modules/CMS/Models/Tsl.php             ← [NEW] #092 - scopes satwa()/tumbuhan()
backend/app/Modules/CMS/Models/Photo.php           ← [NEW] #092
backend/app/Modules/CMS/Models/Video.php           ← [NEW] #092 - youtube_url
backend/app/Modules/CMS/Models/Pesan.php           ← [NEW] #092 - scope unread()
backend/app/Modules/CMS/Models/Link.php            ← [NEW] #092
backend/app/Modules/CMS/Models/Jenis.php           ← [NEW] #092 - hasMany Buku, Regulasi
backend/app/Modules/CMS/Models/Buku.php            ← [NEW] #092 - belongsTo Jenis
backend/app/Modules/CMS/Models/Leaflet.php         ← [NEW] #092 - STI pattern (global scope type=leaflet)
backend/app/Modules/CMS/Models/Poster.php          ← [NEW] #092 - STI pattern (global scope type=poster)
backend/app/Modules/CMS/Models/Regulasi.php        ← [NEW] #092 - belongsTo Jenis

# BACKEND — Issue #093 (Service Provider + Routes)
backend/app/Modules/CMS/Providers/CMSServiceProvider.php  ← [NEW] #093 - dual-path routing
backend/app/Modules/CMS/Routes/public.php                 ← [NEW] #093 - website publik (tanpa auth)
backend/app/Modules/CMS/Routes/admin.php                  ← [NEW] #093 - admin CMS (auth:sanctum + module.access:cms)

# BACKEND — Issue #094 (Public Controller - Read-Only Etalase)
backend/app/Modules/CMS/Controllers/Public/PublicController.php  ← [NEW] #094 - 20+ GET endpoints, 337 lines

# BACKEND — Issue #095 (Admin Controllers - Trait Injection)
backend/app/Modules/CMS/Traits/AdminCrudTrait.php              ← [NEW] #095 - 136 lines, 5 CRUD methods + file upload
backend/app/Modules/CMS/Controllers/Admin/ProfilController.php   ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/KawasanController.php  ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/TslController.php       ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/PhotoController.php   ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/VideoController.php   ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/LinkController.php     ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/LeafletController.php ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/PosterController.php   ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/CategoryController.php ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/JenisController.php     ← [NEW] #095 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/InformasiController.php ← [NEW] #095 - override index/store + togglePublish
backend/app/Modules/CMS/Controllers/Admin/BukuController.php      ← [NEW] #095 - override index with eager load
backend/app/Modules/CMS/Controllers/Admin/RegulasiController.php  ← [NEW] #095 - override index with tahun filter
backend/app/Modules/CMS/Controllers/Admin/WebsiteController.php   ← [NEW] #095 - singleton pattern, no trait
backend/app/Modules/CMS/Controllers/Admin/PesanController.php     ← [NEW] #095 - custom index/markAsRead/destroy

# BACKEND — Issue #096 (CMS Routes - 99 endpoints)
backend/app/Modules/CMS/Routes/public.php                 ← [UPDATED] #096 - 21 GET endpoints (was ping stub)
backend/app/Modules/CMS/Routes/admin.php                  ← [UPDATED] #096 - 78 CRUD endpoints (was ping stub)
backend/app/Modules/CMS/Controllers/Admin/KepalaController.php ← [NEW] #096 - lightweight CRUD via trait
backend/app/Modules/CMS/Controllers/Admin/MenuController.php    ← [NEW] #096 - lightweight CRUD via trait

backend/bootstrap/providers.php                           ← [UPDATED] #093 - tambah CMSServiceProvider

# FRONTEND — Issue #097 (CMS Layout & Dashboard)
frontend/src/app/(dashboard)/cms/layout.tsx         ← [NEW] #097 - Sidebar 14 links, 4 section groups
frontend/src/app/(dashboard)/cms/page.tsx           ← [NEW] #097 - Dashboard 8 stat cards, parallel fetch

# FRONTEND — Issue #098 (CMS Informasi CRUD)
frontend/src/app/(dashboard)/cms/informasi/page.tsx        ← [NEW] #098 - Tabel daftar berita, toggle publish, search
frontend/src/app/(dashboard)/cms/informasi/create/page.tsx ← [NEW] #098 - Form create berita dengan ReactQuill
frontend/src/app/(dashboard)/cms/informasi/[id]/page.tsx   ← [NEW] #098 - Form edit berita dengan pre-filled data

# FRONTEND — Issue #099 (CMS Reusable CRUD Components)
frontend/src/app/(dashboard)/cms/_components/types.ts              ← [NEW] #099 - CrudColumn, CrudField, CrudPageConfig interfaces
frontend/src/app/(dashboard)/cms/_components/CrudPageFactory.tsx   ← [NEW] #099 - Config-driven page factory (table + search + pagination)
frontend/src/app/(dashboard)/cms/_components/CrudFormDrawer.tsx   ← [NEW] #099 - Generic form drawer with file upload support
frontend/src/app/(dashboard)/cms/kawasan/page.tsx                  ← [NEW] #099 - Kawasan CRUD page (25 lines)
frontend/src/app/(dashboard)/cms/profil/page.tsx                   ← [NEW] #099 - Profil CRUD page (21 lines)
frontend/src/app/(dashboard)/cms/tsl/page.tsx                     ← [NEW] #099 - TSL CRUD page (28 lines)
frontend/src/app/(dashboard)/cms/photos/page.tsx                  ← [NEW] #099 - Photos CRUD page (21 lines)
frontend/src/app/(dashboard)/cms/videos/page.tsx                  ← [NEW] #099 - Videos CRUD page (21 lines)
frontend/src/app/(dashboard)/cms/links/page.tsx                   ← [NEW] #099 - Links CRUD page (20 lines)
frontend/src/app/(dashboard)/cms/buku/page.tsx                    ← [NEW] #099 - Buku CRUD page (25 lines)
frontend/src/app/(dashboard)/cms/leaflet/page.tsx                 ← [NEW] #099 - Leaflet CRUD page (20 lines)
frontend/src/app/(dashboard)/cms/poster/page.tsx                  ← [NEW] #099 - Poster CRUD page (20 lines)
frontend/src/app/(dashboard)/cms/regulasi/page.tsx                ← [NEW] #099 - Regulasi CRUD page (23 lines)
frontend/src/app/(dashboard)/cms/categories/page.tsx              ← [NEW] #099 - Categories CRUD page (25 lines)
frontend/src/app/(dashboard)/cms/kepala/page.tsx                  ← [NEW] #099 - Kepala CRUD page (23 lines)

# FRONTEND — Issue #100 (CMS Special Pages)
frontend/src/app/(dashboard)/cms/website/page.tsx              ← [NEW] #100 - Website settings singleton form
frontend/src/app/(dashboard)/cms/pesan/page.tsx               ← [NEW] #100 - Pesan inbox dengan filter tabs
frontend/src/app/(dashboard)/cms/menus/page.tsx               ← [NEW] #100 - Menu builder CRUD

# FRONTEND — Issue #101 (Public Layout)
frontend/src/app/(website)/_components/PublicNavbar.tsx    ← [NEW] #101 - Navbar responsif dengan menu dari API
frontend/src/app/(website)/_components/PublicFooter.tsx    ← [NEW] #101 - Footer 3 kolom dari API
frontend/src/app/(website)/layout.tsx                    ← [NEW] #101 - Layout pembungkus Navbar+Footer

# FRONTEND — Issue #102 (Landing Page)
frontend/src/app/page.tsx                               ← [NEW] #102 - Landing page homepage

# FRONTEND — Issue #103 (Informasi Pages)
frontend/src/app/(website)/informasi/page.tsx            ← [NEW] #103 - Daftar berita dengan filter kategori + pagination
frontend/src/app/(website)/informasi/[slug]/page.tsx     ← [NEW] #103 - Detail berita dengan sidebar related articles

# FRONTEND — Issue #104 (Kawasan Pages)
frontend/src/app/(website)/kawasan/page.tsx              ← [NEW] #104 - Daftar kawasan dengan Leaflet map overview
frontend/src/app/(website)/kawasan/[slug]/page.tsx      ← [NEW] #104 - Detail kawasan dengan peta zoom
frontend/src/app/(website)/kawasan/_components/KawasanMap.tsx ← [NEW] #104 - Komponen peta SSR-safe dual-mode

# FRONTEND — Issue #105 (TSL Pages)
frontend/src/app/(website)/tsl/page.tsx                  ← [NEW] #105 - Daftar spesies dengan tab Satwa/Tumbuhan
frontend/src/app/(website)/tsl/[slug]/page.tsx          ← [NEW] #105 - Detail spesies dengan kartu IUCN

# FRONTEND — Issue #106 (Galeri Pages)
frontend/src/app/(website)/galeri/page.tsx               ← [NEW] #106 - Tab Foto/Video + Masonry + Lightbox + YouTube embed

# FRONTEND — Issue #107 (Publikasi Pages)
frontend/src/app/(website)/publikasi/page.tsx             ← [NEW] #107 - 4 tab publikasi + kartu download universal

# FRONTEND — Issue #108 (Hubungi Kami)
frontend/src/app/(website)/hubungi-kami/page.tsx          ← [NEW] #108 - Halaman kontak dengan form kirim pesan

### Catatan Akhir Phase 8
- **IDE Warnings Fix**: File `informasi/page.tsx` dan `publikasi/page.tsx` sedang dalam proses fixing ESLint warnings (1 error setState-in-effect + 12 img warnings). Run `npm run lint -- --max-warnings=0` untuk verifikasi sebelum push final.
- **All 18 GitHub Issues closed**: #91, #92, #93, #94, #95, #96, #97, #98, #99, #100, #101, #102, #103, #104, #105, #106, #107, #108 ✅

### Endpoint API Tersedia (Backend CMS — saat ini)

**Public Routes (`/api/cms/public/*`) — 21 endpoints:**
- `GET /website`, `/kepala`, `/menus`, `/categories`, `/links`
- `GET /informasi`, `/informasi/terbaru`, `/informasi/{slug}`
- `GET /profil`, `/profil/{slug}`
- `GET /kawasan`, `/kawasan/{slug}`
- `GET /tsl`, `/tsl/{slug}`
- `GET /photos`, `/videos`
- `GET /buku`, `/leaflet`, `/poster`, `/regulasi`

**Admin Routes (`/api/cms/admin/*`) — 78 endpoints:**
- CRUD lengkap untuk: informasi, profil, kawasan, tsl, photos, videos, links, buku, leaflet, poster, regulasi, jenis, kepala, menus, categories
- Custom: `PATCH /informasi/{id}/toggle-publish`, `PATCH /pesan/{id}/read`, `GET|PUT /website`
- Total: **99 routes** (verified via `php artisan route:list --path=cms`)
- Middleware: `auth:sanctum` + `module.access:cms` untuk semua admin routes

### Catatan Penting Phase 8 (CMS)
- **STI (Single Table Inheritance)**: `Leaflet` dan `Poster` berbagi tabel `cms_leaflet`. Dibedakan via kolom `type` dan Global Scope.
- **Dual-Path Routing**: CMS punya 2 file route: `public.php` (tanpa auth, untuk pengunjung website) dan `admin.php` (dengan auth, untuk admin kelola konten).
- **17 Models, 16 Tabel**: Leaflet & Poster berbagi 1 tabel → 17 model untuk 16 tabel.
- **Website Model**: Singleton tanpa SoftDeletes (1 row di tabel, tidak perlu soft-delete).
- **Menu Model**: Punya relasi rekursif `parent()` dan `children()` untuk nested menu.
- **Resources/**: Folder `backend/app/Modules/CMS/Resources/`MASIH KOSONG — API Resource classes belum dibuat (technical debt).
- **Technical Debt Lain**: (1) API Resource classes belum ada, (2) Missing return type hints di beberapa controller, (3) Status magic strings tanpa PHP Enum.

### 🔍 Hasil Audit Phase 1-8 (dilakukan sebelum #093)
> Audit menyeluruh terhadap RULES.md (77 rules) menghasilkan:
> - **74% compliance** (57/77 rules pass)
> - **0 security-critical violations**
> - **10 violations** — mayoritas "aspirational" (belum diimplementasi karena fase masih early)
> - **Top 3 hutang teknis**: (1) Tidak ada API Resource classes, (2) Missing return type hints, (3) Status magic strings tanpa PHP Enum
> - **Bugfix**: 5 bugs di `EkternalController.php` ditemukan dan diperbaiki (duplikat code, wrong import, missing method)

---

## Progress Phase 1: Project Init & Foundation (#001–#008)

- [x] #001 — Project Rules & Coding Standards
- [x] #002 — Init Monorepo Structure
- [x] #003 — Backend Laravel Scaffold
- [x] #004 — Backend Database & Env Config
- [x] #005 — Frontend Next.js Scaffold
- [x] #006 — Frontend Design System
- [x] #007 — Docker Compose PostgreSQL
- [x] #008 — Backend IDE Helper Setup

## Progress Phase 2: IAM & Auth (#009–#021)

- [x] #009 — Backend Users Migration & Model
- [x] #010 — Backend Laravel Sanctum Setup
- [x] #011 — Backend Auth Controller
- [x] #012 — Backend Module Access Middleware
- [x] #013 — Backend Role Middleware
- [x] #014 — Backend AuditLog Middleware
- [x] #015 — Backend Register Middleware
- [x] #016 — Frontend API Client
- [x] #017 — Frontend Login Page
- [x] #018 — Frontend Route Guard
- [x] #019 — Frontend Auth Sync
- [x] #020 — Frontend Query Provider
- [x] #021 — Frontend Theme Toggle
- [x] #021b — **Phase 2 UI Overhaul** (Login Page → Split-screen premium)

## Progress Phase 3: Core Module (Kepegawaian) (#022–#034)

- [x] #022 — Backend Employees Migration (`kpg_employees` table)
- [x] #023 — Backend Employee Model (Modular `App\Modules\Kepegawaian\Models\Employee`)
- [x] #024 — Backend KepegawaianServiceProvider (Modular route registration)
- [x] #025 — Backend Employee CRUD Controller + FormRequest
- [x] #026 — Backend Employee Access Controller (IAM via NIP ↔ Username)
- [x] #027 — Backend Kepegawaian Routes (7 endpoints with layered middleware)
- [x] #028 — Frontend Admin Layout (Sidebar + Topbar + RouteGuard)
- [x] #029 — Frontend ModuleSwitcher Component (Dropdown with IAM filter)
- [x] #030 — Frontend LogoutButton Component (Modal confirmation + API revoke)
- [x] #031 — Frontend Portal Page (Grid cards hub with staggered animation)
- [x] #032 — Frontend Employee List Page (TanStack Query + Debounce + Pagination)
- [x] #033 — Frontend Employee Create Form (Split layout + FormData + Image Preview)
- [x] #034 — SuperAdmin Seeder + Integration Test Protocol
- [x] #034b — **Phase 3 UI Overhaul** (Admin Layout, Portal, & Employee UI → Premium Glassmorphism)![alt text](image.png)

---

## Progress Phase 5: Inventory Module (#046–#059)

- [x] #046 — Backend Inventory Migrations (5 tables: categories, offices, items, inventory_stocks, stock_transactions, GitHub Issue #81, PR #82 merged)
- [x] #047 — Backend Inventory Models (5 Eloquent models with cross-module relations, GitHub Issue #83, PR #84 merged)
- [x] #048 — Backend Inventory Service Provider (InventoryServiceProvider + Routes/api.php ping + providers.php, GitHub Issue #85, PR #86 merged)
- [x] #049 — Backend Inventory Service (InventoryService stockIn/stockOut + DB::transaction + lockForUpdate, GitHub Issue #87, PR #88 merged)
- [x] #050 — Backend Inventory Requests (4 FormRequests: StoreOffice, StoreItem, StockIn, StockOut, GitHub Issue #89, PR #90 merged)
- [x] #051 — Backend Inventory Controllers (4 Controllers: Dashboard, Office, Item, Stock with DI, GitHub Issue #91, PR #92 merged)
- [x] #052 — Backend Inventory Routes (8 endpoints, role-based READ/WRITE split, GitHub Issue #94, PR #95 merged)
- [x] #053 — Frontend Inventory Layout (InventorySidebar + layout.tsx, GitHub Issue #96, PR #97 merged)
- [x] #054 — Frontend Inventory Dashboard (stats cards + krisis stok alert, GitHub Issue #98, PR #99 merged)
- [x] #055 — Frontend Inventory Items (split-panel catalog + data grid, GitHub Issue #100, PR #101 merged)
- [x] #056 — Frontend Inventory Stock In (blue glassmorphism form, GitHub Issue #102, PR #103 merged)
- [x] #057 — Frontend Inventory Stock Out (orange form + cross-module employees, GitHub Issue #104, PR #105 merged)
- [x] #058 — Frontend Inventory Transactions (audit trail + backend patch history(), GitHub Issue #106, PR #107 merged)
- [x] #059 — Frontend Inventory Types (5 TypeScript interfaces, GitHub Issue #108, PR #109 merged)

---

## Progress Phase 7: DeReporting Module (#077–#090)

- [x] #077 — Backend DeReporting Migrations (3 files: 7 master tables + dr_internals + dr_eksternals, GitHub Issue #145, PR #146 merged)
- [x] #078 — Backend DeReporting Models (9 Eloquent models: Tahun, Bidang, Koordinator, Anggaran, Jenis, Kategori, JenisData, Internal, Eksternal, GitHub Issue #147, PR #148 merged)
- [x] #079 — Backend DeReporting Service Provider (DeReportingServiceProvider + Routes/api.php ping + providers.php, GitHub Issue #149, PR #150 merged)
- [x] #080 — Backend DeReporting Master Controller (Dynamic model mapping for 7 tables in 1 controller, GitHub Issue #151, PR #152 merged)
- [x] #081 — Backend DeReporting Internal Controller (InternalController: CRUD + 8-relation eager load + private storage + UUID masking, GitHub Issue #153, PR #154 merged)
- [x] #082 — Backend DeReporting Eksternal Controller (EksternalController: throttle:10,1 + IP forensic + admin review, GitHub Issue #155, PR #156 merged)
- [x] #083 — Backend DeReporting Operator Controller (OperatorController: CRUD operator delegation via User IAM mutation, Migration add dereporting columns to users, GitHub Issue #83, PR #158 merged)
- [x] #084 — Backend DeReporting Routes (Strict RBAC routing: Public Zone, Employee Zone, Admin Zone nested middleware, GitHub Issue #159, PR #160 merged)
- [x] #085 — Backend DeReporting Form Requests (StoreInternalRequest & StoreEksternalRequest + Controller refactoring, GitHub Issue #161, PR #162 merged)
- [x] #086 — Frontend DeReporting Public Form (Public whistleblower form at /lapor with bare axios, GitHub Issue #86, PR #163 merged)
- [x] #087 — Frontend DeReporting Dashboard (Analytics dashboard with Recharts + 4 stat cards, GitHub Issue #87, PR #164 merged)
- [x] #088 — Frontend DeReporting Internal (Cascading 4-tier dropdowns with React Query, GitHub Issue #88, PR #165 merged)
- [x] #089 — Frontend DeReporting Sub Pages (Polymorphic filtered sub-pages with shared reusable table, GitHub Issue #89, PR #166 merged)
- [x] #090 — Frontend DeReporting Types (Comprehensive TypeScript interface contracts for all module entities, GitHub Issue #90, PR #167 merged)

**Status: ✅ Phase 7 SELESAI (100%)**

### File yang Dibuat/Diubah (Phase 7 - DeReporting) #083
```
# BACKEND
backend/database/migrations/0001_01_02_add_dereporting_columns_to_users_table.php  ← [NEW] #083
backend/app/Models/User.php                                                  ← [UPDATED] #083 - tambah fillable & relasi dereportingBidang()
backend/app/Modules/DeReporting/Controllers/OperatorController.php           ← [NEW] #083
backend/app/Modules/DeReporting/Routes/api.php                              ← [UPDATED] #083 - tambah route /operators
```

---

## Progress Phase 6: BMN Module (#060–#076)

- [x] #060 — Backend BMN Migrations (`bmn_assets`+SoftDeletes+unique(kode_barang,nup), `bmn_asset_loans`, `bmn_asset_maintenances`, `bmn_asset_updates`, GitHub Issue #110, PR #111 merged)
- [x] #061 — Backend BMN Models (`Asset.php`+SoftDeletes+HasUuids, `AssetLoan.php`, `AssetMaintenance.php`, `AssetUpdate.php`, relasi cross-module ke `Employee`, GitHub Issue #113, PR #115 merged)
- [x] #062 — Backend BMN Service Provider (`BmnServiceProvider.php` register migrations+routes, `Routes/api.php` ping, `bootstrap/providers.php` ditambah BmnServiceProvider, GitHub Issue #116, PR #117 merged)
- [x] #063 — Backend BMN Asset Service (`AssetService.php`: `storeAsset()`, `updateAsset()+audit trail nilai_perolehan & kondisi`, `disposeAsset()+SoftDelete`, GitHub Issue #119, PR #122 merged)
- [x] #064 — Backend BMN Loan & Maintenance Services (`LoanService.php`: `borrowAsset()+pessimistic lock+cek employee_id null`, `returnAsset()+set null employee_id`; `MaintenanceService.php`: `recordMaintenance()+optional kondisi update`, GitHub Issue #124, PR #126 merged)
- [x] #065 — Backend BMN FormRequests (`StoreAssetRequest.php` unique NUP per kode_barang, `UpdateAssetRequest.php` ignore self, `StoreAssetLoanRequest.php` exists kpg_employees, `StoreAssetMaintenanceRequest.php`, `DisposeAssetRequest.php` min:10, GitHub Issue #114, PR #118 merged)
- [x] #066 — Backend BMN Controllers (`AssetController.php`: index+search+onlyTrashed(status=disposed)+store+show+update+dispose; `LoanController.php`: index+borrow+return; `MaintenanceController.php`: index+record, GitHub Issue #120, PR #121 merged)
- [x] #067 — Backend BMN Routes (11 endpoints via `apiResource assets`+`dispose`+`loans`+`loans/{loan}/return`+`maintenances`+`assets/{asset}/loans`+`assets/{asset}/maintenances`, GitHub Issue #123, PR #125 merged)
- [x] #068 — Frontend BMN Layout (`frontend/src/app/(dashboard)/bmn/layout.tsx` sidebar glassmorphism 6 menu active-state, `frontend/src/hooks/use-debounce.ts` hook baru, GitHub Issue #127, PR #128 merged)
- [x] #069 — Frontend BMN Dashboard (`frontend/src/app/(dashboard)/bmn/page.tsx` 4 KPI cards + Recharts BarChart kondisi fisik, mock data sementara, GitHub Issue #129, PR #130 merged)
- [x] #070 — Frontend BMN Assets Table (`frontend/src/app/(dashboard)/bmn/assets/page.tsx` search debounce+pagination+condition badge animate-pulse Rusak Berat, GitHub Issue #131, PR #140 merged)
- [x] #071 — Frontend BMN Asset Form (`frontend/src/app/(dashboard)/bmn/assets/[id]/page.tsx` 3-tab form (Identitas/Valuasi/Lokasi)+react-hook-form+audit trail field wajib saat edit, GitHub Issue #141, PR #142 merged)
- [x] #072 — Frontend BMN Action Modals (`frontend/src/app/(dashboard)/bmn/components/modals/BorrowAssetModal.tsx` + `MaintenanceModal.tsx` dengan sonner toast+invalidateQueries, GitHub Issue #143, PR #144 merged)
- [x] #073 — Frontend BMN Logs (`frontend/src/app/(dashboard)/bmn/maintenances/page.tsx` + `frontend/src/app/(dashboard)/bmn/loans/page.tsx` tabel riwayat dengan pagination, GitHub Issue #132, PR #133 merged)
- [x] #074 — Frontend BMN Disposal (`frontend/src/app/(dashboard)/bmn/disposal/page.tsx` memanggil `?status=disposed` ke endpoint assets yang memicu `onlyTrashed()` di backend, GitHub Issue #134, PR #135 merged)
- [x] #075 — Frontend BMN Reports (`frontend/src/app/(dashboard)/bmn/reports/page.tsx` 3 tombol download Excel via authenticated blob download `responseType: blob`, GitHub Issue #136, PR #137 merged)
- [x] #076 — Frontend BMN Utils (`frontend/src/lib/constants/bmn.ts` konstanta CONDITIONS+LOCATIONS+type AssetState, `frontend/src/lib/bmn-utils.ts` fungsi `formatRupiah()`+`getAssetConditionStyle()`, GitHub Issue #138, PR #139 merged)

### File yang Dibuat/Diubah (Phase 6 - BMN)
```
# BACKEND
backend/app/Modules/Bmn/Migrations/2024_01_01_000001_create_bmn_assets_table.php         ← [NEW] #060
backend/app/Modules/Bmn/Migrations/2024_01_01_000002_create_bmn_asset_loans_table.php    ← [NEW] #060
backend/app/Modules/Bmn/Migrations/2024_01_01_000003_create_bmn_asset_maintenances_table.php ← [NEW] #060
backend/app/Modules/Bmn/Migrations/2024_01_01_000004_create_bmn_asset_updates_table.php  ← [NEW] #060
backend/app/Modules/Bmn/Models/Asset.php                                                  ← [NEW] #061
backend/app/Modules/Bmn/Models/AssetLoan.php                                              ← [NEW] #061
backend/app/Modules/Bmn/Models/AssetMaintenance.php                                       ← [NEW] #061
backend/app/Modules/Bmn/Models/AssetUpdate.php                                            ← [NEW] #061
backend/app/Modules/Bmn/BmnServiceProvider.php                                            ← [NEW] #062
backend/app/Modules/Bmn/Routes/api.php                                                    ← [NEW] #062, [UPDATED] #067
backend/bootstrap/providers.php                                                           ← [UPDATED] #062 - tambah BmnServiceProvider
backend/app/Modules/Bmn/Services/AssetService.php                                         ← [NEW] #063
backend/app/Modules/Bmn/Services/LoanService.php                                          ← [NEW] #064
backend/app/Modules/Bmn/Services/MaintenanceService.php                                   ← [NEW] #064
backend/app/Modules/Bmn/Requests/StoreAssetRequest.php                                    ← [NEW] #065
backend/app/Modules/Bmn/Requests/UpdateAssetRequest.php                                   ← [NEW] #065
backend/app/Modules/Bmn/Requests/StoreAssetLoanRequest.php                                ← [NEW] #065
backend/app/Modules/Bmn/Requests/StoreAssetMaintenanceRequest.php                         ← [NEW] #065
backend/app/Modules/Bmn/Requests/DisposeAssetRequest.php                                  ← [NEW] #065
backend/app/Modules/Bmn/Controllers/AssetController.php                                   ← [NEW] #066
backend/app/Modules/Bmn/Controllers/LoanController.php                                    ← [NEW] #066
backend/app/Modules/Bmn/Controllers/MaintenanceController.php                             ← [NEW] #066

# FRONTEND
frontend/src/hooks/use-debounce.ts                                                        ← [NEW] #068
frontend/src/app/(dashboard)/bmn/layout.tsx                                               ← [NEW] #068
frontend/src/app/(dashboard)/bmn/page.tsx                                                 ← [NEW] #069 - Dashboard
frontend/src/app/(dashboard)/bmn/assets/page.tsx                                          ← [NEW] #070 - Catalog table
frontend/src/app/(dashboard)/bmn/assets/[id]/page.tsx                                     ← [NEW] #071 - Form create/edit
frontend/src/app/(dashboard)/bmn/components/modals/BorrowAssetModal.tsx                   ← [NEW] #072
frontend/src/app/(dashboard)/bmn/components/modals/MaintenanceModal.tsx                   ← [NEW] #072
frontend/src/app/(dashboard)/bmn/maintenances/page.tsx                                    ← [NEW] #073
frontend/src/app/(dashboard)/bmn/loans/page.tsx                                           ← [NEW] #073
frontend/src/app/(dashboard)/bmn/disposal/page.tsx                                        ← [NEW] #074
frontend/src/app/(dashboard)/bmn/reports/page.tsx                                         ← [NEW] #075
frontend/src/lib/constants/bmn.ts                                                         ← [NEW] #076
frontend/src/lib/bmn-utils.ts                                                             ← [NEW] #076
```

### Endpoint API Tersedia (Backend BMN)

| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/bmn/ping` | `auth:sanctum`, `module.access:bmn` | Health check modul |
| GET | `/api/bmn/assets` | same | List aset (search + ?status=disposed untuk trashed) |
| POST | `/api/bmn/assets` | same | Registrasi aset baru |
| GET | `/api/bmn/assets/{asset}` | same | Detail 1 aset dengan relasi |
| PUT | `/api/bmn/assets/{asset}` | same | Update aset + auto audit trail |
| DELETE | `/api/bmn/assets/{asset}/dispose` | same | Soft-delete aset (pemutihan) |
| GET | `/api/bmn/loans` | same | List riwayat peminjaman |
| POST | `/api/bmn/assets/{asset}/loans` | same | Pinjamkan aset ke pegawai |
| POST | `/api/bmn/loans/{loan}/return` | same | Kembalikan aset dari pegawai |
| GET | `/api/bmn/maintenances` | same | List riwayat servis/perbaikan |
| POST | `/api/bmn/assets/{asset}/maintenances` | same | Catat nota servis aset |

### Catatan Penting Phase 6
- **SoftDeletes**: `bmn_assets` menggunakan SoftDeletes — JANGAN gunakan `DELETE` permanen. Disposal via `dispose` endpoint.
- **Audit Trail**: `bmn_asset_updates` otomatis terisi saat `nilai_perolehan` atau `kondisi` berubah via `AssetService::updateAsset()`.
- **Pessimistic Locking**: `LoanService::borrowAsset()` menggunakan `lockForUpdate()` untuk mencegah race condition.
- **Dashboard**: Halaman `/bmn` masih menggunakan mock data. Endpoint `/api/bmn/dashboard/stats` **BELUM DIBUAT** — jika Phase 7 atau seterusnya perlu menghubungkan data real, tambahkan endpoint tersebut di `AssetController` dan `Routes/api.php`.
- **Reports**: Tombol download di `/bmn/reports` memanggil endpoint `/export` yang **BELUM ADA** di backend. Ini adalah UI placeholder — perlu diimplementasi di issue berikutnya jika diperlukan.
- **npm package baru**: `recharts@^3.8.1` ditambahkan di Phase 6.

---

## ⚠️ Hutang Teknis (Technical Debt)

> Catatan item yang **belum dikerjakan** dari Phase 5, Phase 6, dan hasil Audit Phase 1-8.
> Harus diselesaikan sebelum deployment production atau di issue terpisah.

| # | Phase | Deskripsi | Severity | Status |
|---|-------|-----------|----------|--------|
| 1 | Phase 6 (BMN) | **BMN Dashboard** (`/bmn`) masih pakai **mock data**. Endpoint `/api/bmn/dashboard/stats` **BELUM DIBUAT** di backend. | 🟡 MEDIUM | ✅ DONE (GH #202, PR #203) |
| 2 | Phase 6 (BMN) | **BMN Reports** (`/bmn/reports`) — 3 tombol download Excel memanggil endpoint `/export` yang **BELUM ADA** di backend. UI placeholder only. | 🟡 MEDIUM | ✅ DONE (GH #204, PR #205) |
| 3 | ALL (Audit) | **API Resource classes** (`JsonResource`) belum ada di semua module. Semua controller return model langsung (Rule 5.6, 8.10). | 🟡 MEDIUM | ✅ DONE BMN only (GH #206, PR #207) |
| 4 | ALL (Audit) | **Return type hints** missing di semua Controllers kecuali Kepegawaian (Rule 8.12). | 🟢 LOW | ✅ DONE BMN only (GH #208, PR #209) |
| 5 | ALL (Audit) | **PHP Enum** belum dipakai untuk status values — masih magic strings (Rule 8.11). | 🟡 MEDIUM | ✅ DONE BMN only (GH #210, PR #211) |
| 6 | DeReporting | **OperatorController.store()** pakai `Request` bukan `FormRequest` (Rule 8.9). | 🟢 LOW | ✅ DONE (GH #212, PR #213) |
| 7 | ALL (Audit) | **Laravel Pint** belum pernah dijalankan (Rule 9.9). | 🟢 LOW | ✅ DONE (GH #214, PR #215) |
| 8 | ALL (Audit) | **Response format** tidak konsisten — beberapa wrapped `{data, message}`, lain raw paginate (Rule 5.1). | 🟢 LOW | ✅ DONE via API Resources (GH #206, PR #207) |

---

## Progress Phase 9: Frontend Enhancements & Deployment Prep (#109–#125)

- [x] #109 — Frontend Interactive KawasanMap (GitHub Issue #217, PR #218 merged)
- [x] #110 — Frontend shadcn Base Components (GitHub Issue #219, PR #220 merged)
- [x] #111 — Frontend Dialog Overlay Guide (GitHub Issue #221, PR #222 merged)
- [x] #112 — Frontend Data Display Guide (GitHub Issue #223, PR #236 merged)
- [x] #113 — Frontend Form Components Guide (GitHub Issue #225, PR #237 merged)
- [x] #114 — Frontend Custom Components Guide (GitHub Issue #227, PR #238 merged)
- [x] #115 — Frontend Utility Functions (GitHub Issue #229, PR #239 merged)
- [x] #116 — Backend CORS Sanctum Config (GitHub Issue #231, PR #240 merged)
- [x] #117 — Backend Logging Error Handling (GitHub Issue #233, PR #241 merged)
- [x] #118 — Backend Storage Config (GitHub Issue #242, PR #243 merged)
- [x] #119 — Frontend NextJS Config (GitHub Issue #244, PR #245 merged)
- [x] #120 — Frontend Error Pages (GitHub Issue #246, PR #247 merged)
- [x] #124 — Seed Data (GitHub Issue #248, PR #249 merged)
- [x] #125 — Documentation API Docs README (GitHub Issue #250, PR #251 merged)
- [ ] #121 — Deployment Vercel Frontend (skip - Vercel belum ada)
- [ ] #122 — Deployment Vercel Backend
- [ ] #123 — Deployment Supabase DB Setup
- [ ] #124 — Seed Data
- [ ] #125 — Documentation API Docs README

**Status: 14/17 issues completed** (3 skipped: #121-123 deployment - Vercel/Supabase not ready)

## Progress Phase 10: UI Overhaul & Feature Parity (#126+)

### ✅ SELESAI (Phase 10 - Route Restructure - commit 7ec9652):

**Route Restructure - Modules dipindahkan ke root level:**
- Moved `/portal/bmn/` → `/bmn/`
- Moved `/portal/inventory/` → `/inventory/`
- Moved `/portal/dereporting/` → `/dereporting/`
- Moved `/portal/kepegawaian/` → `/kepegawaian/`
- Created new `/portal/page.tsx` - Personal Dashboard (like superapp-inventory)

**Portal Page Features (NEW):**
- Module grid cards (BMN, Inventory, DeReporting, CMS) berdasarkan access_modules user
- Tab: Pinjaman Aktif, Aset Saya
- Profile sidebar dengan edit profile & change password dialogs
- Greeting berdasarkan waktu (Selamat Pagi/Siang/Sore/Malam)
- Ambient background gradient effects

**Updated Files:**
- Login redirect: `/` → `/portal/`
- ModuleSwitcher: Portal link ke `/portal/`
- Renamed `(website)` → `(publik)` untuk cleaner URL (done previously)

**Build Status:**
- ESLint: 0 errors, 15 warnings (warnings from public pages img tags)
- TypeScript: 0 errors
- Build: Success

### File yang Dibuat/Diubah (Phase 10 - Route Restructure):

```
# FRONTEND — Route Restructure (commit 7ec9652)
frontend/src/app/portal/page.tsx                         ← [NEW] Personal Dashboard
frontend/src/app/(auth)/login/page.tsx                   ← [UPDATED] redirect to /portal
frontend/src/components/module-switcher.tsx              ← [UPDATED] Portal link to /portal

# MOVED modules to root level:
frontend/src/app/bmn/                                   ← [MOVED] from /portal/bmn/
frontend/src/app/inventory/                             ← [MOVED] from /portal/inventory/
frontend/src/app/dereporting/                           ← [MOVED] from /portal/dereporting/
frontend/src/app/kepegawaian/                           ← [MOVED] from /portal/kepegawaian/
```

### TODO (Phase 10 - Remaining):

| # | Task | Priority |
|---|-------|----------|
| 1 | RouteGuard Component (access_modules check) | ✅ DONE (Phase 11) |
| 2 | AuthSync Component (cross-tab session) | ✅ DONE (Bugfix applied) |
| 3 | EmployeeAccessSheet Component | ✅ DONE (Phase 12) |
| 4 | InteractiveKawasanMap Upgrade | PENDING |
| 5 | letter-utils.ts | PENDING |
| 6 | Upgrade BMN Import/Export | ✅ DONE (Phase 13) |
| 7 | Upgrade Inventory Bulk Operations | ✅ DONE |
| 8 | Upgrade Inventory Trash/Restore | ✅ DONE |

### URL Structure (Current - Updated):
```
# Landing Page
localhost:3000/                        → Landing page BKSDA

# Login
localhost:3000/login/                  → Login page → redirect ke /portal/

# Portal Admin (Personal Dashboard)
localhost:3000/portal/                  → Personal Dashboard
  - Module grid cards berdasarkan access_modules
  - Tab: Pinjaman Aktif, Aset Saya
  - Profile sidebar + edit/change password

# Modules (ROOT LEVEL)
localhost:3000/bmn/                    → BMN Module
localhost:3000/inventory/              → Inventory Module
localhost:3000/dereporting/           → DeReporting Module
localhost:3000/kepegawaian/           → Kepegawaian Module

# CMS Admin
localhost:3000/cms/                    → CMS Dashboard

# Public Website
localhost:3000/informasi/              → Berita
localhost:3000/kawasan/               → Kawasan
localhost:3000/tsl/                   → TSL
localhost:3000/galeri/               → Galeri
localhost:3000/publikasi/            → Publikasi
localhost:3000/hubungi-kami/          → Kontak
localhost:3000/verifikasi/surat-tugas/[id]/ → QR Verification
```

### File yang Dibuat/Diubah (Phase 9 - #118-#120)

```
# BACKEND — Issue #118 (Storage Config)
backend/config/filesystems.php                     ← [UPDATED] #118 - added supabase disk (S3-compatible)
backend/app/Services/SupabaseStorageService.php   ← [NEW] #118 - upload(), delete(), publicUrl() methods
backend/.env                                     ← [UPDATED] #118 - added SUPABASE_* credentials
backend/.env.example                             ← [UPDATED] #118 - added SUPABASE_* placeholder documentation

# FRONTEND — Issue #119 (NextJS Config)
frontend/next.config.ts                          ← [UPDATED] #119 - rewrites, security headers, image whitelist
frontend/src/app/(website)/informasi/page.tsx    ← [UPDATED] #119 - fixed setState-in-effect error
frontend/src/components/ui/employee-select.tsx    ← [UPDATED] #119 - fixed setState-in-effect error

# FRONTEND — Issue #120 (Error Pages)
frontend/src/app/not-found.tsx                   ← [NEW] #120 - 404 halaman tidak ditemukan
frontend/src/app/error.tsx                       ← [NEW] #120 - error boundary per halaman
frontend/src/app/global-error.tsx                ← [NEW] #120 - fatal error dengan html/body sendiri

# BACKEND — Issue #124 (Seed Data)
backend/database/seeders/DatabaseSeeder.php     ← [UPDATED] #124 - orchestrator calling all seeders
backend/database/seeders/SuperAdminSeeder.php   ← [UPDATED] #124 - admin user creation
backend/database/seeders/RealDataSeeder.php     ← [NEW] #124 - inventory stock transactions
backend/database/seeders/EmployeeSeeder.php     ← [NEW] #124 - 200+ employee data
backend/database/seeders/InventorySeeder.php    ← [NEW] #124 - inventory sample data
backend/database/seeders/BMNSeeder.php          ← [NEW] #124 - BMN sample data
backend/database/seeders/OfficialLocationSeeder.php ← [NEW] #124 - official locations
backend/database/seeders/CleanupBidangSeeder.php ← [NEW] #124 - cleanup bidang data
backend/database/seeders/UpdateAssetLocationSeeder.php ← [NEW] #124 - update asset locations
backend/database/seeders/UpdateEmployeeDepartmentsSeeder.php ← [NEW] #124 - update employee departments
backend/app/Modules/DeReporting/Database/Seeders/InitDataSeeder.php ← [NEW] #124 - DeReporting master data

# DOCUMENTATION — Issue #125 (API Docs README)
README.md                                           ← [UPDATED] #125 - project overview, tech stack, quick start
backend/README.md                                  ← [UPDATED] #125 - complete API endpoint documentation
frontend/README.md                                 ← [UPDATED] #125 - project structure, scripts, API pattern
```

---

## Progress Phase 4: Surat Tugas Module (#035–#045c)

- [x] #035 — Backend Assignment Letters Migration (`st_assignment_letters` + `st_assignment_letter_employees`, GitHub Issue #66, PR #67 merged)
- [x] #036 — Assignment Letter Model (`AssignmentLetter.php` + `AssignmentLetterEmployee.php` Pivot, PR #68 merged)
- [x] #037 — SuratTugas Service Provider + API Routing (`SuratTugasServiceProvider.php` + `Routes/api.php` + `bootstrap/providers.php`, PR #69 merged)

- [x] #038 — Assignment Letter Controller + Request (`AssignmentLetterController.php` + `AssignmentLetterRequest.php` + Routes updated, PR #70 merged)
- [x] #039 — API Routing Security Layers (`auth:sanctum`, `module.access:surat_tugas`, `audit.log`, public verify endpoint, PR #71 merged)
- [x] #040 — Public QR Verification Page (`frontend/src/app/(website)/verifikasi/surat-tugas/[id]/page.tsx`, 3-State UI, PR #72 merged)
- [x] #041 — A4 Letter Preview Component (`frontend/src/app/(dashboard)/surat-tugas/_components/AssignmentLetterPreview.tsx`, QR Code + @media print CSS, PR #74 merged)
- [x] #042 — Data Grid + Create Form (`frontend/src/app/(dashboard)/surat-tugas/page.tsx` + `create/page.tsx`, FormData multipart, PR #75 merged)
- [x] #043 — Approval Dialog (`frontend/src/app/(dashboard)/surat-tugas/_components/ApprovalDialog.tsx`, 3-state (approve/reject/input nomor), PR #76 merged)
- [x] #044 — Archive + Filter Status Toolbar (`frontend/src/app/(dashboard)/surat-tugas/page.tsx`, Status dropdown + Trash toggle + Delete/Restore mutations, PR #77 merged)
- [x] #045 — EmployeePicker Component (`frontend/src/components/custom/EmployeePicker.tsx`, debounce 300ms + click-outside, PR #75 merged via #042 dependency)
- [x] #045b — UI Enhancement: Split Panel Create Page (`frontend/src/app/(dashboard)/surat-tugas/create/page.tsx`, split panel left 440px + live A4 preview right, glassmorphism form, gradient submit button)
- [x] #045c — Public Surat Tugas Form + Admin Approve Flow

## File yang Terakhir Dibuat/Diubah (Phase 6 - BMN #076)

> File terbaru ada di section **Progress Phase 6** di atas. Section ini hanya untuk quick reference.

```
# File TERBARU (Phase 6)
frontend/src/lib/bmn-utils.ts                                     ← [NEW] #076
frontend/src/lib/constants/bmn.ts                                 ← [NEW] #076
frontend/src/app/(dashboard)/bmn/reports/page.tsx                 ← [NEW] #075
frontend/src/app/(dashboard)/bmn/disposal/page.tsx                ← [NEW] #074
frontend/src/app/(dashboard)/bmn/loans/page.tsx                   ← [NEW] #073
frontend/src/app/(dashboard)/bmn/maintenances/page.tsx            ← [NEW] #073
frontend/src/app/(dashboard)/bmn/components/modals/*.tsx          ← [NEW] #072
frontend/src/app/(dashboard)/bmn/assets/[id]/page.tsx             ← [NEW] #071
frontend/src/app/(dashboard)/bmn/assets/page.tsx                  ← [NEW] #070
frontend/src/app/(dashboard)/bmn/page.tsx                         ← [NEW] #069
frontend/src/app/(dashboard)/bmn/layout.tsx                       ← [NEW] #068
frontend/src/hooks/use-debounce.ts                                ← [NEW] #068
backend/app/Modules/Bmn/                                          ← [NEW] #060-#067 (seluruh modul)
backend/bootstrap/providers.php                                   ← [UPDATED] #062 - tambah BmnServiceProvider
```

---

## Endpoint API Tersedia (Semua Modul)

### Backend Kepegawaian (`/api/kepegawaian/*`)

| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/kepegawaian/employees` | `auth:sanctum`, `module.access:kepegawaian` | List/Search Pegawai |
| POST | `/api/kepegawaian/employees` | + `role:super_admin,admin` | Tambah Pegawai |
| GET | `/api/kepegawaian/employees/{id}` | `auth:sanctum`, `module.access:kepegawaian` | Detail Pegawai |
| PUT | `/api/kepegawaian/employees/{id}` | + `role:super_admin,admin` | Update Pegawai |
| DELETE | `/api/kepegawaian/employees/{id}` | + `role:super_admin,admin` | Soft Delete Pegawai |
| GET | `/api/kepegawaian/employees/{id}/access` | + `role:super_admin` | Cek Status IAM |
| PUT | `/api/kepegawaian/employees/{id}/access` | + `role:super_admin` | Atur IAM |
| GET | `/api/kepegawaian/employees/select` | `auth:sanctum` | Dropdown Pegawai (lintas modul) |

### Backend Surat Tugas (`/api/surat-tugas/*`)

| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/surat-tugas` | `auth:sanctum`, `module.access:surat_tugas` | List surat dengan filter status |
| POST | `/api/surat-tugas` | same | Buat surat tugas baru |
| GET | `/api/surat-tugas/{id}` | same | Detail surat tugas |
| PUT | `/api/surat-tugas/{id}/approve` | same + `role:admin,super_admin` | Approve surat |
| PUT | `/api/surat-tugas/{id}/reject` | same + `role:admin,super_admin` | Reject surat |
| DELETE | `/api/surat-tugas/{id}` | same + `role:admin,super_admin` | Soft delete (archive) |
| POST | `/api/surat-tugas/{id}/restore` | same + `role:admin,super_admin` | Restore dari archive |
| GET | `/api/public/surat-tugas/{id}/verify` | PUBLIC (no auth) | QR Code verification |

### Backend Inventory (`/api/inventory/*`)

| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/inventory/ping` | `auth:sanctum`, `module.access:inventory` | Health check |
| GET | `/api/inventory/dashboard/stats` | same | Stats: total_items, mutasi_bulan_ini, krisis_stok |
| GET | `/api/inventory/offices` | same | List kantor |
| POST | `/api/inventory/offices` | same + `role:admin,super_admin` | Tambah kantor |
| GET | `/api/inventory/items` | same | List master barang |
| POST | `/api/inventory/items` | same + `role:admin,super_admin` | Tambah master barang |
| GET | `/api/inventory/transactions` | same | Riwayat mutasi (filter ?type=in/out) |
| POST | `/api/inventory/stock/in` | same + `role:admin,super_admin` | Stok masuk |
| POST | `/api/inventory/stock/out` | same + `role:admin,super_admin` | Distribusi keluar ke pegawai |

### Backend BMN (`/api/bmn/*`)

| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/bmn/assets` | `auth:sanctum`, `module.access:bmn` | List aset (?search, ?status=disposed) |
| POST | `/api/bmn/assets` | same | Registrasi aset baru |
| GET | `/api/bmn/assets/{asset}` | same | Detail aset + relasi |
| PUT | `/api/bmn/assets/{asset}` | same | Update aset + auto audit trail |
| DELETE | `/api/bmn/assets/{asset}/dispose` | same | Soft-delete (pemutihan) |
| GET | `/api/bmn/loans` | same | List riwayat peminjaman |
| POST | `/api/bmn/assets/{asset}/loans` | same | Pinjamkan aset |
| POST | `/api/bmn/loans/{loan}/return` | same | Kembalikan aset |
| GET | `/api/bmn/maintenances` | same | List riwayat servis |
| POST | `/api/bmn/assets/{asset}/maintenances` | same | Catat nota servis |

### Backend DeReporting (`/api/dereporting/*`)
| Method | Endpoint | Middleware | Keterangan |
|--------|----------|-----------|------------|
| GET | `/api/dereporting/ping` | `auth:sanctum`, `module.access:dereporting` | Health check modul |
| GET | `/api/dereporting/operators` | same | List operator laporan |
| POST | `/api/dereporting/operators` | same | Angkat pegawai jadi operator |
| PUT | `/api/dereporting/operators/{id}` | same | Mutasi operator ke bidang lain |
| DELETE | `/api/dereporting/operators/{id}` | same | Cabut jabatan operator (demote) |

---

## Akun Super Admin (Seeder)

| Field | Value |
|-------|-------|
| **NIP** | `198001012005011001` |
| **Username (Login)** | `198001012005011001` |
| **Password** | `Bksda2026!@#` |
| **Role** | `super_admin` |
| **Akses Modul** | `kepegawaian`, `bmn`, `inventory`, `dereporting` |

---

## IDE Check Status (Sebelum Push)

| Check | Status | Keterangan |
|-------|--------|------------|
| TypeScript | ✅ | 0 error (`npx tsc --noEmit` clean) |
| ESLint | ✅ | 0 error, 0 warning (`npm run lint -- --max-warnings=0`) |
| Next.js Build | ✅ | 0 error (`npm run build` clean, semua 21 routes compiled) |
| PHP Intelephense | ✅ | 0 error |
| Tailwind v4 IDE | ✅ | 0 warning — 24 canonical class warnings telah di-fix: `bg-gradient-to-*` → `bg-linear-to-*`, `flex-shrink-0` → `shrink-0`, arbitrary values (`z-[100]`, `w-[85px]`, dll) → canonical Tailwind v4 |

---

## Error / Blocker Terakhir

None. Navigation stability, BFCache "Zombie" state, and authentication sync have been resolved with a Next.js-native restore boundary, auth snapshot store, and active React Query refetch.

---

## ⚠️ INSTRUKSI UNTUK AI BARU

Jika kamu membaca file ini di sesi chat baru, lakukan langkah berikut:

1. Baca `HANDOFF.md` di docs DAN `ONBOARDING.md`  di root project untuk konteks arsitektur lengkap.
2. Lihat tabel "Status Saat Ini" di atas untuk tahu posisi terakhir.
3. Lanjutkan dari issue yang tertulis di "Issue Selanjutnya".
4. Baca spec issue di `docs/issues/XXX-*.md`.
5. Referensi kode yang sudah production: `e:\superapp-inventory\`

---

### 🚨 ATURAN KERAS (WAJIB DIPATUHI)

#### A. Git Workflow — DILARANG SHORTCUT
Setiap issue WAJIB mengikuti flow ini **TANPA PENGECUALIAN**:

```bash
# STEP 0 — Buat GitHub Issue (jika belum ada)
gh issue create --title "feat(module): nama issue" --body "deskripsi" --label "backend" # atau frontend

# STEP 1 — Ambil state terbaru & buat branch
git pull origin main
git checkout -b issue/XXX-nama-issue

# STEP 2 — Kerjakan kode sesuai spec di docs/issues/XXX-*.md

# STEP 3 — CEK IDE WARNINGS (WAJIB, lihat poin B untuk detail lengkap)
cd frontend; npm run lint -- --max-warnings=0   # wajib 0
cd frontend; npx tsc --noEmit                   # wajib 0 error
cd frontend; npm run build                       # wajib clean
# Periksa juga IDE Warning All di VS Code Problems tab untuk Tailwind v4 warnings!
# Ganti bg-gradient-to-* → bg-linear-to-*, flex-shrink-0 → shrink-0, dst.

# STEP 4 — Commit
git add backend/ frontend/   # jangan pakai git add . sembarangan
git commit -m "feat(module): deskripsi (#<nomor_gh_issue>)"

# STEP 5 — Push & PR
git push -u origin issue/XXX-nama-issue
gh pr create --title "feat(module): deskripsi (#XXX)" --body "Closes #<nomor_gh_issue>" --base main

# STEP 6 — Merge & cleanup
gh pr merge <PR_NUMBER> --merge --delete-branch
git checkout main; git pull origin main

# STEP 7 — Update HANDOFF.md lalu push
# Tandai issue sebagai [x] di HANDOFF.md, update Status Saat Ini, lalu:
git add docs/HANDOFF.md; git commit -m "docs: update HANDOFF.md - issue #XXX selesai"; git push origin main
```

> ❌ **DILARANG** mulai mengerjakan issue tanpa `gh issue create` terlebih dahulu!
> ❌ **DILARANG** skip cek IDE warning — Tailwind v4 warnings **harus 0** sebelum commit!
> ❌ **DILARANG** commit langsung ke `main` tanpa PR!
> ❌ **DILARANG** `git add .` — selalu spesifikasi folder (`backend/` atau `frontend/`) untuk menghindari commit file tidak perlu!

#### B. IDE Warning Check — SEBELUM SETIAP PUSH

Jalankan **semua command berikut** dan pastikan hasilnya **0 error / 0 warning**:

```bash
# 1. ESLint — wajib 0 warning
cd frontend; npm run lint -- --max-warnings=0

# 2. TypeScript — wajib 0 error
cd frontend; npx tsc --noEmit

# 3. Next.js Build — wajib clean
cd frontend; npm run build

# 4. PHP syntax check
cd backend; php artisan route:list

# 5. IDE Warning All — wajib 0 warning (cek semua problem di VS Code Problems tab)
# Jalankan command ini di VS Code: Ctrl+Shift+M atau klik Problems tab
# Pastikan tidak ada warning apapun, terutama Tailwind v4 canonical class warnings
```

##### ⚠️ Tailwind v4 Canonical Class Warnings (WAJIB CEK)
Proyek ini memakai **Tailwind CSS v4**. IDE (VS Code) akan menampilkan warning jika kamu memakai class lama. **Sebelum commit**, selalu periksa tab `Problems` di VS Code atau jalankan diagnostics.

Aturan penggantian yang **WAJIB** diikuti:

| ❌ Class Lama (v3) | ✅ Class Baru (v4 Canonical) |
|---|---|
| `bg-gradient-to-br` | `bg-linear-to-br` |
| `bg-gradient-to-r` | `bg-linear-to-r` |
| `bg-gradient-to-l` | `bg-linear-to-l` |
| `bg-gradient-to-t` | `bg-linear-to-t` |
| `bg-gradient-to-b` | `bg-linear-to-b` |
| `flex-shrink-0` | `shrink-0` |
| `flex-shrink` | `shrink` |
| `flex-grow-0` | `grow-0` |
| `flex-grow` | `grow` |
| `overflow-ellipsis` | `text-ellipsis` |
| `z-[100]` | `z-100` |
| `border-b-[4px]` | `border-b-4` |
| `w-[85px]` | `w-21.25` |
| `w-[90px]` | `w-22.5` |
| `h-[90px]` | `h-22.5` |
| `w-[100px]` | `w-25` |
| `w-[120px]` | `w-30` |
| `w-[150px]` | `w-37.5` |
| `w-[250px]` | `w-62.5` |
| `w-[300px]` | `w-75` |
| `max-w-[250px]` | `max-w-62.5` |
| `max-w-[300px]` | `max-w-75` |
| `min-h-[400px]` | `min-h-100` |

> **Aturan umum arbitrary value**: Jika nilai adalah kelipatan 4px (`[Xpx]` di mana X % 4 = 0), selalu gunakan `X/4` sebagai angka canonical. Contoh: `w-[160px]` → `w-40`, `h-[48px]` → `h-12`.

Jika ada warning yang tidak ada di tabel di atas, cari di [Tailwind CSS v4 upgrade guide](https://tailwindcss.com/docs/upgrade-guide) atau tanyakan ke user.

#### C. End-of-Phase Checklist (MANDATORY)
Setiap Phase selesai, **WAJIB** jalankan semua langkah ini **SECARA BERURUTAN**:

```bash
# 1. Cek ESLint
cd frontend; npm run lint -- --max-warnings=0

# 2. Cek TypeScript
cd frontend; npx tsc --noEmit

# 3. Cek Build
cd frontend; npm run build

# 4. Cek IDE Warning All (Tailwind v4)
# Buka VS Code Problems tab (Ctrl+Shift+M) — SEMUA warning HARUS 0 sebelum lanjut!
# Semua warning Tailwind v4 HARUS 0 sebelum lanjut!

# 5. Cek GitHub Issues phase ini sudah semua closed
gh issue list --state open

# 6. Cek semua PR sudah merged
gh pr list --state all --limit 20
```

Setelah semua command clean:
- [ ] **ESLint**: `npm run lint -- --max-warnings=0` → **0 warning**
- [ ] **TypeScript**: `npx tsc --noEmit` → **0 error**
- [ ] **Build**: `npm run build` → **clean, 0 error**
- [ ] **IDE Warning All**: Tab Problems VS Code (Ctrl+Shift+M) → **0 warning** (semua warning, termasuk Tailwind v4)
- [ ] **GitHub Issues**: Semua issue phase ini CLOSED
- [ ] **GitHub PRs**: Semua PR sudah MERGED
- [ ] **Update HANDOFF.md**: Checklist `[x]`, Status Saat Ini, timestamp, issue selanjutnya, file tree yang dibuat, endpoint API baru
- [ ] **Update ONBOARDING.md**: Ubah status Phase dari `📋 Spec` → `✅ Done`
- [ ] **Push dokumentasi**: `git add docs/; git commit -m "docs: Phase X complete"; git push origin main`

> ⚠️ **JIKA ADA SATU SAJA LANGKAH YANG TERLEWAT, PHASE BELUM DIANGGAP SELESAI!**

#### D. Sebelum Sesi Berakhir
**WAJIB** update file `HANDOFF.md` ini dengan status terakhir!

---
**STATUS TERAKHIR (2026-05-11):**
- **Surat Tugas Inbox**: UI telah disatukan dengan modul History, menggunakan layout master-detail yang responsif.
- **Engineering Template PDF**: Struktur dokumen dibangun ulang dengan fixed-width label untuk presisi titik dua (`:`) dan justify alignment.
- **Print Reliability**: Injeksi CSS mandiri ke jendela cetak untuk menjamin hasil print/PDF 100% identik dengan preview layar.

**UPDATE SESI (2026-05-07):**
- Investigasi BFCache Zombie state pada alur `/kepegawaian` -> `/bmn` -> browser Back.
- Fix diterapkan di frontend: auth snapshot memakai `useSyncExternalStore`, dashboard layout kembali membaca user dari cookie server-side, provider React Query melakukan invalidate query aktif saat `pageshow persisted`/`popstate`, dan dropdown module switcher ditutup saat restore.
- Validasi frontend: `npm run lint` dan `npm run build` berhasil.

**UPDATE LANJUTAN (2026-05-07):**
- Route `/bmn` ditambahkan sebagai dashboard placeholder agar perpindahan modul tidak jatuh ke 404 sebelum Phase BMN dikerjakan.
- Root provider sekarang meremount client subtree saat browser Back/Forward restore, sekaligus refetch active React Query dan reset `pointer-events` body.
- Skenario terverifikasi via browser automation: login -> `/kepegawaian` -> module switcher `/bmn` -> browser Back; data pegawai tetap tampil, user tetap `Administrator Pusat BKSDA / super_admin`, dan tombol sidebar `Keluar Sistem` membuka modal konfirmasi.

**SESI FASE 4 - #035 (2026-05-07):**
- Issue GitHub: `#66` (feat-surat-tugas-assignment-letters-database-migrations), PR `#67` merged.
- 2 file migrasi dibuat di `backend/app/Modules/SuratTugas/Migrations/`: tabel induk `st_assignment_letters` dan tabel pivot `st_assignment_letter_employees`.
- Validasi wajib dijalankan: `npm run lint` ✅, `npm run build` ✅, `php -l` kedua migrasi ✅.
- Working tree lokal terdeteksi corrupt (puluhan file Phase 1-3 hilang dari disk tapi tercatat di git HEAD) — penyebab: kemungkinan AI sebelumnya mengerjakan di branch berbeda tanpa merge.
- Perbaikan: `git restore .` berhasil memulihkan semua file Phase 1-3 tanpa mengubah file migrasi Phase 4.
- File `frontend/src/proxy.ts.bak` dihapus dari untracked (sesuai pilihan user di awal sesi).
- HANDOFF.md diupdate dengan progress Phase 4.
- Catatan dev: Pastikan sebelum setiap sesi, cek `git status` untuk memastikan working tree bersih.

**FINAL SESI #064 (2026-05-07):**
- GitHub Issue: `#64 fix(frontend): stabilize dashboard back navigation restore`.
- Branch kerja: `issue/064-dashboard-back-navigation-restore`.
- Tujuan: menyelesaikan bug "BFCache Zombie state" saat user berada di `/kepegawaian`, pindah ke `/bmn`, lalu klik browser Back.
- Gejala awal: data pegawai tidak load setelah Back, Topbar sempat fallback ke `Admin SuperApp / Administrator`, dan tombol sidebar `Keluar Sistem` tidak bisa diklik.
- Root cause yang ditemukan: auth state client tidak punya snapshot stabil saat history restore, React Query tidak refetch active query setelah BFCache/popstate, dropdown/overlay module switcher dapat tersisa di atas UI, dan `/bmn` belum punya route sehingga perpindahan modul jatuh ke 404.
- Fix auth: `frontend/src/lib/auth-store.ts` sekarang menyediakan snapshot token+user dari localStorage/cookie, subscribe ke `auth-change`, `storage`, `pageshow`, dan `popstate`; `frontend/src/hooks/useAuth.ts` memakai `useSyncExternalStore`.
- Fix dashboard restore: `frontend/src/components/providers.tsx` menjadi provider aktif root; saat `pageshow persisted` atau `popstate`, provider reset `document.body.style.pointerEvents`, dispatch `auth-change`, invalidate/refetch active React Query, dan remount subtree via `restoreKey`.
- Fix dashboard layout: `frontend/src/app/(dashboard)/layout.tsx` kembali membaca `bksda_user` dari cookie server-side dan mengirim `serverUser` ke Topbar agar tidak flash fallback saat restore.
- Fix Topbar: `frontend/src/components/layout/topbar.tsx` dikembalikan ke pola Phase 2/3, yaitu `ThemeToggle` + profil user; ikon search/notif/help/settings dan logout dobel di kanan user dihapus. Logout tetap hanya di sidebar.
- Fix module switcher/sidebar: `frontend/src/components/module-switcher.tsx` menutup overlay saat `pageshow`/`popstate`; `frontend/src/components/layout/sidebar.tsx` memakai Next `Link` dan menutup drawer mobile saat klik menu.
- Fix API lokal: `frontend/src/lib/api.ts` default base URL lokal ke `http://127.0.0.1:8000/api`, memakai `authStore.logout()` saat 401 non-login, dan tidak lagi memakai `console.error` yang memicu Next dev overlay untuk network/API failure biasa.
- Fix route BMN: `frontend/src/app/(dashboard)/bmn/page.tsx` ditambahkan sebagai placeholder dashboard supaya `/bmn` bukan 404 sebelum Phase BMN resmi dikerjakan.
- File penting yang ikut tersentuh dari sesi navigasi/auth sebelumnya dan dipertahankan: `frontend/src/app/layout.tsx`, `frontend/src/proxy.ts`, `frontend/src/components/logout-button.tsx`, `frontend/src/components/theme-toggle.tsx`, `frontend/src/app/(dashboard)/kepegawaian/page.tsx`, `frontend/src/app/(dashboard)/page.tsx`, `frontend/next.config.ts`.
- File yang sengaja tidak ikut commit: `frontend/src/proxy.ts.bak` karena hanya backup lokal tidak terpakai.
- Validasi wajib yang sudah dijalankan: `npm run lint` di `frontend` berhasil, `npm run build` di `frontend` berhasil, dan `php -l` untuk semua file `backend/app/Modules/**/*.php` berhasil.
- Validasi browser yang sudah dijalankan: login dengan akun seeder, buka `/kepegawaian`, buka module switcher ke `/bmn`, klik browser Back, data pegawai tetap tampil, user tetap `Administrator Pusat BKSDA / super_admin`, tombol sidebar `Keluar Sistem` membuka modal konfirmasi.
- Jika AI baru melanjutkan setelah percakapan ini ditutup: mulai dari `git checkout main && git pull`, baca `HANDOFF.md` dan `ONBOARDING.md`, pastikan issue #64 dan PR terkait sudah closed/merged, lalu lanjut ke Phase 4 Surat Tugas (`docs/issues/035-*.md` sampai `045-*.md`).
- Catatan lokal dev: frontend memakai `http://localhost:3000`, backend Laravel lokal perlu hidup di `http://127.0.0.1:8000`, dan database lokal `.env` backend mengarah ke PostgreSQL `127.0.0.1:5435`.

**UPDATE SESI #259 (2026-05-10):**
- **GitHub Issue**: `#258 fix(auth): resolve AuthSync hydration race condition`
- **Branch**: `fix/auth-hydration-issue`
- **PR**: `https://github.com/tegaranugrah1/bksda-superapp/pull/new/fix/auth-hydration-issue`
- **Objective**: Fix aggressive initial redirection and hydration-safe route protection.
- **Changes**:
  - `frontend/src/components/AuthSync.tsx`: Removed aggressive initial redirect on mount; component now focuses on cross-tab synchronization.
  - `frontend/src/components/RouteGuard.tsx`: Implemented `mounted` state to ensure hydration safety; redirects only trigger after component is mounted on the client.
  - `frontend/src/app/portal/page.tsx`: Wrapped the Personal Dashboard with `RouteGuard` for consistent protection.
- **Build Verification**:
  - `npm run lint -- --max-warnings=0` ✅ (Cleaned up 13 pre-existing warnings in public pages and fixed broken TSX syntax).
  - `npx tsc --noEmit` ✅ (No type errors).
  - `npm run dev` ✅ (Verified manual loading and direct navigation).
- **Handoff**: The auth synchronization and route protection are now stable. Next step is to proceed with the next feature module or refine existing ones.
## Current Active Issue - 2026-06-17

- Issue: #404 `feat(bmn): add BA serah terima document generator`
- Branch: `codex/404-ba-serah-terima`
- Status: WIP, implementation complete locally and waiting for user review. PR #405 was created then closed after scope revision.
- Scope:
  - Backend history API/table/model/resource for BA Serah Terima.
  - `/bmn/reports` adds BA Serah Terima generator next to BA Pemakaian.
  - Two variants supported:
    - `general_goods`: item rows can be selected from BMN assets or added manually.
    - `vehicle`: vehicle items must be selected from BMN assets.
  - History tab includes BA Serah Terima search/filter plus view, print, duplicate, delete.
- Validation clean:
  - PHP lint for new backend files.
  - `php artisan route:list --path=bmn/handover-agreements`.
  - `npm run lint`.
  - `npx tsc --noEmit`.
  - `npm run build`.
- Browser note: local `/bmn/reports` redirected to `/login`, so authenticated visual review is still pending user session/login.

---

**UPDATE SESI BMN AUCTION BATCHES (2026-06-22):**
- **Task/Issues**: Completed BMN Auction Batches implementation (#044 to #073).
- **Branch**: `develop/bmn-auction` (merged from task branch `task/bmn-auction-044-batch-detail-shell`).
- **Status**: Completed & Merged ✅
- **Objective**: Deliver a robust document-driven auction batch manager for internal internal document generator and archives.
- **Accomplishments**:
  - Implemented the complete frontend workspace dashboard shell under `/bmn/auction-batches/[id]` (Task 44).
  - Implemented editable worksheets, lot ordering, signatories pickers, external manual schedule logging, and reauction/final realization actions (Tasks 45-52).
  - Ported 13 document templates from old Candidates view to the batch printing center with DRAFT/BATAL watermarks and print logging (Tasks 53-54).
  - Resolved all typescript type conflicts, linter overrides, and unused variables.
- **Build Verification**:
  - Frontend: `npm run lint` ✅ (0 warning, 0 error)
  - Frontend: `npx tsc --noEmit` ✅ (0 error)
  - Frontend: `npm run build` ✅ (successful Turbopack next build)
  - Backend: `php artisan test` ✅ (36/36 tests passed)

---

## 📌 Handoff Sesi Terbaru — 18 November 2026

> **Catatan Konteks Aktif:** Catatan progres operasional terbaru (per November 2026) dipusatkan pada [`progress.md`](../progress.md) (Bagian 109–145) di root repository, sedangkan dokumen khusus fitur lifecycle pegawai berada pada [`doc.md`](../doc.md).
> **Kebijakan Git Aktif:** Commit & PR terbuka pada branch **`codex/portal-security-pentest`** → **`production-server`**, **jangan merge PR tanpa konfirmasi eksplisit pengguna**.

### Status Terakhir (Pasca-`5049ed93`: PR #604 Merged ke `production-server` + Pemulihan Live `nginx-backend` Stale DNS Cache)
1. **Sistem Desain 5 Token (`docs/DESIGN_SYSTEM_5_TOKENS.md`) Selesai Diterapkan di 5 Modul Utama:**
   - **Persuratan (`/surat`):** [`c499257f` & `a41549b4`] Dashboard + seluruh halaman agenda/keluar/dinas/pengaturan/modal + pelembutan `.kpg-secondary` global.
   - **Kepegawaian (`/kepegawaian`):** [`540fb44b`] 38 berkas UI halaman, modal, tab, dan kontrol Surat Tugas di shell Kepegawaian.
   - **BMN (`/bmn`):** [`d20bfcaf`] Seluruh halaman & komponen UI BMN (dashboard, aset, peminjaman, pemeliharaan, disposal, import review, laporan BA, pengaturan master, paket lelang, & kandidat rusak berat).
   - **Surat Tugas Standalone (`/surat-tugas`):** [`9d7a4ce6`] Seluruh berkas UI surat-tugas + perbaikan kontras radio button sumber dana DIPA/PNBP/Lainnya & switch.
   - **Portal ASN (`/portal`):** [`fc993464` + `0cb621f0` [`PortalQuickStats.tsx`](../frontend/src/app/portal/_components/PortalQuickStats.tsx)] Dashboard utama, quick stats (disesuaikan ke skala kompak `text-[10px]`/`text-xs` + `p-3` + `gap-3` tanpa `truncate` agar sejajar proporsi `bksdakaltim.web.id` tanpa terpotong di `2xl:col-span-6`), banner hero forest green, tab pinjaman/aset/cuti/surat tugas/kalkulator dinas panjar, notification bell & dialog riwayat penuh, inline form laporan patroli & umum, security modal password & 2FA, serta navbar adaptif mobile. Tetap mengecualikan komponen kertas cetak fisik resmi (`FormulirCutiPrint.tsx`, `GeneralReportPrint.tsx`, `SmartPatrolPrint.tsx`, dan lembar LPJ panjar).
2. **Audit Keamanan & Refactoring Ponytail Lintas 6 Modul (`surat-tugas`, `portal`, `kepegawaian`, `drive`, `bmn`, `surat`):**
   - **Hardening Keamanan ([`docs/security/security-audit-6-modules-2026-11-17.md`](security/security-audit-6-modules-2026-11-17.md)):** Seluruh `SEC-01`–`SEC-11` berstatus `Mitigated (Code)` (`ValidateApiCsrfToken.php`, proteksi `EmployeeLeaveSnapshotCheck`, guard `enable2Fa` `409`, penghapusan `employee.email` ke `null` tanpa `current_password`, penyelarasan kebijakan `StActorAcceptanceTest` draft numbering & `StLifecycleAcceptanceTest` creator restore, serta `SixModulesSecurityHardeningTest.php`). Item `NV-01`–`NV-06` tetap berstatus `Needs Validation` pada tahap staging/deploy.
   - **Refactoring & Pembersihan `/ponytail-audit` ([`docs/ponytail-audit-6-modules-2026-11-17.md`](ponytail-audit-6-modules-2026-11-17.md)):** Seluruh `P-01`–`P-07` selesai dikerjakan: penghapusan `46` berkas BMN mati (+ pembersihan referensi usang `bmn-utils.ts`, `constants/bmn.ts`, `EmployeePicker.tsx` pada `frontend/src/app/_docs/utility-functions.md` & `frontend/README.md`) dan `GoogleSheetsService`/UI mati, pengurangan `5` paket npm & `2` paket composer, serta penyatuan helper bersama (`ResolvesDocumentStatus.php`, `PhotoLampiranPages.tsx`, `ReportFormShared.tsx`, `SuratTugasA4Parts.tsx`, `print-window.ts`).
   - **Verifikasi 6 Modul (Pra-Upgrade `next`):** PHPUnit (`581/583` lulus, `2` skipped, `6023` assertions), `portal_security_check.php` (`PASS`), `EmployeeLeaveSnapshotCheck.php` (`PASS`), `EmployeeLifecycleTest.php` (`10/10`), `9/9` skrip CJS, dan `9/9` suite Playwright E2E (`exit 0`, dengan `E2E-LIVE-07` `[STOPPED / BLOCKED]` menunggu `NEXT_PUBLIC_REVERB_APP_KEY`).
3. **RBAC Per-Modul, Ekspor Persuratan, Blok Rincian, & Blok Tabel Dinamis Batang Tubuh:**
   - Role independen per modul (`users.module_roles`, `f4379c2d`, `faed1785`, `862ec6f0`), ekspor PDF vektor searchable SRIKANDI + Word surat dinas (`93656c64`, `f8ca5a1f`), serta manajemen/hapus scan cuti + arsip Drive (`370c9622`, `7692933a`, `465b1307`).
   - **Blok Rincian / Jadwal Tata Naskah Dinas (`3fabe7ff`):** [`SuratDinasDocument.tsx`](../frontend/src/app/surat/_components/SuratDinasDocument.tsx), [`dinas/page.tsx`](../frontend/src/app/surat/keluar/dinas/page.tsx), dan [`export-surat-dinas.ts`](../frontend/src/app/surat/_lib/export-surat-dinas.ts) mendukung sisip blok key-value terstruktur (`Hari/Tanggal`, `Tempat`, `Agenda`, preset `Waktu`/`Pakaian`/`Narahubung`) di posisi mana saja pada **3. Batang Tubuh / Isi** (dengan tombol geser urutan `↑`/`↓`, deteksi `Tempel Teks Utuh` termasuk pola label & `:` terpisah baris + alamat multi-baris, penyelarasan template `undangan` & `migrateLegacyUndanganPayload`, serta tabel Word 4 kolom rata kiri sejajar titik dua `:`).
   - **Blok Tabel Dinamis, Drag Lebar Kolom, & Normalisasi Paste PDF (`770b0566`, `a3dce4cd`):** [`TabelBlockEditor.tsx`](../frontend/src/app/surat/_components/TabelBlockEditor.tsx), [`SuratDinasDocument.tsx`](../frontend/src/app/surat/_components/SuratDinasDocument.tsx), [`dinas/page.tsx`](../frontend/src/app/surat/keluar/dinas/page.tsx), dan [`export-surat-dinas.ts`](../frontend/src/app/surat/_lib/export-surat-dinas.ts) mendukung sisip tabel dinamis (default 3 kolom × 3 baris `No`, `Nama`, `Keterangan`), pembatas penuh `Judul / Pemisah` (`#f3f4f6`), merge/split sel horizontal (`colspan`), strip `# Nomor Kolom`, dialog lebar spreadsheet `Perluas`, drag-to-resize lebar kolom langsung di Pratinjau A4 maupun editor + `Reset Lebar` (`colWidths` sinkron `<colgroup>` Word/PDF), kontrol baris `↓` + hapus, serta `normalizePdfCellText` agar teks terpotong hasil copy dari PDF otomatis mengalir rata.
   - **Format Teks Tebal & Miring + Tembusan `11pt` (`0bef27bf`):** [`letter-utils.ts`](../frontend/src/lib/letter-utils.ts) (`renderFormattedText`, `toggleInlineFormat`, `handleInlineFormatShortcut`, `serializeEditableToMarkdown`), `InlineFormatButtons` pada [`SuratDinasDocument.tsx`](../frontend/src/app/surat/_components/SuratDinasDocument.tsx), [`TabelBlockEditor.tsx`](../frontend/src/app/surat/_components/TabelBlockEditor.tsx), dan [`dinas/page.tsx`](../frontend/src/app/surat/keluar/dinas/page.tsx) mendukung penebalan/pemiringan (`**tebal**`, `*miring*`, `***keduanya***`) lewat tombol `[B]`/`[I]` atau `Ctrl+B`/`Ctrl+I` dari `Perihal/Hal`, `Yth/Tujuan`, seluruh `Batang Tubuh / Isi` (paragraf, poin, `Rincian`, `Tabel`), hingga `Tembusan`; ukuran `.pkpknl-tembusan` dan ekspor Word `.doc` disamakan ke `11pt` dengan fragment HTML `<strong>`/`<em>` tetap terjaga.
   - **Halaman Lampiran Terpisah, Hierarki TOR (`I.` / `A.`), & Editor Lampiran Sticky (`9032a0a2`):** [`SuratDinasDocument.tsx`](../frontend/src/app/surat/_components/SuratDinasDocument.tsx), [`dinas/page.tsx`](../frontend/src/app/surat/keluar/dinas/page.tsx), dan [`export-surat-dinas.ts`](../frontend/src/app/surat/_lib/export-surat-dinas.ts) menambahkan tab **Lampiran** (`document_payload.lampiranPage`, A4 Portrait/Landscape tanpa KOP, judul default sesuai template + edit bebas, sinkron Nomor & Tanggal, auto-fill `"-"` -> `"1 Berkas"`, TTD opsional, cetak named `@page` + Chromium PDF + Word `.doc Section2`), hierarki TOR tebal case-sensitive **Level 5 (`I.`, `II.`)** & **Level 6 (`A.`, `B.`)** beserta reset section, `+ Bab I.` / `+ Sub A.`, serta sticky `2. Isi Halaman Lampiran` (`lg:self-stretch` + `lg:sticky lg:top-4 lg:overflow-y-auto`).
   - **Verifikasi Pasca-Edit Persuratan:** `npx tsc --noEmit` (`0`), `npx eslint src/app/surat src/lib/letter-utils.ts` (`0`), `rincian-blok-check.cjs` (`ALL ASSERTIONS PASSED`), `nota-dinas-template-check.cjs`, `persuratan-ui.cjs`, `test-export-transform.cjs`, `export-pdf-route.cjs`, `npm run build` (`86/86` rute bersih), serta verifikasi Playwright Chromium `/surat/keluar/dinas` (`surat_dinas` / `nota_dinas` / `memorandum`, `.pkpknl-rincian-table`, drag kolom, simulasi paste PDF, format `B`/`I` & Tembusan `11pt`, tab Lampiran Portrait/Landscape PDF MediaBox, hierarki TOR `I.`/`A.` bold & indentasi, sticky Lampiran 1 & 11 butir, ekspor `.doc`, dan `git diff --check`).
4. **Perbaikan Kepegawaian, Realtime Reverb Cuti, Pembersihan Notifikasi Terhapus, & Fokus/Double-Ring Overlay (`9178f616`, `7a97f151`, `179dab5c`):**
   - **Dialog Tanpa Kotak Putih Belakang & Tanpa Scrollbar Ganda (`9178f616`):** [`surat-tugas.css`](../frontend/src/app/surat-tugas/surat-tugas.css) (`:not(:has(> .rounded-3xl))`), [`KepegawaianDialog.tsx`](../frontend/src/app/kepegawaian/_components/KepegawaianDialog.tsx) (`bg-transparent`/`ring-0`/`shadow-none` serta `overflow-hidden` di balik `.rounded-3xl`), dan penyelarasan lebar/tinggi di [`DigitalSuratIzinModal.tsx`](../frontend/src/app/kepegawaian/cuti/_components/DigitalSuratIzinModal.tsx), [`CutiModals.tsx`](../frontend/src/app/kepegawaian/cuti/_components/CutiModals.tsx), [`ScanViewerModal.tsx`](../frontend/src/app/kepegawaian/cuti/_components/ScanViewerModal.tsx), [`employees/[id]/page.tsx`](../frontend/src/app/kepegawaian/employees/%5Bid%5D/page.tsx), serta [`uang-makan/page.tsx`](../frontend/src/app/kepegawaian/uang-makan/page.tsx).
   - **Tahun Berjalan `"untuk tahun 2026"`, Cuti 1 Hari Tanpa `s.d`, & `LeaveType.hitung_hari` (`9178f616`, `7a97f151`):** [`EmployeeLeaveRequest.php`](../backend/app/Modules/Kepegawaian/Models/EmployeeLeaveRequest.php) (`resolveLeaveType`, `resolveHitungHari`), [`EmployeeLeaveRequestController.php`](../backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php) (`resolveTahunCutiText` & propagasi `hitung_hari`), [`DigitalSuratIzinModal.tsx`](../frontend/src/app/kepegawaian/cuti/_components/DigitalSuratIzinModal.tsx), [`SuratDinasDocument.tsx`](../frontend/src/app/surat/_components/SuratDinasDocument.tsx) (`isSingleDayLeave`, `hitungHari`), dan toggle manual `Satuan Hitung Hari Cuti` di [`dinas/page.tsx`](../frontend/src/app/surat/keluar/dinas/page.tsx).
   - **Sinkronisasi Real-Time Reverb & Pembersihan Notifikasi Cuti Terhapus (`179dab5c`):** Env Reverb lokal (`backend/.env` & `frontend/.env.local` port `8080`, daemon `php artisan reverb:start --host=0.0.0.0 --port=8080`), broadcast `AdminInboxChanged` pada `myStore`/`myDestroy`/`adminDestroy`, cache-flush + fallback polling 10 detik di [`cuti/page.tsx`](../frontend/src/app/kepegawaian/cuti/page.tsx), cache-flush pada notif `cuti` di [`portal/page.tsx`](../frontend/src/app/portal/page.tsx), perbaikan fallback host/port `8080` di [`echo.ts`](../frontend/src/lib/echo.ts), penghapusan notif lama `cleanupLeaveNotifications` + notifikasi aman **`Permohonan Cuti Dihapus`** (`availability: 'unavailable', status: 'removed'`), penandaan retroaktif notif yatim di [`PortalNotificationController.php`](../backend/app/Http/Controllers/Api/PortalNotificationController.php), serta guard 404 aman di [`MyLeaveTab.tsx`](../frontend/src/app/portal/_components/MyLeaveTab.tsx) & refresh popover di [`NotificationBell.tsx`](../frontend/src/app/portal/_components/NotificationBell.tsx).
   - **Penghapusan Fokus Nyangkut & Double-Ring Overlay (`179dab5c`):** Pelacak modalitas pointer vs keyboard dan `focusVisible: false` bersama di [`use-dialog-focus-return.ts`](../frontend/src/components/ui/use-dialog-focus-return.ts), [`dialog.tsx`](../frontend/src/components/ui/dialog.tsx), [`confirm-dialog.tsx`](../frontend/src/components/ui/confirm-dialog.tsx), [`dropdown-menu.tsx`](../frontend/src/components/ui/dropdown-menu.tsx), [`popover.tsx`](../frontend/src/components/ui/popover.tsx), dan [`select.tsx`](../frontend/src/components/ui/select.tsx), serta penyatuan `--color-ring: var(--ds-accent-fg)` dan pembatalan double-border/box-shadow focus di [`globals.css`](../frontend/src/app/globals.css) & [`kepegawaian.css`](../frontend/src/app/kepegawaian/kepegawaian.css).
   - **Verifikasi Pasca-Edit Akhir (`179dab5c`):** `phpunit` (`BroadcastChannelAuthTest` + `EmployeeLeaveRequestTest`: `11/11` tests, `73` assertions), `EmployeeLeaveSnapshotCheck.php` (`PASS`), `tsc --noEmit` (`0`), `eslint` (`0`), `kepegawaian-ui.cjs` (`PASS`), `persuratan-ui.cjs` (`PASS`), Playwright live two-browser Reverb `portal-notifications-live-e2e.playwright.cjs` (**`11/11 PASS`** termasuk `E2E-LIVE-07` sync `<4s` & `E2E-LIVE-08` zero stuck `:focus-visible`/double-ring), dan `npm run build` (`86/86`).
5. **Review `/ponytail-review` & `/security-audit` Modul Persuratan (`65f0d2f0`, `e8d1a23c`):**
   - **Backend Persuratan ([`Routes/api.php`](../backend/app/Modules/Surat/Routes/api.php), [`SuratKeluarRequest.php`](../backend/app/Modules/Surat/Requests/SuratKeluarRequest.php), [`SuratMasukRequest.php`](../backend/app/Modules/Surat/Requests/SuratMasukRequest.php), [`SuratKeluarController.php`](../backend/app/Modules/Surat/Controllers/SuratKeluarController.php), [`SuratMasukController.php`](../backend/app/Modules/Surat/Controllers/SuratMasukController.php), [`SuratTemplateController.php`](../backend/app/Modules/Surat/Controllers/SuratTemplateController.php), [`SuratMasukExport.php`](../backend/app/Modules/Surat/Exports/SuratMasukExport.php), [`SuratMasuk.php`](../backend/app/Modules/Surat/Models/SuratMasuk.php)):** Penutupan `TypeError` 500 via `->whereNumber('template')` pada rute mutasi template, normalisasi slug `key` pra-validasi (`422` pada duplikat/`---`), penerimaan status `'terdaftar'` & dekode/batas ukuran `document_payload` (`512 KB`), guard input non-skalar (`?search[]=...` dan field teks `FormRequest`) agar mengembalikan `422`/aman bukan `500`, aturan `integer` sebelum `exists:kpg_employees,id` untuk mencegah PostgreSQL `SQLSTATE[22P02]` `500`, batas `isi_ringkas` (`10000`), ekstraksi `storeUploadedFile()` pada `SuratMasukController` & `SuratKeluarController` + cleanup upload yatim, validasi parameter `exportExcel()`, netralisasi sel formula berawalan `\t`/`\r`/whitespace di `SuratMasukExport`, penyeragaman `whereRaw("... LIKE ? ESCAPE '!'")`, serta penghapusan dead code.
   - **Frontend Ekspor PDF/Word/Print & UI ([`export-pdf/route.ts`](../frontend/src/app/surat/export-pdf/route.ts), [`export-surat-dinas.ts`](../frontend/src/app/surat/_lib/export-surat-dinas.ts), [`print-window.ts`](../frontend/src/lib/print-window.ts), [`surat/page.tsx`](../frontend/src/app/surat/page.tsx), [`LembarDisposisiForm.tsx`](../frontend/src/app/surat/_components/LembarDisposisiForm.tsx)):** Pra-cek `content-length` (`413`), batas byte UTF-8, strip `<link`/`<form`, pengetatan allowlist `page.route` menjadi `url === "about:blank"` + `SAFE_DATA_IMAGE_RE` (menggantikan `data:`/`blob:` bebas), `PDF_RENDER_TIMEOUT_MS = 20_000`, validasi/escape URL gambar KOP & `<title>` + blokir `data:image/svg+xml` ekspor Word, `escapePrintAttr` jendela cetak, penghapusan shim mati `surat/laporan/_components/SuratDinasDocument.tsx` & fallback mati `surat/page.tsx`, ekstraksi helper `loadDefaultRecipients()`, serta warning toast pada kegagalan surat kedua 2-Up.
   - **Verifikasi Pasca-Edit Akhir (`e8d1a23c`):** `php -l` bersih, `phpunit` (`SuratModuleTest` + `SuratAndKepegawaianRbacTest` + `SixModulesSecurityHardeningTest`: `26/26` tests, `414` assertions), `tsc --noEmit` (`0`), `eslint src/app/surat src/lib/print-window.ts` (`0`), `export-pdf-route.cjs`, `persuratan-ui.cjs`, `test-export-transform.cjs`, `rincian-blok-check.cjs`, `nota-dinas-template-check.cjs`, dan `npm run build` (`86/86` rute bersih).
6. **Review `/ponytail-review` & `/security-audit` Modul Kepegawaian (`8f9aa954`, `10769596`, `d33f9718`, `ad4af0ac`, `bc8a3620`, `0aa666f0`):**
   - **Backend Kepegawaian ([`Routes/api.php`](../backend/app/Modules/Kepegawaian/Routes/api.php), [`Requests/*`](../backend/app/Modules/Kepegawaian/Requests/EmployeeRequest.php), [`Services/*`](../backend/app/Modules/Kepegawaian/Services/StExpenseTemplateService.php), [`Controllers/*`](../backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php), [`Employee.php`](../backend/app/Modules/Kepegawaian/Models/Employee.php), [`EmployeeIncomingLetter.php`](../backend/app/Modules/Kepegawaian/Models/EmployeeIncomingLetter.php), [`Exports/*`](../backend/app/Modules/Kepegawaian/Exports/EmployeeIncomingLettersExport.php)):** Constraint `->whereNumber(...)` pada rute ID numerik (sambil menjaga `/settings/holidays/{id}` & `/registered-banks/{bank}` serta guard `filter_var(..., FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]])` di `destroyHolidaySetting()` agar ID non-integer/overflow langsung `404` tanpa SQL PostgreSQL error), guard `Str::isUuid($locId)` & `is_string` di `EmployeeRequest` / `EmployeeIncomingLetterRequest`, penghapusan `access_modules.min` (`EmployeeAccessRequest`), proteksi array query & escaping `LIKE ... ESCAPE '!'` di `/employees/select` & `/st-expense-templates/public` serta filter admin, validasi filter `export()` & `index()` + pembersihan lampiran pasca-DB `destroy()`/`destroyAttachment()`/`deleteStoragePaths()` surat masuk, penegakan `ensureNotSelfApproval()` + anti nomor kosong + `$request->user()?->id` pada `generateSuratIzin()`, helper bersama `validateLeavePeriodAndLimits()`, scan transaksional aman (hapus scan lama setelah `DB::commit()`, rollback file baru pada `catch`), pembungkusan closure SQL `Employee::resolveIdByName()` agar menghormati `SoftDeletes` & `LIKE ESCAPE '!'`, guard closure `batchUpdateEmployeeBanks()` & `EmployeeAccessController::update` (`404` + `DB::transaction()`), pembersihan scan privat `Storage::disk('local')->delete(...)` di `forceDestroy()` & transaksi `destroy()`, penggabungan & pra-sanitasi `LeaveTypeController::validatedAttributes()` (`422` bukan `500 NOT NULL`/`UNIQUE`), guard `overrides.*` / `items.*` / `is_array($it)` pada `MealAllowanceController::normalizeItems()` & `storeBatch()` / `nama_batch`, fallback portabel non-Postgres `REGEXP_REPLACE` & null-coalesce metadata di `AttendanceReconcilerService`, sanitasi `StTaskTypeController` / `StTemplateService` / `StExpenseTemplateService`, validasi bulan `01..12` / `items` `max:2000`, formula neutralization `safeCell()`, serta batas ZIP `25 MB`, HTML tunggal `10 MB`, & `LIBXML_NONET` di `SikadirParserService`.
   - **Frontend Kepegawaian ([`export-st.ts`](../frontend/src/app/kepegawaian/surat-tugas/_lib/export-st.ts), [`ScanViewerModal.tsx`](../frontend/src/app/kepegawaian/cuti/_components/ScanViewerModal.tsx), [`layout.tsx`](../frontend/src/app/kepegawaian/layout.tsx), [`untuk-helpers.ts`](../frontend/src/app/kepegawaian/surat-tugas/_lib/untuk-helpers.ts), [`employee-types.ts`](../frontend/src/app/kepegawaian/_lib/employee-types.ts), [`types.ts`](../frontend/src/app/kepegawaian/surat-tugas/_lib/types.ts)):** `escapeWordHtml()` & validasi `SAFE_WORD_IMG_SRC`, hapus `link`/`base`, dan sanitasi URI berbahaya (`javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`) pada ekspor Word Surat Tugas, tolak URL protocol-relative `//...` di pratinjau scan cuti, pakai flag `isSuperAdmin` dari `useRole("kepegawaian")`, serta penghapusan ekspor/tipe mati `getDefaultUntukItem`, `EmployeeSelectOption`, dan `EmployeeDates`.
   - **Verifikasi Pasca-Edit Akhir (`0aa666f0`):** `php -l` bersih, `KepegawaianSecurityAuditTest` (**14/14 passed, 98 assertions**), total `15` suite PHPUnit Feature (`14` Kepegawaian + `SixModulesSecurityHardeningTest`) -> **121/121 passed (1058 assertions)**, `EmployeeLeaveSnapshotCheck.php` (`PASS`), `tsc --noEmit` (`0`), `eslint src/app/kepegawaian` (`0`), `kepegawaian-ui.cjs` / `test-export-transform.cjs` / `diktum-capitalization-check.cjs` / `st-legacy-items.cjs` (`PASS`), serta `npm run build` (**86/86** rute Next.js sukses).
7. **Upgrade Keamanan Next.js (`16.4.2` → `16.4.6`), Pinning Docker Produksi (`e6c789d4`), & Audit Modul Portal (`0cb621f0`, `ab51da04`, `2e64d2a8`):**
   - [`frontend/package.json`](../frontend/package.json), [`frontend/package-lock.json`](../frontend/package-lock.json), & [`frontend/Dockerfile`](../frontend/Dockerfile) (`12573a55`, `e6c789d4`): `next` dinaikkan ke `^16.4.6` (`16.4.6` di lockfile) untuk menutup advisory `GHSA-mfr8-8qww-v76h`; spesifikasi `"react": "18.3.1"`, `"react-dom": "18.3.1"`, dan `"eslint-config-next": "16.2.4"` telah di-pin eksplisit menggantikan `"latest"`, serta `frontend/Dockerfile` diubah ke **`RUN npm ci`** agar build image produksi 100% deterministik sesuai `package-lock.json`.
   - **Cek Server Produksi Next.js `16.4.6` (`e6c789d4`):** Syarat `node >= 20.9.0` cocok dengan [`frontend/Dockerfile`](../frontend/Dockerfile) (`node:22-alpine`); `npm ci --dry-run` lulus, `npm run build` lulus (`86/86` rute), dan smoke-test langsung `node .next/standalone/server.js` (`NODE_ENV=production`) mengembalikan HTTP `200` untuk `/login` (`23885B`) & `/portal` (`16711B`) tanpa stderr error.
   - **Review `/ponytail-review` & `/security-audit` Portal ([`AuthController.php`](../backend/app/Http/Controllers/Api/AuthController.php), [`MobileDashboardController.php`](../backend/app/Http/Controllers/Api/MobileDashboardController.php), [`NotificationBell.tsx`](../frontend/src/app/portal/_components/NotificationBell.tsx), [`PortalPersonalSecurityTest.php`](../backend/tests/Feature/PortalPersonalSecurityTest.php)) (`ab51da04`, `2e64d2a8`):** Ekstraksi helper `assetQueryTokenParam()` dengan guard `is_string($token)` (mencegah `500 TypeError` pada `?token[]=...` sekaligus menghilangkan duplikasi di `dashboard()` & `myAssets()`), penambahan `'current_password' => ['nullable', 'string']` pada `updateProfile()` (`422` alih-alih `500 TypeError` di `Hash::check()`), penyeragaman `LIKE ... ESCAPE '!'` pada `myAssets()` & `MobileDashboardController::index()`, batas `max:100` pada `updateEmailSettings()`, serta penghapusan dependensi `onSelectTab` berlebih di effect WebSocket `NotificationBell.tsx` agar channel Reverb tidak subscribe ulang sia-sia.
   - **Verifikasi Portal (`2e64d2a8` & `0cb621f0`):** `php -l` bersih, `11` suite PHPUnit Portal + `SixModulesSecurityHardeningTest` -> **155/155 passed (1713 assertions)**, `npm audit` pada `next` (`NONE`), `tsc --noEmit` (`0`), `npx eslint src/app/portal src/components/AuthSync.tsx src/lib/echo.ts src/lib/auth-store.ts` (`0` error, `4` warning `@next/next/no-img-element`), `node tests/portal-review-check.cjs` (`PASS`), `npm run test:security-cache` (`8/8`), `npm run build` (**86/86** rute Next.js), serta inspeksi Chromium live `/portal` (`0cb621f0`, `1920×1080` Light/Dark, `1536×864`, `1440×900`, `1366×768`, `390×844` -> `clipped: []`, `overflow: false`).
8. **Pemulihan Live Produksi Pasca-Merge PR #604 (`5049ed93`) & Hardening Infra (`nginx-backend` / CORS / Sanctum):**
   - **Akar Masalah (`192.168.100.203`):** Migrasi DB (`5/5` `DONE`) dan data PostgreSQL `bksda_superapp` utuh (`152` `users`, `152` `kpg_employees`, `1.633` `bmn_assets`, `26` `bmn_locations`, `605` `surat_masuk`, `6` `surat_keluar`), namun `nginx-backend` tidak ikut ter-recreate saat deploy sehingga tetap men-cache IP container Docker lama (`172.19.0.3:9000` / `172.19.0.6:8080`) alih-alih IP baru (`172.19.0.4:9000` / `172.19.0.5:8080`), memicu `502 Bad Gateway` pada seluruh request API & WS.
   - **Perbaikan:** [`deploy/nginx-backend.conf`](../deploy/nginx-backend.conf) kini memakai `resolver 127.0.0.11 valid=10s ipv6=off;` + variabel upstream dinamis (`$reverb_upstream`, `$backend_upstream`) dan sudah diterapkan + di-reload di server live (`nginx -t` + `HTTP 200` pada `/api/health`, `/api/user`, `/api/me/dashboard`, `/api/locations`, `/api/bmn/assets`, `/api/kepegawaian/employees`), sementara [`backend/config/cors.php`](../backend/config/cors.php) dan [`backend/config/sanctum.php`](../backend/config/sanctum.php) kini menyertakan `bksdakaltim.web.id` di fallback default (`PortalAuthSecurityTest` + `SixModulesSecurityHardeningTest`: **27/27 passed, 540 assertions**).
9. **Aplikasi Mobile Portal: Reverb WebSocket, 5 Design Tokens Beranda, Tugas, BMN Grid/List, & Pengajuan Cuti (`996d9ba8`, `f8b1e903`, `2b7a2263`, `3c80c7d9`, `3b135c91`):**
   - **Real-Time Reverb (`996d9ba8`):** [`mobile/src/lib/reverb.ts`](../mobile/src/lib/reverb.ts) & [`useReverbRefresh.ts`](../mobile/src/hooks/useReverbRefresh.ts) menggantikan polling timer pada Portal & Kepegawaian mobile (`AuthProvider.tsx` guard `/me/leave-balance` 404, `reverb.test.tsx`).
   - **5 Design Tokens & Beranda Web-Aligned (`f8b1e903`, `2b7a2263`):** [`ThemeContext.tsx`](../mobile/src/theme/ThemeContext.tsx) (`PORTAL_5_TOKENS` & palet `[data-module="portal"]`), [`PortalDashboardScreen.tsx`](../mobile/src/features/dashboard/PortalDashboardScreen.tsx) menyusun Hero Forest Green (tanggal + pill `NIP` + deskripsi tanpa tombol), `2×2` Quick Stats, `MODUL AKSES SYSTEM` `4×2`, `TUGAS DINAS BERJALAN`, dan card kondisional `Pinjaman Aktif` di Beranda.
   - **Halaman Tugas, BMN Grid/List, & Riwayat Cuti (`3c80c7d9`):** Tab **Tugas** selaras card Beranda; sub-layar **Inventaris BMN Saya** default Grid 2 kolom + switcher List selaras `/bmn/assets` (tanpa badge `TANGGUNG JAWAB`, urutan `Nama Barang -> Merk / Tipe`, blok `Jenis & Lokasi` rata bawah `bmnGridBottom`, serta kolom `lokasi_ruang`/`lokasi_spesifik` di [`AuthController.php`](../backend/app/Http/Controllers/Api/AuthController.php#L363-L369)); sub-layar **Riwayat Pengajuan Cuti** dengan strip kuota 3 metrik frosted, filter tahun dinamis, dan tombol aksi Web-parity (`Batalkan` + `Cetak Formulir Cuti` saat pengajuan, `Surat Izin (Fisik/TTE)` + `Formulir Scan` + modal pratinjau scan saat disetujui, kosong saat ditolak).
   - **Formulir Pengajuan Cuti (`3b135c91`):** [`FormulirCutiModal.tsx`](../mobile/src/features/dashboard/FormulirCutiModal.tsx) menggunakan dropdown floating `StyleSheet.absoluteFill` (tinggi sheet tetap), [`AppDatePickerModal`](../mobile/src/components/AppDatePickerModal.tsx), 5 Design Tokens, banner `Sisa Hak Cuti Tahunan (PerBKN 24/2017)`, penghitung otomatis `Lamanya Cuti (Hari Kerja / Hari Kalender)` + guard kuota/lintas-tahun, dan unit test [`FormulirCutiModal.test.ts`](../mobile/src/features/dashboard/__tests__/FormulirCutiModal.test.ts) (`tsc` `0`, ESLint `0`, Jest **7 suites / 18 tests passed**, `git diff --check` `0`).
10. **Agenda Sesi Berikutnya:**
   - Commit/push/PR perbaikan permanen [`deploy/nginx-backend.conf`](../deploy/nginx-backend.conf), [`cors.php`](../backend/config/cors.php), dan [`sanctum.php`](../backend/config/sanctum.php) ke `production-server`; lanjutkan audit/migrasi 5 Design Tokens ke screen `mobile/` lainnya (selain dashboard & formulir cuti Portal) plus verifikasi visual Expo Web/device; validasi runtime/deploy `NV-01`–`NV-06` (pastikan env produksi & proses `php artisan reverb:start` aktif pada deployment; di dev lokal jalankan `php artisan reverb:start --host=0.0.0.0 --port=8080` bersama `php artisan serve` dan `npm run dev`), evaluasi upgrade **React `18.3.1` → `19`** pada PR terpisah beserta regresi Playwright penuh, serta penerapan 5 Design Tokens / lanjutan pada modul **BKSDA Drive** (`/drive`), **DeReporting** (`/dereporting`), **Keuangan**, dan **CMS**.
11. **Rujukan Audit & Cek Cepat untuk Sesi Berikutnya:**
   - Rinci hasil pengujian & perubahan terakhir: lihat [`progress.md`](../progress.md) (Bagian 117–145).
   - Knowledge Graph disinkronkan via `graphify update .` (`15551` nodes, `29106` edges, `1051` communities di `graphify-out/`); jalankan ulang `graphify update .` setiap selesai mengubah kode.


## Pembaruan Sesi 18 November 2026 — Bagian 147 Mobile Portal

- Pemulihan error Metro bundel Web HTTP 500: menutup `View` yang hilang dan menyelesaikan factory style responsif yang sebelumnya belum tersedia di `PortalDashboardScreen.tsx`.
- Responsif aktif di seluruh tab/sheet Portal dan `FormulirCutiModal.tsx` melalui satu sumber style per komponen, berbasis helper `ThemeContext.tsx`; grid modul mengisi lebar setiap baris, tanggal hero compact tidak terpotong.
- Verifikasi: bundle Web HTTP 200 JavaScript, typecheck lulus, 4 suite/14 tes lulus; browser Edge dengan fixture API memeriksa 360×800, 440×956, landscape 800×360, grid 1/3/5 modul serta tab Tugas/BMN/Profil dan formulir cuti. Tidak memakai data atau akun produksi.
- Bukti browser: `scratch/mobile-responsive/` dan `scratch/check-mobile-responsive.cjs` (ignored). Perangkat Android fisik belum diuji.
- Branch tetap `codex/portal-security-pentest`, perubahan belum di-commit. Rincian terkini: `progress.md` bagian 147.


## Pembaruan Sesi 18 November 2026 — Bagian 148 IAM Mobile

- Backend mempertahankan token untuk perubahan modul/role/permission biasa. Deaktivasi dan reset password tetap mencabut token; akses modul tetap diperiksa pada server setiap request.
- Event baru `UserAccessChanged` (`access.updated`) dikirim setelah commit melalui channel privat token aktif pemilik. `AuthProvider` mobile refetch `/me` saat event/reconnect/foreground, dengan fallback 30 detik ketika aktif, deduplikasi request dan pencegahan respons sesi lama setelah logout.
- Terbukti di browser Edge dengan fixture REST/WebSocket: 3→2 modul langsung tanpa refresh, reload tetap login dan tetap 2 modul. Tidak mengubah akun nyata.
- Typecheck/ESLint mobile lulus. Tes auth/Reverb/API: 16 lulus. Lifecycle backend: 5 tes/34 assertion lulus; regresi identity boundary disesuaikan agar memeriksa izin terbaru dengan token yang dipertahankan.
- Token yang dicabut sebelum perbaikan tetap tidak valid; akun yang sudah logout perlu login sekali. Semua perubahan masih di working tree pada branch yang sama.

- Verifikasi akhir Bagian 148: 32 tes backend/258 assertion lulus, 16 tes auth/Reverb/API mobile lulus, typecheck/ESLint mobile dan Pint backend lulus. Pemeriksaan diff kode dan dokumentasi bersih.


## Pembaruan Sesi 18 November 2026 — Bagian 149 Login

- Login web/mobile: satu logo Kemenhut 48 px, teks `Kementerian Kehutanan` / `Balai KSDA Kalimantan Timur` di kanan; nama aplikasi BKSDA KALTIM/SuperApp Portal dihapus sesuai koreksi pengguna.
- Font identitas web diperbesar; footer kedua aplikasi memakai `© {tahun} Balai KSDA Kalimantan Timur` dan baris kementerian. Border kartu login mobile tetap sama.
- Bukti render pada `scratch/login-branding/` (web desktop & narrow, mobile 360/440). Typecheck/ESLint web dan mobile, serta lima tes login mobile lulus; tidak ada perubahan alur autentikasi pada bagian ini.
- Perubahan Bagian 147–149 belum di-commit.


## Pembaruan Sesi 18 November 2026 — Bagian 150 Login Glassmorphism

- Login web/mobile kini memakai foto Sangalaki sebagai latar penuh dan kartu kaca. Logo serta footer berada di dalam kartu; border hijau mobile dipertahankan.
- Mobile: `expo-blur` SDK 56 ditambahkan, memakai `BlurTargetView` dan `BlurView`; logo 48 px tidak lagi di-clip dan memakai bingkai berpadding seperti web. Dark mode memakai ThemeContext bersama Portal, isian form bertahan saat tema diganti. Subtitle instansi 13/14 px menyesuaikan layar dan tidak melampaui judul.
- Web: border pemisah footer yang menimbulkan garis putih di bawah tombol dihapus. Alur autentikasi, 2FA dan lupa sandi dipertahankan.
- Typecheck/ESLint web/mobile lulus, enam tes login mobile lulus; browser Edge memeriksa light/dark, 360/440 px mobile, desktop serta form lupa sandi/2FA dengan fixture. Screenshot dan skrip di `scratch/login-branding/`. Perangkat Android fisik belum diuji.
- Seluruh perubahan masih di working tree; belum commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 151 Native Motion

- Portal bottom nav aktif kini hanya berganti warna; titik bawah, perubahan fill ikon, dan beda bobot label dihapus. Badge notifikasi tetap ada.
- `AnimateUi.tsx` menyediakan entrance native 160 ms/6 px dan progress reveal grafik 600 ms, merujuk source Kepegawaian web. Diterapkan pada Portal, scene modul, Kepegawaian dan BMN; tidak memakai library animasi DOM pada native.
- ThemeContext memakai radial View Transitions 650 ms pada preview web localhost:8081 dan fade native 240 ms, menjaga state dan isian. Semua jalur menghormati Reduce Motion. Driver native dimatikan khusus preview web untuk menghilangkan warning RCTAnimation dari log pengguna.
- Typecheck/lint bersih, tiga tes motion dan regresi login/navigasi lulus. E2E normal/reduced lewat Edge dengan fixture: entrance/tema teramati hanya saat normal, nav tanpa titik, modul Kepegawaian terbuka, tanpa error/warning driver. Bukti `scratch/mobile-motion/`.
- Belum commit/push; pengujian perangkat Android fisik belum dilakukan.

- Koreksi akhir preview web 8081: transisi tema memakai radial View Transitions 650 ms, bukan sekadar overlay fade; screenshot tengah kedua arah diperiksa. `.web.ts` memakai flushSync (tipe @types/react-dom ditambahkan), `.ts` menjaga fallback native. Pengujian normal/reduced mencatat 2/0 transisi, tanpa error/warning.


## Pembaruan Sesi 18 November 2026 — Bagian 152 Reverb dan Request Berulang

- Reverb lokal port 8080 membalas handshake `pusher:connection_established`. Log REST bukan bukti realtime tidak dipakai: event memicu refetch snapshot API.
- Client mobile melacak konfirmasi subscription personal. Polling `/me` 30 detik hanya berjalan saat aktif dan subscription belum tersedia/terputus; event akses, reconnect dan foreground tetap menyegarkan profil.
- `useReverbRefresh` bergantung pada nama channel efektif, bukan referensi objek user. Hak admin yang dicabut tetap menghapus subscription terkait. Eligibility cuti memakai boolean stabil agar refresh profil tidak mengulang focus effect dan lima request Portal.
- Verifikasi: typecheck/ESLint bersih, 13 tes auth/Reverb lulus. Browser Edge preview 8081 dengan fixture REST/WebSocket: idle >60 detik tanpa request ulang, akses 3→2 cukup satu `/me`, notifikasi refetch data Portal sekali, subscription tidak tersedia mengaktifkan fallback. Handshake server lokal diuji terpisah tanpa kredensial. Skrip ignored `scratch/check-mobile-reverb.cjs`.
- Belum commit/push; sesi akun pengguna nyata dan perangkat Android fisik tidak dioperasikan.


## Pembaruan Sesi 18 November 2026 — Bagian 153 Lima Token dan Hierarki Portal (Dibatalkan pada Bagian 154)

- Fondasi dark web/mobile memakai arang bernuansa hijau, foreground/secondary/muted yang terpisah dan aksen brand yang lebih lembut. Forest Green, logo resmi serta foto Sangalaki dipertahankan. Glass hanya pada login.
- Portal mempertahankan panel berbingkai untuk Ringkasan Pegawai, Modul Akses System, serta tugas/pinjaman. Heading dan divider memperjelas batas bagian; sapaan diperkecil agar tidak mendominasi. Navigasi modul memakai surface bertingkat dan ikon soft yang tetap berwarna, bukan bingkai dekoratif bertumpuk.
- Web memakai satu workspace dan rail profil/menu; bantuan/pengumuman mengikuti konten dalam workspace. Pada layar sempit workspace muncul dahulu. Identitas kementerian di header desktop tidak lagi terpotong karena alokasi kolom logo diperlebar.
- Sumber warna/type/spacing mobile dipusatkan di `theme/tokens.ts`; ThemeContext dan useAppTheme memakai sumber yang sama. Spacing responsif kelipatan 4, skala 12/14/20/24 tetap, radius mengikuti padding aktual; auto-fit yang mengecilkan teks Portal dihapus. Alias lama masih tersedia agar modul lain tetap bekerja.
- Login kedua platform mempertahankan logo, foto, footer, border mobile, 2FA dan form recovery. Warna dan skala login web memakai role token; ukuran minimum footer mobile 12px.
- Verifikasi fondasi: tes khusus kontras teks/tombol/control, responsif dan regresi terkait 49 tes lulus. Suite mobile penuh: 62 suite/317 tes lulus; 10 assertion gagal pada lima suite lama (label/filter BMN, konfigurasi API dan mock file sharing), tidak berkaitan dengan perubahan susunan panel. Typecheck/lint web/mobile bersih, termasuk pemeriksaan ulang setelah koreksi panel. Android bundle HTTP 200 JavaScript; perangkat fisik belum diuji.
- Browser Edge dengan fixture: light/dark web 360/768/1440/1920, mobile 360/440/landscape 800, modul 1/3/5, form cuti, login/2FA/recovery; tidak ada error JS. Reverb idle >60 detik, akses 3→2 dan fallback tetap lulus. Bukti ignored `scratch/five-tokens/`, `scratch/mobile-responsive/`, `scratch/login-branding/`.
- Panduan `DESIGN.md`, `docs/DESIGN_SYSTEM_5_TOKENS.md` dan `docs/DESIGN_SYSTEM_COLORS.md` diselaraskan. Belum commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 154 Pembatalan Redesign

- Atas permintaan pengguna, redesign Bagian 153 dibatalkan. Palet light/dark, tipografi/spacing responsif, kartu statistik terpisah, grid modul, susunan tiga kolom Portal web, serta style kartu mobile dikembalikan ke sebelum redesign.
- Login kembali ke glassmorphism Sangalaki sebelumnya, dengan logo Kemenhut dan footer di dalam kartu. Animasi entrance/tema, bottom nav aktif hanya warna, perbaikan bundel/responsif sebelumnya tetap dipertahankan.
- Perbaikan token/sesi IAM dan Reverb Bagian 148/152 tidak dibatalkan. Langganan privat, pembaruan akses dan polling hanya sebagai fallback tetap aktif.
- Pedoman lima token/warna dikembalikan ke versi sebelum redesign; dokumen desain mobile mempertahankan spesifikasi login yang telah disepakati sebelumnya. Tidak mereset seluruh working tree atau pekerjaan lain.
- Typecheck web/mobile, lint login web, dan 30 tes auth/Reverb/login/motion/responsif lulus. Pemeriksaan visual browser diulang untuk login/2FA/recovery, Portal mobile light/dark dan grid modul. Checkpoint Bagian 147–154 dicatat dalam commit lokal atas permintaan pengguna; belum di-push.


## Pembaruan Sesi 18 November 2026 — Bagian 155 Penyesuaian Layout Mobile Terbatas

- Pengguna memperjelas bahwa hanya mobile yang mengambil penyesuaian jarak, ukuran kartu, margin/padding serta penggabungan empat statistik dari redesign sebelumnya. Web tetap pada tampilan sebelum redesign.
- Pangkat/Golongan, Sisa Cuti, Surat Tugas dan Aset Saya kini berada dalam satu panel dengan divider horizontal/vertikal. Tinggi minimum sel 64 px, padding memakai spacing responsif yang sudah ada, dan jarak antarbagian diperlonggar. Font, warna, ikon, modul, banner dan urutan utama tetap versi sebelum redesign.
- Callback navigasi statistik serta perbaikan login/sesi/Reverb/animasi tetap dipertahankan. Checkpoint mencakup Bagian 147–155 dan disimpan lokal; belum di-push.
- Verifikasi akhir: typecheck/lint mobile bersih; browser fixture memeriksa satu panel empat sel, dua baris, tinggi minimum 64 px, layar 360/440/landscape 800 serta navigasi/form cuti tanpa error JS. Diff layout/warna Portal web kosong; 30 tes auth/Reverb/login/motion/responsif dari checkpoint sebelumnya tetap lulus.


## Pembaruan Sesi 18 November 2026 — Bagian 156 Sapaan Referensi dan Judul Ringkasan Mobile

- Menambahkan heading Ringkasan Pegawai ke panel empat statistik yang sudah disepakati. Warna, angka, ikon dan callback navigasi tetap memakai data/komponen yang sama.
- Sapaan mobile mengikuti komposisi referensi pengguna: area Forest Green untuk sapaan/nama/tanggal, dengan kartu identitas inset untuk NIP/username dan jabatan. Kartu identitas membuka tab Profil; tidak menambahkan grafik atau angka ilustratif.
- Ritme jarak dashboard bervariasi melalui token responsif yang sudah ada: setelah sapaan x4, ringkasan x6, modul x4, tugas x3. Tab lain tetap memakai spacing sebelumnya; web tidak diubah.
- Typecheck/ESLint mobile lulus. Browser Edge dengan fixture memeriksa judul, empat sel dalam satu panel, batas identitas inset, navigasi Profil→Beranda, modul 1/3/5, layar 360/440/landscape 800, light/dark serta formulir cuti tanpa error JS. Perangkat fisik belum diuji.
- Checkpoint sebelumnya tetap 22f96daa; perubahan Bagian 156 belum di-commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 157 Background Dashboard Mobile BKSDA

- Sesuai persetujuan pengguna, background dashboard mobile kini bernuansa BKSDA pada kedua tema: light memakai kanvas hijau sangat muda dengan kartu putih; dark memakai arang kehijauan dengan kartu satu tingkat lebih terang dan border hijau netral.
- Role warna dashboard terpusat pada `DASHBOARD_SURFACES` dan dipilih melalui memo tema/tab. Tema bersama, tab lain, login dan source web tidak diubah. Teks, aksen/status, judul Ringkasan Pegawai dan callback navigasi tetap memakai sumber yang sudah ada.
- Bidang sapaan Forest Green melebar hingga tepi layar pada ponsel dengan sudut bawah membulat; viewport besar tetap memakai kartu terpusat. Variasi jarak antarbagian dari Bagian 156 dipertahankan.
- Kontras numerik pada canvas/card/muted baru: minimum teks light 6,58:1 dan dark 4,99:1; minimum batas kontrol light 3,52:1 dan dark 3,96:1. Bukan sertifikasi aksesibilitas seluruh aplikasi.
- Browser Edge dengan fixture memeriksa nilai warna kedua mode, sapaan full-width pada 360 px, panel empat statistik, navigasi Profil→Beranda, modul 1/3/5 dan form cuti pada 360/440/landscape 800 tanpa error JS. Typecheck/lint mobile dan 14 tes responsif/motion/dashboard/navigasi lulus. E2E tema mencatat 2 transisi radial normal dan 0 saat Reduce Motion, tanpa warning/error; interupsi transisi hanya mengganti tema sekali. Perangkat fisik belum diuji.
- Checkpoint sebelumnya tetap 22f96daa; Bagian 156–157 belum di-commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 158 Toolbar dan Ritme Dashboard Mobile

- Baris logo/ikon dashboard kini menyatu dengan bidang Forest Green sapaan, tanpa garis pembatas atau celah. Logo resmi ada di kiri; tema/notifikasi/profil di kanan memakai kontrol 48px. Judul aplikasi pada toolbar tetap ada di tab lain.
- Latar area NIP/jabatan memakai canvas dashboard yang sama pada light/dark, bukan permukaan kartu putih/terangkat. Aksi membuka profil dipertahankan. Ikon dekoratif siang/malam pada sapaan dihapus sehingga tombol tema hanya satu, di samping notifikasi.
- Jarak antarpanel utama diselaraskan pada x6; elemen setara dalam grid modul memakai x2, kegiatan terkait x3, dan sapaan→ringkasan x4. Bidang hijau full-width tetap koheren pada landscape/tablet, dengan isi/panel maksimum terpusat.
- Expo StatusBar mengikuti dashboard/tema hanya saat screen fokus, agar ikon sistem terbaca di atas bidang hijau dan tidak menimpa screen modul lain.
- Typecheck/lint mobile bersih. Browser fixture light/dark 360/440/landscape 800 memeriksa sambungan toolbar–sapaan tanpa celah, satu tombol tema, latar NIP sama dengan canvas, ringkasan 4 sel, akses modul realtime, navigasi profil dan formulir cuti tanpa error JS. 14 tes responsif/motion/dashboard/navigasi lulus. E2E normal/reduced mencatat 2/0 transisi radial tanpa error/warning; interupsi transisi mengganti tema tepat sekali. Android bundle HTTP 200 JavaScript; perangkat fisik belum diuji.
- Source web dan palet bersama tetap. Checkpoint lokal sebelumnya 22f96daa; Bagian 156–158 belum di-commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 159 Bidang Utama Hanya di Atas

- Mengikuti klarifikasi referensi terakhir, warna Forest Green kuat dibatasi pada toolbar logo/ikon. Sapaan tidak lagi menjadi bidang hijau besar; sapaan, NIP/jabatan dan seluruh panel kerja berada di lembar konten lembut dengan sudut atas membulat.
- Light/dark tetap memakai role dashboard Bagian 157. Teks sapaan/tanggal kini memakai foreground biasa agar terbaca pada latar lembut. Panel NIP tetap menyamai canvas, ringkasan berjudul tetap empat sel, dan fungsi/navigasi dipertahankan.
- Scroll content memakai flexGrow agar latar lembut memenuhi layar saat data sedikit; hijau hanya terlihat di toolbar dan belakang sudut atas sheet. Layout layar besar tetap terpusat.
- Typecheck/lint mobile lulus. Browser fixture 360/440/landscape 800 dan light/dark memeriksa toolbar hijau, sheet lembut membulat tepat di bawahnya, warna/posisi konten, satu tombol tema, modul realtime 3→2, grid 1/3/5, navigasi Profil dan form cuti tanpa error JS. Perangkat fisik belum diuji.
- Source web dan tema bersama tidak diubah. Checkpoint sebelumnya 22f96daa; Bagian 156–159 belum di-commit/push.


## Pembaruan Sesi 18 November 2026 — Bagian 160 Identitas Kemenhut dan Kartu NIP Mobile

- Kartu NIP/Username dan jabatan kini memakai surface yang sama dengan ringkasan/panel lain: putih pada light mode dan #1b2820 pada dark mode.
- Header dashboard memakai aset kemenhutlogo.png yang sama dengan login, resizeMode contain, dengan identitas Kementerian Kehutanan dan Balai KSDA Kalimantan Timur. Sesuai tindak lanjut, judul kementerian diperbesar menjadi 14px bold; subtitle 12px dan keduanya sejajar kiri. Pada 360px teks tampil dua baris tanpa terpotong atau menimpa kontrol.
- Tema dan notifikasi tetap di kanan dengan target 48px. Avatar header dashboard yang berulang dihilangkan untuk memberi ruang identitas; profil tetap dapat dibuka melalui kartu NIP dan bottom navigation. Tab lain tetap seperti sebelumnya.
- Typecheck/lint mobile dan 14 tes responsif/motion/dashboard/navigasi lulus. Browser fixture light/dark pada 360/440/landscape 800 memeriksa identitas, tidak ada overlap, warna kartu, modul realtime 3→2, reload tanpa login ulang, navigasi profil dan formulir cuti tanpa error JS. Perangkat fisik belum diuji.
- Checkpoint sebelumnya 22f96daa. Bagian 156–160 disimpan dalam commit lokal penyempurnaan dashboard mobile; belum di-push.


## Pembaruan Sesi 18 November 2026 — Bagian 161 Header dan Background Seragam pada Tab Portal Mobile

- Header Tugas, Layanan dan Profil kini sama dengan Beranda: bidang Forest Green, logo Kemenhut dari login, judul Kementerian Kehutanan 14px dan Balai KSDA Kalimantan Timur 12px. Tema/notifikasi tetap di kanan dengan target sentuh 48px; profil tersedia melalui bottom navigation.
- Keempat tab memakai role PORTAL_SURFACES bersama: canvas light #f1f6f0 dan dark #101813, kartu putih/light dan #1b2820/dark. Sheet konten membulat tepat di bawah header dan memenuhi tinggi layar. Konten, fungsi dan susunan kartu masing-masing tab dipertahankan.
- Pengondisian header/palet khusus Beranda dihapus dari shared shell. Status bar memakai teks terang selama screen portal fokus. Login, tema global dan source web tidak diubah.
- Typecheck, ESLint mobile dan 14 tes responsif/motion/dashboard/navigasi lulus. Browser fixture memeriksa keempat tab pada 360/440/landscape 800, light/dark: identitas penuh tanpa overlap, header hijau, canvas yang sama dan sheet membulat tanpa celah. Navigasi, pembaruan modul realtime 3→2, reload tanpa login ulang dan form cuti berjalan tanpa error JS. Perangkat fisik belum diuji.
- Checkpoint sebelumnya fb945f03; Bagian 161 belum di-commit/push.


## Pembaruan Sesi 19 November 2026 — Bagian 162 Garis Terang pada Sambungan Header Mobile

- Screenshot pengguna menunjukkan garis lurus terang tepat di bawah toolbar hijau, di atas sudut sheet. Sudut membulat tetap dipertahankan sesuai klarifikasi terakhir.
- Penyebab berhasil direproduksi dengan browser deviceScaleFactor 1,25 dan zoom pecahan: background root yang terang terlihat di antara tepi header/scroll yang diraster pada pecahan piksel. Root backing kini memakai Forest Green yang sama dengan header dan viewport scroll; canvas yang terlihat tetap memakai sheet light/dark sebelumnya.
- Perubahan source hanya satu role background dan komentar penjelas; berlaku bersama untuk Beranda, Tugas, Layanan dan Profil. Logo, teks, ukuran, border kartu, padding, animasi dan fungsi tidak diubah.
- Typecheck dan ESLint mobile lulus. Pemeriksaan piksel sebelum/sesudah pada zoom 90%, 100%, 110%, 125% menunjukkan warna di celah kembali #1e5433; sebelumnya warna menyimpang pada zoom 110%/125%. Browser fixture keempat tab pada 360/440/landscape 800 light/dark juga lulus tanpa error JS, dengan sudut sheet tetap membulat dan canvas mengikuti tema.
- Checkpoint sebelumnya fb945f03; Bagian 161–162 disimpan sebagai checkpoint lokal penyamaan header dan perbaikan garis terang; belum di-push. Perangkat fisik belum diuji.


## Pembaruan Sesi 19 November 2026 — Bagian 163 Riwayat Cuti Web dan Mobile

- Redesign terbatas halaman cuti pribadi: nomor surat tampil sebagai teks biasa, catatan persetujuan memakai surface netral, dan tombol dokumen memakai gaya outline yang sama. Label status tetap jelas; warna peringatan/penolakan dipertahankan, sedangkan aksen BKSDA kuat dipusatkan pada aksi pengajuan.
- Web: kartu putih/charcoal dengan border tipis dan tinggi mengikuti isi, header lebih terbaca, jumlah data netral, serta periode bertanggal dalam satu baris kalender. Efek kartu terangkat saat hover dihapus karena kartu bukan tombol.
- Mobile: ringkasan kuota kini berupa satu panel netral dengan tiga nilai dipisahkan divider dan satu tombol Ajukan Cuti beraksen BKSDA. Layout tanggal yang disukai pengguna tetap. Teks Sebagian berkas scan menunggu unggahan admin kepegawaian dihapus; berkas yang belum tersedia tetap disabled. Target tombol dokumen minimum 44px.
- Prefix presentasi SI: dihapus di kedua platform; nomor resmi asli, termasuk kode yang memang merupakan bagian nomornya, tidak dimodifikasi. Handler/filter/status/endpoint tetap.
- Typecheck dan ESLint kedua proyek lulus. Browser fixture memeriksa web 1440/390 dan mobile 360/440 pada light/dark tanpa error JS, label/nomor, filter tahun, form pengajuan, preview scan dan pembatalan. Cetak serta empty state web juga lulus. Seluruh mutasi hanya pada fixture lokal; tidak mengubah data akun nyata. Pasangan teks/aksi yang diperiksa memenuhi 4,5:1. Perangkat fisik belum diuji.
- Checkpoint sebelumnya ed781f16; Bagian 163 disimpan sebagai checkpoint lokal redesign riwayat cuti web/mobile; belum di-push.


## Pembaruan Sesi 19 November 2026 — Bagian 164 Lengkungan Portal Tetap di Luar Scroll

- Pengguna melaporkan garis putih masih tampak pada sesi Chrome akun Tegar setelah Ctrl+Shift+R, sedangkan superadmin bersih. Tidak diasumsikan sebagai masalah cache atau hak akses; source header/palet tidak memiliki cabang per-role.
- Penguatan shared shell: latar dan clipping lengkung kini ditangani View portal-body yang tetap di luar ScrollView transparan. Sudut tidak ikut bergeser ketika isi di-scroll. Pada web, overlap 1px dengan header dan padding kompensasi 1px menutup celah raster tanpa menggeser posisi isi; native tidak memakai overlap.
- Warna light/dark, header Kemenhut, kartu, hak akses, urutan halaman dan fungsi tetap. Fresh fixture Chrome memuat bundle terbaru dengan Cache-Control no-store/no-cache dan tanpa service worker.
- Typecheck/ESLint mobile lulus. Fixture Chrome role super_admin dan pegawai memeriksa 2 tema × 4 tab × 4 zoom (90/100/110/125%) sebelum/sesudah scroll. Pemeriksaan piksel 128 potongan memastikan sisi sambungan tetap Forest Green; warna canvas, posisi lengkung tetap dan overlap juga diperiksa.
- Browser responsif 360/440/landscape 800 light/dark lulus tanpa error JS, termasuk akses modul realtime 3→2, reload sesi, navigasi profil dan formulir cuti. Pemeriksaan header setelah resize menunggu layout responsif selesai agar tidak membandingkan dua frame berbeda.
- Pengguna mengonfirmasi garis putih sudah hilang pada sesi Chrome akun Tegar. Pengujian otomatis memakai fixture terisolasi tanpa mengubah akun/data nyata. Perangkat fisik belum diuji.
- Checkpoint sebelumnya c2e23883; Bagian 164 disimpan sebagai checkpoint lokal perbaikan sambungan lengkung portal mobile; belum di-push.


## Pembaruan Sesi 19 November 2026 — Bagian 165 Pemisahan Aset Tetap dan Pinjaman Mobile

- Menangani laporan akun Tegar: satu aset tetap dan satu pinjaman sebelumnya sama-sama masuk Aset Tetap sehingga berjumlah dua. Endpoint /me/assets memang dapat menyertakan aset yang sedang dipinjam; web sudah mengecualikan ID dari /me/dashboard.my_assets, tetapi mobile belum.
- Mobile kini memisahkan raw assignedAssetsList dan myAssetsList terfilter dengan Set ID aset pinjaman aktif, menormalkan ID number/string. loan_id tidak dipakai sebagai identitas aset. Semua konsumen tetap memakai daftar terfilter yang sama: Ringkasan Pegawai, Layanan, tab Aset Tetap, kategori/pencarian, Profil dan modal daftar aset.
- Menghapus data contoh BMN (aset/pinjaman) pada daftar kosong dan fallback angka ringkasan nonzero. Nol dari data live tetap nol; pinjaman tidak muncul kembali sebagai aset contoh atau kartu Pinjaman Aktif. Fallback surat tugas/cuti di luar scope tidak diubah.
- Regresi browser tersimpan di frontend/tests/mobile-personal-assets.playwright.cjs. Jalankan node frontend/tests/mobile-personal-assets.playwright.cjs dengan Expo web port 8081; seluruh API/realtime diisolasi tanpa mengubah data nyata.
- Verifikasi lulus: kasus 1 tetap + 1 pinjam pada Beranda/Layanan/BMN/Profil; ID number/string dan loan_id yang sengaja berbenturan; kasus 0 tetap + 1 pinjam; pengembalian pinjaman melalui refresh Reverb tanpa login ulang; kedua daftar kosong dengan summary lama nonzero; serta reload sesi. Tidak ada error JS. Typecheck/lint mobile dan lint skrip regresi lulus.
- Backend dan source aplikasi web tidak diubah. Pengujian memakai fixture setara kasus pengguna, bukan perubahan data akun Tegar nyata. Perangkat fisik belum diuji. Checkpoint sebelumnya eddf8003; Bagian 165 belum di-commit/push.


## Pembaruan Sesi 19 November 2026 — Bagian 166 Ikon Jenis dan Lokasi Aset Tetap Mobile

- Pada kartu grid Aset Tetap, label Jenis dan Lokasi diganti ikon cube-outline dan location-outline dari Ionicons yang sudah dipakai aplikasi. Nilai jenis/lokasi tetap ditampilkan langsung dan diratakan kiri agar dekat dengan ikon.
- Deskripsi aksesibilitas tetap menyebut Jenis aset/Lokasi aset dengan nilai lengkap. Tampilan pinjaman, mode list, warna, data dan perhitungan Bagian 165 tidak diubah.
- Typecheck/ESLint mobile lulus. Browser fixture 360/440 light/dark memeriksa label visual hilang, nilai tetap ada, deskripsi aksesibel dan tanpa error JS; hasil render diperiksa. Kasus contoh tetap menunjukkan 1 aset tetap dan 1 pinjaman.
- Checkpoint sebelumnya eddf8003; Bagian 165–166 belum di-commit/push. Perangkat fisik belum diuji.


## Pembaruan Sesi 19 November 2026 — Bagian 167 Spacing Layanan dan Profil Mobile

- Sesuai persetujuan pengguna, hanya spacing Layanan dan Profil yang dirapikan. Tugas, warna, bentuk kartu, padding di dalam kartu dan ukuran target sentuh tetap.
- Layanan memakai serviceStack dengan gap x4 maksimum 16px (terukur 14px pada 360 dan 16px pada 440). Kartu bantuan mempertahankan pemisah yang lebih besar, 21/25px.
- Profil memakai profileMenuStack dengan gap x3 maksimum 12px (terukur 10/12px). Jarak ringkasan ke menu memakai x6 maksimum 20px (terukur 20px); logout dipisahkan dari kelompok menu dengan margin atas 24px. Hero/dua kartu ringkasan tidak diubah.
- Browser fixture light/dark pada 360/440 membandingkan ukuran, posisi dan padding dengan baseline sebelum perubahan. Geometri seluruh kartu Tugas identik; lebar/tinggi/padding kartu Layanan/Profil juga tetap. Semua gap yang disepakati lulus pemeriksaan dan hasil render ditinjau, tanpa error JS. Typecheck/ESLint mobile lulus.
- Pengguna mengonfirmasi hasil spacing sudah bagus dan menyetujui checkpoint.
- Checkpoint sebelumnya eddf8003; Bagian 165–167 disimpan sebagai checkpoint lokal perbaikan BMN dan spacing mobile yang telah disetujui pengguna; belum di-push. Perangkat fisik belum diuji.


## Pembaruan Sesi 19 November 2026 — Bagian 168 Form SPT Mobile dan Penyelarasan Web

- Form Buat SPT Baru mengikuti komposisi portal mobile: identitas Kemenhut, app bar tetap, bidang konten membulat, kartu terkelompok dan tema global. Aksen memakai role Surat Tugas web #0369a1 light / #38bdf8 dark; kanvas/kartu mengikuti surface netral modul web. Fokus/seleksi input bertema dan kontrol 44–48px.
- Melengkapi master jenis tugas/sumber dana publik, mode lokasi dan pola kalimat kustom, tanggal tunggal/jadwal per pegawai, PM, PLH, persetujuan Kepala Seksi, aturan laporan per jenis, pratinjau serta payload seperti form pribadi web. Kota asal mendahulukan flag wilayah dan mengenali III sebelum II/I, termasuk asal gabungan.
- Unggahan sekarang mendukung PDF/JPG/PNG/WebP 10 MB. Web mengirim berkas/Blob asli dengan boundary multipart, native tetap URI. Validasi file/tanggal/jadwal/jumlah dilakukan sebelum mengirim. Pesan ApiError.fieldErrors dan data konflik ter-normalisasi ditangani dengan benar; isian tidak hilang saat retry.
- Endpoint tetap /surat-tugas/submit; backend/otorisasi/nomor/status penerbitan tidak diubah. Lock pengiriman mencegah duplikasi. Pengajuan berhasil dapat kembali ke portal dan memulai form kosong, walaupun tab navigation mempertahankan screen.
- Rincian sebelum/sesudah dan perintah uji ada di docs/mobile-surat-tugas-parity.md. Typecheck/lint bersih, 30 tes form/schema/API lulus, delapan kasus kalimat cocok dengan helper web aktual. E2E fixture menguji alur lengkap, custom master, jadwal, PLH/Seksi, PM, berkas, retry, konflik dan reset; input tidak overflow pada 360/440/landscape 800. Warna dibandingkan dengan halaman web aktual. Bundle Android HTTP 200 JavaScript. Perangkat fisik belum diuji; tidak ada SPT nyata dibuat.
- Checkpoint sebelumnya b4f505c4; Bagian 168 belum di-commit/push.


## Pembaruan Sesi 19 November 2026 — Bagian 169 Penyempurnaan Form SPT Mobile

- Indikator Pilih pegawai / Detail tugas / Terkirim ditengahkan dalam tiga kolom seimbang. Pratinjau kalimat surat dipindah ke bagian bawah kartu Detail Surat Tugas, sebelum Jadwal penugasan.
- Memisahkan jenis isi picker dari status visibilitasnya. Menutup Jenis Tugas kini mempertahankan konten tugas selama animasi keluar; tidak berubah menjadi Sumber Dana di tengah transisi.
- Mereproduksi fokus tertinggal di portal tersembunyi ketika pengguna menunggu modal aksi cepat terbuka penuh sebelum memilih SPT. Pada web, navigasi kini berjalan setelah modal selesai ditutup dan fokus dipulihkan/dilepas. Kembali ke portal juga melepas fokus tombol sebelum tab form disembunyikan. Alur native tetap memakai navigasi semula.
- Pengaturan jenis tugas dan pembebanan biaya berasal dari endpoint publik Kepegawaian yang sama dengan web. Loader kini berjalan setiap form memperoleh fokus, sehingga penambahan dari pengaturan muncul ketika form dibuka kembali; pilihan jenis yang masih tersedia dan draf dipertahankan. Tidak mengklaim push/realtime untuk master yang berubah saat form sedang terbuka.
- Typecheck/lint lulus, 30 tes form/schema/API serta delapan kasus parity kalimat tetap lulus. Regresi Chrome memeriksa pusat tiap indikator, posisi pratinjau dalam kartu, tutup picker lewat tombol/Escape tanpa konten Sumber Dana, pemulihan fokus dan ketiadaan fokus pada tab tersembunyi, penambahan master pada form yang dipertahankan navigasi, dan draf tetap ada. Alur pengajuan sebelumnya tetap lulus; semua API/pengiriman browser diisolasi dan tidak membuat SPT nyata. Perangkat fisik belum diuji.
- Checkpoint sebelumnya b4f505c4; Bagian 168–169 belum di-commit/push.


## Pembaruan Sesi 19 November 2026 — Bagian 170 Kartu Bentrok dan Batas Tanggal SPT Mobile

- Pesan bentrok tugas/cuti kini berada pada kartu tersendiri sesudah Jadwal penugasan, dengan ikon, judul Jadwal Tugas / Cuti Bentrok, isi pesan server dan arahan memperbaiki tanggal/pegawai. Warna status warning mengikuti web: light #fffbeb/#92400e/#fde68a, dark #451a03/#fcd34d/#92400e. Kartu memiliki role alert/live region dan hilang ketika bentrok teratasi. Pesan status pegawai tanpa message menggunakan keterangan server.
- Validasi submit sebelumnya sudah menolak jadwal per personel di luar periode utama, tetapi kalender belum membatasi pilihan. Kalender kini menonaktifkan tanggal sebelum/sesudah periode utama untuk jadwal per pegawai; tanggal selesai utama/per pegawai tidak boleh mendahului tanggal mulai yang sesuai. Pintasan Hari Ini/Besok/+3/+7 Hari memakai batas dan guard pemilihan yang sama.
- Jadwal berbeda hari hanya dapat diaktifkan setelah periode utama lengkap. Memajukan tanggal mulai melewati tanggal selesai ikut menyesuaikan selesai; mengubah periode utama membatasi kembali jadwal personel yang sudah diisi. Memilih mulai personel sesudah selesai lamanya ikut menyesuaikan selesai agar tidak terbalik. Tanggal utama tidak dibatasi harus setelah hari ini karena tugas dengan tanggal lampau di luar scope permintaan.
- Typecheck dan lint mobile/skrip browser lulus; 30 tes form/API/schema lulus. Regresi browser menguji periode hari ini–besok untuk kedua pegawai dan kedua field, tanggal sebelum/sesudah periode, pintasan, urutan mulai/selesai, penyempitan/pemindahan periode utama, kartu warning light/dark dan kartu hilang setelah bentrok selesai. Seluruh alur pengajuan sebelumnya tetap lulus dengan API/pengiriman fixture terisolasi; tidak membuat SPT nyata. Hasil render light/dark ditinjau. Perangkat fisik belum diuji.
- Checkpoint sebelumnya b4f505c4; Bagian 168–170 belum di-commit/push.


## Pembaruan Sesi 19 November 2026 — Bagian 171 Penekanan Pesan Bentrok dan Garis Progres SPT

- Kartu bentrok mempertahankan objek konflik dari API agar nama pegawai serta rentang tanggal dirender terpisah. Nama dan tanggal ditebalkan; tanggal diberi garis bawah amber seperti web. Konflik tugas/cuti memakai redaksi web, sementara pesan/status lain tetap memakai message/keterangan server.
- Indikator tahap kini memiliki garis penghubung netral dengan bagian biru mengikuti progres: belum terisi pada tahap 1, setengah pada tahap 2 dan penuh pada tahap 3. Garis mengikuti aksen modul dalam light/dark, tetap tepat di tengah lingkaran dan menjaga label setiap kolom tetap di tengah.
- Menangani log lampiran Unexpected text node dari kondisi kalender berbasis string kosong: kondisi kini boolean, sehingga tidak menghasilkan text node langsung dalam View saat kalender tidak memiliki batas tanggal.
- Regresi browser memeriksa font-weight nama/tanggal, garis bawah tanggal, lebar/warna progres tahap 1/2/3, serta menangkap peringatan aria-hidden dan text node. Pemeriksaan tanggal termasuk memilih tanggal selesai utama sebelum mulai; periode diinisialisasi valid. Pemeriksaan sebelumnya dipertahankan. E2E browser lulus tanpa peringatan fokus/text node; hasil render light/dark ditinjau. Typecheck/lint serta 30 tes form/API/schema lulus. Bundle Android HTTP 200 JavaScript; perangkat fisik belum diuji.
- Checkpoint sebelumnya b4f505c4; Bagian 168–171 disimpan sebagai checkpoint lokal penyelarasan dan penyempurnaan form SPT mobile yang telah disetujui pengguna; belum di-push.


## Pembaruan Sesi 19 November 2026 — Bagian 172 Fungsionalitas Profil Pegawai Portal Mobile

- Menyempurnakan tab Profil Pegawai di PortalDashboardScreen, dengan header Kemenhut, warna, bentuk kartu dan spacing portal tetap. Identitas profil mendahulukan data pegawai; akun tanpa pegawai memakai username dan keterangan yang benar, bukan NIP/jabatan/unit contoh. Saldo cuti profil nol tetap nol; data gagal/belum tersedia tidak diganti angka 12 hari.
- Menambah kartu kontak email/telepon/username, edit kontak via /me/update-profile, konfirmasi kata sandi saat email berubah dan pesan verifikasi dari server. Payload dibatasi email/phone/current_password; akun tanpa pegawai tidak diberi input telepon yang tidak dapat disimpan. Validasi email/domain .local/telepon mengikuti batas API; error ter-normalisasi ditampilkan tanpa membuang isian.
- Foto profil aktual ditampilkan dengan fallback inisial saat gagal dimuat. Unggah foto JPG/PNG/WebP maksimal 10 MB memakai pratinjau dan konfirmasi, field foto sesuai web, berkas/Blob asli pada web dan URI pada native, kemudian refresh /me. Akun tanpa data pegawai tidak dapat mengunggah foto.
- Menu pangkat/jabatan kini membuka data kepegawaian aktual yang dapat dibaca, bukan Alert. Tidak mengklaim riwayat pangkat historis karena /me hanya menyediakan data saat ini. Koreksi pangkat/jabatan/unit tetap dikelola admin Kepegawaian. Menu cuti membuka riwayat pada Layanan; menu tugas membuka Tugas. Akun login dengan daftar kosong tidak lagi mendapat surat tugas/cuti contoh.
- Menghubungkan menu keamanan ke ChangePasswordModal yang dipakai bersama. Memakai token tema portal dan sheet responsif/scroll, validasi kata sandi saat ini/baru/konfirmasi/perbedaan, penanganan ApiError.fieldErrors, lock kirim ganda, penyembunyian nilai dan pembersihan rahasia saat tutup/sukses. Sukses mengakhiri sesi lokal saat dialog ditutup/dilanjutkan karena server mencabut seluruh token.
- Menghapus kontak TU/nomor WhatsApp contoh pada tab Profil, menggantinya dengan aksi Perbarui Data Profil. Tidak membuat alamat kontak pengganti atau endpoint baru; backend/otorisasi tidak diubah.
- Typecheck dan lint file berubah lulus. Regresi Chrome fixture frontend/tests/mobile-profile.playwright.cjs menguji identitas/angka nol/light-dark 360/440/landscape 800, data pangkat, daftar tugas/cuti kosong, validasi dan retry 422 kontak, konfirmasi email, pencegahan kirim ganda, unggahan multipart PNG dan penolakan SVG, akun tanpa pegawai, serta validasi/retry/sukses kata sandi dan logout lewat Escape. Uji BMN sebelumnya tetap lulus untuk pemisahan aset/pinjaman dan refresh realtime; E2E form SPT sebelumnya juga tetap lulus. Hasil render profil dan sheet light/dark ditinjau; bundle Android HTTP 200 JavaScript. Semua API/pengiriman browser terisolasi, tanpa mengubah akun, email, foto atau kata sandi nyata. Perangkat fisik belum diuji.
- Pengguna mengonfirmasi hasil sudah bagus dan menyetujui checkpoint. Checkpoint sebelumnya d9318cd2; Bagian 172 disimpan sebagai checkpoint lokal penyempurnaan Profil Pegawai portal mobile; belum di-push.


## Pembaruan Sesi 19 November 2026 — Bagian 173 Logout Portal Mobile di Browser

- Menangani laporan tombol Keluar Akun (Logout) tidak bereaksi. Root cause: PortalDashboardScreen memakai Alert.alert untuk konfirmasi; implementasi React Native Web Alert.alert kosong sehingga callback logout tidak pernah berjalan. Tes browser mereproduksi tombol yang tidak menampilkan konfirmasi sebelum perbaikan.
- Konfirmasi kini memakai ConfirmModal aplikasi yang sudah tersedia, dengan Batal/Ya, Keluar dan handler logout AuthProvider yang sama. Tidak mengubah endpoint atau kebijakan pencabutan token. Tombol logout/konfirmasi/batal memiliki peran dan label aksesibel; Escape/tombol Back menutup konfirmasi tanpa mengakhiri sesi.
- ConfirmModal memakai surface/token bahaya sesuai tema, lebar maksimal 420px, backdrop tidak menjadi target fokus, dan teks tombol bahaya memakai foreground yang memenuhi kontras pada light/dark.
- Memperluas regresi frontend/tests/mobile-profile.playwright.cjs untuk alur logout dari tombol Profil: batal, Escape, konfirmasi, satu request, token localStorage terhapus, kembali ke login dan reload tetap login. Kasus respons logout 200 serta 500 lulus; unit AuthProvider juga menguji cleanup ketika jaringan gagal. Pemeriksaan kontras tombol minimal 4.5:1 mencakup kedua tema.
- Typecheck/lint mobile dan skrip browser lulus. Dua suite auth/API berisi 11 tes lulus. Browser tetap meluluskan seluruh fitur profil sebelumnya. Bundle Android HTTP 200 JavaScript; perangkat fisik belum diuji. Semua request browser diisolasi memakai fixture, bukan mengubah sesi akun nyata.
- Pengguna mengonfirmasi logout sudah berfungsi dan menyetujui checkpoint. Checkpoint sebelumnya 7bd2db30; Bagian 173 disimpan sebagai checkpoint lokal perbaikan logout portal mobile; belum di-push.


## Pembaruan Sesi 19 November 2026 — Bagian 174 Perbaikan Temuan dan Refactor Portal Mobile Tahap 1

- Atas persetujuan pengguna, menangani autentikasi 2FA, kewajiban keamanan akun, cleanup sesi pada 401/nonaktif, token browser di memori + pemulihan cookie HttpOnly, konfigurasi HTTPS/WSS dan pembatasan origin request. Native tetap SecureStore; logout gagal di server tetap mengakhiri sesi lokal dan tidak memulihkannya otomatis pada reload. Token realtime dipakai ulang dari sesi server terenkripsi selama masih valid agar reload tidak memenuhi batas sesi perangkat.
- Mengarahkan rute profil lama ke profil portal, menghapus implementasi profil duplikat, modal aset/riwayat tak terjangkau dan data tugas/cuti contoh. Saldo cuti yang belum tersedia tidak diganti 12 hari. Memindahkan stylesheet portal verbatim; fungsi styles sama persis terhadap checkpoint b9a2aa59. Desain, warna, bentuk kartu dan spacing dipertahankan; komponen utama dari 4.906 menjadi sekitar 2.900 baris.
- Menghubungkan lonceng notifikasi dengan daftar/status baca/API milik pengguna. Memperbaiki penerima Reverb agar mencakup admin module_roles sesuai pemeriksaan otorisasi/token aktif. Metadata notifikasi tidak lagi hilang pada normalisasi.
- Memperbaiki preview/cetak browser dan native, escaping data dokumen, CSP/navigasi WebView, URL gambar, PDF dengan MIME sesuai dan error terlihat. Tombol laporan menjalankan cetak/simpan seperti alur web yang tersedia; tidak mengklaim pengiriman laporan ke server.
- Membatasi hasil konflik anonim ke ketersediaan + pesan umum tanpa rentang tanggal/nama/jenis cuti tersimpan; anonim tidak dapat mengecualikan surat dari pemeriksaan. Banner web mempertahankan gaya dan mendukung pesan umum. Detail login mengikuti kebijakan operasional sebelumnya.
- Analisis statis TypeScript mobile/frontend 0 diagnostik, sintaks PHP valid, dan perbandingan stylesheet identik. Regression test auth/storage/API/files/profile/Reverb/backend dan fixture browser diperbarui. Hasil akhir belum menjalani Jest/PHPUnit/browser/perangkat; sandbox OS yang diwajibkan security-audit belum tersedia, sehingga tidak mengklaim tes runtime lulus. Rincian dan rencana verifikasi: docs/mobile-portal-refactor.md.
- Pengguna menyetujui checkpoint Bagian 174. Perubahan disimpan sebagai commit lokal perbaikan keamanan dan refactor portal mobile tahap 1, dengan basis b9a2aa59; belum di-push. Desain tetap dipertahankan. Pemisahan render tab/hook data berikutnya menunggu regresi runtime tahap ini.

- Graph kode Graphify diperbarui setelah perubahan akhir: 15.737 node, 29.567 edge, 1.032 komunitas; pembaruan AST tanpa LLM. Normalisasi akhir baris report mengikuti repository.


## Pembaruan Sesi 19 November 2026 — Bagian 175 Refactor Portal Mobile Tahap 2

- Pengguna meminta tahap berikutnya dengan desain, warna, bentuk kartu dan spacing tetap. Memisahkan lima pemuat data personal ke usePortalData, tampilan/hitungan/filter Tugas ke PortalTasksTab, serta helper presentasi yang dipakai bersama ke portalHelpers. Hook dipasang di portal; filter tab tetap disimpan di induk agar bertahan saat berpindah tab.
- Endpoint, aturan saldo, pengecualian aset pinjaman, fallback data, timestamp dan refresh fokus/foreground/Reverb sama. Tidak menambah request, mengubah autentikasi/backend atau menambah dependensi. Halaman utama dari 2,899 ke 2,595 baris; profil dan layanan belum dipisahkan pada tahap ini.
- TypeScript mobile 0 diagnostik. Perbandingan AST memverifikasi seluruh JSX portal setelah ekspansi komponen Tugas, binding props, isi loader/helper/filter, registrasi refresh dan konstanta tampilan identik terhadap 105dca21; stylesheet tidak berubah. Regresi hook data disiapkan, belum dijalankan. Uji Jest/browser/perangkat tahap 1/2 tetap menunggu sandbox OS yang disyaratkan security-audit; tidak menganggap runtime sudah lulus.
- Pengguna menyetujui checkpoint Bagian 175. Refactor pemuatan data dan tab Tugas disimpan sebagai commit lokal dengan basis 105dca21; belum di-push. Rincian: docs/mobile-portal-refactor.md. Status uji runtime tetap belum tervalidasi.

- Graph kode diperbarui setelah refactor tahap 2: 15.753 node, 29.640 edge, 1.059 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 176 Refactor Profil dan Layanan Mobile

- Memisahkan empat tampilan: PortalProfileTab, PortalServicesMenu, PortalAssetsView dan PortalLeaveView. Helper aset/foto dipindah ke portalAssetHelpers; status cuti ke helper bersama; tipe props/tujuan layanan memakai portalViewTypes. Halaman utama dari 2,595 ke 1,594 baris, tanpa tambahan dependensi.
- Perhitungan yang hanya dipakai masing-masing tampilan ikut dipindah. State pencarian, kategori, grid/list, tahun cuti, foto, notifikasi profil dan modal tetap di induk agar bertahan saat navigasi. Alur kontak/foto/pangkat, kata sandi/logout, cuti/cetak serta pemisahan aset/pinjaman sama. Tidak mengubah backend, endpoint, session/auth atau hak akses.
- Perbandingan AST memverifikasi seluruh struktur UI setelah ekspansi empat komponen, props, state/handler induk, perhitungan/helper, modal, header dan tema terhadap fc27961d. Stylesheet, hook data dan tab Tugas identik; desain, warna, bentuk kartu, spacing dan animasi dipertahankan.
- TypeScript mobile 0 diagnostik dan sintaks dua fixture browser valid. Regresi diperluas untuk persistensi pencarian/kategori/grid-list BMN, notifikasi/foto profil dan filter tahun cuti saat berpindah tab. Browser/Jest/perangkat belum dijalankan karena batas sandbox security-audit tetap berlaku; tidak mengklaim hasil render/runtime lulus. Rincian: docs/mobile-portal-refactor.md.
- Pengguna menyetujui checkpoint Bagian 176. Refactor Profil dan Layanan disimpan sebagai commit lokal dengan basis fc27961d; belum di-push. Desain tetap dipertahankan dan status uji runtime tetap belum tervalidasi.

- Graph kode tahap 3 diperbarui setelah perubahan akhir: 15.772 node, 29.740 edge dan 1.048 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 177 Refactor Beranda dan Modal Mobile

- Memisahkan PortalHomeTab, PortalQuickActionsModal, PortalLoansModal, PortalSbmModal, serta PortalLeaveModals (pembatalan dan scan). Perhitungan/daftar modul yang hanya dipakai Beranda ikut dipindah. Halaman utama dari 1,594 ke 683 baris, tanpa dependency baru.
- State/ref/handler serta pengambilan data tetap di portal. Hitungan tugas/aset yang juga dipakai bottom nav tetap di induk. Urutan tutup modal → pemulihan fokus → navigasi SPT web, pembersihan blob URL, validasi berkas, aksi native, refresh dan modal yang sudah berupa komponen dipertahankan.
- Perbandingan AST memverifikasi keseluruhan JSX Beranda/lima Modal, props, state/ref, handler, urutan modal, perhitungan/modul/ACL dan state scan terhadap d03c2081. Stylesheet, data hook serta tampilan tahap 2/3 identik; desain, warna, bentuk kartu, spacing, header/nav dan animasi tetap.
- TypeScript mobile 0 diagnostik; sintaks tiga fixture browser valid. Regresi diperluas untuk Beranda → Profil, pinjaman/SBM, tutup aksi cepat tombol/Escape, kembali dari konfirmasi cuti, dan pratinjau scan dengan pelepasan blob URL. Browser/Jest/perangkat belum dijalankan karena batas sandbox security-audit tetap berlaku; tidak mengklaim hasil runtime/piksel lulus. Rincian: docs/mobile-portal-refactor.md.
- Pengguna menyetujui checkpoint Bagian 177. Refactor Beranda dan modal portal disimpan sebagai commit lokal dengan basis d03c2081; belum di-push. Desain tetap dipertahankan dan status uji runtime tetap belum tervalidasi.

- Graph kode tahap 4 diperbarui setelah perubahan akhir: 15.794 node, 29.807 edge dan 1.050 komunitas melalui AST tanpa LLM. Ponytail diterapkan dengan ekstraksi blok yang sudah ada, helper/dependency yang dipakai ulang, serta state/ref tetap di induk tanpa store atau lapisan baru.


## Pembaruan Sesi 19 November 2026 — Bagian 178 Refactor Header dan Bottom Nav Mobile

- Memisahkan PortalHeader dan PortalBottomNav dari halaman utama; dari 683 menjadi 568 baris. Logo/nama instansi, kontrol tema/notifikasi, empat tab, FAB dan badge memakai JSX/style/handler yang sama. Konstanta hijau BKSDA dipakai bersama header dan backing portal agar perbaikan garis putih tetap terjaga. Tidak menambah dependency, store, wrapper layout atau pemuat data.
- State tab/subhalaman/modal, model notifikasi, ref navigasi SPT, hitungan badge, hook data dan tema tetap dimiliki induk. Tombol Layanan tetap membuka menu utama; FAB dan alur tutup modal/fokus/navigasi tetap sama. Desain, warna, bentuk kartu, spacing, animasi dan StatusBar tidak diubah.
- Verifikasi statis terhadap 989e2d8b: seluruh JSX setelah ekspansi dua komponen, props serta semua state/ref/effect/handler/perhitungan induk identik. Konstanta forest/surface sama, dua komponen baru tanpa hooks; stylesheet dan 34 file dashboard lama selain halaman utama tidak berubah. TypeScript mobile tanpa emit 0 diagnostik; sintaks fixture browser yang diperluas valid.
- Regresi browser yang sudah ada diperluas untuk pergantian tema dan header hijau tetap, logo/instansi serta tema saat berpindah tab, warna tab aktif, refresh/tutup notifikasi, dan tombol Layanan kembali dari BMN ke menu. Browser/Jest/perangkat fisik serta pemeriksaan piksel belum dijalankan karena sandbox OS yang diwajibkan security-audit belum tersedia; tidak mengklaim runtime lulus.
- Pengguna menyetujui checkpoint Bagian 178. Refactor header dan bottom nav portal mobile disimpan sebagai commit lokal dengan basis 989e2d8b; belum di-push. Desain tetap dipertahankan dan status uji runtime tetap belum tervalidasi. Ponytail diterapkan dengan pemisahan blok yang sudah ada dan penggunaan ulang tipe/style; rincian dan rencana verifikasi: docs/mobile-portal-refactor.md.

- Graph kode tahap 5 diperbarui setelah perubahan source/fixture akhir: 15.800 node, 29.824 edge dan 1.031 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 179 Refactor Aksi dan Pratinjau Berkas Cuti Mobile

- Memisahkan usePortalLeaveActions (state cetak/konfirmasi/scan, pemuatan scan, pembatalan dan pembersihan blob URL) serta PortalLeaveCardActions (tombol cetak/scan/batal). Halaman utama berkurang dari 568 menjadi 374 baris. Hook dipasang sekali tanpa kondisi di portal; state tetap hidup saat berpindah tab dan tidak menambah pemuatan data.
- Status tombol, label, ikon, disabled state, callback sebelum modal dibuka, format scan PDF/JPEG/PNG/WebP, endpoint berotorisasi, fallback nama/MIME, penanganan gagal, urutan modal dan refresh daftar/saldo setelah pembatalan dipertahankan. Desain, warna, bentuk kartu, spacing, tema dan animasi tetap; stylesheet serta modal yang ada tidak diubah. Tidak menambah dependency, store atau abstraksi generik.
- Verifikasi statis terhadap bcceb026: JSX portal/urutan modal identik; seluruh isi tombol aksi, lima deklarasi state, tiga callback dan helper blob yang dipindah sama. Props memakai binding semula dan hook dipasang di tingkat portal. Sisa state/effect/handler induk serta 36 file dashboard lama selain halaman utama identik. TypeScript mobile tanpa emit 0 diagnostik; tiga berkas baru termasuk regresi valid secara sintaks dan bebas whitespace tambahan.
- Empat kasus regresi hook ditambahkan untuk persistensi state tanpa request tambahan, endpoint scan/formulir dan penolakan HTML/gagal API, status sibuk serta refresh pembatalan sukses, dan kegagalan pembatalan yang mempertahankan target. Fixture browser tahap sebelumnya tetap mencakup scan gambar, pelepasan blob URL dan kembali dari konfirmasi. Jest/browser/perangkat dan pemeriksaan piksel belum dijalankan karena persyaratan sandbox OS security-audit belum terpenuhi; tidak mengklaim runtime lulus.
- Pengguna menyetujui checkpoint Bagian 179. Refactor aksi dan pratinjau berkas cuti mobile disimpan sebagai commit lokal dengan basis bcceb026; belum di-push. Desain tetap dipertahankan dan status uji runtime tetap belum tervalidasi. Ponytail diterapkan dengan memindahkan kode yang ada, menggunakan ulang tipe/komponen/style dan mempertahankan perilaku. Rincian: docs/mobile-portal-refactor.md.

- Graph kode tahap 6 diperbarui setelah perubahan source/regresi akhir: 15.813 node, 29.855 edge dan 1.053 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 180 Perbaikan Respons Scan dan Formulir Cuti Mobile

- Scan menggunakan penanda request terbaru; respons sukses/gagal yang datang setelah ditutup, diganti, atau portal dilepas diabaikan. Blob URL dibersihkan saat penggantian, penutupan dan unmount, tanpa efek samping di updater state. Endpoint dan validasi format scan tetap sama.
- Formulir memuat /me/leave-types setiap dibuka dan saat retry. Opsi, hitungan hari kerja/kalender, pemotongan saldo tahunan serta batas durasi mengikuti metadata katalog API; bukan tebakan nama. Katalog memuat/gagal/kosong menahan pengiriman, dan respons katalog lama diabaikan. Pesan ApiError.message/fieldErrors ditampilkan; kunci submit mencegah pengiriman ganda dan perubahan/penutupan saat sedang mengirim.
- Seluruh createLeaveStyles dan atribut style inline yang sudah ada identik terhadap e79f5efa; stylesheet portal, halaman utama, tombol aksi dan modal pratinjau tidak berubah. Dropdown memakai daftar bergulir terbatas tinggi agar tambahan jenis cuti tetap dapat dijangkau. Warna, bentuk kartu, font, padding/margin dan spacing dipertahankan; tanpa dependency/backend/konfigurasi produksi baru.
- TypeScript mobile 0 diagnostik. Tiga suite Jest terfokus dijalankan di Docker sandbox lokal: 12/12 tes lolos, exit 0 (30,205 detik). Mencakup race scan, blob cleanup, pembatalan, katalog cuti, aturan hari/saldo/durasi, error validasi, retry dan submit ganda. Sandbox tanpa jaringan, root/source/toolchain read-only, env allowlist, user non-root, cap-drop serta batas CPU/RAM/PID/file/disk/waktu. Browser E2E, pemeriksaan piksel dan perangkat fisik belum dijalankan; hasil ini tidak memvalidasi seluruh suite tahap sebelumnya.
- Pengguna meminta langsung commit. Basis e79f5efa; perbaikan disimpan sebagai checkpoint lokal, belum di-push. Rincian reproduksi dan batas validasi: docs/mobile-portal-refactor.md. Risiko token pada URL foto BMN serta penyederhanaan style/filter dari review tetap di luar tahap ini.

- Graph kode tahap 7 diperbarui setelah perubahan source/tes akhir: 15.827 node, 29.894 edge dan 1.052 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 181 Token pada URL Foto BMN

- Menghapus bearer dari URL foto API aset pribadi, pinjaman dan AssetResource, termasuk foto BPKB/STNK pada endpoint photo. Snapshot tidak memasang ulang token pada URL foto; query token lama dibersihkan. Middleware tidak lagi menerima token query untuk view/download foto. Izin/pemilik/peminjam dan penolakan token yang dicabut tetap diperiksa oleh middleware yang ada.
- BmnPhotoImage menggunakan Authorization header pada native dan API client berautentikasi -> blob URL pada web. Hanya foto pada origin/path API yang dikenal menerima kredensial; foto eksternal/lokal memakai source semula. URL lama dibersihkan, blob dibuang saat foto/sesi berubah/unmount dan respons usang diabaikan. Handler gagal dan props Image diteruskan; foto API memakai private/no-store serta no-referrer.
- Ketiga render tree konsumen identik setelah penggantian Image -> BmnPhotoImage; tidak ada View/wrapper layout tambahan. Stylesheet portal dan seluruh style/spacing/card/warna tetap. State/effect getToken yang tidak digunakan pada detail BMN dihapus; tanpa dependency atau mekanisme signed-token baru. Ponytail Review pada diff akhir: Lean already. Ship.
- Pengujian final di Docker sandbox: 11/11 tes mobile (2 suite) dan 5/5 tes HTTP backend dengan 59 assertion lolos; TypeScript mobile 0 diagnostik. Mencakup URL tokenless, query-only 401, header/session guard sah, pembaca asing 403, token dicabut 401, borrower/private-photo/return boundary, snapshot lama, host eksternal, respons usang dan cleanup blob. Browser E2E/perangkat/piksel belum diuji. Reproduksi/limit sandbox: docs/mobile-portal-refactor.md.
- Pengguna meminta langsung commit. Basis 378329db; perubahan disimpan sebagai checkpoint lokal, belum di-push. Tahap ini khusus endpoint foto; URL dokumen/preview PDF dan KTP masih memakai mekanisme lama dan perlu tindak lanjut terpisah. Tidak mengklaim kebocoran log produksi terbukti atau seluruh audit/deployment selesai.

- Graph kode tahap 8 diperbarui setelah perubahan source/tes akhir: 15.841 node, 29.924 edge dan 1.037 komunitas melalui AST tanpa LLM.

## Pembaruan Sesi 19 November 2026 — Bagian 182 Dokumen/PDF, KTP dan Foto BMN Web

- Menghapus bearer dari URL view/download/pratinjau halaman dokumen BPKB/STNK dan KTP Surat Kuasa. Snapshot lama dibersihkan, termasuk parameter token yang dienkode, beda kapitalisasi dan berbentuk array. Middleware autentikasi query yang sudah tidak diperlukan dihapus; autentikasi Sanctum serta batas izin/pemilik/peminjam tetap berlaku. KTP selalu melalui endpoint terlindungi; tidak memakai fallback URL storage publik.
- Memperbaiki migrasi pemuat web yang belum tercakup pada checkpoint 79f2d6b0: thumbnail, detail/lightbox, pemilih aset pinjaman, aset portal dan lampiran laporan kini memakai API berautentikasi -> blob URL. URL dibatasi ke origin/path BMN API yang dikenal; HTML dan format lain ditolak; blob lama dibersihkan saat URL/sesi berubah/unmount. Buka/unduh PDF memakai blob tanpa bearer di URL atau DOM. Mobile memakai helper pemuat yang sama untuk foto/pratinjau/KTP dan mengunduh PDF lewat helper unduhan yang sudah ada.
- Log pengguna menunjukkan kasus tambahan 404 geotag. Daftar aset, pemilih pinjaman dan hero detail kini mencoba foto berikutnya ketika foto utama gagal. Prioritas foto serta label/placeholder tetap; tidak mengubah CSS, warna, bentuk kartu atau spacing. Pemeriksaan AST mengonfirmasi atribut style/className pada 12 TSX yang diedit identik terhadap basis; tidak menambah wrapper layout atau dependency.
- Verifikasi: backend PortalPersonalSecurityTest 60/60 tes, 295 assertion; mobile 3 suite, 21/21 tes; tiga regresi frontend standalone serta fixture Chromium terisolasi lolos. Browser mereproduksi raw-image 403 tanpa header, kemudian foto/pratinjau/KTP berhasil lewat blob; mencakup perubahan sesi, penolakan HTML/403, pembatasan origin, PDF buka/unduh dan cleanup popup gagal. TypeScript frontend/mobile 0 diagnostik; ESLint tiga helper/komponen frontend baru/diubah 0 warning/error. Rincian perintah dan batas sandbox ada di docs/mobile-portal-refactor.md.
- Atas permintaan eksplisit pengguna, melakukan SELECT dalam transaksi READ ONLY pada PostgreSQL lokal dan HEAD berautentikasi ke MinIO lokal dengan skrip inspeksi mandiri, tanpa menjalankan aplikasi. Dua ID yang ditunjuk memiliki referensi geotag di database; lima object key pada contoh daftar mengembalikan 404. Bucket/prefix sendiri dapat dibaca (200), sedangkan salinan path yang diperiksa tidak ada di storage lokal. Ini bukti referensi berkas tidak tersedia pada penyimpanan lokal aktif, bukan bukti pengguna belum pernah upload atau berkas produksi hilang. Tidak mengubah data, mengunduh isi foto/KTP, memulihkan berkas atau menyatakan sinkronisasi produksi selesai.
- Basis 79f2d6b0, langsung commit lokal sesuai permintaan pengguna; belum di-push. Ponytail Review: Lean already. Ship. Security Review difokuskan pada URL credential, origin/MIME, lifecycle blob serta izin backend. Pengujian bukan audit menyeluruh, E2E aplikasi penuh/perangkat fisik/build Next.js atau validasi storage produksi.
- Graph kode tahap 9 diperbarui setelah source/tes final: 15.861 node, 29.995 edge dan 1.026 komunitas melalui AST tanpa LLM.

## Pembaruan Sesi 19 November 2026 — Bagian 183 RustFS Produksi dan Sinkronisasi BMN Lokal

- Koreksi istilah Bagian 182/tahap 9: layanan yang dipakai adalah RustFS, dikonfirmasi dari image/container lokal serta produksi. Pemeriksaan sebelumnya memakai protokol S3, bukan bukti layanan MinIO. Tidak mengganti produk penyimpanan.
- Backup database lokal dibuat dan katalog pg_restore tervalidasi sebelum perubahan. Sebanyak 14.762 baris dari 17 tabel BMN produksi digabungkan secara transaksional ke lokal melalui upsert, dengan seluruh FK tetap aktif. Simulasi ROLLBACK lolos sebelum COMMIT; tidak melakukan TRUNCATE/CASCADE atau menyalin akun/kredensial pengguna produksi. Identitas relasi cocok tanpa remap. Checksum kanonis setiap baris PostgreSQL sumber/lokal identik (0 perbedaan); 13 baris khusus lokal dipertahankan (1 peminjaman, 10 riwayat aset, 2 surat kuasa). Tidak ada aset dengan pinjaman aktif ganda. Checksum akun, pegawai dan folder Drive lokal tidak berubah.
- Menyalin 77 objek BMN, 61.697.731 byte, dari RustFS produksi ke RustFS lokal melalui S3 di dalam tunnel SSH dengan host key yang diverifikasi. MIME dipertahankan, checksum/ukuran diverifikasi, dan objek khusus lokal dipertahankan. Manifest produksi setelah operasi identik; tidak mengubah/menghapus berkas BMN produksi. Folder rollback/manifest/backup hanya lokal, diabaikan Git, dengan ACL pengguna Windows saat ini dan SYSTEM: backups/bmn-sync-20261119-01/.
- Foto P.C Unit NUP 31 ada di produksi dan kini HEAD lokal 200. Lap Top NUP 4 memiliki catatan unggah 29 Oktober 2026, tetapi object key tersebut 404 pada produksi/lokal, tidak ada pada folder produksi lain untuk laptop itu atau dua arsip RustFS yang tersedia. Riwayat unggah tidak dibantah; penyebab hilangnya objek historis belum terbukti. Tidak menggantinya dengan foto/tautan lama secara otomatis.
- Kebijakan bucket wildcard public-read diganti pada RustFS lokal dan produksi dengan allowlist CMS/public serta foto profil yang dikenal. Seluruh namespace BMN/foto/dokumen/KTP/surat tugas tidak diizinkan untuk pembaca anonim. Kebijakan lama disimpan untuk rollback. Verifikasi: HEAD anonim foto BMN yang tersedia 403, HEAD berautentikasi 200; tiga foto profil publik produksi tetap HEAD 200.
- Kredensial RustFS produksi terbukti sama dengan default repository lalu dirotasi ke nilai acak. Konfigurasi disimpan pada env aplikasi Dokploy dan file env Compose, dengan pemeriksaan perubahan bersamaan serta rollback. Empat layanan yang memakai pengaturan itu direkreasi menggunakan image yang sama tanpa build/pull; tidak ada migrasi tertunda atau job aktif sebelum operasi. Kredensial baru HEAD 200, kredensial lama 403, kebijakan bucket tetap sama, seluruh tiga konsumen berkas cocok, dan /api/health melalui jaringan layanan 200. Kredensial baru tidak dicetak atau dimasukkan ke Git. Pemeriksaan HEAD domain publik dari klien otomatis mendapat 403 dengan header Cloudflare; ini bukan bukti browser produksi atau seluruh rute publik telah tervalidasi.
- Kode storage:setup kini memasang allowlist yang sama, mengembalikan status gagal pada audit drift/gagal PUT policy, serta tidak lagi menganggap bucket wildcard public-read sebagai kondisi aman. Compose Dokploy mewajibkan RUSTFS_PASSWORD, tanpa fallback password produksi. Compose prod alternatif sudah mewajibkannya. RustFS/API/console dan pgAdmin lokal dibatasi ke localhost; healthcheck RustFS memakai /health/ready, bukan endpoint lama /minio/health/ready. Container lokal sehat dan volume RustFS tetap sama.
- Unggahan foto biasa/geotag menghasilkan URL API terlindungi. Penggantian memakai nama unik, memeriksa hasil penyimpanan sebelum mengubah referensi, dan baru menghapus foto lama sesudah referensi/riwayat berhasil disimpan. Ini menutup risiko penghapusan foto lama sebelum penulisan pengganti berhasil; tidak mengklaimnya sebagai penyebab pasti kasus historis. Tidak mengubah desain, warna, bentuk kartu atau spacing.
- Pengujian sandbox final: 63 tes backend (337 assertion) lolos, mencakup policy publik/privat, batas akses/token, URL unggahan privat, penggantian berhasil serta penolakan penulisan yang mempertahankan foto lama untuk kedua endpoint. Ketiga konfigurasi Compose lolos render dummy; dua konfigurasi produksi menolak password storage yang kosong. Tidak ada dependency baru. Pengujian frontend/mobile sebelumnya tidak diulang karena source-nya tidak berubah pada tahap ini; bukan klaim audit penuh atau build aplikasi penuh.
- Basis 8e0dbac1; kode disiapkan pada codex/portal-security-pentest untuk checkpoint/PR ke production-server. Tidak melakukan merge PR atau mengganti image aplikasi dengan kode branch kerja tanpa konfirmasi eksplisit. Pembatasan bucket, rotasi kredensial dan sinkronisasi lokal di atas sudah diterapkan terpisah sebagai operasi yang diminta pengguna.
- Graph kode tahap 10 diperbarui setelah source/tes final: 15.871 node, 30.012 edge dan 1.038 komunitas, AST tanpa LLM.

## Pembaruan Sesi 19 November 2026 — Bagian 184 Thumbnail Daftar BMN 100 Aset

- Log pengguna membedakan dua kasus: sejumlah path foto memang 404, sedangkan foto P.C Unit NUP 23 tersedia di detail tetapi timeout 20 detik di daftar per_page=100. BmnMediaImage memulai fetch API seluruh gambar pada mount, sehingga loading=lazy pada img tidak membatasi pengambilan blob berautentikasi dan permintaan dapat mengantre pada server development.
- Pemuat kini menghormati loading=lazy melalui IntersectionObserver bawaan dengan rootMargin 150px. Blob baru diambil saat gambar mendekati viewport; gambar eager/pratinjau/lampiran cetak tetap mengikuti mode semula. Tidak menambah dependency, antrean custom, wrapper atau perubahan stylesheet/card/spacing.
- AbortController diteruskan ke Axios dan dibatalkan saat URL/sesi berubah atau komponen unmount. Respons usang diabaikan dan blob tetap dibersihkan. Permintaan yang dibatalkan sengaja tidak lagi menghasilkan warning development. Validasi origin/path/MIME serta autentikasi tetap sama; tidak mengembalikan token ke URL atau membuka bucket.
- Saat foto terlindungi masih memuat, alt kosong sementara dan aria-busy mencegah teks/ikon gambar rusak muncul pada slot thumbnail. Alt semula kembali setelah selesai. Callback gagal tetap bekerja melalui React 19, sehingga foto 404 bisa mencoba kandidat berikutnya atau menampilkan placeholder. Error jaringan/404 nyata tidak disamarkan sebagai keberhasilan.
- Empat fixture frontend (tiga Node dan satu Chromium terisolasi) lolos. Fixture browser memakai runtime React 19 dari Next yang terpasang: menguji 100 kartu, kartu luar viewport belum mengirim fetch, kartu terakhir mulai mengambil setelah scroll, serta abort request lambat saat view dilepas tanpa callback gagal palsu. Uji sebelumnya untuk session/blob, 403/HTML, KTP/PDF, origin, buka/unduh tetap lolos.
- Delapan tes cache/sesi dengan modul API/auth-store asli dan adapter Axios dummy juga lolos. TypeScript frontend 0 diagnostik; ESLint helper/komponen terfokus 0 warning/error. Semua runtime tes berada di sandbox tahap 9, network none/loopback dummy, source/toolchain/root read-only dan batas CPU/RAM/PID/file/waktu. Tidak memakai login atau berkas pribadi nyata untuk tes browser. Source backend/mobile tidak berubah pada tahap ini; tes backend 63/337 tahap 10 tidak diulang.
- Basis 7ecda7cb, langsung checkpoint pada branch kerja dan disertakan ke persiapan PR production-server. Pembatasan/rotasi RustFS serta import lokal tahap 10 tetap aktif; patch aplikasi ini belum disamakan dengan deployment produksi. Foto yang tidak tersedia pada sumber produksi tetap belum dipulihkan. Pengguna perlu memuat ulang tab dev untuk melepaskan request lama yang sudah berjalan sebelum perbaikan.
- Graph kode tahap 11 diperbarui setelah source/tes final: 15.875 node, 30.016 edge dan 1.032 komunitas melalui AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 185 Ketersediaan Foto BMN pada Daftar dan Detail

- Log lanjutan pada daftar per_page=100 berisi 404 geotag nyata, berbeda dari timeout yang diperbaiki pada tahap 11. Referensi di database bukan bukti objek masih ada. Detail kini memeriksa keberadaan geotag pada disk aktif dan mengirim metadata true/false/null; kegagalan storage atau fallback eksternal tetap unknown, tanpa menghapus referensi/riwayat.
- Daftar memeriksa enam slot foto publik BMN melalui satu pemanggilan inventaris prefix bmn-photos per respons, bukan satu HEAD untuk setiap kartu. Resource hanya menyertakan flag boolean untuk path yang diperiksa pada aset yang sudah diotorisasi; tidak membocorkan daftar object key. Jika inventaris gagal, metadata tidak disertakan dan perilaku pemuatan semula tetap berlaku. Tidak menambah cache inventaris, kolom database, migrasi, dependency atau layanan.
- Pemilih foto melewati kandidat dengan flag false sebelum memasang image loader, lalu mencoba foto berikutnya atau placeholder yang ada. Ini menghentikan permintaan yang sudah diketahui akan 404, bukan menyembunyikan error jaringan. Foto hilang tidak dipulihkan otomatis dan kondisi berubah setelah pemeriksaan masih dapat menghasilkan error pemuatan.
- Detail tidak lagi menulis Tersedia/Terverifikasi hanya karena path terisi. Status tersedia, tombol lihat/unduh dan hapus foto menunggu gambar berhasil dimuat. Geotag yang diketahui hilang tidak dipasang sebagai hero/lightbox; slot hilang/gagal memakai kontrol unggah yang sudah ada dengan batas izin semula, tanpa tombol hapus. Jumlah referensi dilabeli Foto tercatat. Setelah unggah/penghapusan, cache GET dibersihkan serta query detail dan daftar dimuat ulang agar flag lama tidak menetap.
- Warna, bentuk kartu, struktur layout, stylesheet dan spacing dipertahankan; status memuat/gagal memakai token teks yang ada. Ponytail Review pada diff: Lean already. Ship. Peninjauan keamanan terfokus memastikan metadata hanya pada rute berotorisasi, tidak menambahkan token ke URL, tidak membuka bucket dan tidak memutasi referensi saat pemeriksaan gagal.
- Verifikasi sandbox: 67 tes backend, 360 assertion lolos. Mencakup geotag hilang/ada/hilang lagi tanpa penghapusan referensi, fallback eksternal dan storage gagal; daftar 100 aset memanggil inventaris tepat sekali tanpa exists per kartu, serta gagal inventaris tidak mengklaim semua foto hilang. Empat fixture frontend lolos, termasuk placeholder tanpa image loader untuk flag false, fallback foto, status decode, kontrol unggah/hapus dan regresi Chromium viewport/auth/blob/PDF. Chromium sempat crash saat newPage pada percobaan awal; pengulangan perintah yang sama berhasil. TypeScript frontend 0 diagnostik; ESLint source frontend yang berubah 0 warning/error. Mobile tidak berubah dan tes mobile tidak diulang; bukan validasi build Next.js penuh, E2E akun nyata atau perangkat fisik.
- Basis 570dc782; langsung checkpoint dan persiapan draft PR branch codex/portal-security-pentest ke production-server. Branch juga membawa checkpoint portal mobile yang belum dirilis. Belum merge/deploy kode aplikasi; operasi RustFS dan sinkronisasi BMN tahap 10 tetap terpisah. Muat ulang halaman lokal untuk mengambil metadata yang baru.
- Graph kode tahap 12 diperbarui setelah source/tes final: 15.885 node, 30.038 edge dan 1.055 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 186 Pembedaan Status Foto pada Daftar BMN

- Placeholder daftar kini membedakan Belum ada foto (tanpa kandidat/referensi foto yang tersedia), Berkas foto tidak ditemukan (storage menyatakan berkas yang tercatat tidak ada), dan Foto tidak dapat dimuat (kandidat foto masih ada tetapi percobaan pemuatannya gagal). Tidak menyamakan berkas hilang dengan bukti pengguna belum pernah mengunggah.
- Status gagal diperhitungkan terhadap kandidat pada data aset saat ini, sehingga riwayat kegagalan sebelumnya tidak memberi label error pada aset yang referensi fotonya sudah kosong. Pemilihan foto berikutnya, pemuatan lazy dan penghindaran request untuk path yang diketahui hilang tetap berlaku. Tidak mengubah warna, bentuk kartu, spacing, stylesheet, API, database atau izin.
- Fixture bmn-asset-grid.cjs di sandbox jaringan none lolos, mencakup tiga label, perubahan referensi setelah gagal, kandidat berikutnya serta tidak memasang image loader untuk berkas hilang. ESLint terfokus 0 warning/error. Tidak menjalankan ulang backend/mobile/full build atau mengklaim validasi browser/piksel baru untuk perubahan teks ini. Basis 2bd4991b, checkpoint diteruskan ke draft PR #606; belum merge/deploy.

- Graph kode tahap 13 diperbarui: 15.888 node, 30.041 edge dan 1.041 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 187 Isolasi Sesi dan Respons Async Portal Mobile

- Navigator utama memakai key berdasarkan ID akun dan pegawai yang terhubung. Pergantian identitas melepaskan seluruh tampilan beserta state aset, cuti, SPT, dashboard, notifikasi dan modal akun sebelumnya. Pembaruan profil/token/akses dengan identitas yang sama mempertahankan instance navigasi dan tab. Form keamanan wajib juga di-key menurut akun. Ini menangani data lama setelah identitas /me berubah; tidak mengklaim cookie browser menjadi sesi akun terpisah per tab.
- Lima pemuat personal memakai penanda request terpisah agar respons sukses/gagal yang lebih lama tidak menimpa hasil baru. Perubahan eligibility saldo menginvalidasi hasil saldo lama. Dashboard ringkas dan refresh notifikasi memakai batas yang sama; callback yang ditahan setelah unmount tidak memulai request baru, dan aksi baca notifikasi yang selesai setelah unmount tidak melanjutkan navigasi. Fallback kegagalan yang sudah ada dan pemisahan aset/pinjaman dipertahankan.
- Pratinjau SPT dipindah ke usePortalAssignmentPreview yang konkret, mengikuti pola hook aksi cuti. Penutupan, pemilihan surat lain dan unmount menginvalidasi detail tertunda; kegagalan detail mempertahankan ringkasan surat terpilih. Modal, data, urutan render dan handler cetak yang ada tetap. Tidak menambah framework async, store, dependency atau aturan otorisasi baru.
- PortalAuthSecurityTest diperbarui ke Authorization header untuk pengujian dua mode kedaluwarsa dan penonaktifan akun. Request dengan bearer hanya pada query URL tetap wajib 401. Seluruh 39 tes auth/upload kini lolos dengan 1.048 assertion; tidak membuka kembali autentikasi melalui URL dan tidak mengubah source endpoint produksi.
- Regresi mobile final: 25 tes dalam lima suite lolos melalui batch sandbox terpisah (21 tes pemuat/dashboard/notifikasi/pratinjau dan 4 tes navigasi). Mencakup respons terbalik sukses/gagal, saldo menjadi ineligible, penutupan/ganti pilihan SPT, unmount, pergantian akun/pegawai dan persistensi saat profil biasa diperbarui. Tes navigasi mengisolasi komponen native stack/form anak dan memakai siklus hidup React asli; bukan validasi navigator native atau E2E antartab browser. Batch awal mencapai timeout 90 detik; pemecahan batch dan isolasi dependensi navigasi menghasilkan run terfokus yang selesai. Tes SPT diulang setelah cleanup akhir dan lolos 4/4.
- TypeScript mobile tanpa emit 0 diagnostik. ESLint terfokus pada enam berkas source mobile yang disentuh 0 warning/error dengan resolver Node di konfigurasi sementara sandbox; aturan import/no-unresolved dinonaktifkan pada run ini karena alias diperiksa terpisah oleh TypeScript. Resolver TypeScript Expo penuh terhalang native binding unrs-resolver Linux yang tidak tersedia pada dependency host Windows; tidak memasang dependency atau menyatakan lint penuh berhasil. Batas sandbox tetap mengikuti tahap 7: image lokal, network/IPC none, env allowlist, root/source/toolchain read-only, user non-root serta batas CPU/RAM/PID/file/disk/waktu. File konfigurasi sementara hanya di scratch dan dibuang bersama container.
- Perbandingan AST memastikan seluruh atribut style/className pada PortalDashboardScreen, PortalNotifications dan RootNavigation identik terhadap basis 330d6d75. portalStyles, tema/token, header, bottom nav, warna, bentuk kartu dan spacing tidak diubah. Tiga style tidak terpakai dari review belum dihapus pada tahap ini. Build penuh, browser/piksel/perangkat fisik tidak dijalankan.
- Basis 330d6d75. Pengguna menyetujui checkpoint Bagian 187 untuk commit lokal. Draft PR #606 belum memuat tahap ini; belum push/merge/deploy atau mengubah database/storage nyata.

- Graph kode tahap 14 diperbarui setelah source/tes final: 15.898 node, 30.058 edge dan 1.047 komunitas, AST tanpa LLM.

- Checkpoint disetujui pengguna: isolasi akun/pegawai, penolakan respons async lama, pratinjau SPT dan kontrak tes header. Hasil verifikasi 25 tes mobile serta 39 tes backend tetap berlaku; source tidak berubah setelah run final. Batas lint penuh Expo/Linux tetap dicatat. Pengecualian detector overused-font=inter dipersistenkan hanya untuk mobile/src/features/dashboard/PortalDashboardScreen.tsx di .impeccable/config.json, karena font yang sudah ada dipertahankan sesuai lingkup desain; tidak mematikan aturan atau pemeriksaan file lainnya.


## Pembaruan Sesi 19 November 2026 — Bagian 188 Review Lanjutan Portal Mobile: Berkas, Notifikasi dan Foto

- Review terfokus dengan ponytail-review, security-audit (guidance) dan security-review pada basis 8aa6ad31. Cakupan: unduh/buka/bagikan/cetak, setup 2FA, refresh/aksi notifikasi serta pemilih foto aset portal. Temuan isolasi state/pratinjau SPT dari Bagian 187 tidak dilaporkan ulang. Ini bukan audit seluruh codebase, pengujian akun nyata atau pemeriksaan deployment; source aplikasi dan desain tidak diubah.
- P2, risiko privasi klien: mobile/src/lib/files/download.ts:120-155 membandingkan generasi sesi hanya pada kegagalan 401, lalu tetap mengembalikan unduhan sukses dari sesi lama. mobile/src/components/PratinjauSuratTugasModal.tsx:487-503 meneruskan hasil ke openFile tanpa pemeriksaan sesi/lifecycle. Harness menjalankan helper unduh asli dan handler cetak yang diekstrak dari AST: request dummy A sudah dimulai, generasi sesi diganti ke B, respons 200 diselesaikan, dan panggilan openFile untuk URI A tetap tercatat pada generasi B. Ini membuktikan kelanjutan aksi global klien; tidak membuktikan bypass otorisasi backend, pencurian bearer atau bahwa aplikasi OS nyata menampilkan dokumen kepada B. Syaratnya unduhan sah dari sesi sebelumnya masih tertunda saat sesi berubah. Perbaikan minimum yang disarankan: ikat hasil unduhan dan aksi open/share ke sesi/instance yang memulainya, serta bersihkan hasil yang sudah usang. Pembatalan SDK/dialog pada perangkat fisik masih memerlukan validasi.
- P2, perilaku notifikasi: mobile/src/features/dashboard/PortalNotifications.tsx:18-47 memakai versi untuk sesama refresh, tetapi markRead tidak menginvalidasi refresh yang mendahuluinya. Dengan hook React asli, snapshot GET ditunda; markRead sukses mengubah unread 1 menjadi 0 dan mengisi read_at; snapshot lama lalu mengembalikan unread 1 dan read_at null. Backend tidak dibuktikan membatalkan status baca; ini pembalikan state klien. Saran: invalidasi snapshot yang mendahului aksi baca dan muat ulang hitungan secara terurut setelah aksi sukses.
- P2, perilaku foto BMN: mobile/src/features/dashboard/PortalAssetsView.tsx:225-226,400-401 menyimpan kegagalan berdasarkan ID aset + mode tampilan. Render komponen asli membuktikan bahwa foto versi v=1 yang sudah gagal membuat URL baru v=2 pada aset yang sama tidak memasang BmnPhotoImage dan tetap diberi label Belum ada foto. getPrimaryAssetPhoto juga selalu memilih kandidat pertama tanpa menerima daftar URL gagal. Saran: catat kegagalan per URL/versi, coba kandidat berikutnya dan bedakan kegagalan muat dari foto kosong; desain kartu tetap dapat dipertahankan.
- Ponytail: mobile/src/features/dashboard/portalStyles.ts:944-961 masih memiliki tiga style tanpa pemakai (ajukanCutiQuickBtn, ajukanCutiQuickText, leaveAlasanText). Ini tindak lanjut lama, bukan tiga temuan baru. delete: hapus definisi tersebut tanpa pengganti; net: -18 lines possible. Tidak diterapkan pada review ini. Pengecualian font Inter yang sudah dipersistenkan tetap; tidak merombak warna, bentuk kartu atau spacing.
- Validasi: empat suite yang sudah ada (download, share, documentHtml, PortalNotifications) lolos 20/20 tes, exit 0, 41,192 detik. Tiga reproduksi tambahan di memori juga lolos assertion untuk hasil bermasalah di atas. Kelulusan tes lama tidak menutup ketiga skenario baru; tes regresi untuk perbaikan nantinya perlu memuat kondisi tersebut. Seluruh eksekusi berada di sandbox dummy tahap 7: network/IPC none, env allowlist, root/source/toolchain read-only, user non-root, scratch tmpfs dan batas resource/waktu. Tidak membuat berkas pribadi, membuka dialog OS atau menghubungi API/storage nyata. Tidak menjalankan ulang backend, seluruh suite mobile, build, browser E2E atau perangkat fisik.
- Sesuai permintaan pengguna, hasil review dan progres disimpan sebagai commit lokal dengan basis 8aa6ad31. Commit tahap ini hanya dokumentasi; source, tes, dependency, konfigurasi dan graph kode tidak berubah. Belum push/merge/deploy. Urutan tindak lanjut: hentikan unduhan/aksi berkas dari sesi usang, sinkronkan refresh dengan markRead, lalu perbaiki pemulihan foto dan bersihkan style mati.


## Pembaruan Sesi 19 November 2026 — Bagian 189 Perbaikan Berkas Lintas Sesi, Notifikasi dan Foto Portal Mobile

- Menangani tiga temuan review Bagian 188 pada basis 4f3605a4. Desain, warna, bentuk kartu dan spacing dipertahankan. Tidak menghapus tiga style mati yang berada di luar tahap ini; tidak menambah dependency atau mengubah backend, database, storage nyata maupun konfigurasi produksi.
- Unduhan menangkap generasi sesi sebelum request, memeriksanya lagi setelah pengambilan token/persiapan direktori dan respons sukses pada native, serta sebelum membuat blob pada web. Hasil usang ditolak tanpa mengakhiri sesi baru. DownloadedFile membawa sessionVersion; lima konsumen unduhan SPT/BMN meneruskannya ke openFile/shareFile. Setiap unduhan memakai subdirektori dengan timestamp + counter dan nama berkas semula, sehingga request dengan nama yang sama tidak menimpa hasil lain.
- Guard sesi pada helper buka/bagikan bersifat sinkron tepat sebelum aksi global, dan diperiksa setelah await pemilihan viewer, penyalinan berkas serta pemeriksaan ketersediaan berbagi. Blob/file lama diupayakan dibersihkan, termasuk salinan share; nama salinan memakai counter agar cleanup lama tidak mengenai request lain. Fallback viewer tetap terikat generasi asal. Pembukaan scan cuti serta dua ekspor PDF form SPT juga menangkap generasi sebelum await. Helper cetak dokumen memeriksa generasi sesudah pembuatan PDF dan sebelum share native / print iframe web. Tidak mengklaim pembatalan request SDK yang sudah berjalan, penghapusan file yang ditolak OS, atau pencabutan dialog/ekspor yang sudah diterima OS sebelum sesi berubah.
- Aksi markRead tetap memeriksa mounted state dan mencegah POST ganda per item. Setelah POST sukses, status baca lokal dipasang dan refresh baru dimulai, sehingga snapshot GET yang mendahului aksi menjadi usang. Hitungan memakai respons GET terbaru, bukan hitungan dari POST yang bisa tiba terbalik. Navigasi setelah POST sukses tidak menunggu GET tambahan; kegagalan GET tetap memakai penanganan error/retry yang ada. Regresi membuktikan snapshot lama tidak mengembalikan unread/read_at sebelumnya.
- Kegagalan foto disimpan menurut URL hasil resolusi, bukan ID aset/mode grid-list. Pemilih foto menerima URL gagal dan mencoba kandidat berikutnya; URL dengan versi baru otomatis dapat dicoba. Image diberi React key berdasarkan URL agar siklus pemuat tidak menggunakan instance foto sebelumnya. Grid membedakan Foto tidak dapat dimuat dari Belum ada foto. Prioritas foto, markup/layout, warna dan style tetap.
- Validasi final: 43/43 tes dalam enam suite mobile lolos. Batch file: 27 tes (download/share/documentHtml); notifikasi + foto: 8 tes; detail SPT: 8 tes. Tes mencakup respons native 200/401 dari sesi lama tanpa logout sesi baru, respons web usang sebelum blob, tujuan unduh bersamaan yang berbeda, penolakan viewer/share setelah await, cleanup salinan/blob, PDF/cetak web usang, snapshot notifikasi, fallback foto grid/list, retry URL baru, label foto kosong dan penerusan metadata sesi pada aksi detail SPT. Satu tes konfirmasi status SPT sempat melewati batas 5 detik; suite terpisah lolos 8/8 dengan --testTimeout=15000 dan batas container tetap 90 detik. Tidak mengganti assertion atau source logika status SPT untuk melewatkan kegagalan itu.
- TypeScript mobile tanpa emit 0 diagnostik. ESLint portabel terfokus pada tujuh source inti 0 warning/error, dengan override resolver Node/no-unresolved seperti tahap 14; bukan klaim lint Expo penuh karena binding native Linux dependency host masih tidak tersedia. Perbandingan AST setelah normalisasi newline memastikan semua atribut style/className pada sembilan UI yang diedit identik terhadap basis. portalStyles, ThemeContext/token, header dan bottom navigation tidak diubah. Semua runtime memakai sandbox dummy tahap 7; tidak menjalankan E2E/perangkat fisik, build penuh, atau tes backend yang sourcenya tidak berubah.
- Pengguna meminta langsung update progres dan commit. Perubahan disimpan sebagai checkpoint lokal di codex/portal-security-pentest; belum push/merge/deploy. Rincian reproduksi: docs/mobile-portal-refactor.md.

- Graph kode tahap 15 diperbarui setelah source/tes final: 15.909 node, 30.098 edge dan 1.052 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 190 Audit Keamanan & Ponytail Review Portal Mobile

- Review terfokus portal mobile menggunakan `security-audit` (mode guidance) dan `ponytail-review` pada basis `e6fc85dd`. Desain UI yang disetujui (warna, bentuk kartu, radius, padding/margin, spacing, font, header, bottom nav, dan animasi) dipertahankan; tidak menambah dependency atau mengubah backend, database, storage nyata, maupun konfigurasi produksi.
- **Perbaikan Security Audit:**
  - `AuthProvider.tsx` & `authApi.ts`: `logout()` mengakhiri sesi lokal (`endSession()`), menaikkan `sessionVersion`/`sessionEpoch`, memutus Reverb, dan menghapus token sebelum menunggu request `POST /logout`, sambil meneruskan token sebelumnya lewat header `Authorization` eksplisit agar proses logout tidak membuka jeda akses sesi/file lama.
  - `TwoFactorSetup.tsx`: membersihkan state `secret` TOTP segera setelah `POST /me/2fa/confirm` berhasil.
  - Penghapusan PII pegawai nyata & fallback dokumen fiktif pada bundle/pratinjau klien: `FormulirCutiPrintModal.tsx` (hapus fallback nama/NIP/jabatan pribadi, angka kuota `12`, serta `CUTI/.../001`), `PratinjauSuratTugasModal.tsx` (`formatNIP(null)` -> `"-"`, hapus fallback array dua pegawai, nomor/lokasi/tanggal fiktif, dan pakai `data.id` sebagai fallback nama berkas unduhan), `PortalHomeTab.tsx` & `PortalTasksTab.tsx` (fallback nomor `"-"`, bukan `ST.042/...`), serta `DashboardScreen.tsx` (fallback `'Pengguna BKSDA'` / `'—'`).
  - `portalAssetHelpers.ts`: `resolveMobilePhotoUrl` memproses path relatif API terlebih dahulu, membatasi penulisan ulang ke `lh3.googleusercontent.com` hanya untuk host `https://drive.google.com` dan `docs.google.com`, menolak userinfo (`user:pass@`), serta menolak skema `http:` di luar `__DEV__`.
  - `usePortalLeaveActions.ts`, `PortalLeaveModals.tsx`, & `PortalNotifications.tsx`: menambahkan `mounted` ref, `cancelLock` untuk mencegah pembatalan ganda, `invalidateScans`, `encodeURIComponent` pada ID path (`/me/leave-requests/{id}/...` & `/portal/notifications/{id}/read`), pembersihan `localUri` beserta supresi alert sesi usang saat membuka PDF native, serta guard prefix `blob:` + `rel="noopener"` pada unduhan web.
- **Perbaikan Ponytail Review & Dead Code:**
  - Menghapus 9 berkas yatim (0 referensi di luar test internal): `mobile/src/features/dashboard/components/` (`AlertCard.tsx`, `MetricCard.tsx`, `ProfileSummary.tsx`, `QuickActions.tsx` beserta 4 berkas `__tests__`) dan `mobile/src/components/ui/FloatingNav.tsx` (-1.175 baris).
  - Menghapus 3 style tidak terpakai pada `portalStyles.ts` (`ajukanCutiQuickBtn`, `ajukanCutiQuickText`, `leaveAlasanText`, -18 baris).
  - Menyederhanakan duplikasi dan alias/fragment berlebih pada `PortalAssetsView.tsx` (`matchesSearch`), `PortalDashboardScreen.tsx`, `PortalHomeTab.tsx`, `PortalLeaveCardActions.tsx`, `FormulirCutiPrintModal.tsx`, dan `PratinjauSuratTugasModal.tsx` (total diff tracked `mobile/src`: 185 insertions, 1.307 deletions pada 28 berkas, ditambah `portalSecurityHardening.test.tsx` 110 baris).
- **Verifikasi Sandbox & Bukti Statis:**
  - Semua eksekusi target berjalan sekuensial di Docker sandbox lokal `bksda-security-sandbox:browser` (`--network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges`, env allowlist, tmpfs `/scratch`, limit CPU/RAM/PID/fd/file, timeout 90 detik) dengan data/fixture dummy:
    - **Jest: 12 suite, 73/73 tes lolos, exit 0** (Batch auth: 4 suite / 23 tes; Batch files/nav: 4 suite / 31 tes; `portalSecurityHardening.test.tsx`: 1 suite / 3 tes; `usePortalLeaveActions.test.tsx` + `PortalNotifications.test.tsx`: 2 suite / 13 tes; `PortalAssetsView.photos.test.tsx`: 1 suite / 3 tes).
    - **TypeScript (`tsc -p /source/tsconfig.json --noEmit`)**: exit 0 (**0 diagnostik**).
    - **ESLint portabel (`--max-warnings=0`)** pada seluruh 16 berkas source mobile yang diubah: exit 0 (**0 warning/error**; memakai override resolver Node/no-unresolved karena binding native Linux host tidak tersedia).
  - Pemeriksaan AST `style`/`className` pada 11 berkas TSX UI yang disentuh (CRLF dinormalisasi): **11/11 identik** terhadap `e6fc85dd`. Diff `portalStyles.ts` hanya menghapus 3 style mati; 0 import rusak di `mobile/src` dan `frontend/tests`.
  - **Batas cakupan:** Belum menjalankan build aplikasi penuh, Playwright E2E live, pemeriksaan piksel visual, pengujian perangkat fisik, atau tes backend (source backend tidak diubah).
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.890 node, 30.067 edge, 1.043 komunitas** (AST tanpa LLM). Perubahan disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy. Detail reproduksi: [docs/mobile-portal-refactor.md](docs/mobile-portal-refactor.md).


## Pembaruan Sesi 19 November 2026 — Bagian 191 Penyelarasan Desain Portal, Bottom Nav & Hardening Modul Kepegawaian Mobile

- **Konteks & Pendekatan:** Menyelaraskan modul Kepegawaian mobile (`mobile/src/features/kepegawaian/*`, `mobile/src/navigation/KepegawaianTabs.tsx`) dengan gaya visual `PortalDashboardScreen` pada basis `ed4d25aa` via `/grill-me` dan `/ponytail` (`KepegawaianShell.tsx` sebagai wrapper bersama; 8 berkas diubah `+1.485/-1.903` baris, net `-418` baris + 2 berkas baru; tidak mengubah backend, database, atau konfigurasi produksi).
- **UI & Navigasi:** Header biru Kepegawaian `#1e40af` + logo `kemenhutlogo.png`, body melengkung *soft blue* (`#eff6ff` terang / `#0b1322` gelap sesuai `DESIGN_SYSTEM_COLORS.md`), tombol kembali ke Portal + toggle tema (serta `arrow-back` pada form/detail), bottom nav floating 5 slot di `KepegawaianTabs.tsx` (`Beranda` | `Pegawai` | `(+)` modal Aksi Cepat -> `BuatSuratTugas` & `TambahPegawai` | `Tugas` dengan switcher `Inbox` & `Riwayat/Sampah` | `Cuti`) yang otomatis tersembunyi di rute form, konversi tema terang/gelap penuh termasuk `InboxSuratCutiScreen.tsx`, serta penghapusan `<FabMenu />` dan banner `#020617`.
- **Akses & Kejujuran Data:** Menambahkan guard `hasModule('kepegawaian')` di `KepegawaianTabs.tsx` (redirect ke `Dashboard` bila tidak berwenang), menghapus statistik/aktivitas fiktif Dashboard, modal tambah pegawai palsu, error handling sukses palsu di `TambahPegawaiScreen`/`KepegawaianScreen`, `masterEmployeeList`, serta fallback PII HTML ST (`formatNipIndo(null)` -> `"-"`). Fitur khusus web (`Uang Makan`, `Surat Masuk`, `Setting`) dilewati (YAGNI `/ponytail`).
- **Verifikasi (`bksda-security-sandbox:browser`, network/IPC none, read-only):**
  - `tsc -p /source/tsconfig.json --noEmit`: **0 diagnostik**.
  - ESLint portabel `--max-warnings=0` pada 10 berkas tersentuh/baru: **0 warning / 0 error** (menonaktifkan 6 aturan resolver native `import/*` di kontainer Linux).
  - Jest 7 suite: **6 suite lulus** (`KepegawaianTabs.test.tsx` 3/3, `AppTabs.test.tsx`, `index.test.tsx`, `permissions.test.tsx`, `portalResponsive.test.ts`, `App.test.tsx`) dan **1 gagal pre-eksisting** pada `DashboardScreen.test.tsx:122` (`'Profile'` vs `'Dashboard', { portalTab: 'profile' }`, file test tidak diubah).
  - Grep `FabMenu|Anugrah|Carica|Opname Fisik ATK|masterEmployeeList` pada `mobile/src/features/kepegawaian`: **0 temuan**.
  - **Batas cakupan:** Belum menjalankan build aplikasi penuh, Playwright E2E live, pemeriksaan piksel visual, pengujian perangkat fisik, atau tes backend.
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.913 node, 30.119 edge, 1.044 komunitas** (AST tanpa LLM). Perubahan disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.


## Pembaruan Sesi 20 November 2026 — Bagian 192 Redesign Card Daftar Pegawai, Indikator Kategori & Filter Kepegawaian Mobile

- **Konteks & Pendekatan:** Mengubah tata letak daftar pegawai pada `mobile/src/features/kepegawaian/KepegawaianScreen.tsx` dan menambahkan test terfokus di `mobile/src/features/kepegawaian/__tests__/KepegawaianScreen.test.tsx` pada basis `32e73e7e` via `/grill-me` dan `/ponytail` (tidak mengubah backend, database, atau konfigurasi produksi).
- **UI & Penempatan:**
  - Mengganti tabel 3 kolom menjadi *card stack* bergaya kartu Portal: nama lengkap memanjang di baris atas kiri, badge kategori **PNS** / **PPPK** / **MMP** di pojok kanan atas (`resolveEmployeeCategory`), angka NIP `tabular-nums` tanpa label `"NIP"` di atasnya, pemisah tipis, serta penempatan bertingkat di footer kiri (`workUnit` seksi/satker di atas dan `resorUnit` turun tepat di bawahnya).
  - Menghapus ikon `search-outline` yang membingungkan pada baris; tap area kartu/penempatan membuka `EmployeeDetailModal` (terkunci di tab `Terhapus`), `Detail >` untuk non-SuperAdmin, serta tombol `36x36dp` sibling untuk `Akses` & `Hapus` pada `isSuperAdmin`.
- **Filter & Server Parity:**
  - Chip filter horizontal: **`Semua Pegawai`**, **`PNS`**, **`PPPK`**, **`MMP`**, **`Purna Tugas`**, dan **`Terhapus`** (hanya tampil bila `canViewTrashed` memenuhi syarat admin Kepegawaian), dengan jumlah `meta.counts`, query server `/kepegawaian/employees` (`page`, `per_page`, `status`, `jenis_pegawai`, debounced `search`) + fallback lokal jika `meta.last_page` absen, `requestSeqRef` anti race-condition, serta aksi `Pulihkan` (`POST .../restore`) & `Hapus Permanen` (`DELETE .../force` khusus `isSuperAdmin`) di tab `Terhapus`.
  - Filter wilayah terpisah dan ekstraksi modul helper terpisah dilewati sesuai aturan `/ponytail`.
- **Verifikasi (`mobile/`):**
  - `npx tsc --noEmit`: exit `0`.
  - `npx eslint src/features/kepegawaian/KepegawaianScreen.tsx src/features/kepegawaian/__tests__/KepegawaianScreen.test.tsx --max-warnings=0`: exit `0` (`0` warning/error).
  - `npx jest src/features/kepegawaian/__tests__/KepegawaianScreen.test.tsx src/navigation/__tests__/KepegawaianTabs.test.tsx --no-cache`: **2 suite / 5 tes lulus**.
  - **Batas cakupan:** Belum menjalankan build aplikasi penuh, Playwright E2E live, pemeriksaan piksel visual, atau pengujian perangkat fisik.
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.923 node, 30.137 edge, 1.035 komunitas** (AST tanpa LLM). Perubahan disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.


## Pembaruan Sesi 20 November 2026 — Bagian 193 Redesign Detail Pegawai Mobile & Fix Focus `aria-hidden` Navigasi Web

- **Konteks & Pendekatan:** Menutup warning aksesibilitas web `Blocked aria-hidden on an element because its descendant retained focus` secara terpusat di `mobile/App.tsx` (`mobile/src/__tests__/App.test.tsx`) dan meredesain `mobile/src/features/kepegawaian/EmployeeDetailModal.tsx` (`mobile/src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx`) pada basis `cc6b4f36` via `/grill-me` dan `/ponytail` (tidak mengubah backend, database, atau konfigurasi produksi).
- **Navigasi Web (`App.tsx`):** Memasang listener `__unsafe_action__` lewat `useNavigationContainerRef()` pada `Platform.OS === 'web'` untuk me-`blur()` `document.activeElement` (kecuali `noop`, `SET_PARAMS`, atau `document.body`) sebelum React Navigation mengubah state dan menetapkan `aria-hidden="true"` pada layar yang ditinggalkan.
- **Detail Pegawai (`EmployeeDetailModal.tsx`):**
  - Membungkus modal dalam `KepegawaianShell` (`title="Detail Pegawai"`) dengan Profile Cockpit ala web (foto via `resolveMobilePhotoUrl`/inisial, dot status, badge `PNS`/`PPPK (P3K)`/`MMP` & status, NIP terformat, daftar info termasuk seksi & resor bertingkat, serta bar aksi `Edit Data`, `Kelola Akses`, `Reset Password` sesuai izin role).
  - Mengganti dummy ST/masa kerja/kuota cuti (`ST.12/K.18`, `2 Tahun 0 Bulan`, `12 Hari`) dengan pemanggilan API nyata (`/employees/{id}`, `/assignment-letters`, `/leaves?year=...`) berbatas `canViewSensitive` & `!isMmp`, memindahkan default tab ke **Biodata Lengkap**, menampilkan `temporary_password` saat reset password & error server jujur saat Edit, serta menarik helper kategori/penempatan bersama ke `KepegawaianShell.tsx` (`KepegawaianScreen.tsx`). Tab `Uang Makan`/`Riwayat Perubahan`, `Status & Pensiun`, serta upload foto mobile dilewati (`/ponytail`).
- **Verifikasi (`mobile/`):**
  - `npx tsc --noEmit`: exit `0`.
  - `npx eslint` (`--max-warnings=0` pada 7 berkas tersentuh/baru): exit `0` (`0` warning/error).
  - `npx jest` (`App.test.tsx`, `KepegawaianScreen.test.tsx`, `EmployeeDetailModal.test.tsx`, `KepegawaianTabs.test.tsx` `--no-cache`): **4 suite / 10 tes lulus**.
  - **Batas cakupan:** Belum menjalankan build aplikasi penuh, Playwright E2E live, pemeriksaan piksel visual, atau pengujian perangkat fisik.
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.939 node, 30.187 edge, 1.046 komunitas** (AST tanpa LLM). Perubahan disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 194 Penugasan Detail Pegawai Bergaya Portal, Parity Sumber Dana & Pengajuan, Dark Mode Halus, serta Pickers Edit Pegawai

- **Konteks & Pendekatan:** Melanjutkan penyempurnaan modul Kepegawaian & Portal Mobile/Web/Backend pada basis `de538138` (`codex/portal-security-pentest`) via `/ponytail`: melengkapi form edit pegawainya, menyelaraskan tab Penugasan Detail Pegawai dengan gaya Tugas Portal Mobile berwarna biru Kepegawaian, menyamakan label sumber dana (`dipa`, `folu_nc23`) serta visibilitas status `pending` (`PENGAJUAN`) di Portal Pegawai, dan menghaluskan tonalitas dark surface serta ketebalan font Kepegawaian.
- **Edit Pegawai & Pickers (`EmployeeDetailModal.tsx`):** Menambahkan toggle kategori **`PNS` / `PPPK` / `MMP`** beserta penyesuaian input NIP/NIPPPK/Username dan built-in searchable scrollable pickers (`Pangkat / Golongan`, `Unit Kerja / Seksi`, `Sub Bagian / Resor` dari `/kepegawaian/locations`) tanpa nested `<Modal>`.
- **Penugasan Detail Pegawai & Konsistensi Portal:**
  - `EmployeeDetailModal.tsx` (tab **Penugasan**), `PortalTasksTab.tsx`, & `PortalHomeTab.tsx` berbagi `isCompletedSt`, `isRunningSt`, `isPendingSt`, `getPortalStStatusMeta()`, `extractSuratTugasDalamRangka()`, dan `formatSumberDanaLabel()` dari `portalHelpers.ts`.
  - Kartu Penugasan di Detail Pegawai kini memakai filter segmen `Semua | Pengajuan | Berjalan | Selesai` dengan tombol aktif biru Kepegawaian, badge status & titik indikator, metadata tanggal/lokasi/sumber dana, footer `Lihat Surat ›` yang memanggil `/surat-tugas/{id}` untuk membuka `PratinjauSuratTugasModal`.
- **Sumber Dana Nama Panjang & Status Pengajuan di Portal (`Backend`, `Web`, `Mobile`):**
  - Memusatkan `AssignmentLetter::loadExpenseNamesByCode()`, `resolveSumberDanaLabel()`, `attachSumberDanaLabels()`, dan `AssignmentLetter::PORTAL_VISIBLE_STATUSES` (`approved`, `completed`, `published`, `diterbitkan`, `pending`) pada `AssignmentLetter.php`, lalu memakainya di `AssignmentLetterController.php` (`myLetters`, `myShow`, `myDownload`, `show`) serta `EmployeeController.php` (`assignmentLetters`). Status `draft` & `rejected` tetap ditolak (`403`) dan internal `keterangan` tetap disembunyikan bagi peserta non-admin/non-pembuat.
  - Melengkapi fallback nama panjang sumber dana (`dipa` -> `DIPA Balai KSDA Kalimantan Timur (693614)`, `folu_nc23` -> `Dana Hibah FOLU Net Sink 2030 (NC 2&3)`, dll.) pada `portalHelpers.ts`, `InboxSuratTugasScreen.tsx`, dan `frontend/src/lib/letter-utils.ts`, serta menampilkan label **`PENGAJUAN`** di Portal Mobile (`PortalTasksTab.tsx`, `PortalHomeTab.tsx`) dan Portal Web (`SuratTugasTab.tsx`).
- **Dark Surface & Font Lebih Lembut:** Memperbarui `KEPEGAWAIAN_SURFACES.dark` di `KepegawaianShell.tsx` agar selembut `PORTAL_SURFACES.dark` (`#11161d`, `#1b222c`, `#252f3d`, border `#3a4759`), mengganti background `#092318` di `EmployeeAccessModal.tsx` ke `colors.cardBg`, serta menurunkan bobot font `800`/`900` ke `500`/`600`/`700` di `EmployeeDetailModal.tsx` (termasuk judul `Identitas & Data Lengkap` dan `Kuota & Riwayat Cuti`), `KepegawaianScreen.tsx`, dan `KepegawaianDashboardScreen.tsx`.
- **Verifikasi:**
  - **Mobile (`mobile/`):** `npx tsc --noEmit` exit `0`; `npx eslint --max-warnings=0` pada 12 berkas tersentuh/uji exit `0`; `npx jest` (`EmployeeDetailModal.test.tsx`, `KepegawaianScreen.test.tsx`, `KepegawaianTabs.test.tsx`, `PortalTasksTab.test.tsx`, `usePortalData.test.tsx`, `usePortalAssignmentPreview.test.tsx` `--no-cache`) — **6 suite / 22 tes lulus** (bermock).
  - **Frontend (`frontend/`):** `npx tsc --noEmit` & `npx eslint src/lib/letter-utils.ts src/app/portal/_components/SuratTugasTab.tsx --max-warnings=0` exit `0`.
  - **Backend (`backend/`):** `php -l` (3 berkas PHP) bersih; `php artisan test` 5 suite (`StKepegawaianSecurityClosureTest`, `StActorAcceptanceTest`, `PortalPersonalSecurityTest`, `SuratTugasMobileListApiTest`, `SuratTugasPublicationRegressionTest`) — **123/123 tes lulus (2.125 asersi)**. *(Catatan: pada run sebelumnya `PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference` baris 380 sempat gagal di modul Cuti yang tidak diubah dan tidak ikut di run ulang terakhir `123/123`.)*
  - **Batas cakupan:** Belum menjalankan build aplikasi penuh, Playwright E2E live, inspeksi piksel visual, atau pengujian perangkat fisik.
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.959 node, 30.253 edge, 1.042 komunitas**. Disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 195 Penghalusan Transisi & Scroll Filter Penugasan Detail Pegawai Mobile

- **Konteks & Pendekatan:** Menghilangkan lonjakan scroll mendadak maupun ruang kosong berlebih ketika berpindah antar-filter Penugasan (`Semua` -> `Pengajuan`/`Berjalan`/`Selesai`) di [EmployeeDetailModal.tsx](mobile/src/features/kepegawaian/EmployeeDetailModal.tsx) ([EmployeeDetailModal.test.tsx](mobile/src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx)) pada basis `0dcfbd69`.
- **Mekanisme Transisi (`Opsi 1`):**
  - Menghapus `minHeight` permanen sehingga filter dengan 1 atau 0 kartu tidak meninggalkan ruang kosong lebar di bagian bawah layar (`detail-st-list-wrap` ber-`minHeight: 0` saat idle).
  - Saat pengguna sedang ter-scroll (`scrollOffsetRef > 0`) dan berpindah ke filter berdaftar lebih pendek, container sementara menahan tinggi alami sebelumnya (`stHoldMinHeight`) lalu `stScrollAnim` menjalankan `Animated.timing` **`460 ms`** (`Easing.inOut(Easing.cubic)`) yang menggerakkan `detailScrollRef.scrollTo({ y: nextY, animated: false })` tiap frame ke `targetMaxScroll`, bersamaan dengan fade + slide daftar **`340 ms`** (`opacity: 0.35 -> 1`, `translateY: 8 -> 0`, `Easing.out(Easing.cubic)`).
  - `clearStHold()` melepaskan `minHeight` ke `0` hanya setelah easing 460 ms selesai (`finished`) atau saat pengguna menyentuh scroll (`onScrollBeginDrag`), disertai timer pengaman (`650 ms`) & cleanup unmount agar bebas memory leak maupun open handle.
- **Verifikasi (`mobile/`):** `npx tsc --noEmit` exit `0`, `npx eslint src/features/kepegawaian/EmployeeDetailModal.tsx src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx --max-warnings=0` exit `0`, Jest (`EmployeeDetailModal.test.tsx`, `KepegawaianScreen.test.tsx`, `KepegawaianTabs.test.tsx` `--no-cache`) — **3 suite / 9 tes lulus** (bermock; transisi visual dikonfirmasi langsung oleh pengguna).
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.961 node, 30.255 edge, 1.037 komunitas**. Disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 196 Redesign Tab Cuti Detail Pegawai Mobile Bergaya Portal Pengajuan Cuti

- **Konteks & Pendekatan (`/grill-me` + `/ponytail`):** Menyamakan tampilan tab **Cuti** pada [EmployeeDetailModal.tsx](mobile/src/features/kepegawaian/EmployeeDetailModal.tsx) dengan tampilan **Riwayat Pengajuan Cuti** portal pegawai mobile memakai komponen Portal reusable dan palet biru Kepegawaian (`useKepegawaianTheme()`), berbasis `8ccd5942`.
- **Komponen & Hook Portal Reusable:**
  - [PortalLeaveView.tsx](mobile/src/features/dashboard/PortalLeaveView.tsx): Menambah props opsional `showHeader = true`, `showApplyButton = true` (merender badge `Tahun {cutiCurrentYear}` ber-`testID="cuti-hero-year-badge"` saat `false` tanpa tombol `Ajukan Cuti`), `renderListContainer`, `testID={`leave-year-filter-${p.year}`}`, serta fallback `rawHakN = leaveBalance?.hak_cuti_n ?? leaveBalance?.total_hak_cuti ?? null`.
  - [PortalLeaveCardActions.tsx](mobile/src/features/dashboard/PortalLeaveCardActions.tsx): Menambah prop opsional `allowCancel = true` (diset `false` di detail pegawai agar tombol `Batalkan` tidak tampil) dan `testID` pada tombol `Surat Izin (Fisik/TTE)`, `Formulir Scan`, `Batalkan`, dan `Cetak Formulir Cuti`.
  - [usePortalLeaveActions.ts](mobile/src/features/dashboard/usePortalLeaveActions.ts): Menambah opsi `scanBasePath` (`"/kepegawaian/leave-requests"` untuk admin Kepegawaian vs `"/me/leave-requests"` default), `invalidateScans`, serta callback refresh opsional (`fetchMyLeaveRequests?.()`, `fetchMyLeaveBalance?.()`).
- **Integrasi Detail Pegawai & Transisi Bersama:**
  - Merender `<PortalLeaveView showHeader={false} showApplyButton={false} />` dengan `portalStyles = createPortalStyles(r)`, mengikat `<PortalLeaveScanModal />` (`Surat Izin (Fisik/TTE)` & `Formulir Scan`) serta `<FormulirCutiPrintModal />` dengan `enrichedLeaveRequests` (biodata pegawai + kuota N-2/N-1/N-0), dan menghapus style lama Cuti yang tidak terpakai.
  - Menyatukan transisi **Opsi 1** (`beginListFilterTransition`, `handleListInnerLayout`, `renderAnimatedListWrap`) untuk tab **Penugasan** (`detail-st-list-wrap`) dan **Cuti** (`detail-cuti-list-wrap`) agar perpindahan filter tahun tetap halus tanpa ruang kosong permanen (`minHeight: 0` saat idle).
- **Verifikasi (`mobile/`):** `npx tsc --noEmit` exit `0`; `npx eslint src/features/dashboard/PortalLeaveView.tsx src/features/dashboard/PortalLeaveCardActions.tsx src/features/dashboard/usePortalLeaveActions.ts src/features/kepegawaian/EmployeeDetailModal.tsx src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx --max-warnings=0` exit `0`; Jest (`EmployeeDetailModal.test.tsx`, `KepegawaianScreen.test.tsx`, `KepegawaianTabs.test.tsx`, `usePortalLeaveActions.test.tsx`, `usePortalData.test.tsx`, `portalSecurityHardening.test.tsx` `--no-cache`) — **6 suite / 29 tes lulus** (bermock). Belum menjalankan build penuh, E2E browser, inspeksi piksel, atau perangkat fisik.
- **Graphify & Status Git:** Graph kode diperbarui (`graphify update .`): **15.966 node, 30.271 edge, 1.048 komunitas**. Disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/merge/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 197 Generalisasi Animasi Scroll-Hold & Fade ke Seluruh Tab Detail Pegawai Mobile

- **Perubahan (`/ponytail`):** Menggeneralisasikan mekanisme transisi Opsi 1 pada [EmployeeDetailModal.tsx](mobile/src/features/kepegawaian/EmployeeDetailModal.tsx) (`beginTransition(scope: "tab" | "list", applyChange)`, `handleSectionInnerLayout`, `getAnimatedWrapStyle`) agar pembungkus utama seluruh tab (`detail-tab-body-wrap` / `detail-tab-inner-wrap`) memakai ulang `stFadeAnim` (`340 ms`), `stScrollAnim` (`460 ms` cubic), dan `stHoldMinHeight` saat berpindah tab (`Biodata` <-> `Penugasan` <-> `Cuti`) maupun sub-filter (`detail-st-list-wrap`, `detail-cuti-list-wrap`).
- **Verifikasi (`mobile/`):** `npx tsc --noEmit` & `npx eslint ... --max-warnings=0` exit `0`; Jest (`EmployeeDetailModal.test.tsx`, `KepegawaianScreen.test.tsx`, `KepegawaianTabs.test.tsx` `--no-cache`) — **3 suite / 11 tes lulus** (bermock).
- **Graphify:** `graphify update .` -> **15.968 node, 30.273 edge, 1.034 komunitas**.



## Pembaruan Sesi 20 November 2026 — Bagian 198 Pengecualian Libur Nasional & Cuti Bersama pada Perhitungan Hari Kerja Cuti (Backend, Web, Mobile)

- **Akar Masalah:** Sebelumnya `LeaveType::countDays()` (Backend), `calculateLeaveDays()` + inline loop `LeaveRequestDialog` (Web), dan `calcLeaveDurationDays()` (Mobile) hanya mengecualikan Sabtu–Minggu sehingga tanggal cuti bersama / libur nasional (seperti `2026-12-24` & `2026-12-25`) tetap terhitung (`2026-12-21` s/d `2026-12-31` menjadi `9` hari, bukan `7` hari).
- **Backend (`backend/`):**
  - [HolidayCalendarHelper.php](backend/app/Modules/Kepegawaian/Services/HolidayCalendarHelper.php): Menambah `getHolidayDateSet(int $startYear, int $endYear)` yang menghimpun tanggal libur nasional SKB, libur tetap tahunan, dan entri kustom DB (`kpg_holidays`).
  - [LeaveType.php](backend/app/Modules/Kepegawaian/Models/LeaveType.php): Memperbarui `countDays(Carbon $start, Carbon $end)` untuk jenis `hari_kerja` agar melewati Sabtu/Minggu dan tanggal libur dari `HolidayCalendarHelper::getHolidayDateSet()`.
  - [LeaveTypeController.php](backend/app/Modules/Kepegawaian/Controllers/LeaveTypeController.php) & [EmployeeLeaveRequestController.php](backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php): Menyertakan `holiday_dates` (`±1` tahun dari `year` atau tahun berjalan) pada respons `/kepegawaian/leave-types` & `/me/leave-types` tanpa mengubah RBAC `/settings/holidays`, serta memperjelas pesan validasi `0 hari kerja`.
  - Menambah test fitur [LeaveHolidayDurationTest.php](backend/tests/Feature/LeaveHolidayDurationTest.php) (`2026-12-21..31` = `7` hari kerja, rentang murni libur = `422`, dan libur kustom DB `2026-12-30` menurunkan durasi menjadi `6`).
- **Frontend Web (`frontend/`) & Mobile (`mobile/`):**
  - Memperbarui [employee-helpers.ts](frontend/src/app/kepegawaian/_lib/employee-helpers.ts) (`calculateLeaveDays` + `normalizeHolidayDates`), [CatatSuratIzinModal.tsx](frontend/src/app/kepegawaian/cuti/_components/CatatSuratIzinModal.tsx), [EmployeeLeaveTab.tsx](frontend/src/app/kepegawaian/employees/_components/EmployeeLeaveTab.tsx), dan [LeaveRequestDialog.tsx](frontend/src/app/portal/_components/LeaveRequestDialog.tsx), serta [FormulirCutiModal.tsx](mobile/src/features/dashboard/FormulirCutiModal.tsx) + [FormulirCutiModal.test.ts](mobile/src/features/dashboard/__tests__/FormulirCutiModal.test.ts).
- **Branch PR Production (`fix/cuti-holidays`):** Dipisah sebagai commit terpisah untuk perbaikan Cuti Backend + Web dan di-cherry-pick bersih di atas `origin/production-server` (`1a461f1d`), lulus `next build` (`86/86` halaman) serta PHPUnit (`83/83`), lalu dibuat dan di-merge via PR `#607` (`0c3889bc`) ke `production-server`.



## Pembaruan Sesi 20 November 2026 — Bagian 199 Penghapusan Dot `SEDANG DINAS` & Perbaikan Opacity Tab Detail Pegawai Mobile

- **Perbaikan UI & Animasi ([EmployeeDetailModal.tsx](mobile/src/features/kepegawaian/EmployeeDetailModal.tsx), [EmployeeDetailModal.test.tsx](mobile/src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx)):**
  - Menghapus indikator titik bulat (`stStatusDot` / `meta.showDot`) pada badge status kartu Penugasan `SEDANG DINAS` di Detail Pegawai agar teks sejajar tanpa titik.
  - Memisahkan nilai animasi fade menjadi `tabFadeAnim` (tetap terikat di `detail-tab-body-wrap`) dan `listFadeAnim` (tetap terikat di `detail-st-list-wrap` / `detail-cuti-list-wrap`) sehingga properti `opacity` tidak berganti-ganti tipe antara angka statis dan interpolasi animasi, memulai fade `300 ms` melalui `requestAnimationFrame` sesudah tab/filter dirender, menyinkronkan `activeFade.setValue(1)` saat selesai, serta menambahkan timer pengaman `450 ms` dan `resetFadeAnimations()` saat modal ditutup/unmount agar isi tab Cuti tidak pernah tertinggal redup (`opacity: 0.35`).
- **Verifikasi (`mobile/`):** `npx tsc --noEmit` & `npx eslint src/features/kepegawaian/EmployeeDetailModal.tsx src/features/kepegawaian/__tests__/EmployeeDetailModal.test.tsx --max-warnings=0` exit `0`; Jest (`EmployeeDetailModal.test.tsx`, `KepegawaianScreen.test.tsx`, `KepegawaianTabs.test.tsx` `--no-cache`) — **3 suite / 11 tes lulus** (bermock).
- **Graphify & Status Git:** `graphify update .` -> **15.979 node, 30.316 edge, 1.058 komunitas**. Disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 200 Desain Ulang Inbox Surat Cuti Mobile, Perbaikan Meta Pagination 716 Data, Nomor Surat Izin & Tab Status Merata

- **Header & Shell Kepegawaian ([KepegawaianShell.tsx](mobile/src/features/kepegawaian/KepegawaianShell.tsx)):**
  - Mempertahankan palet Kepegawaian (`#1e40af` pada header, `#eff6ff` di mode terang, `#11161d` di mode gelap) dan menambahkan prop opsional `floatingHeader` dengan dasar header melengkung (`borderBottomLeftRadius`/`borderBottomRightRadius`) serta kontainer mengambang (`marginTop: -22`, `kepegawaian-floating-header`) tanpa mengubah layar Kepegawaian lain yang tidak memakai `floatingHeader`.
  - Memperbarui tombol ikon header (`kepegawaian-theme-btn`, `kepegawaian-portal-btn`, `kepegawaian-back-btn`) dan bingkai emblem Kemenhut menjadi gaya kotak membulat ber-border (`borderRadius: 12`, border `rgba(255,255,255,0.22)`).
- **Inbox Surat Cuti Mobile ([InboxSuratCutiScreen.tsx](mobile/src/features/kepegawaian/screens/InboxSuratCutiScreen.tsx), [FormulirCutiPrintModal.tsx](mobile/src/components/FormulirCutiPrintModal.tsx)):**
  - **Perbaikan Meta Pagination (`716` data):** `normalizeResponse()` di [client.ts](mobile/src/lib/api/client.ts) memindahkan `current_page`, `last_page`, dan `total` ke `response.data.meta`. Reader di `fetchLeaveRequests()` diperbarui membaca `meta?.total ?? payload?.total ?? payload?.summary_counts?.all` dan `meta?.last_page ?? payload?.last_page` dengan `per_page: 10`, mengirim parameter `status` ke `/kepegawaian/leave-requests`, scroll otomatis ke atas lewat `flatListRef` saat berpindah halaman, serta menampilkan bar pagination `inbox-cuti-pagination` (`Hal X dari Y`, `Sebelumnya`, `Berikutnya`) selama daftar terisi.
  - **Tab Filter Merata + Hitungan Status:** 4 tab status (`Semua`, `Pengajuan`, `Disetujui`, `Ditolak`) memakai baris penuh selebar tepi kiri-kanan (`flex: 1` per tombol) tanpa titik dot aktif dan menampilkan jumlah masing-masing status dari `summary_counts`.
  - **Isi & Aksi Kartu:** Menghapus tampilan `jabatan` pegawai dan menggantinya dengan baris nomor surat izin cuti (`surat_keluar?.no_surat || nomor_pengajuan` atau `Belum Ada Nomor Surat Izin` + tipe opsional `surat_keluar` di `LeaveRequestPrintData`), menambahkan pill `{jumlah_hari} Hari Kerja` di kanan tanggal, 3 tombol sejajar (`Form Cuti`, `Edit`, `Hapus`), serta tombol aksi status (`Setujui`, `Tolak`, `Kembalikan`).
- **Verifikasi:**
  - `mobile/`: `npx tsc --noEmit` & `npx eslint src/components/FormulirCutiPrintModal.tsx src/features/kepegawaian/KepegawaianShell.tsx src/features/kepegawaian/screens/InboxSuratCutiScreen.tsx src/features/kepegawaian/__tests__/InboxSuratCutiScreen.test.tsx --max-warnings=0` exit `0`; Jest (`InboxSuratCutiScreen.test.tsx`, `KepegawaianTabs.test.tsx`, `KepegawaianScreen.test.tsx`, `EmployeeDetailModal.test.tsx` `--no-cache`) — **4 suite / 14 tes lulus** (bermock).
  - `impeccable detect --json` pada [KepegawaianShell.tsx](mobile/src/features/kepegawaian/KepegawaianShell.tsx) & [InboxSuratCutiScreen.tsx](mobile/src/features/kepegawaian/screens/InboxSuratCutiScreen.tsx) -> `[]` (`0` temuan). Belum menjalankan Expo dev/preview build atau verifikasi di device/simulator fisik langsung.
- **Graphify & Status Git:** `graphify update .` -> **15.987 node, 30.330 edge, 1.059 komunitas**. Disimpan sebagai commit lokal pada `codex/portal-security-pentest`; belum push/deploy.



## Pembaruan Sesi 20 November 2026 — Bagian 201 Stabilisasi Seleksi Checkbox Import Review BMN & Deduplikasi UI Nama Aset (`603fbf0c`)

- **Stabilisasi Seleksi & Performa BMN Import Review ([ImportReviewController.php](backend/app/Modules/Bmn/Controllers/ImportReviewController.php), [import-review/[batchId]/page.tsx](frontend/src/app/bmn/import-review/[batchId]/page.tsx), [BmnLayoutAndSecurityRegressionTest.php](backend/tests/Feature/BmnLayoutAndSecurityRegressionTest.php)):**
  - **Backend:** Memadatkan `selection_summary` dari 5 `COUNT(*)` terpisah menjadi 1 query agregat portabel PostgreSQL/SQLite (`computeSelectionSummary()`), menambah `->orderBy('id')` pada `show()` agar perpindahan halaman stabil, membungkus `toggleSelection` & `toggleFieldSelection` dalam `DB::transaction(... lockForUpdate())` beserta kembalian `row` + `selection_summary`, serta mengurangi query `UPDATE` berulang di `bulkSelection`.
  - **Frontend:** Menurunkan `per_page` menjadi `50`, meneruskan `signal` + `refetchOnWindowFocus: false` ke `useQuery`, menghilangkan `disabled={isFetching}` per checkbox dan refetch 200 baris per klik lewat optimistic `setQueryData` + antrean mutasi sekuensial (`enqueueSelectionMutation` / `mutationQueueRef`, di-`await` sebelum `Setujui`, `bulkSelection`, & pindah halaman), serta membungkus `DiffFields` dengan `React.memo`.
- **Deduplikasi Tampilan Nama & Merk/Tipe Aset di UI ([asset-utils.ts](frontend/src/app/bmn/_lib/asset-utils.ts), [assets/[id]/page.tsx](frontend/src/app/bmn/assets/[id]/page.tsx), [bmn-detail-ui.cjs](frontend/tests/bmn-detail-ui.cjs)):**
  - Memperluas `deduplicateMerkTipe()` agar memotong pengulangan paruh kiri vs paruh kanan frasa yang identik (`words.length % 2 === 0`) dan menerapkannya pada `FormInputRow` **`Nama`** saat `!isEditMode` (DB dan input Mode Edit tetap memakai nilai asli agar tidak menimbulkan false diff saat upload/simpan).
- **Verifikasi:** `php -l` bersih; PHPUnit **36/36 tes lolos (127 asersi)**; cek PostgreSQL lokal (`status=200`, `filtered_updated=1622`); Frontend `tsc --noEmit`, `eslint --max-warnings=0`, `node tests/bmn-assets-ui.cjs`, dan `node tests/bmn-detail-ui.cjs` lulus; `graphify update .` -> **15.994 node, 30.353 edge, 1.036 komunitas**.



## Pembaruan Sesi 20 November 2026 — Bagian 202 Centang Massal per Kolom, Filter Kolom Update, & Pencarian Merk Import Review BMN (`4d52927c`)

- **Seleksi Massal per Kolom & Semua Kolom Update ([ImportReviewController.php](backend/app/Modules/Bmn/Controllers/ImportReviewController.php), [import-review/[batchId]/page.tsx](frontend/src/app/bmn/import-review/[batchId]/page.tsx)):**
  - **Backend:** Menambah `computeFieldSummary()` (`jsonb_each` di PostgreSQL, loop di SQLite) pada `show()` dan `bulkSelection()`; menambah aksi `select_field`/`clear_field` (1 query `jsonb_set` + `jsonb_exists`) dan `select_updated`/`clear_updated` (1 query `jsonb_object_agg` + `jsonb_set` khusus `diff_status = 'updated'` agar centang `Aset Baru` tetap utuh).
  - **Frontend:** Panel **`Centang massal kolom update`** menggunakan grid 4 kolom (`grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4`) dengan tombol **`Centang semua kolom`**, **`Lepas semua kolom`**, toggle **`Hanya yg dicentang (n)`**, serta ekspansi daftar lengkap (`Tampilkan semua`).
- **Filter Baris per Kolom & Pencarian Merk Barang:**
  - `buildFilteredRowsQuery()` menerima `changed_field` (`__selected__` atau nama kolom via `jsonb_exists`/`json_extract`) terhubung ke dropdown **`Tampilkan per Kolom`** dan `focusField` pada `DiffFields` untuk menempatkan kolom target di urutan teratas.
  - `applyIdentityFilters()` + `jsonLikeSql()` memperluas pencarian `nama_barang` ke `nama_barang`, `merk`, `tipe`, `merk_tipe`, dan `nama`, disertai subteks `merkTipePreview` di bawah kolom `Nama Barang`.
- **Verifikasi & Status Git ([BmnLayoutAndSecurityRegressionTest.php](backend/tests/Feature/BmnLayoutAndSecurityRegressionTest.php)):**
  - `php -l` bersih; PHPUnit (`BmnLayoutAndSecurityRegressionTest`, `BmnMasterDataTest`, `BmnTagTest`, `NotificationBmnLifecycleTest`) **65/65 tes lolos (383 asersi)**; uji rolled-back PostgreSQL pada batch `01a1f74c-ef50-736a-8048-ed547abab822` (`umur_aset` `1606`, `sbsk` `1`, `select_updated` `249.6 ms` -> `1622` update + `28` baru, `clear_updated` `224.5 ms` -> `0` update + `28` baru); Frontend `node tests/bmn-assets-ui.cjs`, `node tests/bmn-detail-ui.cjs`, `npx tsc --noEmit`, `eslint --max-warnings=0` lulus; `graphify update .` -> **16.001 node, 30.375 edge, 1.031 komunitas**. Disimpan pada branch `fix/bmn-import-review-checkbox-perf`.



## Pembaruan Sesi 20 November 2026 — Bagian 203 Optimasi Eksekusi `approve()` Import Review BMN & Reklasifikasi Lokal Kamera Udara → Drone (`c69c6c03`)

- **Optimasi `approve()` Import Review BMN ([ImportReviewController.php](backend/app/Modules/Bmn/Controllers/ImportReviewController.php)):**
  - Mengatasi fatal `Maximum execution time of 30 seconds exceeded` yang muncul sebagai error CORS di browser (`laravel.log` menunjukkan request terhenti di `Connection.php:608` sebelum middleware `HandleCors` sempat merespons).
  - Mem-preload seluruh `Asset::withTrashed()` dengan `whereIn` (`$assetsById` dan `$existingByKodeNup`), mengganti ribuan `AssetUpdate::create()` satuan menjadi batch `AssetUpdate::insert($chunk)` (`100` baris/chunk), menghapus panggilan `$asset->fresh()` yang redundan sesudah `update()`, dan menambahkan `@set_time_limit(180)`.
  - Verifikasi: uji rolled-back PostgreSQL langsung pada batch `01a1f7d1-6761-732f-ab9f-5b642ea73bf9` lulus (`status=200`, `updated=1617`, `12.390,3 ms`, `1.675` query); `php -l` bersih; PHPUnit **65/65 tes lolos (383 asersi)**; `graphify update .` -> **16.003 node, 30.377 edge, 1.063 komunitas**.
- **Pembaruan Database BMN Lokal (`bksda-db` / `bksda_superapp`):**
  - Menyimpan full snapshot pra-update di [backups/bmn-pre-approve-20261120-1553](backups/bmn-pre-approve-20261120-1553) (`bksda_superapp_pre_update.dump` & `.sql`).
  - Batch `01a1f7d1-6761-732f-ab9f-5b642ea73bf9` selesai di-`approved` dari UI (`updated_at: 2026-11-20 16:00:58`).
  - Menggabungkan `11` aset reklasifikasi **Kamera Udara** (`3060105047`, NUP `1`–`11`) ke kode **Drone** (`3060102167`, NUP `1`–`11`) dalam 1 transaksi atomik: memindahkan referensi `bmn_import_staging`, menghapus `11` duplikat sementara, memperbarui metadata November 2026 pada record kanonik (`2026-06-12`) sambil mempertahankan UUID, `#drone` tag, `foto_geotag_url`, `nup_lama`, serta mencatat `22` riwayat reklasifikasi di `bmn_asset_updates`. Hasil: `1.650` aset aktif (`3060105047 = 0`, `3060102167 = 16`).
- **PR `#609` (`d6aca59c`) & Sinkronisasi Database Produksi (`192.168.100.203`):**
  - Cherry-pick khusus perubahan BMN (`4d52927c` + `c69c6c03`) di atas `origin/production-server` pada branch `fix/bmn-import-review-bulk-prod`; PHPUnit **65/65 (383 asersi)**, `next build` (**86/86**), `tsc --noEmit`, `eslint --max-warnings=0`, & `bmn-detail-ui.cjs` lulus (catatan: `bmn-assets-ui.cjs` gagal di basis `origin/production-server` pada import `@/lib/locations` dari PR sebelumnya, bukan berkas yang disentuh PR ini). PR `#609` dibuat dan di-merge bersih ke `origin/production-server` (`d6aca59c`); container produksi (`Up 3 hours`) perlu rebuild/redeploy Dokploy jika belum otomatis.
  - Simpan backup DB produksi penuh di [backups/bmn-sync-20261120-prod/prod-before.dump](backups/bmn-sync-20261120-prod/prod-before.dump) (`2.721.117` byte, `723` TOC entries), uji dry-run `ROLLBACK`, lalu apply transaksional `1.650` baris `bmn_assets` + `5.330` baris baru `bmn_asset_updates` (`total = 7.107`, `3060105047 = 0`, `3060102167 = 16`, FK `employee_id`/`verified_by`/`user_id=154` cocok, serta digest tabel `users`/`kpg_employees`/`bmn_asset_loans`/`bmn_asset_tag`/`bmn_import_batches` identik 100%).



## Pembaruan Sesi 20 November 2026 — Bagian 204 Filter Tahun Perolehan, Date Modified, Foto, Peminjaman, & Sorting Katalog BMN (`131a1a3d`)

- **Backend Query Bersama & Export Parity ([Asset.php](backend/app/Modules/Bmn/Models/Asset.php), [AssetController.php](backend/app/Modules/Bmn/Controllers/AssetController.php), [AssetExport.php](backend/app/Modules/Bmn/Exports/AssetExport.php)):**
  - Memindahkan logika filter dan pengurutan ke `Asset::scopeApplyCatalogFilters()` dan `Asset::scopeApplyCatalogSort()` yang dipakai bersama oleh `AssetController::index()` dan `AssetExport` (menghapus duplikasi query di `AssetExport` serta meneruskan filter aktif & `tag_ids` ke `/api/bmn/assets/export`).
  - Menambah `filter_options.years` (`1981`–`2026`) pada `/api/bmn/assets`, filter `tahun` / `tahun_from`–`tahun_to`, `modified_preset` (`today`/`7d`/`30d`) / `modified_from`–`modified_to` pada `updated_at`, `photo_status` (`with_photo`/`without_photo`), `loan_status` (`borrowed`/`available`), dan `sort` (`updated_desc` default, `created_desc`, `year_desc`, `year_asc`, `value_desc`, `code_asc`).
- **Frontend `/bmn/assets` ([page.tsx](frontend/src/app/bmn/assets/page.tsx), [bmn-assets-ui.cjs](frontend/tests/bmn-assets-ui.cjs)):**
  - Menambah dropdown `Tahun Perolehan`, `Date Modified`, `Urutkan`, serta panel collapsible `Filter Lanjutan` (rentang `Tahun Dari–Sampai`, rentang `Diubah Dari–Sampai`, `Kelengkapan Foto`, `Status Peminjaman`) dengan helper `buildFilterParams()`, sinkronisasi `searchParams`, `Reset Filter`, serta label `Diubah: ...` (`updated_at`) pada baris tabel & kartu grid.
- **Verifikasi ([BmnLayoutAndSecurityRegressionTest.php](backend/tests/Feature/BmnLayoutAndSecurityRegressionTest.php)):**
  - `php -l` bersih; PHPUnit **66/66 tes lolos (416 asersi)**; uji Postgres lokal (`years=30`, `tahun_2026=41`, `2020–2026=818`, `with_photo=1607`, `without_photo=43`, `borrowed=2`, `code_asc=2010101002#1`); Frontend `node tests/bmn-assets-ui.cjs`, `node tests/bmn-detail-ui.cjs`, `npx tsc --noEmit`, dan `eslint --max-warnings=0` lulus; `graphify update .` -> **16.009 node, 30.390 edge, 1.034 komunitas**.




## Pembaruan Sesi 20 November 2026 — Bagian 205 Paritas Penuh Inbox Cuti Mobile & Web, Aksi Minimalis 1 Baris, & Pratinjau Formulir/Surat Izin A4 Responsif (`a27e930d`)

- **Mobile & Web Inbox Cuti ([InboxSuratCutiScreen.tsx](mobile/src/features/kepegawaian/screens/InboxSuratCutiScreen.tsx), [EditCutiModal.tsx](mobile/src/features/kepegawaian/components/EditCutiModal.tsx), [page.tsx](frontend/src/app/kepegawaian/cuti/page.tsx)):**
  - Menyeragamkan format tanggal pelaksanaan cuti menjadi `"11 Nov 2026 s/d 13 Nov 2026"` (`formatDateIndo`) di Mobile dan tabel Web.
  - Memindahkan filter tahun Mobile ke dropdown inline `[Semua Tahun ⌄]` di sebelah kolom pencarian agar tidak terpotong di bawah tab status.
  - Menyeragamkan aksi per status di Mobile & Web (1 baris minimalis):
    - **`PENGAJUAN`**: menampilkan 3 tombol seimbang + 1 tombol aksi (`[Setujui]`, `[Tolak]`, `[Form Cuti]`, `[•••]`) tanpa tombol `[Berkas ⌄]`.
    - **`DISETUJUI`**: menampilkan `[Surat Izin (TTE) / Berkas (n) / + Berkas ⌄]`, `[Form Cuti]`, dan `[•••]`.
    - **`DITOLAK`**: menampilkan `[Form Cuti]` dan `[•••]`.
  - Melengkapi paritas fitur Inbox Cuti Mobile dengan Web: modal `Setujui & Terbitkan Surat Izin` (preview nomor `SI.{urut}/K.18/TU/PEG.11.01/B/{bln}/{thn}`, tanggal surat, catatan sisa cuti, lampiran scan opsional), modal `+ Catat SI`, modal `Naskah & Berkas Cuti` (lihat/upload/hapus scan formulir & surat izin), guard `canWrite`, dan field `nomor_pengajuan` + `calculateMasaKerja` pada [EditCutiModal.tsx](mobile/src/features/kepegawaian/components/EditCutiModal.tsx).
- **Pratinjau Formulir Cuti & Surat Izin TTE A4 Proporsional ([FormulirCutiPrintModal.tsx](mobile/src/components/FormulirCutiPrintModal.tsx), [PratinjauSuratTugasModal.tsx](mobile/src/components/PratinjauSuratTugasModal.tsx)):**
  - Menyelaraskan template `buildFormulirCutiHtml` dengan [FormulirCutiPrint.tsx](frontend/src/app/portal/_components/FormulirCutiPrint.tsx) Web terbaru (tabel V 5 kolom rata tanpa nested border, label dinamis `NIP`/`NIPPPK`, `Catatan Atasan` di bagian VII, tahun saldo cuti dari `tanggal_mulai`), menambahkan mode `surat_izin` (`buildSuratIzinCutiHtml` berkop resmi BKSDA & catatan BSrE), memperbaiki `<meta name="viewport">` (menghilangkan warning `"210mm"`), serta menambahkan skala kertas A4 proporsional (`794px` + CSS `zoom` berbasis lebar kontainer di `@media screen` dan skala `1` penuh di `@media print`).
- **Verifikasi ([InboxSuratCutiScreen.test.tsx](mobile/src/features/kepegawaian/__tests__/InboxSuratCutiScreen.test.tsx)):**
  - Mobile: `npx tsc --noEmit` (`0` error), `npx eslint --max-warnings=0` (`0` error/warning), `npx jest` (`InboxSuratCutiScreen.test.tsx`, `EmployeeDetailModal.test.tsx`, `KepegawaianTabs.test.tsx`) **3 suite / 13 tes lulus**.
  - Web: `npx tsc --noEmit` (`0` error), `npx eslint src/app/kepegawaian/cuti/page.tsx --max-warnings=0` (`0` error/warning). Disimpan lokal di `codex/portal-security-pentest`.




## Pembaruan Sesi 20 November 2026 — Bagian 206 Penyelarasan Floating Title Card Menu Pegawai & Tugas Mobile serta Kartu Surat Tugas Gaya Portal (`6bb3c9a8`)

- **Menu `Pegawai` ([KepegawaianScreen.tsx](mobile/src/features/kepegawaian/KepegawaianScreen.tsx)):** Menambahkan *floating title card* (`pegawai-title-card`: `Daftar Pegawai`, total personil, tombol `[+ Tambah]`, & `[refresh]`) via `KepegawaianShell` `floatingHeader`, menyamakan ukuran bilah pencarian (`height: 42`, `borderRadius: 14`), chip filter (`borderRadius: 12`), serta kartu pegawai (`borderRadius: 18`). Menu **Beranda** ([KepegawaianDashboardScreen.tsx](mobile/src/features/kepegawaian/KepegawaianDashboardScreen.tsx)) dipertahankan tetap utuh.
- **Menu `Tugas` & Kartu Portal Mobile ([KepegawaianTabs.tsx](mobile/src/navigation/KepegawaianTabs.tsx), [InboxSuratTugasScreen.tsx](mobile/src/features/kepegawaian/InboxSuratTugasScreen.tsx), [RiwayatSuratTugasScreen.tsx](mobile/src/features/kepegawaian/RiwayatSuratTugasScreen.tsx)):**
  - Menambahkan *floating title card* `st-hub-title-card` (`[+ Buat ST]` & `[refresh]`) di `SuratTugasHub` serta dukungan `floatingHeader` standalone di Inbox/Riwayat ST.
  - Memakai ulang helper [portalHelpers.ts](mobile/src/features/dashboard/portalHelpers.ts) (`extractSuratTugasDalamRangka`, `formatDateIndo`, `formatSumberDanaLabel`, `getPortalStStatusMeta`, `isRunningSt`, `isPendingSt`, `isCompletedSt`) untuk 4 tab filter Inbox (`Semua`, `Berjalan`, `Pengajuan`, `Selesai`), menyamakan tinggi penuh bilah pencarian Inbox (`width: "100%"`, `height: 42`) dengan Riwayat & Sampah, menempatkan judul di kiri atas + badge status (`SEDANG DINAS`, dll.) di pojok kanan atas, serta memindahkan nomor surat ke footer bawah menggantikan `"SPPD Aktif"`.
- **Verifikasi ([KepegawaianScreen.test.tsx](mobile/src/features/kepegawaian/__tests__/KepegawaianScreen.test.tsx), [KepegawaianTabs.test.tsx](mobile/src/navigation/__tests__/KepegawaianTabs.test.tsx)):** `npx tsc --noEmit` (`0`), `npx eslint --max-warnings=0` (`0`), `npx jest` **5 suite / 16 tes lolos** (`KepegawaianTabs`, `KepegawaianScreen`, `InboxSuratCutiScreen`, `EmployeeDetailModal`, `PortalTasksTab`, bermock), dan `graphify update .` -> **16.031 node, 30.476 edge, 1.042 komunitas**. Disimpan lokal di `codex/portal-security-pentest`.



## Pembaruan Sesi 25 November 2026 — Bagian 229–230 Kepegawaian Mobile Blue Bento Workspace, Priority Metric Filters, & FAB-First Toolbars (Branch `feat/portal-soft-forest-redesign`)

- **Superseding Catatan Bagian 205–206 untuk Modul Kepegawaian Mobile:**
  - Desain *floating title card*, tombol toolbar `[+ Buat ST]` / `Catat SI`, dan grid filter seragam sebelumnya telah digantikan oleh **Blue Bento Workspace (Alternatif B)** (commit lokal `9e4ca4d8`) dan **Priority Metric Filters & FAB-First Toolbars** ([`DESIGN.md`](../DESIGN.md) Bagian 10, 11, 15):
  - **Palet Terisolasi & Layout:** Refined Blue Light (`#B4C7DF` header, `#E8EEF7` Hero Bento, `#EDF2F7` workspace `28px`, `#3D6599`/`#FFFFFF` primary) & Deep Blue Dark (`#263E59` header, `#354A63` Hero Bento, `#141E2A` workspace, `#202D3C` cards, `#A3BDE3`/`#1C3049` primary) di [`KepegawaianShell.tsx`](../mobile/src/features/kepegawaian/KepegawaianShell.tsx), dengan Dashboard Hero Bento Card (`Total personil`, `% keaktifan`, `Daftar pegawai ›`) di [`KepegawaianDashboardScreen.tsx`](../mobile/src/features/kepegawaian/KepegawaianDashboardScreen.tsx) tanpa logo header maupun tombol duplikat `Buat Surat Tugas`.
  - **Priority Metric Filters (`PortalSegmentedControl.tsx` `variant: "primary" | "secondary"`):** Daftar Pegawai **4 + 2** (`Semua`, `PNS`, `PPPK`, `MMP` Primary + `Purna Tugas`, `Terhapus` Secondary `[Icon] [Label] [Count]`), Surat Tugas **3 + 3** (`Semua`, `Menunggu`, `Diterbitkan` Primary + `Draf`, `Ditolak`, `Sampah` Secondary), Pengajuan Cuti **4 × 1** Primary; sementara Portal Mobile tetap mempertahankan Individual Metric Segments Refined Sage/Deep Forest.
  - **FAB-First Creation Actions (`KepegawaianTabs.tsx`):** Aksi `Buat Surat Tugas (ST) Baru`, `Catat SI` (menavigasi ke `Cuti` dengan `{ openCatatSiAt }` + guard *fail closed* `!canWrite` di [`InboxSuratCutiScreen.tsx`](../mobile/src/features/kepegawaian/screens/InboxSuratCutiScreen.tsx)), dan `Tambah Pegawai Baru` terpusat pada central FAB `+` sesuai `canWriteKepegawaian(user)` (tanpa tombol duplikat `Buat ST`/`Catat SI` di toolbar; `+ Tambah` dipertahankan di toolbar 1 baris Daftar Pegawai, `Pengajuan Cuti` memakai Alternatif C Row 1 Search+Refresh + Row 2 `Filter permohonan` & Year Selector, dan kartu data tampil langsung di bawah filter).
- **Verifikasi Lanjutan (`progress.md` Bagian 229–230):** `npx tsc --noEmit` (`0`), `npx eslint --max-warnings=0` (`0`), Jest **10/10 suite / 44/44 tes** lulus, WCAG AA (`>= 5.26:1`), scratch `npx expo export --platform web --clear` (`964 modules`, exit `0`), dan Playwright E2E `320px–440px` Light & Dark + FAB flows (`ALL PRIORITY METRIC FILTER VERIFICATIONS PASSED!`). Tetap lokal di branch `feat/portal-soft-forest-redesign` (belum di-`push` sesuai ketentuan sebelum rotasi secret produksi).


## Pembaruan Sesi 25 November 2026 — Bagian 233–234 BMN Mobile Soft Forest Asset Health Bento Workspace & Compact Asset Transactions (Branch `feat/portal-soft-forest-redesign`)

- **BMN Dashboard & Tema Eucalyptus ([`BmnShell.tsx`](../mobile/src/features/bmn/BmnShell.tsx), [`BmnDashboardScreen.tsx`](../mobile/src/features/bmn/screens/BmnDashboardScreen.tsx), [`ConditionDistributionRing.tsx`](../mobile/src/features/bmn/components/ConditionDistributionRing.tsx), [`ce4b0ffc`]):**
  - Mengisolasi palet **Refined Eucalyptus (Light)** (`#ADCBBE` header, `#E3EEE8` Hero, `#EDF3EF` workspace `28px`, `#36745B`/`#FFFFFF` primary) & **Deep Eucalyptus (Dark)** (`#24483D` header, `#345448` Hero, `#141F1B` workspace, `#202E27` card, `#9CCDB3`/`#183E2C` primary), Hero Bento Card kompak (`180px`) + donut ring `ConditionDistributionRing`, `Sedang dipinjam` & permission-gated `Kelola Penghapusan BMN` (`resolveCanManageBmnDisposal()`), `Perlu perhatian`, `Peringatan kendaraan`, expandable `Distribusi jenis BMN` & `Top lokasi aset`, **Individual Metric Segments** pada `Data Aset`, dan Floating Capsule Bottom Nav + FAB `+` langsung menuju `BmnLoanCreate`.
- **Peminjaman BMN — Compact Asset Transactions ([`BmnLoansScreen.tsx`](../mobile/src/features/bmn/screens/BmnLoansScreen.tsx), [`DESIGN.md`](../DESIGN.md), [`BmnTabs.test.tsx`](../mobile/src/navigation/__tests__/BmnTabs.test.tsx)):**
  - Menghapus tombol `+ Pinjam` duplikat dari toolbar & empty state (FAB tetap langsung ke `BmnLoanCreate`), menerapkan Compact Transaction Card 5 bagian (`48×48` foto `BmnPhotoImage`/`getPrimaryAssetPhoto` + fallback ikon kategori senyap tanpa kotak error merah, lokasi + divider, peminjam, date panel 2-kolom locale Indonesia dengan error khusus `terlambat`, keperluan), dan contextual action menu `•••` *fail closed* berbasis `permission:bmn.asset.update` (`resolveCanDeleteBmnLoan()`).
  - **Verifikasi Aktual:** `npx tsc --noEmit` (`0`), `npx eslint --max-warnings=0` (`0`), WCAG AA (`>= 4.62:1`), Jest **14/14 suite / 82/82 tes lulus**, export Expo Web (`965 modules`), dan Playwright `320px–440px` Light/Dark (`card1Height=216px`, `docOverflow=0`, `cleared=true`, `viewer visibleMenuButtons=0`) beserta screenshot `360px` & `440px`.


## Pembaruan Sesi 25 November 2026 — Bagian 235 Persuratan Mobile Soft Forest Correspondence Bento Workspace (Branch `feat/portal-soft-forest-redesign`)

- **Persuratan Mobile — Correspondence Bento Workspace ([`SuratShell.tsx`](../mobile/src/features/surat/SuratShell.tsx), [`SuratScreens.tsx`](../mobile/src/features/surat/SuratScreens.tsx), [`SuratTabs.tsx`](../mobile/src/navigation/SuratTabs.tsx), [`DESIGN.md`](../DESIGN.md)):**
  - Mengganti ketergantungan pada `BmnShell` menjadi `SuratShell` terisolasi dengan palet **Refined Teal (Light)** (`#ABCBD0` header, `#E4EEF0` Hero, `#EDF3F4` workspace `28px`, `#FFFFFF` card, `#326F78`/`#FFFFFF` primary) dan **Deep Teal (Dark)** (`#23434B` header, `#304E57` Hero, `#141F24` workspace, `#202E35` card, `#9CCBD2`/`#193D45` primary), disertai penyesuaian minimal kontras foreground WCAG AA (`headerSubText` `#314F56`, `heroSuccessFg` `#25724A`, `warningFg` `#8C5810`).
  - Menerapkan arsitektur Sticky Contextual Header (`Persuratan` / `Agenda surat & tata naskah dinas`) + Scrollable Hero Bento Card (`Surat masuk` / `Surat keluar` + `terdaftar` / `draf naskah`), `Layanan persuratan` Alternatif A 2-kolom sejajar (`Tata Naskah Dinas` & `Rekapitulasi`, tanpa tombol redundan `Lihat Semua`/`Aksi Cepat`), grouped `Surat masuk terbaru` (admin-only, `Agenda #` terpisah + `No. surat:` terbungkus penuh) & `Surat keluar terbaru` (`Nomor belum final` untuk `${nomor_naskah}`, pill status `Ditandatangani`/`Terdaftar`/`Draf`), Role-Based FAB Action Sheet `Aksi Cepat Persuratan` berbasis `resolveSuratCapabilities()`, serta penyelarasan tema penuh pada [`SuratMasukHistoryScreen.tsx`](../mobile/src/features/surat/SuratMasukHistoryScreen.tsx), [`SuratMasukInputScreen.tsx`](../mobile/src/features/surat/SuratMasukInputScreen.tsx), dan [`SuratDisposisiPrintPreviewModal.tsx`](../mobile/src/features/surat/SuratDisposisiPrintPreviewModal.tsx).
  - **Verifikasi Aktual:** `npx tsc --noEmit` (`0`), `npx eslint --max-warnings=0` (`0`), WCAG AA (`72/72` PASS `>= 4.62:1`), Jest **5/5 suite / 30/30 tes lulus**, export Expo Web (`966 modules`), dan Playwright `verify_surat_redesign.cjs` lintas `320px–440px` Light/Dark (`docOverflow=0`, perbandingan `360×800` Light: Kepegawaian top header `68px` / Hero `172px` vs Persuratan header `66px` / Hero `161px`, sticky scroll `headerTop=0` & clearance `705 <= 718`, RBAC FAB 3/2/0 aksi) beserta inspeksi 8 screenshot.


## Pembaruan Sesi 25 November 2026 — Bagian 236 Persuratan Mobile Incoming Correspondence Workspace / Compact Correspondence Card (Branch `feat/portal-soft-forest-redesign`)

- **Agenda Surat Masuk Mobile ([`SuratMasukHistoryScreen.tsx`](../mobile/src/features/surat/SuratMasukHistoryScreen.tsx), [`SuratShell.tsx`](../mobile/src/features/surat/SuratShell.tsx), [`DESIGN.md`](../DESIGN.md), [`SuratTabs.test.tsx`](../mobile/src/navigation/__tests__/SuratTabs.test.tsx)):**
  - Menerapkan **Soft Forest — Incoming Correspondence Workspace (Alternatif A — Compact Correspondence Card)** di atas palet **Refined / Deep Teal**: single Compact Contextual Header (`Agenda Surat Masuk`, `50 surat masuk`, tinggi `68px` pada `360×800` sama dengan `Daftar Pegawai` Kepegawaian tanpa floating card/tombol Input ganda), toolbar FAB-first Search `"Cari agenda atau surat..."` + Refresh `44×44`, 5 Responsive Filter Chips tanpa count (`Semua`, `Biasa`, `Penting`, `Sangat Penting`, `Rahasia` dengan wrapping natural), Bulk Selection Toolbar (`Pilih semua` / `{N} surat dipilih` + `Cetak disposisi (N)` menuju preview **2-Up Letter** resmi), Compact Card 5 bagian dengan **Grouped Date Panel** 2 kolom (`Tanggal surat` | `Tanggal agenda`, tanggal agenda tampil tepat satu kali per card), modal **`Pilih penerus`** (`Ruangan Balai` / `Pegawai Balai` -> `PUT /surat-masuk/{id}` setara Desktop), contextual menu `•••` + `ConfirmModal` berbasis `resolveSuratCapabilities()` (`canUpdateSuratMasuk`, `canDeleteSuratMasuk`), serta perbaikan `normalizeSifatList()` / `resolveSifatBadgeTokens()`. Audit lintas platform memastikan perbedaan badge default pada data `sifat_json = null` berasal dari fallback klien yang berbeda (Desktop `["Penting"]`, Mobile `["Biasa"]`) karena create form Desktop tidak mengirim `sifat_json`.
  - **Verifikasi Aktual:** `npx tsc --noEmit` (`0`), `npx eslint --max-warnings=0` (`0`), WCAG AA (`44/44` PASS `>= 4.68:1`), Jest **5/5 suite / 32/32 tes lulus**, export Expo Web (`966 modules`), dan Playwright `verify_surat_masuk_compact.cjs` lintas `320px–440px` Light & Dark (`docOverflow=0`, `card1528Date2NovOccurrences=1`, modal `Pilih penerus` + contextual menu + `readOnlyAdmin` gating lulus) beserta inspeksi 6 screenshot.

- **Bagian 237 (Mobile Persuratan — Penyempurnaan Kartu, Priority Metric Filters 3 + 2 & Paginasi Agenda Surat Masuk):**
  - **Phase 1 Commit `9039827d`:** Menghapus prefiks `"No. surat: "` dan ikon gedung pada baris `Dari: {asal_surat}` di `mobile/src/features/surat/SuratMasukHistoryScreen.tsx` serta menyesuaikan test di `mobile/src/navigation/__tests__/SuratTabs.test.tsx`.
  - **Phase 2 (`PortalSegmentedControl` `3 + 2` + Paginasi `10`/halaman + Seleksi Lintas Halaman):**
    - Mengganti filter chips menjadi **Priority Metric Filters `3 + 2`** via `PortalSegmentedControl` (`Semua`, `Biasa`, `Penting` / `Sangat Penting`, `Rahasia`; menampilkan total aktual untuk `Semua` dan `"—"` untuk kategori bila count server tidak dikirim).
    - Menambahkan paginasi mobile `10` item/halaman (`page`, `per_page=10`, debounced `search` `300ms` max `200` karakter, `sifat`, guard `requestSeqRef` + `getSessionVersion()`, fallback pemotongan lokal), kontrol `Sebelumnya` / `Hal X / Y` / `Berikutnya` (`44px`, scroll-to-top), dan seleksi lintas halaman berbasis `selectedMap` untuk `Cetak disposisi (N)`.
    - Sinkronisasi `DESIGN.md` (Subsection C–E, Section 11, & Section 15).
  - **Verifikasi Aktual Phase 2:** `tsc --noEmit` (`0`), `eslint --max-warnings=0` (`0`), WCAG AA (`48/48` PASS `>= 4.68:1`), Jest **5/5 suite / 33/33 tes lulus**, dan Playwright `verify_surat_masuk_p2.cjs` lintas `320px–440px` Light & Dark (`docOverflow=0`, `0` console/page error, `Hal 1 / 53` → `Hal 2 / 53` dengan `Cetak disposisi (2)` lintas halaman, filter `Rahasia` → `Hal 1 / 1` mempertahankan `Semua 528`, 5 screenshot terverifikasi).

- **Bagian 238 (Mobile Persuratan — Soft Forest Outgoing Correspondence Workspace / Agenda Surat Keluar):**
  - **Implementasi ([`SuratShell.tsx`](../mobile/src/features/surat/SuratShell.tsx), [`SuratScreens.tsx`](../mobile/src/features/surat/SuratScreens.tsx), [`SuratTabs.test.tsx`](../mobile/src/navigation/__tests__/SuratTabs.test.tsx), [`DESIGN.md`](../DESIGN.md)):** Menambahkan `canUpdateSuratKeluar` & `canDeleteSuratKeluar` di `resolveSuratCapabilities()`, menerapkan **Alternatif A Compact Outgoing Correspondence Card** + **Search Toolbar Alternatif B**, single Compact Contextual Header `68px` (tanpa tombol duplikat `+ Naskah`/`+ Manual`), `PortalSegmentedControl` 3-kolom (`Semua` | `Terdaftar` | `Draf`), mapping `surat_izin_cuti` → `Surat Izin Cuti` & `${nomor_naskah}` → `Nomor belum final` polos tanpa prefiks `"No. surat:"`, `Tujuan surat` text-only tanpa ikon, single Compact Date Panel, full-width `Pratinjau naskah`, contextual bottom sheet menu (`Edit surat` / `Hapus surat` + `ConfirmModal`), dan pembaruan `DESIGN.md`.
  - **Verifikasi Aktual:** `tsc --noEmit` (`0`), `eslint --max-warnings=0` (`0`), WCAG AA (**48/48** PASS `>= 4.62:1`), Jest **5/5 suite / 34/34 tes lulus**, export Expo Web (`966 modules`), dan Playwright `verify_surat_keluar.cjs` lintas `320px–440px` Light & Dark (`docOverflow=0`, `0` console/page error, `masukHeaderHeight360=68 === keluarHeaderHeight360=68`, RBAC viewer menyembunyikan menu `•••`, 5 screenshot terverifikasi).

- **Bagian 239 (Mobile Persuratan — Soft Forest Correspondence Service Directory / Halaman Lainnya):**
  - **Implementasi ([`SuratScreens.tsx`](../mobile/src/features/surat/SuratScreens.tsx), [`SuratTabs.test.tsx`](../mobile/src/navigation/__tests__/SuratTabs.test.tsx), [`DESIGN.md`](../DESIGN.md)):** Menghapus secondary header (`surat-more-title-card`) & badge `AKTIF`/`PORTAL WEB`; menerapkan single header `Lainnya` (`68px` sama dengan `Agenda Surat Masuk` & `Keluar`), **Alternatif A Grouped Service Directory** (`Layanan persuratan`: `Rekapitulasi & Laporan` + `Tata Naskah Dinas`; `Layanan Portal Web`: `Katalog & Pengaturan Template` dengan katalog `/surat/templates` aktual & trailing info `information-circle-outline` jujur sesuai `Alert.alert` existing; serta panel `Informasi layanan`), permission gating `resolveSuratCapabilities()`, dan pembaruan `DESIGN.md`.
  - **Verifikasi Aktual:** `tsc --noEmit` (`0`), `eslint --max-warnings=0` (`0`), WCAG AA (**24/24** PASS `>= 4.68:1`), Jest **5/5 suite / 35/35 tes lulus**, export Expo Web (`966 modules`), dan Playwright `verify_surat_more.cjs` lintas `320px–440px` Light & Dark (`docOverflow=0`, `0` console/page error, header `68px === 68px === 68px`, navigasi `SuratLaporan` & FAB lulus, 4 screenshot terverifikasi).


## Pembaruan Sesi 27 November 2026 — Stage 7 Unified Release Candidate (`chore/stage7-prod-sync-check` di `E:\bksda-superapp-stage7-sync`)

- **Status Resmi:** **`PRE-REGRESSION DOCS SYNCED`** · **`FASE 5: NOT AUTHORIZED`** · **`FASE 6: NOT AUTHORIZED`** · **`DR_INFRA_PENDING: OPEN`** · **`PRODUCTION READINESS: NOT READY / NO-GO`** · **`PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**.
- **Ruang Lingkup Terpadu (`7.1`–`7.7` + `R1`–`R8` + `DEC-01`–`DEC-07` + `DEF-01`–`DEF-07`):**
  - Menyatukan Stage 7 ke worktree terisolasi `chore/stage7-prod-sync-check` (`E:\bksda-superapp-stage7-sync`) dengan mempertahankan `DESIGN.md`, migrasi `2026_11_27_000002`, dan migrasi `2026_11_27_000003` tetap utuh (0-diff vs `727f50e4`), serta menyelaraskan `3722a84a` (`origin/production-server`).
  - **Migrasi Aditif Baru (`000004`–`000006`):** `000004` revision-aware pending/staging (`PendingArchiveStagingService`, `DEF-01`), `000005` `dr_security_outbox` (`DrSecurityOutboxService`, `R1`/`DEC-04a`), dan `000006` `dr_recovery_interlocks` dual-interlock + wipe `sessions`/`remember_token`/`dr_recovery_epoch` (`DEF-03`/`DEF-05`).
  - **Remediasi `R1`–`R8` & Hardening:**
    - `R1`: Pemisahan `online_checkpoint` vs `authoritative_incident_cutoff` (`drive:dr-deliver-journal` & `drive:dr-generate-manifest` menolak false `COMPLETE` / `--sign` tanpa incident cutoff valid).
    - `R2`: Cross-process `flock` dual-interlock & fault tests pada alur `dr_recovery_interlocks`.
    - `R3`: Retention caps, crash recovery, & stale-job handling untuk pending archive (`PendingArchiveStagingService`, `PurgeDriveTrashCommand`).
    - `R4`: Non-empty local staging (`archive-pending` + `archive-ops`) pada backup/restore DR (`Stage5BackupRestoreAndDrSecurityE2eTest`).
    - `R5`: Reverb DR-lock (`reverb-dr-wrapper.sh`), `user: www-data`, `service_healthy` pada `docker-compose.dokploy.yml` (`restart: always`) & `docker-compose.stage7-prodlike.yml` (`restart: unless-stopped`), `docker exec -u www-data`, serta uji Queue `>90s` pause/resume.
    - `R6`: Pengujian konkurensi PostgreSQL outbox (`Stage5ConcurrencyE2eTest`).
    - `R7`: Deteksi kernel driver Windows `idmwfp` pada `stage4-runtime.cjs`, preflight fixture `SPJDIPA.xlsx`/`Folu.xlsx`, `DEC-06` Web-First + `OPTIONAL_BACKLOG`, dan `trusted-runner-manifest.json` eksternal.
    - `R8`: Revisi proposal `:5435` (`Q01`–`Q31` + `audit_ro_stage7` restricted views) & proposal RustFS `:9002` (`s3:ListBucket`-only, `PROPOSAL_ONLY`), dengan dry-run sintetis terverifikasi hanya pada `:5445` & `:9012`.
  - **Catatan Verifikasi Commit-Bound & Snapshot:** `FINAL_RC_SHA`, snapshot eksternal (`create_post_stage4_snapshot.php --out-dir=...`), `trusted-runner-manifest.json`, dan hasil penuh Layer 1–6 pada commit final dicatat di luar repo pada `CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`. Dev DB `:5435`, Dev RustFS `:9002`, `e:\bksda-superapp`, `production-server`, dan `origin` tetap tidak tersentuh.

---

## Pembaruan Sesi 27 November 2026 — Baseline Pra-Remediasi Stage 7 (`feat/portal-soft-forest-redesign`, `HISTORICAL_PASS`)

- **Status Historis:** **`HISTORICAL_PASS`** *(Baseline Pra-Remediasi — telah digantikan oleh Unified Release Candidate `R1`–`R8` pada seksi di atas; **`FASE 5/6: NOT AUTHORIZED`** · **`DR_INFRA_PENDING: OPEN`** · **`PRODUCTION READINESS: NOT READY / NO-GO`**)*.
- **Snapshot & Dokumen Utama:**
  - Snapshot historis pasca-Stage 6: `backend/storage/e2e/baselines/stage6-post-remediation-snapshot` (`226` file, `0` mismatch).
  - Laporan Terpadu Stage 7: [`docs/testing/drive-e2e/stage7-final-production-readiness-report.md`](testing/drive-e2e/stage7-final-production-readiness-report.md).
  - Test Catalog & Change Register: [`docs/testing/drive-e2e/05-test-case-catalog.md`](testing/drive-e2e/05-test-case-catalog.md) · Runbook [`06`](testing/drive-e2e/06-environment-and-safety.md), [`07`](testing/drive-e2e/07-dr-recovery-and-backup-runbook.md), [`08`](testing/drive-e2e/08-migration-and-reconciliation-runbook.md).
  - Proposal Menunggu Otorisasi Terpisah (`PROPOSAL_ONLY`): [`stage7-production-like-infra-proposal.md`](testing/drive-e2e/stage7-production-like-infra-proposal.md), [`stage7-dr-journal-proposal.md`](testing/drive-e2e/stage7-dr-journal-proposal.md), [`stage7-release-integration-plan.md`](testing/drive-e2e/stage7-release-integration-plan.md) (`20/20` overlap `origin/production-server` vs `HEAD`), dan [`stage7-dev-db-readonly-audit-proposal.md`](testing/drive-e2e/stage7-dev-db-readonly-audit-proposal.md) (diperbarui ke `Q01`–`Q31` + proposal RustFS `:9002` pada RC `R8`).
- **Ringkas Hasil Baseline Historis (Pra-Remediasi `R1`–`R8`):**
  - Backend Layer 1 (`512M`): `707` tes (`705 PASS, 0 FAIL, 2 PG skipped`, `7.879` asersi) + `DriveZipDownloadTest` `4/4 PASS` di `128M`; PHP 8.4 container (`bksda-security-sandbox:php84`): `PHP84_LINT_OK` + `72/72 PASS` (`1.436` asersi); Hermes `dr503-recovery.test.mjs`: `2/2 PASS`; Frontend `tsc`/`eslint` exit `0`; Mobile static/Jest only (`tsc` exit `0`, `src/features/surat-tugas` `12/12` [`72/72`] PASS, full Jest `77/80` suites pada baseline historis — diperbaiki menjadi `80/80` di `7.2`/`7.4`, dengan catatan `DEC-06` Web-First & Native Mobile E2E = `OPTIONAL_BACKLOG`).
  - E2E `:5445` termigrasi (`2026_11_27_000002`); Layer 2 (`DriveIntegrationE2E` `9/9`, `Stage3cAcceptanceE2E` `5/5`), Layer 3 (`stage2-infra-smoke`, `stage4/run-stage4` `12/12`, `stage6-quota-audit-ui`), Layer 4 (`Stage5Layer4E2E` `4/4`, `stage5-load-performance` `5->41 VU` `0%` error + `13/13` rate-limiter/contention), & final `scanIntegrity()` / `reconcileQuotas()` seluruhnya bersih (`0` orphan, `0` drift kuota, container DR berhenti bersih, Dev DB `:5435` & `DESIGN.md` tidak tersentuh).
- **Gerbang Berikutnya (Menunggu Otorisasi Terpisah Pasca Checkpoint Review #1):** WORM eksternal & key A1 offline / HSM-Vault (Menunggu Fase 6), eksekusi read-only `:5435` (`Q01`–`Q31`) & `:9002` (Menunggu Fase 5), integrasi `origin/production-server`, serta `OPTIONAL_BACKLOG` `DEC-06` sebelum *Go-Live*. Disimpan lokal dengan pembaruan AST `graphify update .` pada branch asal (`feat/portal-soft-forest-redesign`).
