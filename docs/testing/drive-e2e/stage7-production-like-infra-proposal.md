# Proposal Infrastruktur Production-Like Multi-Worker (`7B` & `7C`)

**Status:** `PROPOSAL_ONLY — MENUNGGU PERSETUJUAN EKSPLISIT` (belum ada `docker pull`, `docker build`, maupun startup stack production-like yang dijalankan).  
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

## 5. Daftar Persetujuan Eksplisit yang Diperlukan Sebelum Eksekusi

1. Izin mengeksekusi `docker pull` untuk `php:8.4-fpm-alpine`, `composer:2`, dan (jika frontend diikutkan) `node:22-alpine`.
2. Izin mengeksekusi `docker build` & menyalakan stack `docker-compose.stage7-prodlike.yml` sementara selama verifikasi (dengan batas RAM `~2,6 GiB`), lalu mematikannya bersih setelah selesai.
3. Konfirmasi cakupan uji apakah `7C` mencakup build & serve kontainer `frontend` Next.js production (`NEXT_PUBLIC_STORAGE_ORIGIN=https://storage.bksdakaltim.web.id`) secara lokal di atas host loop, atau backend FPM + queue + nginx + RustFS saja.
