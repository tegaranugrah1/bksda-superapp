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
| Welcome heading | 26–32px / 600 | 16px / 600 (nama di Beranda) |
| Page title | 24–28px / 600 | 20px / 600 |
| Section title | 16–18px / 600 | 15px / 600 |
| Card title | 14–16px / 500–600 | 14px / 600 |
| Body | 14px / 400 | 13–14px / 400 |
| Supporting text | 12–13px | 12px / 400 |
| Metric | 20–26px / 600 | 22px / 600 (`tabular-nums`; pengecualian Hero Bento `32px / 600` pada Dashboard Kepegawaian) |
| Button | 13–14px / 500 | 13–14px / 500–600 |
| Navigation | 13–14px | 11px bottom label |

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
- Beranda Portal Mobile (**Soft Forest Rounded Workspace — Refined Sage & Deep Forest Identity**): menerapkan **Compact Personal Header + Integrated Identity Card** (Alternatif B) pada background solid header (`#B4CDBE` light / `#233F34` dark); baris atas menampilkan tanggal dinamis bersama circular theme toggle dan notifikasi (`40px` lingkaran visual dalam `44×44` area sentuh), baris kedua menampilkan avatar/foto `52×52` dan sapaan (`12px`) + nama pengguna (`16px/600` tanpa tanda seru), diikuti **Integrated Identity Card** (`#EFF5EF` light / `#304D40` dark, `radius 12px`, ikon profil `person-outline`) di dalam area header berisi `NIP / Username` aktual (`14px/600`, `tabular-nums`, atau `Username` & `Peran` untuk Super Admin non-pegawai tanpa data fiktif) + divider + `Jabatan` & `Pangkat · Golongan`, di atas `28px` Rounded Top Body (`#EDF3EF` light / `#141F19` dark) — tetap tanpa logo instansi, tanpa tulisan Portal Pegawai, dan struktur `Ringkasan saya` hingga bagian bawah dipertahankan.
- Profil Saya (Portal Mobile): menerapkan **Split Identity Profile (Alternatif C)** pada **Unified Rounded Workspace**, memadukan background solid header (`#B4CDBE` light / `#233F34` dark), judul `Profil Saya` (`20px/600`), avatar/foto horizontal `72–74px` berlatar `#214F38` light / `#52755E` border `#6F9680` dark dengan corner circular camera badge `26×26` (tanpa teks `Ubah foto` di bawah avatar), nama (`17.5–18px/600`), NIP/Username (`12.5px/500`), status badge aktif (`● Pegawai aktif` / `● Akun aktif`) serta peran ringkas hanya untuk Super Admin non-pegawai tanpa jabatan/pangkat/unit di header Pegawai. Di dalam `28px` Rounded Top Body: **tanpa card `Ringkasan saya`**, menata **Identitas kepegawaian** (Jabatan, Pangkat / Golongan, Unit kerja + footer `Lihat detail kepegawaian`), **Informasi kontak** / **Informasi akun**, kelompok **Riwayat administrasi** (`Riwayat Surat Tugas & SPPD` & `Riwayat Pengajuan Cuti Online`), **Pengaturan akun**, tombol `Keluar Akun`, serta dua logo resmi instansi (`42×42`) bersama copyright dinamis di bagian bawah halaman.
- Central Floating Action Button (`+`) Portal Mobile: menerapkan **Soft Forest Action Sheet — Two Vertical Action Cards** (tombol FAB solid `#214F38` ikon `#FFFFFF` pada light mode dan `#A5CFB4` ikon `#183E2C` pada dark mode sebagai akses `Buat Pengajuan Baru`).
- Halaman tugas/layanan (Surat Tugas Saya, Layanan Terpadu ASN, Aset Saya, Pinjaman BMN Aktif, Riwayat Pengajuan Cuti) pada Portal Mobile: menggunakan **Compact Contextual Header** (`20px/600` judul + `12px/400` deskripsi singkat + kontrol `40px` dalam `44×44` hit target) pada background solid (`#B4CDBE` light / `#233F34` dark) dipadukan dengan Rounded Top Body `28px`, tanpa logo instansi, tanpa breadcrumb dekoratif, tanpa label Portal Pegawai, dan tanpa kartu pembungkus judul.
- Modul: modul BMN/Persuratan/lainnya menjaga identitas modul, switcher, dan theme toggle sesuai cakupan masing-masing tanpa banner besar. Khusus **Kepegawaian Mobile** menerapkan **Blue Bento Workspace — Compact Module Header** tanpa logo Kemenhut dan tanpa pengulangan label `Kementerian Kehutanan` / `Kepegawaian • BKSDA Kaltim`, cukup judul kontekstual + subjudul, theme toggle, dan module switcher sirkular.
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
| Beranda Portal Mobile | **Compact Personal Header + Integrated Identity Card** (Alternatif B): solid header (`#B4CDBE` light / `#233F34` dark), tanggal dinamis + circular theme toggle & notifikasi (`40px` visual circle / `44×44` hit target); baris personal horizontal (avatar/foto `52×52` + sapaan `12px` & nama `16px/600` tanpa `!`); **Integrated Identity Card** (`#EFF5EF` light / `#304D40` dark, `radius 12px`, ikon profil `person-outline`) berisi `NIP / Username` aktual (atau `Username` & `Peran` untuk Super Admin non-pegawai) + `Jabatan` & `Pangkat · Golongan` |
| Surat Tugas Saya | **Compact Contextual Header**: solid header (`#B4CDBE` light / `#233F34` dark), judul langsung `20px/600` + deskripsi `12px/400`, theme toggle & notifikasi (tanpa logo/branding instansi & tanpa breadcrumb) |
| Layanan ASN & sub-layanan (Aset Saya, Pinjaman Aktif, Cuti) | **Compact Contextual Header**: solid header (`#B4CDBE` light / `#233F34` dark), tombol kembali kontekstual pada sub-layanan, judul `20px/600` + deskripsi `12px/400`, theme toggle & notifikasi (tanpa logo/branding instansi) |
| Profil Saya | **Split Identity Profile (Alternatif C)**: solid header (`#B4CDBE` light / `#233F34` dark), judul `Profil Saya` `20px/600` + theme toggle & notifikasi, identitas terpisah yang bersih (avatar/foto `72–74px` + corner `26px` camera badge di kiri; nama `17.5–18px/600`, NIP/Username, status aktif & peran fallback Super Admin di kanan, tanpa `Jabatan/Pangkat/Unit` dan tanpa tombol teks `Ubah foto`); logo resmi instansi & copyright di bagian bawah body |
| Kepegawaian Mobile (`Dashboard`, `Pegawai`, `Surat Tugas`, `Pengajuan Cuti`, `Detail`, `Tambah Pegawai`) | **Blue Bento Workspace — Compact Module Header**: solid header (`#B4C7DF` light / `#263E59` dark), judul langsung `20px/600` (`#263D59`/`#E2EBF6`) + subjudul `12px/400` (`#314863`/`#ACBCCD`), circular `40px` theme toggle & module switcher dalam `44×44` hit target, **tanpa logo Kemenhut** & tanpa label berulang instansi; pada Dashboard menampung **Hero Bento Card Total Personil** (`#E8EEF7`/`#354A63`, `radius 16px`), disusul `28px` Rounded Blue Workspace (`#EDF2F7`/`#141E2A`) |
| Modul operasional lain (BMN, Persuratan, dll.) | Nama modul, switcher, theme toggle, judul halaman, aksi/search/filter yang relevan (tidak otomatis mewarisi tata letak khusus Portal/Kepegawaian Mobile) |

Bottom navigation Portal: Beranda, Tugas, central quick action (`+` dengan standar **Soft Forest Action Sheet — Two Vertical Action Cards**), Layanan, Profil dalam **floating capsule** (`#FFFFFF` / border `#D8E3DA` light; `#202D25` / border `#35453B` dark, radius penuh `9999px`, inset horizontal `~14px`, pill aktif `#DCE9DF` light / `#304B3B` dark, ikon/teks aktif `#214F38` light / `#A5CFB4` dark, FAB `#214F38` ikon `#FFFFFF` light / `#A5CFB4` ikon `#183E2C` dark). Kepegawaian: Beranda, Pegawai, central quick action (`+` terpusat untuk `Buat Surat Tugas (ST) Baru`, `Catat SI`, & `Tambah Pegawai Baru` sesuai permission existing), Tugas, Cuti dalam **floating capsule** harmonis Refined/Deep Blue (`#FFFFFF`/`#D8E1EC` light, `#202D3C`/`#35465A` dark, active pill `#DFE8F4` light / `#293C52` dark, ikon/teks aktif `#3D6599` light / `#A3BDE3` dark, inaktif `#536477`/`#ACBCCD`, FAB `#3D6599` ikon `#FFFFFF` light / `#A3BDE3` ikon `#1C3049` dark). BMN: Beranda, Aset, central quick action, Pinjaman, Lainnya. Pertahankan route/aksi existing, touch target minimal `44px`, safe-area inset bottom, dan padding konten bawah dinamis agar konten terakhir tidak tertutup navigation.

Summary dan label grid harus mendukung natural text wrapping pada `320px–430px` tanpa memotong nama, jabatan, status, maupun nomor surat. Scroll mobile normal dan diharapkan; tidak perlu memaksa seluruh dashboard masuk satu layar.

### Scoped Theme Palette — Refined Sage (Light) & Deep Forest (Dark) (Portal Mobile)

Khusus Portal Mobile (`PORTAL_SOFT_FOREST_COLORS`, `PORTAL_MODULE_ACCENTS`, `PORTAL_FAB_ACTION_TOKENS` pada `mobile/src/features/dashboard/portalHelpers.ts`), seluruh halaman utama, sub-menu Layanan, modal pendukung, dan notifikasi mewarisi pasangan token terpusat berikut (lolos validasi WCAG AA ≥ 4.5:1):

| Semantic Token | Light (Refined Sage Identity) | Dark (Deep Forest Identity) | Catatan Aksesibilitas / Penggunaan |
|---|---|---|---|
| `headerBg` | `#B4CDBE` | `#233F34` | Header seluruh halaman Portal Mobile (`#183E2C` light = `7.04:1`; `#E0EEE4` dark = `9.56:1`) |
| `identityBg` | `#EFF5EF` | `#304D40` | Integrated Identity Card di dalam header Beranda (`radius 12px`) |
| `identityDivider` | `#D8E3DA` | `#496354` | Divider internal Integrated Identity Card & Helpdesk TU |
| `bgDark` (Workspace) | `#EDF3EF` | `#141F19` | Latar Rounded Top Body `28px` |
| `cardBg` / `bgSurface` | `#FFFFFF` | `#202D25` | Functional card surfaces, segmented card, sheet & modal |
| `surfaceMuted` | `#E5ECE7` | `#26362D` | Kontrol sekunder & latar netral terkompresi |
| `softAccent` | `#E5EEE3` | `#304B3B` | Panel kuota cuti & banner bantuan |
| `accentSoft` / Active Nav | `#DCE9DF` | `#304B3B` | Segmented track, active bottom nav pill, container aksen |
| `accentSolid` / `accentOnSolid` | `#214F38` / `#FFFFFF` | `#A5CFB4` / `#183E2C` | FAB (`+`), active tab pills, tombol aksi utama (`6.91:1` di dark) |
| `headerText` / `textDark` | `#183E2C` / `#202923` | `#E0EEE4` / `#E7EFE9` | Heading header & teks utama |
| `headerSubText` / `headerMutedText` | `#2A4335` / `#324E3E` | `#B7CEC0` / `#A9BAAF` | Penyesuaian minimal AA di light pada `#B4CDBE` (`6.36:1` & `5.41:1`) |
| `textSecondary` / `textMuted` | `#5C6A61` / `#5A685F` | `#A9BAAF` / `#95AA9C` | Penyesuaian minimal AA dari `#68756C`/`#849087` agar ≥ 5.06:1 di `#EDF3EF` & `#EFF5EF` |
| `glassBorder` / `divider` | `#D8E3DA` / `#E0E6DE` | `#35453B` / `#34453A` | Border netral & garis pemisah halus |
| `headerControlBg` | `#FFFFFF` | `#304D40` | Circular button Theme Toggle & Notifikasi (`44×44`, ikon `accentFg`) |
| `avatarBg` / `avatarBorder` | `#214F38` / `#FFFFFF` | `#52755E` / `#6F9680` | Initial avatar fallback (`#FFFFFF` initials = `5.17:1` di dark) |
| `helpdeskBg` | `#DCE9DF` | `#304D40` | Panel pusat bantuan TU pada Layanan Terpadu ASN |
| Semantic `success` (`fg` / `bg`) | `#287A50` / `#E8F3EA` | `#9AD6AF` / `#284636` | Status selesai / sedang dinas / cuti disetujui |
| Semantic `warning` (`fg` / `bg`) | `#8C5810` / `#FCF4E3` | `#D7B67F` / `#443A29` | Penyesuaian AA dari `#A46B19` menjadi `#8C5810` pada `#FCF4E3` (`5.45:1`) |
| Semantic `danger` (`fg` / `bg` / `solid`) | `#B83E49` / `#FBEEEF` / `#B83E49` | `#F3A7AD` / `#422D31` / `#F3A7AD` | Ditolak / terlambat / konfirmasi destruktif (on-solid dark `#183E2C` `6.20:1`) |
| Semantic `info` (`fg` / `bg`) | `#315E9A` / `#EDF3FB` | `#A3BDE3` / `#293C52` | Dipinjam / Verifikasi Atasan |

