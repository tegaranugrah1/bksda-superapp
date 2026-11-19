# Portal mobile — perbaikan temuan dan refactor tahap 1

Tanggal: 19 November 2026. Basis: `b9a2aa59`, branch `codex/portal-security-pentest`.

## Batas perubahan

Desain yang sudah disetujui dipertahankan: header Kemenhut, forest/mint, surface light/dark, bentuk kartu, radius, padding, margin, bottom navigation dan animasi tema. `createPortalStyles` dipindahkan verbatim ke `portalStyles.ts`; perbandingan terhadap HEAD identik setelah normalisasi akhir baris. Komponen portal berkurang dari 4.906 menjadi sekitar 2.900 baris. Tidak menambah dependensi.

## Temuan yang ditangani

| Area | Perbaikan |
| --- | --- |
| Login 2FA | Faktor pertama menyimpan challenge hanya di memori; sesi belum dibuka sampai OTP/kode pemulihan sah. Respons login yang tidak memiliki token/user ditolak. |
| Kewajiban keamanan akun | `/me` mengirim flag aman untuk wajib ganti kata sandi / pengaturan 2FA. Navigator menahan portal sampai kewajiban selesai; kunci dan kode pemulihan hanya berada di state sementara. |
| Sesi 401 / akun nonaktif | Interceptor memberi event ke AuthProvider untuk membersihkan identitas, token dan Reverb. Generasi sesi mencegah error lama mengakhiri sesi baru; refresh tertunda tidak memulihkan profil sesudah logout. Download native juga menangani 401. |
| Token browser | Bearer mobile web berada di memori, native tetap SecureStore. Token localStorage lama dihapus setelah migrasi. Browser memulihkan sesi melalui cookie HttpOnly dan meminta token realtime di `/me`; marker logout nonrahasia mencegah pemulihan otomatis sesudah logout yang gagal di server. Kredensial realtime dienkripsi dalam sesi server dan dipakai ulang selama valid agar reload tidak memenuhi batas token/perangkat lain. |
| API / WebSocket | Alamat API eksplisit dihormati. URL berisi kredensial, query, fragment atau protokol lain ditolak. Build rilis/produksi dan halaman HTTPS mewajibkan HTTPS; Reverb tidak dapat diturunkan ke `ws` bila API HTTPS/produksi. Request API tidak boleh mengirim bearer ke origin lain. |
| Profil duplikat | Rute Profile lama diarahkan ke tab profil portal. Implementasi profil lama beserta data contoh dihapus. |
| Data contoh / cuti | Modal aset/riwayat yang tidak terjangkau dan daftar tugas/cuti contoh dihapus. Saldo yang belum tersedia ditampilkan sebagai belum tersedia; pengajuan tahunan tidak mengasumsikan 12 hari. |
| Lonceng notifikasi | Membuka sheet notifikasi terbaru, status memuat/gagal/kosong, hitungan belum dibaca, tandai dibaca, dan navigasi ke tab yang dikenal. ID notifikasi tetap diperiksa backend berdasarkan pemilik; tidak mengikuti URL arbitrer dari payload. Metadata `unread_count` dipertahankan oleh normalizer. |
| Reverb admin modul | Pemilihan penerima memperhitungkan `module_roles` beserta alias Kepegawaian/Surat Tugas, lalu tetap menggunakan pemeriksaan akses dan token aktif yang sudah ada. |
| Pratinjau / cetak | Browser memakai iframe, native WebView tanpa JavaScript dan navigasi keluar. Template meng-escape data teks, membatasi URL gambar dan menambahkan CSP. SPT mengunduh berkas resmi melalui API berotorisasi; cuti/laporan diekspor sebagai PDF native atau dialog cetak browser. Kesalahan terlihat, tombol dilindungi dari kirim ganda. Scan cuti dibatasi PDF/JPEG/PNG/WebP. Foto laporan dipilih sebagai base64 agar dapat ikut dicetak di native. |
| Tombol laporan | Tombol yang sebelumnya tidak memiliki handler sekarang menjalankan cetak/simpan dengan label yang sesuai. Alur laporan web yang diperiksa juga berupa cetak/ekspor; tidak membuat endpoint pengiriman fiktif. |
| Ketersediaan publik | Anonim menerima boolean bentrok dan satu pesan umum, tanpa nama, jenis cuti, referensi atau rentang tanggal yang tersimpan. Parameter pengecualian surat diabaikan untuk anonim. Validasi pegawai nonaktif tidak membocorkan TMT. Banner web menerima pesan umum dengan gaya yang sama; pegawai login tetap memperoleh rincian operasional sesuai kebijakan sebelumnya. |

Pemeriksaan ketersediaan publik sengaja tetap dapat digunakan tanpa login; hasil untuk periode yang diminta masih merupakan informasi ketersediaan, bukan mekanisme untuk menyembunyikan seluruh kemungkinan inferensi jadwal.

## Konfigurasi sesi browser

Origin mobile web harus termasuk `SANCTUM_STATEFUL_DOMAINS` dan CORS yang mengizinkan credentials. Default Sanctum kini mencakup localhost dan 127.0.0.1 port 8081/19006. Jika variabel tersebut diatur eksplisit saat deployment, sertakan origin yang benar di sana. Gunakan hostname yang konsisten antara browser dan API saat HTTP lokal; produksi memakai HTTPS dan domain cookie yang sesuai. Restart backend/config cache diperlukan bila memakai konfigurasi ter-cache. Tidak mengubah nilai rahasia atau environment deployment pada sesi ini.

## Verifikasi dan batas bukti

- Analisis statis TypeScript mobile dan frontend memakai compiler API langsung, tanpa emit atau menjalankan kode aplikasi: **0 diagnostik**.
- Pemeriksaan sintaks PHP (`php -l`) untuk berkas berubah: **valid**.
- Perbandingan fungsi stylesheet terhadap HEAD: **identik**; token surface tetap.
- Graph kode diperbarui: 15.737 node, 29.567 edge, 1.032 komunitas, AST tanpa LLM. 29 berkas sumber non-code yang tidak menghasilkan node tetap menjadi keterbatasan tool graph; label komunitas yang berubah memakai nama hub otomatis.
- Unit regression disiapkan/diperbarui untuk challenge 2FA, cleanup sesi, penolakan origin lain, cookie/token memori, konfigurasi HTTPS/WSS, metadata notifikasi, escaping HTML, ekspor PDF dan redirect profil.
- Suite backend diperbarui untuk privasi konflik anonim, pengecualian jadwal, admin modul dan migrasi bearer ke cookie beserta enam reload tanpa pertambahan token.
- Fixture Playwright profil, BMN dan SPT disesuaikan dengan bootstrap cookie/token memori; API/CSRF dan WebSocket memakai fixture.
- **Jest, PHPUnit, lint yang mengeksekusi konfigurasi proyek, browser E2E dan perangkat fisik belum divalidasi ulang untuk hasil akhir ini.** Skill `security-audit` mensyaratkan eksekusi target di sandbox OS tanpa jaringan eksternal, environment allowlist, sumber/toolchain read-only, scratch terbatas dan batas resource. Lingkungan saat ini belum menyediakan semua kontrol tersebut. Jangan menganggap tes yang baru ditulis telah lulus. Uji awal sebelum pengetatan batas eksekusi juga tidak membuktikan hasil kode akhir.

Di lingkungan sandbox yang memenuhi syarat, jalankan suite auth/API/storage/files/profile/Reverb mobile, suite backend terkait pada SQLite `:memory:` dengan layanan eksternal palsu, lalu fixture Playwright pada server lokal terisolasi. Periksa login 2FA benar/salah/batal, reload sesi, logout 200/500, 401 dari tab selain profil, notifikasi dan kepemilikannya, serta preview/cetak PDF dan gambar. Bandingkan keempat tab pada 360/440px, landscape, light/dark. Jangan gunakan akun atau mutasi data nyata untuk regresi.

## Tahap refactor berikutnya

Pemisahan render setiap tab dan hook pengambilan data dapat dilanjutkan setelah regresi runtime tahap 1 lulus. Stylesheet yang dipindah sengaja belum dirombak agar perubahan perilaku dan tampilan dapat dinilai terpisah. Pengguna menyetujui checkpoint tahap 1; disimpan sebagai commit lokal, belum di-push. Status pengujian tetap sesuai batas bukti di atas.


## Tahap 2 — Pemuatan data dan tab Tugas (19 November 2026)

Basis checkpoint `105dca21`. Atas instruksi pengguna, tahap berikutnya dilanjutkan sebagai pemisahan kode mekanis; status validasi runtime tahap 1 tetap belum selesai.

- `usePortalData.ts` menampung state dan lima loader personal: surat tugas, pengajuan cuti, saldo cuti, aset tetap dan pinjaman. Eligibility saldo, pengecualian aset yang sedang dipinjam, waktu pembaruan pinjaman, urutan request, fallback saat gagal, dan refresh fokus/foreground/Reverb mempertahankan implementasi sebelumnya. Hook tetap dipasang sekali di portal, sehingga perpindahan tab tidak memasang ulang pemuat data.
- `PortalTasksTab.tsx` menampung JSX tab Tugas, hitungan dan filter Semua/Berjalan/Selesai. Filter terpilih dan handler pratinjau tetap dimiliki portal agar pilihan bertahan saat berpindah tab. Komponen memakai fragment dan styles/warna/metrik/shadow yang sama, tanpa penambahan container tampilan.
- `portalHelpers.ts` menampung helper yang kini dipakai Beranda dan Tugas: palette status, ringkasan judul, sumber dana, tanggal dan predikat status. Isi fungsi dipertahankan. Export `extractSuratTugasDalamRangka` dari modul portal lama tetap tersedia untuk kompatibilitas.
- Halaman utama berkurang dari 2,899 menjadi 2,595 baris. Tahap ini tidak mengubah endpoint, backend, session/auth, hak akses, desain, warna, bentuk kartu, spacing atau animasi.

Verifikasi statis setelah perubahan:

- Compiler TypeScript mobile, tanpa emit: **0 diagnostik**.
- Perbandingan AST terhadap checkpoint: keseluruhan JSX portal sama setelah komponen Tugas diekspansi; binding props, style inline, teks dan urutan elemen sama. Seluruh isi lima loader, callback refresh, registrasi fokus/foreground/Reverb, pemisahan aset, timestamp dan helper/filter yang dipindah sama.
- Berkas `portalStyles.ts` tetap identik setelah normalisasi akhir baris; konstanta header, surfaces light/dark dan daftar modul identik.
- Regresi `usePortalData.test.tsx` disiapkan untuk lima endpoint tanpa request tambahan saat rerender, saldo nol, pemisahan aset/pinjaman lintas tipe ID, refresh Reverb/foreground, refresh cuti saja, eligibility akun tanpa pegawai/MMP dan fallback kegagalan. **Jest/browser/perangkat belum dijalankan**; persyaratan sandbox OS skill security-audit masih berlaku sebagaimana bagian batas bukti tahap 1.

Pemisahan render Profil dan Layanan BMN/cuti tetap merupakan kandidat tahap berikutnya. Pengguna menyetujui checkpoint tahap 2; perubahan disimpan sebagai commit lokal dan belum di-push. Hasil pemeriksaan statis serta status runtime yang belum tervalidasi tetap dicatat di atas.

Graph kode tahap 2 diperbarui: 15.753 node, 29.640 edge dan 1.059 komunitas, melalui AST tanpa LLM.


## Tahap 3 — Profil dan Layanan (19 November 2026)

Basis checkpoint `fc27961d`. Memisahkan render Profil dan Layanan tanpa mengubah desain yang sudah disetujui.

| Berkas | Tanggung jawab |
| --- | --- |
| `PortalProfileTab.tsx` | Identitas, foto, kontak, ringkasan dan menu profil. Resolusi identitas/foto/saldo yang hanya dipakai profil berada di komponen ini. |
| `PortalServicesMenu.tsx` | Kartu layanan aset, pinjaman, cuti dan kalkulator, beserta alur membuka subhalaman yang sama. |
| `PortalAssetsView.tsx` | Daftar BMN aset/pinjaman, pencarian, kategori, pilihan grid/list, foto dan keterangan status. Perhitungan hasil pencarian/kategori yang hanya dipakai daftar berada di komponen ini. |
| `PortalLeaveView.tsx` | Ringkasan saldo, pilihan tahun, daftar pengajuan dan aksi cuti yang sama. Perhitungan ringkasan dan daftar tahun berada di komponen ini. |
| `portalAssetHelpers.ts` | Helper foto, kategori, kondisi dan merk/tipe yang dipakai bersama Beranda dan BMN/Profil; isi fungsi sama dengan sebelumnya. |
| `portalViewTypes.ts` | Tipe props tampilan bersama dan tujuan subhalaman layanan; tanpa state/store baru. |

State pencarian, kategori, mode grid/list, tahun cuti, kegagalan foto, notifikasi profil, pilihan tab dan visibilitas modal tetap dimiliki portal. Tampilan hasil ekstraksi menerima nilai dan setter yang sama, sehingga pelepasan komponen saat berpindah tab tidak menghapus pilihan. Modal kontak/foto/pangkat, kata sandi, logout, pengajuan/pembatalan cuti dan pratinjau tetap berada di lokasi serta alur yang sama. Komponen baru memakai fragment tanpa menambah container layout, hooks atau pemuat data.

