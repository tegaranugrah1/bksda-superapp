# Rencana Integrasi Rilis & Audit Divergensi Git (`origin/production-server` vs Unified Release Candidate)

**Status:** `CONTROLLED LOCAL MERGE DONE IN WORKTREE — BELUM DI-PUSH / BELUM MERGE KE PRODUCTION-SERVER (FASE 5/6 & PRODUCTION DEPLOYMENT: NOT AUTHORIZED)`  
**Tanggal:** 2026-11-27 *(Revisi R8)*  
**Worktree Integrasi Terisolasi:** `chore/stage7-prod-sync-check` di `E:\bksda-superapp-stage7-sync` (berbasis `feat/portal-soft-forest-redesign` `727f50e4` + controlled sync `origin/production-server` `3722a84a` [`b6ff389a`] + batch remediasi & dokumentasi Unified RC `R1`–`R8`)  
**Target Referensi Remote:** `origin/production-server` (`3722a84a1e807b714255dffda4adea45f46c2476`)

---

## 1. Hasil Audit Read-Only Topologi Commit

Hasil pemeriksaan langsung `git merge-base`, `git log`, dan `git diff --name-only`:

1. **`merge-base(727f50e4, origin/production-server)`:** `9c3e7b1961ae2fea2a49bc03a03e61e22822729e` (PR #605 branch source `codex/portal-security-pentest`).
2. **Daftar Commit di `origin/production-server` yang Digabungkan Terkendali ke Worktree Unified RC:**
   - **Merge PR sejarah (`1a461f1d`, `5049ed93`, `33bcf523`)** yang menautkan branch production ke `9c3e7b19`.
   - **PR #607 (`0c3889bc` + `582b152d` — 20 Nov 2026):** `fix(kepegawaian,portal): exclude national holidays and cuti bersama from leave day calculation`.
   - **PR #608 (`4db5fb0d` + `faa86b51` — 20 Nov 2026):** `fix(bmn): stabilize import review checkbox selection and deduplicate asset nama display`.
   - **PR #609 (`d6aca59c` + `7ef0e747` + `0d332d31` — 20 Nov 2026):** `feat(bmn): add bulk column selection, column row filtering, and merk search` + `perf(bmn): preload assets and batch history inserts in import review approve`.
   - **PR #610 (`3722a84a` — 20 Nov 2026):** `feat(bmn): add acquisition year, date modified, photo/loan filters, sorting, and export parity (#610)`.

---

## 2. Peta Dampak & Potensi Konflik (`20 / 20` Berkas Tumpang Tindih)

Dari hasil `git diff --name-only 9c3e7b19..origin/production-server` vs `9c3e7b19..727f50e4`: terdapat **20 file** yang berubah di `origin/production-server` sejak merge-base, dan **seluruhnya (20/20)** juga mengalami perubahan pada cabang `feat/portal-soft-forest-redesign` (penyesuaian desain/keamanan Soft Forest & audit pasca-PR #605):

| Kelompok | File Tumpang Tindih | Risiko Konflik & Catatan Integrasi |
| --- | --- | --- |
| **Kepegawaian / Cuti (PR #607)** | `backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php`, `LeaveTypeController.php`, `LeaveType.php`, `HolidayCalendarHelper.php`, `backend/tests/Feature/LeaveHolidayDurationTest.php`, `frontend/src/app/kepegawaian/_lib/employee-helpers.ts`, `CatatSuratIzinModal.tsx`, `EmployeeLeaveTab.tsx`, `LeaveRequestDialog.tsx` | **Tinggi (Logic + UI)**: Perhitungan hari kerja exclude hari libur nasional/cuti bersama PR #607 tetap terjaga bersama aturan retensi/archive resmi (`EmployeeLeaveRequest.php` bersih). |
| **BMN Assets & Export (PR #610)** | `backend/app/Modules/Bmn/Controllers/AssetController.php`, `AssetExport.php`, `Asset.php`, `BmnLayoutAndSecurityRegressionTest.php`, `frontend/src/app/bmn/_lib/asset-utils.ts`, `bmn/assets/[id]/page.tsx`, `bmn/assets/page.tsx`, `frontend/tests/bmn-assets-ui.cjs`, `bmn-detail-ui.cjs` | **Tinggi (Filter/Sort/Export + UI Soft Forest)**: Filter tahun perolehan, photo/loan, sorting & export PR #610 terintegrasi utuh dengan `LikePattern` & token `DESIGN.md`. |
| **BMN Import Review (PR #608–#609)** | `backend/app/Modules/Bmn/Controllers/ImportReviewController.php`, `frontend/src/app/bmn/import-review/[batchId]/page.tsx` | **Sedang–Tinggi**: Preloading aset & batch history insert (`0d332d31`) serta bulk column filter/merk search (`7ef0e747`) dipertahankan di atas input validation & RBAC yang dikeraskan. |

---

## 3. Batasan Promosi Branch & Rencana Integrasi Bertahap

**DILARANG** langsung push atau merge `feat/portal-soft-forest-redesign` maupun `chore/stage7-prod-sync-check` ke `production-server` sebelum gerbang berurutan dipenuhi:

1. **Checkpoint Review #1 (Saat Ini):** Final RC Commit di `E:\bksda-superapp-stage7-sync` (`chore/stage7-prod-sync-check`) + snapshot eksternal (`git_dirty: false`) + 1x Full Commit-Bound Regression (`Layer 1–6`) + `trusted-runner-manifest.json` + laporan penerimaan eksternal (`CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`).
2. **Fase 5 (Menunggu Otorisasi):** Audit read-only Dev DB `:5435` (`Q01`–`Q31` via restricted views) dan RustFS `:9002` (`s3:ListBucket` only).
3. **Fase 6 (Menunggu Otorisasi):** Provisioning & verifikasi **Alternatif A1** off-host WORM + offline manifest keys (`DR_INFRA_PENDING`), rehearsal Staging Proxmox (`VM 100`) termasuk preflight `SPJDIPA.xlsx`/`Folu.xlsx` dan `docker exec -u www-data`, serta Native Android physical-device E2E sebelum rilis Android (`DEC-06`).
4. **Deployment Gate:** Promosi ke `production-server` baru dibuka setelah seluruh 23 gate (`Gate #1`–`Gate #23`) berstatus `CLOSED` dan persetujuan rilis resmi terbit.

---

## 4. Hasil Eksekusi Controlled Merge Awal (`b6ff389a`) & Rantai Unified RC (`R1`–`R8`)

### A. Verifikasi Git Refs & Ancestry
| Referensi Git | SHA | Catatan |
|---|---|---|
| `feat/portal-soft-forest-redesign` (base `7.1`) | `727f50e40fd41525204f7f7d8cc1385fca1fba25` | `DESIGN.md`, `000002`, & `000003` tetap **0-diff** di seluruh Unified RC |
| `origin/production-server` (PR #610) | `3722a84a1e807b714255dffda4adea45f46c2476` | Ancestor penuh dari Unified RC (`git merge-base --is-ancestor 3722a84a HEAD` exit `0`) |
| `production-server` lokal | `0f70a3139fb218953d6938cb8501ea13e449927f` | Tidak dimodifikasi |
| `merge-base` | `9c3e7b1961ae2fea2a49bc03a03e61e22822729e` | 11 commit divergen production (#603–#610) |
| Worktree merge anchor (`7.2`) | `b6ff389ad1141de7ab764535ec434763cab58b91` | Merge `--no-ff --no-commit` + resolusi manual 8 konflik (`10/10` PHPUnit `69/69` `HISTORICAL_PASS`, `tsc`/`eslint`/BMN UI `PASS`) |
| Final Unified RC Commit | *Dicatat pada laporan penerimaan eksternal* | Mencakup seluruh remediasi & test `R1`–`R8`; diuji penuh 1x commit-bound regression `Layer 1–6` |

### B. Conflict Resolution Register (`8` File Konflik Aktual + `12` Auto-Merge Audit pada `b6ff389a`)
| No. | Berkas | Jumlah Hunk | Resolusi Teknis & Alasan (Tanpa Blanket Ours/Theirs) |
|---|---|---|---|
| 1 | `backend/app/Modules/Bmn/Controllers/AssetController.php` | 1 | Pertahankan filter scope pegawai non-BMN (`employee_id`) + `applyCatalogFilters($filters)->applyCatalogSort(...)` + `$years` + blok inventory `photo_availability`. |
| 2 | `backend/app/Modules/Bmn/Models/Asset.php` | 5 | Pertahankan `LikePattern` (`ESCAPE '!'` + PostgreSQL `ILIKE`), guard `is_scalar()`, dan `canUserViewPrivateDocuments()`, sembari mempertahankan filter tahun/modified_preset/photo/loan PR #610. |
| 3 | `backend/app/Modules/Kepegawaian/Controllers/LeaveTypeController.php` | 1 | Pertahankan `use HolidayCalendarHelper;` (PR #607) DAN `use LikePattern;` (`HEAD`). |
| 4 | `frontend/src/app/bmn/assets/page.tsx` | 5 | Pertahankan `PageHeader` Soft Forest `DESIGN.md` (`min-h-11`, export filtered/unfiltered) dan gabungkan `min-h-11 h-11` (`HEAD`) dengan `focus:outline-none focus:ring-2 focus:ring-[var(--ds-accent-ring)]`. |
| 5 | `frontend/src/app/bmn/import-review/[batchId]/page.tsx` | 2 | Pertahankan `PageHeader` Soft Forest + `rounded-2xl` beserta fitur PR #609 (`pendingToggleCount`, bulk selection, filtering). |
| 6 | `frontend/src/app/portal/_components/LeaveRequestDialog.tsx` | 2 | Pertahankan lifecycle `active` + `setBalanceStatus` (`HEAD`) sekaligus logika `loadedHolidayRangeRef` & `holidayDates` PR #607 tanpa early-return `null` pada `<Dialog open={open}>`. |
| 7 | `frontend/tests/bmn-assets-ui.cjs` | 1 | Selaraskan format mock `useMasterLocations: () => ({ data: [] })`. |
| 8 | `frontend/tests/bmn-detail-ui.cjs` | 2 | Jalankan kedua blok asersi (`decoded-photo availability` HEAD + `rawDupNama` PR #608) beserta ringkasan log terpadu. |

**Audit Semantik 12 Berkas Auto-Merge:** `ImportReviewController.php`, `AssetExport.php`, `EmployeeLeaveRequestController.php`, `LeaveType.php`, `HolidayCalendarHelper.php`, `BmnLayoutAndSecurityRegressionTest.php`, `LeaveHolidayDurationTest.php`, `asset-utils.ts`, `bmn/assets/[id]/page.tsx`, `employee-helpers.ts`, `CatatSuratIzinModal.tsx`, dan `EmployeeLeaveTab.tsx` mempertahankan seluruh fitur PR #607–#610 tanpa menggerus hardening Stage 1–7.1.

### C. Penyelarasan Container Build & Remediasi Unified RC (`R1`–`R8`)
- Container packaging (`backend/.dockerignore`, `backend/Dockerfile` `APP_ENV=build`, `frontend/Dockerfile` `ARG NEXT_BACKEND_INTERNAL_URL`, root `.gitattributes` LF, `user: www-data` & `service_healthy` pada `docker-compose.{dokploy,stage7-prodlike}.yml`), serta remediasi `R1`–`R8` (`000004`–`000006`, dual-interlock cross-process lock, manifest completeness fail-closed `UNKNOWN`, non-empty staging backup/restore DR, Reverb runtime DR-lock, PG multi-connection outbox concurrency, `idmwfp` kernel-driver detection pada `TC-411-02`, dan revisi proposal Dev DB `:5435` + RustFS `:9002`) disatukan dalam Final Unified RC Commit pada `chore/stage7-prod-sync-check`.
- Worktree `E:\bksda-superapp-stage7-sync`, repo utama `e:\bksda-superapp`, `production-server` lokal (`0f70a313`), maupun `origin/production-server` (`3722a84a`) tetap terisolasi tanpa `git push` maupun merge.