Dark mode **Module Accents** pada `PORTAL_MODULE_ACCENTS`: Kepegawaian (`#A3BDE3` / `#293C52`), Keuangan (`#D7B67F` / `#443A29`), BMN (`#9CCDB3` / `#294639`), Persediaan (`#C9BA97` / `#3D392D`), DeReporting (`#C7B4E4` / `#393049`), CMS Portal (`#B1C3D5` / `#303D49`), Persuratan (`#96CED6` / `#263F44`), BKSDA Drive (`#A6CBD9` / `#293F49`).

### Portal mobile — Soft Forest Rounded Workspace (standar final)

Ketentuan berikut berlaku khusus untuk halaman Portal Mobile (`Beranda`, `Surat Tugas Saya`, `Layanan Terpadu ASN`, `Aset Saya`, `Pinjaman BMN Aktif`, `Riwayat Pengajuan Cuti`, `Profil Saya`, central quick action `+`, serta penyelarasan visual modal/form pendukung Portal dan Notifikasi), **tanpa** diterapkan secara otomatis pada Portal Web maupun modul operasional lain:

1. **Soft Forest Rounded Workspace & Unified Rounded Top Body (`28px`):** Header solid penuh (`#B4CDBE` light / `#233F34` dark, `borderRadius: 0`) disusul workspace full-width (`background #EDF3EF` light / `#141F19` dark, `border-radius: 28px 28px 0 0`, padding horizontal `16px`, tanpa outer margin, shadow transisi, maupun border dekoratif) pada seluruh halaman Portal Mobile dalam scope (**Beranda**, **Surat Tugas Saya**, **Layanan Terpadu ASN**, **Aset Saya**, **Pinjaman BMN Aktif**, **Riwayat Pengajuan Cuti**, dan **Profil Saya**).
2. **Compact Personal Header + Integrated Identity Card (Beranda — Alternatif B):** Baris atas menampilkan tanggal dinamis (`12px`) bersama existing Theme Toggle & Notification circular buttons (`40px` visual circle dalam `44×44` touch target); baris personal menampilkan avatar/foto aktual `52×52` (`#214F38` light / `#52755E` ring `#6F9680` dark, tanpa tombol upload pada Beranda) + sapaan waktu aktual (`12px`) + nama pengguna compact (`16px/600` tanpa tanda seru); di bawahnya masih di dalam header tampil **Integrated Identity Card** solid (`#EFF5EF` light / `#304D40` dark, `radius 12px`, `divider #D8E3DA` / `#496354`, ikon profil `person-outline`) yang menampilkan `NIP / Username` aktual (`14px/600`), `Jabatan`, serta `Pangkat · Golongan` (tappable menuju `Profil Saya`), tanpa mengulang jabatan di bawah nama pengguna, tanpa logo/branding instansi, serta untuk Super Admin non-pegawai menampilkan kartu identitas akun ringkas (`Username` + `Super Admin`) tanpa data kepegawaian fiktif.
3. **Compact Contextual Header (Halaman Operasional Portal):** Langsung menampilkan judul (`20px/600`), deskripsi singkat (`12px/400`), tombol kembali (pada halaman turunan Aset/Pinjaman/Cuti), theme toggle, dan notifikasi pada background solid header (`#B4CDBE` light / `#233F34` dark) dengan komposisi responsif agar judul tidak terpotong di viewport `320px–440px`.
4. **Ringkasan Saya (`Grouped Three-Column Metrics` pada Beranda Pegawai — Struktur Dipertahankan):** Satu grouped card (`#FFFFFF` light / `#202D25` dark, border `#D8E3DA` / `#35453B`, radius `16px`) berisi tiga kolom (`Sisa cuti`, `Surat tugas`, `Aset saya`) berpemisah vertical divider halus (`#E0E6DE` / `#34453A`) dan fallback vertikal pada layar sangat sempit (`<300px`); tata letak & struktur dari `Ringkasan saya` hingga ke bawah sengaja dipertahankan tanpa perubahan struktural sesuai arahan eksplisit pengguna. Untuk Super Admin tanpa profil/data pegawai relevan, section ini tidak ditampilkan dengan statistik kosong/fiktif.
5. **Open Module Shortcut Grid (Beranda Pegawai):** Grid terbuka empat kolom (`4×1` / `4×2` pada viewport memadai; adaptif `<340px`/`<300px`) tanpa pembungkus card maupun border/shadow per item, menggunakan container ikon `~52px` (`radius 14px`) dengan module accent colors Section 4 berdasarkan otorisasi modul aktual.
6. **Two-Column Module Tiles (Beranda Super Admin):** Akun Super Admin memprioritaskan grid tile modul dua kolom (`4×2` untuk 8 modul) berlatar soft module accent surface (`PORTAL_MODULE_ACCENTS`), ikon modul di kiri atas, ikon `arrow-up-right` di kanan atas, nama modul (`14px/600`), dan deskripsi singkat fungsi aktual (`12px`), tanpa gradient maupun shadow berlebih.
7. **No Layanan Cepat Section on Mobile Home:** Section `Layanan Cepat` (`Kalkulator Dinas` & `Buat Visum SPD`) ditiadakan dari Beranda Mobile untuk mencegah duplikasi; `Kalkulator Dinas (SBM)` tetap berada di **Layanan Terpadu ASN** dan alur SPT/Visum/Cuti tetap melalui navigasi atau central quick action (`+`).
8. **Adaptive Activity Section & Grouped Empty State (Beranda Pegawai):** Membedakan `loading`, `error`, `loaded-empty`, dan `loaded-data`. Ketika **keduanya** (tugas dinas berjalan & pinjaman aktif) kosong setelah data termuat, tampilkan **Grouped Empty State** di bawah heading `Aktivitas saya`: satu white card berisi dua row compact berpemisah divider (`Tugas dinas berjalan / Tidak ada penugasan aktif` ikon soft sage + `Pinjaman BMN aktif / Tidak ada pinjaman berjalan` ikon soft blue) masing-masing dengan chevron navigasi. Bila salah satu atau keduanya berisi data, masing-masing section menampilkan functional card lengkap atau compact empty row adaptif. Keterlambatan pinjaman menandai lokal `#FBEEEF` / `#B83E49`, bukan seluruh card merah.
9. **Global Individual Metric Segments & Soft Forest — Priority Metric Filters (`PortalSegmentedControl`, Portal Mobile & Kepegawaian Mobile, Semua Viewport `320px–440px+`):**
   - Seluruh filter berbasis count menggantikan grouped track lama dengan kartu segmen mandiri berlatar `cardBg` (`#FFFFFF` light; `#202D25` Portal dark; `#202D3C` Kepegawaian dark) ber-border netral `1px` (`glassBorder`), `radius 10px`, tanpa shared colored container, tanpa ellipsis/horizontal clipping, dan minimal touch target `>= 44px`.
   - **Variant A — Primary Metric Segment:** untuk filter alur utama. Label di baris atas (`11.5px/500`, wrap alami) dan count di baris bawah (`16px/600`, `tabular-nums`, diwarnai token semantik/kategori saat inaktif), recommended height `48–54px`, gap internal `2–4px`. State aktif memakai solid primary modul (`#214F38`/`#A5CFB4` Portal; `#3D6599`/`#A3BDE3` Kepegawaian, atau semantic `danger` bila dikonfigurasi) dengan label dan count `onPrimary`. Portal Mobile mempertahankan pola ini (`<= 4` segmen satu baris, atau multi-baris `> 4` segmen pada arsip tahun Cuti bila panjang). Filter chip kategori non-count (`bmn-cat-*`) tetap berupa compact chip.
   - **Variant B — Secondary Compact Metric Segment:** untuk status administratif, arsip, draf, ditolak, dan sampah pada Kepegawaian Mobile. Komposisi horizontal `[Icon] [Label] [Count]` dalam satu kartu mandiri: icon `14px` kiri + label `11.5px/500` wrap alami + count `13.5px/600` (`tabular-nums`) di kanan, minimum height `44px`, lebih ringkas secara vertikal daripada Variant A. State inaktif memberi warna semantik pada icon dan count; state aktif memakai solid primary modul yang sama dengan Variant A agar konsisten untuk seluruh filter terpilih (`icon`, `label`, `count` memakai `onPrimary`).
   - **Komposisi Per Halaman & Standar Toolbar FAB-First (Kepegawaian Mobile):**

| Halaman Kepegawaian | Primary grid (Variant A) | Secondary grid (Variant B) | Toolbar & Akses Pencatatan |
|---|---|---|---|
| `Daftar Pegawai` | **4 kolom** (`Semua`, `PNS`, `PPPK`, `MMP`) | **2 kolom** (`Purna Tugas` neutral slate, `Terhapus` danger bila berhak) | 1 baris eksplisit: Search (`Cari pegawai...`, `flex: 1`) + tombol solid `+ Tambah` (`minHeight 44px`) + Refresh (`44×44`) |
| `Surat Tugas` | **3 kolom** (`Semua`, `Menunggu`, `Diterbitkan`) | **3 kolom** (`Draf` neutral, `Ditolak` danger, `Sampah` danger) | 1 baris eksplisit: Search (`Cari surat tugas...`, `flex: 1`) + Refresh (`44×44`). **Tanpa tombol duplikat `Buat ST` di toolbar maupun Dashboard**; pembuatan Surat Tugas dipusatkan di **FAB (`+`)**. |
| `Pengajuan Cuti` | **4 kolom** (`Semua`, `Pengajuan`, `Disetujui`, `Ditolak`) | Tidak ada | Baris 1: Search (`Cari pengajuan cuti...`, `flex: 1`) + Refresh (`44×44`). Baris 2 (Alternatif C): label `Filter permohonan` (`12px`) di kiri + Year Selector berikon kalender (`minHeight 44px`) di kanan. **Tanpa tombol duplikat `Catat SI` di toolbar**; aksi `Catat SI` dipusatkan di **FAB (`+`)** sesuai otorisasi `canWriteKepegawaian`. |

   - Seluruh grid memisahkan visual baris Primary dan Secondary lewat variasi komponen serta jarak baris `6–8px` (gap antarsegment `6px`, margin bawah section `12px`), tanpa heading pemisah tambahan maupun kartu rekap duplikat sebelum daftar data. List card aktual selalu tampil langsung di bawah filter. Pada kondisi loading awal sebelum respons server pertama selesai, count menampilkan `—` alih-alih `0` fiktif; pada `320px–440px+` komponen toolbar tidak boleh membuang Refresh ke baris baru secara acak atau memotong year selector.
