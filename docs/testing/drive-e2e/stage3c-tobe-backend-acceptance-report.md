# Laporan Pengujian Penerimaan Stage 3C — Full TO-BE Backend & Real Integration Acceptance Testing (`BKSDA Drive E2E`)

**Tanggal:** 26 November 2026  
**Status Gate:** **`STAGE 3C COMPLETE & VERIFIED -> SIAP UNTUK PERSETUJUAN STAGE 4 (BROWSER FULL-STACK E2E) — BERHENTI SEBELUM STAGE 4`**  
**Skill Acuan:** `ponytail` (`full`), `security-audit`  
**Lingkungan Eksekusi Nyata:** E2E PostgreSQL (`127.0.0.1:5445 / bksda_superapp_e2e`), E2E RustFS (`127.0.0.1:9012`, bucket `bksda-drive-e2e` & `bksda-e2e-legacy`), Laravel E2E Server (`127.0.0.1:8001`), Next.js E2E Server (`127.0.0.1:3001`, `.next-e2e`), dan SQLite `:memory:` (`phpunit.xml`).  
**Acuan Resmi:** [02-e2e-master-plan.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/02-e2e-master-plan.md) (khususnya Section 14), [stage3b-remediation-implementation-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3b-remediation-implementation-report.md), dan [stage3b-centralized-iam-addendum-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3b-centralized-iam-addendum-report.md).

> [!IMPORTANT]
> **Keamanan & Isolasi Data:** Seluruh password uji, Sanctum personal access token, token tautan publik `/drive/s/*`, serta parameter signature S3 (`X-Amz-Signature`, `X-Amz-Credential`) **diredaksi penuh** dari laporan ini maupun artefak JSON `backend/storage/e2e/runs/`.  
> Database development (`:5435 / bksda_superapp`) **tidak disentuh selama seluruh eksekusi pengujian E2E Stage 3C** (`tests` hanya menyentuh `:5445 / bksda_superapp_e2e`). Sinkronisasi 2 migrasi schema Drive ke `:5435` baru dilakukan setelah Stage 3C selesai atas permintaan eksplisit User (lihat Bagian 9). RustFS development (`:9002`), produksi, dan seluruh berkas historis Stage 3A AS-IS (`Stage3a*.php` & laporan Stage 3A) **tidak disentuh**.

---

## 1. Ringkasan Eksekutif & Status Release Readiness (4 Status Terpisah)

