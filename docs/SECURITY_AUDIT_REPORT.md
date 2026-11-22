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

## 2. Daftar Ringkas Temuan (Total: 74 Temuan Terbukti — Putaran 1 s.d. 9)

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
| **SEC-28** | **MEDIUM-HIGH** | Kebocoran Foto BPKB/STNK kepada Peminjam Aktif/Viewer via `Asset::canEmployeeView` & `AssetPhotoController::downloadAll` | Backend BMN | **FIXED** |
| **SEC-29** | **MEDIUM-HIGH** | Bypass Sanitasi *CSV Formula Injection* (Leading Whitespace, Header, & GPS `address_hint`) pada `FormBuilderController::exportCsv` | Backend DeReporting | **FIXED** |
| **SEC-30** | **MEDIUM** | `GEMINI_API_KEY` di URL Query String (`gemini.ts`) & Validasi `data:image/` + Security Headers di `/qr` | Hermes Agent | **FIXED** |
| **SEC-31** | **MEDIUM** | `EmployeeController::restore` Memaksa `is_active = true` pada Pegawai Pensiun/Keluar Tanpa Guard Super Admin | Backend Kepegawaian | **FIXED** |
| **SEC-32** | **MEDIUM-HIGH** | Paparan Nomor Rekening Bank (`nomor_rekening`, `nama_bank`) & `inactive_notes` Pejabat Disposisi serta Kolom Penuh `User` pada `SuratMasukController` | Backend Surat | **FIXED** |
| **SEC-33** | **HIGH** | Endpoint `confirm2Fa` & `disable2Fa` Tanpa *Rate Limiting* Percobaan OTP/Recovery Code + Opsional Verifikasi `current_password` di `enable2Fa` | Backend Auth (`AuthController`) | **FIXED** |
| **SEC-34** | **MEDIUM-HIGH** | Injeksi *SQL Wildcard* (`%`/`_`) & Penggunaan `ilike` Spesifik PostgreSQL pada Pencarian Publik/Admin CMS | Backend CMS | **FIXED** |
| **SEC-35** | **MEDIUM-HIGH** | Celah *Excel Formula Injection* (`CWE-1236`) pada Generator Workbook SPJ DIPA & FOLU (`SpjDipaExcelService`, `SpjFoluExcelService`) | Backend Keuangan | **FIXED** |
| **SEC-36** | **MEDIUM** | Tautan Publik Drive (`DriveShareController::resolveActivePublicShare`) Tetap Aktif Meski Folder Induk Berada di Tempat Sampah | Backend Drive | **FIXED** |
| **SEC-37** | **MEDIUM** | Operasi `CREATE`/`UPDATE` Database & Race Condition Duplikasi Template pada Request `GET /api/keuangan/visum/templates` | Backend Keuangan (`VisumSpdController`) | **FIXED** |
| **SEC-38** | **HIGH** | Modul Admin CMS Mengizinkan Unggahan SVG (Stored XSS), Menggunakan Ekstensi Mentah Klien, & Tidak Memeriksa `isAdminFor('cms')` | Backend CMS | **FIXED** |
| **SEC-39** | **HIGH / MEDIUM-HIGH** | `DeReporting\OperatorController` Mengembalikan Kolom Penuh `User` (`permissions`/`module_roles`), Mengizinkan Promosi Pegawai Nonaktif, & Tidak Melakukan Escape *SQL Wildcard* | Backend DeReporting | **FIXED** |
| **SEC-40** | **MEDIUM-HIGH** | `DeReporting\MasterDataController` Menerima Payload Tidak Tervalidasi pada `store`/`update`, Tanpa Batas `paginate=false`, & Rentan SQL Error `22P02` UUID di Rute Publik | Backend DeReporting | **FIXED** |
| **SEC-41** | **MEDIUM-HIGH** | `BMN\LoanController::update` Mengizinkan Reassign Peminjaman ke Pegawai Nonaktif & `HandoverAgreementController` Memakai `$request->input('metadata')` Mentah | Backend BMN | **FIXED** |
| **SEC-42** | **MEDIUM-HIGH** | Bypass Sanitasi *Excel Formula Injection* (Leading Whitespace/Control Char & Korup Tanda Tunggal `'-'`) pada `AssetExport`, `LoanExport`, & `MaintenanceExport` | Backend BMN | **FIXED** |
| **SEC-43** | **MEDIUM** | Pencarian Tanpa Escape Wildcard & Tanpa Batas Maksimum `per_page` pada `SpjController::index` (`limit(unbounded)`) | Backend Keuangan | **FIXED** |
| **SEC-44** | **MEDIUM** | Endpoint `SpjController::exportExcel` Tidak Memvalidasi Tipe Anggaran maupun Batas Jumlah Penerima (`recipients`) | Backend Keuangan | **FIXED** |
| **SEC-45** | **HIGH** | `AssetDocumentController::streamDocument` & `AssetPhotoController::{view,download}` Tidak Mengunci Akses Dokumen/Foto BPKB/STNK Pegawai Lain | Backend BMN | **FIXED** |
| **SEC-46** | **HIGH** | `Inventory\ItemController::forceDelete` Hapus Jejak Audit BPK Tanpa Guard Super Admin & Crash Relasi `StockTransaction` / `TransactionExport` | Backend Inventory | **FIXED** |
| **SEC-47** | **MEDIUM-HIGH** | Validator `uuid` pada FK Integer `kpg_employees.id` (`StockOutRequest`, `StoreOfficeRequest`) + Bypass Pegawai Nonaktif & `ItemImport` | Backend Inventory | **FIXED** |
| **SEC-48** | **HIGH** | Bypass Kolom Upload/User, Skema URI Berbahaya (`javascript:`/`data:`), & SQL Crash Pencarian Admin CMS (`AdminCrudTrait`, `WebsiteController`) | Backend CMS | **FIXED** |
| **SEC-49** | **MEDIUM-HIGH** | `PesanController::index` Tanpa Guard `isAdminFor('cms')` & Model `Pesan` Bocorkan `ip_address` Pengirim | Backend CMS | **FIXED** |
| **SEC-50** | **MEDIUM** | Inkonsistensi `effectiveActive()`, Akun User Nonaktif di `PhoneSanitizerService`, & Kolisi Cache Idempotency di `AgentLeaveController` | Backend Agent WA | **FIXED** |
| **SEC-51** | **HIGH** | Self-Approval Upload/Hapus Scan, Update, & Hapus Cuti + Mutasi Saldo Cuti Sendiri & Cek Status Pegawai Nonaktif Lokal | Backend Kepegawaian | **FIXED** |
| **SEC-52** | **HIGH** | Edit Draft Surat Tugas Milik Pengguna Lain, Kebocoran `keterangan`/Status/PDF Terhapus, & Input Pencarian/Filter Tak Dibatasi | Backend Surat Tugas | **FIXED** |
| **SEC-53** | **MEDIUM** | Verifikasi Email & Reset Password Masih Memproses Akun `User` Nonaktif + Normalisasi Huruf Besar Email | Backend Auth | **FIXED** |
| **SEC-54** | **MEDIUM** | Relasi `employee` Tidak Termuat di Kandidat Share Drive (`username` Terlewat) & `assignManager()` Terima Folder Pribadi/Akun Nonaktif | Backend BKSDA Drive | **FIXED** |
| **SEC-55** | **MEDIUM** | Eager-Load `employee` Tanpa Pembatasan `EMPLOYEE_SAFE_COLUMNS` & Ketiadaan Cek Bentrok Cuti Aktif di `adminUpdate()` | Backend Kepegawaian | **FIXED** |
| **SEC-56** | **MEDIUM** | Konstruksi HTML/Inline Script `document.write()` dengan `<title>` Tak Ter-Escape & Duplikasi Helper Cetak di `report-utils.ts` | Frontend BMN Reports | **FIXED** |
| **SEC-57** | **HIGH** | Oracle NIP Tamu (`select`), Reservasi NIP `withTrashed()`, Aktivasi Pegawai Nonaktif Efektif, Token Tidak Dicabut Saat Ubah NIP/Nonaktif, & `dashboardStats()` | Backend Kepegawaian | **FIXED** |
| **SEC-58** | **HIGH** | Visibilitas Formulir Nonaktif, Skema Tertutup di `showPublic()`, Celah `update()`, Upload S3 Yatim & Allowlist MIME/Ukuran di `submitPublic()`, Target `shareResponseFolder()`, & CSV `exportCsv()` | Backend DeReporting (`FormBuilder`) | **FIXED** |
| **SEC-59** | **MEDIUM** | Batas Input `StoreEksternalRequest`/`StoreInternalRequest`, Escaping Wildcard `LIKE`, Header Download/Preview Aman, & Filter `effectiveActive()` pada Kandidat Penerima Internal | Backend DeReporting (`Eksternal`/`Internal`) | **FIXED** |
| **SEC-60** | **MEDIUM** | Isolasi Draft ST & Batas Input di `AgentSuratTugasController`, Pemisahan `systemInstruction` NLU `gemini.ts`, `encodeURIComponent(nip)`, Data-URI QR `/qr`, & Validasi Branch Sandbox | Backend Agent & Hermes Sidecar | **FIXED** |
| **SEC-61** | **MEDIUM** | Redaksi `recovery_code` dan Kode OTP 2FA pada Middleware Pencatatan Audit (`api/login/2fa`, `api/me/2fa*`) | Backend Core (`AuditLogMiddleware`) | **FIXED** |
| **SEC-62** | **MEDIUM** | Batas Bulk IDs `ImportReview`, Clamping `per_page`, Escaping `LIKE` & Sembunyikan Debug Trace BMN, Validasi URL `bukti_nota_url`, & Blokir Template Surat Nonaktif | Backend BMN & Surat | **FIXED** |
| **SEC-63** | **HIGH** | Penguncian Mutasi Master Locations Hanya untuk `super_admin`, Guard Loop Sirkular Multi-Hop, & Filter `effectiveActive()` | Backend BMN (`Locations`) & Routes | **FIXED** |
| **SEC-64** | **HIGH** | Siklus Hidup Drive (`effectiveActive()`, Trashed Restricted Restore), Batas Upload 5 GiB/Multipart, Escaping `LikePattern`, & Public MIME Netral | Backend Drive (`DriveController`, `DriveShareController`) | **FIXED** |
| **SEC-65** | **MEDIUM-HIGH** | Normalisasi `Origin` & Timeout `/surat/export-pdf`, Hardening `sanitizeWordFragment()`, Konsolidasi Print Visum, & `noopener,noreferrer` | Frontend Next.js & *REA* | **FIXED** |
| **SEC-66** | **MEDIUM** | Batas Array Bulk BMN (`max:500`/`max:100`), Re-throw Exception `404`/`422`, Debug Masking, & Escape `LikePattern` | Backend BMN | **FIXED** |
| **SEC-67** | **MEDIUM** | Validasi Batas `SpjController`/`VisumSpdController` (128 KB) & Konsolidasi Sanitasi Excel `FormatsSpjExcel` | Backend Keuangan | **FIXED** |
| **SEC-68** | **MEDIUM** | URL `//` & Search CMS, UUID/Header Download Surat & Kepegawaian, Batas Reconcile Uang Makan, & Hardening Webhook Resend | Backend CMS, Surat, Kepegawaian, & Auth | **FIXED** |
| **SEC-69** | **HIGH** | Pembatasan Origin CORS & Sanctum Produksi (Cabut `localhost`/Plaintext HTTP/Port Wildcard saat `APP_ENV=production`) | Backend Core (`cors.php`, `sanctum.php`) | **FIXED** |
| **SEC-70** | **HIGH** | Batas Baca Admin CMS (`ensureCmsAdmin`), GET-Purity `WebsiteController::show()`, Guard UUID/Tahun `22P02`, & Rate Limit Endpoint Publik CMS/DeReporting | Backend CMS & DeReporting | **FIXED** |
| **SEC-71** | **MEDIUM-HIGH** | Pelestarian Validasi Pegawai Aktif/TMT Non-Draft Surat Tugas, Eliminasi Input Mentah, Escaping Wildcard `LIKE`, & Header Download Aman | Backend Surat Tugas | **FIXED** |
| **SEC-72** | **MEDIUM** | Guard Tabrakan Nomor WhatsApp Pegawai Aktif & Email Case-Insensitive pada Profil, serta Guard Array/IP RateLimiter Login | Backend Core (`AuthController`, `AppServiceProvider`) | **FIXED** |
| **SEC-73** | **MEDIUM** | Hardening SSRF Geotag BMN (`ip2long`/IPv4-mapped IPv6/Userinfo), Sanitasi Download/Debug Masking, Batas & `DomainException` Loan/Inventory, & Konsolidasi `LikePattern` | Backend BMN, Inventory, & Kepegawaian | **FIXED** |
| **SEC-74** | **MEDIUM-HIGH** | Hardening DOMPurify (`frontend/src/lib/utils.ts`, cabut `setHTML` eksperimental & perketat YouTube/URI), Sanitasi Unduhan Web Mobile, serta Guard JID/Encoding/Konfirmasi Draft ST Hermes | Frontend, Mobile, & Hermes Sidecar (*REA*) | **FIXED** |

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

