# DESIGN.md — BKSDA Kaltim Design System

**Design language:** Soft Forest Workspace (Web) & Soft Forest Native UI / Soft Forest Rounded Workspace (Mobile)  
**Versi:** 1.0  
**Status:** Baseline desain; penerapan per modul dilakukan hanya setelah instruksi eksplisit.  
**Produk:** Portal Pegawai dan ekosistem modul Balai KSDA Kalimantan Timur — Kementerian Kehutanan Republik Indonesia.

## 1. Tujuan dan aturan penggunaan dokumen

Dokumen ini adalah sumber acuan utama keputusan UI/UX untuk manusia dan AI coding agent. Gunakan bersama source code aktual, aturan proyek, dan pedoman identitas resmi instansi. Dokumen ini bukan perintah untuk langsung merombak seluruh aplikasi.

- Sebelum mengubah kode, baca dokumen ini dan audit implementasi yang relevan.
- Terapkan hanya scope yang diminta pengguna. Jangan otomatis meredesain modul lain atau versi perangkat lain.
- Pertahankan hasil Portal Web yang telah disetujui; lakukan refinement terbatas jika ada masalah nyata.
- Aturan global di bawah berlaku untuk desain baru; contoh layout, ukuran target, dan palet modul adalah baseline rancangan, bukan klaim bahwa semuanya sudah terimplementasi atau teruji.
- Jika ditemukan konflik dengan kebutuhan fungsional, aksesibilitas, pedoman resmi, atau arsitektur existing, jelaskan konflik dan usulkan perubahan terkecil. Jangan diam-diam mengubah standar.
- Jangan mengubah dokumen ini tanpa persetujuan pengguna atas perubahan keputusan desain.

## 2. Filosofi desain

**Satu identitas institusi, satu design system, beberapa aksen modul.** Identitas pemerintah tetap jelas, dengan pengalaman penggunaan setara aplikasi modern yang matang.

Desain harus soft, clean, profesional, tenang, natural, compact, accessible, dan production-ready. Web berorientasi workspace produktif; mobile berorientasi pengalaman native. Keduanya menggunakan fondasi yang sama tanpa harus memakai layout identik.

Soft bukan berarti renggang; clean bukan berarti kosong. Utamakan hierarki informasi, keterbacaan, alignment, proporsi, efisiensi tugas dan konsistensi. Ruang kosong alami setelah konten selesai diperbolehkan; jangan menambahkan widget hanya untuk mengisi ruang.

### Larangan visual

- Glassmorphism, backdrop blur, kartu transparan, neumorphism, gradient dekoratif, neon.
- Ilustrasi hutan, bentuk abstrak, hero pemasaran, ornamen tanpa fungsi.
- Generic bento dashboard, card bertumpuk tanpa alasan, border berwarna pada semua card, shadow berlebihan.
- Badge/pill yang tidak bermakna, warna pastel acak, uppercase berlebihan, ikon dekoratif berlebihan.
- Statistik, progress bar, grafik, data pegawai, status, atau fitur fiktif.
- Spacing berlebihan, teks penting terpotong, font terlalu kecil, scaling/zoom sebagai solusi layout.

## 3. Global design tokens

Gunakan centralized theme/tokens sesuai framework existing. Nama CSS berikut adalah kontrak konseptual; petakan ke token aktual, jangan menduplikasi sistem tema.

```css
:root {
  --color-primary: #214F38;
  --color-primary-hover: #193D2C;
  --color-primary-dark: #183E2C;
  --color-soft-sage: #DCE9DF;
  --color-soft-accent: #E5EEE3;
  --color-background: #F5F7F4;
  --color-surface: #FFFFFF;
  --color-sidebar: #FAFBF9;
  --color-border: #E0E6DE;
  --color-divider: #EDF0EB;
  --color-text-primary: #202923;
  --color-text-secondary: #68756C;
  --color-text-muted: #849087;
  --color-text-inverse: #FFFFFF;
  --color-success: #287A50;
  --color-success-bg: #E8F3EA;
  --color-warning: #A46B19;
  --color-warning-bg: #FCF4E3;
  --color-error: #B83E49;
  --color-error-bg: #FBEEEF;
  --color-info: #315E9A;
  --color-info-bg: #EDF3FB;
  --radius-sm: 8px;
  --radius-md: 10px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-2xl: 20px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --shadow-sm: 0 1px 2px rgba(32, 41, 35, 0.04);
}
```

- Forest green untuk identitas global, aksi Portal dan akun; sage untuk welcome/header; putih solid untuk panel; off-white untuk background.
- Border halus, shadow minimal. Gunakan warna status hanya untuk makna status, bukan identitas modul.
- Token muted dan warning tidak otomatis memenuhi kontras pada semua permukaan. Validasi WCAG AA (4.5:1 teks normal, 3:1 teks besar; 3:1 untuk komponen visual relevan); gunakan varian lebih gelap bila diperlukan, tanpa mengganti identitas palet.
- Pertahankan dark mode dan theme toggle existing. Buat pemetaan semantic token dark mode terpusat; palet dark spesifik belum dikunci. Jangan sekadar invert warna, dan jangan menggunakan warna light-mode secara paksa.

## 4. Module accent system

Palet berikut adalah usulan baseline yang telah dibahas untuk pengembangan lintas modul; Portal adalah baseline visual yang telah disetujui. Penerapan modul lain belum berarti telah disetujui per layar atau telah dikerjakan.

| Modul | Karakter | Primary | Hover | Soft surface |
|---|---|---|---|---|
| Portal | Forest Green | `#214F38` | `#193D2C` | `#DCE9DF` |
| Kepegawaian | Muted Professional Blue | `#3D6599` | `#304F78` | `#E8EEF7` |
| BMN | Natural Emerald | `#36745B` | `#285842` | `#E5EEE7` |
| Persuratan | Muted Teal | `#326F78` | `#285760` | `#E4EEF0` |
| Keuangan | Warm Bronze | `#926B35` | `#73532A` | `#F3ECDF` |
| Persediaan | Earth Olive | `#776747` | `#5F5239` | `#EFECE3` |
| DeReporting | Muted Violet | `#725E91` | `#584771` | `#EEE9F4` |
| CMS Portal | Slate Blue | `#536779` | `#414F5E` | `#E8EDF2` |
| BKSDA Drive | Steel Blue | `#527A89` | `#40616D` | `#E7EFF2` |

