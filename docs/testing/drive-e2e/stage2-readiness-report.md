# Laporan Penyelesaian Stage 2 — Isolated Test Infrastructure (`BKSDA Drive E2E`)

**Tanggal:** 26 November 2026  
**Basis Kode:** Branch `feat/portal-soft-forest-redesign`, Commit `935e671bccc14a0a2f056c3d967b0e7344e873e8`  
**Status Akhir:** **`Stage 2 Infrastructure Readiness: READY`**  
**Dokumen Referensi Terkait:**
- [01-current-system-audit.md](./01-current-system-audit.md)
- [02-e2e-master-plan.md](./02-e2e-master-plan.md)
- [03-organization-and-account-matrix.md](./03-organization-and-account-matrix.md)
- [04-role-and-permission-matrix.md](./04-role-and-permission-matrix.md)
- [05-test-case-catalog.md](./05-test-case-catalog.md)
- [06-environment-and-safety.md](./06-environment-and-safety.md)

---

## 1. Daftar File yang Dibuat

- **Docker & PostgreSQL Initialization:**
  - `docker-compose.e2e.yml`
  - `docker/e2e/postgres-init.sh`
  - `docker/e2e/.env.e2e.docker` *(ter-gitignore)*
- **Environment Templates & Runtime Configs:**
  - `backend/.env.e2e.example` & `backend/.env.e2e` *(ter-gitignore)*
  - `frontend/.env.e2e.example` & `frontend/.env.e2e.local` *(ter-gitignore)*
- **PHPUnit E2E & Support Infrastructure:**
  - `backend/phpunit.e2e.xml`
  - `backend/tests/Support/DriveE2E/phpunit-e2e-bootstrap.php`
  - `backend/tests/Support/DriveE2E/e2e-server-router.php`
  - `backend/tests/Support/DriveE2E/E2eSafetyGuard.php`
  - `backend/tests/Support/DriveE2E/OrganizationDiscovery.php`
  - `backend/tests/Support/DriveE2E/SyntheticFixtureFactory.php`
  - `backend/tests/Support/DriveE2E/IntegrityAndCleanupService.php`
  - `backend/tests/Support/DriveE2E/AccountRegistryBuilder.php`
- **Preflight & Infrastructure Smoke Tests:**
  - `backend/tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php`
  - `backend/tests/Integration/DriveE2E/Stage2InfraPreflightE2eTest.php`
  - `frontend/tests/drive-e2e/helpers/safety-guard.cjs`
  - `frontend/tests/drive-e2e/helpers/e2e-env-bridge.cjs`
  - `frontend/tests/drive-e2e/helpers/fixtures.cjs`
  - `frontend/tests/drive-e2e/stage2-infra-smoke.cjs`
- **Baseline & Runtime Artifacts (ter-gitignore di `backend/storage/e2e/`):**
  - `backend/storage/e2e/baselines/baseline-tracked.patch`
  - `backend/storage/e2e/baselines/baseline-metadata.json`
  - `backend/storage/e2e/baselines/e2e-db-baseline.json`
  - `backend/storage/e2e/runs/stage2-sg-checklist.json`
  - `backend/storage/e2e/runs/stage2-smoke-evidence.json`
- **Dokumentasi Stage 2:**
  - `docs/testing/drive-e2e/03-organization-and-account-matrix.md`
  - `docs/testing/drive-e2e/04-role-and-permission-matrix.md`
  - `docs/testing/drive-e2e/05-test-case-catalog.md`
  - `docs/testing/drive-e2e/06-environment-and-safety.md`
  - `docs/testing/drive-e2e/stage2-readiness-report.md` *(dokumen ini)*

---

## 2. Daftar File Existing yang Diubah