10. **Surat Tugas Saya:** Memakai standar **Individual Metric Segments** (`Semua` primary, `Pengajuan` warning, `Berjalan` info, `Selesai` success). Document card putih solid (`#FFFFFF` light / `#202D25` dark) ber-border netral (`#D8E3DA` / `#35453B`) menata status pill (`11.5px`) & ikon dokumen di atas judul penugasan (`14px/600`), nomor surat (`12px`, `tabular-nums`), tanggal/lokasi/sumber dana yang wrap alami, divider halus, dan footer `Lihat Surat ›`. Filter tanpa data menampilkan compact functional empty state sesuai kategori filter.
11. **Layanan Terpadu ASN:** Mengelompokkan layanan ke dalam **grouped functional lists** (`#FFFFFF` light / `#202D25` dark) ber-divider di bawah direct heading (`15px/600`, `Aset & inventaris`: `Aset Saya`, `Pinjaman BMN Aktif`; `Administrasi kedinasan`: `Riwayat Pengajuan Cuti`, `Kalkulator Dinas (SBM)`) dengan row title `14px/600`, subjudul `12px`, ikon container `42×42`, tanpa badge navigasi berulang, serta mempertahankan panel bantuan TU (`#DCE9DF` light / `#304D40` dark + kontak aktual `tu.bksdakaltim@ksdae.go.id`) dan modal `Kalkulator Dinas` existing.
12. **Aset Saya & Pinjaman BMN Aktif (`Adaptive Asset Grid & List View`):** Memakai standar **Individual Metric Segments** (`Aset Tetap` primary | `Pinjaman Berjalan` info), input pencarian (`minHeight 44px`, `16px` web input tanpa auto-zoom iOS), filter chip kategori kompak, serta view switcher dengan **List View** horizontal penuh sebagai default Mobile (Grid View dua kolom tetap tersedia dan tidak memaksa 1 aset melebar penuh layar). Pinjaman terlambat menampilkan status & kotak peringatan `#FBEEEF` / `#B83E49` light (`#422D31` / `#F3A7AD` dark).
13. **Riwayat Pengajuan Cuti (`Highlighted Quota Panel` & `Functional History Cards`):** Panel kuota berlatar soft accent (`#E5EEE3` light / `#304B3B` dark, `radius 16px`), nilai sisa kuota `22px/600` (`#214F38` light / `#A5CFB4` dark), catatan hari dalam proses bila >0, tombol `+ Ajukan Cuti` (`#214F38` / `#FFFFFF` light; `#A5CFB4` / `#183E2C` dark), progress bar kuantitatif valid, dan strip 3 kolom (`Hak tahun N`, `Sisa N-1`, `Terpakai`). Filter tahun arsip cuti (`Semua`, `2026`, `2025`, ...) menggunakan standar **Individual Metric Segments**. History cards memakai title `14px/600`, supporting text `12px/400`, aksi existing yang wrap rapi, serta penyelarasan tema & skala kompak pada `Formulir Pengajuan Cuti`, `AppDatePickerModal`, `PortalSbmModal`, `PortalLoansModal`, `PortalNotifications`, `ProfileSettingsModal`, `ChangePasswordModal`, dan `ConfirmModal`.
14. **Central Floating Action Button (`+`) — Soft Forest Action Sheet — Two Vertical Action Cards:**
    - **FAB Tengah:** Circular button `#214F38` berikon `+` `#FFFFFF` pada light mode dan `#A5CFB4` berikon `+` `#183E2C` pada dark mode, berada di tengah floating capsule bottom navigation dengan minimum touch target `>=44px`, bottom nav label `11px/500`.
    - **Bottom Sheet Surface:** Full-width (`max-width: 640px`), `#FFFFFF` light / `#202D25` dark, `border-radius: 28px 28px 0 0`, horizontal padding `16px`, drag handle `36×4px`, judul `Buat Pengajuan Baru` (`19px/600`), subjudul `12px/400`, tombol tutup `X` (`44×44`), dan dua vertical cards (`Buat Surat Tugas (SPT) Baru` green & `Pengajuan Cuti Online` warm gold + `Sisa kuota cuti`, judul `14px/600`, deskripsi `12px`), menutup scroll & interaksi nav saat terbuka serta role/permission-aware.
15. **Profil Saya — Split Identity Profile (Alternatif C):**
    - **Header terpisah & fokus:** Judul `Profil Saya` (`20px/600`) + utility buttons (`40px` dalam `44×44`), avatar/foto `72–74px` + corner camera badge `26×26` (tanpa label teks `Ubah foto`), nama (`17.5–18px/600`), `NIP / Username` (`12.5px/500`), status badge aktif, dan peran hanya sebagai fallback Super Admin non-pegawai.
    - **Isi body tanpa `Ringkasan saya`:** Menghapus `portal-profile-summary` sepenuhnya; menyusun **Identitas kepegawaian** (grouped card `Jabatan`, `Pangkat / Golongan`, `Unit kerja` + footer `Lihat detail kepegawaian`, hanya untuk pegawai tertaut), **Informasi kontak** / **Informasi akun** + `Edit`, **Riwayat administrasi** (`Riwayat Surat Tugas & SPPD` & `Riwayat Pengajuan Cuti Online`, hanya pegawai tertaut), **Pengaturan akun**, **Keluar Akun**, serta identitas & copyright instansi di bagian bawah. Pure Super Admin tidak menampilkan data/identitas/statistik pegawai fiktif.

### Scoped Theme Palette — Refined Blue (Light) & Deep Blue (Dark) (Kepegawaian Mobile)

Khusus Kepegawaian Mobile (`KEPEGAWAIAN_SURFACES` pada `mobile/src/features/kepegawaian/KepegawaianShell.tsx`), seluruh Dashboard, navigasi, FAB sheet, halaman operasional, modal pendukung, dan konfirmasi mewarisi palet terisolasi berikut (tervalidasi WCAG AA ≥ 4.5:1):

| Semantic Token | Light (Refined Blue Workspace) | Dark (Deep Blue Workspace) | Catatan Aksesibilitas / Penggunaan |
|---|---|---|---|
| `headerBg` | `#B4C7DF` | `#263E59` | Header solid seluruh halaman Kepegawaian Mobile |
| `heroSurface` | `#E8EEF7` | `#354A63` | Hero Bento Card Total Personil di dalam header Dashboard (`radius 16px`) |
| `bgDark` (Workspace) | `#EDF2F7` | `#141E2A` | Latar Rounded Top Body `28px` |
| `cardBg` / `modalSurface` | `#FFFFFF` | `#202D3C` | Functional card, Individual Metric Segments, bottom nav capsule, & modal |
| `activeSurface` | `#DFE8F4` | `#293C52` | Active bottom nav pill, icon container `Surat tugas aktif`, `Aktivitas terkini` empty icon box |
| `accentSolid` / `accentOnSolid` | `#3D6599` / `#FFFFFF` | `#A3BDE3` / `#1C3049` | Primary CTA, FAB (`+`), segmen filter aktif, fill grafik sebaran (`5.97:1` light / `6.98:1` dark) |
| `accentHover` | `#304F78` | `#BACFE9` | Hover/pressed state kontrol primary modul |
| `headerText` / `textDark` | `#263D59` / `#202923` | `#E2EBF6` / `#E2EBF6` | Heading section & header (`6.43:1` light pada `#B4C7DF`; `9.11:1` dark pada `#263E59`) |
| `headerSubText` | `#314863` | `#ACBCCD` | Penyesuaian minimal AA dari `#405A76` (`4.14:1`) agar `5.44:1` di `#B4C7DF` |
| `textSecondary` / `textMuted` | `#536477` | `#ACBCCD` | Supporting text (`≥5.21:1` light pada semua surface; `7.21:1` dark pada `#202D3C`, `4.69:1` pada `#354A63`) |
| `glassBorder` / `divider` | `#D8E1EC` / `#E5EAF0` | `#35465A` / `#35465A` | Border `1px` card/segmen & divider internal halus |
| `headerControlBg` | `#FFFFFF` | `#202D3C` | Circular button Theme Toggle & Module Switcher (`40px` visual dalam `44×44` hit target) |
| `cutiIconBg` / `cutiIconFg` / `cutiIconOnFg` | `#F3ECDF` / `#926B35` / `#FFFFFF` | `#443A29` / `#D7B67F` / `#382A15` | Ikon hangat metric `Review cuti` serta action card `Tambah Cuti / Catat SI` dan `Pengajuan Cuti Online` pada FAB Kepegawaian |
| Semantic `success` (`fg` / `bg`) | `#287A50` / `#E8F3EA` | `#9AD6AF` / `#284636` | Keaktifan personil, ST diterbitkan, cuti disetujui |
| Semantic `warning` (`fg` / `bg`) | `#8C5810` / `#FCF4E3` | `#D7B67F` / `#443A29` | Penyesuaian AA dari `#A46B19` menjadi `#8C5810` (`5.45:1` pada `#FCF4E3`, `5.97:1` pada `#FFFFFF`) |
| Semantic `danger` (`fg` / `bg` / `solid`) | `#B83E49` / `#FBEEEF` / `#B83E49` | `#F3A7AD` / `#422D31` / `#F3A7AD` | Ditolak / Terhapus / Sampah |
| Semantic `info` (`fg` / `bg`) | `#315E9A` / `#EDF3FB` | `#A3BDE3` / `#293C52` | Kategori/filter info & berjalan |

### Kepegawaian Mobile — Blue Bento Workspace (Alternatif B, standar final)

1. **Compact Module Header tanpa logo berulang:** Header solid `#B4C7DF` (light) / `#263E59` (dark) hanya menampilkan judul (`Kepegawaian` `20px/600` pada Dashboard atau judul halaman pada sub-tab) + deskripsi (`Pengelolaan SDM & administrasi` `12px`), theme toggle (`40px`/`44×44`), dan module switcher (`grid-outline`, kembali ke Portal), tanpa logo Kemenhut dan tanpa label berulang.
2. **Hero Bento Card — Total Personil:** Berada di dalam header Dashboard (`#E8EEF7`/`#354A63`, `radius 16px`, `padding 16px`, tanpa gradient/shadow) menampilkan `Total personil` + ikon `people-outline`, nilai utama `32px/600` (`tabular-nums`) bersama `Personil aktif` / `PNS, PPPK, MMP`, divider halus, serta footer `checkmark-circle` + `% keaktifan` aktual dan link `Daftar pegawai ›`.
3. **Rounded Blue Workspace (`28px`) & `Administrasi SDM`:** Workspace full-width `#EDF2F7` light / `#141E2A` dark ber-heading langsung `Administrasi SDM` + tombol refresh compact, serta 2 kartu sejajar (`Surat tugas aktif` berikon biru & `Review cuti` berikon warm gold) dengan nilai `22px/600` aktual dan chevron navigasi.
4. **Creation Action Centralization & Penghapusan Tombol Duplikat:** Aksi pembuatan data (`Buat Surat Tugas (ST) Baru`, `Tambah Cuti / Catat SI` atau `Pengajuan Cuti Online`, serta `Tambah Pegawai Baru`) dipusatkan pada central **FAB (`+`)** berdasarkan standar **Soft Forest — Role-Based Action Sheet** dan permission aktual pengguna (bukan sekadar akses modul). Tombol duplikat `Buat Surat Tugas` di Dashboard, `Buat ST` di toolbar Surat Tugas, maupun `Catat SI` di toolbar Pengajuan Cuti dihapus bersih tanpa menyisakan spacer/wrapper kosong; tombol `+ Tambah` pada toolbar Daftar Pegawai tetap dipertahankan khusus bagi pengguna yang memiliki permission pembuatan data pegawai.
5. **Aktivitas Terkini & Sebaran Personil:** `Aktivitas terkini` (`Lihat semua ›`) membedakan loading/populated/compact empty state (`42×42` ikon clipboard + `Belum ada aktivitas terbaru`); `Sebaran personil` (`{N} wilayah`) berada di satu grouped card ber-divider (`Distribusi Kantor Balai & Seksi Wilayah`, titik aksen kecil, nama wilayah wrap alami, `{count} ({percentage}%)`, dan progress bar tipis).
6. **Priority Metric Filters & Toolbar Eksplisit pada Sub-Halaman:** `Daftar Pegawai` menggunakan Priority Grid **4 + 2** (`Semua`, `PNS`, `PPPK`, `MMP` sebagai Primary Metric Segments; `Purna Tugas`, `Terhapus` sebagai Secondary Compact Metric Segments) + toolbar 1 baris `[Search]` + `[Tambah]` (khusus pemegang izin create pegawai) + `[Refresh]`; `Surat Tugas` menggunakan Priority Grid **3 + 3** (`Semua`, `Menunggu`, `Diterbitkan` Primary; `Draf`, `Ditolak`, `Sampah` Secondary) + toolbar 1 baris `[Search] [Refresh]`; `Pengajuan Cuti` menggunakan Primary Metric Grid **4 × 1** (`Semua`, `Pengajuan`, `Disetujui`, `Ditolak`) + FAB-first Toolbar **Alternatif C** (`[Search] [Refresh]`, disusul baris `Filter permohonan` + Year Selector berikon kalender), langsung diikuti daftar kartu data tanpa summary card tambahan.
7. **Penyelarasan Penuh Sub-Halaman & Modal Kepegawaian:** `Daftar Pegawai`, `Surat Tugas`, `Pengajuan Cuti`, `Tambah Pegawai Baru`, `Buat Surat Tugas`, `Detail Pegawai` (tab Penugasan memakai Individual Metric Segments & tab Cuti mewarisi PortalLeaveView tahun segments), `Manajemen Hak Akses` (`EmployeeAccessModal`), `Edit Cuti Modal`, `ConfirmModal`, dan `NotificationModal` seluruhnya terharmonisasi dengan palet Refined Blue / Deep Blue serta tanpa mengubah template cetak HTML/PDF resmi maupun alur bisnis/otorisasi.

