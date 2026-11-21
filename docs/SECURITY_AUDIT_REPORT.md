# Laporan Evaluasi Keamanan Menyeluruh — BKSDA SuperApp

**Tanggal Audit:** 22 November 2026  
**Ruang Lingkup:** Seluruh komponen monorepo `bksda-superapp` (`backend/` Laravel 13, `frontend/` Next.js 16, `mobile/` Expo/React Native 0.85, `hermes-agent/` AI & WhatsApp Gateway, serta konfigurasi Docker, Nginx, & RustFS).  
**Metodologi & Standar Referensi:**
- **OWASP API Security Top 10 (2023)**
- **OWASP Web Application Security Testing Guide / OWASP Top 10**
- **OWASP Mobile Application Security Verification Standard (MASVS) & MASTG**
- **Pendekatan:** *Source-first offensive code review* & *cluster hunting* secara *read-only* tanpa menyentuh sistem produksi atau data pengguna asli.

---

## 1. Ringkasan Arsitektur & Teknologi

| Komponen | Teknologi Utama | Peran Keamanan & Trust Boundary |
| :--- | :--- | :--- |
| **Backend (`backend/`)** | PHP 8.3/8.4, Laravel 13.7, Sanctum 4, Reverb (WebSocket), Maatwebsite Excel / PhpSpreadsheet, Flysystem S3 | Gerbang otentikasi (cookie stateful + Bearer token + 2FA TOTP), RBAC per-modul (`roleFor`, `module_roles`, `permissions`), penyimpanan file privat & BKSDA Drive. |
| **Frontend (`frontend/`)** | Next.js 16.4.6, React 18, Axios, React Query, DOMPurify, React Quill, Leaflet, Playwright-Core | Portal pegawai & publik, manajemen token client, render dokumen cetak/PDF server-side (`/surat/export-pdf`). |
| **Mobile (`mobile/`)** | Expo ~56, React Native 0.85, `expo-secure-store`, `react-native-webview`, `expo-print` | Klien Android/iOS pegawai, penyimpanan token di Keychain/Keystore, pratinjau dokumen WebView & ekspor PDF/MHTML. |
| **AI Sidecar (`hermes-agent/`)** | Node.js/TypeScript, Evolution API v2.3.7 (WhatsApp), Gemini NLU, Redis 7.2, PostgreSQL 16 | Bot asisten pegawai via WhatsApp; berkomunikasi ke `/api/agent/v1/*` menggunakan `X-Agent-Internal-Key` & state percakapan di Redis. |
| **Infrastruktur (`deploy/`, `docker-compose*.yml`)** | Docker Compose, Nginx, PostgreSQL 15, RustFS (S3-compatible) | Terminasi TLS/HTTP, reverse proxy `/api` & `/storage`, manajemen kredensial produksi. |

---

## 2. Daftar Ringkas Temuan (Total: 31 Temuan Terbukti — Putaran 1 & 2)