Kepegawaian: heading khusus `#263D59`, accent tambahan `#DFE8F4`.

Arsitektur tema terdiri dari tiga lapisan: global foundation, module accent, semantic status. Gunakan token `--module-primary`, `--module-hover`, `--module-soft`, dan varian heading/focus jika diperlukan, terisolasi pada scope modul. Jangan mengganti `--color-primary` global secara tidak sengaja ketika berpindah modul.

| Tetap global | Boleh mengikuti aksen modul |
|---|---|
| Background, surface, sidebar, border, divider | Ikon identitas modul, menu/tab aktif |
| Tipografi, ukuran, spacing, radius, elevation | Primary action lokal, link, focus ring |
| Branding resmi dan identitas akun | Header kontekstual, grafik non-semantic |
| Success, warning, error, info | Indikator navigasi lokal |

Jangan membedakan status hanya dengan warna. Grafik kategori gunakan label dan legenda; grafik kondisi aset mempertahankan semantic green/warning/red. Warna berbeda tidak berarti layout dan komponen berbeda total.

## 5. Tipografi global

Font utama: **Plus Jakarta Sans**, fallback sans-serif sesuai proyek. Gunakan satu font pada web dan mobile. `font-sans` harus menunjuk font utama yang benar. Gunakan regular 400, medium 500, semibold 600; bold 700 hanya bila perlu.

| Elemen | Web | Mobile |
|---|---|---|
| Welcome heading | 26–32px / 600 | 22–24px / 600 |
| Page title | 24–28px / 600 | 24px / 600 |
| Section title | 16–18px / 600 | 16px / 600 |
| Card title | 14–16px / 500–600 | 14–16px / 500–600 |
| Body | 14px / 400 | 14px / 400 |
| Supporting text | 12–13px | 12–13px |
| Metric | 20–26px / 600 | 24–26px / 600 |
| Button | 13–14px / 500 | 13–14px / 500 |
| Navigation | 13–14px | 11–12px bottom label |

Gunakan sentence case. Nama lengkap dan jabatan boleh wrap alami. Jangan mengecilkan font atau menghapus gelar untuk memaksakan satu baris. Identitas utama dan nomor dokumen penting tidak boleh terpotong tanpa akses jelas ke nilai lengkap.

**Monospace hanya untuk konten teknis:** source code, JSON, terminal, log, debugging. NIP, username, email, nomor ST/SPPD/DIPA, kode barang, NUP, telepon, tanggal, nilai keuangan, statistik dan identifier administratif menggunakan Plus Jakarta Sans. Gunakan `font-variant-numeric: tabular-nums` / `tabular-nums` pada angka dan identifier yang relevan jika font mendukungnya. Jangan mengubah nilai asli atau mengonversi identifier menjadi angka yang menghilangkan nol awal.

## 6. Komponen bersama

| Komponen | Web | Mobile |
|---|---|---|
| Page padding | 20–24px | 16px |
| Section gap | 20–24px | 20–24px |
| Card gap | 12–16px | 12px |
| Card padding | 12–24px sesuai fungsi | 12–16px |
| Card radius | 12–16px | 16–18px |
| Button/input radius | 10px | 12px |
| Icon container radius | 10–12px | 10–14px |
| Button height | 36–44px sesuai konteks | target sentuh ≥44px |
| Sidebar row | 40–44px | — |

- Gunakan Lucide atau icon family existing yang kompatibel, konsisten, umumnya 18–20px; stroke sekitar 1.75–2px. Jangan tambah dependency tanpa kebutuhan.
- Primary action solid; secondary action putih/netral dengan border halus jika perlu. Destructive action menggunakan semantic error dan konfirmasi yang sesuai; letakkan hapus yang jarang dipakai di overflow menu bila tetap mudah ditemukan dan sesuai flow existing.
- Card berdasarkan isi, bukan fixed height yang menyebabkan clipping. Gunakan grouped lists/divider untuk menu, kontak, pengaturan, referensi dan data sejenis.
- Table: header jelas, baris compact, alignment angka konsisten, status terbaca, aksi tidak berlebihan. Pada viewport sempit, tabel boleh memiliki horizontal scroll lokal jika memang diperlukan; bukan overflow seluruh halaman.
- Form/dialog: label jelas, validation existing, focus management, keyboard access, error message dekat field. Pertahankan loading, empty, error, disabled, success state.
- Badge hanya untuk status atau count bermakna. Progress bar hanya untuk ukuran kuantitatif yang valid, bukan label format dokumen.

## 7. Branding dan header

Gunakan **Subtle Institutional Branding (alternatif B)**. Gunakan aset logo asli existing; jangan menggambar ulang, recolor, atau mengambil logo acak dari internet. Ikuti pedoman resmi jika tersedia. Warna UI tidak harus identik dengan warna logo.