- `.gitignore` (`+1` baris — mengecualikan `!.env.e2e.example` agar template bisa di-track).
- `backend/.gitignore` (`+2` baris — mengabaikan `.env.e2e` dan `/storage/e2e/`).
- `frontend/.gitignore` (`+2` baris — mengabaikan `/.next-e2e/` dan mengecualikan `!.env.e2e.example`).
- `frontend/next.config.ts` (`+45 / -1` baris — knob E2E non-production eksplisit `isExplicitE2e`, `.next-e2e`, `connect-src` CSP allowlist loopback E2E, dan `images.remotePatterns` `:8001`/`:9012`; terverifikasi `npx tsc --noEmit` & `npx eslint next.config.ts` exit `0`). *(Mutasi otomatis sementara `next dev` atas `frontend/tsconfig.json` telah dipulihkan ke `HEAD` dan dilindungi otomatis oleh `e2e-env-bridge.cjs`.)*
- `docs/testing/drive-e2e/01-current-system-audit.md` — koreksi inventaris menjadi **101 Feature + 10 Unit = 111 metode PHPUnit** pada 16 file teraudit (dari **638** total metode backend: 624 Feature / 63 file + 14 Unit / 5 file) dengan penegasan jumlah metode != jumlah skenario aktual.
- `docs/testing/drive-e2e/02-e2e-master-plan.md` — penambahan Bagian 10, Bagian 11 (Drive sebagai layanan dasar pegawai aktif ber-IAM sah & larangan eskalasi `module_roles` kosong), dan Bagian 12 (rencana evaluasi 11 aspek AutoArchive Cuti/Surat Tugas di Stage 3B).
- `graphify-out/*` — diperbarui via `graphify update .` (16.845 nodes, 32.640 edges, 1.068 communities).

---

## 3. Git Diff Summary

- Commit `HEAD` tetap **`935e671bccc14a0a2f056c3d967b0e7344e873e8`** (tidak ada `git commit`).
- Seluruh 18 file aplikasi yang dimodifikasi pada baseline `DRV-01`–`DRV-19` tetap utuh; **0** perubahan authorization model atau business logic di Stage 2.
- Pemeriksaan `git check-ignore -v` memastikan `backend/.env.e2e`, `frontend/.env.e2e.local`, `docker/e2e/.env.e2e.docker`, `backend/storage/e2e/*`, dan `frontend/.next-e2e/*` diabaikan Git.

---

## 4. Baseline Snapshot Reference

- **Branch:** `feat/portal-soft-forest-redesign`
- **Commit SHA:** `935e671bccc14a0a2f056c3d967b0e7344e873e8`
- **Patch Baseline:** `backend/storage/e2e/baselines/baseline-tracked.patch` (`159.744` bytes)
- **SHA-256 Terverifikasi:** `FCC960AFC3CF15AE9F91829376DB24155F8C07BFD24E2ABD1BC9626439045498`
- **Metadata Checksum:** `backend/storage/e2e/baselines/baseline-metadata.json` (18 file tracked + 6 untracked relevan, zero `.env` secret).

---

## 5. Docker Container Status

| Container | Image Digest | Status | Binding Port Host |
|---|---|---|---|
| `bksda-e2e-db` | `postgres@sha256:09e4f20b14ddb3dfe3a0c825b206032aaf8f28300ba2070c0b60fc1c10c6abc7` | **Up & healthy** | `127.0.0.1:5445->5432/tcp` |
| `bksda-e2e-rustfs` | `rustfs/rustfs@sha256:378642b05b7dcb4849fb77ebe6aca4ced1c3f66e7e504247df95a5c9018d3358` | **Up & healthy** | `127.0.0.1:9012-9013->9012-9013/tcp` |
| `bksda-e2e-db-dr` & `bksda-e2e-rustfs-dr` (`--profile dr`) | Sama (digest tetap) | Config valid (`DR_COMPOSE_EXIT=0`), **off-demand** hingga Stage 5 | `127.0.0.1:5446`, `9022–9023` |
| Container dev/proyek lain (`bksda-db`, `bksda-rustfs`, `bksda-pgadmin`, dll.) | Tidak diubah | **Up 16 jam+** (tidak disentuh) | Port existing masing-masing |

---

## 6. Docker Network dan Volume

- **Network terisolasi:** `bksda-e2e-net` (`bridge`, `local`) — terpisah dari `bksda-superapp_default`.
- **Volume terisolasi:** `bksda-e2e-db-data`, `bksda-e2e-rustfs-data` (`local`) — terpisah dari `bksda-superapp_db-data` & `bksda-superapp_rustfs-data`.

---

## 7. Port yang Digunakan

