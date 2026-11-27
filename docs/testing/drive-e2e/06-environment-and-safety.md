# Infrastruktur Environment E2E & Verifikasi Keamanan (`Stage 2`)

**Tanggal Verifikasi:** 26 November 2026  
**Project Docker Compose:** `bksda-e2e` ([docker-compose.e2e.yml](file:///e:/bksda-superapp/docker-compose.e2e.yml))  
**Prinsip Utama:** Safe-First, Least Privilege, Fail-Closed, Non-Interference terhadap container/database/bucket development (`bksda-db:5435`, `bksda-rustfs:9002`, `frontend/.next`), dan zero secret pada dokumen maupun output pengujian.

---

## 1. Topologi Docker E2E & Port Allocation

Seluruh image disematkan menggunakan **immutable SHA-256 digest** (tanpa tag `:latest` yang berubah-ubah) dan port diikat ke alamat loopback (`127.0.0.1`):

| Layanan / Komponen | Nama Container / Proses | Image / Runtime Terverifikasi | Bind Port | Volume / Path Terisolasi | Status Stage 2 |
|---|---|---|---|---|---|
| PostgreSQL E2E Fungsional | `bksda-e2e-db` | `postgres@sha256:09e4f20b14ddb3dfe3a0c825b206032aaf8f28300ba2070c0b60fc1c10c6abc7` (`postgres:15-alpine`) | `127.0.0.1:5445->5432` | Volume `bksda-e2e-db-data`, network `bksda-e2e-net` | **Up & Healthy** (`256MiB` limit) |
| RustFS E2E Fungsional | `bksda-e2e-rustfs` | `rustfs/rustfs@sha256:378642b05b7dcb4849fb77ebe6aca4ced1c3f66e7e504247df95a5c9018d3358` | `127.0.0.1:9012->9012` (S3), `127.0.0.1:9013->9013` (Console) | Volume `bksda-e2e-rustfs-data`, network `bksda-e2e-net` | **Up & Healthy** (`384MiB` limit) |
| PostgreSQL E2E DR (`profile: dr`) | `bksda-e2e-db-dr` | Sama (`postgres@sha256:09e4f20b14...`) | `127.0.0.1:5446->5432` | Volume `bksda-e2e-db-dr-data` | Diprovigioning Stage 5 (`bksda_e2e_dr`), **on-demand & mati bersih** pasca-test |
| RustFS E2E DR (`profile: dr`) | `bksda-e2e-rustfs-dr` | Sama (`rustfs/rustfs@sha256:378642b05...`) | `127.0.0.1:9022`, `127.0.0.1:9023` | Volume `bksda-e2e-rustfs-dr-data` | Diprovigioning Stage 5 (`bksda_e2e_dr_app_s3`), **on-demand & mati bersih** pasca-test |
| Laravel E2E Server (on-demand) | Host `php -S` + router `e2e-server-router.php` | PHP `8.5.3` (`-d variables_order=EGPCS`) | `127.0.0.1:8001` | `backend/.env.e2e`, `LARAVEL_STORAGE_PATH=backend/storage/e2e` | Aktif saat test & **bersih berhenti** pasca-test |
| Laravel DR E2E Server (on-demand) | Host `php -S` + router `e2e-dr-server-router.php` | PHP `8.5.3` (`-d variables_order=EGPCS`) | `127.0.0.1:8002` | `backend/.env.e2e.dr`, `LARAVEL_STORAGE_PATH=backend/storage/e2e/dr` | Aktif saat uji DR Stage 5 & **bersih berhenti** pasca-test |
| Next.js E2E Server (on-demand) | Host `next dev` | Next `16.4.6` (`NEXT_DIST_DIR=.next-e2e`) | `127.0.0.1:3001` | `frontend/.env.e2e.local`, `frontend/.next-e2e` | Aktif saat test & **bersih berhenti** pasca-test |

*(Container development existing `bksda-db`, `bksda-rustfs`, `bksda-pgadmin`, serta proyek lain berjalan normal **Up 16 jam+** tanpa pernah dihentikan atau dimodifikasi.)*

---

## 2. Konfigurasi Runtime Efektif Tanpa Secret & Isolasi Next.js

### A. Backend (`backend/.env.e2e` — ter-gitignore, template di `backend/.env.e2e.example`)
- `APP_ENV=e2e`, `APP_DEBUG=false`, `APP_KEY=[REDACTED len=51]`, `BCRYPT_ROUNDS=4`.
- `E2E_SERVICE_IDENTITY=bksda-drive-e2e-v1`, `E2E_EXPECTED_DB_IDENTITY=bksda-drive-e2e-db-v1`.
- `APP_URL=http://127.0.0.1:8001`, `PUBLIC_APP_URL=http://127.0.0.1:8001`, `FRONTEND_URL=http://127.0.0.1:3001`, `CORS_ALLOW_PRIVATE_NETWORK=false`.
- `DB_CONNECTION=pgsql`, `DB_HOST=127.0.0.1`, `DB_PORT=5445`, `DB_DATABASE=bksda_superapp_e2e`, `DB_USERNAME=bksda_e2e`, `DB_PASSWORD=[REDACTED len=44]`.
- `FILESYSTEM_DISK=s3`, `DRIVE_BUCKET=bksda-drive-e2e`, `AWS_BUCKET=bksda-e2e-legacy`, `AWS_ENDPOINT=http://127.0.0.1:9012`, `STORAGE_PUBLIC_ENDPOINT=http://127.0.0.1:9012`, `AWS_ACCESS_KEY_ID=[REDACTED len=16]`, `AWS_SECRET_ACCESS_KEY=[REDACTED len=47]`.
- `MAIL_MAILER=array`, `RESEND_API_KEY=(empty)`, `BREVO_SMTP_KEY=(empty)`, `SUPABASE_*=(empty)`, `BROADCAST_CONNECTION=null`, `REVERB_*=(empty)`, `QUEUE_CONNECTION=sync`, `CACHE_STORE=file` (`CACHE_PREFIX=bksda_e2e_cache_`), `SESSION_DRIVER=file` (`SESSION_COOKIE=bksda_e2e_session`), `LARAVEL_STORAGE_PATH=E:/bksda-superapp/backend/storage/e2e`.

### B. Frontend (`frontend/.env.e2e.local` & `frontend/next.config.ts`)
- Aktivasi eksplisit `isExplicitE2e = NODE_ENV !== "production" && NEXT_PUBLIC_E2E_MODE === "true"` (bukan sekadar `NODE_ENV !== 'production'`).
- `NEXT_DIST_DIR=.next-e2e`: terverifikasi membuat direktori `frontend/.next-e2e` sementara `frontend/.next/BUILD_ID` (`HIvHjh6D1HMTEVTsk1rEF`) dan timestamp `.next` tetap identik sebelum vs sesudah pengujian.
- `connect-src` CSP E2E terverifikasi hanya mengizinkan allowlist eksplisit: `'self' http://127.0.0.1:8001 http://localhost:8001 http://127.0.0.1:9012 http://localhost:9012` (wildcard `*`, `:8000`, `:9002`, `:3000`, `bksdakaltim.*`, dan `supabase.co` tidak masuk CSP mode E2E).
- Header proxy `/api/health` melalui `:3001` membawa `X-Bksda-E2e-Service: bksda-drive-e2e-v1` dari [e2e-server-router.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/e2e-server-router.php).

---

## 3. Audit Privilege & Keamanan PostgreSQL (`bksda_superapp_e2e`)

Inisialisasi menggunakan akun bootstrap `bksda_e2e_bootstrap` (migrasi & seed), lalu aplikasi runtime E2E menggunakan akun non-superuser terpisah `bksda_e2e`:

| Pemeriksaan PostgreSQL | Hasil Aktual Terukur | Status |
|---|---|---|
| Atribut Role (`pg_roles` untuk `bksda_e2e`) | `rolsuper=f`, `rolinherit=f`, `rolcreaterole=f`, `rolcreatedb=f`, `rolcanlogin=t`, `rolreplication=f`, `rolbypassrls=f` | **PASS** |
| Keanggotaan Role (`pg_auth_members`) | `none` (tidak mewarisi role admin/bootstrap) | **PASS** |
| Database Privilege (`has_database_privilege`) | `CONNECT` ke `bksda_superapp_e2e`: `t`; `CREATE` di `bksda_superapp_e2e`: `f`; `CONNECT` ke `postgres`: `f` | **PASS** |
| Schema Privilege (`has_schema_privilege`) | `bksda_e2e` `USAGE` `public`: `t`; `bksda_e2e` `CREATE` `public`: `f`; role `public` `USAGE`/`CREATE` `public`: `f`/`f` | **PASS** |
| Table Privilege (`has_table_privilege` contoh `bmn_locations`) | `SELECT,INSERT,UPDATE,DELETE`: `t`; `TRUNCATE`: `f` | **PASS** |
| Negative SQL Test sebagai `bksda_e2e` | `CREATE TABLE`, `TRUNCATE TABLE bmn_locations`, `CREATE ROLE`, dan koneksi ke `postgres` seluruhnya ditolak PostgreSQL (`42501` / `FATAL`/`7`) | **PASS** |
| Identitas Database (`shobj_description`) | `bksda-drive-e2e-db-v1` | **PASS** |

---

## 4. Audit Bucket, Scoped Credential & CORS RustFS (`127.0.0.1:9012`)

- **Pemisahan Kredensial:** Bootstrap admin (`bksda_e2e_s3_boot`) dipisahkan dari kredensial runtime aplikasi **`bksda_e2e_app_s3`** melalui RustFS Admin IAM API (`/rustfs/admin/v3/add-canned-policy` + `add-user` + `set-user-or-group-policy`) memakai kebijakan ter-scope **`e2e-drive-scoped`** khusus untuk `bksda-drive-e2e/*` dan `bksda-e2e-legacy/*`.
- **Bucket Private:** `bksda-drive-e2e` dan `bksda-e2e-legacy`; request HTTP anonim ke objek `.e2e-service-identity.json` maupun objek uji mengembalikan **`HTTP 403 Forbidden` (`AccessDenied`)**.
- **Negative Scope Tests `bksda_e2e_app_s3`:** Operasi lintas-bucket (`probe-bucket`), `createBucket`, `deleteBucket`, `putBucketPolicy`, `getBucketCors`, serta Admin API `/rustfs/admin/v3/list-users` ditolak **`403 AccessDenied`**.
- **Verifikasi Presigned PUT, GET & Multipart:**
  - *Backend Integration (`Stage2InfraPreflightE2eTest`):* single-part presigned PUT -> `200`, anon GET -> `403`, presigned GET -> `200` dengan kecocokan SHA-256; plus **real 2-part 5.125 MiB multipart** (`5 MiB + 128 KiB`) -> `completeMultipartUpload` -> presigned GET kecocokan SHA-256.
  - *Browser Chromium (`stage2-infra-smoke.cjs`):* single-part presigned PUT -> `200` + GET SHA-256 match, serta multipart presigned `UploadPart` PUT (`200`, header `ETag` terekspos via CORS `ExposeHeaders: ['ETag']`) -> `completeUpload` (`201`) -> presigned GET kecocokan SHA-256, `0` console error, `0` network violations.
  - *Aturan CORS `bksda-drive-e2e`:* `AllowedOrigins: ['http://127.0.0.1:3001', 'http://localhost:3001']`, `AllowedMethods: ['GET', 'HEAD', 'PUT']`, `AllowedHeaders: ['*']`, `ExposeHeaders: ['ETag']`.

---

## 5. Checklist Lengkap 22 Validasi `E2eSafetyGuard` (`SG-01` s.d. `SG-22`)

Sumber hasil aktual: eksekusi nyata `Stage2InfraPreflightE2eTest` ([stage2-sg-checklist.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage2-sg-checklist.json)) dan `stage2-infra-smoke.cjs` ([stage2-smoke-evidence.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage2-smoke-evidence.json)) + `Phase01EnvironmentPreflightTest`.

| Check ID | Description | Applicable Profile | Expected Result | Actual Result | Status | Evidence |
|---|---|---|---|---|---|---|
| `SG-01` | Runtime `APP_ENV` sesuai profil E2E/testing | `ALL` | `e2e` (atau `testing` di SQLite) | `e2e` (`testing` pada `UNIT_SQLITE`) | **PASS** | `app.env` runtime & `/__e2e_identity` |
| `SG-02` | Tidak ada stale Laravel config cache (`bootstrap/cache/config.php`) | `ALL` | `not cached` | `not cached` | **PASS** | `configurationIsCached` & pre-bootstrap check |
| `SG-03` | Blocklist domain produksi & host non-loopback pada URL/endpoint | `ALL` | `0 blocked URLs` | `0 blocked` | **PASS** | Semua URL loopback / lokal tanpa `bksdakaltim.*`/`supabase.co` |
| `SG-04` | Target koneksi DB sesuai allowlist profil (tolak `bksda_superapp` & `:5435`) | `ALL` | `pgsql@127.0.0.1:5445/bksda_superapp_e2e` | `pgsql@127.0.0.1:5445/bksda_superapp_e2e` | **PASS** | `config(database.*)` |
| `SG-05` | Verifikasi `current_database()` & database comment identity aktual | `INTEGRATION,BROWSER,PERF,DR` | `bksda_superapp_e2e (bksda-drive-e2e-db-v1)` | `bksda_superapp_e2e (bksda-drive-e2e-db-v1)` | **PASS** | `SELECT current_database(), shobj_description(...)` |
| `SG-06` | Role DB adalah user E2E non-superuser | `INTEGRATION,BROWSER,PERF,DR` | `bksda_e2e, super=false, createdb=false, createrole=false, bypassrls=false` | `bksda_e2e, super=false, createdb=false` | **PASS** | `pg_roles` runtime inspection |
| `SG-07` | Privilege `PUBLIC` & DDL dibatasi (no `CREATE public`, no `postgres` connect) | `INTEGRATION,BROWSER,PERF,DR` | `schema_create=false, public_usage=false, conn_postgres=false` | `schema_create=false, public_usage=false, conn_postgres=false` | **PASS** | `has_schema_privilege` & `has_database_privilege` |
| `SG-08` | Konfigurasi disk `drive` mengarah ke bucket & endpoint E2E | `ALL` | `bksda-drive-e2e @ http://127.0.0.1:9012` | `bksda-drive-e2e @ http://127.0.0.1:9012` | **PASS** | `filesystems.disks.drive` |
| `SG-09` | Konfigurasi disk `drive_signer` mengarah ke RustFS E2E | `ALL` | `bksda-drive-e2e @ http://127.0.0.1:9012` | `bksda-drive-e2e @ http://127.0.0.1:9012` | **PASS** | `filesystems.disks.drive_signer` |
| `SG-10` | Legacy disk `s3` terisolasi dari bucket dev (`bksda`) | `ALL` | `bksda-e2e-legacy @ http://127.0.0.1:9012` | `bksda-e2e-legacy @ http://127.0.0.1:9012` | **PASS** | `filesystems.disks.s3` |
| `SG-11` | Disk `supabase` nonaktif & root `local`/`public` terisolasi di E2E | `ALL` | `supabase empty & root under /storage/e2e/` | `supabase=empty, local=private (/storage/e2e/)` | **PASS** | `filesystems.disks.{supabase,local,public}` |
| `SG-12` | Kredensial storage E2E memakai scoped application key | `ALL` | `scoped key (bksda_e2e_app_s3)` | `key_id=bksda_e2e_app_s3` | **PASS** | Identifier check (secret redacted) |
| `SG-13` | Laravel `storagePath()` & `logs/uploads/backups` di `storage/e2e` | `ALL` | `*/storage/e2e` | `E:/bksda-superapp/backend/storage/e2e` | **PASS** | `app()->storagePath()` |
| `SG-14` | Mail & provider email eksternal dinonaktifkan (`array`/`log` only) | `ALL` | `array|log & no external keys` | `array (ext_keys=none)` | **PASS** | `config(mail.*)` |
| `SG-15` | Session driver & storage terisolasi | `ALL` | `file under storage/e2e (bksda_e2e_session)` | `file (bksda_e2e_session)` | **PASS** | `config(session.*)` |
| `SG-16` | Cache store, path & namespace prefix terisolasi | `ALL` | `file under storage/e2e (prefix bksda_e2e*)` | `file (prefix=bksda_e2e_cache_)` | **PASS** | `config(cache.*)` |
| `SG-17` | Queue & scheduler terisolasi (tanpa worker dev) | `ALL` | `sync` | `sync` | **PASS** | `config(queue.default)` |
| `SG-18` | Broadcasting/WebSocket terisolasi (tidak mengirim ke Reverb dev/prod) | `ALL` | `null & empty key` | `null (key=none)` | **PASS** | `config(broadcasting.*)` |
| `SG-19` | URL backend/frontend & CORS E2E menunjuk port `8001`/`3001` | `ALL` | `be=127.0.0.1:8001, fe=127.0.0.1:3001, priv_cors=false` | `be=http://127.0.0.1:8001, fe=http://127.0.0.1:3001` | **PASS** | `config(app.*, cors.*)` |
| `SG-20` | Konfigurasi Frontend E2E (mode, `NEXT_DIST_DIR`, API/storage URL, CSP) | `BROWSER,PERF` | `mode=true, dist=.next-e2e, be=8001, storage=9012` | Terverifikasi pada `stage2-infra-smoke.cjs` (`network_violations=[]`, CSP E2E strict) | **PASS** | `frontend/.env.e2e.local` & `safety-guard.cjs` |
| `SG-21` | Penanda identitas layanan E2E terverifikasi pada env & RustFS marker | `INTEGRATION,BROWSER,PERF,DR` | `bksda-drive-e2e-v1 + S3 marker` | `bksda-drive-e2e-v1 \| S3=bksda-drive-e2e-s3-v1` | **PASS** | `.e2e-service-identity.json` & header `X-Bksda-E2e-Service` |
| `SG-22` | `APP_DEBUG=false`, `APP_KEY` E2E valid, tanpa secret di output | `INTEGRATION,BROWSER,PERF,DR` | `debug=false, app_key_set=true, base64=true` | `debug=false, key_set=true` | **PASS** | `APP_DEBUG` & panjang key |

---

## 6. Hasil Negative Self-Test `E2eSafetyGuard` (`Phase01EnvironmentPreflightTest`)

Seluruh **12 metode test (70 assertions)** di [Phase01EnvironmentPreflightTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php) **PASS (`0` failed, `0` error)** tanpa menyentuh DB/storage dev:

1. `unit_sqlite_profile_passes_all_22_safety_guard_checks` — PASS
2. `negative_guard_rejects_dev_database_and_port` (`bksda_superapp:5435`, blokir `SG-04`) — PASS
3. `negative_guard_rejects_postgres_superuser_role` (`postgres`, `pg_is_superuser=true`, blokir `SG-06`) — PASS
4. `negative_guard_rejects_public_schema_grants_or_cross_db_connect` (`SG-07`) — PASS
5. `negative_guard_rejects_dev_or_prod_bucket_names` (`bksda-drive`, blokir `SG-08`) — PASS
6. `negative_guard_rejects_legacy_dev_bucket` (`bksda`, blokir `SG-10`) — PASS
7. `negative_guard_rejects_production_storage_url_or_dev_endpoint` (`storage.bksdakaltim.web.id`, blokir `SG-03`) — PASS
8. `negative_guard_rejects_stale_laravel_config_cache` (`config_cached=true`, blokir `SG-02`) — PASS
9. `negative_guard_rejects_frontend_pointing_to_dev_backend_port_8000` (`127.0.0.1:8000`, blokir `SG-20`) — PASS
10. `negative_guard_rejects_external_mail_and_reverb_and_supabase_leakage` (`SG-14`, `SG-18`, `SG-11`) — PASS
11. `negative_guard_rejects_wrong_service_identity_or_missing_s3_marker` (`SG-21`) — PASS
12. `negative_cli_subprocess_fails_closed_with_nonzero_exit_when_env_e2e_missing` (subproses PHP exit code `!= 0` + `FAIL-CLOSED`) — PASS

---

## 7. Run Lock, Pending Pre-Registration, Interrupted Recovery & Cleanup Proof

- **Run Lock (`e2e.lock` + `e2e.lock.meta`):** Menggunakan `flock(LOCK_EX | LOCK_NB)` + file metadata pendamping non-locked di Windows agar proses lain dapat membaca owner PID tanpa `Permission denied`. Terbukti menolak eksekusi paralel kedua saat lock aktif.
- **Pre-Registrasi & Atomic Manifest:** `user_username`, `employee_nip`, `s3_key`, dan `s3_multipart` direkam ke `pending-resources.ndjson` **sebelum** penulisan DB/S3; `manifest.json` dan `account-registry.json` ditulis via file `.tmp` + atomic `rename()`.
- **Interrupted-Run Recovery:** Terbukti di `Stage2InfraPreflightE2eTest` membersihkan simulasi run terhenti **dengan manifest PID mati** (`sim_dead_manifest_*`) DAN run crash **tanpa manifest yang baru memiliki `pending-resources.ndjson`** (`sim_dead_pending_*`) secara tuntas, sambil mempertahankan run yang masih aktif memegang lock & PID hidup (`skipped_active`, ke-47 akun tetap utuh).
- **Exact Cleanup & Orphan Scan:** Pasca-cleanup 47 akun (Layer 2) dan pasca-browser smoke (Layer 3), `IntegrityAndCleanupService::scanIntegrity()` menghasilkan **`clean: true`, `orphan_db_count: 0`, `orphan_s3_count: 0`**, dan **26 folder organisasi tetap utuh**.

---

## 8. Catatan Lingkungan Host Windows (Temuan Stage 2)

- Saat menguji unduhan presigned browser Chromium atas berkas bernama `.bin` dari `127.0.0.1:9012`, proses host **Internet Download Manager (`IDMan.exe`, PID `14092`)** mencegat respons unduhan dan menyuntikkan `HTTP 204 (Cache-Control: no-cache, Pragma: no-cache, Connection: close)` tanpa header CORS `Access-Control-Allow-Origin`.
- Smoke test Stage 2 telah beralih ke payload `.txt` agar lolos penuh tanpa mengganggu proses pengguna. **Rekomendasi sebelum Stage 4:** tambahkan `127.0.0.1` dan `localhost` ke daftar pengecualian (*Don't capture downloads from...*) pada IDM host atau jalankan Playwright dengan profil bersih bebas hook unduhan browser apabila Stage 4 menguji unduhan `.zip`/`.pdf`/`.bin` langsung lewat Chromium.

---

## 9. Isolasi Disaster Recovery E2E Stage 5 (`DISASTER_RECOVERY_E2E`)

- **Profil Environment (`backend/.env.e2e.dr` ter-gitignore, template [backend/.env.e2e.dr.example](file:///e:/bksda-superapp/backend/.env.e2e.dr.example)):**
  - `E2E_PROFILE=DISASTER_RECOVERY_E2E`, `E2E_SERVICE_IDENTITY=bksda-drive-e2e-dr-v1`, `E2E_EXPECTED_DB_IDENTITY=bksda-drive-e2e-db-dr-v1`.
  - PostgreSQL DR: `bksda_e2e_dr @ 127.0.0.1:5446/bksda_superapp_e2e_dr` (role non-superuser terpisah, `DB_PASSWORD=[REDACTED]`).
  - RustFS DR: `127.0.0.1:9022`, bucket private `bksda-drive-e2e-dr` dan `bksda-e2e-legacy-dr`, kredensial aplikasi least-privilege `bksda_e2e_dr_app_s3` (root key hanya untuk [provision_dr_env.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/provision_dr_env.php)).
  - Router Laravel DR on-demand: `127.0.0.1:8002` ([e2e-dr-server-router.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/e2e-dr-server-router.php)) memaksa env dari `backend/.env.e2e.dr`, `LARAVEL_STORAGE_PATH=backend/storage/e2e/dr`, dan `E2eSafetyGuard::enforceOrFail('DISASTER_RECOVERY_E2E')`.
- **Revalidasi `Phase01EnvironmentPreflightTest` Stage 5:** Memperluas suite dari `12` menjadi **`20/20 PASS` (`99` assertions)** dengan `8` tes DR baru (lolos 22/22 `DISASTER_RECOVERY_E2E`, blokir cross-profile Primary<->DR, blokir mismatch bucket/endpoint/kredensial/URL/marker DR, dan blokir profil tak dikenal / `.env.e2e.dr` hilang).
- **Restore Guard 8 Lapis & Cleanup:** Tooling [backup_restore_dr.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage5/backup_restore_dr.php) menegakkan 8 validasi fail-closed sebelum `pg_restore` / sinkronisasi S3, dan container DR + port `:8002` berhenti bersih sesudah eksekusi.

---

## 10. DR Recovery Gate Non-DB State & Pengaman Eksekusi Stage 6

- **DR Recovery Gate Persisten di Luar Database (`DrRecoveryGate`):** State recovery gate disimpan terpisah dari DB restore di `storage/e2e/dr/framework/dr-recovery-gate/<sha1(databaseIdentityKey)>.json` (atau path runtime terisolasi pada production) dengan checksum SHA-256, secara otomatis terkunci fail-closed setelah `pg_restore` di `backup_restore_dr.php` dan bertahan melewati restart runtime PHP hingga `php artisan drive:dr-reconcile` (`--dry-run`, `--apply` + checkpoint anti-rollback, `--reopen` + `--storage-isolated --confirm-manual-review --target-env --target-db`) selesai bersih.
- **Verifikasi Kebersihan Infrastruktur Pasca-Stage 6H:**
  - `bksda-e2e-db` (`:5445`) & `bksda-e2e-rustfs` (`:9012`) **`Up (healthy)`**; container DR `bksda-e2e-db-dr` & `bksda-e2e-rustfs-dr` **`Exited` (mati bersih)**.
  - Port uji `:8001`, `:8002`, `:3001`, `:5446`, `:9022` **`0` listener aktif**; container dev `:5435` / `:9002` tetap tidak tersentuh.
  - `IntegrityAndCleanupService::scanIntegrity()` (`clean: true`, `0` orphan DB/RustFS/multipart, `26/26` org folder) & `reconcileQuotas()` (`consistent: true`).

---

## 11. Guard Pra-Koneksi Stage 7 (`TargetEnvironmentGuard`), Sandbox PHP 8.4 & Domain Kanonik

- **`TargetEnvironmentGuard` Pra-Koneksi Terpusat ([TargetEnvironmentGuard.php](file:///e:/bksda-superapp/backend/app/Support/Security/TargetEnvironmentGuard.php)):** Dipasang sebelum query/koneksi pada `drive:dr-reconcile`, `drive:migrate-stage3b`, `drive:migrate-dereporting-keys`, `drive:reconcile-org-folders`, dan `drive:backfill-archive`:
  - Memblokir permanen port Dev DB `:5435` dan mendeteksi `APP_ENV=production` palsu (*spoofed*) yang mengarah ke DB/storage lokal/dev/E2E (`127.0.0.1`, `localhost`, `:5445`, `:5446`, `:9002`, `:9012`, `:9022`, `e2e`, `dev`) maupun kontradiksi `E2E_PROFILE`.
  - Mewajibkan `--target-env`, `--target-host`, `--target-port`, `--target-db`, `--confirm-target=<env>:<host>:<port>:<db>`, serta `--plan-checksum=<sha256-64hex>` dari `--dry-run` saat `--apply` pada environment production sah (`bksda_superapp`).
- **Sandbox PHP 8.4 (`bksda-security-sandbox:php84`):** Terverifikasi pada runtime `PHP 8.4.27` untuk lint seluruh file PHP (`app`, `config`, `database`) maupun eksekusi suite PHPUnit keamanan & Stage 7 (`72 passed, 1436 assertions`).
- **Domain Production Kanonik (Stage 7):** `https://bksdakaltim.web.id` (Web), `https://api.bksdakaltim.web.id` / `wss://api.bksdakaltim.web.id` (API/Reverb), dan `https://storage.bksdakaltim.web.id` (`NEXT_PUBLIC_STORAGE_ORIGIN`), tanpa refleksi `$http_origin` nginx maupun fallback `.net` / wildcard `*.supabase.co`.
- **Verifikasi Kebersihan Infrastruktur Pasca-Stage 7:** Dev DB `:5435` tidak tersentuh; `bksda-e2e-db` (`:5445`) ter-migrasi hingga `2026_11_27_000002_add_official_archive_versioning_to_drive_files`; container DR (`:5446`, `:9022`) dimatikan bersih kembali pasca-Layer 4; seluruh port uji (`:8001`, `:8002`, `:3001`) `0` listener; `scanIntegrity()` (`clean: true`, `0` orphan DB/S3, `26/26` lokasi) & `reconcileQuotas()` (`consistent: true`).