### Kepegawaian Mobile — Soft Forest — Role-Based Action Sheet

1. **FAB Action Structure & Permission-Based Visibility:**
   - Bottom sheet (`Aksi Cepat Kepegawaian`, deskripsi `Pilih tindakan atau formulir SDM.`, drag handle `36×4`, circular close `44×44`, solid surface `top radius 28px`, safe-area bottom padding, tanpa tombol `Tutup Menu` redundan, tanpa gradient/glassmorphism/backdrop blur). Cards memakai `radius 16px`, padding `14px`, icon box `44×44` `radius 12px`, title `14px/600`, deskripsi `12px/400`, dan `chevron-forward`.
   - **Administrator Kepegawaian / Super Admin (`canCreateSuratTugas`, `canRecordSi`, `canCreateEmployee`):** (1) `Buat Surat Tugas (ST) Baru` (`Susun penugasan, jadwal, dan dasar surat.` — mengarah ke `AssignmentForm` pada modul `surat-tugas`), (2) `Tambah Cuti / Catat SI` (`Catat cuti atau surat izin untuk pegawai.`), (3) `Tambah Pegawai Baru` (`Daftarkan personil dan data kepegawaian.`).
   - **Pegawai Non-Admin & Operator dengan akses Modul Kepegawaian:** diselesaikan melalui resolver permission aktual (`resolveKepegawaianCapabilities`, mengecek `role`, `access_modules`, `module_roles`, dan granular `permissions`, tidak pernah dari keberadaan modul `kepegawaian` semata): (1) `Buat Surat Tugas (ST) Baru` (bila diizinkan, mengarah ke `AssignmentForm` pada modul `surat-tugas`), (2) `Pengajuan Cuti Online` (`Ajukan permohonan cuti atas nama sendiri.` bila berhak mengajukan cuti non-MMP aktif). `Tambah Pegawai Baru` dan `Catat SI` disembunyikan bila tidak memiliki permission penulisan Kepegawaian.
   - **Pengguna Read-Only (`viewer` / hanya `*.view` tanpa create permission):** sheet menampilkan state informatif kosong tanpa tombol aksi pembuatan data dan tombol `+ Tambah` pada Daftar Pegawai ikut disembunyikan.
2. **Action Colors (Centralized Semantic Tokens):**
   - **Buat Surat Tugas (ST) Baru & Tambah Pegawai Baru:** Light `activeSurface #DFE8F4`, icon bg `accentSolid #3D6599`, icon fg `accentOnSolid #FFFFFF`; Dark `activeSurface #293C52`, icon bg `accentSolid #A3BDE3`, icon fg `accentOnSolid #1C3049` (ikon masing-masing `document-text-outline` dan `person-add-outline`).
   - **Tambah Cuti / Catat SI & Pengajuan Cuti Online:** Light `cutiIconBg #F3ECDF`, icon bg `cutiIconFg #926B35`, icon fg `cutiIconOnFg #FFFFFF`; Dark `cutiIconBg #443A29`, icon bg `cutiIconFg #D7B67F`, icon fg `cutiIconOnFg #382A15` (ikon `calendar-outline`). Seluruhnya bersumber dari `KEPEGAWAIAN_SURFACES` di `KepegawaianShell.tsx`.
3. **Administrator Employee Selection pada `Tambah Cuti / Catat SI`:**
   - Memakai alur 2 langkah dalam modal Catat SI existing (`Langkah 1: Pilih Pegawai` → `Langkah 2: Formulir Penetapan`) agar tidak terjadi double-selection dan tidak pernah mengisi otomatis identitas admin sebagai penerima cuti.
   - Pemilih pegawai mendukung pencarian nama maupun NIP, foto profil / initial avatar `40×40`, nama lengkap, NIP, jabatan, unit kerja/resor, selected state (`activeSurface` + border `accentSolid` + checkmark), filter/pembatasan pegawai ineligibel (MMP tanpa hak cuti, nonaktif, dan self-recording untuk non-super_admin), serta tombol `Lanjutkan` yang **disabled** sampai pegawai eligible dipilih.
   - Pada Langkah 2, identitas pegawai terpilih ditampilkan ringkas disertai aksi `Ganti` dan memuat saldo cuti aktual pegawai tersebut (`/kepegawaian/employees/{id}/leaves`) sebelum menyimpan melalui `/kepegawaian/employees/{id}/leave-records`.
4. **Non-Admin Automatic Self Identity & `Pengajuan Cuti Online`:**
   - Mengetuk `Pengajuan Cuti Online` membuka langsung `FormulirCutiModal` self-service (`/me/leave-types`, `/me/leave-balance`, `POST /me/leave-requests`) dengan tema Blue Kepegawaian, tanpa employee picker/dropdown dan tanpa kemampuan mengganti target pegawai.
   - Menampilkan kartu read-only **`Identitas pemohon`** (`nama`, `NIP`, `jabatan • unit kerja`, penanda `Otomatis`) yang bersumber dari akun login aktual. Apabila akun tidak memiliki employee mapping valid (atau API `/me/leave-balance` mengembalikan 404/422), form menampilkan error jelas dan menonaktifkan submit tanpa fallback ke pegawai lain.
5. **Pemisahan `Catat SI` vs `Pengajuan Cuti Online`:**
   - `Catat SI` adalah pencatatan administratif pejabat berwenang Kepegawaian untuk surat izin yang sudah ditetapkan (`role:super_admin,admin`); `Pengajuan Cuti Online` adalah pengajuan mandiri pegawai (`PENGAJUAN`) yang wajib melewati verifikasi & persetujuan existing tanpa bypass melalui `Catat SI`.
6. **Role-Aware `Buat Surat Tugas` & Authorization Safeguards:**
   - **Administrator atau operator terdelegasi (`surat_tugas.approve` / role admin `surat_tugas`/`kepegawaian`):** mempertahankan multi-person selection, pencarian personil, opsi tenaga lapangan PM, dan template Beda Hari.
   - **Pegawai non-admin tanpa delegated permission:** otomatis mengisi personil dengan identitas akun sendiri (read-only notice), menyembunyikan pencarian pegawai, tombol hapus personil, serta switch Buruh PM, dan mengirim pengajuan berstatus `pending` (`Ajukan Persetujuan`) tanpa penerbitan langsung. Akun tanpa employee mapping menampilkan error jelas dan menonaktifkan simpan/ajukan.
   - **Backend & UI Security Boundary:** Validasi peran UI hanya lapisan presentasi. Backend Laravel memisahkan authenticated user, actor, subject employee, dan approver untuk `Catat SI`, `Pengajuan Cuti Online`, `Tambah Pegawai`, serta approval/publication `Surat Tugas`. Pembatasan pemilihan personil oleh non-admin pada endpoint `POST /surat-tugas` / `PUT /surat-tugas/{id}` untuk status `pending`/`draft` dicatat sebagai kewajiban verifikasi backend agar tidak bergantung pada UI hiding semata.

### Scoped Theme Palette — Refined Eucalyptus (Light) & Deep Eucalyptus (Dark) (BMN Mobile)

Khusus BMN Mobile (`BMN_SURFACES` pada `mobile/src/features/bmn/BmnShell.tsx`), seluruh Dashboard, navigasi, FAB, halaman daftar/detail/peminjaman/pemeliharaan/form, serta bottom sheet & modal mewarisi palet terisolasi berikut (tervalidasi WCAG AA ≥ 4.5:1):

| Semantic Token | Light (Refined Eucalyptus) | Dark (Deep Eucalyptus) | Catatan Aksesibilitas / Penggunaan |
|---|---|---|---|
| `headerBg` | `#ADCBBE` | `#24483D` | Header solid seluruh halaman BMN Mobile |
| `heroSurface` | `#E3EEE8` | `#345448` | Hero Bento Card Total Aset BMN di dalam header Dashboard (`radius 16px`) |
| `heroDivider` / `chartTrack` | `#CBDDD2` | `#527063` | Divider internal Hero Card & neutral track Condition Distribution Ring |
| `heroSecondaryText` | `#536B5E` | `#BDD0C4` | Penyesuaian AA minimal pada Dark `#345448` dari `#ADC0B4` menjadi `#BDD0C4` (`5.18:1`) |
| `bgDark` (Workspace) | `#EDF3EF` | `#141F1B` | Latar Rounded Top Body `28px` |
| `cardBg` / `modalSurface` | `#FFFFFF` | `#202E27` | Functional card, Individual Metric Segments, bottom nav capsule, & modal |
| `activeSurface` / `surfaceMuted` | `#E5EEE7` | `#294639` | Active bottom nav pill, icon container `Sedang dipinjam`, chip nonaktif & subcard |
| `accentSolid` / `accentOnSolid` | `#36745B` / `#FFFFFF` | `#9CCDB3` / `#183E2C` | Primary CTA, FAB (`+`), segmen filter aktif, fill distribusi jenis & lokasi (`5.52:1` light / `7.85:1` dark) |
| `accentHover` | `#285842` | `#B2DAC4` | Hover/pressed state kontrol primary modul |
| `headingText` / `textDark` | `#244B3D` / `#202923` | `#E3EFE7` / `#E3EFE7` | Heading section, hero value, & judul konten (`≥5.42:1` light pada `#ADCBBE`; `11.5:1` dark pada `#202E27`) |
| `headerSubText` | `#335446` | `#ADC0B4` | Penyesuaian minimal AA dari `#405E50` (`4.18:1`) agar `4.83:1` di Light `#ADCBBE` |
| `textSecondary` / `textMuted` | `#536B5E` | `#ADC0B4` | Supporting text (`5.58:1` light pada `#FFFFFF`, `4.77:1` pada `#E3EEE8`; `6.93:1` dark pada `#202E27`) |
| `glassBorder` / `divider` | `#D5E2DA` | `#354A40` | Border `1px` card/segmen & divider internal |
| `headerControlBg` | `#FFFFFF` | `#202E27` | Circular button Theme Toggle, Switcher, & aksi header (`40px` visual dalam `44×44` hit target) |
| Condition `Baik` / `Rusak ringan` / `Rusak berat` | `#36745B` / `#B07917` / `#C8505B` | `#9CCDB3` / `#DFC28E` / `#F6B2B8` | Segmen ring donut & indicator dot (`#B07917` `3.16:1` graphical AA pada `#E3EEE8`; `accentFg` `#36745B` / `#8C5810` / `#B83E49` dipakai untuk teks metrik Hero Light) |
| Semantic `success` (`fg` / `bg`) | `#287A50` / `#E8F3EA` | `#9AD6AF` / `#284636` | STNK aman, foto/geotag tersedia, aset tersedia |
| Semantic `warning` (`fg` / `bg`) | `#8C5810` / `#FCF4E3` | `#DFC28E` / `#443A29` | Penyesuaian AA dari `#926B35` / `#D7B67F` agar `5.02:1` pada `#E3EEE8` & `4.88:1` pada `#345448`; `Rusak ringan`, `Belum berlokasi` |
| Semantic `danger` (`fg` / `bg` / `solid`) | `#B83E49` / `#FBEEEF` / `#B83E49` | `#F6B2B8` / `#422D31` / `#F6B2B8` | `Rusak berat`, `Penghapusan BMN`, pinjaman `Terlambat`, dokumen kedaluwarsa (`≥4.62:1` light & `≥4.78:1` dark) |
| Semantic `info` (`fg` / `bg`) | `#315E9A` / `#EDF3FB` | `#A3BDE3` / `#293C52` | Status peminjaman berjalan & filter info |