- **Service container aktif Stage 2:** `127.0.0.1:5445` (`e2e-db`), `127.0.0.1:9012` (`e2e-rustfs` S3 API), `127.0.0.1:9013` (`e2e-rustfs` Console).
- **Proses host on-demand selama eksekusi test (sudah mati bersih pasca-eksekusi, `LISTEN_3001_8001=0`):** `127.0.0.1:8001` (Laravel E2E) & `127.0.0.1:3001` (Next.js E2E).
- **Profile DR on-demand (Stage 5):** `127.0.0.1:5446`, `127.0.0.1:9022`, `127.0.0.1:9023`.

---

## 8. Database Isolation Report

- Database target fungsional: `bksda_superapp_e2e` pada `127.0.0.1:5445` dengan comment identity database `bksda-drive-e2e-db-v1`.
- Pemisahan akun bootstrap (`bksda_e2e_bootstrap` untuk migrasi & seeding) dengan akun aplikasi (`bksda_e2e`).
- Terisi migrasi penuh, `BmnMasterDataSeeder`, sinkronisasi 26 folder Drive organisasi, dan 1 sistem anchor non-login `e2e_system_owner` (`is_active = false`).
- Runner test E2E tidak memegang kredensial database development `bksda_superapp` (`:5435`).

---

## 9. PostgreSQL Privilege Report

Verifikasi terhadap `pg_roles`, `pg_auth_members`, dan `has_*_privilege`:
- Role `bksda_e2e`: `rolsuper=f`, `rolinherit=f`, `rolcreaterole=f`, `rolcreatedb=f`, `rolcanlogin=t`, `rolreplication=f`, `rolbypassrls=f`, `member_roles=none`.
- `has_database_privilege('bksda_e2e','bksda_superapp_e2e','CONNECT') = t`, `'CREATE' = f`; `has_database_privilege('bksda_e2e','postgres','CONNECT') = f`.
- `has_schema_privilege('bksda_e2e','public','USAGE') = t`, `'CREATE' = f`; `has_schema_privilege('public','public','USAGE'|'CREATE') = f | f`.
- `has_table_privilege('bksda_e2e','bmn_locations','SELECT,INSERT,UPDATE,DELETE') = t`, `'TRUNCATE' = f`.
- Negative SQL tests sebagai `bksda_e2e` (`CREATE TABLE`, `TRUNCATE TABLE bmn_locations`, `CREATE ROLE`, connect ke `postgres`) seluruhnya ditolak (`42501` / `FATAL`/`7`).

---

## 10. RustFS Bucket Isolation Report

- Instance `bksda-e2e-rustfs` (`http://127.0.0.1:9012`), bucket private `bksda-drive-e2e` (disk `drive` & `drive_signer`) dan `bksda-e2e-legacy` (disk `s3`).
- Kredensial aplikasi memakai IAM user ter-scope **`bksda_e2e_app_s3`** ber-policy **`e2e-drive-scoped`**, terpisah dari admin bootstrap `bksda_e2e_s3_boot`.
- Marker `.e2e-service-identity.json` (`bksda-drive-e2e-s3-v1`) terverifikasi; HTTP GET anonim ditolak **`403 Forbidden`**; akses lintas-bucket, `createBucket`, `deleteBucket`, `putBucketPolicy`, `getBucketCors`, dan `/rustfs/admin/v3/list-users` oleh `bksda_e2e_app_s3` ditolak **`403 AccessDenied`**.
- CORS `bksda-drive-e2e` membatasi origin ke `http://127.0.0.1:3001` & `http://localhost:3001` (`GET, HEAD, PUT`, `ExposeHeaders: ['ETag']`); terverifikasi pada single-part, 2-part `5.125 MiB` multipart S3, dan browser multipart upload.

---

## 11. Effective Environment Configuration Tanpa Secret

