# Matriks Organisasi & Akun Uji Sintetis BKSDA Drive E2E

**Tanggal Pembuatan:** 26 November 2026  
**Sumber Kebenaran Tunggal (SSOT):** Master Lokasi (`bmn_locations`) & Unit Kerja Drive (`drive_units`) melalui `Tests\Support\DriveE2E\OrganizationDiscovery` (tanpa hardcoded database ID/UUID).  
**Lingkungan Terverifikasi:** Database terisolasi `bksda_superapp_e2e` (`127.0.0.1:5445`), **0 password plaintext / kredensial nyata ditulis pada dokumen ini**.

---

## 1. Hasil Penemuan Topologi Organisasi (`OrganizationDiscovery`)

| Metrik Topologi | Nilai Ditemukan & Tervalidasi | Keterangan |
|---|---|---|
| Total Unit Kerja Drive (`drive_units`) | **4** | `balai-samarinda`, `skw-1-berau`, `skw-2-tenggarong`, `skw-3-balikpapan` |
| Total Kantor Aktif (`balai` + `seksi`) | **4** | 1 Kantor Balai + 3 Kantor Seksi Wilayah |
| Total Ruangan Balai Aktif (`room`) | **8** | Seluruhnya bertaut ke induk `balai-samarinda` & `drive_unit_id` Balai |
| Total Resor Aktif (`resor`) | **14** | SKW I (**4**), SKW II (**5**), SKW III (**5**); seluruhnya `is_restricted = true` |
| Total Lokasi Aktif (`bmn_locations`) | **26** | `4 + 8 + 14 = 26`, 0 duplikat canonical `code`, 0 parent tidak valid |
| Total Folder Org Tersinkron (`drive_folders`) | **26** | Sinkronisasi 1-ke-1 dengan `location_id` aktif; `0` orphan org folder |

### A. Hierarki Kantor & Unit Kerja (`balai` & `seksi`)

| Canonical Slug / Code | Nama Unit Drive (`drive_units.name`) | Nama Lokasi (`bmn_locations.name`) | Tipe | Anak Langsung |
|---|---|---|---|---|
| `balai-samarinda` | Balai BKSDA Samarinda | Kantor Balai KSDA Kalimantan Timur | `balai` | 8 ruangan (`room`) |
| `skw-1-berau` | Seksi Konservasi Wilayah I Berau | Seksi KSDA Wilayah I (Berau) | `seksi` | 4 resor (`resor_01`–`resor_04`) |
| `skw-2-tenggarong` | Seksi Konservasi Wilayah II Tenggarong | Seksi KSDA Wilayah II (Tenggarong) | `seksi` | 5 resor (`resor_05`–`resor_09`) |
| `skw-3-balikpapan` | Seksi Konservasi Wilayah III Balikpapan | Seksi KSDA Wilayah III (Balikpapan) | `seksi` | 5 resor (`resor_10`–`resor_14`) |

### B. 8 Ruangan Balai (Di Bawah `balai-samarinda`, `folder_scope = ruangan`, `is_restricted = false`)

| No | Canonical `code` | Nama Lokasi / Folder | Parent |
|---|---|---|---|
| 1 | `ruang_keuangan` | Urusan Keuangan | `balai-samarinda` |
| 2 | `ruang_pevh` | Urusan Program dan Perencanaan | `balai-samarinda` |
| 3 | `ruang_teknis` | Urusan Teknis | `balai-samarinda` |
| 4 | `ruang_tu` | Urusan Kepegawaian | `balai-samarinda` |
| 5 | `urusan_evlab` | Urusan Evlab | `balai-samarinda` |
| 6 | `urusan_ikn` | Urusan IKN | `balai-samarinda` |
| 7 | `urusan_perlindungan` | Urusan Perlindungan | `balai-samarinda` |
| 8 | `urusan_umum_dan_perlengkapan` | Urusan Umum dan Perlengkapan | `balai-samarinda` |

