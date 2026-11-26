# Laporan Addendum Stage 3B — Koreksi Otorisasi Terpusat IAM Kepegawaian (*Single Source of Truth*)

**Tanggal:** 26 November 2026  
**Status Gate:** **`STAGE 3B CENTRALIZED IAM ADDENDUM COMPLETE & VERIFIED -> READY FOR STAGE 3C (STOPPED BEFORE STAGE 3C)`**  
**Lingkungan Verifikasi:** E2E PostgreSQL (`127.0.0.1:5445 / bksda_superapp_e2e`), E2E RustFS (`127.0.0.1:9012 / bksda-drive-e2e`), Laravel E2E Server (`127.0.0.1:8001`), Next.js E2E Server (`127.0.0.1:3001`, `.next-e2e`), dan SQLite `:memory:` terisolasi.  
**Laporan Induk Stage 3B:** [stage3b-remediation-implementation-report.md](file:///e:/bksda-superapp/docs/testing/drive-e2e/stage3b-remediation-implementation-report.md)

> [!IMPORTANT]
> Seluruh kredensial, password uji, Sanctum bearer token, token publik `/drive/s/*`, dan parameter signature S3 **diredaksi** dari laporan ini serta seluruh artefak E2E.  
> Database development (`:5435 / bksda_superapp`), RustFS development (`:9002 / bksda`), data IAM development/production, dan berkas historis AS-IS Stage 3A (`Stage3a*.php` & laporan Stage 3A) **tidak disentuh**.

---

## Ringkasan Jawaban Langsung: *"Apakah IAM Sudah Menjadi Hak Utama Sebelumnya?"*

- **Sebelum koreksi addendum ini:** **BELUM.** Audit source code aktual menunjukkan terjadinya **dual source of truth**. IAM Kepegawaian mengelola `users.role`, `users.access_modules`, dan `users.module_roles['drive']`, sementara BKSDA Drive Stage 3B membaca hak `Admin Kantor` semata-mata dari `drive_unit_members.role = 'office_admin'` tanpa memverifikasi `users.module_roles['drive']`, sekaligus menambahkan jalur penunjukan/pencabutan independen melalui `POST/DELETE /api/drive/admin/office-admins` dan dialog `Kelola Admin Kantor` di `/drive`.
- **Setelah koreksi addendum ini:** **SUDAH.** **IAM Kepegawaian adalah satu-satunya *Single Source of Truth* (SSoT)** untuk penunjukan dan pencabutan `Admin Kantor` BKSDA Drive. Tabel `drive_unit_members.role = 'office_admin'` kini berfungsi eksklusif sebagai pengikat teknis *scope* 1 kantor induk yang dikelola dan disinkronkan secara atomik oleh IAM Kepegawaian, dengan penegakan *fail-closed* di `DriveAccess`.

---

## 1. Audit Arsitektur IAM Existing

Audit sumber kode dilakukan terhadap komponen IAM existing dan keterkaitannya dengan otorisasi BKSDA Drive:

| Komponen / Tabel / File | Peran & Temuan Audit Aktual |
|---|---|
| [EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php) | Endpoint `GET` & `PUT /api/kepegawaian/employees/{employee}/access` dilindungi `role:super_admin`. Mengelola `users.role` (`super_admin` / `admin` / `user`), `is_active`, `access_modules`, `module_roles` per modul (`user`\|`admin`), reset password, pencabutan token saat nonaktif/reset password, serta mencatat `kpg_employee_histories` (`CREATE_IAM_ACCOUNT` / `UPDATE_IAM_ACCESS`). Ketika seluruh `access_modules` dipilih sebagai `'admin'`, controller menghitung `users.role = 'admin'`; jika campuran, `users.role = 'user'`. |
| [EmployeeAccessRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Requests/EmployeeAccessRequest.php) | Memastikan hanya `super_admin` (`authorize()`) yang dapat memperbarui IAM pegawai, memvalidasi `role`, `is_active`, `access_modules`, `module_roles.*` (`in:user,admin`), `permissions`, dan opsional `password`. |
| [User.php](file:///e:/bksda-superapp/backend/app/Models/User.php) | Menyimpan `role`, `access_modules`, `module_roles`, `permissions`, `is_active`, serta broadcast `UserAccessChanged` pada event model `updated` setiap kolom otorisasi berubah. Method `User::roleFor($module)` & `User::isAdminFor($module)` menjaga backward compatibility fallback `users.role` saat `module_roles` kosong untuk modul non-Drive (`BMN`, `Kepegawaian`, `Persuratan`, `Surat Tugas`, `Inventory`, `Keuangan`, `DeReporting`, `CMS`). |
| [CheckModuleAccess.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/CheckModuleAccess.php) & [CheckRole.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/CheckRole.php) | Route middleware `module.access:<mod>` memverifikasi `access_modules` (dengan pengecualian baca profil/aset/template sendiri), sedangkan `role:<list>` memetakan prefix `/api/*` ke `User::roleFor($module)`. Route Drive sengaja **tidak** dipasangi `module.access:drive` agar layanan dasar pegawai tetap aktif. |
| [EnsureAccountSecure.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/EnsureAccountSecure.php) & [AuthController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/AuthController.php) | Mewajibkan 2FA saat `auth.two_factor_enforce=true` apabila `users.role` bernilai `admin`/`super_admin` **atau** ada nilai `'admin'` dalam `users.module_roles`. |
| [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php), [Employee.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Models/Employee.php), & [ApplyEmployeeLifecycleCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/ApplyEmployeeLifecycleCommand.php) | Mutasi biodata (`update`), soft delete (`destroy`), force delete (`forceDestroy`), lifecycle (`updateLifecycle`: `deactivate`, `cancel_schedule`, `reactivate`), dan scheduler TMT (`employee:apply-lifecycle`) memanggil `DriveAccess::syncEmployeePlacement()` / `DriveAccess::revokeInactiveUserAccess()` dan menonaktifkan token saat pegawai nonaktif. Reaktivasi pegawai tidak otomatis mengaktifkan akun portal (`is_active` tetap `false` sampai IAM membukanya kembali). |
| [Location.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Models/Location.php) & [LocationController.php](file:///e:/bksda-superapp/backend/app/Modules/Bmn/Controllers/LocationController.php) | Master Lokasi (4 kantor, 14 resor, 8 ruangan Balai) menjadi SSoT penempatan organisasi dan memanggil `DriveAccess::syncEmployeePlacement()` saat relasi atau status aktif lokasi berubah. |
| [EmployeeAccessSheet.tsx](file:///e:/bksda-superapp/frontend/src/app/kepegawaian/_components/EmployeeAccessSheet.tsx) | UI IAM existing pada modul Kepegawaian sudah memiliki kartu modul `BKSDA Drive` (`id: "drive"`) dengan toggle `User \| Admin` per modul untuk non-`super_admin`. |
| [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php), `drive_unit_members`, & [drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx) | Pada Stage 3B awal, `DriveAccess::managedUnitIds()` & `unitRole()` hanya membaca `drive_unit_members.role = 'office_admin'` + eligibilitas lokasi, sedangkan `DriveController` menyediakan `POST/DELETE /api/drive/admin/office-admins` dan frontend Drive menyediakan dialog `Kelola Admin Kantor`. |

---

## 2. Hubungan IAM dengan Authorization Drive Stage 3B

Integrasi final menyatukan **IAM Kepegawaian sebagai pemilik keputusan role & otoritas**, dan **BKSDA Drive sebagai enforcer kapabilitas berbasis scope kantor**:

1. **Super Admin (`users.role === 'super_admin'`)**: Ditetapkan secara eksklusif di IAM; memegang administrasi organisasi global pada seluruh 4 unit kantor, Master Lokasi, IAM, kuota, audit global, konfigurasi, dan handover (tetap diblokir `403` untuk isi *Drive Saya* pribadi pegawai aktif).
2. **Admin Kantor**: Ditetapkan **hanya** melalui IAM Kepegawaian (`access_modules` memuat `'drive'` dan `module_roles['drive'] === 'admin'`) dan disinkronkan secara atomik ke tepat satu baris `drive_unit_members.role = 'office_admin'` untuk unit kantor induk pegawai yang memenuhi syarat pada Master Lokasi.
3. **User (`user` / `pegawai`)**: Setiap pegawai aktif dengan akun IAM aktif otomatis memiliki akses layanan dasar *Drive Saya* pribadi dan *Drive Bersama* sesuai penempatan/sharing `editor`/`viewer`, tanpa memandang apakah `'drive'` dicentang pada `access_modules` atau tidak, dan tanpa memperoleh kapabilitas administratif apa pun.

---

## 3. Temuan Duplikasi Pengaturan Role (Dual Source of Truth Pre-Correction)

Audit kode Stage 3B awal menemukan **4 celah inkonsistensi akibat dual source of truth**:

1. **Penunjukan/Pencabutan Independen di Drive**: `POST /api/drive/admin/office-admins` dan `DELETE /api/drive/admin/office-admins/{unitId}/{userId}` beserta dialog UI `Kelola Admin Kantor` memutasi `drive_unit_members.role = 'office_admin'` tanpa memperbarui `users.module_roles['drive']` ataupun mencatat `EmployeeHistory` IAM.
2. **IAM Tidak Menyinkronkan `drive_unit_members`**: Mengubah `BKSDA Drive` -> `Admin` di IAM (`EmployeeAccessSheet.tsx`) hanya mengubah `users.module_roles['drive'] = 'admin'` di tabel `users`, namun `DriveAccess::managedUnitIds()` mengabaikannya sehingga user tetap tidak menjadi `Admin Kantor`.
3. **Demosi IAM Tidak Mencabut `office_admin`**: Mengubah `BKSDA Drive` -> `User` atau menghapus modul `drive` di IAM tidak mencabut baris `drive_unit_members.role = 'office_admin'`, sehingga user yang sudah didemosi di IAM masih tetap menjadi `Admin Kantor` di Drive.
4. **Potensi Kebangkitan Setelah Mutasi/Nonaktif**: Ketika `syncEmployeePlacement()` atau `revokeInactiveUserAccess()` mencabut `drive_unit_members.role = 'office_admin'` akibat mutasi/pindah resor/nonaktif, kolom `users.module_roles['drive']` tidak ikut diturunkan, menyebabkan IAM dan `drive_unit_members` tidak konsisten; serta `AccountRegistryBuilder` E2E sebelumnya mem-provision 4 akun `ADM-*` dengan `module_roles['drive'] = 'user'` dan `role = 'pegawai'` sementara `unit_role = 'office_admin'`.

---

## 4. Final *Single Source of Truth* Design

Arsitektur final mempertahankan **model 3-role** (`Super Admin`, `Admin Kantor`, `User`), **nol Manager Resort / Admin Resort**, **layanan dasar Drive untuk pegawai aktif**, dan **nol global admin fallback**:

| Kondisi | `Super Admin` (`users.role = 'super_admin'`) | `Admin Kantor` (IAM + Scope Tunggal) | `User` / Layanan Dasar |
|---|---|---|---|
| Sumber Otoritas Role | IAM Kepegawaian | IAM Kepegawaian (`access_modules` memuat `'drive'` & `module_roles['drive'] === 'admin'`) | IAM akun aktif valid (meski tanpa `'drive'` di `access_modules`) |
| Syarat *Technical Scope* | Global seluruh unit (`drive_units`) | Wajib tepat **1** baris `drive_unit_members.role = 'office_admin'` pada unit kantor induk aktif yang layak | Penempatan aktif di Master Lokasi (`editor` unit) & explicit `drive_shares` (`viewer`\|`editor`) |
| Kondisi Fail-Closed | Akun nonaktif / employee nonaktif -> `false` | Salah satu gagal (IAM != `'admin'`, 0 baris, >1 baris, salah unit, resor, lokasi/pegawai nonaktif) -> `[]` (ditolak admin) | Tidak pernah eskalasi ke admin meski `users.role = 'admin'`, `module_roles = null/[]`, atau admin modul lain |
| Akses *Drive Saya* Pegawai Aktif | Ditolak `403` | Ditolak `403` | Penuh khusus milik sendiri |
| Arsip Resmi Terkunci (`cuti`, `surat_tugas`) | Read-only organisasi; mutlak terkunci dari ubah/hapus/purge/share | Terkunci mutlak dari ubah/hapus/purge/share; `cuti` dirahasiakan dari non-Kepegawaian | Terkunci mutlak dari ubah/hapus/purge/share; hanya baca bila berhak |

---

## 5. Mekanisme Role Assignment

1. **Satu-satunya titik masuk mutasi role**: `PUT /api/kepegawaian/employees/{employee}/access` ([EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php)) dengan otorisasi ketat `role:super_admin` ([EmployeeAccessRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Requests/EmployeeAccessRequest.php)).
2. **Evaluasi ketat grant IAM Drive Admin (`DriveAccess::hasExplicitIamDriveAdminGrant`)** di [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php):
   - Mengembalikan `true` **hanya jika**: akun dan profil pegawai efektif aktif, `users.role !== 'super_admin'`, `'drive'` ada di `users.access_modules`, **dan** `is_array($user->module_roles)` dengan `$user->module_roles['drive'] === 'admin'`.
   - Tidak memanggil `User::roleFor('drive')` yang menyimpan fallback `users.role` untuk modul lain, sehingga:
     - `module_roles` kosong (`[]`) atau `null` -> **tidak pernah** menjadi Admin Drive.
     - `users.role = 'admin'` tanpa `module_roles['drive'] = 'admin'` -> **tidak pernah** menjadi Admin Drive.
     - Admin modul lain (`bmn`, `kepegawaian`, `surat`, `surat_tugas`, `dereporting`, `inventory`, `keuangan`) -> **tidak pernah** otomatis menjadi Admin Drive.
     - `module_roles['drive'] = 'admin'` -> **tidak pernah** memberikan `isGlobalDriveAdmin()` atau bypass lintas kantor.

---

## 6. Mekanisme Scope Assignment

1. **Resolusi Scope Otomatis & Ketat (`DriveAccess::resolveEligibleOfficeAdminScope`)**:
   - Mengambil penempatan dari `Employee` + Master Lokasi (`Location::with('parent')`).
   - **Menolak (`422` atomik)** jika: pegawai tidak aktif/trashed/melewati TMT, akun target nonaktif, lokasi atau root kantor induk tidak aktif (`isLocationHierarchyInactive`), penempatan bertipe `Location::TYPE_RESOR` (`resor_*`), atau pegawai tidak memiliki pemetaan unit kantor induk yang valid (`balai-samarinda`, `skw-1-berau`, `skw-2-tenggarong`, `skw-3-balikpapan`).
   - **Diterima** untuk staf aktif di salah satu dari 4 kantor induk atau sub-ruangan aktif di bawah kantor induk (misalnya `ruang_tu` / `ruang_keuangan` di Balai).
2. **Validasi `drive_admin_unit_id`**: Request IAM dapat menyertakan `drive_admin_unit_id` (dikirim otomatis dari UI IAM `EmployeeAccessSheet.tsx`); backend memvalidasi kesamaan tepat dengan `eligible_unit_id` hasil resolusi Master Lokasi sehingga client tidak dapat memalsukan scope kantor lain (`HTTP 422`).
3. **Fail-Closed Conjunction pada `DriveAccess::managedUnitIds()` & `unitRole()`**:
   - `managedUnitIds()` mensyaratkan **dua kondisi sekaligus**: `hasExplicitIamDriveAdminGrant($user)` bernilai `true` **DAN** jumlah unit `role = 'office_admin'` di `drive_unit_members` tepat `1` **DAN** `isEligibleOfficeAdminForUnit()` bernilai `true`.
   - Jika ditemukan `0` baris atau `>1` baris (multi-office ilegal) pada `drive_unit_members`, method mengembalikan `[]` (*fail-closed*).
   - Pada `DriveAccess::unitRole()`, pengecekan `$explicitRole === 'office_admin'` kini memanggil `self::isOfficeAdministrator($user, (int) $unit->id)` alih-alih `isEligibleOfficeAdminForUnit()`, menutup potensi bypass apabila terdapat sisa baris `office_admin` DB ketika IAM menyatakan `user`. Pengguna tersebut hanya memperoleh akses `'editor'` normal penempatan unit (hak User yang sah).

---

## 7. Mekanisme Sinkronisasi dan Revokasi

1. **Sinkronisasi Atomik Saat Mutasi IAM (`DriveAccess::syncIamDriveAdminAssignment`)**:
   - Berjalan di dalam `DB::transaction()` pada `EmployeeAccessController::update()` dengan `lockForUpdate()` pada baris `kpg_employees`, `users`, dan `drive_unit_members` target untuk mencegah *race condition* pada concurrent role assignment.
   - Bila validasi eligibilitas atau scope gagal, `ValidationException` mengembalikan `HTTP 422` sebelum `DB::transaction()` melakukan commit sehingga tidak pernah meninggalkan perubahan parsial pada `users` maupun `drive_unit_members`.
   - Pemberian hak (`drive = 'admin'`) membersihkan baris `office_admin` unit lain (jika ada), menyisipkan/memperbarui tepat 1 baris `drive_unit_members.role = 'office_admin'`, dan mencatat `AuditLog` `Drive Office Admin Assigned` (`source: iam_kepegawaian`) serta perubahan `drive_admin_unit_id` pada `kpg_employee_histories`.
   - Pencabutan hak (`drive = 'user'` atau hapus `'drive'` dari `access_modules` atau promosi ke `super_admin`) menghapus baris `office_admin` pada `drive_unit_members` tanpa menghapus hak akses `User` biasa, serta mencatat `Drive Office Admin Revoked` dan `Drive Office Last Admin Warning` apabila kantor terkait kini memiliki `0` Admin Kantor aktif (sekaligus mengembalikan flag `last_admin_warning`).
2. **Sesi & Token Aktif Saat Perubahan Role**:
   - Perubahan role biasa melalui IAM tetap menjaga kelangsungan sesi/bearer token aktif (kompatibel dengan kontrak `EmployeeAccessLifecycleTest`), namun karena RBAC `DriveAccess` membaca ulang status `users` + `drive_unit_members` dari database pada setiap request (dan `User::booted()` memancarkan `UserAccessChanged`), token/sesi lama **langsung ditolak (`HTTP 403`)** pada seluruh endpoint admin Drive seketika setelah demosi sambil mempertahankan akses `User` yang sah (`Drive Saya` & unit penempatan).
   - Penonaktifan akun (`is_active: false` melalui IAM, mutasi biodata `EmployeeController::update()`, `updateLifecycle`, `destroy`, atau scheduler `employee:apply-lifecycle`) langsung mencabut seluruh token (`$user->tokens()->delete()` -> `HTTP 401`), menghapus `drive_unit_members`, public share, dan menurunkan `module_roles['drive']` dari `'admin'` ke `'user'`.
3. **Jaminan Non-Resurrection & Rekonsiliasi Penempatan/Lokasi (`DriveAccess::downgradeIamDriveAdminRole`)**:
   - Mutasi ke kantor lain, mutasi ke resor, atau penonaktifan lokasi induk di Master Lokasi (`syncEmployeePlacement()`) mencabut `office_admin` di `drive_unit_members` **sekaligus** menurunkan IAM `module_roles['drive']` ke `'user'` (tanpa menyentuh role `'admin'` milik modul lain seperti `BMN`, dan tanpa auto-mempromosikan menjadi Admin Kantor di kantor tujuan).
   - Apabila Admin Kantor dinonaktifkan via IAM dengan payload form yang masih mengirim `module_roles.drive = 'admin'`, `EmployeeAccessController::update()` menurunkannya secara otomatis ke `'user'` sebelum menyimpan agar reaktivasi pegawai maupun aktivasi kembali akun tidak pernah menghidupkan kembali `Admin Kantor` tanpa penunjukan eksplisit ulang oleh Super Admin.

---

## 8. Perubahan API

| Endpoint | Sebelum Addendum | Sesudah Addendum (Final SSoT) |
|---|---|---|
| `POST /api/drive/admin/office-admins` | Aktif; menunjuk `office_admin` secara independen dari IAM | **Dihapus** (`HTTP 405 Method Not Allowed` untuk mencegah write/bypass di luar IAM) |
| `DELETE /api/drive/admin/office-admins/{unitId}/{userId}` | Aktif; mencabut `office_admin` secara independen dari IAM | **Dihapus** (`HTTP 404 Not Found`) |
| `GET /api/drive/admin/office-admins` | Mengembalikan seluruh baris `office_admin` DB mentah | Dipertahankan **read-only khusus `Super Admin`** (`403` untuk non-SA), memfilter & memverifikasi konsistensi IAM (`iam_consistent: true`, `managed_via: 'iam_kepegawaian'`, `inconsistent_count`) |
| `GET /api/kepegawaian/employees/{employee}/access` | Hanya mengembalikan `role`, `is_active`, `access_modules`, `module_roles`, `permissions` | Ditambahkan objek `drive_admin_scope` (*eligibility*, `eligible_unit_id`, `eligible_unit_name`, `assigned_unit_id`, `consistent`, `ineligible_message`, `managed_via`) untuk visibilitas scope di IAM |
| `PUT /api/kepegawaian/employees/{employee}/access` | Hanya memperbarui tabel `users` tanpa sinkronisasi `drive_unit_members` | Menjadi satu-satunya endpoint penunjukan/pencabutan `Admin Kantor`, menerima opsional `drive_admin_unit_id`, melakukan sinkronisasi atomik `drive_unit_members` (`422` bila ineligible/mismatch), dan mengembalikan `drive_admin_scope` + `last_admin_warning` |
| `GET /api/drive` (`capabilities`) | `can_assign_office_admin` bernilai `true` bagi `Super Admin` | `can_assign_office_admin: false`, ditambah `can_view_office_admins` dan `office_admin_managed_via: 'iam_kepegawaian'` |

---

## 9. Perubahan Frontend IAM dan Drive

1. **Modul Drive ([drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx))**:
   - Dihapus tombol toolbar `Kelola Admin Kantor`, seluruh modal/dialog `Kelola Admin Kantor`, interface `OfficeAdminAssignment`, state serta handler `handleOpenOfficeAdminsDialog`, `handleAssignOfficeAdminSubmit`, dan `handleRevokeOfficeAdmin`.
   - Opsi `Drive Pribadi Penerima` pada dialog handover arsip nonaktif kini menggunakan guard eksplisit `capabilities.organization_role === "super_admin"`.
2. **Modul IAM Kepegawaian ([EmployeeAccessSheet.tsx](file:///e:/bksda-superapp/frontend/src/app/kepegawaian/_components/EmployeeAccessSheet.tsx))**:
   - **Tanpa redesign** (mempertahankan struktur modal, token semantic `--ds-*`, dan pedoman [DESIGN.md](file:///e:/bksda-superapp/DESIGN.md)).
   - Hidrasi awal mencegah modul `'drive'` mewarisi fallback global `role === 'admin'` jika `module_roles['drive']` belum eksplisit `'admin'`.
   - Saat opsi `Admin` aktif pada kartu modul `BKSDA Drive` (non-`super_admin`), ditampilkan teks ringkas satu baris langsung di bawah deskripsi modul: menampilkan `Scope Admin Kantor: <Nama Unit>` apabila pegawai memenuhi syarat, atau pesan peringatan error (`ineligible_message`) apabila pegawai ditempatkan di resor/lokasi nonaktif/belum termapping.
   - Mengirim `drive_admin_unit_id` saat menyimpan penugasan `BKSDA Drive -> Admin`.

---

## 10. Migration & Compatibility Impact

1. **Perintah Migrasi (`php artisan drive:migrate-stage3b`)** ([MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php)):
   - Mode `--apply` kini mempromosikan `manager` legacy yang memenuhi syarat menjadi `office_admin` **sekaligus** menambahkan `'drive'` ke `access_modules` dan menetapkan `module_roles['drive'] = 'admin'` pada tabel `users` secara konsisten; sebaliknya `manager` yang diturunkan ke `editor` atau dihapus juga diturunkan hak IAM Drive-nya.
   - Mode `--rollback=<manifest>` mengembalikan `office_admin` hasil migrasi ke `editor` biasa **dan** memanggil `DriveAccess::downgradeIamDriveAdminRole()` untuk menurunkan `module_roles['drive']` -> `'user'`, dengan jaminan *zero resurrection* atas hak `'manager'` legacy.
2. **Dampak Kompatibilitas Lintas Modul & 2FA**:
   - `User::roleFor()` dan middleware modul lain (`Kepegawaian`, `BMN`, `Persuratan`, `DeReporting`, `Surat Tugas`, `Inventory`, `Keuangan`, `Portal`, `Auth`) tidak diubah maknanya sedikit pun.
   - Penetapan `module_roles['drive'] = 'admin'` secara natural mengaktifkan kebijakan existing [EnsureAccountSecure.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/EnsureAccountSecure.php) agar akun `Admin Kantor` wajib menyiapkan 2FA di lingkungan production ketika `TWO_FACTOR_ENFORCE=true`, sekaligus dicakup otomatis dalam `isPrivilegedTarget` pada reset password oleh Super Admin di [EmployeeController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeController.php).

---

## 11. Daftar File yang Diubah & Ditambahkan (Addendum Centralized IAM)

| File | Jenis Perubahan |
|---|---|
| [DriveAccess.php](file:///e:/bksda-superapp/backend/app/Support/Security/DriveAccess.php) | Inti IAM SSoT: `hasExplicitIamDriveAdminGrant()`, `resolveEligibleOfficeAdminScope()`, `inspectIamDriveAdminState()`, `syncIamDriveAdminAssignment()`, `downgradeIamDriveAdminRole()`, fail-closed `managedUnitIds()` & `unitRole()`, update `capabilitiesFor()`, `revokeInactiveUserAccess()`, dan `syncEmployeePlacement()` |
| [EmployeeAccessRequest.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Requests/EmployeeAccessRequest.php) | Validasi opsional `drive_admin_unit_id` |
| [EmployeeAccessController.php](file:///e:/bksda-superapp/backend/app/Modules/Kepegawaian/Controllers/EmployeeAccessController.php) | Integrasi SSoT pada `show()` & atomik `update()` (`DB::transaction` + `lockForUpdate`), penolakan `422` (`ValidationException`), dan audit `drive_admin_unit_id` |
| [routes/api.php](file:///e:/bksda-superapp/backend/routes/api.php) | Penghapusan route `POST` & `DELETE /drive/admin/office-admins*`; mempertahankan `GET /drive/admin/office-admins` read-only |
| [DriveController.php](file:///e:/bksda-superapp/backend/app/Http/Controllers/Api/DriveController.php) | Penghapusan `assignOfficeAdmin()` & `revokeOfficeAdmin()`; pengetatan read-only `listOfficeAdmins()` dengan verifikasi konsistensi IAM |
| [AuditLogMiddleware.php](file:///e:/bksda-superapp/backend/app/Http/Middleware/AuditLogMiddleware.php) | Penghapusan pemetaan endpoint tulis Drive office-admin yang telah ditutup |
| [MigrateDriveStage3bCommand.php](file:///e:/bksda-superapp/backend/app/Console/Commands/MigrateDriveStage3bCommand.php) | Sinkronisasi `users.module_roles['drive']` saat `--apply` & penurunan aman saat `--rollback` |
| [drive/page.tsx](file:///e:/bksda-superapp/frontend/src/app/drive/page.tsx) | Penghapusan tombol, state, handler, & modal `Kelola Admin Kantor` |
| [EmployeeAccessSheet.tsx](file:///e:/bksda-superapp/frontend/src/app/kepegawaian/_components/EmployeeAccessSheet.tsx) | Penampilan scope Admin Kantor read-only, pencegahan fallback admin `'drive'`, & pengiriman `drive_admin_unit_id` |
| [AccountRegistryBuilder.php](file:///e:/bksda-superapp/backend/tests/Support/DriveE2E/AccountRegistryBuilder.php) | Penyelarasan 4 akun baseline `ADM-*` agar menyertakan `module_roles['drive'] = 'admin'` |
| [DriveCentralizedIamAuthorizationTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveCentralizedIamAuthorizationTest.php) | *(Baru)* 5 test SQLite khusus untuk SSoT IAM, seluruh 12 kondisi inkonsistensi, atomic rollback, lifecycle/TMT/reaktivasi non-resurrection, basic service, & lintas modul |
| [DriveAuditRemediationTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveAuditRemediationTest.php) | Penyelarasan ke jalur IAM + verifikasi `405`/`404` pada write endpoint Drive |
| [DriveLayoutAndSecurityRegressionTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveLayoutAndSecurityRegressionTest.php) | Penyelarasan `test_drv_sec_20` ke IAM Kepegawaian |
| [DriveHierarchicalResorRBACTest.php](file:///e:/bksda-superapp/backend/tests/Feature/DriveHierarchicalResorRBACTest.php) | Penunjukan Admin Kantor SKW I melalui `PUT /api/kepegawaian/employees/{id}/access` |
| [Stage3bAuthzPrivacyAndOfficeIsolationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bAuthzPrivacyAndOfficeIsolationTest.php) | Penyesuaian `capabilities`, uji IAM SSoT, penolakan `405`/`404` write Drive, active token demotion, & uji inkonsistensi fail-closed pada PG E2E |
| [Stage3bLifecycleHandoverAndArchiveProtectionTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bLifecycleHandoverAndArchiveProtectionTest.php) | Verifikasi mutasi ke resor / lintas unit menurunkan IAM `module_roles['drive']` dan mencabut `office_admin` |
| [Stage3bSharingStorageDeReportingAndMigrationTest.php](file:///e:/bksda-superapp/backend/tests/Integration/DriveE2E/Stage3bSharingStorageDeReportingAndMigrationTest.php) | Verifikasi `--apply` mempromosikan IAM `module_roles['drive']` dan `--rollback` menurunkannya kembali tanpa kebangkitan `manager` |
| [stage3b-capability-ui.playwright.cjs](file:///e:/bksda-superapp/frontend/tests/drive-e2e/stage3b-capability-ui.playwright.cjs) | Verifikasi UI browser nyata tanpa tombol `Kelola Admin Kantor` & validasi endpoint terpusat `drive_admin_scope` |

---

## 12. Hasil Targeted Regression Test & Validasi Menyeluruh

Seluruh pengujian di bawah dijalankan **setelah edit kode final selesai**, tanpa memodifikasi database/storage development maupun produksi:

| Lapisan & Perintah Uji | Ruang Lingkup | Hasil Aktual Teramati |
|---|---|---|
| **Targeted SQLite Regression Suite (9 Suite)** (`php artisan test tests/Feature/DriveCentralizedIamAuthorizationTest.php ...`) | `DriveCentralizedIamAuthorizationTest`, `EmployeeAccessLifecycleTest`, `DriveAuditRemediationTest`, `DriveLayoutAndSecurityRegressionTest`, `DriveHierarchicalResorRBACTest`, `LocationHierarchyAndDriveSyncTest`, `SuratAndKepegawaianRbacTest`, `PortalIdentityBoundaryTest`, `KepegawaianSecurityAuditTest` | **`112/112 PASS`** (`1,052` assertions, `29,417 ms`, exit code `0`) |
| **Environment Safety Preflight** (`php artisan test tests/Feature/DriveE2E/Phase01EnvironmentPreflightTest.php`) | 22 guard keselamatan isolasi `E2eSafetyGuard` | **`12/12 PASS`** (`70` assertions, `767 ms`, exit code `0`) |
| **PostgreSQL + RustFS E2E Integration** (`php vendor/bin/phpunit -c phpunit.e2e.xml --testsuite DriveIntegrationE2E`) | `Stage2InfraPreflightE2eTest` + seluruh 3 suite TO-BE Stage 3B terhadap PG `:5445` & RustFS `:9012` | **`9/9 PASS`** (`465` assertions, `28,258 ms`, exit code `0`) |
| **Browser UI Smoke Playwright** (`node frontend/tests/drive-e2e/stage3b-capability-ui.playwright.cjs`) | Live Next.js `:3001` & Laravel `:8001` (Super Admin, Admin Kantor Balai, User Biasa + Arsip Resmi terkunci + IAM `drive_admin_scope`) | **`PASS`** (`run_id: stage3b_ui_1795670225480_c57290`, `has_kelola_admin_kantor: false`, `iam_office_admin_scope_consistent: true`, `console_errors: []`, `page_errors: []`, `network_violations: []`, `tsconfig_unchanged: true`, `integrity.clean: true`, `quotas.consistent: true`) |
| **Frontend Static Verification** (`npx tsc --noEmit` & `npx eslint src/app/drive/page.tsx src/app/kepegawaian/_components/EmployeeAccessSheet.tsx`) | Type-checking penuh frontend & lint komponen yang disentuh | **Exit code `0`** (`0` error/warning) |
| **Full Backend Regression (`php artisan test`)** | Seluruh modul Laravel SQLite (Kepegawaian, BMN, Persuratan, DeReporting, Surat Tugas, Keuangan, Inventory, Portal, Auth, Drive) | **`666/672 PASS`** (`7,041` assertions, `190,231 ms`), **`0` regresi baru** (+5 test baru lulus), **`2` skipped** (test PG-only), **`4` failed** pra-ada di modul non-Drive (identik dengan baseline sebelum koreksi) |
| **Post-Run Integrity & Quota Reconciliation** (`IntegrityAndCleanupService::scanIntegrity()` & `reconcileQuotas()` pada `:5445` / `:9012`) | Pemeriksaan sisa DB E2E, bucket RustFS E2E, multipart, run lock, dan kuota 4 unit | **`clean: true`**, `orphan_db_count: 0`, `orphan_s3_count: 0`, `incomplete_multipart_count: 0`, `stale_lock_count: 0`, **`quotas.consistent: true`** |

---

## 13. Security Findings & Batasan yang Masih Tersisa

1. **4 Kegagalan Pra-Ada di Luar Scope Drive/IAM (Tidak Disentuh)**: Full SQLite suite tetap mencatat 4 kegagalan yang sudah ada sebelum Stage 3B di `PowerOfAttorneyResourceTest::test_it_keeps_history_response_alive_when_ktp_url_cannot_be_generated`, `PortalNotificationLifecycleTest::test_kn_02_cancel_and_delete_keep_historical_notice_but_revoke_the_reference`, `SuratTugasFullSchemaSecurityTest::test_real_iam_withdrawal_revokes_token_and_relogin_cannot_reopen_details`, dan `SuratTugasFullSchemaSecurityTest::test_public_conflict_detail_role_module_permission_matrix_and_expired_token`. Keempatnya berada di modul non-Drive dan tidak terpengaruh oleh perubahan ini.
2. **Data Produksi/Historis Eksisting Sebelum Migrasi**: Apabila pada lingkungan target nantinya masih terdapat baris `drive_unit_members.role = 'office_admin'` atau `'manager'` dari periode sebelum addendum tanpa sinkronisasi IAM `module_roles['drive']`, sistem sekarang otomatis bersikap **fail-closed** (`isOfficeAdministrator() === false`) sampai operator menjalankan `drive:migrate-stage3b --apply` atau Super Admin menetapkan ulang secara eksplisit melalui IAM Kepegawaian.
3. **Pengujian Acceptance Penuh Belum Dijalankan**: Koreksi ini memverifikasi fondasi Stage 3B addendum serta targeted regression; matriks acceptance 22 fase penuh (`Stage 3C`), beban/konkurensi + *security & negative suite* (`Stage 4`), dan kesiapan final go-live (`Stage 5`) belum dieksekusi pada tahap ini.

---

## 14. Status Kesiapan Stage 3C (Empat Status Terpisah)

| Kategori Kesiapan | Status | Catatan |
|---|---|---|
| **Stage 3B Addendum (Centralized IAM SSoT)** | **COMPLETE & VERIFIED** | Seluruh dual source of truth telah ditutup; IAM Kepegawaian resmi menjadi satu-satunya otoritas penunjukan/pencabutan `Admin Kantor` BKSDA Drive. |
| **Stage 3C (Full 22-Phase TO-BE Acceptance Testing)** | **READY TO PROCEED** | Infrastruktur E2E (`:5445` / `:9012`), 47 akun baseline/sementara (termasuk 4 `ADM-*` yang kini tersinkron IAM), serta fondasi keamanan siap memasuki Stage 3C setelah persetujuan user. |
| **Stage 4 & Stage 5 (Load/Security Stress & Final Release)** | **PENDING** | Belum dijalankan. |
| **Production Deployment Readiness** | **NOT YET READY FOR PRODUCTION RELEASE** | Menunggu selesainya Stage 3C, Stage 4, dan Stage 5 sesuai gerbang bertahap yang disepakati. |
