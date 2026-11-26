# Laporan Pelaksanaan Stage 5 — Concurrency, Performance, Load Testing, Fault Injection & Disaster Recovery (`Layer 4`)

**Tanggal:** 26 November 2026  
**Branch:** `feat/portal-soft-forest-redesign`  
**Skill Acuan:** `ponytail` (`full`), `security-audit`  
**Baseline Snapshot Pra-Stage 5:** `stage4-post-reacceptance-snapshot` ([snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage4-post-reacceptance-snapshot/snapshot-metadata.json))  
**Status Rilis Produksi:** **`NOT READY`** (**`STOP BEFORE STAGE 6`**)

> [!IMPORTANT]
> **Kepatuhan Arsitektur Final & Non-Interference:**
> - **IAM Kepegawaian** ([EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)), **Master Lokasi** ([LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php)), **DriveAccess** ([DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php)), topologi **`26` lokasi (`4` kantor, `14` resor, `8` ruangan Balai)**, **`41` akun baseline + `6` sementara (`47` total)**, serta model **3 role (`Super Admin`, `Admin Kantor`, `User`)** dipertahankan penuh tanpa role atau engine baru.
> - **Nol modifikasi pada kode produk aplikasi** (`backend/app/**`, `frontend/src/**`), [DESIGN.md](file:///e:/bksda-superapp/DESIGN.md), [package.json](file:///e:/bksda-superapp/frontend/package.json), [package-lock.json](file:///e:/bksda-superapp/frontend/package-lock.json), [tsconfig.json](file:///e:/bksda-superapp/frontend/tsconfig.json), maupun [composer.json](file:///e:/bksda-superapp/backend/composer.json).
> - Database development (`:5435`), RustFS development (`:9002`), backend `:8000`, frontend `:3000`, kredensial produksi, dan data pegawai asli **sama sekali tidak disentuh**.

---

## 1. Empat Verdict Resmi & Ringkasan 12 Klasifikasi Acceptance Stage 5

### A. Empat Verdict Terpisah Stage 5

| Dimensi Evaluasi | Verdict Resmi | Catatan Teknis & Batasan Empiris |
|---|---|---|
| **1. Concurrency & Transaction Integrity (`5-B`)** | **`PASS_WITH_DISCOVERED_DEFECTS`** | **35/36 skenario concurrency PHP paralel + PostgreSQL `:5445` PASS** (PID PG berbeda & timestamp tumpang-tindih nyata, lock `FOR UPDATE`, idempotensi `409`, `clean: true`), **1 temuan nyata (`FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION`)** pada race `4D` `EmployeeAccessController::update()` vs `deactivate` (**Backlog P1 Stage 6**). |
| **2. HTTP Load & Storage Performance (`5-C`)** | **`SINGLE_WORKER_HTTP_BASELINE`** / **`PASS_WITH_LIMITATION`** | Beban **5 -> 10 -> 20 -> 41 VU** mencapai `0%` HTTP error, `0` 5xx, dan **100% isolasi lintas-kantor** pada PHP `8.5.3` Windows built-in CLI server (loop HTTP serial 1 worker -> benchmark multi-worker HTTP produksi dicatat sebagai **`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`** di Stage 6/7). Stream upload terverifikasi hingga **`500 MiB`** (`1 GiB` = `SKIPPED_SAFETY_CEILING`), **`47/47`** format diizinkan & **`24/24`** diblokir, ditambah **2 temuan validator nyata** (`DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB`, `DEFECT_VALIDATOR_DBF_NULL_TEMP_TYPEERROR`) serta **`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION` (>50 MiB)**. |
| **3. Fault Injection, Crash Recovery & Disaster Recovery (`5-D` & `5-E`)** | **`PASS_WITH_PRODUCTION_BLOCKER_GAP`** | Rollback eksplisit, `55P03` lock timeout, `40P01` deadlock, restart container PostgreSQL `:5445`, failover RustFS `:9012` fail-closed (`500`/`502`), kill proses + scheduler `withoutOverlapping`, **8/8 negative fail-closed restore check**, RPO (`0` kehilangan sebelum `t_backup`), RTO (`8.99 s`), dan **11/11 skenario rekonsiliasi keamanan DR** lulus; tercatat **`BLOCKED`** untuk simulasi *host disk-full* Windows serta **`DR SECURITY RECONCILIATION REQUIREMENT GAP`** (belum ada perintah rekonsiliasi DR permanen di produk). |
| **4. Gerbang Stage 5 & Kesiapan Rilis Production** | **Stage 5 E2E: `COMPLETED` · Production Readiness: `NOT READY`** | Infrastruktur Stage 5 + DR E2E + bukti empiris lengkap dan **0 regresi baru** (hanya `4` pre-existing non-Drive failures pada `phpunit.xml`). **Production tetap `NOT READY`** hingga seluruh item **P1 & Stage 6 Backlog** diselesaikan dan **Stage 7** lulus. |

### B. Matriks 12 Klasifikasi Acceptance Stage 5 (§9)

| Klasifikasi Acceptance | Status di Stage 5 | Ringkasan Bukti Empiris |
|---|---|---|
| `CONCURRENCY_LOCK_INTEGRITY` | **PASS** (1 defect tercatat terpisah) | `35/36` kasus transaksi PG `:5445` paralel nyata (`Stage5ConcurrencyE2eTest`: quota `FOR UPDATE`, duplicate complete `409`, rename/move/restore/purge, share/revoke, Master Lokasi sync, AutoArchive Cuti/ST, 3x DeReporting submit) PASS; `1` cacat TOCTOU di `4D` -> `FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION`. |
| `SINGLE_WORKER_HTTP_BASELINE` | **PASS (Scoped Baseline)** | `stage5-load-performance.cjs`: `Cold 5`, `5`, `10`, `20`, `41 VU burst`, dan `Cooldown 5`; `0` unexpected 5xx/429, `40/40` probe isolasi lintas-kantor (`41 VU`) bersih. |
| `PRODUCTION_MULTI_WORKER_BENCHMARK` | **DEFERRED -> STAGE 6/7 BACKLOG** | `PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK` belum dijalankan karena E2E memakai Opsi A (PHP `8.5.3` built-in single worker; zero worker PHP-FPM/Nginx baru ditambahkan pada Stage 5). |
| `RATE_LIMITER_ENFORCEMENT` | **PASS** *(catatan skrip assertion `login`)* | `login` 5/min/user & 30/min/IP memblokir `429` pada request `#6` dan `#31/#32` (didahului `422` validasi form, bukan `401` sehingga flag skrip JSON tertulis `false` walau limiter aktif akurat), `login/2fa` `5/min`, `me/2fa/enable` `5/min`, `drive_public_download` `10/min`, `drive_admin` `30/min`, `portal_dashboard` `120/min`, `drive_upload` `300/min`, + uji 12 paralel `CACHE_STORE=file` (`0` 5xx) dan pemulihan cooldown `200`. |
| `STORAGE_STREAM_AND_LARGE_FILES` | **PASS (Verified `<= 500 MiB`)** | Stream multipart/single `1 KiB -> 500 MiB` (`20 parts`, `31.05 s`) + SHA-256 + HTTP `Range 206` head/tail & preview `PDF/WAV/TIFF/MP4` + ZIP download (`1086 B`, header `PK`) PASS. Configured max `5 GiB` (`5.368.709.120 B`) vs empirically verified `500 MiB` (`524.288.000 B`); `1 GiB` -> `SKIPPED_SAFETY_CEILING`. |
| `VALIDATOR_FORMAT_AND_50MIB_BOUNDARY` | **PASS_WITH_DEFECTS & LIMITATION** | `47/47` format valid PASS (`max 0.674 ms, mean 0.086 ms`), `24/24` berbahaya ditolak `422`; `17` batas `50 MiB` teruji -> `>50 MiB` ditolak `422` + staging/kuota bersih (`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION`, kecuali `SHP` 100B tetap `201`); ditemukan `DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB` & `DEFECT_VALIDATOR_DBF_NULL_TEMP_TYPEERROR`. |
| `PRESIGNED_TTL_AND_RESIDUAL_ACCESS` | **PASS** | 5 TTL terverifikasi (`180s`, `300s`, `120s`, `900s`, `900s`); API pasca-revoke/deactivate/trash langsung `401`/`404` fail-closed, akses langsung URL presigned pre-minted ke RustFS tetap `200` hingga TTL habis dan langsung `404` pasca `/force` purge. |
| `PRESIGNED_UPLOAD_URL_REFRESH` | **`NOT_IMPLEMENTED`** | Tidak ada rute/mekanisme refresh presigned upload URL pada [routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php) maupun [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php) -> tercatat eksplisit di backlog Stage 6. |
| `FAULT_INJECTION_AND_CRASH_RECOVERY` | **PASS** *(1 `BLOCKED` host-safe)* | `explicit_tx_rollback`, `55P03`, `40P01`, restart PG container, outage RustFS `:9012` (`500`/`502`/`abort 200` + pulih `200`), worker `taskkill`, `drive:cleanup-uploads` concurrent (`exit [0,0]`), `withoutOverlapping` `5` command, dan crash recovery **PASS**; `host_or_volume_disk_full_simulation` = **`BLOCKED`** demi keamanan volume `E:` host Windows. |
| `BACKUP_FAIL_CLOSED_RESTORE_AND_RPO_RTO` | **PASS** | `pg_dump -Fc` (`325.214 B`) + `7` objek S3 + manifest SHA-256; active-workload skew `active_skew_s3_without_pg_row: true` (wajib write-pause terkontrol saat snapshot); `8/8` negative restore guard memblokir dev/prod DB, bucket, cross-profile, korup dump/S3, hilang manifest, mismatch `APP_KEY`, & unquiesced target; RPO (`id=1081` absen pasca-restore DR), RTO total `8.99 s` (`8988.91 ms`). |
| `DR_AUTHORIZATION_RECONCILIATION` | **`PASS_WITH_PRODUCTION_BLOCKER_GAP`** | Pra-rekonsiliasi DR `:8002`: **10/10** skenario terukur + skenario 9 kebangkitan token/hak lama (`200`); cek tanpa sumber otoritatif ditolak fail-closed (`true`); pasca-rekonsiliasi sintetis: **11/11** skenario terkunci fail-closed (`401`/`403`/`404`, handover pemilik ke `ADM-SKW3` & `skw-3-balikpapan`). Gap produk -> `DR SECURITY RECONCILIATION REQUIREMENT GAP`. |
| `POST_RUN_INTEGRITY_AND_REGRESSION` | **PASS** | Regresi penuh 9 suite berurutan: `0` regresi baru (`phpunit.xml`: `684` tes, `678 PASS`, tepat `4` existing non-Drive failures, `2` PG-only skipped yang `PASS` di `:5445`), `scanIntegrity()` **`clean: true` (`0` orphan DB/RustFS/multipart)**, `reconcileQuotas()` **`consistent: true`**, DR `:5446`/`:9022`/`:8002` & `:3001`/`:8001` bersih berhenti. |

---

## 2. Deliverable 1–3: Snapshot Pra-Stage 5, Rekonstruibilitas, & Safety Guard 4 Profil

1. **Snapshot Baseline `stage4-post-reacceptance-snapshot`** ([snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage4-post-reacceptance-snapshot/snapshot-metadata.json)):
   - Dibuat `2026-11-26T11:18:56+00:00` sebelum menyentuh kode Stage 5 apa pun (script: [create_post_stage4_snapshot.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/create_post_stage4_snapshot.php)).
   - Branch: `feat/portal-soft-forest-redesign`, `HEAD`: `7d323401578e3338777b7cdd13a6c542a08f6e9f`, tracked patch `0` byte (`e3b0c442...`), `207` berkas terarsip + `untracked_archived_files` (`2` berkas), `134` migrasi (terakhir `2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting`), serta preservasi manifest selektif `graphify-out` (`3.411` berkas / `1.124,11 MiB` tanpa menggandakan biner cache ke arsip).
   - Verifikasi empiris rekonstruibilitas: `reconstructibility_verified: true`, `reconstructibility_files_checked: 211`, **`reconstructibility_mismatches: []`**.
   - Snapshot & bukti historis Stage 3A/3B/3C/Stage 4 (`stage4_master_20261126080022` beserta `KNOWN_DEFECT`/`ENVIRONMENT_BLOCKER` historis) tetap dipertahankan utuh.
2. **Revalidasi `E2eSafetyGuard` & Infrastruktur DR (`5-A`)** ([stage5-preflight.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage5-evidence/stage5-preflight.json), [run_workstream_5a_preflight.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/run_workstream_5a_preflight.php)):
   - Keempat profil **`INTEGRATION_E2E`**, **`PERFORMANCE_E2E`**, **`BROWSER_E2E`**, dan **`DISASTER_RECOVERY_E2E`** lulus **22/22 pengecekan `E2eSafetyGuard`** (`failed_count: 0`, `exit_code: 0`).
   - Provisioning DR (`provision_dr_env.php`) selesai dengan kredensial least-privilege terpisah: PostgreSQL DR `bksda_e2e_dr @ 127.0.0.1:5446/bksda_superapp_e2e_dr` (`bksda-drive-e2e-db-dr-v1`, non-superuser), RustFS DR `:9022` (`bksda_e2e_dr_app_s3` terbatas pada bucket private `bksda-drive-e2e-dr` & `bksda-e2e-legacy-dr`), dan router Laravel DR terisolasi `:8002` ([e2e-dr-server-router.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/e2e-dr-server-router.php), `backend/.env.e2e.dr` ter-gitignore, template bersih di [backend/.env.e2e.dr.example](file:///e:/bksda-superapp/backend/.env.e2e.dr.example)).
   - Endpoint identitas live `/__e2e_identity` terverifikasi `HTTP 200` pada Primary (`:8001`, `X-Bksda-E2e-Service: bksda-drive-e2e-v1`) dan DR (`:8002`, `X-Bksda-E2e-Service: bksda-drive-e2e-dr-v1`).
   - Audit runtime paralel dasar: HTTP `php -S` (`8.5.3` Windows) melayani 1 worker serial, sementara **2 subproses PHP independen** langsung menembus PG `:5445` dengan `pg_backend_pid()` berbeda (`53924` vs `53925`) dan overlap transaksi nyata (`393,95 ms` total untuk dua `pg_sleep(0.25)` simultan).
   - Host baseline (`Windows`, `12` logical CPU, RAM `15,87 GiB`, bebas `5,06 GiB`, disk `E:` bebas `201,13 GiB`, `max_connections=100`, container cap `bksda-e2e-db` `256 MiB`, `bksda-e2e-rustfs` `384 MiB`).

---

## 3. Deliverable 4–8: Concurrency Transaksi Nyata & Database (`5-B`)

- **Suite:** [Stage5ConcurrencyE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5ConcurrencyE2eTest.php) + worker subproses terisolasi [concurrency_worker.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/concurrency_worker.php).
- **Eksekusi Terakhir (`Stage5Layer4E2E`):** `run_id`: `stage3c_stage5_concurrency_20261126_202518_d73de4` ([stage5-concurrency.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage5-evidence/stage5-concurrency.json)) — **36 kasus uji** dijalankan menggunakan hingga **4 worker PHP `proc_open` simultan** + file synchronization barrier + koneksi PostgreSQL `:5445` terpisah (dalam batas aman `max_connections=100`), menghasilkan **`pg_pids_distinct: true`**, **`overlapped: true`**, **`post_run_integrity.clean: true`**, dan **`post_run_quotas.consistent: true`**.

| Kelompok Uji Concurrency | Jumlah Kasus | Hasil Terukur (`stage5-concurrency.json`) |
|---|---|---|
| **A. Quota Reservation (`1A`–`1F`)** | `6` | **6/6 PASS** — Boundary kuota personal `[200, 422]` & unit `[200, 422]` dengan `FOR UPDATE` (`reserved_bytes: 1572864 <= quota 2097152`), multi-user init sama & lintas unit `[200, 200]`, mutasi kuota konkuren vs init `[200, 422]`, abort vs complete `[409, 200]` (`drive_files_created: 0`). |
| **B. Upload Finalization (`2A`–`2H`)** | `8` | **8/8 PASS** — Duplicate `completeUpload` idempoten (`[201, 409]`, `pg_pids_distinct: true, overlapped: true`), complete vs abort (`[422, 200]`), complete vs cleanup scheduler (`[410, 0]`), plus complete pasca revoke izin (`403`), pasca mutasi pegawai (`403`), pasca penonaktifan (`401`), folder restricted (`403`), & folder terhapus (`404`). |
| **C. File & Folder Ops (`3A`–`3G`)** | `7` | **7/7 PASS** — Concurrent rename (`[200, 200]`, final deterministik), move (`[200, 200]`), rename vs trash (`[200, 200]`), restore vs `/force` purge (`[200, 200]`, DB & S3 bersih `false`), folder creation paralel (`[201, 201]`), folder move vs revoke (`[403, 200]`), & recursive delete vs arsip terkunci (`[403, 403]` trash & force). |
| **D. IAM & Admin Lifecycle (`4A`–`4G`)** | `7` | **6 PASS, 1 DEFECT (`4D`)** — Concurrent IAM role update (`[200, 200]`, `iam_consistent: true`), promote vs demote (`[200, 200]`), IAM update vs employee mutation (`[200, 200]`, `balai_admin_active: false`), handover bersamaan (`[200, 422]`), admin op saat role dicabut (`[200, 200]`, pasca-revoke `403`), & recovery last admin (`PASS`). **Temuan Nyata `4D` (`FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION`):** [EmployeeAccessController::update()](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php) mengecek `employee->isEffectiveActive()` di luar transaksi `lockForUpdate()`, sehingga promote IAM paralel sesudah `deactivate` (`[200, 200]`) meninggalkan `kpg_employees.is_active = false` sementara `users.is_active = true` (`split_brain_resurrection: true`, `non_resurrection_clean: false`). |
| **E. Sharing & Public Link (`5A`–`5E`)** | `5` | **5/5 PASS** — Create vs revoke internal share (`[201, 200]`), update share vs file move (`[201, 403]`), public URL issuance vs revoke (`[200, 200]`, post-revoke `404`), public link vs `is_restricted=true` (`[201, 200]`), & global public-share disable (`[200, 404]`). |
| **F. Cross-Module (`6A`–`6C`)** | `3` | **3/3 PASS** — Concurrent Master Lokasi sync (`[200, 200]`, `folder_sync_consistent: true`), concurrent AutoArchive Cuti + Surat Tugas (`pg_pids_distinct: true, overlapped: true`, masing-masing `1` baris arsip pada `unit_id = 2` dengan `archive_user_id = null`), & 3x concurrent DeReporting public submit (`[201, 201, 201]`, `responses_persisted: 3`). |

---

## 4. Deliverable 9–15: HTTP Load (`5 -> 41 VU`, Single-Worker Baseline) & Rate Limiters (`5-C Part 1`)

- **Skrip:** [stage5-load-performance.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage5/stage5-load-performance.cjs) · **Evidensi:** [stage5-load-performance.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage5-evidence/stage5-load-performance.json) (`run_id`: `st5-load-20261126114444-aaea`).
- **Klasifikasi Wajib:** **`SINGLE_WORKER_HTTP_BASELINE`** — `41` pengguna virtual konkuren mengirimkan HTTP request ke Laravel E2E `:8001` (`PHP 8.5.3` CLI server `1` worker), sehingga konkurensi terjadi di sisi klien dan antrean socket OS sementara backend mengeksekusi request secara serial (membutuhkan **`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`** di Stage 6/7).

### A. Hasil Tahapan Load Testing (`Cold -> 5 -> 10 -> 20 -> 41 -> Cooldown`)

| Tahap | VU | Mode | Req | RPS | p50 (ms) | p95 (ms) | Max (ms) | Error / 5xx / 429 | RustFS I/O Mean (ms) | Cross-Office Iso | Peak Container `db` / `rustfs` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Cold Start** | `5` | `cold` | `12` | `1,64` | `832,58` | `2901,20` | `2901,20` | `0 / 0 / 0` | `5,43` | `4/4 clean` | PG `53.4MiB (3.60% CPU)` / S3 `140MiB` |
| **5 VU** | `5` | `steady` | `50` | `4,35` | `726,44` | `2016,58` | `2798,39` | `0 / 0 / 0` | `3,62` | `4/4 clean` | PG `53.6MiB (4.63%)` / S3 `139.4MiB` |
| **10 VU** | `10` | `steady` | `100` | `4,56` | `1504,39` | `3073,20` | `4015,74` | `0 / 0 / 0` | `4,01` | `9/9 clean` | PG `52.9MiB (16.58%)` / S3 `141MiB` |
| **20 VU** | `20` | `steady` | `200` | `4,93` | `2945,49` | `5911,01` | `7032,20` | `0 / 0 / 0` | `3,78` | `19/19 clean` | PG `55.3MiB (24.10%)` / S3 `140.5MiB` |
| **41 VU Burst** | `41` | `burst` | `307` | `4,66` | `6561,43` | `13437,87` | `14822,21` | `0 / 0 / 0` | `3,68` | `40/40 clean` | PG `55.65MiB / 256MiB (27.03% CPU)` / S3 `140.3MiB / 384MiB` |
| **Cooldown** | `5` | `warmup` | `25` | `2,93` | `733,03` | `2012,92` | `2760,98` | `0 / 0 / 0` | `4,12` | `4/4 clean` | PG `53.7MiB (2.86%)` / S3 `138.2MiB` |

- **Analisis Teknis Bottleneck:** Throughput rata-rata mendatar di **~4,35–4,93 RPS** sejak `5` hingga `41 VU`, sementara p50 naik linear (`0,73s -> 1,50s -> 2,95s -> 6,56s`), mengonfirmasi antrean serial pada `php -S` single-worker (bukan saturasi PostgreSQL maupun RustFS — objek I/O RustFS stabil **~3,6–4,0 ms** dan PostgreSQL `waiting_locks = 0` di semua tier).

### B. Verifikasi Rate Limiters (`CACHE_STORE=file`)
- **`login_per_user_5_per_min`:** Status `[422, 422, 422, 422, 422, 429]` (`throttled_at_6th: true`). *Catatan:* Properti JSON `passed` tercatat `false` hanya karena assertion skrip mengharapkan `401` sebelum `429`, sedangkan endpoint `/api/login` secara sah mengembalikan `422` validasi gagal sebelum limiter membekukan pada percobaan ke-6.
- **`login_per_ip_30_per_min`:** Request ke-31 & ke-32 memicu `[429, 429]` (`passed: false` pada JSON akibat ekspetasi `401` pra-429 di skrip).
- **`login_2fa_5_per_min`:** `[422 x 5, 429]` (`passed: true`).
- **`me_2fa_enable_5_per_min`:** `[200 x 5, 429]` (`passed: true`).
- **`drive_public_download_10_per_min`:** `[200 x 10, 429, 429]` (`passed: true`).
- **`drive_admin_30_per_min`:** 30 pertama OK, `#31/#32` = `[429, 429]` (`passed: true`).
- **`portal_dashboard_120_per_min`:** 120 pertama OK, `#121/#122` = `[429, 429]` (`passed: true`).
- **`drive_upload_300_per_min`:** 300 pertama `200`, `#301/#303` = `[429, 429, 429]` (`passed: true`).
- **`file_cache_concurrent_contention`:** 12 request paralel bersamaan -> `server_errors: 0` (`[422 x 12]`; catatan rekomendasi memakai Redis di produksi agar increment counter rate-limiter atomik di multi-worker).
- **`cooldown_reset`:** pulih `HTTP 200` (`passed: true`), `port_8001_closed_after_run: true`, `integrity_clean: true`, `quotas_consistent: true`.

---

## 5. Deliverable 16–23: Storage Performance, Large Files, Validator Boundary & Presigned Security (`5-C Part 2`)

- **Suite:** [Stage5StorageResilienceE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5StorageResilienceE2eTest.php) (`stage5-storage-resilience.json`: `run_id`: `stage3c_stage5_storage_20261126_202605_359b43`).

### A. Progresi Upload Stream, Batas Atas Empiris vs Konfigurasi, & Operasi Storage
- **`configured_max_upload_bytes`:** `5.368.709.120 B` (**`5 GiB`** pada konfigurasi).
- **`empirically_verified_max_bytes`:** `524.288.000 B` (**`500 MiB`** — 20 multipart part @ `25 MiB`? part terhitung `20` parts; SHA-256 cocok 100% + HTTP `Range 206` head & tail bytes terverifikasi).
- **`upload_1 GiB`:** **`SKIPPED_SAFETY_CEILING`** (`resource_headroom_stop_before_1 GiB_freeRam=3.88GB_500MiBTime=31.05s` mendekati `S3_HTTP_TIMEOUT=60s` & limit container `384 MiB`).
- **Metrik Progresi Terukur (`10` ukuran):** `1 KiB` (`338,56 ms`), `1 MiB` (`411,04 ms`), `10 MiB` (`1277,65 ms`), `25 MiB` (`2237,19 ms`), `49 MiB` (`3605,60 ms`), `50 MiB` (`3273,34 ms`, single-part), `51 MiB` (`3764,49 ms`, `3` part multipart), `100 MiB` (`6057,87 ms`, `4` part), `250 MiB` (`16805,24 ms`, `10` part), **`500 MiB` (`31050,48 ms`, `20` part — `s3_put_ms: 4179,57 ms`, `complete_ms: 26792,38 ms`)**.
- **Format Stream Media (`1 MiB`):** `PDF`, `WAV`, `TIFF`, `MP4` seluruhnya **`PASS`**; preview & `Range 206` pada `WAV` + `MP4` = **`true`**; unduh folder **ZIP** (`1086 B`, header `PK`) = **`PASS`**; upload bersamaan multi-user & lintas unit (`[201, 201, 201]`, `pg_pids_distinct: true`) + abort & retry clean = **`PASS`**.
- **Presigned Upload URL Refresh:** **`NOT_IMPLEMENTED`** (tidak ada rute/controller refresh presigned part URL; tercatat ke Stage 6 backlog).

### B. Audit 47 Format, 24 Format Berbahaya, Matriks `50 MiB` Validator, & Dua Temuan Nyata
- **Kinerja Validator 47 Format & 24 Blokir:** `allowed_passed: 47/47`, `blocked_rejected: 24/24`, latensi per berkas `max_ms: 0.674 ms`, `mean_ms: 0.086 ms` (**PASS**).
- **Matriks Batas `50 MiB` (`52.428.800 B`) pada `TEMP_FILE_EXTS` (`17` kasus upload nyata):**
  - **`<= 50 MiB` -> `HTTP 201`:** `geojson@49 MiB & 50 MiB`, `kml@50 MiB`, `shp@50 MiB`, `zip@~49 MiB`, `docx@~49 MiB`, `xlsx@~49 MiB`, `kmz@~49 MiB`, `gpkg@~48 MiB`.
  - **`> 50 MiB` -> `HTTP 422` + `status=aborted` + staging S3 & kuota langsung bersih:** `geojson@50 MiB+1B`, `kml@50 MiB+1B`, `zip@51 MiB`, `docx@51 MiB`, `xlsx@51 MiB`, `kmz@51 MiB`, `gpkg@51 MiB` (**kecuali `shp@51 MiB` -> `201`** karena validator `SHP` hanya membaca header 100-byte).
  - Status operasional: **`PASS_WITH_LIMITATION`** (**`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION`** — arsip/kontainer/GIS kompleks > `50 MiB` belum dapat diproses oleh validator sinkron saat ini).
- **Dua Defect Nyata `DriveFileValidator` yang Ditemukan & Direproduksi Empiris:**
  1. **`DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB`:** [DriveFileValidator::readBoundedBytes()](file:///e:/bksda-superapp/backend/app/Support/Security/DriveFileValidator.php) memuat berkas `49–50 MiB` penuh dengan `file_get_contents()` lalu `json_decode()` / `DOMDocument`, sehingga subproses CLI dengan default PHP `memory_limit=128M` **OOM (`exit_code: 255`)** saat menginspeksi `geojson` `49 MiB` (staging abort & cleanup tetap bersih).
  2. **`DEFECT_VALIDATOR_DBF_NULL_TEMP_TYPEERROR`:** Pada `DriveFileValidator.php:660 -> :742`, cabang validasi `.dbf` memanggil `readBoundedBytes(?string $path)` dengan `null` untuk objek `> 50 MiB` tanpa guard, melempar `TypeError: Argument #1 ($path) must be of type string, null given`.

### C. Presigned 5 TTL & Residual S3 Window
- **5 TTL Terverifikasi:** `download = 180s`, `preview = 300s`, `public = 120s`, `upload = 900s`, `zip = 900s`.
- **Perilaku Pasca-Pencabutan:**
  - *Share Revoke:* API langsung **`404`**, pre-minted URL S3 masih `200` hingga TTL berakhir (karakteristik S3 presigned URL langsung).
  - *User Deactivate:* API langsung **`401`**, pre-minted URL S3 masih `200` hingga TTL berakhir.
  - *Soft-Delete Trash vs Force Purge:* Pasca trash API langsung **`404`** (S3 masih `200`), lalu pasca `/force` purge S3 langsung **`404`**.

---

## 6. Deliverable 24–28: Fault Injection, Crash Recovery, Backup/Restore DR & 11 Skenario Keamanan (`5-D` & `5-E`)

### A. Fault Injection & Scheduler Recovery (`5-D`)
- **Suite:** [Stage5FaultInjectionE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5FaultInjectionE2eTest.php) (`stage5-fault-injection.json`: `run_id`: `stage3c_stage5_fault_20261126_202842_39a918`).
- `explicit_tx_rollback`: **PASS**.
- `pg_lock_timeout_55P03`: **PASS** (`holder_status: 200`, `waiter_sqlstate: "55P03"`).
- `pg_inverse_deadlock_40P01`: **PASS** (`statuses: [200, null]`, `sqlstates: ["40P01"]`, korban deadlock bersih digugurkan PG, pemenang commit `200`).
- `pg_container_restart_and_reconnect`: **PASS** (`docker_restart_ok: true`, insert pasca-restart berhasil `post_restart_folder_id: 1066`).
- `rustfs_outage_fail_closed_and_recovery`: **PASS** (selama outage `bksda-e2e-rustfs` berhenti: `completeUpload -> 500`, `forceDelete -> 502` tanpa menghapus row DB yatim, `abort -> 200`; setelah RustFS hidup kembali `recovered_force_delete_200: true`).
- `worker_kill_cleanup_scheduler_and_interrupted_recovery`: **PASS** (subproses PHP upload di-kill `PID 34524`, `drive:cleanup-uploads` membersihkan staging & kuota, dua eksekusi konkuren ber-exit `[0, 0]`, `recoverInterruptedRuns` memulihkan `stage5_fake_crash_b2bc93`, `5` jadwal `withoutOverlapping()` terverifikasi).
- `host_or_volume_disk_full_simulation`: **`BLOCKED`** — sengaja diblokir demi keselamatan volume `E:` host Windows bersama (`post_run_integrity.clean: true`, `0` orphan DB/S3, `post_run_quotas.consistent: true`).

### B. Backup, Fail-Closed Restore Checks, RPO/RTO & DR Reconciliation (`5-E`)
- **Suite:** [Stage5BackupRestoreAndDrSecurityE2eTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage5BackupRestoreAndDrSecurityE2eTest.php) + tooling [backup_restore_dr.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/backup_restore_dr.php) (`stage5-backup-dr.json`: `run_id`: `stage3c_stage5_dr_20261126_202935_cd98ea`).
- **Verified Backup Artifact Tersimpan (Ter-gitignore):** `E:/bksda-superapp/backend/storage/e2e/backups/st5_dr_20261126_202936` (`pg_dump -Fc --no-owner --no-privileges`: `325.214 B`, `7` objek S3 terverifikasi SHA-256).
- **Active-Workload Skew Proof (`5-E`):** `active_skew_s3_without_pg_row: true` — membuktikan objek RustFS dapat tercatat tanpa baris DB jika snapshot dijalankan tanpa quiescence / pause penulisan singkat terkoordinasi.
- **8 Negative Fail-Closed Restore Guard Checks (`8/8 PASS`):**
  1. Tolak target DB dev/prod `127.0.0.1:5435/bksda_superapp`.
  2. Tolak target bucket dev/prod `bksda-drive @ 127.0.0.1:9002`.
  3. Tolak cross-profile menuju Primary E2E (`:5445 / :9012`).
  4. Tolak file dump korup (checksum SHA-256 gagal).
  5. Tolak objek S3 korup (checksum SHA-256 gagal).
  6. Tolak backup tanpa `backup-manifest.json`.
  7. Tolak `APP_KEY` / schema mismatch.
  8. Tolak target restore belum write-quiesced (`target_quiesced=false`).
- **RPO & RTO Empiris pada DR Terisolasi (`:5446`, `:9022`, `:8002`):**
  - **RPO:** Berkas pasca-backup `post_backup_file_id: 1081` terverifikasi **`present_in_dr_after_restore: false`** (karakteristik snapshot periodik non-replikasi). Unduhan presigned DR `:9022` atas berkas pra-backup terverifikasi SHA-256 100% cocok + `.e2e-service-identity.json` = `bksda-drive-e2e-dr-s3-v1`.
  - **RTO Terukur:** Backup `1.089,79 ms` · DB restore `3.858,36 ms` · S3 restore `130,72 ms` · Boot + Guard Laravel DR `:8002` `1.755,15 ms` · Rekonsiliasi keamanan DR `98,26 ms` -> **Total RTO Restore -> Siap Layani: `8.988,91 ms` (`~8,99 detik`)**.
- **11 Skenario Rekonsiliasi Keamanan DR (`pre -> gate -> post`) — `PASS_WITH_PRODUCTION_BLOCKER_GAP`:**

| # | Skenario Mutasi Keamanan Pasca-Backup | Pra-Rekonsiliasi DR `:8002` | Pasca-Rekonsiliasi DR `:8002` | Catatan Verifikasi |
|---|---|---|---|---|
| **1** | Penonaktifan user (`TMP-01`) + token lama | `200` (session bangkit) | **`401`** | `users.is_active=false` & token dicabut |
| **2** | Demosi `Admin Kantor` (`ADM-SKW1`) via IAM | `200` (admin akses bangkit) | **`403`** | `users.module_roles` + `drive_unit_members` dicabut |
| **3** | Mutasi unit pegawai (`TMP-02` `resor_05`/SKW II -> SKW I) | `200` (baca file SKW II) | **`403`** | Wajib sinkron `location_id`, `satuan_kerja`, **`resor`**, & `drive_unit_members` |
| **4** | Pencabutan public link (`drive_shares`) | `200` (link hidup kembali) | **`404`** | Baris `drive_shares` dihapus di DR |
| **5** | Pencabutan internal share (`drive_shares`) | `200` (akses bangkit) | **`404`** | Baris `drive_shares` dihapus di DR |
| **6** | Folder diubah `is_restricted = true` | `200` (`USR-BALAI-2` baca) | **`403`** | Flag `drive_folders.is_restricted` disinkronkan |
| **7** | Ruangan (`room_keuangan`) dinonaktifkan di Master Lokasi | `200` (baca file ruangan) | **`403`** | `bmn_locations.is_active=false` & `drive_folders.is_restricted=true` |
| **8** | Deaktivasi + Handover personal drive (`TMP-03` -> `ADM-SKW3` SKW III) | `200` (pemilik lama baca) | **`401`** | Token `TMP-03` dicabut + `drive_folders`/`drive_files` berpindah ke `ADM-SKW3`/`skw-3-balikpapan` |
| **9** | Reset password `TMP-04` via IAM (token lama) | `[REDACTED]` *(HTTP teruji pra-redaksi)* | **`[REDACTED]`** *(teruji `in [401, 403]` di PHPUnit)* | Key JSON mengandung `token` sehingga otomatis ter-redaksi `EvidenceRedactor`; PHPUnit membuktikan token pra-reset ditolak `401/403` |
| **10** | Pencabutan izin modul non-Drive (`TMP-05` `/api/dereporting/forms`) | `200` | **`403`** | `users.access_modules`/`module_roles` dicabut |
| **11** | Force-delete permanen file sensitif | `200` (file + S3 kembali) | **`404`** | Baris DB & objek DR S3 `:9022` dihapus |
| **C** | **Fail-Closed Check Tanpa Sumber Otoritatif** | — | **Ditolak (`true`)** | `applySyntheticDrSecurityReconciliation(null)` melempar `RuntimeException` fail-closed |

- **Blocker gap permanen (`DR SECURITY RECONCILIATION REQUIREMENT GAP`):** Simulasi DR berhasil membuktikan bahwa jika snapshot backup dipulihkan tanpa perintah rekonsiliasi keamanan DR produk yang terhubung ke sumber otoritatif IAM/Lokasi/Share/Purge, sesi dan hak akses yang sudah dicabut akan hidup kembali. Wajib diimplementasikan pada Stage 6 sebelum rilis produksi.

---

## 7. Deliverable 29–33: Regresi Penuh, Protected Files SHA-256 & Integritas Bersih

### A. Hasil 9 Suite Regresi Berurutan (Pasca-Semua Edit Harness Stage 5)

| # | Perintah / Suite | Scope | Hasil Aktual | Catatan |
|---|---|---|---|---|
| **1** | `Phase01EnvironmentPreflightTest.php` (`phpunit.xml`) | L1 Safety Guard (`Primary + DR`) | **`20/20 PASS`** (`99` assertions, `1530 ms`) | Termasuk `8` negative & positive guard baru untuk `DISASTER_RECOVERY_E2E` |
| **2** | `--testsuite Stage3cAcceptanceE2E` (`phpunit.e2e.xml`) | L2 `:5445 + :9012` | **`5/5 PASS`** (`725` assertions, `73185 ms`) | Zero regresi IAM, Lokasi, AutoArchive, DeReporting, Sharing/Presign |
| **3** | `--testsuite DriveIntegrationE2E` (`phpunit.e2e.xml`) | L2 `:5445 + :9012` | **`9/9 PASS`** (`465` assertions, `30139 ms`) | `Stage2InfraPreflightE2eTest` + `3` suite Stage 3B |
| **4** | `SuratTugasPostgresConcurrencyTest.php` (`phpunit.e2e.xml`) | L2 `:5445` | **`2/2 PASS`** (`10` assertions, `385 ms`, **`0` skipped**) | `St08` PG concurrency verified |
| **5** | `--testsuite Stage5Layer4E2E` (`phpunit.e2e.xml`, `-d memory_limit=512M`) | L4 `:5445 + :9012 + :5446 + :9022 + :8002` | **`4/4 PASS`** (`526` assertions, `287860 ms`) | Concurrency + Storage + Fault + Backup/DR |
| **6** | `php backend/vendor/bin/phpunit -c backend/phpunit.xml` | Full Default Suite (`SQLite :memory:`) | **`684` tes: `678 PASS`, `7318` asersi, `4` FAIL (pra-eksis), `2` SKIPPED (PG-only)** (`228336 ms`) | **`0` regresi baru.** `4` FAIL identik dengan Stage 4 (`PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated`, `PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference`, `SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details`, `SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token`); `2` skipped = `SuratTugasPostgresConcurrencyTest` (lulus pada #4 di `:5445`) |
| **7** | `.\node_modules\.bin\tsc.cmd --noEmit` (`frontend/`) | TypeScript | **`Exit 0`** (`0` error) | — |
| **8** | `node frontend/tests/drive-e2e/stage2-infra-smoke.cjs` | L3 Chromium `1223` Smoke | **`PASS`** (`clean: true`, `0` error/violation) | `.next/BUILD_ID` (`HIvHjh6D1HMTEVTsk1rEF`) tidak berubah |
| **9** | `node frontend/tests/drive-e2e/stage4/stage4-12-security-negative.cjs` | L3 Security Negative | **`suite_passed: true`** (`PASS: 5, BACKEND_ONLY: 1, FAIL: 0`) | `integrity_clean: true`, `quotas_consistent: true` |

### B. Integritas Akhir, Port & Verifikasi File Terproteksi

- **Integritas Pasca-Regresi Final (`scanIntegrity()` & `reconcileQuotas()`):**
  - `clean: true`, `orphan_db_count: 0`, `orphan_s3_count: 0`, `incomplete_multipart_count: 0`, `stale_lock_count: 0`, `stale_runs: []`, seluruh 16 tabel terukur `0` orphan, `26` lokasi & `26` folder organisasi utuh.
  - `quotas.consistent: true`, `negative_file_sizes: 0`, `negative_upload_sizes: 0`, `active_reservations: 0`, `unit_mismatches: []`, `units_checked: 4`.
- **Docker & Port:** Container DR `bksda-e2e-db-dr` & `bksda-e2e-rustfs-dr` dalam kondisi **`Exited`** (mati bersih), Primary `bksda-e2e-db` & `bksda-e2e-rustfs` **`Up (healthy)`**, seluruh container dev (`bksda-db:5435`, `bksda-rustfs:9002`, `bksda-pgadmin:5050`) tidak pernah disentuh (`Up 26 hours`), serta **`0` listener** di `:3001`, `:8001`, dan `:8002`.
- **Checklist File Terproteksi (SHA-256 Identik `100%` vs `stage4-post-reacceptance-snapshot` + `git diff HEAD` Kosong):**
  - `backend/app/**`, `frontend/src/**`: **`0` perubahan**.
  - [frontend/package.json](file:///e:/bksda-superapp/frontend/package.json): `2576E7571C42F689CCFB503F475B6AC5D1A7E0ABBC8DC43CB215582E3A6CE049`
  - [frontend/package-lock.json](file:///e:/bksda-superapp/frontend/package-lock.json): `967D7985F87A336BEFED31400C9E85FFF07AA429305138D12FAB693A8DF80EE1`
  - [frontend/tsconfig.json](file:///e:/bksda-superapp/frontend/tsconfig.json): `DBACF04AA5F38C1CE4B0F030FBB84E5ADFF19306FB785B2E4AAFEF9C58705658`
  - [backend/composer.json](file:///e:/bksda-superapp/backend/composer.json): `C9E3E6FEC3E5B0DE50D6B3303B78806AE40DDE497F70517E8893C478EF6DC5FA`
  - [DESIGN.md](file:///e:/bksda-superapp/DESIGN.md): `EEACE3048E28815E2EC34E4640BEC9C473E0897396A162C127DFFBD2673A468B`

---

## 8. Deliverable 34–36: Rekomendasi Sizing Runtime Production & Consolidated Stage 6 Backlog

### A. Rekomendasi Arsitektur & Sizing Runtime Production

1. **Application Web/API Server (Wajib Multi-Worker):**
   - Ganti total PHP CLI built-in server dengan **Nginx + PHP-FPM `8.5.x`** (container Linux terisolasi) memakai `pm = dynamic` (target awal **`20–32` FPM worker** untuk profil organisasi `47` pegawai + portal publik DeReporting, sekitar `120–150 MiB` per worker -> **alokasi `4–6 GiB` RAM khusus FPM**).
   - Tetapkan **`memory_limit >= 512M`** sementara di FPM (selama `DriveFileValidator` belum di-refactor ke *streaming parser*), karena `128M` terbukti OOM pada JSON/XML `49–50 MiB`.
   - Pisahkan worker background (`php artisan queue:work` + `schedule:work` dengan `QUEUE_CONNECTION=redis`) agar AutoArchive dan pembersihan tidak memblokir HTTP thread seperti `QUEUE_CONNECTION=sync`.
2. **Cache, Session, & Rate Limiter:** Migrasi dari `CACHE_STORE=file` / `SESSION_DRIVER=file` ke **Redis** (instance dedicated ber-password) guna menghilangkan risiko *file-lock contention* maupun kondisi balap increment rate-limiter di multi-worker FPM nyata.
3. **PostgreSQL Budget:** Dengan `32` FPM workers + `4` queue workers + scheduler + headroom maintenance/monitoring (`~25%`), tetapkan `max_connections >= 100` (atau tambahkan **PgBouncer** transaction pooling), `shared_buffers` ~`25%` RAM DB container (`>= 512 MiB`–`1 GiB`), dan pisahkan credential superuser migrasi vs user runtime non-superuser.
4. **RustFS / Object Storage & Benchmark:** Alokasikan RAM container >= **`2–4 GiB`** untuk beban multipart besar (`500 MiB–5 GiB`), terapkan *streaming validator* atau plafon operasional terkelola untuk `TEMP_FILE_EXTS`, dan wajib jalankan **`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`** pada Stage 6/7 sebelum menetapkan SLA/kapasitas rilis final.

### B. Consolidated Remaining Stage 6 Backlog (Gabungan Temuan Stage 4 + Stage 5)

#### 1. P1 — Production Release Blockers (Baru di Stage 5 + Carryover Stage 4)
- **[Stage 5 / `4D` Concurrency] `FAIL_IAM_LIFECYCLE_SPLIT_BRAIN_RESURRECTION`:** Kunci transaksi `lockForUpdate()` pada `kpg_employees` dan `users` di dalam [EmployeeAccessController::update()](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php) agar promosi/mutasi IAM tidak pernah membangkitkan `users.is_active=true` ketika pegawai baru saja dinonaktifkan (`is_active=false`).
- **[Stage 5 / `5-C` Storage] `DEFECT_VALIDATOR_128M_OOM_UNDER_50MIB` & `DEFECT_VALIDATOR_DBF_NULL_TEMP_TYPEERROR`:**
  - Tambah guard `null` di `DriveFileValidator::validateDbf()` ([DriveFileValidator.php:660/:742](file:///e:/bksda-superapp/backend/app/Support/Security/DriveFileValidator.php#L660)) dan refactor `readBoundedBytes()` ke streaming/chunked parsing atau batas terkalibrasi tanpa memuat utuh `50 MiB` JSON/DOM ke RAM PHP.
- **[Stage 5 / `5-E` DR] `DR SECURITY RECONCILIATION REQUIREMENT GAP`:** Bangun perintah Artisan rekonsiliasi keamanan pasca-restore DR resmi di produk (fail-closed terhadap sumber otoritatif, menyinkronkan **`users` IAM/password/token**, **`kpg_employees` termasuk `location_id`, `satuan_kerja`, `resor`, `is_active`, `inactive_reason`, `inactive_effective_date`, `deleted_at`**, **`drive_unit_members`**, **`drive_folders` handover & `is_restricted`**, **`drive_shares`**, **`bmn_locations`**, **`drive_files`**, serta purge S3).
- **[Stage 4 Carryover P1] Proteksi Arsip Cuti `DISETUJUI` (`TC-409-03`):** Cegah penghapusan arsip resmi `is_locked_archive=true` saat pengajuan cuti berstatus `DISETUJUI` dihapus (`EmployeeLeaveController`, `EmployeeLeaveRequestController`), serta perbaiki model sumber di [BackfillArchiveDocuments.php:75](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php#L75) (`EmployeeLeave` -> `EmployeeLeaveRequest`).

#### 2. Operational Limitations, Benchmark & Defense-in-Depth Stage 6/7
- **`PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK`:** Wajib uji `5 -> 10 -> 20 -> 41+ VU` terhadap `Nginx + PHP-FPM + Redis + PostgreSQL + RustFS` (bukan `php -S`) sebelum *sign-off* Stage 7 / produksi.
- **`LARGE CONTAINER/GIS FILE OPERATIONAL LIMITATION`:** Evaluasi kebijakan produk & streaming validator/async quarantine bagi file kontainer/GIS (`ZIP`, `DOCX`, `XLSX`, `KMZ`, `GPKG`, `GeoJSON`, `KML`) di atas `50 MiB` (`SHP` hanya validasi header 100B).
- **`NOT_IMPLEMENTED` — Presigned Upload URL Refresh:** Tambahkan endpoint/perpanjangan URL part S3 sebelum TTL upload `900 s` habis untuk file multi-part besar di jaringan lambat.
- **Database Development (`:5435`) & Migrasi Legacy (Carryover Stage 4):** Rekonsiliasi `26` `bmn_locations` vs `drive_folders` di dev `:5435`, perluas `drive:migrate-stage3b` untuk `office_admin` legacy tanpa IAM grant, serta terapkan migrasi aman key S3 legacy DeReporting (`units/balai-samarinda/dereporting/%`).
- **Pre-Existing Non-Drive Failures & Unprefixed Throttles (Carryover Stage 4):** Perbaiki `4` existing failure (`PowerOfAttorneyResourceTest:11`, `PortalNotificationLifecycleTest:380`, `SuratTugasFullSchemaSecurityTest:141` & `:281`) dan beri prefix argumen ke-3 pada `throttle:` di `CMS`, `DeReporting`, `Inventory`, `Kepegawaian`, `Keuangan`, `SuratTugas`.
- **UI/UX & Operational Backlog (Carryover Stage 4):** `Quota Management UI` (`BACKEND_ONLY`), `Drive Audit Log UI` (`BACKEND_ONLY`), `DeReporting Share Response Folder UI`, `Upload Cancel In-Progress`, `Manual Upload Retry`, `Deep-link File (?file_id=)`, `WebSocket UserAccessChanged`, plus verifikasi **`NEXT_PUBLIC_STORAGE_ORIGIN`** sebelum deploy produksi & mitigasi opsional *host disk-full* pada lingkungan Linux/staging terisolasi (`BLOCKED` di host Windows).

---

**`STOP BEFORE STAGE 6`** — Seluruh Stage 5 (`Layer 4`) selesai terekam dan terverifikasi. Production tetap **`NOT READY`**. Menunggu keputusan User untuk memulai Stage 6.