- **Backend (`backend/.env.e2e` & `LARAVEL_STORAGE_PATH`):** `APP_ENV=e2e`, `APP_DEBUG=false`, `DB=pgsql@127.0.0.1:5445/bksda_superapp_e2e`, `DB_USERNAME=bksda_e2e`, `DRIVE_BUCKET=bksda-drive-e2e`, `AWS_BUCKET=bksda-e2e-legacy`, `AWS_ENDPOINT=STORAGE_PUBLIC_ENDPOINT=http://127.0.0.1:9012`, `MAIL_MAILER=array`, `RESEND_API_KEY=(empty)`, `BREVO_SMTP_KEY=(empty)`, `SUPABASE_*=(empty)`, `BROADCAST_CONNECTION=null`, `QUEUE_CONNECTION=sync`, `CACHE_STORE=file` (`bksda_e2e_cache_`), `SESSION_DRIVER=file` (`bksda_e2e_session`), storage di `E:/bksda-superapp/backend/storage/e2e`. *(Seluruh secret/password/key ter-redaksi di output dan tidak pernah dicetak.)*
- **Frontend (`frontend/.env.e2e.local`):** `NEXT_PUBLIC_E2E_MODE=true`, `NEXT_DIST_DIR=.next-e2e`, `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:8001`, `NEXT_PUBLIC_API_URL=http://127.0.0.1:8001/api`, `NEXT_PUBLIC_STORAGE_URL=http://127.0.0.1:9012/bksda-e2e-legacy`.

---

## 12. Frontend Configuration Verification

Dari eksekusi `node tests/drive-e2e/stage2-infra-smoke.cjs` (`backend/storage/e2e/runs/stage2-smoke-evidence.json`):
- Next.js `:3001` memproduksi build di `frontend/.next-e2e` (`dot_next_e2e_created: true`), sementara `frontend/.next/BUILD_ID` (`HIvHjh6D1HMTEVTsk1rEF`) & mtime tidak berubah (`dot_next_build_id_unchanged: true`).
- Proxy `/api/health` melalui `:3001` membawa header `X-Bksda-E2e-Service: bksda-drive-e2e-v1` dan `/__e2e_identity` mengembalikan `guard_passed: true`.
- CSP `connect-src` pada `:3001/login` terkonfirmasi strict E2E-only: `'self' http://127.0.0.1:8001 http://localhost:8001 http://127.0.0.1:9012 http://localhost:9012`.
- Chromium (`chromium-1223`) berhasil login via UI `/login`, memuat `/drive`, menjalankan browser single-part presigned PUT/GET & multipart `UploadPart` PUT + `completeUpload` + GET dengan `singleSha256Match: true`, `multiSha256Match: true`, `browser_console_errors: []`, `network_violations: []`.

---

## 13. Safety Guard Checklist

- `Stage2InfraPreflightE2eTest::live_e2e_infrastructure_passes_all_22_safety_guard_checks`: **PASS (`22/22` `SG-01`..`SG-22`, `failed_count: 0`)** + verifikasi profil `BROWSER_E2E` (`SG-20`) melalui `stage2-infra-smoke.cjs`.
- Rincian tabel `Check ID`, `Description`, `Applicable Profile`, `Expected`, `Actual`, `Status`, `Evidence` lengkap tersimpan di [06-environment-and-safety.md](./06-environment-and-safety.md).

---

## 14. Negative Safety Guard Test Results

- `php artisan test --filter=Phase01EnvironmentPreflightTest`: **12 passed, 70 assertions, 0 failed (`1274ms`)**.
- Mencakup `UNIT_SQLITE` positive check + **11 negative self-test** (dev DB `bksda_superapp:5435`, superuser `postgres`, `PUBLIC` schema/connect grant, dev/prod bucket `bksda-drive` & `bksda`, endpoint prod `storage.bksdakaltim.web.id`, stale `config_cached`, frontend ke `:8000`, email/Reverb/Supabase leak, wrong `E2E_SERVICE_IDENTITY`, serta CLI subproses fail-closed exit code `!= 0`).

---

## 15. Synthetic Organization Discovery Report

- `Stage2InfraPreflightE2eTest::organization_discovery_validates_4_offices_14_resorts_8_rooms`:
  - `drive_units = 4` (`balai-samarinda`, `skw-1-berau`, `skw-2-tenggarong`, `skw-3-balikpapan`)
  - `offices = 4`, `resorts = 14` (SKW I: `4`, SKW II: `5`, SKW III: `5`), `rooms = 8`
  - `total_active_locations = 26`, `synced_org_folders = 26`, `orphan_org_folders = 0`.

---