### BMN Mobile — Asset Health Bento Workspace (standar final)

1. **Compact Module Header tanpa logo Kemenhut:** Header solid `#ADCBBE` (light) / `#24483D` (dark) menampilkan judul `BMN & Aset` (`20px/600`) + subjudul `Pengelolaan barang milik negara` (`12px`), theme toggle (`40px`/`44×44`), dan module switcher (`grid-outline`, kembali ke Portal), tanpa logo Kementerian Kehutanan dan tanpa label berulang.
2. **Hero Bento Card Compact 2-Zona — Asset Health & Condition Distribution Ring (`#E3EEE8` / `#345448`, `radius 16px`, tinggi diselaraskan dengan Kepegawaian `~172–185px`):**
   - Zona atas kiri: judul `Total aset BMN`, baris metrik sejajar (`26px/600` `tabular-nums` + meta `Unit aset` / `{N} kategori`), disusul langsung label `Nilai perolehan` dan nominal Rupiah penuh tanpa singkatan (`Rp65.133.380.619`, `14px/600` `tabular-nums`).
   - Zona atas kanan: `ConditionDistributionRing` compact (`78×78px` / `70×70px` <340px, donut multi-segmen `Baik`, `Rusak ringan`, `Rusak berat`, track netral pada data `0`/unclassified) menampilkan `% kondisi baik` di tengah ring.
   - Satu divider horizontal tipis, disusul Zona bawah: strip 3 kolom kondisi terintegrasi (`Baik`, `Rusak ringan`, `Rusak berat` dengan dot & count `tabular-nums`, tanpa duplikasi section `Kondisi Aset` terpisah maupun baris % berulang) dan footer link kanan-bawah `Daftar aset ›`.
3. **Workspace Rounded `28px` & Operational Hierarchy:**
   - **Ringkasan operasional:** header section + refresh button `36–44px`, dan dua kartu sejajar: `Sedang dipinjam` (menuju tab `Peminjaman` terfilter `dipinjam`) serta `Kelola` `Penghapusan BMN` (di-gate melalui `resolveCanManageBmnDisposal()` mengikuti otorisasi backend `bmn.auction.view` / `bmn.asset.dispose` / `super_admin`; mengarah read-only ke `Aset` dengan filter `Rusak Berat`, disembunyikan untuk viewer read-only).
   - **Perlu perhatian:** menampilkan peminjaman terlambat dari `/bmn/dashboard/stats` (`{N} terlambat`, kartu grouped berisi nama barang, peminjam, jatuh tempo, badge `Terlambat`, dan `Tinjau ›` menuju `Peminjaman` filter `terlambat`) atau state tenang terpadu saat `0` keterlambatan.
   - **Peringatan kendaraan:** merangkum pajak STNK & ganti plat kedaluwarsa maupun mendekati jatuh tempo across `expired`, `plat_expired`, `expiring_soon`, `plat_expiring_soon`, atau calm shield card `STNK & plat kendaraan` — `Tidak ada peringatan saat ini.` bila kosong.
   - **Distribusi jenis BMN & Top lokasi aset:** grouped card berprogress bar (`4` item default dengan expand/collapse interaktif: `Lihat seluruh {N} jenis BMN` untuk semua kategori, dan `Lihat top {N}` / `Ringkas` untuk top lokasi yang disuplai backend `.limit(10)` tanpa klaim `Lihat semua` yang menyesatkan; lokasi `Belum berlokasi` / `Tanpa Lokasi` memakai highlight bar `warningFg`/`condRusakRingan`; tap kategori jenis menampilkan nilai Rupiah lengkap).
   - **Aktivitas terbaru:** log transaksi terbaru beserta tanggal dan navigasi `Semua log ›` menuju `Peminjaman`.
4. **Individual Metric Segments, Floating Bottom Nav & Sub-Halaman Terharmonisasi:**
   - `Data Aset` (`BmnListScreen`) dan `Peminjaman BMN` (`BmnLoansScreen`) memakai **Individual Metric Segments** bersama (`PortalSegmentedControl`, grid 2+2 responsif pada layar sangat sempit, count aktual `—` saat loading awal), Compact Contextual Header, toolbar single-row eksplisit tanpa floating overlap header lama, dan Bottom Sheet filter (`AssetFilterSheet` radius atas `28px`).
   - Floating Capsule Bottom Navigation (`Beranda`, `Aset`, FAB `+` langsung ke `BmnLoanCreate`, `Peminjaman`, `Lainnya`) serta seluruh sub-halaman/modal (`BmnDetailScreen`, `BmnFormScreen`, `BmnPhotoCaptureScreen`, `BmnLoanScreen`, `BmnLoanCreateScreen`, `BmnMaintenanceScreen`, `BmnMoreScreen`, `AppDatePickerModal`, `EmployeeSelectorSheet`, `ConfirmModal`, `NotificationModal`) diselaraskan ke palet Eucalyptus dan tipografi `Plus Jakarta Sans`.

### BMN Mobile — Soft Forest: Compact Asset Transactions (Halaman Peminjaman)

Standar visual halaman `Peminjaman BMN` (`BmnLoansScreen`) memakai **Alternatif B — Compact Transaction Card**:

- **A. Compact Transaction Card:** Satu functional card per transaksi (`#FFFFFF` light / `#202E27` dark, radius `15px`, padding `13px`, gap antar bagian `8px`, gap antar card `10px`, natural height target `~180–220px`) terdiri atas lima bagian: (1) Asset Identity Row, (2) Asset Location Row + divider, (3) Borrower Identity Row, (4) Two-Column Transaction Date Panel, dan (5) Loan Purpose (`Keperluan: ...`). Tanpa nested card tambahan dan tanpa red overdue banner ganda di bawah card.
- **B. Asset Thumbnail & Category Fallback:** Thumbnail `48×48px` (`radius 10px`) merender foto aktual via `BmnPhotoImage` / `getPrimaryAssetPhoto` bila tersedia. Bila foto tidak tersedia atau gagal dimuat, tampilkan category icon fallback (`location-outline`, `laptop-outline`, `car-outline`, `camera-outline`, `print-outline`, `construct-outline`, atau `cube-outline`) di atas `#E5EEE7` / ikon `#36745B` (Light) dan `#294639` / ikon `#9CCDB3` (Dark) — tanpa kotak error merah `Foto tidak dapat dimuat`.
- **C. Two-Column Transaction Date Panel:** Panel grouped dua kolom setara di atas `#EDF3EF` (Light) / `#141F1B` (Dark), radius `10px`, vertical divider tengah, tanggal locale Indonesia singkat (`6 Nov 2026`, `17 Nov 2026`, `24 Nov 2026`, `10 Okt 2026`) dengan `tabular-nums`. Warna error (`#B83E49` / `#F6B2B8`) hanya dipakai pada `Jatuh tempo` saat status aktual transaksi `terlambat` (bukan saat `dikembalikan`). Bila pinjaman telah `dikembalikan` dan hanya tersedia `return_date`, tampilkan label eksplisit `Tanggal kembali`.
- **D. Contextual Action Menu:** Tombol hapus merah prominen pada card diganti trigger titik tiga netral (`ellipsis-horizontal`, touch target minimal `44×44px`) tanpa background merah default. Menu aksi bertema BMN (`Modal` sheet tertutup saat tap backdrop, tidak terpotong card/bottom nav) hanya ditampilkan bila pengguna memiliki aksi yang diotorisasi (`resolveCanDeleteBmnLoan` berbasis permission backend `bmn.asset.update`); aksi `Hapus data` tetap membuka `ConfirmModal` konfirmasi terlebih dahulu dan menjaga logika hapus + audit backend existing.
- **E. Direct FAB-first Toolbar & Preservation:** Toolbar hanya berisi `[Search — flex: 1, placeholder "Cari aset atau peminjam..." / "Cari peminjaman..."]` dan `[Refresh 44×44]`; tombol duplikat `+ Pinjam` di toolbar maupun di empty state dihapus permanen. Central FAB `+` tetap menavigasi **langsung** ke form peminjaman `BmnLoanCreate` tanpa action sheet — aturan multi-action FAB Kepegawaian tidak diterapkan pada BMN. Skeleton berbentuk card menggantikan spinner polos dan segmen memakai `—` saat loading awal.
- **F. Pelestarian Standar Existing:** Mempertahankan penuh **Asset Health Bento Workspace**, palet **Refined / Deep Eucalyptus**, **Individual Metric Segments**, **Compact Typography Scale**, **Rounded Workspace 28px**, **Floating Bottom Navigation**, Dashboard BMN, halaman **Pinjaman Aktif Portal**, BMN Desktop, dan seluruh standar Kepegawaian.

### Persuratan Mobile — Soft Forest: Correspondence Bento Workspace (standar final)

| Token (`SURAT_SURFACES`) | Light Mode (`Refined Teal`) | Dark Mode (`Deep Teal`) | Peran & catatan WCAG AA |
|---|---|---|---|
| `headerBg` | `#ABCBD0` | `#23434B` | Header solid modul Persuratan |
| `heroSurface` | `#E4EEF0` | `#304E57` | Grouped surface Correspondence Hero Bento Card (`radius 16px`, `padding 16px`) |
| `heroDivider` | `#CBDDE0` | `#4B6870` | Pemisah vertikal 2 kolom Hero Bento & divider horizontal footer |
| `heroSecondaryText` | `#526D74` | `#AABFC5` | Supporting text kolom Hero (`≥4.66:1`) |
| `bgDark` (Workspace) | `#EDF3F4` | `#141F24` | Rounded Workspace top `28px` |
| `cardBg` / `modalSurface` | `#FFFFFF` | `#202E35` | Functional card, grouped list, bottom nav capsule, & sheet modal |
| `activeSurface` / `softAccent` | `#E4EEF0` | `#293F47` | Pill aktif bottom nav, icon container soft teal, chip netral |
| `accentSolid` / `accentOnSolid` | `#326F78` / `#FFFFFF` | `#9CCBD2` / `#193D45` | FAB (+), tombol primary, active accent (`5.71:1` light / `6.62:1` dark) |
| `accentHover` | `#285760` | `#B2D8DE` | Pressed/hover primary kontrol |
| `headingText` / `textDark` | `#244B54` / `#202923` | `#E0EDF0` / `#E0EDF0` | Heading section & judul item (`8.05:1` pada `#E4EEF0`, `11.67:1` pada `#202E35`) |
| `headerSubText` | `#314F56` | `#AABFC5` | Penyesuaian AA minimal dari `#526D74` (`3.21:1`) agar `5.11:1` di Light `#ABCBD0` |
| `textSecondary` / `textMuted` | `#526D74` | `#AABFC5` | Supporting text (`5.53:1` light / `7.29:1` dark) |
| `glassBorder` / `divider` | `#D4E2E5` | `#354A52` | Border card `1px` & divider item grouped |
| Semantic `success` / `heroSuccessFg` | `#287A50` (`#25724A` di Hero) / `#E8F3EA` | `#9AD6AF` / `#284636` | `terdaftar` di Hero (`4.95:1` AA pada `#E4EEF0`), status `Ditandatangani`/`Terdaftar` |
| Semantic `warning` (`fg` / `bg`) | `#8C5810` / `#FCF4E3` | `#D7B67F` / `#443A29` | Penyesuaian AA dari `#A46B19` agar `5.06:1` pada `#E4EEF0` & `5.45:1` pada `#FCF4E3` (`draf naskah`) |
| Semantic `danger` (`fg` / `bg`) | `#B83E49` / `#FBEEEF` | `#F3A7AD` / `#422D31` | Error & aksi hapus terkonfirmasi |
| Semantic `info` (`fg` / `bg`) | `#315E9A` / `#EDF3FB` | `#A3BDE3` / `#293C52` | Card `Rekapitulasi` & `Input Surat Keluar` |