Halaman utama berkurang dari 2,595 menjadi 1,594 baris. `portalStyles.ts`, `PortalTasksTab.tsx`, `usePortalData.ts`, endpoint, backend, hak akses, session/auth, header, warna, bentuk kartu, spacing dan animasi dipertahankan. `getLeaveStatusMeta` dipindah ke helper bersama tanpa mengubah isi fungsi. Tidak menambah dependensi.

Verifikasi:

- Compiler TypeScript mobile tanpa emit: **0 diagnostik**.
- Perbandingan AST terhadap checkpoint: seluruh JSX portal sama setelah empat komponen diekspansi, termasuk props, atribut, teks, style inline dan handler. Semua state/handler di induk, modal/refresh, perhitungan yang dipindah serta helper foto/kategori/kondisi/merk/status identik. File stylesheet, hook data dan tab Tugas tetap identik; konstanta header, tema light/dark dan modul sama.
- Sintaks dua fixture Playwright yang diperluas valid. Kasus tambahan memeriksa pencarian/kategori/mode BMN sesudah Profil → Layanan → Aset, notifikasi/foto profil sesudah berpindah tab, serta filter tahun cuti setelah Profil → Riwayat Cuti.
- **Jest, browser E2E, pengukuran render/piksel dan perangkat fisik belum dijalankan.** Batas sandbox OS skill security-audit dari tahap sebelumnya tetap berlaku; kesetaraan AST/style adalah bukti statis, bukan hasil uji runtime. Rencana regresi tahap 1/2 tetap berlaku ditambah skenario persistensi baru di atas.

Atas instruksi pengguna tahap ini dilanjutkan tanpa menganggap validasi runtime tahap sebelumnya sudah selesai. Pengguna menyetujui checkpoint tahap 3; perubahan disimpan sebagai commit lokal, belum di-push. Hasil pemeriksaan statis dan status runtime yang belum tervalidasi tetap dicatat di atas.

- Graph kode tahap 3 diperbarui setelah perubahan akhir: 15.772 node, 29.740 edge dan 1.048 komunitas melalui AST tanpa LLM.


## Tahap 4 — Beranda dan modal portal (19 November 2026)

Basis checkpoint `d03c2081`. Memisahkan sisa tampilan Beranda dan lima Modal inline sambil mempertahankan desain serta perilaku yang ada.

- `PortalHomeTab.tsx`: kartu sambutan/identitas, ringkasan pegawai, modul berotorisasi, tugas berjalan dan pinjaman utama. Resolusi nama/NIP/jabatan/pangkat, tanggal/sapaan, daftar modul, ringkasan dan pemilihan aktivitas yang hanya dipakai Beranda ikut dipindah tanpa mengubah isi perhitungannya.
- `PortalQuickActionsModal.tsx`: aksi SPT dan cuti. Ref `pendingAssignmentNavigation` tetap dimiliki portal dan diteruskan dengan identitas yang sama. Web tetap menunggu `onDismiss`, melepas fokus, lalu berpindah ke form; native tetap mengikuti urutan semula.
- `PortalLoansModal.tsx`: daftar pinjaman aktif dengan data, status, tanggal dan tombol tutup yang sama.
- `PortalSbmModal.tsx`: tampilan kalkulator/estimasi yang sudah ada, tanpa mengubah nilai atau logika fitur.
- `PortalLeaveModals.tsx`: dua komponen, konfirmasi pembatalan cuti dan pratinjau scan. Status sibuk, aksi batal/konfirmasi, format berkas, iframe/gambar, unduhan browser dan pembukaan berkas native sama. Validasi isi scan dan pembersihan blob URL tetap berada pada handler portal.
- `portalViewTypes.ts`: tipe props modal bersama dan bentuk state scan yang sama; tanpa state/store atau dependency baru.

State, ref, pengambilan data, handler modal/cuti/berkas dan navigasi tetap di portal. Hitungan tugas dan aset yang dipakai bottom nav tetap di induk dan juga diteruskan ke Beranda. Modal yang sebelumnya sudah berupa komponen (profil, kata sandi, logout, pengajuan/cetak cuti dan surat tugas) tetap dipanggil di tempat yang sama. Lima Modal inline tetap memiliki urutan, props, animasi, tombol dan node native Modal yang sama; tidak memakai wrapper tampilan tambahan.

Halaman utama berkurang dari 1,594 menjadi 683 baris. Header, bottom nav, stylesheet, warna, bentuk kartu, spacing, animasi, endpoint, backend, autentikasi/otorisasi dan komponen hasil tahap 2/3 dipertahankan.

Verifikasi:

- TypeScript mobile tanpa emit: **0 diagnostik**. Sintaks tiga fixture Playwright yang diubah valid.
- Perbandingan AST terhadap checkpoint: seluruh JSX portal setelah ekspansi Beranda/lima modal sama, termasuk handler `onDismiss`, fokus/navigasi SPT, aksi berkas native, props dan urutan modal. State/ref, callback refresh/cleanup, hitungan nav, daftar modul dan perhitungan Beranda identik. Bentuk state scan tidak berubah. `portalStyles.ts`, `usePortalData.ts` dan seluruh tampilan tahap 2/3 tetap identik.
- Fixture diperluas untuk membuka Profil dari Beranda, membuka/menutup pinjaman dan SBM, membatalkan aksi cepat dengan tombol/Escape tanpa navigasi tertinggal, kembali dari konfirmasi pembatalan cuti, serta membuka pratinjau gambar scan dan memverifikasi pelepasan blob URL ketika ditutup. Alur SPT lama tetap memeriksa fokus pada tab tersembunyi.
- **Jest/browser E2E/perangkat fisik dan pemeriksaan piksel belum dijalankan.** Persyaratan sandbox OS skill security-audit dari tahap sebelumnya tetap berlaku. Kesetaraan AST/style dan validitas sintaks adalah bukti statis; tidak mengklaim regresi runtime lulus.

Pengguna menyetujui checkpoint tahap 4; perubahan disimpan sebagai commit lokal, belum di-push. Hasil pemeriksaan statis dan status runtime yang belum tervalidasi tetap dicatat di atas. Rencana validasi runtime tahap sebelumnya tetap berlaku beserta skenario modal tambahan ini.

- Graph kode tahap 4 diperbarui setelah perubahan akhir: 15.794 node, 29.807 edge dan 1.050 komunitas melalui AST tanpa LLM. Ponytail diterapkan dengan ekstraksi blok yang sudah ada, helper/dependency yang dipakai ulang, serta state/ref tetap di induk tanpa store atau lapisan baru.


## Tahap 5 — Header dan bottom nav portal (19 November 2026)

Basis checkpoint `989e2d8b`. Memisahkan dua bagian navigasi yang tersisa tanpa mengganti desain atau perilakunya.

- `PortalHeader.tsx`: logo Kemenhut, identitas instansi, tombol tema dan notifikasi beserta indikator unread. Konstanta `BKSDA_FOREST` diekspor dari header dan dipakai juga oleh backing halaman; satu nilai hijau yang sama menjaga perbaikan garis putih pada lengkungan. Handler tema tetap menerima event agar asal animasi tidak berubah.
- `PortalBottomNav.tsx`: Beranda, Tugas, FAB, Layanan dan Profil, dengan ikon, warna aktif, badge tugas/aset, shadow, ukuran dan spacing yang sama. Tombol Layanan tetap mengatur tab sekaligus subhalaman menu; FAB tetap membuka modal aksi cepat yang ada.
- `PortalDashboardScreen.tsx`: menggunakan dua komponen tersebut tanpa menambah node View. State tab/subhalaman/modal, ref SPT, hook/model notifikasi, hitungan badge dan tema tetap di induk. StatusBar, backing hijau, permukaan melengkung di luar ScrollView, urutan modal, cleanup berkas dan navigasi tetap sama.

Halaman utama berkurang dari 683 menjadi 568 baris. Kedua komponen menerima props/state/setter yang sudah ada, tanpa hook, dependency, store atau lapisan abstraksi baru. Stylesheet, desain, warna, bentuk kartu, spacing, endpoint, backend dan hak akses tidak berubah. Ponytail diterapkan untuk menjaga perubahan terbatas pada pemisahan blok.

Verifikasi:

- TypeScript mobile tanpa emit: **0 diagnostik**. Sintaks fixture `frontend/tests/mobile-personal-assets.playwright.cjs` valid.
- Perbandingan AST terhadap checkpoint: seluruh JSX portal sama setelah dua komponen diekspansi, termasuk props, atribut, style inline, teks dan handler. Semua state/ref/effect/handler serta perhitungan induk identik. Konstanta forest/surface sama; tidak ada hooks dalam dua komponen baru. Seluruh 34 file dashboard lama selain halaman utama, termasuk stylesheet, hook data dan hasil refactor tahap sebelumnya, tidak berubah.
- Fixture yang sudah ada diperluas untuk tema gelap/terang dengan header hijau tetap, logo dan identitas bersama saat membuka Profil, persistensi tema antartab, warna tab aktif, refresh/tutup notifikasi, serta penekanan Layanan dari daftar BMN kembali ke menu. Alur FAB, penutupan dan fokus/navigasi SPT tetap dicakup fixture tahap sebelumnya.
- **Browser E2E, Jest, perangkat fisik dan pemeriksaan piksel belum dijalankan.** Skill security-audit mewajibkan proses target hanya berjalan dalam sandbox OS dengan jaringan terisolasi, environment allowlist, target/toolchain read-only dan batas resource; kontrol tersebut belum tersedia. AST/style/typecheck adalah bukti statis, bukan kelulusan runtime.

Rencana verifikasi runtime di lingkungan sandbox yang memenuhi syarat: jalankan fixture aset pribadi, profil dan surat tugas menggunakan akun/data dummy; periksa header dan bottom nav pada lebar 360/390/440 serta landscape, light/dark, badge nol/berisi, perpindahan tab/menu, notifikasi dan FAB → tutup/fokus → form SPT. Periksa juga status bar/safe area perangkat serta lengkungan header saat menggulir pada semua tab. Rencana tahap sebelumnya tetap berlaku.

Pengguna menyetujui checkpoint tahap 5; refactor header dan bottom nav portal mobile disimpan sebagai commit lokal, belum di-push. Validasi runtime tetap dicatat belum selesai; tidak mengklaim hasil render/piksel lulus.

- Graph kode tahap 5 diperbarui setelah perubahan source/fixture akhir: 15.800 node, 29.824 edge dan 1.031 komunitas melalui AST tanpa LLM.


## Tahap 6 — Aksi dan pratinjau berkas cuti (19 November 2026)

Basis checkpoint `bcceb026`. Memisahkan sisa aksi riwayat cuti dari halaman utama tanpa mengganti tampilan atau aturan operasionalnya.

- `usePortalLeaveActions.ts`: lima state untuk data/visibilitas cetak, target pembatalan, status sibuk dan scan; callback buka/tutup scan serta konfirmasi pembatalan; helper konversi data URL ke blob URL. Isi deklarasi state, callback, dependency callback dan helper sama dengan checkpoint. Hook dipanggil sekali tanpa kondisi pada tingkat portal sesudah usePortalData, sehingga perpindahan tab tidak mereset state dan pemasangan hook tidak menambah request.
- `PortalLeaveCardActions.tsx`: JSX aksi status ditolak/disetujui/pengajuan yang sama, termasuk ketersediaan berkas, disabled state, ikon, label dan warna tombol. Menggunakan props style/warna/metrik dan callback yang sama; tidak memiliki state, effect atau wrapper layout tambahan.
- `PortalDashboardScreen.tsx`: render callback singkat meneruskan binding asli ke komponen aksi; modal cetak, konfirmasi dan scan tetap berada pada lokasi serta urutan yang sama. Pemuat data, tema, tab, header/nav, formulir pengajuan dan seluruh alur selain aksi cuti tetap sama.

Halaman utama berkurang dari 568 menjadi 374 baris. Pemisahan ini menggunakan ulang portalViewTypes, tipe callback data dan modal yang ada, tanpa dependency, store, factory atau controller generik. Tipe data/API portal secara menyeluruh dan pemisahan formulir pengajuan tetap di luar tahap ini.

Validasi isi data URL PDF/JPEG/PNG/WebP sebelum ditampilkan tetap sama; tidak membuka HTML dari respons scan. Request tetap melalui apiClient berotorisasi ke endpoint pribadi yang sama. Helper blob browser dan pelepasan URL ketika menutup scan tidak berubah. Keberhasilan pembatalan tetap menutup konfirmasi dan me-refresh daftar serta saldo cuti saja; kegagalan tetap menampilkan pesan dan mempertahankan target untuk dicoba lagi. Aksi unduh/buka berkas native, export/cetak dan modal tidak diubah.

Verifikasi:

- TypeScript mobile tanpa emit: **0 diagnostik**. Sintaks ketiga berkas baru valid; whitespace diperiksa.
- Perbandingan AST terhadap checkpoint: seluruh JSX portal, props modal serta urutannya identik. Isi komponen tombol aksi sama dengan render callback lama; props meneruskan binding asli. Kelima deklarasi state, ketiga callback dan helper blob sama, termasuk allowlist format serta cleanup. Hook dipasang di tingkat portal dengan dua callback refresh semula. Sisa state/effect/handler induk dan semua 36 file dashboard lama selain halaman utama, termasuk stylesheet, hook data, modal, header/nav dan tampilan tab, tidak berubah.
- Empat kasus `__tests__/usePortalLeaveActions.test.tsx` disiapkan untuk persistensi cetak/konfirmasi tanpa pemuatan data, scan melalui endpoint benar beserta penolakan HTML dan kegagalan API, status sibuk sampai pembatalan selesai dengan refresh hanya untuk cuti, serta pembatalan gagal tanpa kehilangan target atau refresh palsu. Semua memakai data/API dummy.
- Fixture browser yang sudah ada tetap memeriksa tombol scan resmi, pratinjau gambar, pelepasan blob URL saat ditutup, filter tahun yang bertahan antartab serta kembali dari konfirmasi pembatalan. Tidak mengubah hasil tes terdahulu menjadi klaim kelulusan baru.
- **Jest, browser E2E, perangkat fisik dan perbandingan piksel belum dijalankan.** Skill security-audit mensyaratkan sandbox OS dengan isolasi jaringan, environment allowlist, target/toolchain read-only serta batas resource yang belum tersedia. Kesetaraan kode/style/typecheck merupakan bukti statis; hasil runtime belum tervalidasi.

Rencana validasi runtime di sandbox yang memenuhi syarat: jalankan regresi hook baru dan fixture profil; periksa status cuti pengajuan/disetujui/ditolak, scan tersedia/tidak tersedia, scan gambar/PDF/gagal, cetak/tutup, pembatalan kembali/sukses/gagal dan refresh saldo/daftar, serta state ketika berpindah tab. Bandingkan light/dark dan layar kecil pada tombol/modal; periksa pembukaan berkas native dan cleanup URL browser. Rencana validasi tahap sebelumnya tetap berlaku.

Pengguna menyetujui checkpoint tahap 6; refactor aksi dan pratinjau berkas cuti mobile disimpan sebagai commit lokal, belum di-push. Validasi runtime tetap dicatat belum selesai. Desain, warna, bentuk kartu dan spacing yang disetujui dipertahankan.

- Graph kode tahap 6 diperbarui setelah perubahan source/regresi akhir: 15.813 node, 29.855 edge dan 1.053 komunitas melalui AST tanpa LLM.


## Tahap 7 — Respons scan dan integrasi formulir cuti (19 November 2026)

Basis checkpoint `e79f5efa`. Pengguna menyetujui perbaikan respons scan/formulir cuti dan meminta langsung commit, dengan desain yang sama.

- `usePortalLeaveActions.ts`: penanda request meningkat pada buka/tutup/unmount; hanya request terbaru boleh memperbarui pratinjau. Sukses maupun gagal yang terlambat tidak membuka ulang modal atau menimpa berkas lain. Ref blob aktif dibersihkan saat penggantian, penutupan dan unmount; respons usang tidak membuat blob baru. Helper konversi, allowlist PDF/JPEG/PNG/WebP, endpoint pribadi, modal dan perilaku pembatalan cuti dipertahankan.
- `FormulirCutiModal.tsx`: katalog dari `/me/leave-types` dimuat setiap pembukaan/retry. Pilihan valid sebelumnya dipertahankan; default CT atau pilihan pertama berasal dari hasil API. Loading, kegagalan, hasil kosong dan retry memakai komponen/pesan yang sudah ada. Callback katalog yang ditinggalkan tidak memperbarui form berikutnya.
- Penghitungan hari mengikuti `hitung_hari`; validasi saldo mengikuti `potong_kuota_tahunan` dan batas durasi mengikuti `maks_hari`. Pengajuan baru ditahan sampai katalog siap dan jenis terpilih valid. API tetap menjadi otoritas untuk hak pegawai, jenis aktif, aturan/periode dan saldo saat pengiriman.
- Error API dibaca dari `ApiError.fieldErrors` dan `message`. Input tetap tersedia untuk diperbaiki setelah penolakan. Kunci ref mencegah dua POST pada frame yang sama; input/tanggal/pilihan serta penutupan diblokir ketika pengiriman berlangsung. Setelah sukses tetap refresh data dan menutup form.
- Stylesheet formulir `createLeaveStyles` dan semua atribut style lama identik terhadap checkpoint. File portalStyles, PortalDashboardScreen, PortalLeaveCardActions dan PortalLeaveModals tidak berubah. Dropdown mendapat ScrollView dengan tinggi maksimal 55% layar agar katalog yang bertambah tidak melampaui layar; font, warna, border/radius, margin/padding dan spacing baris tetap sama. Label aksesibilitas ditambahkan untuk pilihan jenis dan tanggal. Tidak mengubah backend, endpoint, kredensial atau dependency.

Verifikasi:

- TypeScript mobile melalui compiler API tanpa emit: **0 diagnostik**. Pemeriksaan whitespace lolos, termasuk berkas tes baru.
- Pemeriksaan AST memverifikasi fungsi stylesheet dan seluruh style inline yang sudah ada identik; satu tambahan adalah batas scrolling dropdown. Perbandingan file memverifikasi layout portal, stylesheet, tombol aksi dan modal scan/konfirmasi tetap identik.
- **Jest: 3 suite, 12 tes lolos, exit 0**, 30,205 detik, pada sandbox Docker lokal. Tujuh kasus hook mencakup persistensi cetak/konfirmasi, scan valid/HTML/gagal, pembatalan sukses/gagal, respons setelah close dan urutan terbalik, unmount serta pelepasan blob. Empat kasus katalog/form memeriksa pemuatan saat dibuka, metadata hari/saldo/maksimum, field errors/message, retry, submit ganda, katalog kosong/gagal dan respons usang. Satu kasus lama memeriksa penghitungan hari kerja/kalender.
- Percobaan pertama meloloskan 12 tes tetapi exit 1 karena lazy Expo native fetch di teardown mock RN. Eksekusi akhir memakai opsi resmi Expo `EXPO_PUBLIC_USE_RN_FETCH=1` hanya dalam fixture sandbox; API seluruhnya dimock, konfigurasi aplikasi/deployment tidak diubah. Masalah tipe Buffer pada tes juga diperbaiki sebelum pemeriksaan akhir.
- **Browser E2E, perbandingan piksel dan perangkat fisik belum dijalankan.** Hasil terfokus ini tidak menyatakan seluruh suite auth/profil/modul atau runtime tahap sebelumnya telah tervalidasi. Seluruh uji memakai data dummy; tidak memakai akun/data nyata.

Sandbox memakai image lokal `bksda-security-sandbox:browser`, ID `sha256:34f1faad757152f989d334628096d8f7e1ffd80beb34e4434b70ae84c3597c54`, tanpa pull/build/install. Container sementara dihapus otomatis; hanya `/scratch` berupa tmpfs dapat dipakai untuk file kerja/cache. Source dan dependency dipasang read-only secara terpisah, tanpa `.env`, direktori home host atau soket Docker. Environment proses dikosongkan dan hanya berisi PATH/HOME/TMPDIR/NODE_ENV/CI/EXPO_NO_TELEMETRY/EXPO_PUBLIC_USE_RN_FETCH berikut. Batas: 1 CPU, RAM+swap 1536 MB, 128 PID, 1024 fd, ukuran file 32 MB, scratch 256 MB dan timeout 90 detik. Network dan IPC dimatikan; UID/GID 65534, semua capability dibuang dan no-new-privileges diaktifkan.

Perintah reproduksi dari PowerShell, dengan Docker Desktop lokal dan dependency yang sudah tersedia:

```powershell
docker --context desktop-linux run --rm --pull=never --network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges --cpus=1 --memory=1536m --memory-swap=1536m --pids-limit=128 --ulimit nofile=1024:1024 --ulimit fsize=33554432:33554432 --tmpfs /scratch:rw,nosuid,nodev,size=268435456,mode=1777 --mount type=bind,source=E:/bksda-superapp/mobile/src,target=/source/src,readonly --mount type=bind,source=E:/bksda-superapp/mobile/node_modules,target=/source/node_modules,readonly --mount type=bind,source=E:/bksda-superapp/mobile/package.json,target=/source/package.json,readonly --mount type=bind,source=E:/bksda-superapp/mobile/jest.config.js,target=/source/jest.config.js,readonly --mount type=bind,source=E:/bksda-superapp/mobile/jest.setup.js,target=/source/jest.setup.js,readonly --mount type=bind,source=E:/bksda-superapp/mobile/tsconfig.json,target=/source/tsconfig.json,readonly --workdir=/source --entrypoint=/usr/bin/env bksda-security-sandbox:browser -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_USE_RN_FETCH=1 /usr/bin/timeout --signal=KILL 90 /usr/local/bin/node /source/node_modules/jest/bin/jest.js --config=/source/jest.config.js --runInBand --no-watchman --watch=false --cacheDirectory=/scratch/jest-cache --runTestsByPath src/features/dashboard/__tests__/usePortalLeaveActions.test.tsx src/features/dashboard/__tests__/FormulirCutiModal.catalog.test.tsx src/features/dashboard/__tests__/FormulirCutiModal.test.ts
```

Rencana pemeriksaan UI berikutnya: buka/tutup scan sebelum respons, pindah scan A/B, tampilkan PDF/gambar dan tutup; buka formulir di light/dark, coba katalog panjang/gagal/kosong, jenis berganti aturan, validasi dari server dan submit ulang. Bandingkan bentuk/warna/spacing pada browser dan perangkat. Risiko token URL foto BMN serta penghapusan style/filter berulang dari review belum termasuk perubahan ini.

Atas instruksi pengguna, perubahan disimpan sebagai checkpoint lokal, belum di-push. Progress dan handoff diperbarui dengan hasil uji terfokus serta batas cakupan di atas.

- Graph kode tahap 7 diperbarui setelah perubahan source/tes akhir: 15.827 node, 29.894 edge dan 1.052 komunitas melalui AST tanpa LLM.


## Tahap 8 — Menghapus bearer dari URL foto BMN (19 November 2026)

Basis checkpoint `378329db`. Skill Ponytail Review, Security Audit (pemeriksaan temuan terfokus) dan Security Review digunakan. Pengguna mengizinkan perbaikan dan langsung commit, dengan desain/warna/bentuk kartu/spacing tetap.

Perubahan:

- `AuthController`: URL foto pada /me/assets dan /me/dashboard tidak menyisipkan bearer. Helper assetQueryTokenParam serta capture request yang tidak lagi diperlukan dihapus; field foto tersimpan dibersihkan dari query token lama memakai helper yang sudah ada.
- `AssetResource`: seluruh foto endpoint /photo/, termasuk slot BPKB/STNK, tidak menyisipkan bearer. Helper snapshot membuang query token lama, termasuk variasi huruf besar, dan tidak memasang ulang token pada path foto (termasuk trailing slash). Serialisasi data/izin dan alur dokumen selain foto tetap.
- `AuthenticateQueryToken`: path view/download foto dikeluarkan dari dukungan query token. Akses foto tetap menggunakan auth:sanctum dan pemeriksaan modul/permission/owner/active loan yang sudah ada. `AssetPhotoController` menambahkan private/no-store dan no-referrer pada respons foto/redirect.
- `BmnPhotoImage`: satu komponen berbasis Image tanpa wrapper layout, dipakai portal BMN, slot foto dan detail/lightbox BMN. Native mengirim Authorization pada source hanya untuk origin/path foto API yang sah. Web memuat blob melalui apiClient yang sudah mengelola autentikasi; atribut image memakai blob URL tanpa bearer. Source eksternal/lokal diteruskan tanpa menambahkan kredensial. Query token lama dibersihkan sebelum permintaan foto internal.
- Blob web hanya dibuat untuk respons image JPEG/PNG/WebP/GIF dan untuk request aktif. Respons lama diabaikan; blob dibersihkan ketika sumber/sesi berganti atau komponen dilepas. Props style, ukuran, resizeMode, label dan onError diteruskan. State/authToken beserta pembacaan getToken yang tidak digunakan di BmnDetailScreen dihapus.
- Tidak membuat endpoint publik, signed token baru, store/cache global, atau dependency baru. Frontend web tetap memakai sesi cookie pada endpoint foto. Kunci bearer tidak lagi ditempatkan di URL foto yang dihasilkan.

Rilis backend perlu disertai pembaruan mobile untuk pemuat foto melalui header/blob; klien foto lama yang hanya mengandalkan query token akan ditolak.

Batas cakupan: endpoint dokumen/preview PDF dan KTP masih menggunakan mekanisme query token lama. Penghapusan mekanisme itu memerlukan migrasi pemuat dokumen tersendiri, bukan mengubah aksesnya diam-diam pada tahap foto. Tidak melakukan revoke massal token akun nyata atau memeriksa/mengubah log produksi. Kebocoran historis di proxy/log tetap needs_validation; sumber membuktikan penempatan bearer pada URL lama, bukan insiden produksi yang telah terkonfirmasi.

Verifikasi final:

- TypeScript mobile tanpa emit: **0 diagnostik**.
- Jest di sandbox: **2 suite, 11 tes lolos**, exit 0, 35,818 detik. Lima kasus BmnPhotoImage memeriksa request web/atribut tanpa bearer, header native dan origin eksternal/URL userinfo, URL lama terenkode/trailing slash, 403/MIME salah/onError, race pergantian foto/sesi, unmount dan pelepasan blob. Enam kasus slot foto yang sudah ada memastikan perilaku komponen konsumen tetap.
- PHPUnit di sandbox: **5 tes HTTP, 59 assertion lolos**, exit 0, sekitar 3 detik. Meliputi /me/assets, /me/dashboard, serializer modul, field foto legacy; query-only view/download ditolak 401; header dan session guard sah diterima; pembaca asing ditolak 403; bearer dicabut ditolak 401; borrower tidak mendapat foto dokumen pribadi dan kehilangan akses setelah return; snapshot tidak memasang ulang bearer foto.
- Pemeriksaan AST: ketiga render tree konsumen berikut props/style sama setelah rename Image -> BmnPhotoImage. portalStyles tetap identik; komponen gambar mengembalikan Image langsung sehingga tidak menambah node layout. Desain, warna, bentuk kartu, ukuran, margin/padding dan spacing dipertahankan.
- Ponytail Review pada diff final: **Lean already. Ship.** Satu pemuat foto berbasis Image/apiClient dipakai di tiga lokasi; pembacaan/state token yang mati dan helper penyisip token dihapus. Tidak menambah sistem autentikasi alternatif atau dependency.
- Security Review memeriksa sanitasi URL, pemisahan origin, lifecycle blob, cache/referrer, serta otorisasi yang tetap di backend. Ini perbaikan satu temuan, bukan klaim cakupan audit seluruh repo.
- **Browser E2E, perangkat fisik dan pengukuran piksel belum dilakukan.** Tes session guard bukan pengujian cookie/proxy produksi. Tidak memakai akun, media, broker atau kredensial nyata.

Sandbox menggunakan image lokal `bksda-security-sandbox:browser`, ID `sha256:34f1faad757152f989d334628096d8f7e1ffd80beb34e4434b70ae84c3597c54`; pull/build/install dinonaktifkan. Kedua eksekusi memakai network/IPC none, root/source/toolchain read-only, UID/GID 65534, semua capability dibuang, no-new-privileges, scratch tmpfs 256 MB, limit file 32 MB dan 1024 fd, serta timeout 90 detik. Container dihapus otomatis; tidak mempromosikan file hasil target. Tidak memasang .env, data storage nyata, home host, atau socket Docker.

Reproduksi Jest memakai perintah sandbox tahap 7 dengan daftar tes diganti menjadi `src/components/__tests__/BmnPhotoImage.test.tsx src/features/bmn/components/detail/__tests__/AssetPhotoSlotsSection.test.tsx`. Limitnya tetap 1 CPU, RAM 1536 MB tanpa swap tambahan dan 128 PID. Environment tetap PATH/HOME/TMPDIR/NODE_ENV/CI/EXPO_NO_TELEMETRY/EXPO_PUBLIC_USE_RN_FETCH yang tercantum pada tahap 7. Seluruh API/foto/credential pada fixture adalah dummy atau mock; source dan node_modules dari mobile dipasang terpisah read-only.

Reproduksi backend berikut adalah skrip Python (jalankan dengan Python 3 pada host Windows). Argumen subprocess merupakan command yang dipakai: source backend dipasang lewat allowlist read-only, vendor/toolchain dari image, DB SQLite :memory:, fake mail/storage/event dalam suite, 1 CPU, RAM 1024 MB tanpa swap tambahan dan 96 PID. Proses target dimulai dengan environment kosong melalui env -i dan hanya nilai dummy yang dituliskan di bawah:

```python
import subprocess
from pathlib import Path
root=Path('E:/bksda-superapp/backend')
args=['docker','--context','desktop-linux','run','--rm','--pull=never','--network=none','--ipc=none','--read-only','--user=65534:65534','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus=1','--memory=1024m','--memory-swap=1024m','--pids-limit=96','--ulimit','nofile=1024:1024','--ulimit','fsize=33554432:33554432','--tmpfs','/scratch:rw,nosuid,nodev,size=268435456,mode=1777']
for source in ['app','config','routes','database','tests','bootstrap/app.php','bootstrap/providers.php','composer.json','phpunit.xml']:
 args+=['--mount',f'type=bind,source={(root/source).as_posix()},target=/app/{source},readonly']
args+=['--workdir=/app','--entrypoint=/usr/bin/env','bksda-security-sandbox:browser','-i','PATH=/usr/local/bin:/usr/bin:/bin','HOME=/scratch','TMPDIR=/scratch','APP_ENV=testing','APP_KEY=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','LARAVEL_STORAGE_PATH=/scratch/storage','APP_PACKAGES_CACHE=/scratch/cache/packages.php','APP_SERVICES_CACHE=/scratch/cache/services.php','APP_CONFIG_CACHE=/scratch/cache/config.php','APP_ROUTES_CACHE=/scratch/cache/routes.php','APP_EVENTS_CACHE=/scratch/cache/events.php','VIEW_COMPILED_PATH=/scratch/views','DB_CONNECTION=sqlite','DB_DATABASE=:memory:','CACHE_STORE=array','SESSION_DRIVER=array','MAIL_MAILER=array','QUEUE_CONNECTION=sync','BROADCAST_CONNECTION=log','LOG_CHANNEL=stderr','PULSE_ENABLED=false','TELESCOPE_ENABLED=false','NIGHTWATCH_ENABLED=false','/bin/sh','-c','mkdir -p /scratch/cache /scratch/views /scratch/storage/framework/views /scratch/storage/logs && exec /usr/bin/timeout --signal=KILL 90 /usr/local/bin/php /app/vendor/bin/phpunit --configuration=/app/phpunit.xml --do-not-cache-result --no-coverage --filter="(photo|snapshots)" /app/tests/Feature/PortalPersonalSecurityTest.php']
result=subprocess.run(args)
raise SystemExit(result.returncode)
```

Atas permintaan pengguna, perubahan disimpan sebagai commit lokal, belum di-push. Progress/handoff mencatat hasil terfokus dan tindak lanjut dokumen/KTP di atas.

- Graph kode tahap 8 diperbarui setelah perubahan source/tes akhir: 15.841 node, 29.924 edge dan 1.037 komunitas melalui AST tanpa LLM.

## Pembaruan Sesi 19 November 2026 — Bagian 182 Dokumen/PDF, KTP dan Foto BMN Web

- Menghapus bearer dari URL view/download/pratinjau halaman dokumen BPKB/STNK dan KTP Surat Kuasa. Snapshot lama dibersihkan, termasuk parameter token yang dienkode, beda kapitalisasi dan berbentuk array. Middleware autentikasi query yang sudah tidak diperlukan dihapus; autentikasi Sanctum serta batas izin/pemilik/peminjam tetap berlaku. KTP selalu melalui endpoint terlindungi; tidak memakai fallback URL storage publik.
- Memperbaiki migrasi pemuat web yang belum tercakup pada checkpoint 79f2d6b0: thumbnail, detail/lightbox, pemilih aset pinjaman, aset portal dan lampiran laporan kini memakai API berautentikasi -> blob URL. URL dibatasi ke origin/path BMN API yang dikenal; HTML dan format lain ditolak; blob lama dibersihkan saat URL/sesi berubah/unmount. Buka/unduh PDF memakai blob tanpa bearer di URL atau DOM. Mobile memakai helper pemuat yang sama untuk foto/pratinjau/KTP dan mengunduh PDF lewat helper unduhan yang sudah ada.
- Log pengguna menunjukkan kasus tambahan 404 geotag. Daftar aset, pemilih pinjaman dan hero detail kini mencoba foto berikutnya ketika foto utama gagal. Prioritas foto serta label/placeholder tetap; tidak mengubah CSS, warna, bentuk kartu atau spacing. Pemeriksaan AST mengonfirmasi atribut style/className pada 12 TSX yang diedit identik terhadap basis; tidak menambah wrapper layout atau dependency.
- Verifikasi: backend PortalPersonalSecurityTest 60/60 tes, 295 assertion; mobile 3 suite, 21/21 tes; tiga regresi frontend standalone serta fixture Chromium terisolasi lolos. Browser mereproduksi raw-image 403 tanpa header, kemudian foto/pratinjau/KTP berhasil lewat blob; mencakup perubahan sesi, penolakan HTML/403, pembatasan origin, PDF buka/unduh dan cleanup popup gagal. TypeScript frontend/mobile 0 diagnostik; ESLint tiga helper/komponen frontend baru/diubah 0 warning/error. Rincian perintah dan batas sandbox ada di docs/mobile-portal-refactor.md.
- Atas permintaan eksplisit pengguna, melakukan SELECT dalam transaksi READ ONLY pada PostgreSQL lokal dan HEAD berautentikasi ke MinIO lokal dengan skrip inspeksi mandiri, tanpa menjalankan aplikasi. Dua ID yang ditunjuk memiliki referensi geotag di database; lima object key pada contoh daftar mengembalikan 404. Bucket/prefix sendiri dapat dibaca (200), sedangkan salinan path yang diperiksa tidak ada di storage lokal. Ini bukti referensi berkas tidak tersedia pada penyimpanan lokal aktif, bukan bukti pengguna belum pernah upload atau berkas produksi hilang. Tidak mengubah data, mengunduh isi foto/KTP, memulihkan berkas atau menyatakan sinkronisasi produksi selesai.
- Basis 79f2d6b0, langsung commit lokal sesuai permintaan pengguna; belum di-push. Ponytail Review: Lean already. Ship. Security Review difokuskan pada URL credential, origin/MIME, lifecycle blob serta izin backend. Pengujian bukan audit menyeluruh, E2E aplikasi penuh/perangkat fisik/build Next.js atau validasi storage produksi.
- Graph kode tahap 9 diperbarui setelah source/tes final: 15.861 node, 29.995 edge dan 1.026 komunitas melalui AST tanpa LLM.

### Tahap 9 — Reproduksi dan batas validasi

Sandbox menggunakan image lokal yang sama seperti tahap 8 (bksda-security-sandbox:browser, sha256:34f1faad757152f989d334628096d8f7e1ffd80beb34e4434b70ae84c3597c54). Tidak pull/build/install. Source, toolchain dan root read-only; UID/GID 65534; cap-drop ALL; no-new-privileges; network/IPC none; scratch tmpfs 256 MB; file 32 MB; 1024 fd; 1 CPU; timeout 90 detik. Tidak memasang .env, storage nyata, home host atau socket Docker. Tidak mempromosikan hasil target. Backend memakai SQLite :memory: dan fake storage/mail/event; browser menjalankan server dummy di loopback dalam container, tanpa akun atau berkas nyata.

Backend: gunakan skrip Python tahap 8 dengan opsi --filter="(photo|snapshots)" dihapus, sehingga seluruh PortalPersonalSecurityTest.php dijalankan. Environment allowlist dan mount allowlist tahap 8 tetap sama; RAM 1024 MB tanpa tambahan swap, 96 PID. Hasil akhir 60 tes / 295 assertion, exit 0.

Mobile: gunakan perintah tahap 7/8 dengan --runTestsByPath src/components/__tests__/BmnPhotoImage.test.tsx src/lib/files/__tests__/download.test.ts src/features/bmn/components/detail/__tests__/AssetPhotoSlotsSection.test.tsx. Source, node_modules, package.json, jest.config.js, jest.setup.js dan tsconfig.json mobile dipasang terpisah read-only di /source. RAM 1536 MB tanpa tambahan swap, 128 PID. Environment kosong diisi hanya PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_USE_RN_FETCH=1. Hasil akhir 21 tes / 3 suite, exit 0.

Frontend dan browser, perintah final yang dijalankan (PowerShell, satu baris):

```powershell
docker --context desktop-linux run --rm --pull=never --network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges --cpus=1 --memory=1536m --memory-swap=1536m --pids-limit=128 --ulimit nofile=1024:1024 --ulimit fsize=33554432:33554432 --tmpfs /scratch:rw,nosuid,nodev,size=268435456,mode=1777 --mount type=bind,source=E:/bksda-superapp/frontend/src,target=/source/src,readonly --mount type=bind,source=E:/bksda-superapp/frontend/tests,target=/source/tests,readonly --mount type=bind,source=E:/bksda-superapp/frontend/node_modules,target=/source/node_modules,readonly --workdir=/source --entrypoint=/usr/bin/env bksda-security-sandbox:browser -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 /usr/bin/timeout --signal=KILL 90 /bin/sh -c 'node tests/bmn-asset-grid.cjs && node tests/bmn-detail-ui.cjs && node tests/bmn-assets-ui.cjs && node tests/bmn-media.cjs'
```

Tiga fixture Node mencakup daftar/detail, filter Rusak Berat, fallback geotag ke foto depan, prioritas tanpa dokumen privat serta status/loading/galat; fixture Chromium memakai React terpasang dan dua modul media asli. Header API/auth-store pada fixture merupakan dummy, bukan pengujian interceptor/cookie produksi. Tidak menguji semua foto pada data produksi. Hasil final semua PASS, exit 0.

ESLint terfokus memakai dependency Linux dari image agar tidak membaca ribuan dependency lewat bind mount Windows. Eksekusi awal dengan dependency bind mount melampaui batas 90 detik; hasil yang dilaporkan berasal dari eksekusi berikut ini (exit 0, 0 warning/error):