*(Catatan cakupan: `USR-BALAI-1` dan `USR-BALAI-2` ditempatkan awal di `ruang_tu` dan `ruang_keuangan`, lalu dirotasi/diuji terhadap seluruh 8 ruangan Balai pada skenario pengujian lokasi & ruangan.)*

### C. 14 Resor Wilayah (Di Bawah SKW I/II/III, `folder_scope = resor`, `is_restricted = true`)

| Induk Kantor (`seksi`) | Canonical `code` | Nama Lokasi & Folder Resor | Restricted |
|---|---|---|---|
| `skw-1-berau` | `resor_01` | Resor 01. Berau | Ya (`true`) |
| `skw-1-berau` | `resor_02` | Resor 02. Pulau Semama dan Pulau Sangalaki | Ya (`true`) |
| `skw-1-berau` | `resor_03` | Resor 03. Tanjung Selor | Ya (`true`) |
| `skw-1-berau` | `resor_04` | Resor 04. Tarakan | Ya (`true`) |
| `skw-2-tenggarong` | `resor_05` | Resor 05. Samarinda | Ya (`true`) |
| `skw-2-tenggarong` | `resor_06` | Resor 06. Padang Luway | Ya (`true`) |
| `skw-2-tenggarong` | `resor_07` | Resor 07. Muara Kaman Sedulang | Ya (`true`) |
| `skw-2-tenggarong` | `resor_08` | Resor 08. Sangatta | Ya (`true`) |
| `skw-2-tenggarong` | `resor_09` | Resor 09. Suaka Badak Kelian | Ya (`true`) |
| `skw-3-balikpapan` | `resor_10` | Resor 10. Balikpapan | Ya (`true`) |
| `skw-3-balikpapan` | `resor_11` | Resor 11. Teluk Adang | Ya (`true`) |
| `skw-3-balikpapan` | `resor_12` | Resor 12. Teluk Apar | Ya (`true`) |
| `skw-3-balikpapan` | `resor_13` | Resor 13. Paser | Ya (`true`) |
| `skw-3-balikpapan` | `resor_14` | Resor 14. Ibu Kota Nusantara | Ya (`true`) |

---

## 2. Daftar 47 Akun Uji Sintetis (`AccountRegistryBuilder`)

Seluruh akun dibuat dinamis per `E2E_RUN_ID` dengan pola username/NIP `E2E_{SHORT_TAG}_{CODE}`, domain email sintetis `@e2e.bksda.invalid`, dan sandi acak runtime yang tidak pernah dicatat ke disk (`account-registry.json` ter-redaksi). Akun anchor sistem `e2e_system_owner` (`is_active = false`, `role = super_admin`) dipakai semata-mata sebagai pemilik awal folder organisasi seeded dan tidak digunakan untuk login pengujian.

### A. 41 Akun Baseline

