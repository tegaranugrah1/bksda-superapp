# Matriks Role & Permission BKSDA Drive (AS-IS vs TO-BE)

**Tujuan:** Memetakan perilaku aktual (*AS-IS*) dari `App\Support\Security\DriveAccess`, `DriveController`, dan `DriveShareController` dibandingkan model otorisasi target (*TO-BE*) hasil persetujuan Stage 1 Revisi 2 untuk dievaluasi pada gerbang **Stage 3B** dan diverifikasi pada **Stage 3C**.  
*(Tidak ada perubahan business logic/authorization pada Stage 2.)*

---

## 1. Definisi Aktor & Pemetaan Teknis

| Aktor | Status Implementasi AS-IS | Model Target TO-BE |
|---|---|---|
| **Super Admin (`SA-01`)** | `users.role = 'super_admin'` -> `isDriveAdmin() === true` (bypass penuh termasuk *Drive Saya* pribadi aktif). | Wewenang administratif organisasi global pada unit & *Master Lokasi*, metadata kuota, dan handover pegawai nonaktif; **dilarang** membuka isi *Drive Saya* pegawai aktif secara langsung tanpa mekanisme handover/break-glass sah (`GAP-02`). |
| **Admin Kantor (`ADM-BALAI`, `ADM-SKW1..3`)** | Diuji sebagai `drive_unit_members.role = 'manager'` terisolasi per 1 `drive_unit_id` (sedangkan `module_roles['drive'] = 'admin'` masih bersifat global lintas seluruh unit — `GAP-01`). | Role eksplisit Admin Kantor ber-scope pada **kantornya & lokasi di bawahnya** (dapat kelola folder unit, permission, tunjuk Manager Resor di unitnya, sharing unit, metadata kuota unit, dan handover arsip pegawai nonaktif di scope-nya); **dilarang** menyentuh kantor lain, promosi jadi Super Admin, atau membuka *Drive Saya* pegawai aktif (`GAP-01`, `GAP-02`). |
| **Manager Resort** | `drive_shares.role = 'manager'` pada folder resor tertentu; dapat menulis & berbagi ke anggota unit/resor, tetapi ditolak `403` pada pembuatan public link (`createShare`). | Delegated permission opsional yang ditunjuk oleh Admin Kantor/Super Admin khusus pada folder resor tertentu; **tidak otomatis** berhak menerbitkan public link pada folder terbatas (`GAP-03`) maupun mengangkat dirinya menjadi Admin Kantor. |
| **Pegawai Kantor (`USR-BALAI-*`, `USR-SKW*-*`)** | `drive_unit_members.role = 'editor'` + penempatan kantor/ruangan; bebas baca/tulis folder umum/ruangan unitnya dan *Drive Saya* sendiri, ditolak (`403`) pada folder `resor` terbatas kecuali via `drive_shares`. | Tetap terikat pada *Drive Saya* pribadi dan *Drive Bersama* kantor masing-masing + ruangan sesuai kebijakan penempatan. |
| **Pegawai Resor (`USR-R01..R14-A/B`)** | `drive_unit_members.role = 'editor'` di SKW induk + `kpg_employees.location_id/resor`; akses folder umum SKW + folder resornya sendiri, ditolak (`403`) pada resor lain di SKW yang sama maupun lintas SKW. | Konsisten dengan AS-IS, serta tetap patuh apabila lokasi resor dinonaktifkan (`bmn_locations.is_active = false`, `GAP-04`). |
| **Pegawai Tanpa Modul Drive (`TMP-05`)** | `CheckModuleAccess:drive` menolak `403` apabila `'drive'` tidak ada pada `access_modules`; `module_roles` kosong berisiko memicu fallback admin bila `'drive'` diberikan (`RSK-02`). | Drive menjadi layanan dasar pegawai aktif ber-IAM sah sesuai kebijakan Stage 3B; user non-IAM atau `access_modules` tanpa izin sah tetap ditolak; `module_roles` kosong dilarang bereskalasi menjadi admin. |
| **Pegawai Nonaktif / Pensiun / Dihapus (`TMP-03`)** | Token & login ditolak (`401`/`403` oleh Sanctum & `EnsureAccountSecure` / `AuthController`); public share pribadi tidak otomatis bersih bila masih ada `drive_shares`; AutoArchive dapat menghambat `forceDestroy`. | Seluruh akses aktif, download gateway/presign baru, dan sharing pribadi terkunci; arsip dialihkan lewat prosedur handover ber-scope; `Drive Saya` & `Drive` unit konsisten setelah penonaktifan. |
| **Publik / Anonim** | Hanya `GET /api/drive/s/{token}` & `POST /api/drive/s/{token}/download`; bucket RustFS private menolak akses langsung anonim (`403 AccessDenied`). | Tetap zero anonymous bucket access + perlindungan brute-force / token expiry / pencabutan link pada share publik. |

---

## 2. Matriks Hak Akses Operasional (AS-IS vs TO-BE)

Legenda: **Y** = Diizinkan | **N** = Ditolak (`401`/`403`) | **GAP** = Perbedaan perilaku AS-IS vs Target (diuji di Stage 3A sebagai AS-IS, diremediasi Stage 3B, diverifikasi Stage 3C).