Standar komponen dan arsitektur Persuratan Mobile ([SuratShell.tsx](mobile/src/features/surat/SuratShell.tsx), [SuratScreens.tsx](mobile/src/features/surat/SuratScreens.tsx), [SuratTabs.tsx](mobile/src/navigation/SuratTabs.tsx)):

- **A. Identity & Module Isolation:** Seluruh layar Persuratan menggunakan `SuratShell` (`title="Persuratan"`, `subtitle="Agenda surat & tata naskah dinas"`, palet `SURAT_SURFACES` Refined/Deep Teal) — terisolasi penuh dari `BmnShell` dan `KepegawaianShell` sehingga tidak pernah mewarisi judul `"BMN & Aset"` atau warna Eucalyptus/Blue.
- **B. Header & Hero Sizing Standard:** Compact Contextual Header dan Correspondence Hero Bento Card menggunakan ukuran tipografi (`pageTitle 20px/600`, `heroMetricValue 32px/600 tabular-nums`), padding horizontal `16px`, dan rasio vertikal setara Kepegawaian Mobile tanpa `fixed height` yang memicu clipping.
- **C. Correspondence Hero Bento & Footer:** Satu grouped Hero card berdua kolom (`Surat masuk` kiri + `Surat keluar` kanan dipisah vertical divider tipis), tanpa grafik/progress/donut dan bersifat non-navigasional; diikuti footer horizontal compact menampilkan `{N} terdaftar` (semantic success) dan `{N} draf naskah` (semantic warning) sesuai definisi status backend. Initial loading menggunakan indicator/placeholder `—`, bukan angka nol palsu.
- **D. Layanan Persuratan — Alternatif A (Two-Column Functional Cards):** Section heading `Layanan persuratan` dengan icon refresh di kanan, serta 2 kartu sejajar (`Tata Naskah Dinas` berikon teal `documents-outline` + jumlah format aktual & `Rekapitulasi` berikon blue `bar-chart-outline`) berukuran kompak `36×36px` icon container (`14px/600` title, `12px/400` subtitle).
- **E. Recent Correspondence Grouped Lists:** `Surat masuk terbaru` (khusus pengakses berhak `/surat-masuk`) dan `Surat keluar terbaru` masing-masing maksimal 3 item dalam satu grouped card berdivider tipis; `Agenda #{no_agenda}` dan `No. surat: {no_surat lengkap}` ditampilkan sebagai dua field terpisah dengan natural wrapping penuh tanpa ellipsis pemotong nomor surat; item keluar menampilkan status `Ditandatangani`/`Terdaftar`/`Final` atau `Draf` (dengan `"Nomor belum final"` hanya bila nomor belum terisi final).
- **F. Navigasi Tanpa Duplikasi & FAB Role-Based Action Sheet:** Tidak menampilkan tombol `Lihat Semua`, tab tambahan Masuk/Keluar di body, ataupun shortcut pembuatan surat di halaman Beranda. Floating Capsule Bottom Nav (`Beranda | Masuk | (+) | Keluar | Lainnya`) diselaraskan ke palet Teal, dan FAB membuka solid sheet **Aksi Cepat Persuratan** (`radius atas 28px`, drag handle, tombol tutup sirkular, tanpa backdrop blur maupun tombol Tutup Menu tambahan) berisi: (1) `Input Surat Masuk & Disposisi`, (2) `Input Surat Keluar`, dan (3) `Buat Naskah Dinas` yang di-gate melalui `resolveSuratCapabilities()`.
- **G. Sticky Contextual Header & Scroll Architecture:** `SuratShell` menempatkan Compact Contextual Header di atas scroll container sebagai sticky header, sedangkan Hero Bento Card ikut ter-scroll mulus bersama Rounded Workspace `28px` di dalam satu `ScrollView` utama (Floating Bottom Navigation berada di luar scroll container).

### Persuratan Mobile — Soft Forest: Incoming Correspondence Workspace (Halaman Agenda Surat Masuk)

Standar visual halaman `Agenda Surat Masuk` (`SuratMasukHistoryScreen`) memakai **Alternatif A — Compact Correspondence Card** di atas palet **Refined Teal Workspace (Light)** dan **Deep Teal Workspace (Dark)** dari `SURAT_SURFACES` (`SuratShell.tsx`):

- **A. Compact List Header (tanpa duplicate title card):** Satu Compact Contextual Header langsung pada solid teal header (`Agenda Surat Masuk` `20px/600` + subtitle `{N} surat masuk` sesuai hasil aktual, tombol Theme Toggle & Module Switcher `40px` dalam hit target `44×44px`), sejajar tinggi halaman daftar Kepegawaian Mobile (`Daftar Pegawai`) — **tanpa** floating title card tambahan, tanpa Hero Card, dan tanpa tombol `+ Input` / `Refresh` ganda di header.
- **B. FAB-first Search & Refresh Toolbar:** Baris toolbar tunggal (`gap 8px`): Search field fleksibel (`Cari agenda atau surat...`, `minHeight 44px`, `radius 12px`, `cardBg` + `glassBorder`, pencarian lintas `no_agenda`, `no_surat`, `asal_surat`, `isi_ringkas`, `kode`, `lampiran`, dan penerima disposisi) disandingkan dengan tombol icon-only Refresh (`44×44px`, `radius 12px`). Pencatatan surat masuk baru tetap diakses melalui FAB Persuratan (`Input Surat Masuk & Disposisi`) berdasarkan permission aktual.
- **C. Priority Metric Filters 3 + 2 (`PortalSegmentedControl`):** Mengikuti pola Individual Metric Segments / Priority Metric Filters pada Kepegawaian Mobile dengan shared `PortalSegmentedControl`: baris atas (`variant="primary"`) berisi `Semua` (menampilkan total aktual atau `"—"` sebelum termuat), `Biasa`, dan `Penting`; baris bawah (`variant="secondary"`) berisi `Sangat Penting` (`alert-circle-outline`, aksen `danger`) dan `Rahasia` (`lock-closed-outline`, aksen `info`). Hitungan per kategori membaca `meta.sifat_counts` / `meta.counts` bila disediakan backend atau `"—"` bila tidak tersedia.
- **D. Bulk Selection Toolbar & Mobile Pagination (`10`/Halaman):** Satu functional surface (`radius 12px`, border `1px`) menampilkan checkbox `Pilih semua` / `{N} surat dipilih` (mendukung individual, select-all pada halaman aktif, partial/indeterminate state, serta penyimpanan pilihan lintas halaman via `selectedMap`) dan tombol `Cetak disposisi (N)` (disabled memakai `surfaceMuted`/`textSecondary`, enabled memakai `accentSolid`/`accentOnSolid`), mempertahankan penuh official **2-Up Letter Disposisi Print Preview**. Di bawah daftar kartu terdapat **Mobile Pagination** (`10` item/halaman, server-side `page`/`per_page`/`search`/`sifat` dengan fallback lokal bila `meta.last_page` tidak dikirim) dalam kartu ringkas (`radius 12px`, border `1px`) berisi `Sebelumnya`, indikator `Hal X / Y` (`tabular-nums`), dan `Berikutnya` (`minHeight 44px`), dengan scroll-to-top saat berpindah halaman.
- **E. Compact Correspondence Card (Alternatif A):** Satu functional card (`radius 15px`, `padding 13px`, gap `9px`, `borderWidth 1` konstan — saat terpilih border berubah ke `accentSolid` tanpa layout shift maupun blok warna penuh): (1) **Agenda Identity Row**: checkbox `44×44`, `Agenda #{no_agenda}` (`13.5px/600 tabular-nums`), semantic sifat badge natural casing, dan contextual menu trigger `•••` (`ellipsis-vertical`, `44×44`, tanpa background merah); (2) **Perihal & Nomor Surat**: perihal utama `14px/600` dan baris terpisah nomor surat polos `{lengkap}` (tanpa prefiks `"No. surat: "`, `12px/400 tabular-nums`, wrap alami tanpa elipsis); (3) **Pengirim & Lampiran**: row fleksibel `Dari: {asal_surat}` tanpa ikon gedung + `{lampiran}` dengan ikon klip sesuai data aktual; (4) **Grouped Date Panel**; dan (5) **Disposition Forwarding Footer**.
- **F. Grouped Date Panel (Tanggal Agenda Tampil Satu Kali):** Shared soft surface (`#EDF3F4` Light / `#141F24` Dark, `radius 10px`, `padding 10–12px`) dua kolom sejajar berdivider tipis: kolom kiri `Tanggal surat`, kolom kanan `Tanggal agenda` dalam format Indonesia (`2 Nov 2026`, `tabular-nums`). **Tanggal agenda wajib tampil tepat satu kali per card pada panel ini** (dihapus dari bagian atas kartu).
- **G. Disposition Forwarding Footer (`Pilih penerus`):** Footer horizontal menampilkan label `Diteruskan ke` + daftar penerus aktual (atau `Belum dipilih` bila kosong) di sebelah kiri, dan tombol kompak `Pilih penerus` / `Ubah penerus` (`minHeight 44px`, `softAccent`, icon `person-add-outline`, di-gate permission `surat.update`) di kanan yang membuka bottom sheet `Ruangan Balai` / `Pegawai Balai` terhubung ke `/surat-masuk/locations`, `/kepegawaian/employees/select?limit=200`, dan `PUT /surat-masuk/{id}` (setara fungsi Desktop tanpa menyentuh `sifat_json` bila tidak diubah).
- **H. Contextual Administrative Actions:** Tombol permanen `Edit` / `Hapus` di bawah card dihapus dan dipindahkan ke sheet menu titik tiga (`Edit surat` -> `SuratMasukForm`, `Hapus surat` dengan semantic error `colors.dangerFg` -> `ConfirmModal`), masing-masing di-gate `canUpdateSuratMasuk` / `canDeleteSuratMasuk` dan tidak merender trigger menu kosong bagi pengguna read-only.
- **I. Semantic Badge Standard & Sifat Audit:** Badge sifat memakai natural casing (`Biasa` `#326F78`/`#E4EEF0` light & `#9CCBD2`/`#293F47` dark; `Penting` `#8C5810`/`#FCF4E3` light & `#D7B67F`/`#443A29` dark untuk `>= 5.45:1` AA; `Sangat Penting` `#B83E49`/`#FBEEEF` light & `#F3A7AD`/`#422D31` dark; `Rahasia` `#315E9A`/`#EDF3FB` light & `#A3BDE3`/`#293C52` dark). Catatan audit lintas platform: kolom `surat_masuk.sifat_json` di DB bersifat `nullable` dan form create Desktop tidak mengirim `sifat_json`, sehingga Desktop melakukan fallback `null -> ["Penting"]` sedangkan Mobile `null -> ["Biasa"]`; Mobile tetap mempertahankan nilai valid eksplisit (`Segera`/`Kilat`/array/JSON string) tanpa menimpanya secara diam-diam.

### Persuratan Mobile — Soft Forest: Outgoing Correspondence Workspace (Halaman Agenda Surat Keluar)