- Login/splash: logo resmi dan nama instansi jelas; ukuran sekitar 64–80px sebagai target visual, tunduk pedoman resmi.
- Portal Web: header putih solid, border bawah halus, logo kementerian 32–40px, nama BKSDA Kaltim dan label Portal Pegawai · Kementerian Kehutanan. Jika logo BKSDA wajib atau sudah menjadi branding yang disetujui, pertahankan dua logo dalam satu cluster ringkas, seperti hasil Portal Web terakhir.
- Beranda Portal Mobile (**Soft Forest Rounded Workspace**): menerapkan **Personal First Header** pada background solid soft sage (`#DCE9DF`); menampilkan tanggal dinamis, theme toggle, dan notifikasi pada baris atas lalu sapaan, nama pegawai/pengguna, jabatan/role, serta pangkat/golongan (bila tersedia) — tanpa logo instansi, tanpa tulisan nama instansi/Portal Pegawai, dan tanpa card pembungkus.
- Profil Saya (Portal Mobile): menerapkan **Horizontal Compact Profile (Alternatif A)** pada **Unified Rounded Workspace**, memadukan header solid soft sage (`#DCE9DF` / dark `#182920`), identitas horizontal tanpa card pembungkus maupun logo di header, `28px` Rounded Top Body, ringkasan 2-kolom pegawai, `Informasi kontak` / `Informasi akun`, kelompok terpisah `Data kepegawaian` dan `Pengaturan akun`, role-aware Super Admin, tombol `Keluar Akun`, serta dua logo resmi instansi bersama copyright dinamis di bagian bawah halaman.
- Central Floating Action Button (`+`) Portal Mobile: menerapkan **Soft Forest Action Sheet — Two Vertical Action Cards** (tombol FAB solid forest green `#214F38` berikon `+` putih sebagai akses `Buat Pengajuan Baru`).
- Halaman tugas/layanan (Surat Tugas Saya, Layanan Terpadu ASN, Aset Saya, Pinjaman BMN Aktif, Riwayat Pengajuan Cuti) pada Portal Mobile: menggunakan **Compact Contextual Header** pada background solid soft sage (`#DCE9DF` light / `#182920` dark) dipadukan dengan Rounded Top Body `28px`, tanpa logo instansi, tanpa breadcrumb dekoratif, tanpa label Portal Pegawai, dan tanpa kartu pembungkus judul. Profil Saya tetap terisolasi pada Minimal Functional Header netral hingga fase refinement berikutnya.
- Modul: gunakan nama dan ikon modul, label BKSDA Kaltim, module switcher dan theme toggle existing. Tidak wajib mengulang logo pada setiap halaman modul. Untuk landing mobile modul Kepegawaian, contoh terakhir menggunakan logo kecil; keputusan penerapan dapat mengikuti konsistensi shell dan kebutuhan branding, tanpa banner besar.
- Header web mempertahankan avatar, identitas akun, notifikasi/unread count dan menu akun existing. Header modul tidak perlu menjadi card putih besar terpisah jika dapat terintegrasi dengan workspace.

## 8. Web — Soft Forest Workspace

### Application shell

Terdapat dua varian Desktop Application Shell resmi dalam ekosistem BKSDA Kaltim:

1. **Portal Shell (`Centered Workspace`)**: Khusus Portal Web (`/portal`), mempertahankan centered content container (`max-width: 1720px`, baseline ~1600px), compact account summary dan tombol Profil Saya di sidebar, main workspace, panel referensi kanan opsional, serta global header dan footer hak cipta institusi.
2. **Operational Module Shell (`Full-width & Full-height Workspace`)**: Wajib untuk seluruh modul operasional selain Portal (Kepegawaian, BMN, Persuratan, Keuangan, Persediaan, DeReporting, CMS Portal, BKSDA Drive, dan modul mendatang). Menggunakan layout edge-to-edge selebar dan setinggi viewport (`width: 100%; max-width: none; min-height: 100dvh; margin-inline: 0`), sidebar menempel langsung di sisi kiri viewport tanpa outer margin, main workspace memanfaatkan seluruh sisa lebar dan tinggi layar tanpa footer institusi maupun reserved footer spacing, bagian atas sidebar menampilkan **identitas modul aktif** (bukan account summary pegawai), sementara **Module Switcher**, identitas akun, dan akses **Profil Saya** berada di global header.

| Area | Portal Shell | Operational Module Shell |
|---|---|---|
| Header | 64px, solid putih, konten centered max-width Portal | 64px, solid putih, full-width edge-to-edge (Module Switcher & Account Dropdown) |
| Sidebar desktop besar (≥1536px) | 288px | 288px (menempel kiri viewport) |
| Sidebar desktop standar (1400–1535px) | 280px | 280px (menempel kiri viewport) |
| Sidebar laptop (768–1399px) | 240–256px | 240–256px (menempel kiri viewport) |
| Identitas atas sidebar | Compact account summary + Profil Saya | Identitas modul aktif (ikon, nama modul, subjudul ringkas, collapse control) |
| Panel kanan | 280–292px (kontekstual Portal) | Tidak digunakan default; workspace operasional penuh |
| Workspace | Fluid dalam container Portal (~1600–1720px max) | Full remaining width & height (`min-width: 0; max-width: none`) |
| Footer institusi | Dipertahankan (`© Tahun Balai KSDA Kaltim`) | Tidak ada (identitas institusi cukup di global header) |
| Padding / Column gap | 20–24px | 20–24px |

Jangan mengorbankan grid desktop empat kolom hanya demi sidebar lebih lebar. Gunakan ruang aktual kontainer; jika sempit, panel kanan Portal dapat turun ke bawah sebelum memaksakan card sempit. Sidebar tablet menggunakan responsive drawer sesuai arsitektur existing. Untuk form atau tampilan detail yang membutuhkan keterbacaan optimal di modul operasional, `max-width` lokal diperbolehkan pada komponen terkait tanpa menyempitkan shell.

### Sidebar dan akun

Compact account summary soft accent: avatar 40–44px, nama lengkap 14px semibold, jabatan 12–13px, status akun, tombol Profil Saya. Padding 12–16px, gap 10–12px. Horizontal identity layout dengan `min-width:0` pada text wrapper, `flex-shrink:0` pada avatar; nama dan jabatan wrap alami tanpa ellipsis/line-clamp. Untuk nama sangat panjang card bertambah tinggi secara natural.

Menu Portal existing: Dashboard Utama, Pinjaman Aktif, Aset Saya, Surat Tugas & Laporan, Pengajuan Cuti, Visum SPD, Kalkulator Dinas. Pertahankan dynamic counter, active state soft sage, Buat Laporan beserta submenu. Sidebar harus mudah dijangkau saat scroll; jangan menempatkan Buat Laporan di akhir dokumen yang jauh dari viewport.

Klik akun atau Profil Saya membuka halaman profil pada workspace yang sama; akun header juga menuju profil yang sama. Jangan membuka tab baru. Informasi lengkap dan edit profil tidak perlu memenuhi sidebar secara permanen.

### Dashboard Portal Pegawai