```powershell
docker --context desktop-linux run --rm --pull=never --network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges --cpus=1 --memory=1536m --memory-swap=1536m --pids-limit=96 --ulimit nofile=1024:1024 --ulimit fsize=33554432:33554432 --tmpfs /scratch:rw,nosuid,nodev,size=268435456,mode=1777 --mount type=bind,source=E:/bksda-superapp/frontend/src,target=/frontend/src,readonly --mount type=bind,source=E:/bksda-superapp/frontend/eslint.config.mjs,target=/frontend/eslint.config.mjs,readonly --mount type=bind,source=E:/bksda-superapp/frontend/package.json,target=/frontend/package.json,readonly --workdir=/frontend --entrypoint=/usr/bin/env bksda-security-sandbox:browser -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 /usr/bin/timeout --signal=KILL 90 /usr/local/bin/node node_modules/eslint/bin/eslint.js --no-cache --max-warnings=0 src/components/BmnMediaImage.tsx src/lib/bmn-media.ts src/app/bmn/_lib/asset-photos.ts
```

TypeScript frontend dan mobile diperiksa tanpa emit melalui compiler API lokal: getParsedCommandLineOfConfigFile dengan noEmit=true/incremental=false, lalu getPreEmitDiagnostics(createProgram(...)); tidak menjalankan aplikasi atau konfigurasi build. Keduanya 0 diagnostik.

Pemeriksaan metadata database/storage nyata dilakukan terpisah setelah pengguna secara eksplisit meminta memeriksa datanya. Skrip mandiri memakai PDO PostgreSQL, BEGIN TRANSACTION READ ONLY, statement_timeout=5000ms, SELECT kolom identitas aset/path foto untuk ID yang disebutkan dan daftar Rusak Berat, kemudian ROLLBACK. HEAD object MinIO dibatasi localhost, tanpa redirect/proxy, connect timeout 2 detik dan total 4 detik; pemeriksaan bucket/prefix memakai ListObjectsV2 max-keys=1 dan timeout 5 detik. Tidak membaca isi objek atau tabel profil/KTP, tidak mengubah database/storage, dan tidak merekam kredensial. Hasil lokal tidak disamakan dengan situs produksi yang ditautkan pengguna. Pemulihan backup/sinkronisasi atau upload ulang belum dilakukan.

## Pembaruan Sesi 19 November 2026 — Bagian 183 RustFS Produksi dan Sinkronisasi BMN Lokal

- Koreksi istilah Bagian 182/tahap 9: layanan yang dipakai adalah RustFS, dikonfirmasi dari image/container lokal serta produksi. Pemeriksaan sebelumnya memakai protokol S3, bukan bukti layanan MinIO. Tidak mengganti produk penyimpanan.
- Backup database lokal dibuat dan katalog pg_restore tervalidasi sebelum perubahan. Sebanyak 14.762 baris dari 17 tabel BMN produksi digabungkan secara transaksional ke lokal melalui upsert, dengan seluruh FK tetap aktif. Simulasi ROLLBACK lolos sebelum COMMIT; tidak melakukan TRUNCATE/CASCADE atau menyalin akun/kredensial pengguna produksi. Identitas relasi cocok tanpa remap. Checksum kanonis setiap baris PostgreSQL sumber/lokal identik (0 perbedaan); 13 baris khusus lokal dipertahankan (1 peminjaman, 10 riwayat aset, 2 surat kuasa). Tidak ada aset dengan pinjaman aktif ganda. Checksum akun, pegawai dan folder Drive lokal tidak berubah.
- Menyalin 77 objek BMN, 61.697.731 byte, dari RustFS produksi ke RustFS lokal melalui S3 di dalam tunnel SSH dengan host key yang diverifikasi. MIME dipertahankan, checksum/ukuran diverifikasi, dan objek khusus lokal dipertahankan. Manifest produksi setelah operasi identik; tidak mengubah/menghapus berkas BMN produksi. Folder rollback/manifest/backup hanya lokal, diabaikan Git, dengan ACL pengguna Windows saat ini dan SYSTEM: backups/bmn-sync-20261119-01/.
- Foto P.C Unit NUP 31 ada di produksi dan kini HEAD lokal 200. Lap Top NUP 4 memiliki catatan unggah 29 Oktober 2026, tetapi object key tersebut 404 pada produksi/lokal, tidak ada pada folder produksi lain untuk laptop itu atau dua arsip RustFS yang tersedia. Riwayat unggah tidak dibantah; penyebab hilangnya objek historis belum terbukti. Tidak menggantinya dengan foto/tautan lama secara otomatis.
- Kebijakan bucket wildcard public-read diganti pada RustFS lokal dan produksi dengan allowlist CMS/public serta foto profil yang dikenal. Seluruh namespace BMN/foto/dokumen/KTP/surat tugas tidak diizinkan untuk pembaca anonim. Kebijakan lama disimpan untuk rollback. Verifikasi: HEAD anonim foto BMN yang tersedia 403, HEAD berautentikasi 200; tiga foto profil publik produksi tetap HEAD 200.
- Kredensial RustFS produksi terbukti sama dengan default repository lalu dirotasi ke nilai acak. Konfigurasi disimpan pada env aplikasi Dokploy dan file env Compose, dengan pemeriksaan perubahan bersamaan serta rollback. Empat layanan yang memakai pengaturan itu direkreasi menggunakan image yang sama tanpa build/pull; tidak ada migrasi tertunda atau job aktif sebelum operasi. Kredensial baru HEAD 200, kredensial lama 403, kebijakan bucket tetap sama, seluruh tiga konsumen berkas cocok, dan /api/health melalui jaringan layanan 200. Kredensial baru tidak dicetak atau dimasukkan ke Git. Pemeriksaan HEAD domain publik dari klien otomatis mendapat 403 dengan header Cloudflare; ini bukan bukti browser produksi atau seluruh rute publik telah tervalidasi.
- Kode storage:setup kini memasang allowlist yang sama, mengembalikan status gagal pada audit drift/gagal PUT policy, serta tidak lagi menganggap bucket wildcard public-read sebagai kondisi aman. Compose Dokploy mewajibkan RUSTFS_PASSWORD, tanpa fallback password produksi. Compose prod alternatif sudah mewajibkannya. RustFS/API/console dan pgAdmin lokal dibatasi ke localhost; healthcheck RustFS memakai /health/ready, bukan endpoint lama /minio/health/ready. Container lokal sehat dan volume RustFS tetap sama.
- Unggahan foto biasa/geotag menghasilkan URL API terlindungi. Penggantian memakai nama unik, memeriksa hasil penyimpanan sebelum mengubah referensi, dan baru menghapus foto lama sesudah referensi/riwayat berhasil disimpan. Ini menutup risiko penghapusan foto lama sebelum penulisan pengganti berhasil; tidak mengklaimnya sebagai penyebab pasti kasus historis. Tidak mengubah desain, warna, bentuk kartu atau spacing.
- Pengujian sandbox final: 63 tes backend (337 assertion) lolos, mencakup policy publik/privat, batas akses/token, URL unggahan privat, penggantian berhasil serta penolakan penulisan yang mempertahankan foto lama untuk kedua endpoint. Ketiga konfigurasi Compose lolos render dummy; dua konfigurasi produksi menolak password storage yang kosong. Tidak ada dependency baru. Pengujian frontend/mobile sebelumnya tidak diulang karena source-nya tidak berubah pada tahap ini; bukan klaim audit penuh atau build aplikasi penuh.
- Basis 8e0dbac1; kode disiapkan pada codex/portal-security-pentest untuk checkpoint/PR ke production-server. Tidak melakukan merge PR atau mengganti image aplikasi dengan kode branch kerja tanpa konfirmasi eksplisit. Pembatasan bucket, rotasi kredensial dan sinkronisasi lokal di atas sudah diterapkan terpisah sebagai operasi yang diminta pengguna.
- Graph kode tahap 10 diperbarui setelah source/tes final: 15.871 node, 30.012 edge dan 1.038 komunitas, AST tanpa LLM.

### Tahap 10 — Batas reproduksi dan rollback

Pengujian terfokus menggunakan image/allowlist mount/environment dan isolasi backend tahap 8/9 yang sama. Perintah final berikut menjalankan PortalPersonalSecurityTest.php dan StorageBucketPolicyTest.php (63 tes, 337 assertion; exit 0):

```powershell
@'
import subprocess
from pathlib import Path
root=Path('E:/bksda-superapp/backend')
args=['docker','--context','desktop-linux','run','--rm','--pull=never','--network=none','--ipc=none','--read-only','--user=65534:65534','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus=1','--memory=1024m','--memory-swap=1024m','--pids-limit=96','--ulimit','nofile=1024:1024','--ulimit','fsize=33554432:33554432','--tmpfs','/scratch:rw,nosuid,nodev,size=268435456,mode=1777']
for source in ['app','config','routes','database','tests','bootstrap/app.php','bootstrap/providers.php','composer.json','phpunit.xml']:
 args+=['--mount',f'type=bind,source={(root/source).as_posix()},target=/app/{source},readonly']
args+=['--workdir=/app','--entrypoint=/usr/bin/env','bksda-security-sandbox:browser','-i','PATH=/usr/local/bin:/usr/bin:/bin','HOME=/scratch','TMPDIR=/scratch','APP_ENV=testing','APP_KEY=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=','LARAVEL_STORAGE_PATH=/scratch/storage','APP_PACKAGES_CACHE=/scratch/cache/packages.php','APP_SERVICES_CACHE=/scratch/cache/services.php','APP_CONFIG_CACHE=/scratch/cache/config.php','APP_ROUTES_CACHE=/scratch/cache/routes.php','APP_EVENTS_CACHE=/scratch/cache/events.php','VIEW_COMPILED_PATH=/scratch/views','DB_CONNECTION=sqlite','DB_DATABASE=:memory:','CACHE_STORE=array','SESSION_DRIVER=array','MAIL_MAILER=array','QUEUE_CONNECTION=sync','BROADCAST_CONNECTION=log','LOG_CHANNEL=stderr','PULSE_ENABLED=false','TELESCOPE_ENABLED=false','NIGHTWATCH_ENABLED=false','/bin/sh','-c','mkdir -p /scratch/cache /scratch/views /scratch/storage/framework/views /scratch/storage/logs && exec /usr/bin/timeout --signal=KILL 90 /usr/local/bin/php /app/vendor/bin/phpunit --configuration=/app/phpunit.xml --do-not-cache-result --no-coverage /app/tests/Feature/PortalPersonalSecurityTest.php /app/tests/Unit/StorageBucketPolicyTest.php']
result=subprocess.run(args)
raise SystemExit(result.returncode)
'@ | python -
```

Batasnya tetap network/IPC none, source/toolchain/root read-only, UID/GID 65534, cap-drop ALL, no-new-privileges, scratch tmpfs 256 MB, 1 CPU, RAM 1024 MB, PID 96, file 32 MB, 1024 fd dan timeout 90 detik. Semua fixture tes adalah dummy; tidak memasang .env/data produksi ke sandbox. Tidak mengunduh dependency. Renderer Compose di luar aplikasi hanya memproses konfigurasi dengan env dummy dan --no-env-resolution; tidak memulai layanan untuk pengujian konfigurasi.

Operasi data/konfigurasi nyata di atas dilakukan atas permintaan eksplisit pengguna, terpisah dari pengujian dummy. Pembacaan sumber memakai SSH dengan RejectPolicy/known_hosts, SQL SELECT, S3 LIST/GET/HEAD dan volume metadata. Penggabungan lokal memakai FK aktif, lock_timeout 5 detik dan statement_timeout 45 detik. Setiap baris sumber dicocokkan dengan md5(to_jsonb(row)::text) PostgreSQL setelah import untuk memverifikasi tipe/nilai, termasuk angka desimal. Skrip satu kali di direktori backup tidak memuat kredensial literal baru; tidak menjalankan ulang skrip restore lama yang menimpa volume atau basis data lain.

Artefak rollback yang sensitif berada di direktori backup lokal ber-ACL terbatas dan dilarang masuk Git: local-before.dump, local-bmn-before.json, manifest/catatan verifikasi, bucket-policy-before.json per lingkungan, konfigurasi Dokploy/env sebelum dan sesudah rotasi. Nilai kredensial tidak dicatat pada dokumen ini. Pemulihan backup database penuh memengaruhi seluruh database lokal, jadi jangan menjalankannya untuk membatalkan satu tabel tanpa meninjau kebutuhan pemulihan.

Rotasi produksi memperbarui hanya pengaturan kredensial penyimpanan pada record aplikasi Dokploy serta file env Compose. Candidate env diverifikasi lewat docker compose config sebelum diterapkan; tidak ada migrasi pending, queue pending/reserved 0. Setelah restart dengan --no-build --pull never, verifikasi storage, policy, semua konsumen berkas dan API dilakukan; konfigurasi lama tersedia untuk rollback jika tahap itu gagal. Candidate env sementara dibersihkan setelah sukses. Database BMN/akun produksi dan isi objek produksi tidak dimutasi oleh sinkronisasi.

Perbaikan kode aplikasi (termasuk URL tanpa bearer dari tahap 8/9 dan ketahanan penggantian unggahan tahap 10) memerlukan rilis branch kerja. Aturan handoff yang aktif: jangan merge PR ke production-server tanpa konfirmasi eksplisit pengguna. Perubahan policy/credential yang sudah aktif tidak disamakan dengan deployment kode aplikasi. Tidak menjanjikan foto Lap Top NUP 4 dapat dipulihkan tanpa sumber berkas yang valid.