### SEC-28 — Kebocoran Foto BPKB/STNK ke Peminjam Aktif/Viewer via `Asset::canEmployeeView` & `AssetPhotoController::downloadAll`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API1:2023 — Broken Object Level Authorization)*
- **Lokasi:** [Asset.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Asset.php#L134-L141) & [AssetPhotoController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetPhotoController.php#L313-L345)
- **Penjelasan Bahasa Indonesia Sederhana:** Saat aset kendaraan dipinjamkan aktif, kolom `assets.employee_id` merujuk ke peminjam. Apabila pengecekan kepemilikan dijalankan lebih dulu daripada status pinjaman aktif, peminjam tetap lolos melihat dokumen BPKB/STNK. Sementara pada `AssetPhotoController::downloadAll()`, pengemasan ZIP menyertakan foto sensitif `bpkb_1..4` dan `stnk_1..2` untuk siapa saja yang memiliki izin `bmn.view`.
- **Perbaikan yang Diterapkan:** Memeriksa `hasActiveLoanForEmployee($employee)` terlebih dahulu agar peminjam aktif hanya boleh mengakses `$isPublicPhoto`, serta mengarahkan `$canIncludePrivateDocs` pada `downloadAll()` untuk mengecek `$asset->canEmployeeView($employee, false)` (selain Super Admin, Admin BMN, dan pemilik izin `bmn.asset.update`).

---

### SEC-31 — `EmployeeController::restore` Mengaktifkan Pegawai Pensiun/Keluar Tanpa Guard Super Admin
- **Tingkat Risiko:** **MEDIUM** *(Privilege & Lifecycle Integrity)*
- **Lokasi:** [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php#L488-L518)
- **Penjelasan Bahasa Indonesia Sederhana:** Saat memulihkan data pegawai yang di-soft-delete (`POST /api/kepegawaian/employees/{id}/restore`), `restore()` sebelumnya memaksa `is_active = true` tanpa mengecek apakah pegawai tersebut memiliki `inactive_reason` (misalnya pensiun/diberhentikan) dan tanpa melindungi akun pegawai milik `super_admin` dari manipulasi admin biasa.
- **Perbaikan yang Diterapkan:** Menambahkan proteksi agar admin non-`super_admin` tidak dapat me-restore akun `super_admin`, serta hanya mengaktifkan kembali `is_active = true` apabila `$employee->inactive_reason === null` atau tanggal efektif nonaktif belum tiba.

---

### SEC-32 — Paparan Nomor Rekening Bank Pejabat Disposisi & Kolom Penuh `User` pada `SuratMasukController`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API3:2023 — Excessive Data Exposure)*
- **Lokasi:** [SuratMasukController.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratMasukController.php#L39-L246) & [SuratDisposisi.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Models/SuratDisposisi.php#L36-L44)
- **Penjelasan Bahasa Indonesia Sederhana:** Pada `SuratMasukController::show()`, eager-loading `disposisi.kaSubbagTu` dan `disposisi.kepalaBalai` memuat seluruh kolom model `Employee` termasuk `nomor_rekening`, `nama_bank`, dan `inactive_notes`. Selain itu, relasi `creator` di `index()`, `store()`, `show()`, dan `update()` memuat seluruh kolom model `User` (termasuk `permissions`, `module_roles`, `access_modules`).
- **Perbaikan yang Diterapkan:** Membatasi kolom eager-loading secara eksplisit (`kaSubbagTu`/`kepalaBalai:id,nip,nama_lengkap,jabatan,pangkat_golongan,satuan_kerja,resor,location_id,is_active` dan `creator:id,name,username,role`).

---

### SEC-33 — Endpoint `confirm2Fa` & `disable2Fa` Tanpa *Rate Limiting* OTP/Recovery Code + Verifikasi Password Opsional `enable2Fa`
- **Tingkat Risiko:** **HIGH** *(OWASP API2:2023 / MASVS-AUTH — Brute Force Protection)*
- **Lokasi:** [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php#L949-L1079)
- **Penjelasan Bahasa Indonesia Sederhana:** Berbeda dengan `login2Fa()` yang mengunci setelah 5 percobaan gagal, endpoint `POST /api/me/2fa/confirm` dan `DELETE /api/me/2fa` tidak memiliki `RateLimiter` per-user saat memverifikasi kode TOTP 6 digit / recovery code. Pada `enable2Fa()`, parameter `current_password` jika dikirim juga belum diverifikasi.
- **Perbaikan yang Diterapkan:** Memasang `RateLimiter` `2fa_verify:{user_id}` (maksimal 5 percobaan gagal dalam jendela 300 detik -> HTTP 429) pada `confirm2Fa()` dan `disable2Fa()`, serta memvalidasi `current_password` pada `enable2Fa()` ketika field tersebut dikirim oleh klien.

---

### SEC-34 — Injeksi *SQL Wildcard* (`%`/`_`) & Query `ilike` Spesifik PostgreSQL di Modul CMS
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Information Disclosure / Query Wildcard Abuse)*
- **Lokasi:** [PublicController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Public/PublicController.php#L175-L181), [AdminCrudTrait.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Traits/AdminCrudTrait.php#L25-L35), [InformasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/InformasiController.php#L25-L29), [BukuController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/BukuController.php#L21-L25), & [RegulasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/RegulasiController.php#L21-L25)
- **Penjelasan Bahasa Indonesia Sederhana:** Pencarian `search` pada CMS menyisipkan input pengguna langsung ke pola `LIKE`/`ilike` tanpa escaping `%`, `_`, dan `\`, serta menggunakan operator `ilike` mentah pada endpoint publik `informasiIndex` yang menyebabkan SQL error 500 pada lingkungan SQLite/MySQL.
- **Perbaikan yang Diterapkan:** Menormalisasi panjang input maksimal 100 karakter, melakukan escaping wildcard via `addcslashes(..., '%_\\')`, dan memilih operator `ilike`/`like` berdasarkan `DB::connection()->getDriverName()`.

---

### SEC-35 — Celah *Excel Formula Injection* (`CWE-1236`) pada Generator SPJ DIPA & FOLU (`Keuangan`)
- **Tingkat Risiko:** **MEDIUM-HIGH** *(CWE-1236 — Formula / CSV Injection)*
- **Lokasi:** [SpjDipaExcelService.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/SpjDipaExcelService.php#L34-L47) & [SpjFoluExcelService.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/SpjFoluExcelService.php#L32-L45)
- **Penjelasan Bahasa Indonesia Sederhana:** Berbeda dengan `MealAllowanceExcelExport` dan `ItemExport`, generator workbook Excel SPJ DIPA dan FOLU meneruskan string input (`name`, `rank`, `position`, `nama_kegiatan`, `tujuan`, `description`, `accountHolder`, dll.) langsung ke `$ws->setCellValue()`, sehingga string berawalan `=`, `+`, `-`, `@`, `\t`, atau `\r` dapat ditafsirkan sebagai formula aktif saat dibuka di Excel.
- **Perbaikan yang Diterapkan:** Menambahkan sanitasi rekursif (`array_walk_recursive`) pada awal `generate(array $data)` di kedua layanan (mengamankan awalan rumus sambil mempertahankan tanda tunggal `'-'`), sekaligus menghapus method duplikat `terbilangWord()` di `SpjDipaExcelService`.

---

### SEC-36 — Tautan Publik Drive Tetap Aktif Meski Folder Induk Berada di Tempat Sampah
- **Tingkat Risiko:** **MEDIUM** *(OWASP API1:2023 — Broken Access Control / Lifecycle State)*
- **Lokasi:** [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php#L242-L273)
- **Penjelasan Bahasa Indonesia Sederhana:** `resolveActivePublicShare()` hanya memeriksa `SoftDeletes` pada model `DriveFile` dan masa kedaluwarsa link tanpa memeriksa apakah folder induk (atau folder leluhurnya) sudah dipindahkan ke tempat sampah (`trashed()`). Akibatnya, file dalam folder yang dibuang ke sampah masih bisa diakses lewat link publik yang tersisa.
- **Perbaikan yang Diterapkan:** Menambahkan traversal parent chain pada `DriveFolder::withTrashed()` di `resolveActivePublicShare()` untuk mengembalikan `404` bila salah satu folder leluhurnya berada di sampah.

---

### SEC-37 — Operasi Write DB & Race Condition pada Request `GET /api/keuangan/visum/templates`
- **Tingkat Risiko:** **MEDIUM** *(State-Changing GET & Concurrency Race)*
- **Lokasi:** [VisumSpdController.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Controllers/VisumSpdController.php#L254-L289)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint `GET /api/keuangan/visum/templates` terbuka bagi seluruh pegawai biasa melalui pengecualian di `CheckModuleAccess`. Sebelumnya setiap request `GET` memanggil `VisumSpdTemplate::create()` di luar transaksi apabila ada template default yang hilang dan selalu melakukan loop `update()` pada `GET`, membuka kondisi race duplikasi baris saat request `GET` terjadi bersamaan.
- **Perbaikan yang Diterapkan:** Memeriksa lebih dulu apakah seeding/normalisasi memang diperlukan sehingga `GET` normal melakukan 0 write DB, dan membungkus proses seeding/normalisasi (jika diperlukan) di dalam `DB::transaction()` menggunakan `VisumSpdTemplate::firstOrCreate()`.

---

### SEC-38 — Admin CMS Mengizinkan SVG Upload (Stored XSS), Ekstensi Mentah Klien, & Tidak Memeriksa `isAdminFor('cms')`
- **Tingkat Risiko:** **HIGH** *(Stored XSS & Broken Function Level Authorization)*
- **Lokasi:** [AdminCrudTrait.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Traits/AdminCrudTrait.php#L47-L168), [WebsiteController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/WebsiteController.php#L20-L50), [InformasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/InformasiController.php#L40-L79), & [PesanController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/PesanController.php#L23-L45)
- **Penjelasan Bahasa Indonesia Sederhana:**
  1. `AdminCrudTrait::validateCmsUploads()` mengizinkan berkas `.svg` pada `logo` dan `favicon` (berisiko Stored XSS saat SVG dirender langsung oleh browser), sementara `WebsiteController::update()` langsung menyimpan `logo`/`favicon` tanpa validasi tipe/ekstensi MIME.
  2. Seluruh controller admin CMS hanya dilindungi middleware `module.access:cms`, sehingga user CMS berperan biasa (`module_roles['cms'] = 'user'`) dapat melakukan `POST`/`PUT`/`PATCH`/`DELETE` pada berita, halaman profil, link, regulasi, website settings, dan pesan masuk.
- **Perbaikan yang Diterapkan:** Menghapus `.svg` dari aturan upload CMS, memvalidasi upload di `WebsiteController::update()`, menormalisasi ekstensi berkas lewat MIME terdeteksi (`$file->extension()`), serta mewajibkan `isAdminFor('cms')` melalui `ensureCmsAdmin()` pada seluruh mutasi Admin CMS (`AdminCrudTrait`, `InformasiController`, `WebsiteController`, dan `PesanController`).

---

### SEC-39 — `DeReporting\OperatorController` Mengembalikan Kolom Penuh `User`, Promosi Akun Nonaktif, & *SQL Wildcard*
- **Tingkat Risiko:** **HIGH / MEDIUM-HIGH** *(OWASP API3:2023 & Privilege Lifecycle)*
- **Lokasi:** [OperatorController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/OperatorController.php#L19-L115)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint `index()`, `store()`, dan `update()` pada `OperatorController` mengembalikan model `User` utuh (memuat `permissions`, `module_roles`, `access_modules`, `two_factor_confirmed_at`), tidak mengecek status aktif akun/pegawai (`is_active` / `isEffectiveActive()`) saat mengangkat seseorang menjadi Operator Bidang, serta tidak meng-escape `%`, `_`, dan `\` pada parameter pencarian `search`.
- **Perbaikan yang Diterapkan:** Membatasi kolom seleksi & respons JSON hanya pada atribut operator aman (`id`, `name`, `username`, `email`, `dereporting_role`, `dereporting_bidang_id`, `is_active`), menolak promosi akun/pegawai nonaktif (`422`), serta meng-escape wildcard pencarian dengan batas panjang 100 karakter.

---

### SEC-40 — `DeReporting\MasterDataController` Tanpa Validasi `store`/`update`, Tanpa Batas `paginate=false`, & Rentan SQL Error UUID Publik
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Unvalidated Input & Public DoS / SQL 22P02)*
- **Lokasi:** [MasterDataController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/MasterDataController.php#L35-L125)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint publik `/api/dereporting/master/{type}` meneruskan filter `bidang_id`/`jenis_id`/`kategori_id` mentah ke PostgreSQL sehingga string non-UUID dapat memicu SQLSTATE `22P02`, mengizinkan `paginate=false` tanpa batas baris, dan `store()`/`update()` hanya memakai `$request->only($fillable)` tanpa `$request->validate()`.
- **Perbaikan yang Diterapkan:** Memvalidasi format UUID pada filter publik (mengembalikan list kosong bila bukan UUID), membatasi `paginate=false` maksimal 500 baris, dan menerapkan `validateMasterPayload()` berbasis tipe master data pada `store()` serta `update()`.

---

### SEC-41 — `BMN\LoanController::update` Tanpa Check Pegawai Aktif & `HandoverAgreementController` Membaca `metadata` Mentah
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Lifecycle Bypass & Unvalidated Input)*
- **Lokasi:** [LoanController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LoanController.php#L39-L139) & [HandoverAgreementController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/HandoverAgreementController.php#L129-L220)
- **Penjelasan Bahasa Indonesia Sederhana:** `LoanController::store()` memblokir peminjam nonaktif, tetapi `LoanController::update()` tidak memeriksa `isEffectiveActive()` ketika `borrower_employee_id` dialihkan dan seluruh method meneruskan `$request->all()` alih-alih `$validated`. Pada `HandoverAgreementController`, field `metadata` diambil via `$request->input('metadata')` alih-alih array tervalidasi (`$validated['metadata']`).
- **Perbaikan yang Diterapkan:** Memasang guard `isEffectiveActive()` pada pengalihan peminjam di `LoanController::update()` dengan penerusan data `$validated`, serta memakai `$validated['metadata']` di `HandoverAgreementController`.

---

### SEC-42 — Bypass Sanitasi *Excel Formula Injection* & Korup Placeholder `'-'` di Eksportir BMN
- **Tingkat Risiko:** **MEDIUM-HIGH** *(CWE-1236 — Formula Injection)*
- **Lokasi:** [AssetExport.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Exports/AssetExport.php#L157-L165), [LoanExport.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Exports/LoanExport.php#L47-L55), & [MaintenanceExport.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Exports/MaintenanceExport.php#L45-L53)
- **Penjelasan Bahasa Indonesia Sederhana:** Pola `^[=+\-@\t\r]` di ketiga class export BMN dapat dilewati oleh formula yang diawali spasi/karakter kontrol (`" =1+1"`), sekaligus merusak nilai kosong standar `'-'` menjadi `"'-"`.
- **Perbaikan yang Diterapkan:** Memperketat regex `sanitizeRow()` menjadi `/^(?:[\s\x00-\x1F]*[=+\-@]|[\t\r])/` dengan pengecualian literal `'-'`, selaras dengan eksportir Inventory dan Persuratan.

---

### SEC-43 & SEC-44 — Paginasi & Wildcard Tak Terbatas di `SpjController::index` + Validasi Input `SpjController::exportExcel`
- **Tingkat Risiko:** **MEDIUM** *(Resource Exhaustion & Missing Input Validation)*
- **Lokasi:** [SpjController.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Controllers/SpjController.php#L18-L240)
- **Penjelasan Bahasa Indonesia Sederhana:** `SpjController::index()` meneruskan `(int) $request->get('per_page', 20)` tanpa batas atas (`per_page=999999`) dan parameter `search` tanpa escape wildcard. Selain itu, `SpjController::exportExcel()` memproses `$request->all()` ke generator PhpSpreadsheet tanpa validasi `tipe_anggaran` dan batas jumlah `recipients`.
- **Perbaikan yang Diterapkan:** Membatasi `per_page` antara `1..100`, meng-escape wildcard `search` (maks 100 karakter), serta memvalidasi `tipe_anggaran` (`FOLU`/`DIPA`) dan batas `recipients` (`max:500`) di `SpjController::exportExcel()`.

---

### SEC-45 — `AssetDocumentController::streamDocument` & `AssetPhotoController::{view,download}` Tidak Mengunci Dokumen/Slot BPKB/STNK Pegawai Lain
- **Tingkat Risiko:** **HIGH** *(OWASP API1:2023 — Broken Object Level Authorization)*
- **Lokasi:** [Asset.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Asset.php), [AssetDocumentController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetDocumentController.php), & [AssetPhotoController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetPhotoController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Berbeda dengan `downloadAll()`, endpoint `AssetDocumentController::streamDocument()` (`view`, `preview`, `previewPage`, `download` BPKB/STNK) serta `AssetPhotoController::view()` dan `download()` (slot `bpkb_1..4` dan `stnk_1..2`) tidak memeriksa apakah pemohon adalah Super Admin, Admin BMN, pemilik izin `bmn.asset.update`, atau pemegang aset terkait. Akibatnya, pegawai ber-role baca modul BMN biasa (`bmn.view` / `module_roles['bmn'] = 'user'`) dapat mengunduh dokumen BPKB/STNK kendaraan milik pegawai lain.
- **Perbaikan yang Diterapkan:** Memusatkan logika otorisasi pada `Asset::canUserViewPrivateDocuments(?User $user)` sekaligus mengganti duplikasi pemeriksaan di `downloadAll()`, lalu menerapkan guard `403` pada `AssetDocumentController::streamDocument()` serta `AssetPhotoController::view()` dan `download()` untuk slot `bpkb_1..4` & `stnk_1..2`.

---

### SEC-46 — `Inventory\ItemController::forceDelete` Hapus Jejak Audit BPK Tanpa Guard Super Admin & Crash Relasi `StockTransaction` / `TransactionExport`
- **Tingkat Risiko:** **HIGH** *(Audit Trail Destruction, Privilege Escalation, & Availability)*
- **Lokasi:** [ItemController.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Controllers/ItemController.php), [StockTransaction.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Models/StockTransaction.php), & [TransactionExport.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Exports/TransactionExport.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint `DELETE /api/inventory/items/{id}/force` dapat dijalankan oleh Admin modul biasa (`role:admin`) tanpa mengecek `super_admin` dan langsung menghapus baris `inv_items` bersama seluruh riwayat mutasi stok (`ON DELETE CASCADE` di `inv_stock_transactions`). Selain itu, `StockController::history()` gagal dengan `RelationNotFoundException` (HTTP 500) karena `StockTransaction` tidak memiliki relasi `user()`/`employee()` (hanya `admin()`/`recipient()`), dan `TransactionExport::map()` membaca `$trx->recipient->nama` yang tidak ada di `kpg_employees` (`nama_lengkap`).
- **Perbaikan yang Diterapkan:** Membatasi `ItemController::forceDelete()` hanya untuk `super_admin` (`403`), memblokir hapus permanen (`422`) bila barang masih memiliki `StockTransaction` atau saldo stok `> 0`, menambahkan `->withTrashed()` pada relasi `office()`/`item()` beserta alias `user()` & `employee()` di `StockTransaction`, serta memperbaiki `TransactionExport::map()` menggunakan `nama_lengkap`.

---

### SEC-47 — Validator `uuid` pada FK Integer `kpg_employees.id` (`StockOutRequest`, `StoreOfficeRequest`) + Bypass Pegawai Nonaktif & `ItemImport`
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Input Validation Mismatch / SQLSTATE `22P02` & Lifecycle Integrity)*
- **Lokasi:** [StockOutRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Requests/StockOutRequest.php), [StoreOfficeRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Requests/StoreOfficeRequest.php), [StockController.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Controllers/StockController.php), & [ItemImport.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Imports/ItemImport.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `StockOutRequest` (`employee_id`) dan `StoreOfficeRequest` (`penanggung_jawab_id`) memvalidasi foreign key `kpg_employees.id` (yang bertipe `BIGINT` integer) sebagai `'uuid'`, sehingga ID pegawai integer yang sah gagal validasi (422) sedangkan UUID memicu error `SQLSTATE[22P02]` di query PostgreSQL. Selain itu, `StockController::stockOut()` belum menolak pegawai nonaktif (`isEffectiveActive()`), `history()` tidak mem-whitelist `type`, dan `ItemImport::rules()` belum membatasi tipe/panjang/nilai `batas_minimum >= 0`.
- **Perbaikan yang Diterapkan:** Mengubah rule `employee_id` dan `penanggung_jawab_id` menjadi `'integer'`, memeriksa `$employee->isEffectiveActive()` di `StockController::stockOut()`, mem-whitelist filter `type` di `history()`, serta memperketat aturan validasi di `ItemImport::rules()`.

---

### SEC-48 — Bypass Kolom Upload/User, Skema URI Berbahaya (`javascript:`/`data:`), & SQL Crash Pencarian Admin CMS
- **Tingkat Risiko:** **HIGH** *(Stored XSS URI Scheme, Mass-Assignment Bypass, & SQL Error 500)*
- **Lokasi:** [AdminCrudTrait.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Traits/AdminCrudTrait.php), [WebsiteController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/WebsiteController.php), [InformasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/InformasiController.php), [BukuController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/BukuController.php), & [RegulasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/RegulasiController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `AdminCrudTrait::store()`/`update()` menerima input teks mentah untuk kolom path file (`thumbnail_path`, `file_path`, `logo_path`, dll.) serta `user_id`/`views_count`, dan tidak memvalidasi skema URL berbahaya (`javascript:`, `data:`, `vbscript:`) pada kolom tautan (`url`, `youtube_url`, `facebook`, `instagram`, `youtube`, `twitter`). Di sisi lain, `AdminCrudTrait::index()` memaksakan pencarian `where('judul', ...)->orWhere('nama', ...)` pada model yang tidak memiliki kedua kolom (misal `Menu`, `Photo`, `Tsl`), serta `WebsiteController::update()` menduplikasi logika upload ke `'private/cms'`.
- **Perbaikan yang Diterapkan:** Menambahkan `sanitizeCmsPayload()` (mengeluarkan kolom path/user/counter dan memvalidasi skema URL aman) serta `applyCmsSearch()` (hanya mencari kolom valid per model dengan wildcard escape) di `AdminCrudTrait`, dan menyatukan `WebsiteController` dengan `AdminCrudTrait`.

---

### SEC-49 — `PesanController::index` Tanpa Guard `isAdminFor('cms')` & Model `Pesan` Bocorkan `ip_address` Pengirim
- **Tingkat Risiko:** **MEDIUM-HIGH** *(OWASP API3:2023 & API5:2023 — Excessive Data Exposure / BFLA)*
- **Lokasi:** [PesanController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/PesanController.php) & [Pesan.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Models/Pesan.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `PesanController::markAsRead()` dan `destroy()` sudah memeriksa `$user->isAdminFor('cms')`, tetapi `index()` belum memilikinya dan model `Pesan` tidak menyembunyikan kolom `ip_address`, sehingga user CMS berperan biasa (`user`) bisa membaca seluruh pesan pengunjung berikut alamat IP pengirim.
- **Perbaikan yang Diterapkan:** Menambahkan guard `isAdminFor('cms')` pada `PesanController::index()` dan menambahkan `protected $hidden = ['ip_address'];` di model `Pesan`.

---

### SEC-50 — Inkonsistensi `effectiveActive()`, Akun User Nonaktif di `PhoneSanitizerService`, & Kolisi Cache Idempotency di `AgentLeaveController`
- **Tingkat Risiko:** **MEDIUM** *(Privilege Lifecycle & Cross-Employee Idempotency)*
- **Lokasi:** [PhoneSanitizerService.php](file:///e:/bksda-superapp/backend/app/Modules/Agent/Services/PhoneSanitizerService.php) & [AgentLeaveController.php](file:///e:/bksda-superapp/backend/app/Modules/Agent/Controllers/AgentLeaveController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `PhoneSanitizerService::findEmployeeByPhone()` serta `AgentLeaveController::{getLeaveBalance,submitLeaveRequest}` masih memakai `where('is_active', true)` mentah daripada scope `effectiveActive()`, belum menolak pegawai yang akun `User`-nya dinonaktifkan (`is_active = false`), dan kunci cache `agent_idem_{key}` di `submitLeaveRequest()` tidak terikat ke ID pegawai.
- **Perbaikan yang Diterapkan:** Menggunakan scope `effectiveActive()` dan `isEffectiveActive()`, menolak pegawai bila `$employee->user && ! $employee->user->is_active` pada `findEmployeeByPhone()`, serta menyertakan `$employee->id` dalam kunci cache idempotency (`agent_idem_{employee_id}_{key}`).

### SEC-51 — Self-Approval Upload/Hapus Scan, Update, & Hapus Cuti + Mutasi Saldo Cuti Sendiri & Cek Status Pegawai Nonaktif Lokal
- **Tingkat Risiko:** **HIGH** *(Authorization & Self-Approval Bypass)*
- **Lokasi:** [EmployeeLeaveRequestController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php) & [EmployeeLeaveController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Guard anti self-approval sebelumnya belum diterapkan pada aksi lanjutan `adminUploadScan()`, `adminDeleteScan()`, `adminUpdate()`, dan `adminDestroy()` di `EmployeeLeaveRequestController`, maupun mutasi saldo/rekam cuti (`store()`, `storeRecord()`, `updateRecord()`, `destroyRecord()`) di `EmployeeLeaveController`. Selain itu, `myStore()` serta beberapa endpoint saldo cuti masih mengecek `$employee->is_active` secara mentah daripada `$employee->isEffectiveActive()`.
- **Perbaikan yang Diterapkan:** Menambahkan `ensureNotSelfApproval()` pada `adminUploadScan()`, `adminDeleteScan()`, `adminUpdate()`, dan `adminDestroy()`; menambahkan `ensureNotSelfLeaveMutation(Request $request, Employee $employee)` pada `store()`, `storeRecord()`, `updateRecord()`, dan `destroyRecord()`; serta mengganti pengecekan `$employee->is_active` dengan `$employee->isEffectiveActive()`.

### SEC-52 — Edit Draft Surat Tugas Milik Pengguna Lain, Kebocoran `keterangan`/Status/PDF Terhapus, & Filter Pencarian Tak Dibatasi
- **Tingkat Risiko:** **HIGH** *(Broken Object-Level Authorization, Data Exposure, & Query Hardening)*
- **Lokasi:** [AssignmentLetterController.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Pada `AssignmentLetterController`, non-admin selain pembuat dapat memodifikasi `draft` surat tugas melalui `update()`, `show()` belum membatasi status `PORTAL_VISIBLE_STATUSES` dan tetap mengekspos `keterangan` ke non-admin/non-creator, `downloadPdf()` belum memblokir non-admin atas data terhapus serta belum menyertakan header anti-cache/referrer pada stream PDF, dan input pencarian/filter `myLetters()`/`index()` belum dibatasi maupun di-escape.
- **Perbaikan yang Diterapkan:** Memblokir non-admin/non-creator mengedit `draft` milik pengguna lain di `update()`, menegakkan `PORTAL_VISIBLE_STATUSES` & menyembunyikan `keterangan` untuk non-admin/non-creator di `show()`, memblokir `downloadPdf()` non-admin untuk rekaman trashed (`404`) + menyertakan header `Cache-Control: private, no-store, max-age=0` dan `Referrer-Policy: no-referrer` pada `inline`/`download`, serta membatasi pencarian (`mb_substr(..., 0, 100)`), meng-escape `%_\\`, dan memvalidasi format `Y-m-d` (`date_from`/`date_to`) dan integer (`employee_id`) di `index()`.

### SEC-53 — Verifikasi Email & Reset Password Masih Memproses Akun `User` Nonaktif + Normalisasi Huruf Besar Email
- **Tingkat Risiko:** **MEDIUM** *(Authentication Lifecycle Bypass)*
- **Lokasi:** [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint `verifyEmail()`, `forgotPassword()`, dan `resetPassword()` pada `AuthController` masih mengizinkan pemrosesan terhadap akun `User` yang berstatus nonaktif (`! $user->is_active`), serta `resetPassword()` belum menormalkan alamat email menjadi huruf kecil sebelum pencocokan.
- **Perbaikan yang Diterapkan:** Menambahkan guard `! $user->is_active` (`abort(403)`) pada `verifyEmail()`, mensyaratkan `$user->is_active` pada `forgotPassword()`, serta menormalkan email menjadi huruf kecil dan menolak `User` nonaktif pada `resetPassword()`.

### SEC-54 — Relasi `employee` Terlewat di Kandidat Share Drive (`username`) & `assignManager()` Terima Folder Pribadi/Akun Nonaktif
- **Tingkat Risiko:** **MEDIUM** *(Access Scope & Broken Relation Filtering)*
- **Lokasi:** [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php) & [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Query `candidates()` di `DriveShareController` memilih `['id', 'name', 'email']` tanpa menyertakan kolom kunci relasi `'username'` sehingga relasi `employee` tidak termuat dengan benar untuk filter `isEffectiveActive()`, sementara pencarian `LIKE` belum di-escape/dibatasi. Di `DriveController::assignManager()`, folder pribadi (`unit_id === null`) dan target pengguna nonaktif masih dapat diproses.
- **Perbaikan yang Diterapkan:** Menambahkan `'username'` pada `select(['id', 'name', 'email', 'username'])` di `DriveShareController::candidates()` serta membatasi panjang pencarian (100 karakter), meng-escape `%_\\`, dan memakai `ilike`/`like`; di `DriveController::assignManager()`, memblokir folder pribadi (`$folder->unit_id === null` -> `422`) dan mewajibkan `User` aktif (`is_active = true`) beserta `Employee` aktif (`isEffectiveActive()`, atau `422`).

### SEC-55 — Eager-Load `employee` Tanpa `EMPLOYEE_SAFE_COLUMNS` & Ketiadaan Cek Bentrok Cuti Aktif di `adminUpdate()`
- **Tingkat Risiko:** **MEDIUM** *(Excessive Data Exposure & Business Logic Integrity)*
- **Lokasi:** [EmployeeLeaveRequestController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Sepuluh titik endpoint/respon pada `EmployeeLeaveRequestController` memuat seluruh kolom model `Employee` secara langsung tanpa pembatasan kolom aman, dan `adminUpdate()` memungkinkan perubahan rentang tanggal cuti tanpa mengecek bentrok dengan cuti aktif lain.
- **Perbaikan yang Diterapkan:** Mendefinisikan `private const EMPLOYEE_SAFE_COLUMNS = 'employee:id,nama_lengkap,nip,jabatan,pangkat_golongan,satuan_kerja,resor,location_id,is_active';` dan menerapkannya pada `myStore`, `adminIndex`, `adminShow`, `adminUpdateStatus`, `adminApprove`, `adminUploadScan`, `adminDeleteScan`, `adminUpdate`, `previewSuratIzin`, dan `generateSuratIzin`, serta menambahkan pengecekan tumpang-tindih cuti aktif di dalam `adminUpdate()`.

### SEC-56 — Konstruksi HTML/Inline Script `document.write()` dengan `<title>` Tak Ter-Escape & Duplikasi Helper Cetak di `report-utils.ts`
- **Tingkat Risiko:** **MEDIUM** *(DOM Injection Hardening & Code Duplication)*
- **Lokasi:** [report-utils.ts](file:///e:/bksda-superapp/frontend/src/app/bmn/reports/_lib/report-utils.ts) & [print-window.ts](file:///e:/bksda-superapp/frontend/src/lib/print-window.ts)
- **Penjelasan Bahasa Indonesia Sederhana:** Audit *REA* + `/ponytail-audit` menemukan bahwa `printReportDocumentWindow()` di `report-utils.ts` menyusun markup HTML string mentah melalui `document.write(...)` dengan interpolasi `<title>${title}</title>` dan blok `<script>` inline alih-alih memakai utilitas aman `openPrintWindow()` & `cloneHtmlWithResolvedImages()` yang sudah tersedia.
- **Perbaikan yang Diterapkan:** Mengimpor `{ cloneHtmlWithResolvedImages, openPrintWindow } from "@/lib/print-window"` dan merefaktor `printReportDocumentWindow()` agar sepenuhnya mendelegasikan pembukaan dan pencetakan ke `openPrintWindow()` + `cloneHtmlWithResolvedImages()` (`+11/-69` baris termasuk import, atau `-58` baris bersih).

### SEC-57 — Oracle NIP Tamu (`select`), Reservasi NIP `withTrashed()`, Aktivasi Pegawai Nonaktif Efektif, Token Tidak Dicabut Saat Ubah NIP/Nonaktif, & `dashboardStats()`
- **Tingkat Risiko:** **HIGH** *(Information Disclosure & Account Lifecycle Bypass)*
- **Lokasi:** [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php), [EmployeeRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Requests/EmployeeRequest.php), & [EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Endpoint publik `/api/kepegawaian/employees/select` mengizinkan pencarian kolom `nip` oleh tamu (oracle enumerasi NIP meski NIP dimasking) dan belum melakukan escaping `%_!`; `EmployeeRequest` hanya memeriksa `User` aktif (mengabaikan user `withTrashed()`) sehingga pembuatan pegawai baru gagal saat sinkronisasi NIP; `EmployeeAccessController` belum memblokir aktivasi akun bagi pegawai yang nonaktif efektif dan berpotensi menimpa `is_active`; serta `EmployeeController::update()` belum mencabut token Sanctum saat NIP berubah atau menonaktifkan user + token ketika pegawai menjadi nonaktif efektif, sementara `dashboardStats()` menghitung `is_active = true` alih-alih `effectiveActive()`.
- **Perbaikan yang Diterapkan:** Membatasi filter LIKE `nip` pada `select()` khusus pengguna terautentikasi (`$isAuth`) dengan panjang maksimum 100 karakter dan `ESCAPE '!'`; menambahkan `User::withTrashed()` di `EmployeeRequest`; menolak aktivasi akun pegawai yang `! $employee->isEffectiveActive()` (`422`) dan mempertahankan `$user->is_active` ketika tidak dikirim di `EmployeeAccessController`; mencabut `$resolvedUser->tokens()->delete()` saat NIP berubah serta menonaktifkan user tertaut dan mencabut seluruh token ketika `! $freshEmployee->isEffectiveActive()` pada `EmployeeController::update()` (sekaligus menghapus guard nyasar di `store()`); dan mengubah `dashboardStats()` ke `(clone $baseQuery)->effectiveActive()->count()`.

### SEC-58 — Visibilitas Formulir Nonaktif, Skema Tertutup di `showPublic()`, Upload S3 Yatim & Allowlist MIME/Ukuran di `submitPublic()`, Target `shareResponseFolder()`, & CSV `exportCsv()`
- **Tingkat Risiko:** **HIGH** *(Broken Access Control, Unrestricted Upload Validation, & Resource Exhaustion)*
- **Lokasi:** [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Pengguna non-admin DeReporting dapat melihat detail formulir nonaktif milik pembuat lain di `show()`; `index()` belum meng-escape wildcard pencarian atau membatasi opsi `all`/`paginate=false`; `update()` memakai rule string mentah `unique:dr_forms,slug,{$id}`; `showPublic()` masih mengembalikan struktur `fields` walaupun formulir sudah ditutup; `submitPublic()` mengunggah berkas ke S3 sebelum validasi seluruh field selesai (berisiko meninggalkan objek yatim S3), hanya mengecek daftar blokir MIME berbahaya tanpa allowlist MIME-per-ekstensi (`finfo`), serta menerima string/array jawaban tanpa batas ukuran; `shareResponseFolder()` belum memverifikasi target unit/user+pegawai aktif atau mencegah duplikasi `DriveShare`; dan `exportCsv()` masih menduplikasi sanitasi CSV.
- **Perbaikan yang Diterapkan:** Memblokir akses formulir nonaktif non-admin/non-pembuat di `index()` & `show()` (`403`) disertai escaping pencarian `ESCAPE '!'` (maks. 100 karakter) & batas 200 baris; mengganti validasi slug di `update()` ke `Rule::unique('dr_forms', 'slug')->ignore($form->id)`; mengosongkan `fields => []` saat `$isClosed` di `showPublic()`; membagi `submitPublic()` ke Fase 1 (validasi penuh seluruh berkas terhadap peta MIME-per-ekstensi + daftar blokir, batas GPS `address_hint` 500 karakter, array `<=50` item & item `<=1000` karakter, skalar `<=5000` karakter) dan Fase 2 (unggah S3 + `DB::transaction()` dengan kompensasi `Storage::disk('drive')->delete()` pada kegagalan); memvalidasi `DriveUnit` ada dan `User`+`Employee` aktif (`422`) serta menggunakan `DriveShare::updateOrCreate()` di `shareResponseFolder()`; dan mendelegasikan `exportCsv()` ke `SpreadsheetSanitizer::cell()` + `UploadValidationRules::sanitizeFilename()` + header `X-Content-Type-Options: nosniff`.

### SEC-59 — Batas Input `StoreEksternalRequest`/`StoreInternalRequest`, Escaping Wildcard `LIKE`, Header Download/Preview Aman, & Filter `effectiveActive()` pada Kandidat Penerima Internal
- **Tingkat Risiko:** **MEDIUM** *(Input Validation, Wildcard DoS, & Inactive Account Exposure)*
- **Lokasi:** [EksternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/EksternalController.php), [StoreEksternalRequest.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Requests/StoreEksternalRequest.php), [InternalController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/InternalController.php), & [StoreInternalRequest.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Requests/StoreInternalRequest.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Field teks bebas (`deskripsi` pada laporan eksternal, `keterangan` & array `recipients` pada laporan internal) belum memiliki batas atas ukuran; pencarian `index()`/`candidateRecipients()` masih memakai wildcard `LIKE`/`ILIKE` tanpa escape dan `ILIKE` langsung tanpa penyesuaian driver; `candidateRecipients()` belum memfilter pegawai yang nonaktif efektif; serta header download/preview belum lengkap menerapkan sanitasi nama file dan proteksi `nosniff`/`private, no-store`/`no-referrer`.
- **Perbaikan yang Diterapkan:** Menambahkan `max:10000` pada `StoreEksternalRequest::deskripsi` dan `StoreInternalRequest::keterangan` serta `max:100` pada `StoreInternalRequest::recipients`; membatasi pencarian (100 karakter), meng-escape `%_!` (`ESCAPE '!'`) dengan `$likeOp` adaptif driver (`pgsql`/`sqlite`) di `EksternalController::index()`, `InternalController::index()`, dan `InternalController::candidateRecipients()`; menyaring `! $u->employee || $u->employee->isEffectiveActive()` pada kandidat penerima internal; serta menerapkan fallback ekstensi yang aman, `UploadValidationRules::sanitizeFilename()`, whitelist inline (`pdf`, `jpeg`, `png`, `webp`), serta header `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store, max-age=0`, dan `Referrer-Policy: no-referrer` pada `downloadFile()`/`previewFile()`.

### SEC-60 — Isolasi Draft ST & Batas Input di `AgentSuratTugasController`, Pemisahan `systemInstruction` NLU `gemini.ts`, `encodeURIComponent(nip)`, Data-URI QR `/qr`, & Validasi Branch Sandbox
- **Tingkat Risiko:** **MEDIUM** *(Privilege Scoping, Prompt Injection Hardening, Path Encoding, & Command Hygiene)*
- **Lokasi:** [AgentSuratTugasController.php](file:///e:/bksda-superapp/backend/app/Modules/Agent/Controllers/AgentSuratTugasController.php), [gemini.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/nlu/gemini.ts), [client.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/superapp/client.ts), [index.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/index.ts), & [run-agent-task.sh](file:///e:/bksda-superapp/hermes-agent/coding-sandbox/run-agent-task.sh)
- **Penjelasan Bahasa Indonesia Sederhana:** Audit backend Agent dan sisi Node.js *REA* (`hermes-agent/assistant/src`) menemukan bahwa `getActiveSuratTugas()` mengizinkan pegawainya melihat draf/pending ST yang dibuat pengguna lain serta tidak mengecek status aktif akun `User` tertaut; `createDraftSuratTugas()` belum membatasi jumlah `personil_nips` atau memeriksa status aktif `created_by`; NLU Gemini menggabungkan `systemPrompt` dengan pesan pengguna tanpa `systemInstruction` atau batas panjang; `client.ts` belum mengenkode parameter `nip` pada path URL; `/qr` hanya memvalidasi prefix sederhana pada data URI; `/webhook/st-published` tidak membatasi jumlah `personil`; dan skrip sandbox memanggil `git add .` tanpa validasi ketahanan nama cabang.
- **Perbaikan yang Diterapkan:** Mewajibkan `effectiveActive()` + `$employee->user->is_active` pada `AgentSuratTugasController` dan mengisolasi draf/pending hanya ke pemilik (`created_by = $ownerUserId`); membatasi `personil_nips` (`max:50`, elemen `max:30`), sanitasi `sumber_dana`, dan memvalidasi creator aktif pada `createDraftSuratTugas()`; memindahkan `systemPrompt` ke `systemInstruction` & membatasi pesan ke 2.000 karakter + `safeSender` 100 karakter dengan `JSON.stringify(trimmed)` di `gemini.ts`; membungkus `nip` dengan `encodeURIComponent(nip)` di `client.ts`; mewajibkan pola regex `/^data:image\/(?:png|jpe?g|webp|gif);base64,/i` pada `/qr` & membatasi `personil.slice(0, 200)` pada webhook ST di `index.ts`; dan memvalidasi `BRANCH_NAME` (termasuk tolak `..`), mengutip `"$(git branch --show-current)"`, serta mengganti `git add .` menjadi `git add -u` pada `run-agent-task.sh`.

### SEC-61 — Redaksi `recovery_code` dan Kode OTP 2FA pada Middleware Pencatatan Audit (`api/login/2fa`, `api/me/2fa*`)
- **Tingkat Risiko:** **MEDIUM** *(Sensitive Authentication Data in Audit Logs)*
- **Lokasi:** [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `AuditLogMiddleware` mencatat payload permintaan API termasuk `recovery_code` dan `code` OTP ketika endpoint `/api/login/2fa`, `/api/me/2fa`, atau `/api/me/2fa/*` dipanggil, sehingga berisiko meninggalkan kode pemulihan 2FA dalam tabel `audit_logs`.
- **Perbaikan yang Diterapkan:** Menambahkan `'recovery_code'` ke `SENSITIVE_KEYS` dan memperluas cakupan redaksi parameter `'code'` ke seluruh rute `api/login/2fa`, `api/me/2fa`, dan `api/me/2fa/*`.

### SEC-62 — Batas Bulk IDs `ImportReview`, Clamping `per_page`, Escaping `LIKE` & Sembunyikan Debug Trace BMN, Validasi URL `bukti_nota_url`, & Blokir Template Surat Nonaktif
- **Tingkat Risiko:** **MEDIUM** *(Bulk DoS, Debug Error Disclosure, Unsafe URL Scheme, & Inactive Record Exposure)*
- **Lokasi:** [ImportReviewController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/ImportReviewController.php), [AuctionBatchService.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Services/AuctionBatchService.php), [AuctionBatchController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AuctionBatchController.php), [DocumentHistoryController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/DocumentHistoryController.php), [StoreAssetMaintenanceRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Requests/StoreAssetMaintenanceRequest.php), [MaintenanceController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/MaintenanceController.php), & [SuratTemplateController.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratTemplateController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `ImportReviewController::toggleSelection()` menerima jumlah `ids` tak terbatas dan `approve()`/`MaintenanceController::record()` dapat membocorkan detail exception internal ke klien produksi; `per_page` pada `ImportReviewController` dan `AuctionBatchService` belum di-clamp ke rentang aman; pencarian `LIKE` di `AuctionBatchService`, `AuctionBatchController`, dan `DocumentHistoryController` belum meng-escape wildcard; `StoreAssetMaintenanceRequest` menerima skema URL bebas seperti `javascript:` atau `//` pada `bukti_nota_url`; dan `SuratTemplateController::show()` mengembalikan template nonaktif kepada pengguna non-`super_admin`.
- **Perbaikan yang Diterapkan:** Membatasi `ids` `max:500` di `ImportReviewController::toggleSelection()`, meng-clamp `per_page` (`1..100`), mencatat `Log::warning` dan menyembunyikan pesan exception saat `! config('app.debug')` di `ImportReviewController::approve()` & `MaintenanceController::record()` (sambil melempar ulang `ModelNotFoundException`); meng-escape wildcard pencarian pada modul BMN; menambahkan `regex:/^(?:https?:\/\/|\/(?!\/))/i` untuk `bukti_nota_url` di `StoreAssetMaintenanceRequest`; serta membatasi `is_active = true` untuk non-`super_admin` di `SuratTemplateController::show()`.

### SEC-63 — Penguncian Mutasi Master Locations Hanya untuk `super_admin`, Guard Loop Sirkular Multi-Hop, & Filter `effectiveActive()`
- **Tingkat Risiko:** **HIGH** *(Missing Functional-Level Authorization, Graph Cycle DoS, & Stale Workforce Count)*
- **Lokasi:** [api.php](file:///e:/bksda-superapp/backend/routes/api.php) & [LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Route `POST/PUT/DELETE /api/locations` sebelumnya belum memakai middleware `role:super_admin`, pemeriksaan siklus `parent_id` di `LocationController::update()` baru mengecek 1 hop (`parent_id === $id`) sehingga siklus multi-hop (`A -> B -> C -> A`) lolos, dan 4 closure `active_employees_count` hanya mengecek `is_active = true` tanpa `effectiveActive()`.
- **Perbaikan yang Diterapkan:** Menambahkan `->middleware(['role:super_admin', 'throttle:60,1'])` pada route mutasi `/locations`, mengunci `LocationController::ensureCanManageLocations()` ketat ke `$user->role === 'super_admin'`, mengganti cek `parent_id` di `update()` dengan traversal ancestor `$cursor`/`$visited` penuh, dan mengalihkan 4 closure `active_employees_count` (`index`, `store`, `update`, `destroy`) ke `->effectiveActive()`.

### SEC-64 — Pengamanan Siklus Hidup & Download BKSDA Drive (`effectiveActive()`, Trashed Restricted Restore, Batas Upload, Escape Wildcard, & Public MIME)
- **Tingkat Risiko:** **HIGH** *(Authorization & Lifecycle Bypass, Unbounded Upload Spec, Wildcard Injection, & Active-Content MIME Exposure)*
- **Lokasi:** [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php) & [DriveShareController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveShareController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `DriveShareController::createShare()` dan `DriveController::transferOwnership()` belum memeriksa `isEffectiveActive()` pada pegawai tujuan; `restore()` tidak mengecek apakah ancestor terbatas berada di Tempat Sampah; `forceDelete()` belum menghapus baris `DriveShare` berdasarkan `file_id`; `downloadPublicShare()` dan `downloadUrl()` belum sepenuhnya menetralkan MIME aktif (`text/html`, `image/svg+xml`, `xml`, `javascript`) maupun memakai `UploadValidationRules::sanitizeFilename()`; `initUpload()`/`completeUpload()` belum membatasi ukuran 5 GiB dan part multipart; serta `index()`/`candidates()` belum meng-escape wildcard `LIKE`.
- **Perbaikan yang Diterapkan:** Menambahkan pengecekan `isEffectiveActive()` (422 bila nonaktif efektif) pada `createShare()` dan `transferOwnership()` (+ validasi `$type` `folder|file`), menambahkan `hasTrashedRestrictedAncestor()` di `restore()`, menghapus `DriveShare` per `file_id` di `forceDelete()`, membatasi `size` `max:5368709120` di `initUpload()` dan `upload_id`/`parts` (`max:1000`) di `completeUpload()`, memaksa `application/octet-stream` pada MIME kosong/berbahaya di `downloadPublicShare()` dan `downloadUrl()` dengan `UploadValidationRules::sanitizeFilename()`, serta menerapkan `LikePattern` (`ESCAPE '!'`) di `index()` dan `candidates()`.

### SEC-65 — Origin Normalization & Timeout `/surat/export-pdf`, Hardening `sanitizeWordFragment()`, Konsolidasi Print Visum, & `noopener,noreferrer` Frontend
- **Tingkat Risiko:** **MEDIUM-HIGH** *(CSWSH/Origin Bypass, Header Spoofing, Export HTML Injection, & Reverse Tabnabbing)*
- **Lokasi:** [route.ts](file:///e:/bksda-superapp/frontend/src/app/surat/export-pdf/route.ts), [export-surat-dinas.ts](file:///e:/bksda-superapp/frontend/src/app/surat/_lib/export-surat-dinas.ts), [VisumSpdDocument.tsx](file:///e:/bksda-superapp/frontend/src/app/keuangan/_components/VisumSpdDocument.tsx), [items/page.tsx](file:///e:/bksda-superapp/frontend/src/app/inventory/items/page.tsx), [transactions/page.tsx](file:///e:/bksda-superapp/frontend/src/app/inventory/transactions/page.tsx), [forms/page.tsx](file:///e:/bksda-superapp/frontend/src/app/dereporting/forms/page.tsx), & [surat-masuk/page.tsx](file:///e:/bksda-superapp/frontend/src/app/kepegawaian/surat-masuk/page.tsx)
- **Penjelasan Bahasa Indonesia Sederhana:** Hasil audit kode frontend & analisis *REA* menunjukkan `export-pdf/route.ts` belum menormalkan perbandingan `Origin`, memakai `x-forwarded-host` dalam verifikasi, dan memanggil `fetch` tanpa timeout; `sanitizeWordFragment()` masih dapat dilewati kontrol karakter di skema URI atau tag `svg`/`math`/`meta`/`base`/`form`/`template` + `srcdoc`/`formaction`; `VisumSpdDocument.tsx` menduplikasi konstruksi iframe cetak manual; serta 4 pemanggilan `window.open(..., "_blank")` di halaman Inventory, DeReporting, dan Kepegawaian belum memasang `"noopener,noreferrer"` (dan `filterType` belum di-`encodeURIComponent`).
- **Perbaikan yang Diterapkan:** Menambahkan `normalizeOrigin()`/`isAllowedOrigin()` (menolak `403` saat origin tidak cocok), mencabut `x-forwarded-host` di `authorizeSuratRequest()`, dan memasang `AbortSignal.timeout(5000)` di `export-pdf/route.ts`; memperketat `sanitizeWordFragment()` (hapus `svg, math, meta, base, form, template`, normalisasi ASCII control sebelum cek skema URI, hapus `srcdoc`, validasi `href`/`src`/`xlink:href`/`action`/`formaction`); menyatukan cetak `VisumSpdDocument.tsx` ke `print-window.ts`; dan menambahkan `"noopener,noreferrer"` (+ `encodeURIComponent(filterType)`) di seluruh 4 halaman tersebut.

### SEC-66 — Pengamanan Modul BMN (Batas Array Massal, Re-throw Exception Validation/404, Debug Masking, & Escape `LikePattern`)
- **Tingkat Risiko:** **MEDIUM** *(Bulk Array DoS, Status-Code Masking/Debug Leak, & Wildcard DoS)*
- **Lokasi:** [AssetController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetController.php), [TagController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/TagController.php), [PowerOfAttorneyController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/PowerOfAttorneyController.php), [CoveringLetterController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/CoveringLetterController.php), [HandoverAgreementController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/HandoverAgreementController.php), [UsageAgreementController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/UsageAgreementController.php), & [Asset.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Asset.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Sejumlah endpoint bulk/relasi BMN (`bulkDispose`, `bulkRestore`, `bulkForceDelete`, `bulkUpdateKondisi`, `syncAssetTags`, `bulkAssign`, serta `store`/`update` surat kuasa, pengantar, BAST, dan BAPP) tidak membatasi ukuran array input (`ids`, `tag_ids`, `asset_ids`, `items`); `AssetController::{store,update,dispose}` menangkap seluruh `Exception` lalu mengembalikan 400 dengan `$e->getMessage()` mentah (termasuk menyamarkan 404/422 dan berpotensi membocorkan detail SQL/path saat `app.debug = false`); serta pencarian katalog `Asset` dan filter pegawai BAPP belum meng-escape wildcard `LIKE`.
- **Perbaikan yang Diterapkan:** Membatasi `max:500` untuk `ids`/`asset_ids`/`items` dan `max:100` untuk `tag_ids`, melempar ulang `ModelNotFoundException|ValidationException` dan menyembunyikan pesan error mentah ketika `! config('app.debug')` (disertai `Log::warning`) di `AssetController`, serta memigrasikan `Asset::scopeApplyCatalogFilters()` dan `UsageAgreementController::applyEmployeeAssetFilter()` ke `LikePattern` (`ESCAPE '!'`).

### SEC-67 — Validasi Batas Input Keuangan (`SpjController`, `VisumSpdController`) & Konsolidasi Sanitasi Excel SPJ (`FormatsSpjExcel`)
- **Tingkat Risiko:** **MEDIUM** *(Payload/Memory DoS & Duplicated Formula-Sanitization Logic)*
- **Lokasi:** [SpjController.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Controllers/SpjController.php), [VisumSpdController.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Controllers/VisumSpdController.php), [FormatsSpjExcel.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/Concerns/FormatsSpjExcel.php), [SpjDipaExcelService.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/SpjDipaExcelService.php), & [SpjFoluExcelService.php](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/SpjFoluExcelService.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `SpjController` menerima jumlah `recipients`/`employee_count` dan nilai negatif pada `total_anggaran` tanpa batas atas/bawah serta mencari dengan wildcard `LIKE` mentah; `VisumSpdController` mengizinkan payload JSON settings/template SPD berukuan besar tanpa batas ukuran 128 KB; sementara `SpjDipaExcelService` dan `SpjFoluExcelService` menduplikasi `formatIndoDate()`/`cleanNip()` serta belum menstandarkan sanitasi payload formula maupun casting tarif numerik FOLU.
- **Perbaikan yang Diterapkan:** Menambahkan `max:500` pada `recipients`/`employee_count`, `min:0` pada `total_anggaran`, dan `LikePattern` pada `SpjController`; menambahkan batas ukuran array (`max:30`/`max:100`) & batas payload JSON `128 KB` pada `VisumSpdController`; mengekstrak trait `FormatsSpjExcel` (termasuk `sanitizeSpjPayload()`, `formatIndoDate()`, dan `cleanNip()` dengan proteksi angka pendek di FOLU); menjaga kutip `'` di `SpjDipaExcelService::formatTextValue()`; serta memastikan `(float) $rinba['uangHarianRate']` pada `SpjFoluExcelService`.

### SEC-68 — Hardening Lintas Modul: Protocol-Relative URL & Pencarian CMS, Download Aman Surat/Kepegawaian, Batas Reconcile Uang Makan, & Validasi Resend Webhook
- **Tingkat Risiko:** **MEDIUM** *(Open/Protocol-Relative Redirect URL, Wildcard DoS, Active MIME Download, Resource Exhaustion, & Weak Webhook Input Checks)*
- **Lokasi:** [AdminCrudTrait.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Traits/AdminCrudTrait.php), [PublicController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Public/PublicController.php), [SuratMasukController.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratMasukController.php), [SuratKeluarController.php](file:///e:/bksda-superapp/backend/app/Modules/Surat/Controllers/SuratKeluarController.php), [EmployeeIncomingLetterController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeIncomingLetterController.php), [MealAllowanceController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/MealAllowanceController.php), & [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `AdminCrudTrait::sanitizeCmsPayload()` masih meloloskan URL `//evil.example`, sedangkan `applyCmsSearch()` & `PublicController::informasiIndex()` masih rawan wildcard `LIKE`; `SuratMasukController` dan `SuratKeluarController` masih memakai `uniqid()` pada nama file unggahan, belum meng-escape wildcard `index()`, serta mengirim lampiran dari `downloadFile()` tanpa whitelist MIME inline, sanitasi nama file, maupun `Referrer-Policy: no-referrer` (serupa dengan `EmployeeIncomingLetterController::download()` untuk MIME aktif); `MealAllowanceController::reconcile()` belum membatasi jumlah `files` & `overrides`; serta `AuthController::webhookResend()` menerima `svix-timestamp` non-digit, secret base64 tak ketat, alamat email tanpa normalisasi string lowercase, dan pesan error tanpa batas panjang.
- **Perbaikan yang Diterapkan:** Memblokir URL `//` di `AdminCrudTrait`, mengaplikasikan `LikePattern` (`ESCAPE '!'`) di `AdminCrudTrait`, `PublicController`, `SuratMasukController`, dan `SuratKeluarController`, memigrasikan `storeUploadedFile()` surat ke `Str::uuid()`, memperketat header download (`UploadValidationRules::sanitizeFilename()`, whitelist inline PDF/JPEG/PNG/WebP vs `attachment` + `application/octet-stream`, `nosniff`, `private, no-store, max-age=0`, `Referrer-Policy: no-referrer`) di `SuratMasukController`, `SuratKeluarController`, dan `EmployeeIncomingLetterController`, membatasi `files` (`max:100`) & `overrides` (`max:500`) di `MealAllowanceController::reconcile()`, serta mengetatkan verifikasi `ctype_digit` timestamp, `base64_decode($rawSecret, true)`, `is_string($emailTo)` lowercase, dan batas 500 karakter `error_message` di `AuthController::webhookResend()`.

### SEC-69 — Pembatasan Origin CORS & Sanctum Produksi (`cors.php` & `sanctum.php`)
- **Tingkat Risiko:** **HIGH** *(Permissive Cross-Origin / Plaintext Origin & Port Wildcard Exposure in Production)*
- **Lokasi:** [cors.php](file:///e:/bksda-superapp/backend/config/cors.php) & [sanctum.php](file:///e:/bksda-superapp/backend/config/sanctum.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Saat `APP_ENV=production` tanpa override variabel lingkungan `CORS_ALLOWED_ORIGINS` atau `SANCTUM_STATEFUL_DOMAINS`, konfigurasi fallback masih menyertakan `http://localhost:*`, `127.0.0.1`, alamat IP LAN dev, skema plaintext `http://`, dan wildcard port `(:[0-9]+)?` untuk domain `bksdakaltim.(net|web.id)`. Di produksi, hal tersebut membuka permukaan CSRF/CORS stateful cookie dari origin lokal atau skema/port tidak terenkripsi.
- **Perbaikan yang Diterapkan:** Memisahkan daftar origin fallback di [cors.php](file:///e:/bksda-superapp/backend/config/cors.php) dan `$defaultDomains` di [sanctum.php](file:///e:/bksda-superapp/backend/config/sanctum.php) berdasarkan `env('APP_ENV', 'production') !== 'production'`, serta mengunci regex pola produksi CORS menjadi ketat `#^https://([a-z0-9-]+\.)*bksdakaltim\.(net|web\.id)$#` (tanpa `http://` dan tanpa port wildcard).

### SEC-70 — Pengamanan Batas Baca Admin CMS, GET-Purity `WebsiteController::show()`, Guard UUID/Tahun `22P02`, & Rate Limit Publik
- **Tingkat Risiko:** **HIGH** *(Horizontal Privilege Escalation on CMS Admin Reads, Unhandled PostgreSQL `22P02` Exceptions, State Mutation on GET, & Unthrottled Public Read Surface)*
- **Lokasi:** [AdminCrudTrait.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Traits/AdminCrudTrait.php), [InformasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/InformasiController.php), [BukuController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/BukuController.php), [RegulasiController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/RegulasiController.php), [WebsiteController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/WebsiteController.php), [PesanController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Admin/PesanController.php), [PublicController.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Controllers/Public/PublicController.php), [public.php](file:///e:/bksda-superapp/backend/app/Modules/CMS/Routes/public.php), & [api.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Routes/api.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Pemegang peran `'user'` di modul CMS masih dapat membaca endpoint `index()`/`show()` admin CMS karena `ensureCmsAdmin()` baru dipasang di aksi tulis; `WebsiteController::show()` membuat baris DB baru saat request `GET`; parameter UUID (`show`, `update`, `destroy`, `togglePublish`, `markAsRead`, `category_id`) serta filter string/integer `tahun` tidak divalidasi terlebih dahulu sehingga input non-UUID/non-integer dapat memicu galat PostgreSQL `22P02` atau `TypeError`; dan endpoint baca publik CMS serta `GET /public-forms/{slug}` belum dibatasi `throttle`.
- **Perbaikan yang Diterapkan:** Menambahkan `$this->ensureCmsAdmin()` ke `index()`/`show()` pada `AdminCrudTrait`, `InformasiController`, `BukuController`, `RegulasiController`, dan `WebsiteController`; mengubah `WebsiteController::show()` menjadi read-only (`Website::first() ?? new Website(['nama_instansi' => 'BKSDA'])`); menambahkan guard UUID (`abort(404)` via `ensureValidUuid()` / `Str::isUuid()` dan `whereRaw('1 = 0')` untuk `category_id` tak valid); menambahkan guard `is_string()` dan `FILTER_VALIDATE_INT` untuk `tahun` serta batas `max:500000` pada `konten` informasi; serta membungkus rute publik GET CMS dan `GET /public-forms/{slug}` dengan `throttle:120,1`.

### SEC-71 — Pelestarian Validasi Pegawai Aktif/TMT Non-Draft Surat Tugas, Eliminasi Input Mentah, `LikePattern`, & Header Download Aman
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Inactive/Unappointed Employee Injection via Non-Draft Bypass, Unbounded Request Fields, Wildcard DoS, & Weak Download Headers)*
- **Lokasi:** [AssignmentLetterRequest.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Requests/AssignmentLetterRequest.php), [ApproveAssignmentLetterRequest.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Requests/ApproveAssignmentLetterRequest.php), & [AssignmentLetterController.php](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Pada `AssignmentLetterRequest::requiredDocumentRules()`, pemanggilan `array_replace()` menimpa aturan `employees.*.id` ketika bukan draft (`! $isDraft`), sehingga closure validasi pegawai aktif dan tanggal TMT ikut tertimpa pada pengajuan ST non-draft. Selain itu, sebagian field pada `AssignmentLetterRequest`/`ApproveAssignmentLetterRequest` belum dibatasi panjangnya, `AssignmentLetterController::store()`/`updateStatus()` masih membaca `$request->input()` mentah alih-alih `$request->validated()`, pencarian `myLetters()`/`index()` belum menggunakan `LikePattern`, dan `myDownload()` mengirim lampiran serta fallback `.txt` tanpa `nosniff`, `Cache-Control: private, no-store, max-age=0`, `Referrer-Policy: no-referrer`, dan `UploadValidationRules::sanitizeFilename()`.
- **Perbaikan yang Diterapkan:** Mengekstrak `activeEmployeeRule()` pada `AssignmentLetterRequest` dan meneruskannya ke baik draft maupun `requiredDocumentRules()`, memasang batas `max:` yang ketat (`nomor_surat:255`, `kode_surat:100`, `maksud_tujuan`/`dasar_hukum`/`keterangan:5000`, `sumber_dana`/`sumber_dana_other:255`, `employees:50`), menjaga batas `max:` pada `ApproveAssignmentLetterRequest`, memigrasikan `store()`, `updateStatus()`, `myLetters()`, `index()`, dan `myDownload()` ke input tervalidasi, `LikePattern`, serta header download aman.

### SEC-72 — Guard Tabrakan Nomor WhatsApp Pegawai Aktif & Email Case-Insensitive Profil, serta Guard Array/IP RateLimiter Login
- **Tingkat Risiko:** **MEDIUM** *(Active Employee Phone/Notification Hijack Collision, Unique-Constraint 500 on Case-Variant Email, & Array `TypeError` DoS on `/api/login`)*
- **Lokasi:** [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php) & [AppServiceProvider.php](file:///e:/bksda-superapp/backend/app/Providers/AppServiceProvider.php)
- **Penjelasan Bahasa Indonesia Sederhana:** `AuthController::updateProfile()` memperbarui `Employee::$phone` tanpa mengecek apakah nomor WhatsApp kanonik (E.164 via `PhoneSanitizerService`) sudah digunakan oleh pegawai aktif efektif lainnya, serta memvalidasi keunikan email pengguna secara case-sensitive sebelum mengupdate `Employee` sehingga email berhuruf kapital dapat memicu 500 constraint DB atau penulisan parsial. Di sisi login, `RateLimiter::for('login')` langsung melakukan `strtolower($request->input('username'))`, memicu `TypeError` 500 bila payload `username` berupa array dan belum membatasi laju per-IP.
- **Perbaikan yang Diterapkan:** Menjalankan pemeriksaan unik email case-insensitive (`LOWER(email)`) dan tabrakan nomor WhatsApp kanonik terhadap `Employee::effectiveActive()` (mendukung pengosongan email via `''` sebelum mutasi DB agar tidak terjadi penulisan parsial saat gagal 422), mengonversi `myAssets()` ke `LikePattern`, serta memperketat `RateLimiter::for('login')` dengan `is_string($raw)` ditambah batas `Limit::perMinute(30)->by('login-ip|'.$request->ip())`.

### SEC-73 — Hardening SSRF Geotag BMN, Masking Error & Batas Loan/Inventory (`DomainException`), & Konsolidasi `LikePattern`
- **Tingkat Risiko:** **MEDIUM** *(Decimal/Hex/Octal/IPv4-Mapped IPv6/Userinfo SSRF Bypass, Unbounded Loan Bulk, 400 Masking 404/Debug Trace, & Wildcard DoS)*
- **Lokasi:** [AssetPhotoController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetPhotoController.php), [AssetDocumentController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/AssetDocumentController.php), [LoanService.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Services/LoanService.php), [LoanController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LoanController.php), [DocumentHistoryController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/DocumentHistoryController.php), [Asset.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Asset.php), [InventoryService.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Services/InventoryService.php), [StockController.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Controllers/StockController.php), [api.php](file:///e:/bksda-superapp/backend/app/Modules/Inventory/Routes/api.php), [MobileDashboardController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/MobileDashboardController.php), [LeaveTypeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/LeaveTypeController.php), [StTaskTypeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/StTaskTypeController.php), & [StExpenseTemplateService.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Services/StExpenseTemplateService.php)
- **Penjelasan Bahasa Indonesia Sederhana:** Pemeriksaan URL geotag BMN pada `AssetPhotoController::isSafeExternalGeotagUrl()` belum menolak userinfo (`user:pass@`), trailing dot (`localhost.`), IPv4 alternatif (`2130706433`, `0x7f000001`, oktal/singkat via `ip2long()`), serta IPv4-mapped IPv6 (`::ffff:127.0.0.1`). Sementara itu, `AssetDocumentController::uploadErrorMessage()` membocorkan nilai `upload_max_filesize`/`post_max_size` saat non-debug; `LoanController`/`StockController` menangkap exception umum menjadi 400 (menyamarkan 404/membocorkan exception saat non-debug); `LoanController::store()` tidak membatasi `asset_ids`; rute mutasi/ekspor Inventory tidak memiliki `throttle:60,1`; `Asset::scopeApplyCatalogFilters()` belum menjaga `is_scalar()`; dan sejumlah query pencarian masih menduplikasi `LIKE` mentah.
- **Perbaikan yang Diterapkan:** Memperketat `isSafeExternalGeotagUrl()`, menambahkan header keamanan & sanitasi nama file di `AssetPhotoController`, menyembunyikan ukuran INI di `AssetDocumentController` saat `! config('app.debug')`, memigrasikan exception bisnis ke `DomainException` dan melempar ulang `ModelNotFoundException` (`404`) dengan logging & masking saat non-debug di `LoanController`/`StockController`, membatasi `asset_ids` (`max:500`), memasang `throttle:60,1` pada rute tulis/ekspor Inventory, menjaga `is_scalar()` di `Asset::scopeApplyCatalogFilters()`, serta mengonsolidasikan pencarian `DocumentHistoryController`, `LoanService`, `MobileDashboardController`, `LeaveTypeController`, `StTaskTypeController`, dan `StExpenseTemplateService` ke `LikePattern` (`/ponytail-audit` #16).

### SEC-74 — Hardening DOMPurify Frontend, Sanitasi Unduhan Web Mobile, & Guard JID/Encoding/Konfirmasi Draft ST Hermes (*REA* + Audit)
- **Tingkat Risiko:** **MEDIUM-HIGH** *(Experimental Sanitizer Branch Drift & Loose Embed Regex, Missing Web Download Sanitization/`noopener`, & Evolution Path/Webhook JID Injection + Unconfirmed ST Creation)*
- **Lokasi:** [utils.ts](file:///e:/bksda-superapp/frontend/src/lib/utils.ts), [share.ts](file:///e:/bksda-superapp/mobile/src/lib/files/share.ts), [evolution.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/gateway/evolution.ts), [index.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/index.ts), [client.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/superapp/client.ts), & [stateMachine.ts](file:///e:/bksda-superapp/hermes-agent/assistant/src/conversation/stateMachine.ts)
- **Penjelasan Bahasa Indonesia Sederhana:** Audit kode & analisis *REA* pada Putaran 9 mengungkap: `sanitizeRichHtml()` di `frontend/src/lib/utils.ts` memelihara cabang eksperimental `Element.prototype.setHTML` (`/ponytail-audit` #15), mengizinkan atribut `id`/`allow` dengan `ALLOWED_URI_REGEXP` longgar, serta memakai regex longgar untuk iframe YouTube; `mobile/src/lib/files/share.ts` cabang `Platform.OS === 'web'` belum memanggil `sanitizeShareFilename()` dan belum memasang `rel = 'noopener noreferrer'`; dan di `hermes-agent`, `evolution.ts` belum melakukan `encodeURIComponent(this.instanceName)`, `index.ts` tidak memvalidasi format JID WhatsApp (`remoteJid`) maupun panjang teks pesan, serta `stateMachine.ts` memicu pembuatan draft ST langsung tanpa langkah konfirmasi pengguna maupun `JSON.parse` defensif.
- **Perbaikan yang Diterapkan:** Menghapus cabang eksperimental `setHTML`, mencabut atribut `id`/`allow`, memperketat `ALLOWED_URI_REGEXP` (`https?|mailto|tel` & `/[^/]` & `#`), dan mengganti validasi iframe YouTube menjadi parsing ketat `new URL(src)` (`/embed/<id>` pada host `youtube.com`/`youtube-nocookie.com`) di `frontend/src/lib/utils.ts`; menerapkan `sanitizeShareFilename(filename || 'surat-tugas.pdf')` dan `anchor.rel = 'noopener noreferrer'` di `mobile/src/lib/files/share.ts`; serta menambahkan `encodeURIComponent(this.instanceName)` di `evolution.ts`, validasi regex JID WhatsApp & batas 2.000 karakter di `index.ts`, guard `try/catch` `JSON.parse`, dukungan `creator_nip`/`idempotency_key` di `client.ts`, dan status `AWAITING_ST_CONFIRMATION` dengan kunci Redis atomik `compareDelete` (`YA`/`BATAL`) di `stateMachine.ts`.

---

## 4. Hasil Audit Over-Engineering & Bloat (`/ponytail-audit`)

Audit kompleksitas dan duplikasi seluruh repositori berdasarkan pola kode aktual:

1. `shrink:` Satukan helper utilitas Excel yang terduplikasi antara `SpjDipaExcelService` dan `SpjFoluExcelService` ke satu trait/helper Keuangan *(duplikat `terbilangWord()` dihapus di Pass 3 (`-12` baris); pada Putaran 8 **`sanitizeSpjPayload()`, `formatIndoDate()`, dan `cleanNip()` disatukan ke trait [`FormatsSpjExcel.php`](file:///e:/bksda-superapp/backend/app/Modules/Keuangan/Services/Concerns/FormatsSpjExcel.php)**)*. [backend/app/Modules/Keuangan/Services/SpjDipaExcelService.php, backend/app/Modules/Keuangan/Services/SpjFoluExcelService.php]
2. `native:` Ganti encoder biner PDF-1.4 manual (`buildA4PdfBytesFromJpegPages` + generator xref/object) untuk target web mobile dengan `window.print()` / `expo-print` / `jspdf` bawaan platform. [mobile/src/features/kepegawaian/stPdfWebExport.web.ts#L33-L109]
3. `yagni:` Hilangkan lapisan cache GET + deduplikasi in-flight custom beserta monkey-patch `api.get/post/put/delete/patch` pada klien Axios dan serahkan penuh caching HTTP ke `@tanstack/react-query` (`staleTime: 60s` di `QueryProvider`). [frontend/src/lib/api.ts#L155-L268, frontend/src/providers/query-provider.tsx#L10-L27]
4. `stdlib:` Ganti dependensi `dayjs` dengan `Intl.DateTimeFormat('id-ID')` / native `Date#toLocaleDateString` *(sudah diterapkan pada sumber kode `utils.ts` dan `inventory/transactions/page.tsx` di Pass 4; tinggal jalankan `npm uninstall dayjs` bila ingin mencabut paket dari `package.json`)*. [frontend/package.json#L22, frontend/src/lib/utils.ts#L1-L18, frontend/src/app/inventory/transactions/page.tsx#L168-L175]
5. `shrink:` Pecah modul layar/komponen monolitik ribuan baris menjadi partial/hook terfokus dan komponen cetak bersama (`SuratScreens.tsx` 7.616 baris, `BuatSuratTugasScreen.tsx` 6.179 baris, `SuratTugasForm.tsx` 4.155 baris, `SuratDinasDocument.tsx` 3.888 baris, serta `EmployeeLeaveRequestController.php` 1.611 baris / `AssignmentLetterController.php` 1.551 baris). [mobile/src/features/surat/SuratScreens.tsx, mobile/src/features/kepegawaian/BuatSuratTugasScreen.tsx, frontend/src/app/kepegawaian/surat-tugas/_components/SuratTugasForm.tsx, frontend/src/app/surat/_components/SuratDinasDocument.tsx]
6. `shrink:` Gunakan ulang mekanisme unggahan/validasi berkas dari `AdminCrudTrait` atau helper CMS bersama pada `WebsiteController::update()` daripada menulis ulang loop unggahan `logo`/`favicon` *(sudah diterapkan langsung di Pass 5, `WebsiteController.php` berkurang 12 baris dan duplikasi pencarian di `InformasiController`/`BukuController`/`RegulasiController` disatukan ke `applyCmsSearch()`; demikian juga `Asset::canUserViewPrivateDocuments()` menyatukan pengecekan dokumen privat BMN di `AssetPhotoController`)*. [backend/app/Modules/CMS/Controllers/Admin/WebsiteController.php, backend/app/Modules/CMS/Traits/AdminCrudTrait.php, backend/app/Modules/Bmn/Models/Asset.php]
7. `shrink:` Satukan helper `getCookie(name)` yang sebelumnya ditulis ganda antara `auth-store.ts` dan `api.ts` *(sudah diterapkan langsung di Pass 4, `-10` baris)*. [frontend/src/lib/auth-store.ts#L52, frontend/src/lib/api.ts#L2]
8. `native:` Pindahkan `@tanstack/react-query-devtools` dari `dependencies` ke `devDependencies` dan hapus paket `playwright` penuh karena SSR PDF & skrip E2E sudah memakai `playwright-core` + Chrome lokal. [frontend/package.json#L17, #L56]
9. `delete:` Hapus assignment ganda `if (closeAfterPrint) printWindow.onafterprint` di `triggerPrint()` *(sudah diterapkan langsung di Pass 3, `-4` baris)*. [frontend/src/lib/print-window.ts#L96-L102]
10. `shrink:` Hapus konstruksi HTML/script `document.write()` duplikat pada `printReportDocumentWindow()` di `report-utils.ts` dan delegasikan ke `openPrintWindow()` + `cloneHtmlWithResolvedImages()` di `print-window.ts` *(sudah diterapkan langsung di Pass 6, `+11/-69` baris atau `-58` baris bersih)*. [frontend/src/app/bmn/reports/_lib/report-utils.ts, frontend/src/lib/print-window.ts]
11. `shrink:` Konsolidasi helper sanitasi formula CSV/Excel (`safeCell`/`sanitizeRow` yang sebelumnya terduplikasi di 8 kelas ekspor/layanan + `FormBuilderController::exportCsv()`) ke helper terpusat `App\Support\Security\SpreadsheetSanitizer` (`cell()` & `row()`) *(sudah diterapkan penuh pada Putaran 7 di `AssetExport`, `LoanExport`, `MaintenanceExport`, `ItemExport`, `TransactionExport`, `SuratMasukExport`, `EmployeeIncomingLettersExport`, `MealAllowanceExcelExport`, dan `FormBuilderController::exportCsv()`)*. [backend/app/Support/Security/SpreadsheetSanitizer.php]
12. `shrink:` Konsolidasi konstruksi `visum-print-iframe` + `frameDoc.write()` khusus pada `VisumSpdDocument.tsx` ke mekanisme pencetakan terpusat `print-window.ts` *(diterapkan penuh pada Putaran 8 menggunakan `cloneHtmlWithResolvedImages()` + `openPrintWindow()`)*. [frontend/src/app/keuangan/_components/VisumSpdDocument.tsx, frontend/src/lib/print-window.ts]
13. `shrink:` Pecah kontroler backend berukuran besar `MealAllowanceController.php` dan `DriveController.php` (`>850` / `>1.400` baris) menjadi layanan domain/sub-kontroler terfokus *(teridentifikasi pada audit `/ponytail-audit` Putaran 8; dicatat sebagai pekerjaan refaktor terpisah agar risiko regresi tetap rendah)*. [backend/app/Modules/Kepegawaian/Controllers/MealAllowanceController.php, backend/app/Http/Controllers/Api/DriveController.php]
14. `shrink:` Pusatkan deteksi operator `ILIKE`/`LIKE` dan escaping wildcard `ESCAPE '!'` yang berulang di Drive, BMN, Keuangan, CMS, dan Surat ke utilitas bersama `App\Support\Security\LikePattern` *(sudah diterapkan penuh pada Putaran 8 di [`LikePattern.php`](file:///e:/bksda-superapp/backend/app/Support/Security/LikePattern.php))*. [backend/app/Support/Security/LikePattern.php]
15. `yagni:`/`shrink:` Hapus cabang eksperimental `Element.prototype.setHTML` pada `sanitizeRichHtml()` di [`utils.ts`](file:///e:/bksda-superapp/frontend/src/lib/utils.ts) dan gunakan satu jalur terstandar `DOMPurify.sanitize()` *(diterapkan penuh pada Putaran 9)*. [frontend/src/lib/utils.ts]
16. `shrink:` Konsolidasi sisa duplikasi pola `LIKE`/`ILIKE` manual di `MobileDashboardController`, `LeaveTypeController`, `StTaskTypeController`, `StExpenseTemplateService`, `AssignmentLetterController`, `LoanService`, `DocumentHistoryController`, dan `AuthController::myAssets()` ke `App\Support\Security\LikePattern` *(diterapkan penuh pada Putaran 9)*. [backend/app/Support/Security/LikePattern.php]
17. `shrink:` Konsolidasi pengecekan berulang pegawai aktif/TMT lintas `AssignmentLetterRequest`, `AssignmentLetterConflictService`, `LoanController`, dan `StockController` ke satu custom validation rule bersama *(dicatat pada Putaran 9 untuk refaktor lanjutan yang aman)*. [backend/app/Modules/SuratTugas/Requests/AssignmentLetterRequest.php, backend/app/Modules/SuratTugas/Services/AssignmentLetterConflictService.php, backend/app/Modules/Bmn/Controllers/LoanController.php, backend/app/Modules/Inventory/Controllers/StockController.php]

`net: -248 lines, -2 deps possible (plus -28 lines pada Pass 3 & 4, -12 baris pada WebsiteController & konsolidasi helper CMS/BMN pada Pass 5, -58 baris bersih pada report-utils.ts di Pass 6, konsolidasi SpreadsheetSanitizer lintas 9 berkas backend di Pass 7, konsolidasi FormatsSpjExcel, VisumSpdDocument.tsx -> print-window.ts, & LikePattern lintas 10+ titik di Pass 8 + pencatatan split MealAllowanceController/DriveController, serta pada Pass 9: penghapusan cabang setHTML DOMPurify + konsolidasi LikePattern lintas 8 berkas backend + pencatatan #17 custom rule pegawai aktif/TMT bersama).`

---

## 5. CATATAN WAJIB SEBELUM GIT PUSH / PR / MERGE & DEPLOY PRODUKSI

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