- Heading Dashboard dan tanggal dinamis dalam satu baris jika cukup ruang.
- Conditional email verification/Gmail alert compact (target 64–80px), pertahankan semua aksi existing.
- Welcome sage solid, target 140–160px jika konten memungkinkan, sapaan/nama, deskripsi, Kalkulator Dinas dan Buat Visum SPD.
- Empat summary: Pangkat/Golongan, Sisa cuti, Surat tugas, Aset saya; satu baris desktop jika cukup ruang.
- Module launcher menggunakan daftar aktual yang terotorisasi. Contoh screenshot pegawai terakhir memiliki 4 modul, tetapi jangan hardcode jumlah maupun daftar.
- Panel kanan: Referensi Kedinasan (DIPA dan BMN dalam grouped white surface), Panduan Laporan ST soft accent, Pusat Bantuan Subbag TU white surface. Pertahankan konten, kontak dan ketentuan existing.

### Dashboard Super Admin

Shell sama, tetapi ringkasan sesuai role dan ketersediaan data. Tingkat akses, jumlah modul terotorisasi, surat tugas dan aset jika relevan. Jangan memprioritaskan pangkat/saldo cuti yang tidak berlaku atau menambah analitik fiktif. Delapan modul pada screenshot admin adalah contoh kondisi data, bukan permission hardcode.

### Desktop grid dan density

Gunakan container width aktual (container queries atau pendekatan setara), bukan viewport breakpoint saja. Target:

| Lebar workspace | Summary | Module launcher |
|---|---|---|
| ≥760px | 4 kolom | 4 kolom |
| 570–759px | 2 kolom | 3 kolom |
| 400–569px | 2 kolom | 2 kolom |
| <400px | 1–2 sesuai keterbacaan | 1–2 sesuai keterbacaan |

Threshold adalah titik awal; validasi terhadap label panjang, padding, panel dan lebar aktual. Summary card target 96–112px, module card 90–110px; ukuran mengikuti isi. Admin 8 modul menjadi 4×2, pegawai 4 modul menjadi 4×1 pada desktop memadai. Jangan meniru preview chat dua kolom sebagai layout desktop.

### Profil Saya (web)

Workspace tersendiri dengan header/sidebar tetap. Identity section sage: foto/avatar, nama, NIP/username, jabatan/role, status, ubah foto, logo dan identitas organisasi. Informasi akun grouped white surface (nama, NIP/username, jabatan, unit kerja, email, telepon/WhatsApp dan field existing), edit profil. Keamanan akun: kata sandi, verifikasi email, Gmail, perbarui data dan logout sesuai fungsi yang tersedia. Gunakan grid informasi yang terbaca; jangan membentangkan konten secara tidak perlu atau menambah fitur fiktif.

## 9. Viewport dan scroll management

- Dashboard pendek tidak boleh memiliki vertical scroll tambahan hanya karena layout shell; halaman panjang harus tetap dapat di-scroll.
- Header tidak menutupi heading, alert atau profil sidebar; footer di bawah viewport jika konten pendek, tidak menutupi konten panjang.
- Audit `html`, `body`, root, wrapper, `min-height:100vh`, `h-screen`, `min-h-screen`, padding, margin, box sizing, sticky offset, flex/grid min-height dan nested scroll.
- Hindari tinggi 100vh pada body area lalu menambahkan header/footer lagi.
- Pilih satu strategi scroll utama sesuai arsitektur. Contoh document-flow shell (bukan patch universal):

```css
.portal-shell {
  min-height: 100dvh;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}
.portal-body { min-width: 0; min-height: 0; }
.portal-sidebar { align-self: start; }
```

Jika sticky sidebar digunakan, ukur tinggi header aktual dan ruang footer, tentukan offset dan max-height yang benar. Bila konten sidebar lebih tinggi, scroll lokal terkontrol. Jika app shell fixed-height dipilih, workspace harus memiliki overflow-y auto dan min-height:0; jangan membuat dua scroll utama bersaing. Jangan sembunyikan scrollbar/overflow untuk menutupi bug. Atur route scroll restoration supaya halaman baru tidak mulai tertutup header; back navigation dapat memulihkan posisi jika sesuai flow.

Ukur `clientHeight`, `scrollHeight`, bounding rect dan computed style sebelum menyimpulkan root cause. Target konten utama terlihat pada 1920×1080 dan 1440×900 di zoom 100% bila konten aktual memungkinkan. Pada layar kecil, scroll alami lebih baik daripada clipping, font terlalu kecil atau konten tersembunyi.

## 10. Mobile — Soft Forest Native UI & Soft Forest Rounded Workspace

Header solid soft surface, tanpa gradient/blur, tanpa glassmorphism, dan tanpa blok gelap besar yang ditimpa rounded container. Gunakan header berdasarkan konteks:

| Halaman | Header |
|---|---|
| Beranda Portal Mobile | **Personal First Header**: solid soft sage (`#DCE9DF` / dark `#182920`), tanggal dinamis, theme toggle, notifikasi; sapaan, nama, jabatan/role, pangkat/golongan (tanpa logo/branding instansi & tanpa NIP) |
| Surat Tugas Saya | **Compact Contextual Header**: solid soft sage (`#DCE9DF` / dark `#182920`), judul langsung `22–24px/600` + deskripsi singkat, theme toggle & notifikasi (tanpa logo/branding instansi & tanpa breadcrumb) |
| Layanan ASN & sub-layanan (Aset Saya, Pinjaman Aktif, Cuti) | **Compact Contextual Header**: solid soft sage (`#DCE9DF` / dark `#182920`), tombol kembali kontekstual pada sub-layanan, judul langsung + deskripsi singkat, theme toggle & notifikasi (tanpa logo/branding instansi) |
| Profil Saya | **Horizontal Compact Profile**: solid soft sage (`#DCE9DF` / dark `#182920`), judul `Profil Saya` `22–24px/600` + theme toggle & notifikasi, identitas horizontal (avatar/foto `62–72px` + `Ubah foto` di kiri, identitas pegawai/akun di kanan); logo resmi instansi & copyright di bagian bawah body |
| Modul operasional | Nama modul, switcher, theme toggle, judul halaman, aksi/search/filter yang relevan (tidak otomatis mewarisi tata letak khusus Portal Mobile) |

Bottom navigation Portal: Beranda, Tugas, central quick action (`+` dengan standar **Soft Forest Action Sheet — Two Vertical Action Cards**), Layanan, Profil dalam **floating solid white capsule** (`#FFFFFF`, border `#E0E6DE`, radius penuh `9999px`, inset horizontal `~14px`, pill aktif soft sage `#DCE9DF`). Kepegawaian: Beranda, Pegawai, central quick action, Tugas, Cuti. BMN: Beranda, Aset, central quick action, Pinjaman, Lainnya. Pertahankan route/aksi existing, touch target minimal `44px`, safe-area inset bottom, dan padding konten bawah dinamis agar konten terakhir tidak tertutup navigation.

