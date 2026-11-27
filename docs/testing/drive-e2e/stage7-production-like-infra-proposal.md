# Proposal & Verifikasi Infrastruktur Production-Like Multi-Worker (`docker-compose.stage7-prodlike.yml`)

**Status:** `VERIFIED ON ISOLATED PRODLIKE STACK` (`PRODUCTION_LIKE_E2E` terisolasi pada `:5447`/`:9032`/`:8088`/`:8089`/`:3002`, bersih di-teardown `down -v`; **`PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**)  
**Tanggal:** 27 November 2026 *(Revisi R8)*  
**Target Domain Kanonik:** FE `https://bksdakaltim.web.id` | API `https://api.bksdakaltim.web.id` | Storage `https://storage.bksdakaltim.web.id`

---

## 1. Latar Belakang & Keselarasan Compose Production vs Prodlike

Berbeda dari `php -S 127.0.0.1:8001` single-worker pada Layer 3, pengujian `PRODUCTION_LIKE_E2E` mengeksekusi stack container Linux nyata (`php:8.4-fpm-alpine`, `memory_limit=128M`, OPcache, `CACHE_STORE=database`, `QUEUE_CONNECTION=database`, `BROADCAST_CONNECTION=reverb`, Nginx FastCGI, & Next.js standalone) pada [docker-compose.stage7-prodlike.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.stage7-prodlike.yml):

1. **Paritas UID `www-data` & Healthcheck Dependensi:**
   - Baik [docker-compose.dokploy.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.dokploy.yml) (target production aktif) maupun [docker-compose.stage7-prodlike.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.stage7-prodlike.yml) menjalankan `reverb`, `queue`, dan `scheduler` sebagai **`user: www-data`** (sama dengan worker `php-fpm` pada `backend`), dengan `depends_on: backend[-prodlike]: condition: service_healthy` (`grep -q php-fpm /proc/1/comm`). Hal ini mencegah konflik kepemilikan `root:root` vs `www-data` pada `dr-recovery-gate.lock` dan statefile DR.
   - **Aturan Wajib Operator (`docker exec -u www-data`):** Seluruh perintah CLI/Artisan (`migrate --force`, `drive:dr-reconcile`, `drive:dr-deliver-journal`, `drive:backfill-archive`) di Dokploy maupun prodlike wajib menyertakan **`-u www-data`**.
2. **Kebijakan Restart & Compose Legacy:**
   - [docker-compose.dokploy.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.dokploy.yml) (production aktif) memakai **`restart: always`**.
   - [docker-compose.stage7-prodlike.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.stage7-prodlike.yml) (uji terisolasi lokal) memakai **`restart: unless-stopped`** untuk memudahkan kontrol teardown dan uji restart container (`docker restart` worker/Reverb selama `LOCKED`).
   - [docker-compose.prod.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.prod.yml) berstatus **`DEPRECATED / LEGACY`** (tanpa service `reverb`; dipertahankan hanya untuk kompatibilitas guard).

---

## 2. Guard Isolasi Runtime & Trust Boundary Kunci DR

1. **Safety Guard Wajib (`PRODUCTION_LIKE_E2E`):**
   - `E2E_PROFILE=PRODUCTION_LIKE_E2E`, `E2E_SERVICE_IDENTITY=bksda-drive-prodlike-v1`.
   - `/__e2e_identity` memverifikasi port DB `5447`, S3 `:9032`, menolak keras `:5435`, `:8000`, `:9002`, serta hostname `bksdakaltim.*`.
2. **Isolasi Kunci Offline di Runtime Container (`R5` / `R1`):**
   - Seluruh 7 container runtime (`backend-prodlike`, `reverb-prodlike`, `queue-prodlike-1`, `queue-prodlike-2`, `scheduler-prodlike`, `nginx-backend-prodlike`, `frontend-prodlike`) diverifikasi memiliki **`manifest_hmac_key_present_in_runtime: false`** dan **`cutoff_key_present_in_runtime: false`**.
3. **Preflight Template Keuangan (`SPJDIPA.xlsx` & `Folu.xlsx`):**
   - Sebelum promosi ke Staging/Production, pastikan berkas template gitignored `/var/www/storage/app/templates/SPJDIPA.xlsx` dan `Folu.xlsx` terpasang dan terbaca oleh `www-data` di volume persisten aplikasi.

---

## 3. Matriks Skenario & Hasil Verifikasi (`R5` Reverb DR-Lock, Queue `>90s`, Benchmark & Batasan Host)

1. **Reverb Runtime DR-Lock (`R5` / `REV-07`):**
   - `reverb-dr-wrapper.sh` menjalankan loop pemantau `DrRecoveryGate` bersama event guard pada `PortalNotificationCreated`, `UserAccessChanged`, `AdminInboxChanged`, serta middleware `EnforceDrRecoveryGate` (`503` pada `/api/broadcasting/auth`).
   - Uji runtime memverifikasi: koneksi WS + channel private terautentikasi saat `OPEN` (`200`) -> transisi `--enter-recovery` memutus klien aktif & menghentikan listener port `:8089`/`:8088` dalam beberapa detik -> 3 broadcast event (direct & queued) ditolak -> `docker restart bksda-prodlike-reverb` (`unless-stopped`) tetap terisolasi selama `LOCKED` -> pasca `--apply` + `--reopen`, klien berhasil reconnect & reauth (`200`).
2. **Database Queue Advisory Lock & Pause `>90s` + Restart Worker:**
   - 2 replika `queue:work` (`www-data`) memproses job ber-advisory-lock dengan 0 duplikat arsip; selama `LOCKED`, `queue:work --once` memverifikasi `Queue::before` `release(60)` pada 2 siklus tanpa menaikkan `attempts` (`max_attempts: 0`, `failed_delta: 0`), termasuk setelah `docker restart` worker (`unless-stopped`) dan pause total `>90s`, lalu menuntaskan seluruh antrean pasca `--reopen`.
3. **Benchmark Multi-Worker & Batasan RAM Host Windows (`16 GiB`):**
   - Run historis awal `7.3` (`workers_2/4/8`, `20.31 ops/s`) dicatat sebagai **`HISTORICAL_PASS`**. Pada runner Final RC terinstrumentasi (`stage7-prodlike-runner.cjs`), `workers_1`, `workers_2`, dan `workers_4` dieksekusi penuh (`0` HTTP 5xx, `0` OOM pada `128M`, GeoJSON `10 MiB`, KML `49–50 MiB`, multipart `500 MiB`, streaming ZIP); tier **`workers_8` di-skip secara fail-safe sebagai `ENVIRONMENT_LIMITATION`** apabila `host_free_mem_mb < 2560` MiB pada host Windows 16 GiB.
4. **Teardown Wajib:** Setelah setiap run `stage7-prodlike-runner.cjs`, `.env.prodlike.docker` dihapus dan `docker compose -f docker-compose.stage7-prodlike.yml down -v` memastikan `0` container dan `0` volume tersisa. Hasil commit-bound terbaru dicatat pada laporan penerimaan eksternal (`CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`).