Stage 3C memvalidasi secara empiris implementasi final **TO-BE** BKSDA Drive pasca-Addendum Centralized IAM Kepegawaian terhadap infrastruktur PostgreSQL & RustFS nyata melalui **5 suite modular terisolasi** pada konfigurasi [phpunit.e2e.xml](file:///e:/bksda-superapp/backend/phpunit.e2e.xml) (`Stage3cAcceptanceE2E`), regresi `DriveIntegrationE2E`, eksekusi dua test konkurensi PostgreSQL-only (`SuratTugasPostgresConcurrencyTest`), regresi penuh SQLite backend, pemeriksaan statis frontend, smoke Playwright terisolasi, serta revalidasi integritas & kuota pasca-eksekusi.

### Empat Status Release Readiness (Terpisah Sesuai Master Plan)

| Dimensi Kesiapan Rilis | Status Saat Ini | Bukti Empiris Stage 3C | Keterangan / Persyaratan Tahap Lanjut |
|---|---|---|---|
| **1. Backend API, Authorization Model, Data Integrity & IAM SSoT** | **READY (Lulus Stage 3C L1+L2)** | `Stage3cAcceptanceE2E` **5/5 PASS** (`725` assertions), `DriveIntegrationE2E` **9/9 PASS** (`465` assertions), `SuratTugasPostgresConcurrencyTest` **2/2 PASS**, `scanIntegrity()` `clean: true` | **4 temuan non-blocking dicatat untuk Stage 6:** retensi `deleteBestEffort()` saat hapus data `DISETUJUI`, bug query `BackfillArchiveDocuments` `--module=cuti`, row legacy `office_admin` pra-addendum di `drive:migrate-stage3b`, dan sinkronisasi 4 test SQLite pra-existing non-Drive. |
| **2. Real Object Storage (RustFS) & Cross-Module Integration** | **READY WITH STAGE-6 HARDENING NOTES** | Multipart upload (`is_multipart: true` + `ETag`), SHA-256 parity, 5 TTL, Range `206`, over-quota/reservation/abort, post-finalization overwrite guard, & isolasi dual bucket lulus di RustFS `:9012` | Pengukuran empiris membuktikan URL presigned S3 yang sudah terbit tetap valid langsung ke RustFS selama sisa jendela TTL (`120s/180s/300s`) walaupun endpoint Laravel langsung memblokir `403/404`. Pertimbangkan gateway streaming untuk eliminasi total jendela residual di Stage 6. |
| **3. Browser Full-Stack E2E (22 Fase UI Desktop/Mobile 4 Kantor + 14 Resor + DeReporting UI)** | **`PENDING_NEXT_STAGE` (Target Stage 4)** | Smoke Playwright capability UI (`stage3b-capability-ui.playwright.cjs`) **PASS** (`tsconfig_unchanged: true`, `0` console/page/network errors); `tsc --noEmit` & `eslint` exit `0` | Menunggu persetujuan User untuk menjalankan Stage 4 penuh lintas browser desktop & mobile tanpa mock. |
| **4. Concurrency Skala Beban (`5->41` user), Performa p95 & Disaster Recovery (`bksda-e2e-db-dr` / `bksda-e2e-rustfs-dr`)** | **`PENDING_NEXT_STAGE` (Target Stage 5)** | Baseline concurrency PG row lock (`SuratTugasPostgresConcurrencyTest`) **2/2 PASS** di PG `:5445` | Uji beban paralel nyata `FOR UPDATE` Drive, p95 latency, backup & restore Manifest SHA-256, serta pengukuran RPO/RTO masuk Stage 5. |

---

## 2. Revalidasi Pre-Flight, Snapshot Baseline & Koreksi Pra-Uji Minimal

1. **Snapshot Baseline Pasca-Stage 3B + IAM (`stage3b-post-iam-snapshot`):**
   - Dibuat **sebelum** seluruh edit Stage 3C pada [snapshot-metadata.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3b-post-iam-snapshot/snapshot-metadata.json) (`49` file tracked termodifikasi dari commit `935e671bccc14a0a2f056c3d967b0e7344e873e8`, `45` file untracked terarsipkan, migrasi terakhir `2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting` batch `2`).
   - Rekonstruibilitas diuji empiris memakai `git archive HEAD` + `git -c core.autocrlf=false apply --binary` [stage3b-tracked.patch](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3b-post-iam-snapshot/stage3b-tracked.patch) (`SHA-256: 81dbd9fe21154c6399501304ac0cca19ef07808fd272383ae61de9d708adc49d`) + salinan `untracked-archive/` -> **`94/94` berkas cocok byte-for-byte (`reconstructibility_verified: true`, `mismatches: []`, `secret_hits: []`)**.
2. **Revalidasi Infrastruktur Stage 2 Sebelum Test Stage 3C:**
   - `Phase01EnvironmentPreflightTest`: **12/12 PASS** (`70` assertions, `864ms`).
   - `Stage2InfraPreflightE2eTest`: **6/6 PASS** (`199` assertions, `5,825ms`).
   - Status awal E2E PG `:5445` & RustFS `:9012`: `clean: true` (`26` folder organisasi tersinkronisasi), `consistent: true` (`4` unit kantor).
3. **Koreksi Minimal yang Disetujui Sebelum Test & Pre-Test Delta Checksums ([stage3c-pretest-delta.json](file:///e:/bksda-superapp/backend/storage/e2e/baselines/stage3b-post-iam-snapshot/stage3c-pretest-delta.json)):**
   - **Roadmap Resmi 7 Tahap & Kebijakan Final:** Dikunci pada [02-e2e-master-plan.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/02-e2e-master-plan.md) Section 14 (`SHA-256: 660fef015a9acec3bf75382b3a8602cbbb89acc3c35de27656b4cd7fb8f38ee8`).
   - **Perbaikan Deep-Link DeReporting (`space=1` hardcode):**
     - [FormBuilderController.php](file:///e:/bksda-superapp/backend/app/Modules/DeReporting/Controllers/FormBuilderController.php) (`SHA-256: 19e82a993158390a8d6f91c0fc922ff3611c9997948fd9574be4c094ef823566`): memuat relasi `driveFolder:id,unit_id` di `index()` dan `responses()`, serta mewariskan `owning_unit_id` pada `update()`.
     - [page.tsx](file:///e:/bksda-superapp/frontend/src/app/dereporting/forms/page.tsx) (`SHA-256: 7c12d07738ba628cd4468e6866547de7433ea788ab242ff12a9e7ce6de38bc35`) dan [responses/page.tsx](file:///e:/bksda-superapp/frontend/src/app/dereporting/forms/[id]/responses/page.tsx) (`SHA-256: 0de974c2279e30f8b7e87b04fda527b6c32c4c25b3ba1254fd55c9688ebbabd3`): mengganti tautan statis `/drive?space=1` dengan resolusi dinamis `drive_folder?.unit_id ?? owning_unit_id`. Pemindaian penuh repo mengonfirmasi **`remaining_hardcoded_space1_hits: []`**.
   - **Perbaikan Deskripsi Command Backfill:**
     - [BackfillArchiveDocuments.php](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php#L19) (`SHA-256: c7c6f5b3cc5b6f98a1ab29c94ec52fe9b6055aa604f0ab36c09f0c4d01bd4308`): mengubah `$description` menjadi `'Arsipkan dokumen resmi lama (Surat Tugas dan Cuti) secara idempoten ke BKSDA Drive'` (tanpa menyebut BMN).

---

## 3. Matriks Hasil Eksekusi Pengujian Lengkap

| Target Uji / Konfigurasi | Total Test | Lulus | Gagal | Skip | Assertions | Durasi | Status |
|---|---|---|---|---|---|---|---|
| **`Stage3cAcceptanceE2E`** (`phpunit.e2e.xml` — 5 suite modular) | **5** | **5** | **0** | **0** | **725** | **80,447ms** | **PASS (100%)** |
| — Suite 1: [Stage3cIamAndAuthzMatrixTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cIamAndAuthzMatrixTest.php) | 1 | 1 | 0 | 0 | 295 | ~19.3s* | PASS |
| — Suite 2: [Stage3cLocationsAndLifecycleTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cLocationsAndLifecycleTest.php) | 1 | 1 | 0 | 0 | 79 | ~8.0s* | PASS |
| — Suite 3: [Stage3cAutoArchiveAndDeReportingTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cAutoArchiveAndDeReportingTest.php) | 1 | 1 | 0 | 0 | 148 | ~16.4s* | PASS |
| — Suite 4: [Stage3cSharingStorageAndPresignTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cSharingStorageAndPresignTest.php) | 1 | 1 | 0 | 0 | 112 | ~8.9s* | PASS |
| — Suite 5: [Stage3cCommandsMigrationAndCrossModuleTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cCommandsMigrationAndCrossModuleTest.php) | 1 | 1 | 0 | 0 | 91 | ~6.2s* | PASS |
| **`DriveIntegrationE2E`** (`phpunit.e2e.xml` — regresi Stage 2 + 3B) | **9** | **9** | **0** | **0** | **465** | **30,969ms** | **PASS (100%)** |
| **`SuratTugasPostgresConcurrencyTest`** (`phpunit.e2e.xml` di PG `:5445`) | **2** | **2** | **0** | **0** | **10** | **445ms** | **PASS (100%, Non-Skipped)** |
| **Full Backend SQLite Suite** (`phpunit.xml`) | **672** | **666** | **4*** | **2*** | **7,041** | **179.3s** | **4 Pre-Existing Non-Drive Failures + 2 PG Skips** |
| **Frontend `tsc --noEmit` & `eslint` DeReporting** | — | — | 0 | 0 | — | — | **PASS (Exit 0)** |
| **Playwright Smoke Terisolasi** (`stage3b-capability-ui.playwright.cjs`) | 3 role | 3 role | 0 | 0 | — | — | **PASS (`tsconfig_unchanged: true`, `clean: true`)** |

*\*Catatan: Durasi per-suite individual dicatat dari eksekusi masing-masing sebelum gabungan 5-suite (`80,447ms`). Seluruh 4 kegagalan SQLite bersifat pra-existing pada modul non-Drive (dibahas rinci pada Bagian 5), sedangkan 2 test PG-only (`SuratTugasPostgresConcurrencyTest`) telah dijalankan dan lulus pada E2E PG `:5445` (`leftover_st_emp_ids: 0`, `st_count: 0`).*

---

## 4. Ringkasan Bukti Penerimaan Fungsional & Keamanan Stage 3C

### A. Centralized IAM SSoT, Policy Sesi/Token Final & Matriks 26 Lokasi (`Suite 1`)
- **Provisioning Nyata Admin Kantor via IAM:** Ke-4 `Admin Kantor` (`ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3`) pada seluruh suite Stage 3C di-provision menggunakan endpoint resmi `PUT /api/kepegawaian/employees/{id}/access` melalui helper `reprovisionAllOfficeAdminsViaIam()` di [Stage3bTestHelpers.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/Stage3bTestHelpers.php). Daftar read-only `GET /api/drive/admin/office-admins` melaporkan `managed_via: "iam_kepegawaian"`, `inconsistent_count: 0`, sementara jalur mutasi legacy `/api/drive/admin/office-admins` (`POST`/`DELETE`) ditolak (`405`/`404`) serta non-Super Admin diblokir `403`.
- **Policy Sesi/Token Final IAM Kepegawaian Terverifikasi:**
  - *Pencabutan modul / demosi admin* (`BMN Admin` dicabut -> `access_modules: ['drive']`, `module_roles['drive'] => 'user'`): token existing tetap aktif (`200` pada `/api/me` dan `/api/drive?space=my`), sementara endpoint modul/admin yang dicabut **langsung memblokir `403`** (`/api/bmn/ping`, `/api/drive/admin/audit-logs`).
  - *Promosi ke Admin saat `TWO_FACTOR_ENFORCE=true`*: token pre-promosi otomatis diblokir **`423 must_setup_2fa`**.
  - *Reset password / penonaktifan akun*: token langsung dicabut (**`401 Unauthenticated`**).
  - *Layanan dasar pegawai aktif tanpa modul `'drive'` (`TMP-05`)* tetap memperoleh `200` pada `GET /api/drive?space=my` dengan `capabilities.organization_role = 'user'`.
  - *Rollback atomik & guard anomali:* Salah `drive_admin_unit_id`, `role: admin` dengan akun nonaktif (`422`), `module_roles` kosong (`[]`), atau `module_roles['drive'] => 'superadmin'` (`422`) tidak memicu `UserAccessChanged` dan gagal tertutup; pegawai tanpa `location_id` yang disuntikkan baris `office_admin` di DB tetap ditolak runtime (`isOfficeAdministrator() === false`).
- **Cakupan Penuh 26 Lokasi + Privasi *Drive Saya* + Security Abuse:**
  - Seluruh **26 lokasi** (`4` kantor, `14` resor, `8` ruangan Balai melalui rotasi `TMP-06`) terverifikasi positif bagi penghuni & Admin Kantor pemilik + Super Admin, serta terisolasi `403` lintas-kantor.
  - **Privasi *Drive Saya* (`unit_id IS NULL`):** `SA-01` maupun `ADM-BALAI` ditolak `403` pada list/baca, URL download, zip-token, rename, move, delete, ownership transfer, dan public share milik pegawai aktif.
  - **Full Endpoint Sweep & Security Abuse:** Verified favorites (`star`/`filter=starred`), search, preview, download, ZIP token/stream, move, trash/restore/emptyTrash, upload abort, direct HTTP RustFS ke objek privat -> **`403`**, unggah polyglot/ekstensi `webshell.php` via `initUpload -> PUT -> completeUpload` ditolak **`422`** dan staging key langsung terhapus, route legacy `assign-manager` **`404`**, serta transfer kepemilikan & mutasi kuota ter-scope per unit kantor. Juga dicatat 8 fitur resmi `not_implemented_features` di evidence JSON [stage3c-evidence-iam-authz-matrix.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-iam-authz-matrix.json).

### B. Master Lokasi, 6 Jalur Penonaktifan, Non-Resurrection & Scoped Handover (`Suite 2`)
- **Master Lokasi CRUD & Lifecycle:** Pembuatan Seksi, Resor (`is_restricted: true`), dan Ruangan sementara; penolakan duplikat `code` & hierarki ilegal (resor di bawah Balai -> `422`); sinkronisasi rename + relokasi parent (`Balai -> SKW II`) + toggle `is_restricted`; pembekuan write saat lokasi induk nonaktif (termasuk `SA-01` ditolak `403`) & pemulihan saat reaktivasi; guard hapus lokasi yang masih terikat folder/anak lokasi (`422`).
- **Restore Guard Trash Folder Terbatas:** Memulihkan subfolder `is_restricted=true` saat folder induk terbatasnya berada di Sampah ditolak **`422`** agar subfolder tidak ter-detach ke root unit yang terbuka; pemulihan induk lebih dulu mengembalikan hierarki terbatas dengan utuh.
- **Mutasi, 6 Jalur Nonaktif & Anti-Hijack Handover:**
  - Mutasi ke kantor baru seketika mencabut `office_admin` & internal share kantor lama tanpa auto-promosi di kantor tujuan.
  - Penonaktifan melalui biodata `PUT /api/kepegawaian/employees/{id}` (`is_active=false`), soft-delete (`DELETE`) & guard force-delete (`422` pada pegawai berriwayat), lifecycle API `deactivate`, serta scheduler `employee:apply-lifecycle` seluruhnya mencabut token aktif (`401`), menurunkan `module_roles['drive'] => 'user'`, serta tidak membangkitkan kembali privilege admin pada reaktivasi.
  - Anti-hijack handover terbukti via `PUT /api/kepegawaian/employees/{id}` pasca-nonaktif (`UPDATE_BIODATA` history): Admin Balai (`wrongAdmin`) tidak melihat owner nonaktif dan mendapat `403`, sedangkan Admin Kantor pemilik asli berhasil melakukan handover arsip personal sambil membiarkan arsip resmi `cuti` (`is_locked_archive=true`, `user_id=null`) tetap terkunci di folder arsip unit.

### C. AutoArchive Cuti & Surat Tugas, Audit Empiris `deleteBestEffort()` & DeReporting Deep-Link (`Suite 3`)
- **AutoArchive Cuti & Surat Tugas:** Kedua modul (`cuti` melalui `leave-records`/`upload-scan`, `surat_tugas` melalui `POST /api/surat-tugas` & `POST /api/surat-tugas/{id}` `_method=PUT`) menghasilkan tepat 1 baris `drive_files` per dokumen (`is_locked_archive: true`, `user_id: null`, folder terkelola unit, kuota unit tercatat, SHA-256 objek RustFS identik), mendukung replacement tanpa duplikasi, idempoten, memblokir mutasi/hapus/move/rename/share/transfer (`403`, termasuk simulasi trashed locked archive `/force` -> `403`), serta mengarahkan ST lintas unit dari jalur publik `/api/surat-tugas/submit` ke status `archive_review_status = 'MANUAL_REVIEW_REQUIRED'`.
- **Kerahasiaan Cuti (`cuti`):** Terverifikasi pada [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php#L1110-L1159): subjek pegawai pemilik cuti (`USR-SKW1-1`), Admin Kepegawaian berwenang (`ADM-SKW1` dengan `kepegawaian.view`), dan `SA-01` memperoleh `200`, sedangkan rekan sekantor (`USR-SKW1-2`), user lintas kantor (`USR-SKW2-1`), serta **Admin Kantor Drive tanpa modul Kepegawaian** (`ADM-SKW2`, `ADM-SKW3`) ditolak **`403`**.
- **Audit Empiris `deleteBestEffort()` / `purgeSuratIzinArchive()` (Tanpa Modifikasi Logic Kepegawaian):**

| Caller API Kepegawaian | Status Permohonan | Arsip Ada Sebelum Aksi? | DB (`drive_files`) Setelah Aksi | Objek RustFS Setelah Aksi | Catatan Kebijakan Retensi |
|---|---|---|---|---|---|
| `DELETE /api/kepegawaian/employees/{emp}/leave-records/{id}` (`destroyRecord`) | `PENGAJUAN` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | Bersih & konsisten untuk draft |
| `DELETE /api/kepegawaian/employees/{emp}/leave-records/{id}` (`destroyRecord`) | `DISETUJUI` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | **`RETENTION_GAP` (Usulan Stage 6):** dokumen surat izin cuti resmi yg telah diterbitkan ikut ter-purge permanen saat penghapusan di Kepegawaian |
| `DELETE /api/kepegawaian/leave-requests/{id}/scan` (`adminDeleteScan`) | `PENGAJUAN` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | Bersih & konsisten untuk draft |
| `DELETE /api/kepegawaian/leave-requests/{id}/scan` (`adminDeleteScan`) | `DISETUJUI` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | **`RETENTION_GAP` (Usulan Stage 6):** hapus scan `surat_izin` resmi menghapus arsip terkunci |
| `DELETE /api/kepegawaian/leave-requests/{id}` (`adminDestroy`) | `PENGAJUAN` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | Bersih & konsisten untuk draft |
| `DELETE /api/kepegawaian/leave-requests/{id}` (`adminDestroy`) | `DISETUJUI` | Ya (`true`) | **Terhapus** (`false`) | **Terhapus** (`false`) | **`RETENTION_GAP` (Usulan Stage 6):** admin hapus permohonan disetujui ikut menghapus arsip resmi Drive + RustFS |

- **Integrasi DeReporting & Perbaikan Deep-Link:** Kelima varian formulir (`Balai`, `SKW1`, `SKW2`, `SKW3`, `Global`), penolakan spoofing `owning_unit_id` / `is_global_form` (`403`), sinkronisasi rename form ke folder Drive, submit publik + lampiran PDF + summary + attachment download + `shareResponseFolder()` scoped, non-bypass Admin BMN tanpa Drive Admin (`403`), stabilitas unit saat creator dimutasi/dinonaktifkan, dan paritas `GET /api/dereporting/forms` & `/responses` (`drive_folder.unit_id === owning_unit_id`) seluruhnya **PASS** (lihat [stage3c-evidence-autoarchive-dereporting.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-autoarchive-dereporting.json)).

### D. Sharing FILE-Only, Real RustFS Storage & Jendela Residual Presigned URL (`Suite 4`)
- **Policy Public Link Khusus File (`FILE-Only`):** `POST /api/drive/folders/{id}/shares` menolak `share_type: public` (`422`), memastikan `0` baris public share pada folder; sharing folder hanya mendukung `internal` (`user`|`unit`, `viewer`|`editor`) tanpa eskalasi lintas kantor. Public share file (`evaluatePublicSharePolicy`) lulus pada berkas pribadi (`201`), folder umum (`201`), folder terbatas (hanya `SA` & owning `Admin Kantor` `201`, sedangkan penghuni resor biasa & admin kantor lain `403`), menolak arsip terkunci (`403`), folder/lokasi nonaktif (`403`), dan file trashed (`403/404`), serta menegakkan sandi (`401`/`200`), kedaluwarsa (`404`), pencabutan otomatis saat pembuat dimutasi keluar unit, dan invalidasi saat folder induk berubah `is_restricted=true` atau lokasi `is_active=false`.
- **Penerimaan Real RustFS `:9012`:**
  - Ke-5 TTL konfigurasi [filesystems.php](file:///e:/bksda-superapp/backend/config/filesystems.php) terbukti pada parameter `X-Amz-Expires` URL presigned aktual: download `?download=1` (`180s`), preview `?preview=1` (`300s`), public (`120s`), upload (`900s`), ZIP signed (`15m`).
  - Multipart upload nyata (`is_multipart: true` -> PUT Part `1` -> `ETag` -> `completeUpload` `parts` -> SHA-256 parity `201`), duplikat `completeUpload` **`409`**, abort multipart membersihkan staging & melepaskan reservasi kuota (`>= 1048576` bytes min kuota unit), tanda tangan / tanggal URL presigned yang dimodifikasi ditolak **`403`** langsung oleh RustFS, HTTP `Range: bytes=0-15` mengembalikan **`206 Partial Content`**, penimpaan URL staging pasca-finalisasi gagal merusak objek final terkomit, pembatalan in-flight (`share` dicabut / folder restricted / akun nonaktif) gagal tertutup (`403`/`401`), dan signed ZIP token gagal **`403`** pasca-pencabutan akses.
  - **Pengukuran Empiris Jendela Residual Presigned URL** ([stage3c-evidence-sharing-storage-presign.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-sharing-storage-presign.json)): segera setelah mutasi/pencabutan hak, seluruh endpoint Laravel langsung menolak akses (`GET .../url` download `403`, `GET .../url?preview=1` `403`, `POST /drive/s/{token}/download` `404`), sedangkan URL S3 presigned yang sempat terbit sebelum pencabutan masih mengembalikan **`200`** langsung dari RustFS hingga berakhirnya `X-Amz-Expires` (`120s` publik, `180s` download, `300s` preview).

### E. Lima Artisan Commands, Audit Legacy `office_admin`, Scheduler & Lintas Modul (`Suite 5`)
- **Verifikasi 5 Artisan Command & Temuan Backfill Cuti:**
  - `drive:backfill-archive`: `$description` terverifikasi menyebut `Surat Tugas` & `Cuti` tanpa `BMN`; `--module=st` mengarsipkan secara idempoten. **Temuan Bug Pra-Existing pada `--module=cuti`:** pada [BackfillArchiveDocuments.php:75](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php#L75), perintah melakukan query ke model `EmployeeLeave` (`kpg_employee_leaves`, tabel saldo cuti tahunan) yang tidak memiliki kolom `scan_surat_izin_path`, bukan `EmployeeLeaveRequest` (`kpg_employee_leave_requests`), sehingga `--module=cuti` melempar `SQLSTATE[42703]: Undefined column: column "scan_surat_izin_path" does not exist` (dicatat verbatim di [stage3c-evidence-commands-migration-crossmodule.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-commands-migration-crossmodule.json); diusulkan untuk Stage 6 karena Stage 3C hanya menyetujui perubahan `$description`).
  - `drive:cleanup-uploads`, `drive:purge-trash` (`30` hari + imunitas arsip terkunci), `employee:apply-lifecycle` (menonaktifkan pegawai jatuh tempo & mencabut token/admin), serta `drive:migrate-stage3b` (`--dry-run`, `--apply` idempoten, `--rollback` non-resurrection) seluruhnya **PASS**.
- **Audit Legacy Pre-Addendum `office_admin` Tanpa Grant IAM (Tanpa Mengubah `MigrateDriveStage3bCommand.php`):**
  - Menyuntikkan baris `drive_unit_members.role = 'office_admin'` pada user `drive: user` tanpa grant IAM membuktikan `DriveAccess` **gagal tertutup (`403`)** di seluruh endpoint administratif Drive dan `GET /api/drive/admin/office-admins` menandai `inconsistent_count >= 1`.
  - Namun [MigrateDriveStage3bCommand.php:101](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php#L101) saat ini hanya memindai `where('role', 'manager')`, sehingga baris legacy `office_admin` tanpa grant IAM masih dibiarkan di tabel (`legacy_office_admin_untouched_by_migrate_cmd: true`) hingga ditangani di Stage 6.
- **Scheduler, Kompatibilitas 5 Modul & Isolasi Bucket:** `Schedule` mengonfirmasi `drive:cleanup-uploads` (`0 * * * *`), `drive:purge-trash` (`0 2 * * *`), dan `employee:apply-lifecycle` (`1 0 * * *`) memiliki `withoutOverlapping: true`. Endpoint `BMN`, `Persuratan`, `Keuangan`, `Inventory`, dan `CMS` mengembalikan `200` untuk actor berizin IAM serta `403` untuk `TMP-05` tanpa hak modul. Bucket `bksda-e2e-legacy` (`s3`) dan `bksda-drive-e2e` (`drive`) terisolasi penuh satu sama lain.

---

## 5. Investigasi Tuntas 4 Pre-Existing SQLite Failures

Sesuai batasan ruang lingkup Stage 3C, tidak ada kode modul non-Drive yang dimodifikasi dan tidak ada assertion test yang diperlemah. Ke-4 kegagalan pada `php artisan test` (`666/672 PASS`) merupakan ketidaksinkronan test lama terhadap perilaku kode aplikasi saat ini:

| # | Test Gagal (`phpunit.xml` — SQLite) | Pesan Error Aktual | Akar Masalah Terverifikasi di Kode Sumber | Usulan Resolusi Stage 6 |
|---|---|---|---|---|
| 1 | `Tests\Unit\PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated` (`:36`) | `Failed asserting that '/api/bmn/power-of-attorneys//ktp' is null.` | [PowerOfAttorneyResource.php:43-46](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Resources/PowerOfAttorneyResource.php#L43-L46) (`resolveKtpUrl()`) mengembalikan route proxy terautentikasi `"/api/bmn/power-of-attorneys/{$this->id}/ktp"` setiap kali `ktp_path` terisi (dan `$this->id` kosong pada model in-memory test), sementara unit test masih menguji rancangan `temporaryUrl` S3 lama. | Putuskan apakah `resolveKtpUrl()` mengembalikan `null` saat `empty($this->id)` atau perbarui unit test menyesuaikan desain proxy KTP BMN. |
| 2 | `Tests\Feature\PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference` (`:389`) | `Failed asserting that 0 is identical to 1.` | [EmployeeLeaveRequestController.php:137](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php#L137) (`myDestroy`) memanggil `cleanupLeaveNotifications()` ([EmployeeLeaveRequestController.php:1244-1249](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php#L1244-L1249)) yang melakukan hard delete atas baris `PortalNotification`, sedangkan test `test_kn_02` mengharapkan notifikasi historis tetap disimpan (`count === 1`). | Tetapkan kebijakan produk: pertahankan notifikasi historis (`reference_revoked` / tidak di-delete pada `myDestroy`), atau perbarui kontrak test `KN-02`. |
| 3 | `Tests\Feature\SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details` (`:158`) | `Failed asserting that 1 is identical to 0.` | Test menuntut pencabutan modul `'surat_tugas'` di `PUT /api/kepegawaian/employees/{id}/access` menghapus seluruh token Sanctum (`401`), bertentangan dengan **Final IAM Session/Token Policy** yang menjaga sesi aktif (`200 /api/me`) sementara endpoint modul yang dicabut langsung menolak `403`. | Sesuaikan assertion `SuratTugasFullSchemaSecurityTest:158` agar menguji penolakan **`403`** pada `/api/surat-tugas/*` sementara `/api/me` tetap `200` (selama akun masih aktif dan tanpa reset password). |
| 4 | `Tests\Feature\SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token` (`:292`) | `Failed asserting that null is identical to 'Cuti Aktif'.` | [AssignmentLetterController.php:1512](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Controllers/AssignmentLetterController.php#L1512) mengirim `$canViewSchedule = ($authUser !== null && $authUser->is_active)` sehingga [AssignmentLetterConflictService.php:209-211](file:///e:/bksda-superapp/backend/app/Modules/SuratTugas/Services/AssignmentLetterConflictService.php#L209-L211) meredaksi seluruh detail konflik caller anonim menjadi 1 item `{message: 'Satu atau beberapa pegawai tidak tersedia...'}` (`conflicts.0.keterangan === null`). | Perbarui `SuratTugasFullSchemaSecurityTest:292` agar memverifikasi redaksi anonim tersebut (`conflicts.0.message`), dan jalankan matriks `Cuti Aktif` menggunakan user terautentikasi biasa. |

---

## 6. Matriks Ketertelusuran Persyaratan (RTM) 22 Fase Hybrid Full-Stack E2E

| Fase | Lingkup & Referensi Master Plan | Status Layer 1 (SQLite) | Status Layer 2 (PG `:5445` + RustFS `:9012` Stage 3C) | Status Layer 3 (Browser Full) | Status Layer 4 (Concurrency/Load/DR) | Referensi Suite Utama Stage 3C |
|---|---|---|---|---|---|---|
| **01** | Preflight Environment, Safety Guard & Negative Guard | PASS (`12/12`) | PASS (`6/6`) | `PASS` (Smoke Stage 3B UI) | `PENDING_NEXT_STAGE` | `Phase01EnvironmentPreflightTest`, `Stage2InfraPreflightE2eTest` |
| **02** | Master Lokasi Discovery, Hierarchy Sync & Nonaktif/Reaktif | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest` |
| **03** | Provisioning Pegawai, Akun IAM & Registry 47 Akun | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest` |
| **04** | Autentikasi, IAM SSoT, 2FA `423`, Policy Token & Non-Drive | PASS | PASS | `PASS` (Smoke UI IAM badge) | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest` |
| **05** | Matriks Role 3-Role × 26 Lokasi (`4` Kantor, `14` Resor, `8` Ruang) | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest` |
| **06** | Folder Organisasi, Pembekuan Lokasi Nonaktif & Integrity | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest` |
| **07** | Operasi Berkas, Multipart/Single Presign, 5 TTL & In-Flight Abort | PASS | PASS (+ residual window measured) | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cSharingStorageAndPresignTest` |
| **08** | Inheritance `is_restricted` & Rotasi 8 Ruangan Balai | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest`, `Stage3cLocationsAndLifecycleTest` |
| **09** | Isolasi Lintas Kantor/Resor & Privasi *Drive Saya* (`403` SA/Admin) | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest` |
| **10** | Cross-Module (`AutoArchive` Cuti/ST, `DeReporting`, `BMN`, `Surat`, `Keuangan`, `Inventory`, `CMS`) | PASS | PASS (plus deep-link fix & audit `deleteBestEffort`) | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cAutoArchiveAndDeReportingTest`, `Stage3cCommandsMigrationAndCrossModuleTest` |
| **11** | Sharing Internal, Public Link FILE-Only & Ancestor Revocation | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cSharingStorageAndPresignTest` |
| **12** | Pencarian, Star/Filter & Daftar Fitur `NOT_IMPLEMENTED` | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest` |
| **13** | Mutasi Pegawai Multi-Kantor, Cabut Share/Admin Otomatis | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest`, `Stage3cSharingStorageAndPresignTest` |
| **14** | Rotasi & Demotion Admin Kantor (via IAM SSoT, Zero Legacy Resor Admin) | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest`, `Stage3cLocationsAndLifecycleTest` |
| **15** | Seluruh 6 Jalur Nonaktif + `employee:apply-lifecycle` + Non-Resurrection | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest`, `Stage3cCommandsMigrationAndCrossModuleTest` |
| **16** | Scoped Handover, Anti-Hijack Lokasi & Imunitas Arsip Resmi | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest` |
| **17** | Trash, Guard Restore Folder Terbatas, `drive:purge-trash` & Kuota | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cLocationsAndLifecycleTest`, `Stage3cCommandsMigrationAndCrossModuleTest` |
| **18** | Concurrency (`FOR UPDATE` Lock Order & Upload Reservation / `409`) | PASS (SQLite) + 2 PG passed | PASS (`SuratTugasPostgresConcurrencyTest` 2/2 + Upload Reservation/`409`) | `PENDING_NEXT_STAGE` | **`PENDING_NEXT_STAGE` (Stage 5)** | `SuratTugasPostgresConcurrencyTest`, `Stage3cSharingStorageAndPresignTest` |
| **19** | Security Abuse (Polyglot `.php` `422`, Direct S3 `403`, Post-Finalize Tamper, Signature/Date Tamper, `assign-manager` `404`) | PASS | PASS | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | `Stage3cIamAndAuthzMatrixTest`, `Stage3cSharingStorageAndPresignTest` |
| **20** | Backup, Restore & Disaster Recovery (`5446` & `9022`) | N/A | N/A | N/A | **`PENDING_NEXT_STAGE` (Stage 5)** | Compose DR siap di Stage 2 |
| **21** | Browser Full-Stack E2E (4 Kantor + 14 Resor) & Load `5->41` | N/A | N/A | Smoke PASS; Full **`PENDING_NEXT_STAGE` (Stage 4)** | **`PENDING_NEXT_STAGE` (Stage 5)** | `stage3b-capability-ui.playwright.cjs` (Smoke PASS) |
| **22** | AuditLog, Redaksi Rahasia, Manifest Cleanup, Scheduler & 0-Orphan | PASS | PASS (`clean: true`, `consistent: true`, `REDACTION_HITS=0`) | `PENDING_NEXT_STAGE` | `PENDING_NEXT_STAGE` | Semua 5 Suite Stage 3C + Live `scanIntegrity()` |

---

## 7. Temuan Keamanan Terkalibrasi (`security-audit`) & Usulan Remediasi Stage 6

Selaras dengan protokol Stage 3C, temuan berikut didokumentasikan secara empiris tanpa modifikasi di luar lingkup persetujuan:

1. **`High` (Data Governance / Retention Risk) — `ArchiveOfficialDocument::deleteBestEffort()` Menghapus Arsip Cuti berstatus `DISETUJUI`:**
   - Dibuktikan secara empiris pada 3 caller ([EmployeeLeaveController.php:594](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveController.php#L594), [EmployeeLeaveRequestController.php:769](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php#L769), [EmployeeLeaveRequestController.php:1200](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeLeaveRequestController.php#L1200)): meskipun arsip `cuti` di Drive memiliki `is_locked_archive = true`, penghapusan permohonan/scan berstatus **`DISETUJUI`** dari modul Kepegawaian tetap mengeksekusi `purgeSuratIzinArchive()` dan menghapus baris DB serta objek RustFS permanen.
   - **Usulan Stage 6:** Batasi `purgeSuratIzinArchive()` / `deleteBestEffort()` hanya untuk status non-resmi (`PENGAJUAN`, `PENDING`, `DITOLAK`), sedangkan berkas berstatus `DISETUJUI` diproteksi atau dipindahkan ke flag retensi arsip historis non-hapus.
2. **`High` (Fungsionalitas Operasional Command) — `BackfillArchiveDocuments --module=cuti` Mengakses Tabel Salah:**
   - [BackfillArchiveDocuments.php:75](file:///e:/bksda-superapp/backend/app/Console/Commands/BackfillArchiveDocuments.php#L75) meng-query model `EmployeeLeave` (`kpg_employee_leaves`), bukan `EmployeeLeaveRequest` (`kpg_employee_leave_requests`), sehingga `--module=cuti` gagal dengan error PostgreSQL `SQLSTATE[42703]: Undefined column: column "scan_surat_izin_path" does not exist`.
   - **Usulan Stage 6:** Ganti model sumber backfill Cuti menjadi `EmployeeLeaveRequest` serta tambahkan unit/integration test `drive:backfill-archive --module=cuti`.
3. **`Medium` (Architecture / Migration Hygiene) — `MigrateDriveStage3bCommand` Belum Membersihkan Row Legacy `office_admin` Tanpa Grant IAM:**
   - Runtime [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) fail-closed dan endpoint audit mendeteksinya, namun `drive:migrate-stage3b` hanya memindai `role = 'manager'` sehingga orphan legacy `office_admin` tanpa `module_roles['drive'] === 'admin'` tidak otomatis diturunkan menjadi `'editor'` / dibersihkan.
   - **Usulan Stage 6:** Perluas `MigrateDriveStage3bCommand` untuk memindai `role IN ('manager', 'office_admin')` agar memvalidasi konsistensi dengan IAM Kepegawaian saat migrasi berjalan.
4. **`Medium` (Defense-in-Depth Residual Presigned Access Window) — Akses Langsung ke RustFS Tetap Valid Sampai `X-Amz-Expires`:**
   - Pengujian langsung mengonfirmasi jendela residual maksimum terbatasi ketat (`120s` publik, `180s` unduh, `300s` pratinjau) sementara endpoint Laravel langsung mengembalikan `403`/`404`.
   - **Usulan Stage 6:** Evaluasi proxy gateway bertanda tangan singkat/X-Accel-Redirect untuk dokumen berklasifikasi sangat rahasia (seperti arsip cuti medis/disiplin) bila dibutuhkan pencabutan instan sub-detik di level byte-stream.
5. **`Low` (Test Maintenance) — 4 Test Pra-Existing SQLite Non-Drive:**
   - Selaraskan 4 test pra-existing pada Bagian 5 agar sesuai dengan kontrak keamanan terbaru (IAM Session Policy, redaksi jadwal ST anonim, proxy KTP BMN, dan retensi notifikasi historis).
6. **`Info` (Design Assumption Note) — Anti-Hijack Handover Membutuhkan Riwayat `UPDATE_BIODATA`:**
   - `DriveAccess::resolveLastValidOfficeUnitId()` membaca perubahan lokasi pasca-nonaktif dari tabel `kpg_employee_histories` yang ditulis oleh endpoint `EmployeeController::update` (`UPDATE_BIODATA`). Perubahan langsung SQL tanpa riwayat tidak meninggalkan audit trail lokasi sebelumnya.

---

## 8. Lampiran Daftar Artefak Bukti & Verifikasi Kebersihan Akhir

- Suite Acceptance Stage 3C: [Stage3cIamAndAuthzMatrixTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cIamAndAuthzMatrixTest.php), [Stage3cLocationsAndLifecycleTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cLocationsAndLifecycleTest.php), [Stage3cAutoArchiveAndDeReportingTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cAutoArchiveAndDeReportingTest.php), [Stage3cSharingStorageAndPresignTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cSharingStorageAndPresignTest.php), [Stage3cCommandsMigrationAndCrossModuleTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3cCommandsMigrationAndCrossModuleTest.php).
- Artefak Evidence JSON Ter-redaksi: [stage3c-evidence-iam-authz-matrix.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-iam-authz-matrix.json), [stage3c-evidence-locations-lifecycle.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-locations-lifecycle.json), [stage3c-evidence-autoarchive-dereporting.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-autoarchive-dereporting.json), [stage3c-evidence-sharing-storage-presign.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-sharing-storage-presign.json), [stage3c-evidence-commands-migration-crossmodule.json](file:///e:/bksda-superapp/backend/storage/e2e/runs/stage3c-evidence-commands-migration-crossmodule.json).
- Pembaruan Knowledge Graph: `graphify update .` -> `17138 nodes`, `33565 edges`, `1097 communities` pada [GRAPH_REPORT.md](file:///e:/bksda-superapp/graphify-out/GRAPH_REPORT.md).
- Kondisi akhir E2E PG `:5445` & RustFS `:9012`: `clean: true` (`0` orphan DB, `0` orphan S3, `0` incomplete multipart, `0` stale lock, `26/26` org folder tersinkron), `consistent: true` (`4` unit, `0` selisih kuota).

---

## 9. Addendum Pasca-Stage 3C: Sinkronisasi Migrasi Schema Database Development (`:5435`)

Setelah penutupan Stage 3C, akses web lokal `/drive` terhadap database development (`127.0.0.1:5435 / bksda_superapp`) mengalami kegagalan **HTTP 500** pada `GET /api/drive?space=my&per_page=60&page=1` dengan error:
`SQLSTATE[42703]: Undefined column: 7 ERROR: column "is_system_managed" does not exist` pada tabel `drive_folders`.

1. **Akar Masalah:** Kode aplikasi Stage 3B sudah aktif (`DriveController.php` membaca `is_system_managed` & tabel `drive_stars`), sedangkan kedua migrasi schema baru sengaja ditahan hanya pada E2E PG `:5445` selama pengujian Stage 3B–3C sehingga berstatus `Pending` di DB development `:5435`.
2. **Tindakan Sinkronisasi (`php artisan migrate --force` pada `:5435 / bksda_superapp`):**
   - [2026_11_26_000001_create_drive_stars_table.php](file:///e:/bksda-superapp/backend/database/migrations/2026_11_26_000001_create_drive_stars_table.php) — Batch `[49]` (`98.72ms DONE`).
   - [2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting.php](file:///e:/bksda-superapp/backend/database/migrations/2026_11_27_000001_stage3b_drive_authz_archive_and_dereporting.php) — Batch `[49]` (`125.04ms DONE`, menambah kolom `is_system_managed`, kolom arsip resmi `drive_files`, `staging_s3_key`, kolom DeReporting `owning_unit_id` & `is_global_form`, index `drive_shares`, serta constraint `'office_admin'` pada `drive_unit_members`).
3. **Verifikasi Pasca-Migrasi (`:5435 / bksda_superapp`):**
   - `php artisan migrate:status`: **0** migrasi tertunda (*Pending*).
   - Verifikasi read-only (`Sanctum::actingAs` `super_admin` via HTTP Kernel): `GET /api/drive?space=my&per_page=60&page=1` mengembalikan **HTTP `200`** (`capabilities.organization_role = "super_admin"`) dan `GET /api/drive?space=1&per_page=60&page=1` mengembalikan **HTTP `200`**.
   - `Schema::hasTable('drive_stars') === true` dan `Schema::hasColumn('drive_folders', 'is_system_managed') === true`; data existing tetap utuh tanpa kehilangan (`drive_units: 4`, `bmn_locations: 26`, `drive_folders: 1`, `drive_files: 0`, `bootstrap/cache/config.php` tidak ada, `/api/health` pada `:8000` mengembalikan `status: "ok"`).

> **Gerbang Berhenti Resmi:** Pengujian **Stage 3C & sinkronisasi schema development `:5435` selesai penuh dan terverifikasi**. Eksekusi berhenti di sini sambil menunggu persetujuan User untuk melanjutkan ke **Stage 4 — Browser Full-Stack E2E**.