## Pembaruan Sesi 19 November 2026 — Bagian 184 Thumbnail Daftar BMN 100 Aset

- Log pengguna membedakan dua kasus: sejumlah path foto memang 404, sedangkan foto P.C Unit NUP 23 tersedia di detail tetapi timeout 20 detik di daftar per_page=100. BmnMediaImage memulai fetch API seluruh gambar pada mount, sehingga loading=lazy pada img tidak membatasi pengambilan blob berautentikasi dan permintaan dapat mengantre pada server development.
- Pemuat kini menghormati loading=lazy melalui IntersectionObserver bawaan dengan rootMargin 150px. Blob baru diambil saat gambar mendekati viewport; gambar eager/pratinjau/lampiran cetak tetap mengikuti mode semula. Tidak menambah dependency, antrean custom, wrapper atau perubahan stylesheet/card/spacing.
- AbortController diteruskan ke Axios dan dibatalkan saat URL/sesi berubah atau komponen unmount. Respons usang diabaikan dan blob tetap dibersihkan. Permintaan yang dibatalkan sengaja tidak lagi menghasilkan warning development. Validasi origin/path/MIME serta autentikasi tetap sama; tidak mengembalikan token ke URL atau membuka bucket.
- Saat foto terlindungi masih memuat, alt kosong sementara dan aria-busy mencegah teks/ikon gambar rusak muncul pada slot thumbnail. Alt semula kembali setelah selesai. Callback gagal tetap bekerja melalui React 19, sehingga foto 404 bisa mencoba kandidat berikutnya atau menampilkan placeholder. Error jaringan/404 nyata tidak disamarkan sebagai keberhasilan.
- Empat fixture frontend (tiga Node dan satu Chromium terisolasi) lolos. Fixture browser memakai runtime React 19 dari Next yang terpasang: menguji 100 kartu, kartu luar viewport belum mengirim fetch, kartu terakhir mulai mengambil setelah scroll, serta abort request lambat saat view dilepas tanpa callback gagal palsu. Uji sebelumnya untuk session/blob, 403/HTML, KTP/PDF, origin, buka/unduh tetap lolos.
- Delapan tes cache/sesi dengan modul API/auth-store asli dan adapter Axios dummy juga lolos. TypeScript frontend 0 diagnostik; ESLint helper/komponen terfokus 0 warning/error. Semua runtime tes berada di sandbox tahap 9, network none/loopback dummy, source/toolchain/root read-only dan batas CPU/RAM/PID/file/waktu. Tidak memakai login atau berkas pribadi nyata untuk tes browser. Source backend/mobile tidak berubah pada tahap ini; tes backend 63/337 tahap 10 tidak diulang.
- Basis 7ecda7cb, langsung checkpoint pada branch kerja dan disertakan ke persiapan PR production-server. Pembatasan/rotasi RustFS serta import lokal tahap 10 tetap aktif; patch aplikasi ini belum disamakan dengan deployment produksi. Foto yang tidak tersedia pada sumber produksi tetap belum dipulihkan. Pengguna perlu memuat ulang tab dev untuk melepaskan request lama yang sudah berjalan sebelum perbaikan.
- Graph kode tahap 11 diperbarui setelah source/tes final: 15.875 node, 30.016 edge dan 1.032 komunitas melalui AST tanpa LLM.

### Tahap 11 — Reproduksi pengujian thumbnail

Perintah frontend/browser sama dengan tahap 9. Fixture bmn-media.cjs kini membaca React/ReactDOM/Scheduler compiled dari Next, memuat modul pemuat media asli dan menjalankan server HTTP dummy di loopback container. Tes 100 kartu menghitung pemanggilan API sebelum scroll (batas viewport awal maksimal 36 dari 100), memastikan kartu ke-100 tidak memiliki src dan masih aria-busy sebelum scroll, lalu memastikan blob terpasang setelah scroll. Server menahan respons dummy lambat untuk memeriksa pembatalan koneksi pada unmount. Tidak menjalankan server development bersama atau membaca sesi browser pengguna.

Perintah regresi cache/sesi (8/8 lolos, tanpa HTTP transport):

```powershell
docker --context desktop-linux run --rm --pull=never --network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges --cpus=1 --memory=1536m --memory-swap=1536m --pids-limit=128 --ulimit nofile=1024:1024 --ulimit fsize=33554432:33554432 --tmpfs /scratch:rw,nosuid,nodev,size=268435456,mode=1777 --mount type=bind,source=E:/bksda-superapp/frontend/src,target=/source/src,readonly --mount type=bind,source=E:/bksda-superapp/frontend/tests,target=/source/tests,readonly --mount type=bind,source=E:/bksda-superapp/frontend/node_modules,target=/source/node_modules,readonly --workdir=/source --entrypoint=/usr/bin/env bksda-security-sandbox:browser -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 /usr/bin/timeout --signal=KILL 90 /bin/sh -c 'node tests/cache-security.cjs'
```

Image, allowlist mount dan env, root/source/toolchain read-only, UID/GID 65534, network/IPC none, scratch 256 MB, 1 CPU, RAM 1536 MB, PID 128, file 32 MB, 1024 fd dan timeout 90 detik tetap mengikuti tahap 9. Tidak menjalankan build Next.js penuh atau E2E akun nyata. Kelulusan fixture viewport membuktikan permintaan offscreen ditunda, bukan menjamin semua berkas yang hilang dapat dimuat atau seluruh kondisi jaringan tidak bisa timeout.


## Pembaruan Sesi 19 November 2026 — Bagian 185 Ketersediaan Foto BMN pada Daftar dan Detail

- Log lanjutan pada daftar per_page=100 berisi 404 geotag nyata, berbeda dari timeout yang diperbaiki pada tahap 11. Referensi di database bukan bukti objek masih ada. Detail kini memeriksa keberadaan geotag pada disk aktif dan mengirim metadata true/false/null; kegagalan storage atau fallback eksternal tetap unknown, tanpa menghapus referensi/riwayat.
- Daftar memeriksa enam slot foto publik BMN melalui satu pemanggilan inventaris prefix bmn-photos per respons, bukan satu HEAD untuk setiap kartu. Resource hanya menyertakan flag boolean untuk path yang diperiksa pada aset yang sudah diotorisasi; tidak membocorkan daftar object key. Jika inventaris gagal, metadata tidak disertakan dan perilaku pemuatan semula tetap berlaku. Tidak menambah cache inventaris, kolom database, migrasi, dependency atau layanan.
- Pemilih foto melewati kandidat dengan flag false sebelum memasang image loader, lalu mencoba foto berikutnya atau placeholder yang ada. Ini menghentikan permintaan yang sudah diketahui akan 404, bukan menyembunyikan error jaringan. Foto hilang tidak dipulihkan otomatis dan kondisi berubah setelah pemeriksaan masih dapat menghasilkan error pemuatan.
- Detail tidak lagi menulis Tersedia/Terverifikasi hanya karena path terisi. Status tersedia, tombol lihat/unduh dan hapus foto menunggu gambar berhasil dimuat. Geotag yang diketahui hilang tidak dipasang sebagai hero/lightbox; slot hilang/gagal memakai kontrol unggah yang sudah ada dengan batas izin semula, tanpa tombol hapus. Jumlah referensi dilabeli Foto tercatat. Setelah unggah/penghapusan, cache GET dibersihkan serta query detail dan daftar dimuat ulang agar flag lama tidak menetap.
- Warna, bentuk kartu, struktur layout, stylesheet dan spacing dipertahankan; status memuat/gagal memakai token teks yang ada. Ponytail Review pada diff: Lean already. Ship. Peninjauan keamanan terfokus memastikan metadata hanya pada rute berotorisasi, tidak menambahkan token ke URL, tidak membuka bucket dan tidak memutasi referensi saat pemeriksaan gagal.
- Verifikasi sandbox: 67 tes backend, 360 assertion lolos. Mencakup geotag hilang/ada/hilang lagi tanpa penghapusan referensi, fallback eksternal dan storage gagal; daftar 100 aset memanggil inventaris tepat sekali tanpa exists per kartu, serta gagal inventaris tidak mengklaim semua foto hilang. Empat fixture frontend lolos, termasuk placeholder tanpa image loader untuk flag false, fallback foto, status decode, kontrol unggah/hapus dan regresi Chromium viewport/auth/blob/PDF. Chromium sempat crash saat newPage pada percobaan awal; pengulangan perintah yang sama berhasil. TypeScript frontend 0 diagnostik; ESLint source frontend yang berubah 0 warning/error. Mobile tidak berubah dan tes mobile tidak diulang; bukan validasi build Next.js penuh, E2E akun nyata atau perangkat fisik.
- Basis 570dc782; langsung checkpoint dan persiapan draft PR branch codex/portal-security-pentest ke production-server. Branch juga membawa checkpoint portal mobile yang belum dirilis. Belum merge/deploy kode aplikasi; operasi RustFS dan sinkronisasi BMN tahap 10 tetap terpisah. Muat ulang halaman lokal untuk mengambil metadata yang baru.
- Graph kode tahap 12 diperbarui setelah source/tes final: 15.885 node, 30.038 edge dan 1.055 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 186 Pembedaan Status Foto pada Daftar BMN

- Placeholder daftar kini membedakan Belum ada foto (tanpa kandidat/referensi foto yang tersedia), Berkas foto tidak ditemukan (storage menyatakan berkas yang tercatat tidak ada), dan Foto tidak dapat dimuat (kandidat foto masih ada tetapi percobaan pemuatannya gagal). Tidak menyamakan berkas hilang dengan bukti pengguna belum pernah mengunggah.
- Status gagal diperhitungkan terhadap kandidat pada data aset saat ini, sehingga riwayat kegagalan sebelumnya tidak memberi label error pada aset yang referensi fotonya sudah kosong. Pemilihan foto berikutnya, pemuatan lazy dan penghindaran request untuk path yang diketahui hilang tetap berlaku. Tidak mengubah warna, bentuk kartu, spacing, stylesheet, API, database atau izin.
- Fixture bmn-asset-grid.cjs di sandbox jaringan none lolos, mencakup tiga label, perubahan referensi setelah gagal, kandidat berikutnya serta tidak memasang image loader untuk berkas hilang. ESLint terfokus 0 warning/error. Tidak menjalankan ulang backend/mobile/full build atau mengklaim validasi browser/piksel baru untuk perubahan teks ini. Basis 2bd4991b, checkpoint diteruskan ke draft PR #606; belum merge/deploy.

- Graph kode tahap 13 diperbarui: 15.888 node, 30.041 edge dan 1.041 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 187 Isolasi Sesi dan Respons Async Portal Mobile

- Navigator utama memakai key berdasarkan ID akun dan pegawai yang terhubung. Pergantian identitas melepaskan seluruh tampilan beserta state aset, cuti, SPT, dashboard, notifikasi dan modal akun sebelumnya. Pembaruan profil/token/akses dengan identitas yang sama mempertahankan instance navigasi dan tab. Form keamanan wajib juga di-key menurut akun. Ini menangani data lama setelah identitas /me berubah; tidak mengklaim cookie browser menjadi sesi akun terpisah per tab.
- Lima pemuat personal memakai penanda request terpisah agar respons sukses/gagal yang lebih lama tidak menimpa hasil baru. Perubahan eligibility saldo menginvalidasi hasil saldo lama. Dashboard ringkas dan refresh notifikasi memakai batas yang sama; callback yang ditahan setelah unmount tidak memulai request baru, dan aksi baca notifikasi yang selesai setelah unmount tidak melanjutkan navigasi. Fallback kegagalan yang sudah ada dan pemisahan aset/pinjaman dipertahankan.
- Pratinjau SPT dipindah ke usePortalAssignmentPreview yang konkret, mengikuti pola hook aksi cuti. Penutupan, pemilihan surat lain dan unmount menginvalidasi detail tertunda; kegagalan detail mempertahankan ringkasan surat terpilih. Modal, data, urutan render dan handler cetak yang ada tetap. Tidak menambah framework async, store, dependency atau aturan otorisasi baru.
- PortalAuthSecurityTest diperbarui ke Authorization header untuk pengujian dua mode kedaluwarsa dan penonaktifan akun. Request dengan bearer hanya pada query URL tetap wajib 401. Seluruh 39 tes auth/upload kini lolos dengan 1.048 assertion; tidak membuka kembali autentikasi melalui URL dan tidak mengubah source endpoint produksi.
- Regresi mobile final: 25 tes dalam lima suite lolos melalui batch sandbox terpisah (21 tes pemuat/dashboard/notifikasi/pratinjau dan 4 tes navigasi). Mencakup respons terbalik sukses/gagal, saldo menjadi ineligible, penutupan/ganti pilihan SPT, unmount, pergantian akun/pegawai dan persistensi saat profil biasa diperbarui. Tes navigasi mengisolasi komponen native stack/form anak dan memakai siklus hidup React asli; bukan validasi navigator native atau E2E antartab browser. Batch awal mencapai timeout 90 detik; pemecahan batch dan isolasi dependensi navigasi menghasilkan run terfokus yang selesai. Tes SPT diulang setelah cleanup akhir dan lolos 4/4.
- TypeScript mobile tanpa emit 0 diagnostik. ESLint terfokus pada enam berkas source mobile yang disentuh 0 warning/error dengan resolver Node di konfigurasi sementara sandbox; aturan import/no-unresolved dinonaktifkan pada run ini karena alias diperiksa terpisah oleh TypeScript. Resolver TypeScript Expo penuh terhalang native binding unrs-resolver Linux yang tidak tersedia pada dependency host Windows; tidak memasang dependency atau menyatakan lint penuh berhasil. Batas sandbox tetap mengikuti tahap 7: image lokal, network/IPC none, env allowlist, root/source/toolchain read-only, user non-root serta batas CPU/RAM/PID/file/disk/waktu. File konfigurasi sementara hanya di scratch dan dibuang bersama container.
- Perbandingan AST memastikan seluruh atribut style/className pada PortalDashboardScreen, PortalNotifications dan RootNavigation identik terhadap basis 330d6d75. portalStyles, tema/token, header, bottom nav, warna, bentuk kartu dan spacing tidak diubah. Tiga style tidak terpakai dari review belum dihapus pada tahap ini. Build penuh, browser/piksel/perangkat fisik tidak dijalankan.
- Basis 330d6d75. Pengguna menyetujui checkpoint Bagian 187 untuk commit lokal. Draft PR #606 belum memuat tahap ini; belum push/merge/deploy atau mengubah database/storage nyata.