| Kelompok | Kode Akun | Jumlah | Role User (`users.role`) | `access_modules` / `module_roles` | Role Unit (`drive_unit_members`) | Lokasi Penempatan (`location_code`) | Peran Pengujian |
|---|---|---|---|---|---|---|---|
| Super Admin | `SA-01` | 1 | `super_admin` | `['drive','kepegawaian','bmn']` / `drive:admin, kepegawaian:admin` | Global (`-`) | `balai-samarinda` | Super Admin organisasi global |
| Admin Kantor | `ADM-BALAI` | 1 | `pegawai` | `['drive']` / `drive:user` | `manager` di `balai-samarinda` | `balai-samarinda` | Admin Kantor Balai (AS-IS Unit Manager; TO-BE Scoped Admin) |
| Admin Kantor | `ADM-SKW1` | 1 | `pegawai` | `['drive']` / `drive:user` | `manager` di `skw-1-berau` | `skw-1-berau` | Admin Kantor SKW I Berau |
| Admin Kantor | `ADM-SKW2` | 1 | `pegawai` | `['drive']` / `drive:user` | `manager` di `skw-2-tenggarong` | `skw-2-tenggarong` | Admin Kantor SKW II Tenggarong |
| Admin Kantor | `ADM-SKW3` | 1 | `pegawai` | `['drive']` / `drive:user` | `manager` di `skw-3-balikpapan` | `skw-3-balikpapan` | Admin Kantor SKW III Balikpapan |
| Staf Kantor Balai | `USR-BALAI-1` | 1 | `pegawai` | `['drive']` / `drive:user` | `editor` di `balai-samarinda` | `ruang_tu` | Staf Urusan Kepegawaian (dirotasi uji ke 8 ruangan) |
| Staf Kantor Balai | `USR-BALAI-2` | 1 | `pegawai` | `['drive']` / `drive:user` | `editor` di `balai-samarinda` | `ruang_keuangan` | Staf Urusan Keuangan |
| Staf Kantor SKW I | `USR-SKW1-1`, `USR-SKW1-2` | 2 | `pegawai` | `['drive']` / `drive:user` | `editor` di `skw-1-berau` | `skw-1-berau` | Staf kantor non-resor SKW I (intra-kantor & anti-restricted) |
| Staf Kantor SKW II | `USR-SKW2-1`, `USR-SKW2-2` | 2 | `pegawai` | `['drive']` / `drive:user` | `editor` di `skw-2-tenggarong` | `skw-2-tenggarong` | Staf kantor non-resor SKW II |
| Staf Kantor SKW III | `USR-SKW3-1`, `USR-SKW3-2` | 2 | `pegawai` | `['drive']` / `drive:user` | `editor` di `skw-3-balikpapan` | `skw-3-balikpapan` | Staf kantor non-resor SKW III |
| Staf 14 Resor (A/B) | `USR-R01-A/B` s.d. `USR-R14-A/B` | 28 | `pegawai` | `['drive']` / `drive:user` | `editor` di unit SKW induk masing-masing | `resor_01` s.d. `resor_14` (2 staf per resor) | Kolaborasi intra-resor, isolasi antar-resor (SKW sama & beda), delegasi Manager Resor |
| **Subtotal Baseline** | — | **41** | — | — | — | — | 1 + 4 + 2 + 6 + 28 = **41 akun** |

### B. 6 Akun Sementara Lifecycle & Keamanan (`TMP-01` s.d. `TMP-06`)

| Kode Akun | Label | Konfigurasi Awal | Lokasi Awal | Skenario Lifecycle & Keamanan |
|---|---|---|---|---|
| `TMP-01` | `USR-BARU` | `pegawai`, `drive:user`, `editor` SKW I | `resor_01` | Provisioning pegawai baru -> IAM -> penempatan resor -> Drive Saya & Drive Bersama |
| `TMP-02` | `USR-MUTASI` | `pegawai`, `drive:user`, `editor` SKW II | `resor_05` | Mutasi berulang (antar-resor SKW sama, lintas-SKW, resor->kantor, kantor->Balai, rollback) |
| `TMP-03` | `USR-NONAKTIF` | `pegawai`, `drive:user`, `editor` SKW III | `resor_10` | Penonaktifan, pencabutan token & share, arsip personal, handover ke unit tujuan, reaktivasi |
| `TMP-04` | `ADM-PENGGANTI` | `pegawai`, `drive:user`, `editor` Balai | `balai-samarinda` | Promosi menjadi pengganti Admin Kantor, last-admin loss recovery, demosi kembali |
| `TMP-05` | `IAM-NONDRIVE` | `pegawai`, `access_modules=['kepegawaian']`, tanpa `'drive'` | `balai-samarinda` | Penolakan akses Drive tanpa modul `'drive'` + uji kebijakan target Stage 3B |
| `TMP-06` | `USR-SEC-2FA` | `pegawai`, `drive:user`, `editor` Balai | `balai-samarinda` | Pengujian 2FA, login rate-limiter, brute-force, privilege escalation probe, & IDOR |
| **Subtotal Temporary** | — | **6 akun** | — | **Total Akun Pengujian = 41 + 6 = 47 akun** |