Summary dan label grid harus mendukung natural text wrapping pada `320px–430px` tanpa memotong nama, jabatan, status, maupun nomor surat. Scroll mobile normal dan diharapkan; tidak perlu memaksa seluruh dashboard masuk satu layar.

### Portal mobile — Soft Forest Rounded Workspace (standar final)

Ketentuan berikut berlaku khusus untuk halaman Portal Mobile (`Beranda`, `Surat Tugas Saya`, `Layanan Terpadu ASN`, `Aset Saya`, `Pinjaman BMN Aktif`, `Riwayat Pengajuan Cuti`, `Profil Saya`, central quick action `+`, serta penyelarasan visual modal/form pendukung Portal), **tanpa** diterapkan secara otomatis pada modul operasional lain:

1. **Soft Forest Rounded Workspace & Unified Rounded Top Body (`28px`):** Header solid soft sage penuh (`#DCE9DF` light / `#182920` dark, `borderRadius: 0`) disusul workspace full-width (`background #F5F7F4` light / `#0F1512` dark, `border-radius: 28px 28px 0 0`, padding horizontal `16px`, tanpa outer margin, shadow transisi, maupun border dekoratif) pada seluruh halaman Portal Mobile dalam scope (**Beranda**, **Surat Tugas Saya**, **Layanan Terpadu ASN**, **Aset Saya**, **Pinjaman BMN Aktif**, **Riwayat Pengajuan Cuti**).
2. **Personal First Header (Beranda):** Tanggal dinamis, theme toggle, dan tombol notifikasi (+ unread dot aktual) di atas sapaan, nama pengguna, jabatan/role aktual, serta pangkat/golongan bila tersedia — tanpa logo, tanpa label instansi/Portal Pegawai, tanpa NIP/username, dan tanpa card pembungkus identitas.
3. **Compact Contextual Header (Halaman Operasional Portal):** Langsung menampilkan judul (`22–24px/600`), deskripsi singkat (`13–14px`), tombol kembali (pada halaman turunan Aset/Pinjaman/Cuti), theme toggle, dan notifikasi pada background solid soft sage dengan komposisi responsif agar judul panjang tidak terjepit di viewport `320px–430px`.
4. **Ringkasan Saya (`Grouped Three-Column Metrics` pada Beranda Pegawai):** Satu grouped white card (`#FFFFFF`, border `#E0E6DE`, radius `16px`) berisi tiga kolom (`Sisa cuti`, `Surat tugas`, `Aset saya`) berpemisah vertical divider halus (`#EDF0EB`) dan fallback vertikal pada layar sangat sempit (`<300px`). Untuk Super Admin tanpa profil/data pegawai relevan, section ini tidak ditampilkan dengan statistik kosong/fiktif.
5. **Open Module Shortcut Grid (Beranda Pegawai):** Grid terbuka empat kolom (`4×1` / `4×2` pada viewport memadai; adaptif `<340px`/`<300px`) tanpa pembungkus card maupun border/shadow per item, menggunakan container ikon `~52px` (`radius 14px`) dengan module accent colors Section 4 berdasarkan otorisasi modul aktual.
6. **Two-Column Module Tiles (Beranda Super Admin):** Akun Super Admin memprioritaskan grid tile modul dua kolom (`4×2` untuk 8 modul) berlatar soft module accent surface (`PORTAL_MODULE_ACCENTS`), ikon modul di kiri atas, ikon `arrow-up-right` di kanan atas, nama modul (`14px/600`), dan deskripsi singkat fungsi aktual (`12px`), tanpa gradient maupun shadow berlebih.
7. **No Layanan Cepat Section on Mobile Home:** Section `Layanan Cepat` (`Kalkulator Dinas` & `Buat Visum SPD`) ditiadakan dari Beranda Mobile untuk mencegah duplikasi; `Kalkulator Dinas (SBM)` tetap berada di **Layanan Terpadu ASN** dan alur SPT/Visum/Cuti tetap melalui navigasi atau central quick action (`+`).
8. **Adaptive Activity Section & Grouped Empty State (Beranda Pegawai):** Membedakan `loading`, `error`, `loaded-empty`, dan `loaded-data`. Ketika **keduanya** (tugas dinas berjalan & pinjaman aktif) kosong setelah data termuat, tampilkan **Grouped Empty State** di bawah heading `Aktivitas saya`: satu white card berisi dua row compact berpemisah divider (`Tugas dinas berjalan / Tidak ada penugasan aktif` ikon soft sage + `Pinjaman BMN aktif / Tidak ada pinjaman berjalan` ikon soft blue) masing-masing dengan chevron navigasi. Bila salah satu atau keduanya berisi data, masing-masing section menampilkan functional card lengkap atau compact empty row adaptif. Keterlambatan pinjaman menandai lokal `#FBEEEF` / `#B83E49`, bukan seluruh card merah.
9. **Surat Tugas Saya:** Segmented control berlatar soft sage (`#DCE9DF`) dengan tab aktif solid Forest Green (`#214F38`, teks putih) dan adaptive horizontal scroll pada `<370px`. Document card putih solid ber-border netral (`#E0E6DE`, tanpa border hijau untuk status berjalan maupun strip atas) menata status pill & ikon dokumen di atas judul penugasan yang menonjol, nomor surat pada baris tersendiri (`tabular-nums`), tanggal/lokasi/sumber dana yang wrap alami, divider halus, dan footer `Lihat Surat ›`. Filter tanpa data menampilkan compact functional empty state sesuai kategori filter.
10. **Layanan Terpadu ASN:** Mengelompokkan layanan ke dalam **grouped functional lists** putih ber-divider di bawah direct heading (`Aset & inventaris`: `Aset Saya`, `Pinjaman BMN Aktif`; `Administrasi kedinasan`: `Riwayat Pengajuan Cuti`, `Kalkulator Dinas (SBM)`) tanpa badge navigasi berulang, serta mempertahankan panel bantuan TU (`#DCE9DF` + kontak aktual `tu.bksdakaltim@ksdae.go.id`) dan modal `Kalkulator Dinas` existing.
11. **Aset Saya & Pinjaman BMN Aktif (`Adaptive Asset Grid & List View`):** Segmented tab solid soft sage dengan tab aktif `#214F38` teks putih, input pencarian (`minHeight 46px`, `radius 10px`), filter chip kategori kompak, serta view switcher (`#214F38` aktif) dengan **List View** horizontal penuh sebagai default Mobile (Grid View dua kolom tetap tersedia dan tidak memaksa 1 aset melebar penuh layar). Pinjaman terlambat menampilkan status & kotak peringatan `#FBEEEF` / `#B83E49`; empty state membedakan kondisi tanpa aset, pencarian kosong, filter kategori kosong, tidak ada pinjaman aktif, loading, dan error.
12. **Riwayat Pengajuan Cuti (`Highlighted Quota Panel` & `Functional History Cards`):** Panel kuota berlatar soft accent (`#E5EEE3` light / `#1B2E24` dark, `radius 16px`), nilai sisa kuota `25px/600` Forest Green, catatan hari dalam proses bila >0, tombol `+ Ajukan Cuti` (`#214F38`), progress bar kuantitatif valid (rasio sisa terhadap total hak termasuk carry-over tanpa menghitung pengajuan pending sebagai terpakai, disembunyikan jika pembanding tidak valid), dan strip 3 kolom (`Hak tahun N`, `Sisa N-1`, `Terpakai`). History cards putih memakai semantic status badge (`Disetujui` hijau sukses `#287A50`, `Pengajuan` warning, `Verifikasi Atasan` info, `Ditolak` merah error), soft neutral date surface, catatan persetujuan soft success saat disetujui, serta aksi existing yang wrap rapi. Formulir Pengajuan Cuti diselaraskan secara visual (`Plus Jakarta Sans` & Soft Forest tokens) tanpa mengubah logika maupun aturan validasi.
13. **Central Floating Action Button (`+`) — Soft Forest Action Sheet — Two Vertical Action Cards (standar final):**
    - **FAB Tengah:** Circular button solid Forest Green (`#214F38`), ikon `+` putih, berada di tengah floating capsule bottom navigation dengan minimum touch target `>=44px`, focus indicator accessible, tanpa label tambahan, gradient, glow, glassmorphism, atau shadow berlebihan.
    - **Bottom Sheet Surface:** Full-width dalam mobile viewport (`max-width: 640px`, tanpa horizontal margin), latar putih solid (`#FFFFFF` light / `#16201B` dark), `border-radius: 28px 28px 0 0`, horizontal padding `16px`, safe-area bottom padding, dan height adaptif mengikuti isi (internal scroll hanya jika konten melebihi `max-height`). Saat terbuka, sheet & backdrop menutup dan memblokir interaksi ke floating bottom navigation.
    - **Direct Sheet Header:** Compact drag handle terpusat (`36×4px`, radius penuh, mendukung gesture swipe down), judul `Buat Pengajuan Baru` (`20–22px/600`, `#202923`, Plus Jakarta Sans) & subjudul `Pilih jenis pengajuan kedinasan.` (`12–13px`, `#68756C`) di kiri, serta satu-satunya tombol penutupan `X` berbentuk lingkaran (`40–44px`, target `>=44px`, latar `#F5F7F4`, accessible label `Tutup menu pengajuan`) di kanan. **Tidak ada** tombol `Tutup Menu` di bagian bawah sheet maupun divider/spacer sisa.
    - **Two Vertical Action Cards:** Disusun vertikal (`gap 12px`, tanpa grid dua kolom, carousel, kategori tambahan, maupun aksi lain):
      - Card 1 (**Buat Surat Tugas (SPT) Baru**): soft forest surface (`#E5EEE3` / dark `#1B2E24`), radius `16px`, tanpa border/shadow, container ikon `48×48px` (`radius 12px`, `#214F38`, ikon putih), judul `#183E2C` (`14–15px/600`), deskripsi `Pengajuan penugasan dinas, rute, jadwal, dan pembebanan anggaran DIPA.`, chevron `#214F38`.
      - Card 2 (**Pengajuan Cuti Online**): soft warm gold surface (`#F3ECDF` / dark `#2E2518`), radius `16px`, tanpa border/shadow, container ikon `48×48px` (`radius 12px`, `#926B35`, ikon putih), judul `#73532A` (`14–15px/600`), deskripsi `Cuti tahunan, sakit, melahirkan, atau alasan penting.`, chevron `#926B35`.
    - **Dedicated Leave Quota Row:** Dipisahkan dari deskripsi card melalui divider halus horizontal; kiri ikon kalender kecil + label `Sisa kuota cuti` (`12px`), kanan nilai saldo aktual (`14px/600`, `#73532A`, `tabular-nums`) tanpa progress bar maupun badge besar, membedakan kondisi *loading*, *data tersedia*, *saldo nol* (tetap memperbolehkan akses jenis cuti lain), *data tidak tersedia*, dan *gagal memuat*.
    - **Backdrop, Animasi & Aksesibilitas:** Backdrop netral gelap (~30–40% light / ~56% dark) **tanpa** backdrop blur/glassmorphism dan mengunci background scroll tanpa mereset posisi scroll; animasi slide-up + fade-in `~200–250ms` & slide-down + fade-out `~180–220ms` menghormati `prefers-reduced-motion`; dapat ditutup lewat `X`, tap backdrop, swipe down pada area handle/header, `Escape`, dan device Back dengan pemulihan fokus ke FAB; permission-aware rendering (Pegawai tampilkan aksi terotorisasi; Super Admin non-pegawai hanya menampilkan card `Buat Surat Tugas (SPT) Baru` tanpa card/kuota cuti fiktif; fallback informasional bila 0 aksi; double-tap & double-overlay lock).