## 16. Account Registry Verification

- `AccountRegistryBuilder::provision()` membangun **41 akun baseline** (`1` `SA-01`, `4` `ADM-*` sebagai `drive_unit_members: manager`, `8` staf kantor/Balai, `28` staf 14 resort `USR-R01..R14-A/B`) + **6 akun sementara** (`TMP-01`..`TMP-06`) = **47 akun sintetis**.
- Terkonfirmasi **0 password plaintext** tertulis ke `account-registry.json`.

---

## 17. Manifest Verification

- Pre-registrasi `pending-resources.ndjson` mencatat `user_username`, `employee_nip`, `s3_key`, dan `s3_multipart` sebelum mutasi DB/RustFS.
- Penulisan atomik `.tmp` + `rename()` untuk `manifest.json`, `account-registry.json`, dan `fixture-manifest.json` terverifikasi pada `Stage2InfraPreflightE2eTest` (**3/3 passed, 69 assertions, 0 risky, `2906ms`**).

---

## 18. Cleanup Verification

- Layer 2 (`Stage2InfraPreflightE2eTest`) membersihkan seluruh **47 `users`**, **47 `kpg_employees`**, `drive_unit_members`, objek RustFS & multipart upload test berdasarkan exact manifest, dengan `scanIntegrity()` menghasilkan `clean: true, orphan_db_count: 0, orphan_s3_count: 0`.
- Layer 3 (`stage2-infra-smoke.cjs`) membersihkan exact `1` smoke user, `1` employee, `1` unit member, `2` `drive_files`, `2` `drive_uploads`, `1` token, `5` `audit_logs`, dan `2` objek S3, dengan `scanIntegrity()` `clean: true, orphan_db_count: 0, orphan_s3_count: 0`.
- State final `bksda_superapp_e2e`: `users = 1` (`e2e_system_owner`), `employees = 5` (seed `BmnMasterDataSeeder`), `drive_folders = 26`.

---

## 19. Interrupted-Run Recovery Verification

- Diuji pada `Stage2InfraPreflightE2eTest`:
  - `sim_dead_manifest_*` (manifest `interrupted`, PID mati `999999`) dan `sim_dead_pending_*` (crash sebelum manifest dibuat, hanya `pending-resources.ndjson`) dibersihkan tuntas di PG & RustFS oleh `recoverInterruptedRuns()`.
  - Run aktif yang memegang `e2e.lock` / `e2e.lock.meta` & PID hidup terlindungi (`skipped_active`, ke-47 akunnya tetap utuh); penguncian paralel kedua ditolak oleh `acquireRunLock()`.

---

## 20. Resource Usage

- Memori host: **5.14 GB free / 15.87 GB total**.
- `docker stats --no-stream`:
  - `bksda-e2e-db`: CPU `0.00%`, Mem `46.05 MiB / 256 MiB` (`17.99%`)
  - `bksda-e2e-rustfs`: CPU `0.00%`, Mem `115.4 MiB / 384 MiB` (`30.04%`)
- Regresi test existing pasca-perubahan Stage 2: `php artisan test --filter=DriveAuditRemediationTest` -> **11 passed, 93 assertions, 0 failed (`3842ms`)**.

---

## 21. Blocker dan Risiko Tersisa

- **Blocker Stage 2:** **Tidak ada.**
- **Risiko lingkungan host untuk Stage 4:** **Internet Download Manager (`IDMan.exe`, PID `14092`)** pada Windows host mencegat permintaan `GET` browser Chromium ke `127.0.0.1:9012` untuk ekstensi biner (`.bin`) dan menyuntikkan `HTTP 204` tanpa CORS header. Sebelum menjalankan unduhan browser penuh `.pdf`/`.zip`/`.bin` pada Stage 4, tambahkan pengecualian `127.0.0.1` & `localhost` di IDM atau gunakan konteks browser bebas ekstensi hook unduhan.
- **GAP fungsional aplikasi (`GAP-01`..`GAP-06`, `RSK-05`, `RSK-08`):** sengaja dibiarkan utuh di Stage 2 untuk dipotret pada Stage 3A sebelum remediasi Stage 3B.

---

## 22. Stage 2 Infrastructure Readiness

**`READY`**