### Tahap 14 — Reproduksi validasi isolasi sesi / async

Gunakan perintah Docker Jest pada Tahap 7 dengan image/mount/env/limit yang sama. Ganti daftar setelah --runTestsByPath untuk batch pertama dengan:

```text
src/features/dashboard/__tests__/usePortalData.test.tsx
src/features/dashboard/__tests__/useMobileDashboard.test.tsx
src/features/dashboard/__tests__/PortalNotifications.test.tsx
src/features/dashboard/__tests__/usePortalAssignmentPreview.test.tsx
```

Batch kedua hanya src/navigation/__tests__/index.test.tsx. Setelah cleanup hook akhir, ulangi hanya usePortalAssignmentPreview.test.tsx. Hasil: 21/21, 4/4 dan 4/4 (pengulangan, bukan tambahan jumlah tes). Mock navigator/form anak menguji pemilihan layar dan pergantian instance React; implementasi native navigator tidak dijalankan.

Gunakan runner PHPUnit sandbox Tahap 8/10 dengan argumen target /app/tests/Feature/PortalAuthSecurityTest.php /app/tests/Feature/PortalUploadSecurityTest.php tanpa filter. Input akun, foto, PDF, cookie dan bearer seluruhnya dummy; hasil 39/39 tes, 1048 assertion.

Lint portabel menggunakan konfigurasi Expo asli ditambah override sementara berikut di /scratch/eslint.config.cjs. NODE_PATH=/frontend/node_modules serta NAPI_RS_ENFORCE_VERSION_CHECK=1 adalah tambahan allowlist env nonrahasia pada runner; source konfigurasi repository tidak diubah. Pemeriksaan resolusi alias/import dilakukan oleh compiler TypeScript secara terpisah, bukan oleh override ini.

```js
module.exports = [...require("/source/eslint.config.js"), {
  settings: { "import/resolver": "node" },
  rules: { "import/no-unresolved": "off" },
}];
```

ESLint --no-cache --max-warnings=0 memeriksa src/navigation/index.tsx serta PortalDashboardScreen.tsx, PortalNotifications.tsx, usePortalData.ts, useMobileDashboard.ts dan usePortalAssignmentPreview.ts di src/features/dashboard. Hasil 0 warning/error. Run konfigurasi Expo penuh pada Linux terhenti karena native binding unrs-resolver tidak tersedia; hasil portabel ini tidak menggantikannya. Tidak memasang ulang node_modules atau mengubah lockfile untuk mengatasi perbedaan OS.

- Graph kode tahap 14 diperbarui setelah source/tes final: 15.898 node, 30.058 edge dan 1.047 komunitas, AST tanpa LLM.

- Checkpoint disetujui pengguna: isolasi akun/pegawai, penolakan respons async lama, pratinjau SPT dan kontrak tes header. Hasil verifikasi 25 tes mobile serta 39 tes backend tetap berlaku; source tidak berubah setelah run final. Batas lint penuh Expo/Linux tetap dicatat. Pengecualian detector overused-font=inter dipersistenkan hanya untuk mobile/src/features/dashboard/PortalDashboardScreen.tsx di .impeccable/config.json, karena font yang sudah ada dipertahankan sesuai lingkup desain; tidak mematikan aturan atau pemeriksaan file lainnya.


## Pembaruan Sesi 19 November 2026 — Bagian 188 Review Lanjutan Portal Mobile: Berkas, Notifikasi dan Foto

- Review terfokus dengan ponytail-review, security-audit (guidance) dan security-review pada basis 8aa6ad31. Cakupan: unduh/buka/bagikan/cetak, setup 2FA, refresh/aksi notifikasi serta pemilih foto aset portal. Temuan isolasi state/pratinjau SPT dari Bagian 187 tidak dilaporkan ulang. Ini bukan audit seluruh codebase, pengujian akun nyata atau pemeriksaan deployment; source aplikasi dan desain tidak diubah.
- P2, risiko privasi klien: mobile/src/lib/files/download.ts:120-155 membandingkan generasi sesi hanya pada kegagalan 401, lalu tetap mengembalikan unduhan sukses dari sesi lama. mobile/src/components/PratinjauSuratTugasModal.tsx:487-503 meneruskan hasil ke openFile tanpa pemeriksaan sesi/lifecycle. Harness menjalankan helper unduh asli dan handler cetak yang diekstrak dari AST: request dummy A sudah dimulai, generasi sesi diganti ke B, respons 200 diselesaikan, dan panggilan openFile untuk URI A tetap tercatat pada generasi B. Ini membuktikan kelanjutan aksi global klien; tidak membuktikan bypass otorisasi backend, pencurian bearer atau bahwa aplikasi OS nyata menampilkan dokumen kepada B. Syaratnya unduhan sah dari sesi sebelumnya masih tertunda saat sesi berubah. Perbaikan minimum yang disarankan: ikat hasil unduhan dan aksi open/share ke sesi/instance yang memulainya, serta bersihkan hasil yang sudah usang. Pembatalan SDK/dialog pada perangkat fisik masih memerlukan validasi.
- P2, perilaku notifikasi: mobile/src/features/dashboard/PortalNotifications.tsx:18-47 memakai versi untuk sesama refresh, tetapi markRead tidak menginvalidasi refresh yang mendahuluinya. Dengan hook React asli, snapshot GET ditunda; markRead sukses mengubah unread 1 menjadi 0 dan mengisi read_at; snapshot lama lalu mengembalikan unread 1 dan read_at null. Backend tidak dibuktikan membatalkan status baca; ini pembalikan state klien. Saran: invalidasi snapshot yang mendahului aksi baca dan muat ulang hitungan secara terurut setelah aksi sukses.
- P2, perilaku foto BMN: mobile/src/features/dashboard/PortalAssetsView.tsx:225-226,400-401 menyimpan kegagalan berdasarkan ID aset + mode tampilan. Render komponen asli membuktikan bahwa foto versi v=1 yang sudah gagal membuat URL baru v=2 pada aset yang sama tidak memasang BmnPhotoImage dan tetap diberi label Belum ada foto. getPrimaryAssetPhoto juga selalu memilih kandidat pertama tanpa menerima daftar URL gagal. Saran: catat kegagalan per URL/versi, coba kandidat berikutnya dan bedakan kegagalan muat dari foto kosong; desain kartu tetap dapat dipertahankan.
- Ponytail: mobile/src/features/dashboard/portalStyles.ts:944-961 masih memiliki tiga style tanpa pemakai (ajukanCutiQuickBtn, ajukanCutiQuickText, leaveAlasanText). Ini tindak lanjut lama, bukan tiga temuan baru. delete: hapus definisi tersebut tanpa pengganti; net: -18 lines possible. Tidak diterapkan pada review ini. Pengecualian font Inter yang sudah dipersistenkan tetap; tidak merombak warna, bentuk kartu atau spacing.
- Validasi: empat suite yang sudah ada (download, share, documentHtml, PortalNotifications) lolos 20/20 tes, exit 0, 41,192 detik. Tiga reproduksi tambahan di memori juga lolos assertion untuk hasil bermasalah di atas. Kelulusan tes lama tidak menutup ketiga skenario baru; tes regresi untuk perbaikan nantinya perlu memuat kondisi tersebut. Seluruh eksekusi berada di sandbox dummy tahap 7: network/IPC none, env allowlist, root/source/toolchain read-only, user non-root, scratch tmpfs dan batas resource/waktu. Tidak membuat berkas pribadi, membuka dialog OS atau menghubungi API/storage nyata. Tidak menjalankan ulang backend, seluruh suite mobile, build, browser E2E atau perangkat fisik.
- Sesuai permintaan pengguna, hasil review dan progres disimpan sebagai commit lokal dengan basis 8aa6ad31. Commit tahap ini hanya dokumentasi; source, tes, dependency, konfigurasi dan graph kode tidak berubah. Belum push/merge/deploy. Urutan tindak lanjut: hentikan unduhan/aksi berkas dari sesi usang, sinkronkan refresh dengan markRead, lalu perbaiki pemulihan foto dan bersihkan style mati.


### Review 188 — Reproduksi dan batas bukti

Jalankan runner Jest sandbox Tahap 7 dengan --runTestsByPath berikut (image dan seluruh batas/mount/env tetap):

```text
src/lib/files/__tests__/download.test.ts
src/lib/files/__tests__/share.test.ts
src/lib/files/__tests__/documentHtml.test.ts
src/features/dashboard/__tests__/PortalNotifications.test.tsx
```

Harness tambahan menggunakan Node + TypeScript transpileModule di container yang sama, memasang hanya mobile/src serta mobile/node_modules read-only, dengan timeout 90 detik. Source/helper dipanggil melalui VM dengan import mock allowlist; React/react-test-renderer memakai runtime terpasang. Skrip dikirim lewat stdin, tidak disimpan ke target dan tidak mempromosikan artefak hasil target. Input serta assertion reproduksi:

1. Unduhan: fake cache file:///dummy-cache/, token dummy-A, generasi awal 1. downloadAsync ditahan sampai request berheader dummy-A dimulai. Panggil handler handlePrint asli dari AST PratinjauSuratTugasModal, ubah generasi menjadi 2 (sesi B), lalu selesaikan download dengan status 200/application/pdf. openFile mock mencatat satu panggilan pada generasi 2 untuk file:///dummy-cache/surat-tugas/ST-DUMMY-A.pdf. Tidak menulis file atau menjalankan file opener native. Harapan perbaikan: hasil usang ditolak dan tidak ada open/share dari instance lama.
2. Notifikasi: muat item dummy id 1, read_at null, unread_count 1. Mulai refresh yang ditahan, selesaikan markRead dengan unread_count 0, pastikan read_at terisi. Selesaikan refresh tertunda dengan snapshot awal; hasil bermasalah read_at null dan unread_count 1. Harapan perbaikan: snapshot sebelum aksi tidak mengembalikan status baca/hitungan lama.
3. Foto: render PortalAssetsView grid dengan aset dummy dan foto depan v=1, kemudian gunakan failedBmnThumbs['aset-grid-dummy']=true. Render ulang aset yang sama dengan URL foto v=2. Elemen BmnPhotoImage tetap tidak terpasang, dan teks Belum ada foto ditemukan. Komponen tampilan/helper asli dipakai; komponen native/icon/card diganti elemen dummy. Ini bukti pemilihan render, bukan bukti kegagalan jaringan atau hilangnya objek foto.


## Pembaruan Sesi 19 November 2026 — Bagian 189 Perbaikan Berkas Lintas Sesi, Notifikasi dan Foto Portal Mobile