## 11. Pedoman modul prioritas (rancangan, belum instruksi implementasi)

### Kepegawaian

Muted blue. Desktop: komposisi personil (PNS/PPPK/MMP), ringkasan surat tugas/cuti/surat masuk/keaktifan, sebaran satker dan aktivitas aktual sesuai fungsi existing. Mobile: header soft blue, Daftar Pegawai, Buat Surat Tugas, refresh; empat summary Total personil, Surat tugas aktif, Review cuti, Keaktifan; aktivitas terkini dan sebaran personil. Empty state compact; nama wilayah wrap, grafik proporsional, filter satker tetap berfungsi. Jangan menyamakan definisi statistik web dan mobile tanpa memeriksa business logic.

### BMN

Natural emerald. Desktop: total aset, nilai perolehan, sedang dipinjam, rusak berat, kondisi aset, peringatan peminjaman, distribusi jenis, lokasi, aktivitas dan akses cepat existing. Gunakan tinggi panel berdasarkan konten; panel peringatan yang pendek tidak harus dipaksa setinggi panel distribusi panjang. Gunakan semantic status untuk kondisi aset dan overdue.

Mobile peminjaman: Compact Functional Header, nama modul + BKSDA Kaltim, Peminjaman BMN, total aktual, aksi Pinjam, search dan refresh, filter Semua/Dipinjam/Terlambat/Dikembalikan. Card aset menampilkan kode/NUP/model/lokasi/peminjam/tanggal/keperluan/status sesuai data. Aksi hapus dapat dipindahkan ke overflow menu dengan permission dan konfirmasi existing tetap utuh.