Standar visual halaman `Agenda Surat Keluar` (`SuratKeluarScreen`) memakai **Alternatif A — Compact Outgoing Correspondence Card** dengan **Search Toolbar Alternatif B** di atas palet **Refined Teal Workspace (Light)** dan **Deep Teal Workspace (Dark)** dari `SURAT_SURFACES` (`SuratShell.tsx`):

- **A. Compact List Header:** Satu integrated Compact Contextual Header langsung pada solid teal header (`Agenda Surat Keluar` `20px/600` + subtitle `{N} surat keluar` sesuai jumlah aktual; Theme Toggle & Module Switcher `40px` dalam hit target `44×44px`), menyamai ukuran dan proporsi `Agenda Surat Masuk` serta halaman list Kepegawaian dan BMN — tanpa secondary floating header card dan tanpa Hero Card.
- **B. Search Toolbar (Alternative B Styling):** Satu baris toolbar (`gap 8px`) berisi Search field fleksibel (`Cari surat atau tujuan...`, `minHeight 44px`, `radius 12px`, `cardBg` `#FFFFFF` Light / `#202E35` Dark, border netral `1px` `#D4E2E5` Light / `#354A52` Dark, pencarian lintas `no_surat`, `tujuan_surat`, `perihal`, `kode_klasifikasi`, dan label jenis naskah) berdampingan tombol Refresh (`44×44px`, `#FFFFFF` / `#202E35`, ikon `#326F78` / `#9CCBD2`) tanpa mengosongkan state filter/pencarian saat muat ulang.
- **C. Individual Metric Segments (3 Kolom Setara):** Menggantikan shared segmented container dengan `PortalSegmentedControl` tiga kolom equal-width (`Semua`, `Terdaftar`, `Draf`; label Bahasa Indonesia atas `11.5px/500`, count `16px/600 tabular-nums` bawah, minHeight `50px`, radius `10px`, border `1px`). State aktif memakai `accentSolid` (`#326F78` / `#9CCBD2`) dan `accentOnSolid` (`#FFFFFF` / `#193D45`); state tidak aktif memakai functional surface dengan warna hitungan semantik AA (`#326F78`/`#9CCBD2`, `#287A50`/`#9AD6AF`, `#8C5810`/`#D7B67F`; `—` saat pemuatan awal).
- **D. Compact Outgoing Correspondence Card (Alternatif A):** Satu functional card (`radius 15px`, `padding 13px`, `gap 9px`, card gap `11px`, border `1px`) menyusun enam bagian secara berurutan tanpa fixed height maupun nested card: (1) **Document Identity Row** (`34×34px` rounded `10px` soft teal icon box berikon `paper-plane-outline` atau `create-outline` untuk draf + human-readable jenis naskah seperti `Surat Izin Cuti` / `Surat Dinas` / `Nota Dinas` / `Naskah Dinas` tanpa mengubah technical identifier + semantic status badge `Terdaftar` / `Draf` / `Ditandatangani` / `Final` + menu titik tiga netral `ellipsis-vertical` `44×44px`), (2) **Perihal Surat** (`14px/600`, wrap alami lengkap), (3) **Nomor Surat** tepat di bawah perihal, (4) **Tujuan Surat**, (5) **Compact Date Panel**, dan (6) **Pratinjau Naskah**.
- **E. Nomor Surat Display Standard:** Nomor surat resmi maupun `"Nomor belum final"` (untuk nomor kosong, `"-"`, atau placeholder `${nomor_naskah}`) ditampilkan **langsung tanpa prefiks** `"No. surat:"` / `"Nomor Surat:"`, tanpa ikon depan, tanpa monospace, dan tanpa elipsis (`12px/400 tabular-nums`, natural wrapping lengkap).
- **F. Text-Only Recipient Section:** Bagian `Tujuan surat` menampilkan label (`12px/400`) di atas nama penerima (`13.5px/500`, natural wrapping seluruh lebar kartu) secara murni teks — dilarang menampilkan ikon user, ikon gedung, avatar, atau spacer ikon.
- **G. Compact Date Panel:** Satu panel horizontal soft (`#EDF3F4` Light / `#141F24` Dark, `radius 10px`, `padding 10–12px`) menampilkan Calendar icon `#326F78`/`#9CCBD2` + label `Tanggal surat` di kiri dan nilai tanggal format Indonesia (`17 Nov 2026`, `tabular-nums`) di kanan; tanggal surat hanya tampil satu kali per card.
- **H. Primary Preview Action (`Pratinjau naskah`):** Tombol full-width soft teal (`#E4EEF0`/`#326F78` Light & `#293F47`/`#9CCBD2` Dark, `minHeight 44px`, `radius 10px`, ikon `eye-outline` + teks `Pratinjau naskah`) di bagian bawah card yang membuka pratinjau cetak Web A4 existing.
- **I. Contextual Administrative Actions:** Aksi `Edit surat` dan `Hapus surat` dipindahkan dari bagian bawah kartu ke bottom sheet menu titik tiga (`44×44px`, tanpa background merah pada trigger) berbasis permission aktual (`canUpdateSuratKeluar` & `canDeleteSuratKeluar` pada `resolveSuratCapabilities`); aksi `Hapus surat` memakai semantic error hanya di dalam sheet dan tetap membuka `ConfirmModal` konfirmasi sebelum menghapus. Pengguna read-only tidak melihat menu kosong.
- **J. FAB-First Creation:** Tombol ganda `+ Naskah` dan `+ Manual` dihapus permanen dari header maupun empty state; pembuatan `Buat Naskah Dinas` (`SuratNaskahForm`) dan `Input Surat Keluar` (`SuratKeluarForm`) tetap diakses terpusat melalui **FAB Persuratan (`+`)** existing tanpa meredesain FAB.

### Persuratan Mobile — Soft Forest: Correspondence Service Directory (Halaman Lainnya)

Standar visual halaman `Lainnya` (`SuratMoreScreen`) memakai **Alternatif A — Grouped Service Directory** di atas palet **Refined Teal Workspace (Light)** dan **Deep Teal Workspace (Dark)** dari `SURAT_SURFACES` (`SuratShell.tsx`):

- **A. Compact Directory Header:** Satu integrated Compact Contextual Header langsung pada solid teal header (`Lainnya` `20px/600` + subtitle `Layanan & pengaturan persuratan`, Theme Toggle & Module Switcher `40px` dalam hit target `44×44px`), menyamai ukuran dan proporsi `Agenda Surat Masuk` serta `Agenda Surat Keluar` — tanpa secondary floating card, tanpa duplikasi header `Persuratan`, tanpa grid icon ekstra, tanpa Search/Refresh, dan tanpa Hero Card; diikuti Rounded Workspace `28px` (`#EDF3F4` Light / `#141F24` Dark) mengisi viewport hingga bagian bawah.
- **B. Grouped Service Directory:** Pola grouped list selaras dengan **Layanan Terpadu Portal** (`one functional surface` `radius 15px`, border `1px` `#D4E2E5`/`#354A52`, row `minHeight 64px` dengan `42×42px` rounded `11px` icon container, icon `20px`, judul `14px/600` + deskripsi `12px/400` natural wrapping seluruh row tanpa elipsis, dipisahkan divider inset `1px` saat >1 item tampil).
- **C. Layanan Persuratan:** Section heading `Layanan persuratan` (`15px/600`) membungkus satu grouped card berisi: (1) `Rekapitulasi & Laporan` (`Buku agenda dan statistik surat`, icon `bar-chart-outline` di atas `infoBg`/`infoFg` `#EDF3FB`/`#315E9A` Light & `#293C52`/`#A3BDE3` Dark -> `SuratLaporan` berbasis `canViewRekapitulasi`), dan (2) `Tata Naskah Dinas` (`Surat Dinas, Nota Dinas dan Memorandum` diturunkan dari `FAVORITE_TEMPLATES`, icon `documents-outline` di atas `softAccent`/`accentFg` `#E4EEF0`/`#326F78` Light & `#293F47`/`#9CCBD2` Dark -> `SuratNaskahForm` berbasis `canViewTemplates`).
- **D. Layanan Portal Web:** Section heading terpisah `Layanan Portal Web` (`15px/600`) membungkus satu functional card `Katalog & Pengaturan Template` (`{N} format naskah dinas dan editor dokumen A4` membaca katalog aktual `/surat/templates` atau panjang peta template sistem, icon `settings-outline` soft teal). Karena belum ada tautan eksternal/Portal Web deep-link existing pada handler saat ini, row menggunakan trailing affordance jujur `information-circle-outline` yang membuka dialog informasi `Alert.alert` existing (bukan ikon external-link yang menyesatkan dan tanpa hardcode URL).
- **E. Information Panel:** Satu compact panel (`softAccent` `#E4EEF0` Light / `#293F47` Dark, `radius 12px`, `padding 12px`) berikon `information-circle-outline` `18px` (`#326F78`/`#9CCBD2`), judul `Informasi layanan` (`12px/600` `#244B54`/`#E0EDF0`), dan teks pendukung `Katalog lengkap dan konfigurasi template naskah dinas tersedia melalui Portal Web.` (`12px/400` `#526D74`/`#AABFC5`), tanpa warna warning/error.
- **F. Remove Redundant Badges & Permission-Aware Visibility:** Badge dekoratif `AKTIF` dan `PORTAL WEB` dihapus permanen. Setiap baris, section heading, dan Information Panel di-gate oleh `resolveSuratCapabilities()` — bila tidak ada layanan yang berhak diakses, section & card kosong tidak dirender dan diganti fallback aman.
- **G. Preserve Navigation:** Floating Capsule Bottom Navigation 5 slot (slot `Lainnya` aktif) dan FAB **Aksi Cepat Persuratan** tetap dipertahankan tanpa perubahan.

## 11. Pedoman modul prioritas (rancangan, belum instruksi implementasi)

### Kepegawaian

Muted blue. Desktop: komposisi personil (PNS/PPPK/MMP), ringkasan surat tugas/cuti/surat masuk/keaktifan, sebaran satker dan aktivitas aktual sesuai fungsi existing. Mobile (telah diimplementasikan dengan **Blue Bento Workspace — Alternatif B**, **Priority Metric Filters**, & **Soft Forest — Role-Based Action Sheet**): Compact Module Header (`Kepegawaian`) + Hero Bento Card (`Total personil`, `% keaktifan`, `Daftar pegawai ›`), workspace `28px` dengan section `Administrasi SDM` (`Surat tugas aktif`, `Review cuti`, refresh), FAB Action Sheet adaptif berdasarkan role & permission aktual (`Buat Surat Tugas (ST) Baru`, `Tambah Cuti / Catat SI` 2-step selector atau `Pengajuan Cuti Online` auto self-identity, serta `Tambah Pegawai Baru`; tanpa tombol duplikat di Dashboard/Surat Tugas/Cuti, sementara `+ Tambah` di Daftar Pegawai di-gate sesuai permission create pegawai), `Aktivitas terkini`, `Sebaran personil` grouped card (bar `#3D6599`/`#A3BDE3`), toolbar eksplisit tanpa orphan Refresh, serta filter **Priority Metric Filters** (4+2 di Daftar Pegawai, 3+3 di Surat Tugas, 4×1 di Pengajuan Cuti) dan Individual Metric Segments di Detail Pegawai. Jangan menyamakan definisi statistik web dan mobile tanpa memeriksa business logic.

### BMN

Refined Eucalyptus (Light) / Deep Eucalyptus (Dark). Desktop: total aset, nilai perolehan, sedang dipinjam, rusak berat, kondisi aset, peringatan peminjaman, distribusi jenis, lokasi, aktivitas dan akses cepat existing (gunakan tinggi panel berdasarkan konten dan semantic status untuk kondisi aset dan overdue). Mobile (telah diimplementasikan dengan **Soft Forest — Asset Health Bento Workspace**): Compact Module Header (`BMN & Aset`) + Hero Bento Card (`Total aset BMN`, `ConditionDistributionRing` `% kondisi baik`, strip kondisi terintegrasi `Baik`/`Rusak ringan`/`Rusak berat`, full Rupiah `Nilai perolehan`, link `Daftar aset ›`), workspace `28px` (`Ringkasan operasional` dengan `Sedang dipinjam` & permission-gated `Kelola Penghapusan BMN` read-only menuju `Rusak Berat`, `Perlu perhatian`, `Peringatan kendaraan`, expandable `Distribusi jenis BMN` & `Top lokasi aset`, `Aktivitas terbaru`), **Individual Metric Segments** pada `Data Aset` & `Peminjaman BMN`, Floating Capsule Bottom Nav + FAB (`+` ke `BmnLoanCreate`), serta theme harmonization pada detail/form/foto/peminjaman/pemeliharaan/modal. Jangan mengubah definisi statistik web/mobile tanpa memeriksa query aktual backend.