| Kapabilitas / Operasi | Super Admin (AS-IS -> TO-BE) | Admin Kantor Sendiri (AS-IS `manager` -> TO-BE) | Admin Kantor Lain | Manager Resor | Pegawai Resor Sendiri | Pegawai Kantor / Resor Lain | Non-Drive (`TMP-05`) | Nonaktif (`TMP-03`) | Anonim / Publik |
|---|---|---|---|---|---|---|---|---|---|
| Login & token `/api/drive` | Y -> Y | Y -> Y | Y (ke unit sendiri saja) | Y | Y | Y | N -> Sesuai kebijakan IAM Stage 3B | N -> N | N -> N |
| Baca/Tulis/Upload *Drive Saya* **milik sendiri** | Y -> Y | Y -> Y | Y (hanya milik sendiri) | Y | Y | Y | N -> Sesuai kebijakan IAM | N -> N | N -> N |
| Baca/Download *Drive Saya* **pegawai aktif lain** | **Y (`GAP-02`) -> N** (kecuali break-glass berizin) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Metadata kuota & ringkasan penggunaan (tanpa isi file pribadi) | Y -> Y (global) | **N/A -> Y** (scope unit sendiri) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Akses folder `umum` / `ruangan` kantor **sendiri** | Y -> Y | Y -> Y | N -> N | Y | Y | N (kantor lain) | N -> Sesuai kebijakan | N -> N | N -> N |
| Akses folder `umum` / `ruangan` kantor **lain** | Y -> Y | **N -> N** | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Akses folder `resor` terbatas dalam **kantor sendiri** | Y -> Y | Y -> Y | N -> N | Y (resor delegasinya) | Y (resor sendiri saja) | N (kecuali share) | N -> N | N -> N | N -> N |
| Akses folder `resor` terbatas **kantor lain** | Y -> Y | **N -> N** | N -> N | N -> N | N -> N | N (kecuali share) | N -> N | N -> N | N -> N |
| Buat folder organisasi / pindahkan folder antar-unit | Y -> Y | N -> Terbatas unit sendiri (`GAP-01`) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| `POST /api/drive/folders/{id}/assign-manager` (tunjuk Manager Resor) | Y -> Y | **N (`403` `GAP-01`) -> Y** (khusus unit sendiri) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Kelola anggota `drive_unit_members` & kuota unit | Partial -> Y (global) | **Belum ada API (`GAP-01`) -> Y** (unit sendiri, dilarang naik jadi Super Admin) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| `POST /api/drive/files/{id}/shares` (Public Link folder umum unit) | Y -> Y | Y -> Y | N -> N | Y (non-restricted jika diizinkan) / N | **N/Tershare?** (`Y` di folder terbuka) | N -> N | N -> N | N -> N | N -> N |
| Public Link pada **folder terbatas (`is_restricted`)** | Y -> Y | Y (`manager` unit) -> Y (scope unit) | N -> N | **N -> N (`GAP-03`)** | N -> N | N -> N | N -> N | N -> N | N -> N |
| `listInactivePersonalOwners` & `handover-personal` | Y -> Y (global) | **N (`403` `GAP-01`) -> Y** (khusus pegawai & tujuan unit dalam scope kantornya) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Transfer ownership file/folder **pegawai aktif lain** | **Y (`GAP-02`) -> N** (harus berdasar alasan sah/nonaktif) | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N | N -> N |
| Operasi tulis pada folder **lokasi nonaktif (`is_active=false`)** | **Y (`GAP-04`) -> Sesuai arsip** | **Y (`GAP-04`) -> N/Arsip** | N -> N | **Y (`GAP-04`) -> N** | **Y (`GAP-04`) -> N** | N -> N | N -> N | N -> N | N -> N |
| Direct access RustFS presigned URL & bucket tanpa auth | N (`403`) -> N (`403`) | N (`403`) | N (`403`) | N (`403`) | N (`403`) | N (`403`) | N (`403`) | N (`403`) | N (`403`) |
| Akses link `/api/drive/s/{token}` yang sah | Y | Y | Y | Y | Y | Y | Y (endpoint publik) | Y (endpoint publik bila link masih aktif) | Y (selama `DRIVE_PUBLIC_SHARE=true` & belum expired) |

---

## 3. Batasan Larangan Wajib Admin Kantor (TO-BE Guardrails)

Setiap Admin Kantor (`ADM-BALAI`, `ADM-SKW1`, `ADM-SKW2`, `ADM-SKW3`) wajib ditolak (`403 Forbidden`) apabila mencoba:
1. Membaca, memodifikasi, memindah, menghapus, membagikan, atau menyerahkan arsip di luar `drive_unit_id` kantornya sendiri.
2. Mengelola atau menunjuk Manager Resor pada resor di bawah kantor lain.
3. Mengangkat dirinya atau user lain menjadi `super_admin` atau mengubah `role` / `access_modules` IAM global.
4. Mengelola, mencabut, atau menurunkan hak Admin Kantor milik kantor lain.
5. Memakai mekanisme `drive_shares` (`editor`/`manager`) lintas-kantor untuk memperoleh eskalasi hak administratif kantor lain.
6. Membuka isi *Drive Saya* (`unit_id === null`) milik pegawai aktif tanpa mekanisme sah yang diaudit.