### Persuratan

Muted teal. Desktop: ringkasan existing, shortcut, tabel surat masuk/keluar terbaru. Lima shortcut bisa lima kolom bila cukup lebar, atau grid adaptif yang tidak meninggalkan card yatim tanpa alasan. Jangan gunakan progress bar untuk `2-Up Letter` (format cetak); indikator 100% harus memiliki dasar perhitungan yang jelas. Pertahankan semua fitur tata naskah, agenda, disposisi, laporan dan template.

### Modul lain

Keuangan, Persediaan, DeReporting, CMS Portal, BKSDA Drive menggunakan foundation dan accent yang telah diusulkan. Audit kebutuhan aktual sebelum membuat layout. Jangan mengarang dashboard atau fitur berdasarkan nama modul.

## 12. Aksesibilitas dan interaksi

- WCAG AA sebagai target; verifikasi kontras actual state pada light/dark, termasuk hover, focus, disabled dan semantic text.
- Keyboard navigation, focus visible, accessible name untuk icon-only buttons, label input dan tooltip sesuai kebutuhan.
- Status tidak hanya warna; gunakan teks atau ikon bermakna.
- Gunakan wrapping untuk nama, gelar, jabatan, unit kerja dan nomor dokumen panjang; pertahankan data lengkap.
- Transisi 120–180ms bila bermanfaat; hormati prefers-reduced-motion.
- Pertahankan native scrolling, safe area, zoom browser dan pembesaran teks. Hindari layout shift dan overlay yang menutup konten.

## 13. Batas implementasi untuk AI coding agent

Wajib pertahankan backend, database schema, API contract, auth/authz, permission, role, route, business logic, data binding, perhitungan, validasi, notifikasi, Gmail, verifikasi email, profil, upload foto, password, logout, module switcher, theme toggle, menu/submenu, laporan dan seluruh aksi existing.

Jangan hardcode nama, NIP, nomor surat, statistik, daftar modul, status atau tanggal dari screenshot. Jangan mengganti role-based authorization dengan filter UI semata. Jangan menambah dependency/framework baru tanpa alasan. Jangan rewrite proyek untuk perubahan visual. Jangan mengubah definisi statistik atau isi ketentuan kedinasan demi layout. Jika fitur baru diperlukan untuk memenuhi rancangan, laporkan sebagai proposal terpisah, bukan implementasi diam-diam.

Urutan kerja setiap tugas: audit source aktual → identifikasi scope dan risiko shared components → gunakan token existing → implementasi perubahan terkecil yang reusable → verifikasi visual dan fungsi → laporkan hasil. Jangan menjalankan redesign seluruh ekosistem hanya karena dokumen ini tersedia.

## 14. Pengujian dan acceptance criteria

Web pada zoom 100%: 1920×1080, 1440×900, 1366×768, 1280×800, 1024×768, 768px. Mobile: 320, 360, 375, 390, 414, 430px. Uji viewport aktual dan kondisi nama panjang, data banyak, data kosong, alert aktif/nonaktif, role Pegawai/Super Admin, light/dark, keyboard, navigasi, scroll dan permission.

Checklist penerimaan per perubahan:

- [ ] Token global dan aksen modul tepat, tidak bocor ke modul lain.
- [ ] Logo resmi dan branding proporsional.
- [ ] Plus Jakarta Sans konsisten; monospace hanya teknis.
- [ ] Tidak ada glassmorphism, gradient dekoratif, card/badge yang tidak diperlukan.
- [ ] Nama/jabatan dan konten penting terbaca; tidak ada clipping/overflow halaman.
- [ ] Grid desktop compact sesuai lebar aktual; modul utama mudah dijangkau.
- [ ] Sidebar, Profil Saya dan Buat Laporan dapat diakses.
- [ ] Dashboard pendek tidak memiliki scroll semu; halaman panjang tetap dapat diakses.
- [ ] Header/footer/navbar tidak menutupi konten.
- [ ] Aksesibilitas, responsive, light/dark dan seluruh fungsi existing tetap bekerja.
- [ ] Build, lint dan test relevan dijalankan jika tersedia; hasil aktual dilaporkan.

Gunakan screenshot browser/Playwright jika tersedia, bandingkan sebelum dan sesudah. Untuk bug layout laporkan root cause terukur, bukan dugaan saja. Jangan mengklaim test berhasil jika belum dijalankan. Laporkan file yang berubah, komponen/token, hasil testing, dan keterbatasan tersisa.

## Direct Page Header & Functional Card Policy

Seluruh halaman Portal dan modul operasional (Web maupun Mobile) wajib menggunakan **Direct Page Header** yang terintegrasi langsung dengan main workspace atau contextual header — tidak dibungkus dalam card dekoratif.

