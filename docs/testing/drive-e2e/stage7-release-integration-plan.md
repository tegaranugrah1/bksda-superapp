# Rencana Integrasi Rilis & Audit Divergensi Git (`origin/production-server` vs Unified Release Candidate)

**Status:** `CONTROLLED LOCAL MERGE DONE IN WORKTREE — BELUM DI-PUSH / BELUM MERGE KE PRODUCTION-SERVER (PRODUCTION DEPLOYMENT: NOT AUTHORIZED)`  
**Tanggal:** 2026-11-27  
**Worktree Integrasi Terisolasi:** `chore/stage7-prod-sync-check` di `E:\bksda-superapp-stage7-sync` (berbasis `feat/portal-soft-forest-redesign` `727f50e4` + merge terkendali `b6ff389a` + Unified RC Phases 1–3)  
**Target Referensi Remote:** `origin/production-server` (`3722a84a1e807b714255dffda4adea45f46c2476`)

---

## 1. Hasil Audit Read-Only Topologi Commit

Hasil pemeriksaan langsung `git merge-base`, `git log`, dan `git diff --name-only`:

1. **`merge-base(HEAD, origin/production-server)`:** `9c3e7b1961ae2fea2a49bc03a03e61e22822729e` (PR #605 branch source `codex/portal-security-pentest`).
2. **Daftar Commit di `origin/production-server` yang Tidak Ada di Sejarah Langsung `HEAD`:**
   - **Merge PR sejarah yang konten dasarnya dari branch #603–#605 (`1a461f1d`, `5049ed93`, `33bcf523`)**: commit merge tersebut menautkan branch production ke `9c3e7b19`.
   - **PR #607 (`0c3889bc` + `582b152d` — 20 Nov 2026):** `fix(kepegawaian,portal): exclude national holidays and cuti bersama from leave day calculation`.
   - **PR #608 (`4db5fb0d` + `faa86b51` — 20 Nov 2026):** `fix(bmn): stabilize import review checkbox selection and deduplicate asset nama display`.
   - **PR #609 (`d6aca59c` + `7ef0e747` + `0d332d31` — 20 Nov 2026):** `feat(bmn): add bulk column selection, column row filtering, and merk search` + `perf(bmn): preload assets and batch history inserts in import review approve`.
   - **PR #610 (`3722a84a` — 20 Nov 2026):** `feat(bmn): add acquisition year, date modified, photo/loan filters, sorting, and export parity (#610)`.

---

## 2. Peta Dampak & Potensi Konflik (`20 / 20` Berkas Tumpang Tindih)

Dari hasil `git diff --name-only 9c3e7b19..origin/production-server` vs `9c3e7b19..HEAD`: terdapat **20 file** yang berubah di `origin/production-server` sejak merge-base, dan **seluruhnya (20/20)** juga mengalami perubahan pada cabang `feat/portal-soft-forest-redesign` (terutama penyesuaian desain/keamanan Soft Forest & audit pasca-PR #605):

| Kelompok | File Tumpang Tindih | Risiko Konflik & Catatan Integrasi |
| --- | --- | --- |
| **Kepegawaian / Cuti (PR #607)** | `backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php`, `LeaveTypeController.php`, `LeaveType.php`, `HolidayCalendarHelper.php`, `backend/tests/Feature/LeaveHolidayDurationTest.php`, `frontend/src/app/kepegawaian/_lib/employee-helpers.ts`, `CatatSuratIzinModal.tsx`, `EmployeeLeaveTab.tsx`, `LeaveRequestDialog.tsx` | **Tinggi (Logic + UI)**: Pastikan perhitungan hari kerja exclude hari libur nasional/cuti bersama PR #607 tidak tertimpa oleh restyling Soft Forest maupun aturan retensi/archive Stage 6–7 (`EmployeeLeaveRequest.php` sendiri bersih — tidak diubah di PR #607). |
| **BMN Assets & Export (PR #610)** | `backend/app/Modules/Bmn/Controllers/AssetController.php`, `AssetExport.php`, `Asset.php`, `BmnLayoutAndSecurityRegressionTest.php`, `frontend/src/app/bmn/_lib/asset-utils.ts`, `bmn/assets/[id]/page.tsx`, `bmn/assets/page.tsx`, `frontend/tests/bmn-assets-ui.cjs`, `bmn-detail-ui.cjs` | **Tinggi (Filter/Sort/Export + UI Soft Forest)**: `AssetController`, `Asset.php`, dan `bmn/assets/page.tsx` di `HEAD` membawa refactor Soft Forest & hardening; fitur filter tahun perolehan, photo/loan, sorting & export PR #610 harus diintegrasikan cermat tanpa melonggarkan otorisasi BMN atau melanggar token `DESIGN.md`. |
| **BMN Import Review (PR #608–#609)** | `backend/app/Modules/Bmn/Controllers/ImportReviewController.php`, `frontend/src/app/bmn/import-review/[batchId]/page.tsx` | **Sedang–Tinggi**: Integrasikan preloading aset & batch history insert (`0d332d31`) serta bulk column filter/merk search (`7ef0e747`) sambil mempertahankan validasi input/RBAC yang sudah dikeraskan di `HEAD`. |

---

## 3. Rencana Integrasi Bertahap (Setelah Persetujuan Eksplisit)

**JANGAN** langsung merge `feat/portal-soft-forest-redesign` ke `production-server` atau sebaliknya tanpa melewati tahapan berikut di branch integrasi terpisah:

1. **Buat Branch Integrasi Sementara (mis. `chore/stage7-prod-sync-check`)** dari `feat/portal-soft-forest-redesign` setelah Stage 7 selesai dan bersih ter-commit.
2. **Review Diff Per-PR (`#607`, `#608`, `#609`, `#610`):**
   - Terapkan/porting ulang PR `#607` (cuti holidays) -> jalankan `LeaveHolidayDurationTest`, `AutoArchiveTest`, dan seluruh suite Kepegawaian + Surat Tugas (`Stage7SuratTugasCutiConfidentialityTest`).
   - Terapkan/porting PR `#608`, `#609`, `#610` (BMN) -> jalankan `BmnLayoutAndSecurityRegressionTest`, `DriveBmnSecurityTest` (jika ada), frontend `tsc --noEmit`, dan uji UI BMN (`bmn-assets-ui.cjs`, `bmn-detail-ui.cjs`) untuk membuktikan kesesuaian dengan `DESIGN.md`.
3. **Verifikasi Kepatuhan Kebijakan Stage 6–7 Pasca-Integrasi:**
   - Pastikan **tidak ada regresi** pada: domain `.web.id`, CORS/CSP, `DrRecoveryGate`, `ArchiveOfficialDocument` versioning, kerahasiaan Surat Tugas <-> Cuti, dan `TargetEnvironmentGuard`.
4. **Deployment Gate:**
   - Rilis hanya boleh dilanjutkan ke production setelah `DR_INFRA_PENDING` (Workstream `7D`) & verifikasi multi-worker (`7B`/`7C`) berstatus `GO`.


---

## 5. Hasil Eksekusi Workstream 7.2 — Controlled Release Branch Integration (`chore/stage7-prod-sync-check`)

**Tanggal Eksekusi:** 27 November 2026  
**Aturan Kepatuhan:** Read-only `git fetch origin production-server` saja; branch asli `feat/portal-soft-forest-redesign`, `production-server` lokal (`0f70a3139fb218953d6938cb8501ea13e449927f`), dan remote `origin` tidak diubah dan tidak di-push.

### A. Verifikasi Git Refs Pre-Fetch & Post-Fetch
| Referensi Git | SHA Pre-Fetch | SHA Post-Fetch (`git fetch origin production-server`) | Catatan |
|---|---|---|---|
| `feat/portal-soft-forest-redesign` (`HEAD` base 7.1) | `727f50e40fd41525204f7f7d8cc1385fca1fba25` | `727f50e40fd41525204f7f7d8cc1385fca1fba25` | Commit lokal Workstream 7.1 setelah verifikasi 714 PHPUnit + FE + Mobile Jest |
| `origin/production-server` | `3722a84a1e807b714255dffda4adea45f46c2476` | `3722a84a1e807b714255dffda4adea45f46c2476` | Tidak ada PR baru setelah PR #610 |
| `production-server` lokal | `0f70a3139fb218953d6938cb8501ea13e449927f` | `0f70a3139fb218953d6938cb8501ea13e449927f` | Tidak dimodifikasi |
| `merge-base` | `9c3e7b1961ae2fea2a49bc03a03e61e22822729e` | `9c3e7b1961ae2fea2a49bc03a03e61e22822729e` | 11 commit divergen production (#603–#610) |
| Worktree terisolasi `chore/stage7-prod-sync-check` (`E:\bksda-superapp-stage7-sync`) | — | **`b6ff389ad1141de7ab764535ec434763cab58b91`** | Merge `--no-ff --no-commit` + resolusi manual 8 konflik |

### B. Conflict Resolution Register (8 File Konflik Aktual + 12 Auto-Merge Audit)
| No. | Berkas | Jumlah Hunk | Resolusi Teknis & Alasan (Tanpa Blanket Ours/Theirs) |
|---|---|---|---|
| 1 | `backend/app/Modules/Bmn/Controllers/AssetController.php` | 1 | Pertahankan filter scope pegawai non-BMN (`employee_id`) + `applyCatalogFilters($filters)->applyCatalogSort(...)` + `$years` (PR #610 sudah ada pada HEAD) + blok inventory `photo_availability`. |
| 2 | `backend/app/Modules/Bmn/Models/Asset.php` | 5 | Pertahankan `LikePattern` (`ESCAPE '!'` + PostgreSQL `ILIKE`), guard `is_scalar()`, dan `canUserViewPrivateDocuments()`, sembari mempertahankan filter tahun/modified_preset/photo/loan PR #610 di bawahnya. |
| 3 | `backend/app/Modules/Kepegawaian/Controllers/LeaveTypeController.php` | 1 | Pertahankan `use HolidayCalendarHelper;` (PR #607) DAN `use LikePattern;` (`HEAD`). |
| 4 | `frontend/src/app/bmn/assets/page.tsx` | 5 | Hunk 1 pertahankan `PageHeader` Soft Forest `DESIGN.md` (`min-h-11`, export filtered/unfiltered); hunk 2–5 gabungkan tinggi sentuh `min-h-11 h-11` (`HEAD`) dengan `focus:outline-none focus:ring-2 focus:ring-[var(--ds-accent-ring)]` (`origin/production-server`). |
| 5 | `frontend/src/app/bmn/import-review/[batchId]/page.tsx` | 2 | Pertahankan `PageHeader` Soft Forest + `rounded-2xl`, tetap membawa fitur PR #609 (`pendingToggleCount`, bulk selection, filtering). |
| 6 | `frontend/src/app/portal/_components/LeaveRequestDialog.tsx` | 2 | Pertahankan lifecycle `active` + `setBalanceStatus` (`HEAD`) sekaligus logika `loadedHolidayRangeRef` & `holidayDates` PR #607; pertahankan Radix `<Dialog open={open}>` tanpa early-return `null` agar fokus & animasi penutupan modal konsisten. |
| 7 | `frontend/tests/bmn-assets-ui.cjs` | 1 | Selaraskan format mock `useMasterLocations: () => ({ data: [] })`. |
| 8 | `frontend/tests/bmn-detail-ui.cjs` | 2 | Jalankan **kedua** blok asersi (`decoded-photo availability` HEAD + `rawDupNama` PR #608) beserta ringkasan log terpadu. |

**Audit Semantik 12 Berkas Auto-Merge:**  
Verifikasi `git diff HEAD -- ...` pada `ImportReviewController.php`, `AssetExport.php`, `EmployeeLeaveRequestController.php`, `LeaveType.php`, `HolidayCalendarHelper.php`, `BmnLayoutAndSecurityRegressionTest.php`, `LeaveHolidayDurationTest.php`, `asset-utils.ts`, `bmn/assets/[id]/page.tsx`, `employee-helpers.ts`, `CatatSuratIzinModal.tsx`, dan `EmployeeLeaveTab.tsx` mengonfirmasi bahwa fitur PR #607–#610 sudah selaras byte-for-byte dan nol hardening Stage 1–7.1 (versioning arsip resmi, kerahasiaan cuti, `LikePattern`, Soft Forest UI) tergerus.

### C. Hasil Regresi Terarah di Worktree `b6ff389a`
- **PHP lint (`php -l`):** `AssetController.php`, `Asset.php`, `LeaveTypeController.php` -> 0 syntax error.
- **Backend PHPUnit (10/10 suites, 69/69 tests PASS, 697 assertions, 0 FAIL):**
  - `LeaveHolidayDurationTest` (1/1), `EmployeeLeaveRequestTest` (7/7), `AutoArchiveTest` (4/4), `Stage71ReleaseGateRemediationTest` (7/7), `Stage7ArchiveVersioningAndQueueSafetyTest` (3/3), `Stage7SuratTugasCutiConfidentialityTest` (2/2), `BmnLayoutAndSecurityRegressionTest` (31/31), `BmnMasterDataTest` (7/7), `TargetEnvironmentGuardAndMigrationSafetyTest` (3/3), `DrRecoveryReconciliationTest` (4/4).
- **Frontend:** `npx tsc --noEmit` exit `0`; `npx eslint` 4 file konflik/kritis exit `0`; `node tests/bmn-assets-ui.cjs` PASS; `node tests/bmn-detail-ui.cjs` PASS.
- **Mobile:** Tidak ada file tersentuh di `origin/production-server`; verifikasi Mobile repo utama (`npx tsc --noEmit` exit `0`, Jest `80/80` / `448/448` PASS) tetap valid.

### D. Catatan Penyelarasan Build Container Pasca-7.2 (Stage 7.3)
Pada Workstream `7.3`, ditemukan dan diperbaiki dua celah build container pada cabang kerja utama (tidak mengubah logika PR `#607`–`#610`, dan tidak menyentuh `production-server`):
1. `backend/.dockerignore` sebelumnya mengecualikan seluruh direktori `tests`, padahal `backend/Dockerfile` memanggil `php tests/Security/reverb-runtime.php` saat `docker build` — diperbaiki agar hanya mengecualikan `storage/e2e`, `tests/*`, `tests/Security/*`, dengan pengecualian `!tests/Security` dan `!tests/Security/reverb-runtime.php`.
2. `frontend/Dockerfile` tidak meneruskan build-arg `NEXT_BACKEND_INTERNAL_URL`, sementara `frontend/next.config.ts` menggabungkan `rewrites()` saat build-time dan mengisolasi mode `BKSDA_PRODLIKE_E2E_BUILD=1`. Kedua berkas telah diselaraskan dan lolos uji `prodlike-next-config.test.cjs` (`11/11 PASS`) serta image container `backend-prodlike` & `frontend-prodlike`.
3. Worktree terisolasi `E:\bksda-superapp-stage7-sync` (`chore/stage7-prod-sync-check`, mulai `b6ff389ad1141de7ab764535ec434763cab58b91` hingga Final Unified RC Commit), `production-server` lokal (`0f70a3139fb218953d6938cb8501ea13e449927f`), maupun remote `origin/production-server` (`3722a84a1e807b714255dffda4adea45f46c2476`) tetap terjaga tanpa `git push` maupun merge ke `production-server`.

### E. Penyatuan Stage 7 Unified Release Candidate (`7.1`–`7.7` + `DEC-01`–`DEC-07`)
Seluruh perubahan `7.3`–`7.7` bersama perbaikan `DEF-01`–`DEF-07` (`2026_11_27_000004`–`000006`, outbox DR & manifest generator, dual-interlock & session/epoch wipe, `BackfillArchiveDocuments` `OFFICIAL_STATUSES`, Dokploy/Nginx/Compose alignment, instrumentasi telemetri `stage7-prodlike-runner.cjs`, & disposable RustFS WORM probe) disatukan pada `E:\bksda-superapp-stage7-sync` (`chore/stage7-prod-sync-check`). Snapshot teraudit disimpan di luar repo agar `git_dirty: false`, dan eksekusi commit-bound regression dijalankan pada Layer 1–6 sebelum berhenti di Checkpoint Review #1 (`DR_INFRA_PENDING: OPEN` · `PRODUCTION DEPLOYMENT: NOT AUTHORIZED`).
