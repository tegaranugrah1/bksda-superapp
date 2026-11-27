# Proposal & Verifikasi Infrastruktur Production-Like Multi-Worker (`7B` & `7C` / Workstream `7.3`)

**Status:** `EXECUTED & VERIFIED ON ISOLATED STAGE 7.3` (`PRODUCTION_LIKE_E2E` terisolasi pada `:5447`/`:9032`/`:8088`/`:8089`/`:3002`, bersih di-teardown `down -v`; **`PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**)  
**Tanggal:** 2026-11-27  
**Target Domain Kanonik:** FE `https://bksdakaltim.web.id` | API `https://api.bksdakaltim.web.id` | Storage `https://storage.bksdakaltim.web.id`

---

## 1. Latar Belakang & Alasan Wajib Terpisah dari E2E Windows Single-Worker

Selama Stage 1–6 (termasuk `stage5-load-performance.cjs`), runtime HTTP pengujian masih berjalan menggunakan `php -S 127.0.0.1:8001` pada Windows (`PHP 8.5.3` loop HTTP tunggal/serial, `CACHE_STORE=file`, `QUEUE_CONNECTION=sync`). Kondisi tersebut **tidak merepresentasikan perilaku production** Dokploy:

1. **Multi-worker concurrency nyata (`7B`)**: `php-fpm` worker pool, `queue:work --tries=3` (`database` queue), `scheduler`, dan `reverb` WebSocket berbagi volume `/var/www/storage/app` dan berkompetisi terhadap koneksi PostgreSQL 15 & RustFS S3 nyata.
2. **Validasi runtime PHP 8.4 container nyata**: Image runtime production memakai `php:8.4-fpm-alpine` + Nginx FastCGI (`client_max_body_size 25M`), sedangkan uji host Windows memakai PHP 8.5.3 dan sandbox lokal memakai `bksda-security-sandbox:php84` (`PHP 8.4.27` CLI).
3. **Rate-limiter & cache atomic counter (`7C`)**: `CACHE_STORE=database` pada PostgreSQL multi-worker vs file-cache contention.

---

## 2. Fakta Aktual Host & Inventaris Image Docker Lokal

Hasil observasi empiris langsung pada host Windows saat Stage 7 disiapkan:

| Komponen | Nilai Aktual Terukur | Implikasi |
| --- | --- | --- |
| **Total RAM Host** | `16.640.016 KB` (`~15,87 GiB`) | Cukup ketat bila menjalankan Docker WSL2 + Next build + Browser Playwright paralel. |
| **Free RAM Saat Observasi** | `~1,86–4,71 GiB` (rata-rata `~1,96 GiB` saat stack & IDE aktif) | Wajib batas memori ketat per kontainer dan eksekusi bertahap (`browser` tidak paralel penuh dengan `compile`). |
| **Disk Bebas (`C:` / `E:`)** | `C:` `161,30 GiB` free / `E:` `200,87 GiB` free | Kapasitas disk memadai untuk image & volume sementara terisolasi. |
| **Image Sudah Ter-cache Lokal** | `bksda-security-sandbox:php84` (895 MB), `php:8.4-cli-bookworm` (763 MB), `nginx:alpine` (93,4 MB), `postgres:15-alpine` (392 MB), `rustfs/rustfs:latest` (412 MB), `redis:7-alpine` (57,8 MB) | Komponen DB/RustFS/Nginx sudah tersedia lokal; syntax `PHP 8.4.27` sudah diverifikasi tanpa pull. |
| **Image BELUM Ter-cache Lokal** | `php:8.4-fpm-alpine`, `composer:2`, `node:22-alpine` | Memerlukan izin `docker pull` + `docker build` serta akses jaringan ke registry Docker Hub. |

---

## 3. Arsitektur Topologi Terisolasi & Guard `PRODUCTION_LIKE_E2E`

Agar pengujian multi-worker tidak pernah menyentuh Dev DB (`:5435` / `bksda_superapp`) ataupun server live `bksdakaltim.web.id`:

1. **Compose Khusus Terisolasi (`docker-compose.stage7-prodlike.yml` — akan dibuat bila disetujui):**
   - `db-prodlike`: `postgres:15-alpine` pada port terisolasi host **`127.0.0.1:5447`**, DB `bksda_superapp_prodlike`, user `bksda_prodlike`.
   - `rustfs-prodlike`: `rustfs/rustfs:latest` pada port **`127.0.0.1:9032`**.
   - `backend-prodlike`: hasil build `backend/Dockerfile` (`php:8.4-fpm-alpine`, `pm.max_children = 16`, `memory_limit = 128M`, DR gate guard sebelum `migrate --force`).
   - `queue-prodlike` (`1–2` replika `queue:work --tries=3`), `reverb-prodlike` (`port 8081`), `scheduler-prodlike` — semuanya mem-mount volume bersama terisolasi `prodlike-storage:/var/www/storage/app`.
   - `nginx-backend-prodlike`: `nginx:alpine` di **`127.0.0.1:8088`**.
2. **Safety Guard Wajib (`PRODUCTION_LIKE_E2E`):**
   - `E2E_PROFILE=PRODUCTION_LIKE_E2E`, `E2E_SERVICE_IDENTITY=bksda-drive-prodlike-v1`.
   - Endpoint preflight `/__e2e_identity` memverifikasi DB port `5447`, S3 `:9032`, dan memblokir keras `:5435`, `:8000`, `:9002`, serta hostname `bksdakaltim.*`.
3. **Batas Memori Kontainer (Total Budget Target `<= 2,6 GiB`):**
   - `db-prodlike`: `512m` | `rustfs-prodlike`: `384m` | `backend-prodlike` (FPM+Nginx): `640m` | `queue-prodlike`: `256m` | `reverb-prodlike`: `192m` | `nginx-backend-prodlike`: `64m` | `scheduler-prodlike`: `128m`.

---

## 4. Matriks Skenario Pengujian Multi-Worker (`7C`)

Jika disetujui untuk dijalankan, pengujian akan mengeksekusi minimal skenario berikut:

1. **Skenario Pekerja Konkuren `2 / 4 / 8` Worker HTTP Paralel:**
   - Benchmark p50/p95/p99 latency dan `0%` HTTP 5xx pada upload Drive + unduhan presigned + listing + check-conflicts saat `2`, `4`, dan `8` proses/VU HTTP konkuren benar-benar paralel via `nginx -> php-fpm`.
2. **Uji Kontensi Database Queue & Advisory Lock (`queue:work`):**
   - Menjalankan 2 replika `queue:work` secara bersamaan dengan job `ArchiveOfficialDocument` bertarget `(source_module, source_id)` yang sama -> membuktikan `pg_advisory_lock` mencegah duplikat revisi & `is_current_archive` tetap unik.
   - Mengaktifkan `DrRecoveryGate` pada satu kontainer dan memverifikasi kontainer `backend`, `queue`, `scheduler`, dan `reverb` membaca status `503` / pause yang konsisten tanpa menghabiskan `tries`.
3. **Uji GeoJSON/XML & Batas Memori `128M` di Kontainer Alpine Nyata:**
   - Upload `many_9_5mib.geojson` dan multi-Placemark `49 MiB` KML melalui Nginx FastCGI + PHP-FPM `128M` -> nol OOM, HTTP `201` untuk valid dan `422` untuk duplikat/kompleksitas berlebih.
4. **Uji Cache & Rate Limiter `CACHE_STORE=database`:**
   - Verifikasi 5x kredensial salah -> `422` lalu ke-6 -> `429` pada beban paralel multi-worker tanpa race counter.

---

## 5. Hasil Eksekusi Empiris Workstream 7.3 (`docker-compose.stage7-prodlike.yml`)

Setelah persetujuan resmi diterbitkan, seluruh stack 9-service production-like (`db-prodlike:5447`, `rustfs-prodlike:9032`, `backend-prodlike`, `nginx-backend-prodlike:8088`, `reverb-prodlike:8089`, `queue-prodlike-1`, `queue-prodlike-2`, `scheduler-prodlike`, `frontend-prodlike:3002`) berhasil di-build, diverifikasi preflight guard (`APP_ENV=production` spoofed ditolak `exit 1`; `/api/health` pra-bootstrap `503`; pasca `--init-bootstrap=fresh_install` + `--apply` + `--reopen --require-dual-control` mengembalikan `200`, `guard_passed: true`, `php_version: "8.4.28"`, `cache_store: "database"`, `queue_default: "database"`, `broadcast_default: "reverb"`), diuji beban penuh via `stage7-prodlike-runner.cjs` (`stage7-prodlike-evidence.json`, `exit 0`), lalu dihentikan & dihapus bersih (`docker compose down -v`, `0` listener tersisa pada `5447, 9032, 9033, 8088, 8089, 3002`).

### A. Tiga Temuan Production-Fidelity Nyata yang Terdeteksi Saat Build/Boot 7.3
1. **`backend/.dockerignore` mengecualikan `tests/Security/reverb-runtime.php`:** `backend/Dockerfile` memanggil `php tests/Security/reverb-runtime.php`, namun `backend/.dockerignore` sebelumnya mengecualikan seluruh `tests` (dan tidak mengecualikan `storage/e2e`), sehingga `docker build` produksi gagal hingga diperbaiki (konteks build mengecil ke `57.11kB`, verifikasi `pcntl` & `POSIX` lulus).
2. **`frontend/Dockerfile` belum meneruskan `ARG NEXT_BACKEND_INTERNAL_URL`:** `next.config.ts` menggabungkan target `rewrites()` ke `.next/routes-manifest.json` pada saat *build-time*; tanpa `ARG`/`ENV NEXT_BACKEND_INTERNAL_URL=http://nginx-backend-prodlike:80`, kontainer standalone mengarah ke `127.0.0.1:8088` (`FE_PROXY_HEALTH` gagal hingga diperbaiki -> `200 OK`).
3. **Urutan Start Worker Antrean vs Migrasi Awal:** Kontainer `queue-prodlike-1/2` yang start sebelum `artisan migrate --force` selesai sempat keluar (`SQLSTATE[42P01] relation "cache" does not exist`) sehingga memerlukan jaminan urutan migrasi DB/restart sebelum worker aktif memproses antrean.

### B. Ringkasan Metrik Empiris `stage7-prodlike-evidence.json`
- **Reverb WebSocket & Cache/Rate-Limiter (`database`):** Handshake WS `pusher:connection_established` sukses langsung via `:8089` (`7.63 ms`) & proxy Nginx `:8088` (`4.2 ms`); 6x burst login via Nginx multi-worker menghasilkan `[422, 422, 422, 422, 422, 429]`.
- **Dual Queue Worker + Advisory Lock + DR Pause/Resume + Scheduler:** 2 kontainer `queue:work` serempak -> `jobs_remaining=0`, `current_archive_count=1`, `failed_delta=0`; saat DR Gate aktif (`503`), `paused_jobs_count=2` tetap di antrean dengan `max_attempts_during_pause=0`, `failed_during_pause_delta=0`, dan pasca `--reopen` (seq `4`) seluruh job tuntas (`jobs_remaining_after_resume=0`, `current_archive_after_resume=1`, `failed_final_delta=0`, HTTP `200`); `schedule:run` & `drive:reconcile-org-folders --dry-run` keluar `0`.
- **PHP-FPM Scaling Benchmark (`0` HTTP 5xx di seluruh tier):**
  - `workers_2` (`3` proses): 5VU `12.43 ops/s` (`p50=230.79/p95=485.24ms`), 10VU `13.54`, 20VU `11.64`, 41VU `11.7 ops/s` (`p50=1654.64/p95=4210.34/p99=4331.44ms`).
  - `workers_4` (`5` proses): 5VU `20.77 ops/s` (`p50=118.98/p95=301.96ms`), 10VU `22.3`, 20VU `22.1`, 41VU `18.56 ops/s` (`p50=1166.92/p95=2740.52/p99=2788.82ms`).
  - `workers_8` (`9` proses): 5VU `20.67 ops/s` (`p50=135.46/p95=307.7ms`), 10VU `26.61`, 20VU `26.69`, 41VU `20.31 ops/s` (`p50=1061.63/p95=2615.35/p99=2661.58ms`).
- **Konsumsi RAM Kontainer (`workers_8`, total `< 500 MiB` terukur):** `db` `50.17MiB`, `rustfs` `113.1MiB`, `backend` `87.77MiB`, `nginx` `13.9MiB`, `reverb` `45.39MiB`, `queue-1` `63.34MiB`, `queue-2` `62.93MiB`, `scheduler` `15.77MiB`, `frontend` `44.86MiB`.
- **Validasi Streaming & Media Besar pada `PHP 8.4.28` `memory_limit=128M`:** GeoJSON `10.485.696 B` (`201`, `2097.21 ms`), GeoJSON over-limit `10.485.761 B` (`422`, `258.68 ms`), KML `51.372.681 B` (`6.243` placemark, `201`, `3125.06 ms`), multipart `500 MiB` (`524.288.000 B`, `20` part -> `201` + SHA-256 download match `true`, `33479.22 ms`), serta streaming ZIP (`2.098.450 B`) `5x` sekuensial + `2x` paralel seluruhnya `200 OK` dengan `php_fpm_oom_detected: false`.