| ID | Tingkat Risiko | Nama Masalah | Komponen | Status |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **CRITICAL** | Eskalasi Hak Akses Global BKSDA Drive (`isDriveAdmin` Abaikan Role `'user'`) | Backend Core (`DriveAccess`) | **FIXED** |
| **SEC-02** | **CRITICAL** | Foto KTP Asli Ter-commit di Git & Terbuka Publik di `frontend/public/` | Frontend & Repo Hygiene | **FIXED** *(kode & file; perlu bersihkan Git history)* |
| **SEC-03** | **CRITICAL** | Redis Tanpa Password Terbuka di `0.0.0.0:6379` & Password DB Hardcoded di `hermes-agent` | Hermes Agent (`docker-compose.yml`) | **FIXED** |
| **SEC-04** | **HIGH** | Bypass Kunci Rahasia `/api/agent/*` akibat Logika `OR` + Whitelist IP Lokal | Backend (`RestrictAgentClientIp`) | **FIXED** |
| **SEC-05** | **HIGH** | Bypass Filter Aset BMN via Parameter Pollution Query vs JSON Body | Backend BMN (`AssetController`) | **FIXED** |
| **SEC-06** | **HIGH** | Manipulasi Sesi Percakapan Bot WhatsApp via Redis Tanpa Autentikasi | Hermes Agent (`stateMachine.ts`) | **FIXED** |
| **SEC-07** | **HIGH** | Endpoint Mutasi SPJ Keuangan Tanpa Middleware `role:admin,super_admin` & Rate Limit | Backend Keuangan (`Routes/api.php`) | **FIXED** |
| **SEC-08** | **HIGH** | Bypass CSRF Sesi Cookie dengan Bearer Token Sembarang + Preflight CORS Wildcard | Backend (`ValidateApiCsrfToken` & `nginx.conf`) | **FIXED** |
| **SEC-09** | **HIGH** | Subdomain `storage.bksdakaltim.net` Tidak Memblokir Folder Privat + HTTP Plaintext | Infrastruktur (`deploy/nginx.conf`) | **FIXED** *(Nginx; pastikan bucket policy RustFS privat)* |
| **SEC-10** | **HIGH** | Hardcoded Fallback Secret Produksi & `SESSION_SECURE_COOKIE: "false"` | Infrastruktur (`docker-compose.dokploy.yml`) | **FIXED** *(template; wajib rotasi secret di server)* |
| **SEC-11** | **HIGH** | Tidak Ada `.dockerignore` di `backend/` dan `frontend/` (Risiko `.env` Masuk Image) | Infrastruktur Docker | **FIXED** |
| **SEC-12** | **HIGH** | Stored XSS pada Popup Peta Kawasan Publik | Frontend (`KawasanMap.tsx`) | **FIXED** |
| **SEC-13** | **HIGH** | Potensi ReDoS (Pembekuan Event-Loop Server Next.js) di `POST /surat/export-pdf` | Frontend (`export-pdf/route.ts`) | **FIXED** |
| **SEC-14** | **MEDIUM-HIGH** | Bypass Filter SQL (`orWhere` Tanpa Grouping) di Modul DeReporting | Backend DeReporting | **FIXED** |
| **SEC-15** | **MEDIUM-HIGH** | `trustProxies(at: '*')` + `$proxy_add_x_forwarded_for` Membuka Spoofing IP Rate Limit | Backend & Nginx | **FIXED** |
| **SEC-16** | **MEDIUM-HIGH** | Paparan Nomor Rekening Bank Pegawai pada Relasi `SuratKeluar` | Backend Surat | **FIXED** |
| **SEC-17** | **MEDIUM-HIGH** | Risiko Spam Tanpa Batas pada Endpoint Publik `POST /api/surat-tugas/submit` via IP Spoofing | Backend SuratTugas | **MITIGATED** *(lewat SEC-15)* |
| **SEC-18** | **MEDIUM** | Bypass Isolasi RBAC Per-Modul di `DeReporting\InternalController` | Backend DeReporting | **FIXED** |
| **SEC-19** | **MEDIUM** | Penonaktifan 2FA (`DELETE /api/me/2fa`) Tidak Meminta Kode OTP/TOTP Aktif | Backend Auth (`AuthController`) | **FIXED** |
| **SEC-20** | **MEDIUM** | Excel Formula Injection & Race Condition `stockIn` pada Modul Inventory | Backend Inventory | **FIXED** |
| **SEC-21** | **MEDIUM** | Hardening CSP Frontend (`connect-src` Wildcard) & Backup Keychain/Backup Mobile | Frontend & Mobile (MASVS-STORAGE-1) | **FIXED** *(hardening tambahan di `next.config.ts`, `tokenStorage.ts`, `app.json`)* |
| **SEC-22** | **HIGH** | Endpoint Laporan Masyarakat (`EksternalController`) Terbuka untuk Pegawai Biasa & Bocorkan `ip_address` + PII | Backend DeReporting | **FIXED** |
| **SEC-23** | **HIGH** | *Self-Approval* & Manipulasi Status Tinjauan Laporan Internal (`InternalController::updateReview`) | Backend DeReporting | **FIXED** |
| **SEC-24** | **HIGH** | *Cross-Module Admin Escalation* (`$user->role` vs `isAdminFor('dereporting')`) & Kebocoran `s3_key` Null-Folder di `FormBuilderController` | Backend DeReporting | **FIXED** |
| **SEC-25** | **HIGH** | Orphaned S3 Objects saat Sesi Kedaluwarsa, Bug Return Array Fallback `initUpload`, & Pengecekan Polyglot Header di `DriveController` | Backend Drive S3 | **FIXED** |
| **SEC-26** | **HIGH** | Pembuatan Draf ST via WhatsApp (`AgentSuratTugasController`) Tanpa Filter Pegawai Aktif, Tanpa `created_by`, & Tanpa Idempotency Guard | Backend Agent & Hermes | **FIXED** |
| **SEC-27** | **MEDIUM-HIGH** | Subdomain `storage.bksdakaltim.net` Belum Memblokir Prefix `bmn/assets` (BPKB/STNK) & `bmn/power-of-attorneys` (KTP) | Infrastruktur (`deploy/nginx.conf`) | **FIXED** |
| **SEC-28** | **MEDIUM-HIGH** | Bug Urutan Pengecekan `Asset::canEmployeeView` & Kebocoran Foto BPKB/STNK via `AssetPhotoController::downloadAll` | Backend BMN | **FIXED** |
| **SEC-29** | **MEDIUM-HIGH** | Bypass Sanitasi *CSV Formula Injection* (Leading Whitespace, Header, & GPS `address_hint`) pada `FormBuilderController::exportCsv` | Backend DeReporting | **FIXED** |
| **SEC-30** | **MEDIUM** | `GEMINI_API_KEY` di URL Query String (`gemini.ts`) & Validasi `data:image/` + Security Headers di `/qr` | Hermes Agent | **FIXED** |
| **SEC-31** | **MEDIUM** | `EmployeeController::restore` Memaksa `is_active = true` pada Pegawai Pensiun/Keluar Tanpa Guard Super Admin | Backend Kepegawaian | **FIXED** |

---

## 3. Rincian Temuan & Langkah Perbaikan