### Persuratan

Refined Teal (Light) / Deep Teal (Dark). Desktop: ringkasan existing, shortcut, tabel surat masuk/keluar terbaru. Lima shortcut bisa lima kolom bila cukup lebar, atau grid adaptif yang tidak meninggalkan card yatim tanpa alasan. Jangan gunakan progress bar untuk `2-Up Letter` (format cetak); indikator 100% harus memiliki dasar perhitungan yang jelas. Pertahankan semua fitur tata naskah, agenda, disposisi, laporan dan template. Mobile (telah diimplementasikan pada Beranda dengan **Soft Forest — Correspondence Bento Workspace**, pada Agenda Surat Masuk dengan **Soft Forest — Incoming Correspondence Workspace / Compact Correspondence Card Alternatif A**, pada Agenda Surat Keluar dengan **Soft Forest — Outgoing Correspondence Workspace / Compact Outgoing Correspondence Card Alternatif A**, dan pada tab Lainnya dengan **Soft Forest — Correspondence Service Directory / Alternatif A Grouped Service Directory**): Sticky Compact Contextual Header + scrollable Correspondence Hero Bento Card (`Surat masuk` | `Surat keluar` + compact footer `terdaftar` / `draf naskah`), workspace `28px` berisi `Layanan persuratan` (**Alternatif A — Two-column Functional Cards** `Tata Naskah Dinas` & `Rekapitulasi`), grouped `Surat masuk terbaru` & `Surat keluar terbaru` (maksimal 3 item), halaman `Agenda Surat Masuk` (single Compact Contextual Header seukuran list Kepegawaian, FAB-first Search + Refresh, Priority Metric Filters 3 + 2 `PortalSegmentedControl`, Bulk Selection lintas halaman + Cetak Disposisi 2-Up resmi, Compact Correspondence Card 5 bagian dengan nomor surat polos tanpa prefiks, pengirim `Dari:` tanpa ikon gedung, tanggal agenda satu kali pada Grouped Date Panel dan modal `Pilih penerus` setara Desktop, contextual action menu `•••`, serta paginasi mobile 10 item/halaman), halaman `Agenda Surat Keluar` (single Compact Contextual Header tanpa tombol `+ Naskah`/`+ Manual`, Search Toolbar Alternatif B + Refresh, Individual Metric Segments 3-kolom `Semua` | `Terdaftar` | `Draf`, Compact Outgoing Correspondence Card 6 bagian dengan human-readable jenis naskah, status badge natural casing, nomor surat polos lengkap / `"Nomor belum final"`, `Tujuan surat` text-only tanpa ikon, single Compact Date Panel, full-width `Pratinjau naskah`, dan contextual menu `•••`), halaman `Lainnya` (single Compact Contextual Header tanpa floating title card & tanpa badge `AKTIF`/`PORTAL WEB`, grouped `Layanan persuratan` `Rekapitulasi & Laporan` & `Tata Naskah Dinas`, section `Layanan Portal Web` `Katalog & Pengaturan Template`, dan panel compact `Informasi layanan`), Floating Capsule Bottom Nav Teal + FAB **Aksi Cepat Persuratan** berbasis permission aktual, serta penyelarasan tema Teal pada sub-halaman/modal/form Persuratan tanpa meredesain struktur detail `Tata Naskah Dinas` maupun `Rekapitulasi & Laporan`.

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

Web pada zoom 100%: 1920×1080, 1440×900, 1366×768, 1280×800, 1024×768, 768px. Mobile: 320, 360, 375, 390, 414, 430, 440px. Uji viewport aktual dan kondisi nama panjang, data banyak, data kosong, alert aktif/nonaktif, role Pegawai/Super Admin, light/dark, keyboard, navigasi, scroll dan permission.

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

Portal Mobile: standar final **Soft Forest Rounded Workspace — Refined Sage Identity (Light) & Deep Forest Identity (Dark)** dengan **Compact Typography & Responsive Refinement**, **Global Individual Metric Segments** (berlaku pada `Surat Tugas Saya`, `Aset Saya`, dan `Riwayat Pengajuan Cuti`), serta **Split Identity Profile (Alternatif C)** telah diterapkan pada seluruh Portal Mobile: header Beranda menggunakan **Compact Personal Header + Integrated Identity Card** (`#B4CDBE` light / `#233F34` dark, avatar/foto `52px`, sapaan `12px` & nama `16px/600` tanpa `!`, Integrated Identity Card `#EFF5EF` light / `#304D40` dark berikon `person-outline`), header kontekstual `20px/600` (`40px` kontrol sirkular dalam `44×44` hit target), `28px` Rounded Top Body (`#EDF3EF` light / `#141F19` dark), card `#FFFFFF` light / `#202D25` dark, Individual Metric Segments tanpa potongan di `320px–440px+`, serta **Split Identity Profile** yang memindahkan informasi jabatan/pangkat/unit ke `Identitas kepegawaian` di workspace dan menghapus `Ringkasan saya` serta teks `Ubah foto` di bawah avatar.

Kepegawaian Mobile: standar final **Soft Forest — Blue Bento Workspace (Alternatif B)**, **Priority Metric Filters & FAB-First Toolbars**, serta **Soft Forest — Role-Based Action Sheet** dengan palet terisolasi **Refined Blue Workspace (Light)** & **Deep Blue Workspace (Dark)** telah diterapkan menyeluruh pada Dashboard Kepegawaian (`Total personil`, `Keaktifan`, `Administrasi SDM`), Daftar Pegawai (Priority Grid `4 + 2`, toolbar `[Search] [Tambah (admin-gated)] [Refresh]`), Surat Tugas (Priority Grid `3 + 3`, toolbar FAB-first `[Search] [Refresh]`), Pengajuan Cuti (Primary Grid `4 × 1`, toolbar FAB-first Alternatif C, scope `/me/leave-requests` bagi non-admin & 2-step employee selector pada `Tambah Cuti / Catat SI` bagi admin), Role-Based FAB Action Sheet (`Buat Surat Tugas (ST) Baru` menuju `AssignmentForm` pada modul `surat-tugas`, `Tambah Cuti / Catat SI` atau `Pengajuan Cuti Online` otomatis identitas pemohon, dan `Tambah Pegawai Baru` berbasis permission aktual), Detail Pegawai, Hak Akses Pegawai, Tambah Pegawai (dengan guard izin create), Buat Surat Tugas (role-aware multi-person vs self-only), Edit Cuti, serta Floating Bottom Navigation — tanpa mengubah Portal Mobile non-filter, Portal Web, BMN, Persuratan, maupun template cetak resmi.

BMN Mobile: standar final **Soft Forest — Asset Health Bento Workspace** dengan palet terisolasi **Refined Eucalyptus Workspace (Light)** & **Deep Eucalyptus Workspace (Dark)** telah diterapkan pada Dashboard BMN Mobile (Hero Bento Card + `ConditionDistributionRing` `% kondisi baik` dengan pembilang/penyebut konsisten + 3 metrik kondisi terintegrasi + full Rupiah `Nilai perolehan` + `Daftar aset ›`, `Ringkasan operasional` dengan `Sedang dipinjam` & permission-gated `Kelola Penghapusan BMN` read-only menuju `Rusak Berat`, `Perlu perhatian`, `Peringatan kendaraan`, expandable `Distribusi jenis BMN` & `Top lokasi aset`, dan `Aktivitas terbaru`), **Individual Metric Segments** pada `Data Aset` & `Peminjaman BMN`, **Soft Forest — Compact Asset Transactions** pada `Peminjaman BMN` (toolbar FAB-first Search + Refresh tanpa tombol `+ Pinjam` ganda, Alternatif B Compact Transaction Card 5 bagian dengan thumbnail/category-icon fallback tanpa kotak error merah, date panel 2 kolom locale Indonesia, contextual action menu berbasis permission `bmn.asset.update`, & skeleton loading), Floating Capsule Bottom Navigation + FAB (`+` langsung ke `BmnLoanCreate`), serta penyelarasan tema pada seluruh halaman detail, form, foto/kamera, peminjaman, pemeliharaan, menu lainnya, dan modal/bottom sheet — tanpa mengubah backend, kontrak API, query database, template resmi, Portal Mobile, Kepegawaian Mobile, maupun BMN Web/Desktop.

Persuratan Mobile: standar final **Soft Forest — Correspondence Bento Workspace** (Beranda), **Soft Forest — Incoming Correspondence Workspace / Compact Correspondence Card Alternatif A** (Agenda Surat Masuk), **Soft Forest — Outgoing Correspondence Workspace / Compact Outgoing Correspondence Card Alternatif A** (Agenda Surat Keluar), dan **Soft Forest — Correspondence Service Directory / Alternatif A Grouped Service Directory** (Lainnya) dengan palet terisolasi **Refined Teal Workspace (Light)** dan **Deep Teal Workspace (Dark)** telah diterapkan (`SuratShell`, Compact Contextual Sticky Header + scrollable Hero Bento Card seukuran Kepegawaian Mobile dengan metric `Surat masuk` / `Surat keluar` dan `terdaftar` / `draf naskah`, `Layanan persuratan` 2-kolom `Tata Naskah Dinas` & `Rekapitulasi`, grouped `Surat masuk terbaru` & `Surat keluar terbaru`; halaman `Agenda Surat Masuk` dengan single Compact Contextual Header tanpa floating card duplikat, FAB-first Search + Refresh, Priority Metric Filters 3 + 2 `PortalSegmentedControl`, Bulk Selection Toolbar lintas halaman + Cetak Disposisi 2-Up resmi, Compact Correspondence Card 5 bagian dengan nomor surat polos tanpa prefiks, pengirim `Dari:` tanpa ikon gedung, tanggal agenda satu kali pada Grouped Date Panel 2-kolom, modal `Pilih penerus`, contextual menu `•••`, serta paginasi mobile 10 item/halaman; halaman `Agenda Surat Keluar` dengan single Compact Contextual Header tanpa tombol duplikat `+ Naskah`/`+ Manual`, Search Toolbar Alternatif B, Individual Metric Segments 3-kolom `Semua`/`Terdaftar`/`Draf`, Compact Outgoing Correspondence Card 6 bagian berlabel jenis naskah human-readable, nomor surat polos lengkap / `"Nomor belum final"`, `Tujuan surat` text-only tanpa ikon, Compact Date Panel satu kali per card, full-width `Pratinjau naskah`, serta contextual menu `•••` berbasis permission aktual; halaman `Lainnya` dengan single Compact Contextual Header `Lainnya`, grouped `Layanan persuratan` `Rekapitulasi & Laporan` & `Tata Naskah Dinas`, section `Layanan Portal Web` `Katalog & Pengaturan Template` dengan jumlah format aktual, dan `Informasi layanan` tanpa badge `AKTIF`/`PORTAL WEB`, Role-Based FAB Action Sheet `Aksi Cepat Persuratan`, dan Floating Capsule Bottom Navigation 5 slot) — tanpa mengubah Persuratan Desktop, Portal Mobile, Kepegawaian Mobile, BMN Mobile, maupun template naskah dinas / lembar disposisi resmi.

Urutan yang disarankan: stabilisasi Portal Web → Portal Mobile → modul sesuai prioritas pengguna. Setiap perubahan berikutnya mewarisi design system ini, bukan memilih palet dan gaya baru dari nol.

**Final principle:** Institutional identity, modern product experience, soft solid surfaces, functional hierarchy, compact information density, and visual restraint.