- **Global & Functional Card Policy:** Jangan membungkus page header dalam white card wrapper, border, shadow, rounded container yang tidak diperlukan, ikon dekoratif besar di samping judul, breadcrumb dekoratif (`Portal / Kepegawaian`, `Kepegawaian / Dashboard`, dsb.), atau label kategori/eyebrow yang mengulang identitas modul. Card **hanya** digunakan apabila memiliki fungsi pengelompokan informasi atau interaksi yang jelas (summary metrics, data tables, charts, filter toolbar, activity lists, information panels, grouped forms, detail information, functional alerts, dan personal welcome section pada Portal); jangan membuat card hanya untuk membungkus page title, description, section title, atau action buttons, dan hindari card nesting yang tidak perlu.
- **Desktop Page Header:** Tata letak horizontal dengan page title (`24px–28px`, `font-weight: 600`) + deskripsi singkat di bawahnya (`13px–14px`, jarak `4px–6px`) di sisi kiri, serta tombol aksi (tinggi `40px–44px`, rata kanan, responsive wrap bila ruang menyempit) di sisi kanan; background mengikuti global workspace, `border: none`, `shadow: none`, serta section spacing `20px–24px`.
- **Mobile Page Header (Soft Forest Native UI):** Judul halaman dan deskripsi singkat terintegrasi langsung pada solid soft module header atau workspace tanpa card tambahan hanya untuk membungkus judul; action buttons dapat ditempatkan di samping judul atau di bawah judul menyesuaikan ruang (`min-h-[44px]` touch target), dan pertahankan solid soft module surface bila menjadi bagian mobile header.
- **Halaman detail / buat / edit:** Boleh mempertahankan tombol `Kembali` menuju halaman daftar/induk bersama header actions yang relevan, tetap tanpa breadcrumb dekoratif berulang maupun duplikasi identitas modul.
- **Standar permanen ekosistem BKSDA Kaltim:** Aturan Direct Page Header & Functional Card Policy wajib diikuti pada seluruh modul yang diredesign berikutnya. *Direct headers establish hierarchy. Cards organize information. Do not use cards as decoration.*

## Desktop Application Shell Variants

1. **Portal menggunakan Centered Workspace** (mempertahankan max-width Portal, compact account summary di sidebar, tombol Profil Saya, main workspace, panel kanan kontekstual, dan footer copyright institusi).
2. **Seluruh modul selain Portal menggunakan Full-width & Full-height Operational Workspace** (Kepegawaian, BMN, Persuratan, Keuangan, Persediaan, DeReporting, CMS Portal, BKSDA Drive, dan modul baru mendatang).
3. **Operational Module Shell tidak boleh mewarisi centered container dan max-width Portal** (`width: 100%; max-width: none; min-height: 100dvh; margin-inline: 0`).
4. **Sidebar modul operasional menempel pada sisi kiri viewport** tanpa outer margin di kiri maupun kanan shell.
5. **Identitas utama atas sidebar modul operasional adalah nama modul aktif**, bukan account summary atau nama akun pengguna.
6. **Perpindahan modul (Module Switcher) tetap berada pada global header** (serta tersedia di drawer mobile saat header kompak), tanpa menduplikasi dropdown pemindah modul di sidebar desktop.
7. **Identitas akun pengguna, notifikasi, dan akses Profil Saya tersedia melalui global header**; bagian bawah sidebar hanya untuk aksi operasional/sesi (mis. `Keluar Sistem`) tanpa mengulang branding institusi (`Balai KSDA Kalimantan Timur` / `Kementerian Kehutanan` / copyright).
8. **Main workspace menggunakan seluruh sisa lebar dan tinggi viewport** (`min-width: 0`) dengan padding internal 20–24px.
9. **Portal-only Footer Policy:** Footer copyright dan identitas institusi hanya diperbolehkan pada Portal; seluruh modul operasional Web **tidak boleh** merender footer copyright maupun menyisakan reserved footer spacing/grid row/margin (tidak berlaku untuk format dokumen resmi/cetak/PDF).
10. **Direct Page Header tanpa breadcrumb dekoratif** maupun label kategori berulang.
11. **Global foundation, typography (`Plus Jakarta Sans`), component system, dan semantic colors tetap sama.**
12. **Module accent tetap terisolasi berdasarkan modul** (`data-module`), dan `max-width` lokal tetap diperbolehkan pada form/detail agar nyaman dibaca.

## 15. Status dan urutan pengembangan

Portal Web: baseline visual Soft Forest Workspace telah diterima bersama pemisahan Desktop Application Shell Variants untuk seluruh modul operasional Web.

Portal Mobile: standar final **Soft Forest Rounded Workspace — Enhanced Visual Hierarchy** (Personal First Header & Compact Contextual Header berlatar solid soft sage, Unified Rounded Top Body `28px`, Grouped Metrics, Open Module Shortcut Grid Pegawai & Two-Column Module Tiles Super Admin tanpa Layanan Cepat di Beranda, Adaptive Activity Section & Grouped Empty State, Segmented Filters & Document Cards Surat Tugas, Grouped Functional Lists Layanan ASN, List-default Aset Saya & Pinjaman Aktif, Highlighted Quota Panel & Valid Progress Bar + Functional History Cards Cuti, penyelarasan visual Formulir Pengajuan Cuti, serta Floating Capsule Bottom Nav) telah ditetapkan dan diterapkan. **Profil Saya Mobile** kini berstatus *approved & implemented* menggunakan konsep **Horizontal Compact Profile** (Alternatif A), dan **Central Floating Action Button (`+`)** berstatus *approved & implemented* menggunakan konsep **Soft Forest Action Sheet — Two Vertical Action Cards** (FAB `#214F38`, solid `28px` bottom sheet ber-handle `36×4` + tombol `X` tanpa `Tutup Menu`, dua action card vertikal `#E5EEE3` SPT & `#F3ECDF` Cuti Online dengan Dedicated Leave Quota Row, backdrop tanpa blur, animasi + reduced motion, fokus/keyboard & permission-aware rendering). Modul Kepegawaian dan BMN Mobile mewarisi Soft Forest Native UI sesuai instruksi modul terkait.

Urutan yang disarankan: stabilisasi Portal Web → Portal Mobile → modul sesuai prioritas pengguna. Setiap perubahan berikutnya mewarisi design system ini, bukan memilih palet dan gaya baru dari nol.

**Final principle:** Institutional identity, modern product experience, soft solid surfaces, functional hierarchy, compact information density, and visual restraint.