### SEC-01 — Eskalasi Hak Akses Global BKSDA Drive (`isDriveAdmin` Abaikan Role `'user'`)
- **Tingkat Risiko:** **CRITICAL** *(OWASP API1:2023 / API5:2023)*
- **Lokasi:** [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php#L51-L59)
- **Penjelasan Bahasa Indonesia Sederhana:** Saat admin memberi pegawai akses ke modul Drive dengan peran biasa (`module_roles['drive'] = 'user'`), fungsi `isDriveAdmin()` tidak pernah mengecek nilai `module_roles['drive']`. Fungsi hanya mengecek apakah string `'drive'` ada di daftar `access_modules`. Akibatnya, setiap pegawai yang diberi akses modul Drive biasa otomatis mendapat kewenangan setara Admin Drive Global.
- **Skenario Penyalahgunaan:** Pegawai biasa (user) mengakses API `/api/drive` untuk membaca folder terbatas milik resor/unit lain, memindahkan kepemilikan file, menghapus file, atau membuat tautan publik (*public share*) ke dokumen rahasia.
- **Bukti Teknis:**
  ```php
  // Sebelum perbaikan (DriveAccess.php:51-59):
  public static function isDriveAdmin(User $user): bool
  {
      if ($user->role === 'super_admin') {
          return true;
      }

      $modules = $user->access_modules ?? [];
      return is_array($modules) && in_array('drive', $modules, true);
  }
  ```
- **Dampak:** Kebocoran dan manipulasi seluruh arsip organisasi dan pribadi di BKSDA Drive.
- **Cara Verifikasi Aman:** Jalankan unit test dengan user `role = 'user'`, `access_modules = ['drive']`, `module_roles = ['drive' => 'user']` dan pastikan `DriveAccess::isDriveAdmin($user)` bernilai `false`.
- **Perbaikan yang Diterapkan:** Memeriksa `module_roles['drive'] === 'admin'` (dengan kompatibilitas mundur apabila `module_roles` kosong penuh pada data uji lama).

---

### SEC-02 — Foto KTP Asli Ter-commit di Git & Terbuka Publik di `frontend/public/`
- **Tingkat Risiko:** **CRITICAL** *(Sensitive PII Exposure)*
- **Lokasi:** `frontend/public/ktp-hardi.jpeg` (terlacak di Git) & [PowerOfAttorneyDocument.tsx](file:///e:/bksda-superapp/frontend/src/app/bmn/reports/_components/PowerOfAttorneyDocument.tsx#L136-L139)
- **Penjelasan Bahasa Indonesia Sederhana:** Gambar KTP asli diletakkan di folder `frontend/public/` sehingga ikut dibundel ke server frontend Next.js dan dapat diunduh siapa saja dari internet tanpa perlu login. Selain itu, ada logika kode yang secara otomatis memunculkan URL `/ktp-hardi.jpeg` berdasarkan kecocokan NIP/nama pegawai tertentu.
- **Skenario Penyalahgunaan:** Siapa pun di internet membuka URL `https://<domain>/ktp-hardi.jpeg` atau menemukannya dari riwayat Git repositori.
- **Bukti Teknis:** `git ls-files` mencatat `frontend/public/ktp-hardi.jpeg` dan `PowerOfAttorneyDocument.tsx:136-139` melakukan fallback ke `/ktp-hardi.jpeg`. *(Selain itu, file sensitif lokal seperti `.pem`, `service-account.json`, dump SQL, dan `employees_export.json` tersimpan di root workspace lokal — meski sudah di-`.gitignore`, harus tetap diamankan di luar folder proyek).*
- **Dampak:** Kebocoran identitas resmi pegawai (NIK, foto, alamat, tanda tangan).
- **Cara Verifikasi Aman:** Pastikan file tidak ada di `frontend/public/` dan request ke `/ktp-hardi.jpeg` menghasilkan `404`.
- **Perbaikan yang Diterapkan:** Menghapus `frontend/public/ktp-hardi.jpeg` serta menghapus logika fallback hardcoded dari `PowerOfAttorneyDocument.tsx`. **Tindakan lanjutan wajib oleh pemilik repo:** bersihkan riwayat Git (`git filter-repo`) jika repositori bersifat terbuka/multi-kontributor.

---

### SEC-03 & SEC-06 — Redis Tanpa Password di `0.0.0.0:6379` & Password DB Hardcoded (`hermes-agent`)
- **Tingkat Risiko:** **CRITICAL / HIGH** *(OWASP API8:2023 — Security Misconfiguration)*
- **Lokasi:** [hermes-agent/docker-compose.yml](file:///e:/bksda-superapp/hermes-agent/docker-compose.yml#L8-L21) & [stateMachine.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/conversation/stateMachine.ts#L20-L24)
- **Penjelasan Bahasa Indonesia Sederhana:** Container `hermes-redis` berjalan tanpa password dan membuka port `6379` ke semua antarmuka jaringan (`0.0.0.0`). Redis ini dipakai oleh `stateMachine.ts` untuk menyimpan antrean pesan (`buffer:msg:<phone>`) dan status konfirmasi aksi sensitif pegawai (`session:user:<phone>` seperti pengajuan cuti/ST). Di file yang sama, password PostgreSQL Evolution API tertulis langsung secara *plaintext*.
- **Skenario Penyalahgunaan:** Penyerang yang menjangkau port `6379` host Hermes dapat menyuntikkan atau memodifikasi sesi konfirmasi pegawai di Redis tanpa perlu menguasai WhatsApp korban, atau mengakses data cache Evolution API.
- **Dampak:** Pemalsuan percakapan/konfirmasi pengajuan cuti atau Surat Tugas atas nama pegawai serta paparan kredensial DB gateway WhatsApp.
- **Cara Verifikasi Aman:** Periksa `hermes-agent/docker-compose.yml` dan jalankan `ss -tulpn | grep 6379` di host produksi untuk memastikan port tidak terekspos ke luar.
- **Perbaikan yang Diterapkan:** Menghapus publikasi port `6379:6379` dari host, mewajibkan `--requirepass ${REDIS_PASSWORD:?...}` di Redis serta `REDIS_PASSWORD` di `stateMachine.ts` & Evolution API, dan mewajibkan `POSTGRES_PASSWORD` dari `.env`.

---

### SEC-04 — Bypass Kunci Rahasia `/api/agent/*` akibat Logika `OR` + Whitelist IP Lokal
- **Tingkat Risiko:** **HIGH** *(OWASP API2:2023 — Broken Authentication)*
- **Lokasi:** [RestrictAgentClientIp.php](file:///e:/bksda-superapp/backend/app/Modules/Agent/Middleware/RestrictAgentClientIp.php#L16-L40) & [backend/nginx.conf](file:///e:/bksda-superapp/backend/nginx.conf#L36)
- **Penjelasan Bahasa Indonesia Sederhana:** Middleware `RestrictAgentClientIp` mengizinkan request masuk jika **IP pengirim ada di whitelist ATAU token kunci rahasia valid**. Daftar whitelist mencakup `127.0.0.1`, `::1`, dan IP container/host (`192.168.100.203`). Saat request melewati reverse proxy lokal (Nginx -> PHP-FPM `127.0.0.1:9000` atau proxy internal Dokploy), `REMOTE_ADDR` terlihat sebagai IP yang di-whitelist sehingga pengecekan `X-Agent-Internal-Key` dilewati total.
- **Skenario Penyalahgunaan:** Pihak yang merutekan request via reverse proxy lokal dapat memanggil `/api/agent/v1/leaves/request` atau `/api/agent/v1/surat-tugas/draft` tanpa memiliki `AGENT_INTERNAL_KEY`.
- **Dampak:** Pengajuan cuti/draf ST palsu atas nama pegawai mana saja tanpa kunci autentikasi agen.
- **Cara Verifikasi Aman:** Pastikan unit test `AgentModuleTest` & `StKepegawaianSecurityClosureTest` tetap lulus dengan `X-Agent-Internal-Key` wajib valid ketika dikonfigurasi.
- **Perbaikan yang Diterapkan:** Mengubah logika middleware agar ketika `services.agent.internal_key` terkonfigurasi, `X-Agent-Internal-Key` **selalu wajib valid** (tidak dapat dilewati hanya karena `REMOTE_ADDR` lokal).

---

### SEC-05 — Bypass Filter Aset BMN (`CheckModuleAccess` vs `AssetController::index`)
- **Tingkat Risiko:** **HIGH** *(OWASP API1:2023 — Broken Object Level Authorization)*
- **Lokasi:** [CheckModuleAccess.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/CheckModuleAccess.php#L55-L58) & [AssetController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetController.php#L43-L44)
- **Penjelasan Bahasa Indonesia Sederhana:** `CheckModuleAccess` mengizinkan pegawai non-BMN memanggil `GET /api/bmn/assets` jika query string URL mencantumkan `?employee_id=<id_sendiri>`. Namun `AssetController::index()` mengambil filter menggunakan `$request->all()` yang menggabungkan query string dengan body JSON (di mana body JSON menimpa query string).
- **Skenario Penyalahgunaan:** Pegawai biasa mengirim `GET /api/bmn/assets?employee_id=<id_sendiri>` dengan body JSON `{"employee_id": ""}` atau `{"employee_id": <id_lain>}` sehingga middleware meloloskan, tetapi query mengembalikan seluruh aset instansi.
- **Dampak:** Kebocoran daftar aset negara (hingga 2.000 baris per halaman) kepada akun tanpa hak modul BMN.
- **Perbaikan yang Diterapkan:** Mengganti `$request->all()` menjadi `$request->query()` pada `AssetController::index()`, sekaligus memaksa filter `employee_id` ke ID pegawai milik user login apabila user bukan `super_admin` dan tidak memiliki akses modul `bmn`.

---

### SEC-07 — Endpoint Mutasi SPJ Keuangan Tanpa Middleware Role & Rate Limit
- **Tingkat Risiko:** **HIGH** *(OWASP API5:2023 — Broken Function Level Authorization)*
- **Lokasi:** [backend/app/Modules/Keuangan/Routes/api.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Routes/api.php#L8-L17)
- **Penjelasan Bahasa Indonesia Sederhana:** Route `POST`, `PUT`, `DELETE`, dan `PATCH /status` pada `/api/keuangan/spj` hanya memeriksa `module.access:keuangan`, berbeda dengan `/api/keuangan/visum` di bawahnya yang sudah mewajibkan `role:admin,super_admin` dan `throttle:30,1`.
- **Skenario Penyalahgunaan:** User biasa yang memiliki akses baca/portal modul `keuangan` dapat memodifikasi, mengubah status persetujuan, atau menghapus catatan SPJ keuangan.
- **Perbaikan yang Diterapkan:** Membungkus seluruh endpoint mutasi SPJ dengan middleware `['role:admin,super_admin', 'throttle:30,1']` dan membatasi route baca/ekspor dengan `throttle:120,1`.

---

### SEC-08 — Bypass CSRF via Dummy Bearer Token + Preflight CORS Wildcard di Nginx
- **Tingkat Risiko:** **HIGH** *(OWASP API8:2023 — CSRF / CORS Misconfiguration)*
- **Lokasi:** [ValidateApiCsrfToken.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/ValidateApiCsrfToken.php#L32-L39) & [backend/nginx.conf](file:///e:/bksda-superapp/backend/nginx.conf#L10-L34)
- **Penjelasan Bahasa Indonesia Sederhana:** `ValidateApiCsrfToken` melewati validasi CSRF hanya karena header `Authorization: Bearer ...` ada (meskipun token-nya palsu/kosong secara validitas) pada request browser yang membawa cookie sesi. Di sisi lain, `backend/nginx.conf` membalas setiap preflight `OPTIONS` dengan memantulkan origin pengirim apa pun (`$http_origin`) beserta `Access-Control-Allow-Credentials: true`.
- **Skenario Penyalahgunaan:** Situs eksternal berbahaya meminta browser korban melakukan preflight CORS (diizinkan oleh Nginx) lalu mengirim permintaan mutasi memakai cookie sesi Laravel disertai header `Authorization: Bearer dummy` untuk melewati middleware CSRF Laravel.
- **Perbaikan yang Diterapkan:**
  1. Menghapus blok `if ($request_method = 'OPTIONS')` wildcard di `backend/nginx.conf` agar preflight sepenuhnya ditangani oleh konfigurasi whitelist CORS resmi Laravel (`config/cors.php`).
  2. Memperketat `ValidateApiCsrfToken::inExceptArray()` sehingga jika cookie sesi Laravel ikut terkirim di request, pengecualian CSRF hanya berlaku bila Bearer token benar-benar valid di tabel `PersonalAccessToken`.

---

### SEC-09 — Subdomain Storage Tidak Memblokir Folder Privat + HTTP Plaintext
- **Tingkat Risiko:** **HIGH** *(OWASP API8:2023)*
- **Lokasi:** [deploy/nginx.conf](file:///e:/bksda-superapp/deploy/nginx.conf#L33-L41), [L96-L108](file:///e:/bksda-superapp/deploy/nginx.conf#L96-L108), [L146-L163](file:///e:/bksda-superapp/deploy/nginx.conf#L146-L163)
- **Penjelasan Bahasa Indonesia Sederhana:** Blokir `return 403` untuk file privat hanya diterapkan di server `bksdakaltim.net`, sedangkan server `storage.bksdakaltim.net` meneruskan semua path langsung ke `http://rustfs:9000` tanpa blokir folder `private/` maupun `surat-tugas/`. Di samping itu, blokir di domain utama hanya menyebut 4 subfolder spesifik alih-alih seluruh `private/`.
- **Perbaikan yang Diterapkan:** Memperluas regex blokir menjadi `^/storage/(private|surat-tugas)/` di domain utama serta menambahkan blokir `^/(bksda/)?(private|surat-tugas)/` di blok `storage.bksdakaltim.net`. *(Wajib diverifikasi di RustFS produksi bahwa bucket utama tetap menggunakan ACL privat untuk prefix `private/`).*

---

### SEC-10 — Hardcoded Fallback Secret Produksi & `SESSION_SECURE_COOKIE: "false"`
- **Tingkat Risiko:** **HIGH** *(OWASP API8:2023)*
- **Lokasi:** [docker-compose.dokploy.yml](file:///e:/bksda-superapp/docker-compose.dokploy.yml#L8), [L47-L55](file:///e:/bksda-superapp/docker-compose.dokploy.yml#L47-L55), [L72-L73](file:///e:/bksda-superapp/docker-compose.dokploy.yml#L72-L73), [L146-L205](file:///e:/bksda-superapp/docker-compose.dokploy.yml#L146-L205)
- **Penjelasan Bahasa Indonesia Sederhana:** File compose produksi memiliki nilai fallback default yang tertanam untuk `APP_KEY`, `DB_PASSWORD`, `REVERB_APP_KEY`, dan `REVERB_APP_SECRET`, serta menonaktifkan `SESSION_SECURE_COOKIE` secara paksa (`"false"`).
- **Perbaikan yang Diterapkan:** Mengubah fallback secret menjadi wajib diisi melalui environment (`:?... must be set`) dan mengubah default `SESSION_SECURE_COOKIE` ke `true`. **Wajib rotasi** `APP_KEY`, `DB_PASSWORD`, dan kredensial Reverb yang sebelumnya tertulis di file ini pada environment server produksi.

---

### SEC-11 — Ketiadaan `.dockerignore` di `backend/` dan `frontend/`
- **Tingkat Risiko:** **HIGH** *(Sensitive Data in Container Build)*
- **Lokasi:** [backend/Dockerfile](file:///e:/bksda-superapp/backend/Dockerfile#L45) & `frontend/Dockerfile`
- **Penjelasan Bahasa Indonesia Sederhana:** Perintah `COPY . .` menyalin seluruh isi direktori saat image Docker dibangun. Tanpa `.dockerignore`, file lokal seperti `.env`, `.env.local`, log error, atau dump SQL dapat ikut terkemas ke dalam container image.
- **Perbaikan yang Diterapkan:** Membuat `backend/.dockerignore` dan `frontend/.dockerignore` yang mengecualikan `.env*` (kecuali `.env.example`), `.git`, log, backup SQL/ZIP, kunci `.pem`, serta `node_modules`/`vendor`.

---

### SEC-12 — Stored XSS pada Popup Peta Kawasan Publik
- **Tingkat Risiko:** **HIGH** *(OWASP A03:2021 — Injection / XSS)*
- **Lokasi:** [KawasanMap.tsx](file:///e:/bksda-superapp/frontend/src/app/(publik)/kawasan/_components/KawasanMap.tsx#L137-L174)
- **Penjelasan Bahasa Indonesia Sederhana:** Nilai `center.nama`, `m.nama`, `m.tipe_kawasan`, `m.thumbnail_path`, dan `m.slug` dimasukkan langsung ke string HTML popup Leaflet (`.bindPopup(...)`) tanpa *HTML escaping*.
- **Dampak:** Payload HTML/JavaScript yang tersimpan di field kawasan akan dieksekusi di browser pengunjung dan admin ketika marker peta dibuka.
- **Perbaikan yang Diterapkan:** Menambahkan fungsi `escapeHtml()` pada seluruh field dinamis yang dirender di `.bindPopup()` serta menyandikan `m.slug` dan path thumbnail dengan aman.

---

### SEC-13 — Potensi ReDoS di Endpoint `POST /surat/export-pdf`
- **Tingkat Risiko:** **HIGH** *(OWASP API4:2023 — DoS)*
- **Lokasi:** [frontend/src/app/surat/export-pdf/route.ts](file:///e:/bksda-superapp/frontend/src/app/surat/export-pdf/route.ts#L117-L126)
- **Penjelasan Bahasa Indonesia Sederhana:** Fungsi `sanitizeHtmlForPdf()` menjalankan regex multi-baris dengan quantifier bersarang/non-greedy (`[^>]*>[\s\S]*?<\/...`) secara sinkron pada input HTML hingga 10 MB. Input tanpa tag penutup menyebabkan kompleksitas waktu kuadratik (`O(n²)`) yang dapat membekukan event-loop Next.js. *(Proteksi SSRF pada Playwright via `javaScriptEnabled: false` dan `page.route` abort sudah berjalan baik).*
- **Perbaikan yang Diterapkan:** Mengganti regex ber-backtracking pada `sanitizeHtmlForPdf()` dengan pencocokan token linear `O(n)` yang menonaktifkan tag berbahaya (`<script`, `<iframe`, `<object`, `<embed`, `<base`, `<link`, `<form`, `<meta http-equiv`), atribut `on*=`, serta skema `javascript:` tanpa pola `[^>]*>[\s\S]*?`.

---

### SEC-14 & SEC-18 — Bypass Filter SQL (`orWhere`) & Isolasi RBAC Modul di `DeReporting`
- **Tingkat Risiko:** **MEDIUM-HIGH / MEDIUM** *(OWASP API3:2023 & API5:2023)*
- **Lokasi:**
  - [OperatorController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/OperatorController.php#L27-L31)
  - [EksternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/EksternalController.php#L24-L34)
  - [InternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/InternalController.php#L22), [L337](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/InternalController.php#L337), [L386](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/InternalController.php#L386)
- **Penjelasan Bahasa Indonesia Sederhana:** `orWhere` tanpa closure memecah syarat `dereporting_role = 'operator'` (di `OperatorController`) dan filter `status` (di `EksternalController`), sehingga user non-operator atau laporan berstatus lain ikut terbaca. Di `InternalController`, pengecekan `$user->role` global mengizinkan admin modul lain mengakses laporan internal terbatas.
- **Perbaikan yang Diterapkan:** Membungkus pencarian dengan closure `where(function ($q) { ... })` di kedua controller, serta mengganti pengecekan role di `InternalController` menggunakan `$user->isAdminFor('dereporting')`.

---

### SEC-15 & SEC-17 — `trustProxies('*')` + Spoofing IP Rate Limit (termasuk `/api/surat-tugas/submit`)
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API4:2023)*
- **Lokasi:** [backend/bootstrap/app.php](file:///e:/bksda-superapp/backend/bootstrap/app.php#L26) & [deploy/nginx.conf](file:///e:/bksda-superapp/deploy/nginx.conf#L28)
- **Penjelasan Bahasa Indonesia Sederhana:** Karena Laravel mempercayai seluruh IP (`*`) dan Nginx memakai `$proxy_add_x_forwarded_for`, penyerang dapat memalsukan header `X-Forwarded-For` untuk mengelabui `$request->ip()`. Hal ini memungkinkan bypass rate limit pada login, 2FA, reset password, public share, serta membanjiri endpoint pengajuan publik `POST /api/surat-tugas/submit`.
- **Perbaikan yang Diterapkan:** Membatasi `trustProxies` ke subnet private/loopback (`127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16` atau `env('TRUSTED_PROXIES')`) dan mengubah edge proxy di `deploy/nginx.conf` menggunakan `$remote_addr` untuk `X-Forwarded-For`.

---

### SEC-16 — Paparan Nomor Rekening Bank Pegawai pada Relasi `SuratKeluar`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API3:2023 — Excessive Data Exposure)*
- **Lokasi:** [SuratKeluarController.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratKeluarController.php#L31) (serta baris [107](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratKeluarController.php#L107), [113](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratKeluarController.php#L113), [158](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratKeluarController.php#L158))
- **Penjelasan Bahasa Indonesia Sederhana:** `SuratKeluarController` memuat relasi `penandatangan` (model `Employee`) dan `creator` (model `User`) secara penuh tanpa membatasi kolom, sehingga field `nomor_rekening`, `nama_bank`, dan `inactive_notes` ikut terserialisasi ke pengguna modul Surat biasa.
- **Perbaikan yang Diterapkan:** Membatasi kolom eager-loading secara eksplisit (`penandatangan:id,nip,nama_lengkap,jabatan,pangkat_golongan,satuan_kerja,resor,location_id,is_active` dan `creator:id,name,username,role`).

---

### SEC-19 — Penonaktifan 2FA Tidak Meminta Kode OTP/TOTP Aktif
- **Tingkat Risiko:** **MEDIUM** *(OWASP MASVS-AUTH)*
- **Lokasi:** [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php#L1017-L1037)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint `DELETE /api/me/2fa` hanya meminta `current_password` tanpa memverifikasi kode authenticator 6-digit (atau recovery code) yang sedang aktif.
- **Perbaikan yang Diterapkan:** Mewajibkan validasi kode TOTP (anti-replay) atau salah satu recovery code apabila `two_factor_confirmed_at !== null` pada akun user.

---

### SEC-20 — Excel Formula Injection & Race Condition `stockIn` di Modul Inventory
- **Tingkat Risiko:** **MEDIUM** *(Injection & Concurrency Flaw)*
- **Lokasi:** [InventoryService.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Services/InventoryService.php#L20-L34), [ItemExport.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Exports/ItemExport.php#L43-L53), & [TransactionExport.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Exports/TransactionExport.php#L44-L57)
- **Penjelasan Bahasa Indonesia Sederhana:** `stockIn()` tidak memakai `->lockForUpdate()` saat membaca & menambah stok, dan ekspor Excel `ItemExport` / `TransactionExport` tidak menetralkan awalan rumus Excel (`=`, `+`, `-`, `@`).
- **Perbaikan yang Diterapkan:** Menambahkan `lockForUpdate()` pada transaksi `stockIn()` serta sanitasi awalan formula pada `ItemExport` dan `TransactionExport`.

---

### SEC-21 — Hardening CSP Frontend & Perlindungan Keychain/Backup Mobile (MASVS-STORAGE-1)
- **Tingkat Risiko:** **MEDIUM** *(OWASP MASVS-STORAGE-1 & Web Hardening)*
- **Lokasi:** [frontend/next.config.ts](file:///e:/bksda-superapp/frontend/next.config.ts#L4-L20), [backend/config/cors.php](file:///e:/bksda-superapp/backend/config/cors.php#L20-L28), [backend/config/sanctum.php](file:///e:/bksda-superapp/backend/config/sanctum.php#L8-L11), [mobile/src/lib/auth/tokenStorage.ts](file:///e:/bksda-superapp/mobile/src/lib/auth/tokenStorage.ts#L28), & [mobile/app.json](file:///e:/bksda-superapp/mobile/app.json#L13-L23)
- **Penjelasan Bahasa Indonesia Sederhana:**
  - `connect-src` di CSP frontend sebelumnya mengizinkan skema `http: https: ws: wss:` secara terbuka ke domain mana pun.
  - `SecureStore.setItemAsync()` di aplikasi mobile belum mengatur `keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY`, sehingga token iOS bisa ikut tersalin ke iCloud backup, dan `app.json` Android belum menetapkan `allowBackup: false`.
- **Perbaikan yang Diterapkan:**
  - Memisahkan kebijakan CSP `connect-src` di `next.config.ts` serta daftar origin/domain di `cors.php` & `sanctum.php` berbasis `NODE_ENV` / `APP_ENV`: saat **development** (`!== production`) endpoint LAN lokal (`192.168.100.183` / `192.168.100.176` port `3000`, `8000`, `8080`, `8081`, `9000`, `9002`) tetap diizinkan agar akses dev dari desktop maupun HP lancar; sedangkan saat **production** semua wildcard `http:/ws:` dan IP lokal dihapus sehingga hanya mengizinkan domain resmi HTTPS/WSS.
  - Menambahkan opsi `WHEN_UNLOCKED_THIS_DEVICE_ONLY` saat menyimpan token di `SecureStore` dan `"allowBackup": false` di `mobile/app.json`.

---

### SEC-22 — Endpoint Laporan Masyarakat (`EksternalController`) Terbuka untuk Pegawai Biasa & Bocorkan `ip_address` + PII
- **Tingkat Risiko:** **HIGH** *(OWASP API1:2023 / API3:2023 / API5:2023)*
- **Lokasi:** [DeReporting/Routes/api.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Routes/api.php#L45-L48), [EksternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/EksternalController.php#L14-L145), & [Ekternal.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Models/Ekternal.php#L16)
- **Penjelasan Bahasa Indonesia Sederhana:** Rute `GET /api/dereporting/eksternals`, `/eksternals/{id}`, dan `/eksternals/{id}/download` diletakkan di luar grup middleware `role:admin,super_admin` dan tidak melakukan pemeriksaan peran di controller. Selain itu, model `Ekternal` belum menyembunyikan `ip_address` di `$hidden`, sehingga seluruh pegawai biasa di modul `dereporting` bisa mengunduh identitas pelapor masyarakat (`nama_pelapor`, `no_hp`, `email`, `ip_address`, dan lampiran berkas).
- **Perbaikan yang Diterapkan:** Menambahkan `$hidden = ['ip_address']` pada model `Ekternal` serta guard `ensureCanManageExternalReports($request)` (khusus Admin DeReporting atau Operator DeReporting) pada `index`, `show`, `updateStatus`, `downloadFile`, dan `destroy`.

---

### SEC-23 — *Self-Approval* & Manipulasi Status Tinjauan Laporan Internal (`InternalController::updateReview`)
- **Tingkat Risiko:** **HIGH** *(OWASP API5:2023 — Broken Function Level Authorization)*
- **Lokasi:** [InternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/InternalController.php#L303-L418)
- **Penjelasan Bahasa Indonesia Sederhana:** `PUT /api/dereporting/internals/{id}/review` sebelumnya memakai helper izin baca (`userCanAccessReport()`), yang mengembalikan `true` jika pemanggil adalah pengunggah laporan itu sendiri atau laporan berskop `all`. Akibatnya pegawai biasa bisa me-review/menyetujui laporannya sendiri (`review_status = 'sesuai'`) atau mengubah catatan review laporan scope `all` milik pegawai lain.
- **Perbaikan yang Diterapkan:** Mengganti pemeriksaan di `updateReview()` dengan helper khusus `userCanReviewReport()` yang menolak *self-review* oleh pengunggah non-admin dan mewajibkan peran Admin DeReporting, permission `dereporting.view_all`, Operator bidang terkait, atau penerima eksplisit (`recipients`).

---

### SEC-24 & SEC-29 — *Cross-Module Admin Escalation*, Kebocoran `s3_key` Null-Folder, & Bypass *CSV Formula Injection* di `FormBuilderController`
- **Tingkat Risiko:** **HIGH / MEDIUM-HIGH** *(OWASP API1:2023 & CWE-1236)*
- **Lokasi:** [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php#L137-L375), [L955-L962](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php#L955-L962)
- **Penjelasan Bahasa Indonesia Sederhana:**
  1. Tujuh method (`update`, `destroy`, `duplicate`, `responses`, `exportCsv`, `downloadAttachment`, `summary`) mengecek `!in_array($user->role, ['admin', 'super_admin'])` global alih-alih `$user->isAdminFor('dereporting')`, sehingga Admin modul lain otomatis mendapat hak admin penuh atas form dan tanggapan DeReporting.
  2. Pada `summary()`, form hasil duplikasi (`drive_folder_id = null`) menjalankan `where('folder_id', null)` dan ikut mengembalikan `s3_key` internal ke JSON.
  3. Pada `exportCsv()`, sanitasi rumus CSV belum memblokir spasi/kontrol di awal sel serta belum diterapkan ke header label pertanyaan dan koordinat `address_hint`.
- **Perbaikan yang Diterapkan:** Mengganti ke-7 pengecekan role global dengan `$user->isAdminFor('dereporting')`, menjaga query `$recentFiles` hanya jika `$form->drive_folder_id` terisi tanpa menyertakan kolom `s3_key`, serta menerapkan helper `$safeCell` dengan pola `/^(?:[\s\x00-\x1F]*[=+\-@]|[\t\r])/` ke header, GPS `address_hint`, dan nilai jawaban CSV.

---

### SEC-25 — Orphaned S3 Objects saat Upload Kedaluwarsa, Bug Fallback Array `initUpload`, & Active Tag Inspection di `DriveController`
- **Tingkat Risiko:** **HIGH** *(OWASP API4:2023 & File Upload Integrity)*
- **Lokasi:** [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php#L465-L715)
- **Penjelasan Bahasa Indonesia Sederhana:**
  1. Ketika sesi presigned upload S3/RustFS kedaluwarsa (`expires_at <= now()`), status di DB menjadi `aborted` / diabaikan dari kuota tanpa menghapus objek fisik di S3 yang terlanjur diunggah.
  2. Pada blok fallback multipart `initUpload()`, field `presigned_url` dikembalikan sebagai array mentah alih-alih string URL.
  3. Pada `completeUpload()`, berkas biner yang terdeteksi sebagai `application/octet-stream` belum dipindai dari tag aktif `<script` / `<svg` / `<html` / `<?php`.
- **Perbaikan yang Diterapkan:** Membersihkan objek S3 yatim untuk upload yang kedaluwarsa baik di `initUpload()` maupun saat klaim sesi kedaluwarsa di `completeUpload()`, menormalkan string `presigned_url` pada blok fallback multipart, serta menolak header berkas yang mengandung tag HTML/SVG/Script/PHP.

---

### SEC-26 & SEC-30 — Hardening Endpoint Draf ST WhatsApp (`AgentSuratTugasController`) & Keamanan Key/QR pada `hermes-agent`
- **Tingkat Risiko:** **HIGH / MEDIUM** *(Authorship Integrity & Credential Hygiene)*
- **Lokasi:** [AgentSuratTugasController.php](file:///e:/bksda-superapp/backend/app/Modules/Agent/Controllers/AgentSuratTugasController.php#L53-L95), [gemini.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/nlu/gemini.ts#L89-L109), & [index.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/index.ts#L64-L250)
- **Penjelasan Bahasa Indonesia Sederhana:**
  1. `AgentSuratTugasController::createDraftSuratTugas` belum menyaring personel aktif (`effectiveActive()`), belum mengisi `created_by`, dan belum memiliki guard duplikasi/idempotency seperti `AgentLeaveController`.
  2. `hermes-agent` mengirim `GEMINI_API_KEY` lewat query string URL (`?key=`) yang rentan terekam log HTTP/error Axios, serta halaman `/qr` belum memasang header anti-clickjacking & validasi prefix `data:image/`.
- **Perbaikan yang Diterapkan:** Menyaring `Employee::effectiveActive()`, mengisi `created_by` dari akun User personel, serta memasang guard idempotency 10 menit di `AgentSuratTugasController`; memindahkan `GEMINI_API_KEY` ke header HTTP `x-goog-api-key` di `gemini.ts`; menambahkan header `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, dan pemeriksaan `startsWith('data:image/')` di halaman `/qr`.

---

### SEC-27 — Perlindungan Prefix Dokumen Rahasia BMN (`bmn/assets`, `bmn/power-of-attorneys`) pada `deploy/nginx.conf`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Defense-in-Depth Storage Exposure)*
- **Lokasi:** [deploy/nginx.conf](file:///e:/bksda-superapp/deploy/nginx.conf#L154)
- **Penjelasan Bahasa Indonesia Sederhana:** Aturan pemblokiran publik pada subdomain `storage.bksdakaltim.net` sebelumnya hanya memblokir prefix `private/` dan `surat-tugas/`, belum memblokir prefix `bmn/assets/` (lokasi penyimpanan PDF/preview BPKB & STNK oleh `VehicleDocumentPathService`) maupun `bmn/power-of-attorneys/` (lampiran KTP Surat Kuasa).
- **Perbaikan yang Diterapkan:** Memperluas regex lokasi terblokir di `deploy/nginx.conf` menjadi `^/(bksda/)?(private|surat-tugas|bmn/assets|bmn/power-of-attorneys)/` (tetap sejalan dengan kebijakan bucket privat pada `StorageBucketPolicyTest`).

---

### SEC-28 — Bug Urutan `Asset::canEmployeeView` & Kebocoran Foto BPKB/STNK via `AssetPhotoController::downloadAll`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API1:2023 — Broken Object Level Authorization)*
- **Lokasi:** [Asset.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Asset.php#L134-L141) & [AssetPhotoController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetPhotoController.php#L313-L345)
- **Penjelasan Bahasa Indonesia Sederhana:** Pada `Asset::canEmployeeView()`, kondisi pinjaman aktif diperiksa lebih dulu dibanding kepemilikan aset. Sementara pada `AssetPhotoController::downloadAll()`, pengemasan ZIP menyertakan foto sensitif `bpkb_1..4` dan `stnk_1..2` untuk siapa saja yang memiliki izin `bmn.view` tanpa memeriksa hak edit/kepemilikan dokumen kendaraan.
- **Perbaikan yang Diterapkan:** Memprioritaskan pengecekan kepemilikan (`isOwnedByEmployee`) terlebih dahulu dan mewajibkan `$isPublicPhoto` bagi peminjam aktif pada `canEmployeeView()`, serta membatasi penyertaan `bpkb_*`/`stnk_*` di `downloadAll()` hanya bagi Super Admin, Admin BMN, pemilik izin `bmn.asset.update`, atau penanggung jawab aset tersebut.

---

### SEC-31 — `EmployeeController::restore` Mengaktifkan Pegawai Pensiun/Keluar Tanpa Guard Super Admin
- **Tingkat Risiko:** **MEDIUM** *(Privilege & Lifecycle Integrity)*
- **Lokasi:** [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php#L488-L518)
- **Penjelasan Bahasa Indonesia Sederhana:** Saat memulihkan data pegawai yang di-soft-delete (`POST /api/kepegawaian/employees/{id}/restore`), `restore()` sebelumnya memaksa `is_active = true` tanpa mengecek apakah pegawai tersebut memiliki `inactive_reason` (misalnya pensiun/diberhentikan) dan tanpa melindungi akun pegawai milik `super_admin` dari manipulasi admin biasa.
- **Perbaikan yang Diterapkan:** Menambahkan proteksi agar admin non-`super_admin` tidak dapat me-restore akun `super_admin`, serta hanya mengaktifkan kembali `is_active = true` apabila `$employee->inactive_reason === null` atau tanggal efektif nonaktif belum tiba.

---

## 4. CATATAN WAJIB SEBELUM GIT PUSH / PR / MERGE & DEPLOY PRODUKSI

> [!CAUTION]
> **Perhatian sebelum menjalankan `git push`, membuat PR, `merge`, atau redeploy server:** pastikan seluruh prasyarat environment di bawah ini sudah terpasang di Dokploy / server Hermes agar container produksi tidak gagal start (*fail-closed*).

### A. Status Isolasi Berkas Lokal (Sudah Selesai)
- Sebanyak **105 berkas untracked** dari root (kredensial `bksda-superapp.pem`, `service-account.json`, dump SQL/ZIP, data Excel/JSON/PDF/aset gambar, serta skrip operasional `.py`/`.php` dan log `.codex-*.log`) telah dipindahkan ke `_private_archive/` (`credentials/`, `database-dumps/`, `data-files/`, `ops-scripts/`).
- Folder `_private_archive/` sudah ditambahkan ke `.gitignore` dan terverifikasi tidak masuk ke daftar perubahan Git.

### B. Checklist Wajib Saat Push / PR / Merge / Deploy
1. **Pasang & Rotasi Secret Produksi SEBELUM Redeploy (Wajib):**
   - Di **Dokploy** (`docker-compose.dokploy.yml`): fallback default telah dihapus (`:?... must be set`). Pastikan environment variable berikut sudah terisi dan dirotasi dari nilai lama yang pernah tercatat di repo:
     - `DB_PASSWORD`
     - `APP_KEY`
     - `REVERB_APP_KEY`
     - `REVERB_APP_SECRET`
     - `RUSTFS_PASSWORD`
   - Di **Server Hermes Agent** (`hermes-agent/docker-compose.yml`): wajib isi variabel baru berikut di `.env` sebelum `docker compose up -d`:
     - `POSTGRES_PASSWORD` (jika mengganti password DB Evolution yang sudah ter-inisialisasi, jalankan `ALTER USER` di Postgres atau sesuaikan volume DB)
     - `REDIS_PASSWORD`
2. **Verifikasi Bucket Policy RustFS:** Pastikan bucket `bksda` dan `bksda-drive` tidak memberikan izin *anonymous public read* pada prefix `private/*` maupun `surat-tugas/*`.
3. **Opsional Sebelum Push ke Repo Bersama — Bersihkan Riwayat Git `ktp-hardi.jpeg`:**
   - File `frontend/public/ktp-hardi.jpeg` sudah dihapus dari worktree, tetapi masih tercatat pada commit histori lama. Jika repo diakses pihak eksternal/tim baru, jalankan `git filter-repo --invert-paths --path frontend/public/ktp-hardi.jpeg` (diikuti *force-push* terkoordinasi).
4. **Migrasi Sesi Web ke Cookie `HttpOnly` Penuh (Jangka Menengah):** Kurangi ketergantungan pada cookie/token JS-readable (`bksda_token`) agar bila terjadi XSS tidak ada Bearer token yang dapat dicuri via JavaScript.