- Menangani tiga temuan review Bagian 188 pada basis 4f3605a4. Desain, warna, bentuk kartu dan spacing dipertahankan. Tidak menghapus tiga style mati yang berada di luar tahap ini; tidak menambah dependency atau mengubah backend, database, storage nyata maupun konfigurasi produksi.
- Unduhan menangkap generasi sesi sebelum request, memeriksanya lagi setelah pengambilan token/persiapan direktori dan respons sukses pada native, serta sebelum membuat blob pada web. Hasil usang ditolak tanpa mengakhiri sesi baru. DownloadedFile membawa sessionVersion; lima konsumen unduhan SPT/BMN meneruskannya ke openFile/shareFile. Setiap unduhan memakai subdirektori dengan timestamp + counter dan nama berkas semula, sehingga request dengan nama yang sama tidak menimpa hasil lain.
- Guard sesi pada helper buka/bagikan bersifat sinkron tepat sebelum aksi global, dan diperiksa setelah await pemilihan viewer, penyalinan berkas serta pemeriksaan ketersediaan berbagi. Blob/file lama diupayakan dibersihkan, termasuk salinan share; nama salinan memakai counter agar cleanup lama tidak mengenai request lain. Fallback viewer tetap terikat generasi asal. Pembukaan scan cuti serta dua ekspor PDF form SPT juga menangkap generasi sebelum await. Helper cetak dokumen memeriksa generasi sesudah pembuatan PDF dan sebelum share native / print iframe web. Tidak mengklaim pembatalan request SDK yang sudah berjalan, penghapusan file yang ditolak OS, atau pencabutan dialog/ekspor yang sudah diterima OS sebelum sesi berubah.
- Aksi markRead tetap memeriksa mounted state dan mencegah POST ganda per item. Setelah POST sukses, status baca lokal dipasang dan refresh baru dimulai, sehingga snapshot GET yang mendahului aksi menjadi usang. Hitungan memakai respons GET terbaru, bukan hitungan dari POST yang bisa tiba terbalik. Navigasi setelah POST sukses tidak menunggu GET tambahan; kegagalan GET tetap memakai penanganan error/retry yang ada. Regresi membuktikan snapshot lama tidak mengembalikan unread/read_at sebelumnya.
- Kegagalan foto disimpan menurut URL hasil resolusi, bukan ID aset/mode grid-list. Pemilih foto menerima URL gagal dan mencoba kandidat berikutnya; URL dengan versi baru otomatis dapat dicoba. Image diberi React key berdasarkan URL agar siklus pemuat tidak menggunakan instance foto sebelumnya. Grid membedakan Foto tidak dapat dimuat dari Belum ada foto. Prioritas foto, markup/layout, warna dan style tetap.
- Validasi final: 43/43 tes dalam enam suite mobile lolos. Batch file: 27 tes (download/share/documentHtml); notifikasi + foto: 8 tes; detail SPT: 8 tes. Tes mencakup respons native 200/401 dari sesi lama tanpa logout sesi baru, respons web usang sebelum blob, tujuan unduh bersamaan yang berbeda, penolakan viewer/share setelah await, cleanup salinan/blob, PDF/cetak web usang, snapshot notifikasi, fallback foto grid/list, retry URL baru, label foto kosong dan penerusan metadata sesi pada aksi detail SPT. Satu tes konfirmasi status SPT sempat melewati batas 5 detik; suite terpisah lolos 8/8 dengan --testTimeout=15000 dan batas container tetap 90 detik. Tidak mengganti assertion atau source logika status SPT untuk melewatkan kegagalan itu.
- TypeScript mobile tanpa emit 0 diagnostik. ESLint portabel terfokus pada tujuh source inti 0 warning/error, dengan override resolver Node/no-unresolved seperti tahap 14; bukan klaim lint Expo penuh karena binding native Linux dependency host masih tidak tersedia. Perbandingan AST setelah normalisasi newline memastikan semua atribut style/className pada sembilan UI yang diedit identik terhadap basis. portalStyles, ThemeContext/token, header dan bottom navigation tidak diubah. Semua runtime memakai sandbox dummy tahap 7; tidak menjalankan E2E/perangkat fisik, build penuh, atau tes backend yang sourcenya tidak berubah.
- Pengguna meminta langsung update progres dan commit. Perubahan disimpan sebagai checkpoint lokal di codex/portal-security-pentest; belum push/merge/deploy. Rincian reproduksi: docs/mobile-portal-refactor.md.


### Tahap 15 — Reproduksi tes tiga temuan portal

Gunakan runner Jest sandbox Tahap 7 (image lokal dan seluruh mount/env/limit sama) dengan daftar --runTestsByPath berikut. Tiap batch merupakan container sementara terpisah, scratch tmpfs saja dapat ditulis. Akun, token, URI, respons API, file SDK dan viewer semuanya dummy/mock; tidak ada file pribadi atau dialog OS nyata yang dibuka.

```text
# Batch A: 27 tes
src/lib/files/__tests__/download.test.ts
src/lib/files/__tests__/share.test.ts
src/lib/files/__tests__/documentHtml.test.ts
# Batch B: 8 tes
src/features/dashboard/__tests__/PortalNotifications.test.tsx
src/features/dashboard/__tests__/PortalAssetsView.photos.test.tsx
# Batch C: 8 tes, tambahkan --testTimeout=15000 (timeout container tetap 90 detik)
src/features/surat-tugas/screens/__tests__/AssignmentDetailScreen.test.tsx
```

Batch B awal dijalankan bersama suite detail SPT: kedua suite ini lolos, satu tes status pada detail melewati 5 detik. Suite detail kemudian diulang terpisah dengan 15 detik per tes dan lulus seluruh assertion. Kelulusan awal 29 tes pada empat suite sebelum tambahan guard cetak bukan penjumlahan ekstra pada total final 43.

Override lint portabel sama seperti tahap 14; tujuh targetnya adalah lib/files/download.ts, share.ts, documentHtml.ts serta features/dashboard/PortalAssetsView.tsx, PortalNotifications.tsx, portalAssetHelpers.ts, PortalLeaveModals.tsx di bawah mobile/src. Sibling consumer SPT/BMN menerima sessionVersion dan diperiksa compiler TypeScript; tidak mengklaim seluruh source lama bebas warning lint. Pemeriksaan AST style/className memakai source HEAD dan workspace dengan CRLF dinormalisasi sebelum dibandingkan; pemeriksaan tanpa normalisasi sempat menandai perbedaan newline, bukan perubahan style.

- Graph kode tahap 15 diperbarui setelah source/tes final: 15.909 node, 30.098 edge dan 1.052 komunitas, AST tanpa LLM.


## Pembaruan Sesi 19 November 2026 — Bagian 190 Audit Keamanan & Ponytail Review Portal Mobile

Basis `e6fc85dd`, branch `codex/portal-security-pentest`. Dilakukan audit terfokus (`security-audit` mode guidance + `ponytail-review`) terhadap autentikasi/sesi, helper media/berkas, modal pratinjau/cetak, aksi cuti, notifikasi, serta dead code/over-engineering pada portal mobile.

### Temuan & Perbaikan Keamanan (`security-audit`)

1. **Jendela sesi aktif selama proses `/logout`** (`AuthProvider.tsx`, `authApi.ts`): `logout()` sebelumnya menunggu `POST /logout` selesai sebelum memanggil `clearToken()` dan `endSession()`, sehingga tab/aksi yang masih berjalan dapat memakai token/sesi yang sedang dilogout. Diperbaiki dengan menangkap `previousToken`, langsung menjalankan `endSession()` dan `clearToken()`, lalu memanggil `logoutApi(previousToken)` dengan header `Authorization` eksplisit (tetap mendukung panggilan tanpa argumen).
2. **State `secret` TOTP tersisa sesudah aktivasi 2FA** (`TwoFactorSetup.tsx`): membersihkan `secret` (`setSecret('')`) langsung saat `POST /me/2fa/confirm` sukses menampilkan kode pemulihan.
3. **Hardcoded PII pegawai asli & fallback dokumen fiktif di bundle klien** (`FormulirCutiPrintModal.tsx`, `PratinjauSuratTugasModal.tsx`, `PortalHomeTab.tsx`, `PortalTasksTab.tsx`, `DashboardScreen.tsx`): mengganti fallback nama/NIP/jabatan pribadi, angka kuota `12`, fallback NIP Kepala Balai pada baris personel (`formatNIP(null)` -> `"-"`), serta nomor/lokasi/tanggal surat fiktif dengan placeholder netral (`"-"`, `"Belum bernomor"`, `'Pengguna BKSDA'`, `'—'`). Fallback nama berkas unduhan di `PratinjauSuratTugasModal.tsx` memakai `data.id` bila surat belum bernomor. Penandatangan institusi pada blok tanda tangan surat tugas tetap dipertahankan.
4. **Pembajakan URL foto non-Drive & downgrade HTTP pada `resolveMobilePhotoUrl`** (`portalAssetHelpers.ts`): menangani path relatif API lebih dahulu sebelum deteksi Google Drive, membatasi penulisan ulang ke `lh3.googleusercontent.com/d/<id>` hanya untuk `https://drive.google.com` dan `docs.google.com`, menolak kredensial userinfo (`user:pass@`), serta menolak `http://` saat `!__DEV__`.
5. **Race pembatalan cuti, encoding ID path, & error sesi usang** (`usePortalLeaveActions.ts`, `PortalLeaveModals.tsx`, `PortalNotifications.tsx`): menambah `mounted` ref + `cancelLock` anti-double-submit pada `handleConfirmCancelLeave`, `invalidateScans`, `encodeURIComponent` pada ID di endpoint cuti/notifikasi, pembersihan `localUri` + supresi alert bila sesi berubah pada pembukaan PDF scan native, dan validasi prefix `blob:` + `rel="noopener"` pada tombol unduh scan web.

### Temuan & Pembersihan (`ponytail-review`)

- `delete:` `mobile/src/features/dashboard/components/` (`AlertCard.tsx`, `MetricCard.tsx`, `ProfileSummary.tsx`, `QuickActions.tsx`, dan 4 berkas `__tests__`) — 0 pemanggil non-test (-1.069 baris).
- `delete:` `mobile/src/components/ui/FloatingNav.tsx` — 0 pemanggil di seluruh repo (-106 baris).
- `delete:` `mobile/src/features/dashboard/portalStyles.ts` — 3 style mati (`ajukanCutiQuickBtn`, `ajukanCutiQuickText`, `leaveAlasanText`, -18 baris).
- `delete:` `FormulirCutiPrintModal.tsx` (`statusStr`, `isSetuju`, `isTolak`), `PortalHomeTab.tsx` (`iconName` tak terpakai di `getLiveGreeting`, `displayStList`, `?? "—"` redundan), `PortalDashboardScreen.tsx` (`displayStList`, `displayLeaveRequests`), `PortalLeaveCardActions.tsx` (fragment `<>...</>` berlebih).
- `shrink:` `PratinjauSuratTugasModal.tsx` (hapus pemanggilan ulang `parseItems`/`parseTembusan` & ternary `danaText` identik) dan `PortalAssetsView.tsx` (gabung filter pencarian `assets`/`loans` lewat satu helper `matchesSearch`).
- Total diff tracked `mobile/src`: **28 berkas berubah, +185 / -1.307 baris** (net **-1.122 baris** sebelum ditambah 110 baris test regresi baru `portalSecurityHardening.test.tsx`).

### Tahap 16 — Reproduksi & Batas Validasi

Seluruh perintah dijalankan secara sekuensial (satu container pada satu waktu) menggunakan image lokal `bksda-security-sandbox:browser` (`sha256:34f1faad757152f989d334628096d8f7e1ffd80beb34e4434b70ae84c3597c54`) dengan `--pull=never --network=none --ipc=none --read-only --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges --cpus=1 --memory=1536m --memory-swap=1536m --pids-limit=128 --ulimit nofile=1024:1024 --ulimit fsize=33554432:33554432 --tmpfs /scratch:rw,nosuid,nodev,size=268435456,mode=1777`, mount target read-only, env allowlist (`PATH=/usr/local/bin:/usr/bin:/bin HOME=/scratch TMPDIR=/scratch NODE_ENV=test CI=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_USE_RN_FETCH=1`), timeout 90 detik, dan data/fixture dummy sepenuhnya:

- **Jest (total 12 suite, 73/73 tes lolos, exit 0):**
  - Auth (`AuthProvider.test.tsx`, `authApi.test.ts`, `tokenStorage.test.ts`, `tokenStorage.web.test.ts`): **4 suite, 23 tes lolos** (43,804 detik).
  - File & navigasi (`download.test.ts`, `share.test.ts`, `documentHtml.test.ts`, `navigation/index.test.tsx`): **4 suite, 31 tes lolos** (53,637 detik).
  - Hardening template & URL (`portalSecurityHardening.test.tsx`, solo; memock `@/assets/headerNewBase64` menjadi dummy base64): **1 suite, 3 tes lolos** (56,431 detik).
  - Aksi cuti & notifikasi (`usePortalLeaveActions.test.tsx`, `PortalNotifications.test.tsx`): **2 suite, 13 tes lolos** (31,897 detik).
  - Foto BMN portal (`PortalAssetsView.photos.test.tsx`, solo): **1 suite, 3 tes lolos** (39,062 detik).
- **TypeScript (`tsc -p /source/tsconfig.json --noEmit`)**: dengan `App.tsx` & `index.ts` ikut dimount read-only, exit 0 (**0 diagnostik**).
- **ESLint portabel (`--no-cache --max-warnings=0`)** dengan konfigurasi `/scratch/eslint.config.cjs` (`import/resolver: "node"`, `import/no-unresolved: "off"`, `NODE_PATH=/frontend/node_modules`, `NAPI_RS_ENFORCE_VERSION_CHECK=1`) pada seluruh 16 berkas source mobile yang diubah: exit 0 (**0 warning/error**). Bukan klaim lint penuh Expo karena binding native Linux tidak tersedia di `node_modules` host Windows.
- **AST parity & kebersihan referensi:** perbandingan `style`/`className` pada 11 berkas TSX UI terhadap `HEAD` (`e6fc85dd`, CRLF dinormalisasi) seluruhnya identik; diff `portalStyles.ts` hanya menghapus 3 style mati; 0 import broken untuk berkas yang dihapus di `mobile/src` dan `frontend/tests`.
- **Batas bukti:** Belum menjalankan build produksi mobile/web, browser E2E live, perbandingan piksel UI, perangkat fisik, atau tes backend (source backend tidak berubah).
- **Graphify:** `graphify update .` selesai: **15.890 node, 30.067 edge, 1.043 komunitas** (AST tanpa LLM). Belum push/merge/deploy.
