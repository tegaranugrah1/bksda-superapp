# PHASE6-P6C-CONSOLIDATED-REMEDIATION-NEXT-RC-REPORT

Tanggal verifikasi: 30 November 2026 (UTC+08). Basis kandidat: cabang `fix/p6c4-targeted-dr-remediation`, commit `1c1070b587e4bfcf9d6da2b26ba5cff047ca227a`.

## Bukti pra-remediasi

Keputusan operator poin 1–7 menjadi batas eksekusi. Dua artefak lokal, `readiness-vm109-audit-evidence.txt` dan `readiness-local-e2e-gaps.json`, dan tiga file sumber dari Git blob `1c1070b5` cocok dengan lima SHA-256 di handoff. Daftar lengkap ada di `next-rc-evidence/pre-remediation-sha256.txt`. Handoff mencatat kecocokan tiga file sumber dengan runtime VM 109 pada verifikasi sebelumnya. Fase ini memakai catatan verifikasi tersebut tanpa membuka koneksi ke VM 109.

- TZ-01/TZ-02 sudah aktif pada backend VM 109 versi `1c1070b5`.
- Proyeksi lama memuat 49 akun aktif, yaitu tiga akun live dan 46 dari 47 akun E2E yang sudah tidak ada. Satu akun E2E tercatat nonaktif. Cleanup lama melewati pencatatan lifecycle.
- Dua checkpoint historis sequence `529` memiliki hash event yang sama dan tetap menjadi bagian dari riwayat bukti. Journal VM 109 berstatus **passively stable** pada pengamatan terakhir. Gate staging tercatat `OPEN`.
- Sebelum rehearsal lokal, diagnosis SQLSTATE `23503` berstatus **static analysis + live runtime evidence correlation**. Tidak ada percobaan `--apply` terhadap staging.

## Perubahan Next RC

1. **Source hygiene H1.** Hapus pengecualian `.env.example` dari konteks backend Docker. Kosongkan nilai contoh untuk kredensial DB dan object storage serta nonaktifkan debug secara default. Hermes mewajibkan approver aktif yang berwenang dan menghapus fallback identitas dan nomor tetap. FE-01 tidak diperlukan pada sumber saat ini. Riwayat migrasi dan ledger dipertahankan.
2. **Replay DR.** Ikat identitas pada urutan snapshot lifecycle. Event baru menggunakan fingerprint identifier, waktu lahir record jika tersedia, dan slug unit. Handover baru juga mencatat identitas folder atau objek yang diperlukan untuk membandingkan referensi saat replay. Kolom UUID immutable belum tersedia pada user dan employee. Untuk event lama, replay memakai identitas historis yang tersedia dan menolak konflik atau referensi yang ambigu. Revocation berlaku pada scope unit dan role yang ditandatangani. Revocation menyeluruh dan tombstone menghapus grant dari proyeksi. Reconcile memeriksa user, unit, pemilik, folder, dan urutan parent sebelum membuat atau memindahkan data. Checkpoint yang cocok dipakai ulang setelah pemeriksaan HMAC dan hash. Perbedaan hash pada sequence yang sama menjadi kegagalan integritas.
3. **Arsip Surat Tugas.** Satu proses rekonsiliasi dipakai oleh approve, updateStatus, update, official store, Hermes, restore, dan bulk restore. Job dijadwalkan setelah commit, memakai kantor penerbit dan urutan revisi. Cadangan arsip yang terkunci dan sumber pending kuota yang cocok dipertahankan. Restore memakai ulang revisi efektif jika sumber dan metadata cocok.
4. **Hardening.** Laravel menambahkan `nosniff` dan `SAMEORIGIN` pada respons API, termasuk kesalahan dan preflight. Konfigurasi image berikutnya menonaktifkan `expose_php`, dan Next menonaktifkan `poweredByHeader`. Echo memeriksa kesiapan socket saat benar-benar mengirim, membatalkan subscription lokal, dan memutus koneksi yang terikat pada sesi lama. HSTS staging tetap ditunda.
5. **Cleanup.** Jalur cleanup E2E memakai lifecycle user dan hook model untuk tombstone dan revocation. Pivot membership yang tidak punya model dihapus dan dicatat dalam transaksi yang sama. Pembersihan fixture sintetis mengembalikan primary E2E ke baseline `1|0|26|0|0`.

## Verifikasi lokal

| Pemeriksaan | Bukti |
|---|---|
| RED kontrol integritas PostgreSQL 15.17 | Insert sintetis dengan parent user yang sudah tidak ada menghasilkan SQLSTATE `23503`, lalu savepoint dibatalkan. Ini menguji constraint yang menyebabkan diagnosis awal. Command lama pada baseline dan VM 109 tidak dijalankan. |
| GREEN signed manifest `--apply` | Enam event sintetis dikirim ke prefix tersendiri pada RustFS `:9022`. Seal ulang memakai checkpoint yang sama. Manifest diverifikasi dan diterapkan pada PostgreSQL disposable `:5446`. User dan membership tetap tidak ada, dan gate lokal tetap terkunci. State lokal, objek prefix uji, dan transaksi dibersihkan. |
| PHP 8.4 | 75 tes dan 1.752 asersi lulus pada PHP 8.4.27. PHPUnit mencatat satu notice di tes lama karena mock adapter tidak memiliki expectation. Persyaratan platform Composer `--lock --no-dev` lulus. Rehearsal integrasi disposable memakai runner host. |
| Stage3c | 5 tes dan 746 asersi lulus terhadap PostgreSQL `:5445` dan RustFS `:9012`. |
| Frontend | `tsc --noEmit`, lint lima berkas yang diubah, dan build Next lokal lulus. Build menampilkan satu peringatan deprecation React 18 dari Next 16. |
| Chrome dan API | 5/5 alur UI lulus tanpa page error, console error, atau pelanggaran CSP. 14/14 cek langsung dan rewrite mencakup success, 401, 422, CORS preflight, presign PDF/gambar, dan streaming Surat Tugas. |
| Reverb pada build lokal | Akun pertama dan kedua masing-masing berhasil berlangganan. Socket akun lama tertutup saat pergantian akun. Socket akun kedua tertutup saat logout. Tidak ada peringatan transport `CLOSING or CLOSED`. |

Log pengujian, checksum artefak, diff sumber tersanitasi, dan bukti browser disimpan terpisah di `next-rc-evidence/` pada worktree. Manifest, cutoff, dan kunci sementara tidak dimasukkan ke artefak.

## Gerbang rilis dan batas hasil

- **P6-HYGIENE-01: OPEN.** Packaging harus memakai daftar pengecualian staging yang tercatat untuk 8 seeder, 6 migrasi PII, dan 92 file sanitasi. Bukti asal sanitasi tetap handoff pra-remediasi dan arsip patch BE-01/FE-01. Sebelum packaging dipromosikan, cocokkan inventaris hasil build dengan manifest sanitasi, periksa konteks dan layer image secara lokal, dan verifikasi pemindaian PII/kredensial serta kompatibilitas ledger. Baseline Final RC `fbbb15a9` dan sanitized bundle `1191/1191` tetap imutabel.
- **DR_INFRA_PENDING: OPEN.** Corrective journal reconciliation, fresh verification, controlled quiesce, dan off-host WORM/signing custody berada di fase berikutnya. Replay jurnal historis penuh `1..529` bukan bagian dari rehearsal sintetis ini. Kasus identitas historis yang ambigu perlu diselesaikan pada tahap corrective reconciliation.
- **DR REPLAY SAFETY: FAIL — REMEDIATION REQUIRED** tetap menjadi status temuan pada staging. Hasil GREEN di atas berlaku untuk kandidat lokal. Manifest jurnal lama perlu dibuat ulang dari jurnal asli agar memakai kontrak identitas replay kandidat.
- **Scenario B actual restore & reopen: PENDING.** Stack disposable dihentikan kembali dengan volume eksisting dipertahankan.
- **PERFORMANCE READINESS: NO-GO.** **P6-D: NOT AUTHORIZED.** **PRODUCTION READINESS: NO-GO.** Batas fase ini berhenti sebelum rebuild dan deployment staging.

## Koreksi akhir atas kandidat `a32f7eb4`

Keputusan operator membatasi pekerjaan ke fixture sintetis. Verifikasi identitas dan penghapusan 47 akun historis berstatus **BLOCKED — INSUFFICIENT AUTHORITATIVE EVIDENCE**. Angka agregat 46 aktif dan satu nonaktif tetap konteks audit. Tidak ada akses ulang ke VM 109 atau ekspor jurnal historis.

| Defect dalam kandidat awal | Koreksi |
|---|---|
| Replay melewati user, folder, atau file yang hilang tanpa bukti | Gunakan reason code fail-closed untuk referensi positif yang tidak dapat diverifikasi. Absennya user atau pegawai hanya diterima dengan tombstone, dan jumlahnya tercatat di checkpoint. Handover membuat folder root hanya jika identitas sumber dan tujuan terikat. |
| `unit_member_user_ids` kosong tidak melindungi snapshot lama dari assignment kantor stale | Bagian `office_admin_assignments` membawa kantor tujuan dari event yang terurut. Applier memverifikasi IAM Kepegawaian dan lokasi aktif sebelum mengganti scope **office_admin** lama. Revokasi unit dan role serta revokasi menyeluruh tetap terpisah. Viewer dan editor tetap izin sharing. |
| Mutasi target dengan ID numerik | User dan pegawai memakai fingerprint dan waktu penciptaan bila tercatat. Unit memakai slug. Folder memakai waktu penciptaan, file handover memakai digest storage key, dan share memakai fingerprint metadata yang ditangkap sebelum penghapusan. Target historis ambigu ditolak. Tombstone folder dan file menghentikan replay handover lama. |
| Koreksi journal belum punya jalur yang bisa diuji | `recordCorrectiveUserDeletion()` membutuhkan identitas yang sudah diverifikasi dan digest bukti. Akun harus sudah tidak ada di sumber. Percobaan ulang untuk bukti yang sama mengembalikan event lama, konflik bukti ditolak, dan event baru dikirim melalui delivery bertanda tangan. Proyeksi harus mencocokkan binding historis sebelum menerima koreksi. |
| Arsip resmi bisa hilang ketika source tidak terbaca atau dispatch gagal | Urutan pemeriksaan memverifikasi arsip terkunci yang sesuai, pending dengan bytes staging terverifikasi, lalu format dan SHA-256 sumber. Sumber valid distaging dalam transaksi bisnis dengan status `ARCHIVE_PENDING_DELIVERY`. Dispatch berlangsung setelah commit. Backfill dapat mencoba ulang intent; kuota yang benar-benar habis menghasilkan `ARCHIVE_PENDING_QUOTA`. Jika tidak ada sumber yang dapat dipakai, operasi di-rollback dan reason code tercatat. |
| Cleanup bisa menghapus objek sebelum tombstone DB commit | Cleanup pengujian menyimpan mutasi DB dan event lifecycle sebelum penghapusan objek. Rehearsal memanggil helper yang sama dengan Stage3c, mengirimkan event cleanup ke RustFS, lalu mereplay hasilnya. |
| PHPUnit notice pada mock delivery failure | Tes kini mewajibkan satu panggilan `put()` yang gagal dan tetap memeriksa event belum terkirim serta checkpoint ditolak. |

### Bukti rehearsal dan batas uji

Rehearsal menggunakan tabel dan foreign key PostgreSQL disposable dengan skema baru per fixture serta prefix RustFS per run. Tidak ada transaksi luar yang mengurung `--apply`. RED memakai command Git `1c1070b5` dan menghasilkan `23503` dari command. GREEN memakai signed cutoff dan signed manifest. Proses terpisah memverifikasi akun, membership, handover, state, interlock dan HMAC checkpoint sesudah commit serta replay ulang. Data yang gagal verifikasi tetap meninggalkan gate `RECOVERY_LOCKED`.

| Gerbang regresi | Status | Nama tes dan bukti aktual |
|---|---|---|
| Clean baseline, snapshot lama, dry-run, apply, proses baru dan replay ulang | PASS | `p6c4-committed-replay.php` mode `seed-clean`, `seed-stale`, `apply`, `verify` dan `repeat`. `committed-dr.txt` mencatat hash manifest yang sama pada replay ulang dan state `RECOVERY_LOCKED` yang persisten. |
| Grant/revoke, null role, revoked_all, overlap, transfer dan downgrade | PASS | `P6c4FinalReplayProjectionTest` menguji urutan proyeksi. Committed replay stale memverifikasi assignment kantor lama terhapus, assignment baru muncul dan membership akun yang dihapus tidak tersisa. |
| Lifecycle user/employee, reaktivasi, koreksi append-only dan cleanup | PASS | `P6c4FinalReplayProjectionTest` dan committed replay. Helper `IntegrityAndCleanupService` menulis event cleanup, delivery mengirimkannya ke RustFS, dan koreksi sintetis menjaga tombstone pada dua baseline. |
| Parent hilang, ketidakcocokan identitas dan rollback saat apply | PASS | Mode `legacy-red` menghasilkan `23503` melalui command lama. Mode `negative` menguji 10 penolakan sebelum memverifikasi kembali user, membership, pemilik dan aset dari snapshot sebelum apply. |
| Handover, ID reuse, timestamp, slug unit, storage key dan resurrection | PASS | Mode `negative` mengubah binding untuk ID yang sama dan menolak parent serta pihak handover yang tidak cocok. Mode `verify` memeriksa hasil handover dan aset bertombstone setelah apply serta replay ulang. |
| Duplicate delivery/checkpoint, event out-of-order, hilang dan invalid | PASS | `Stage7DrOutboxAndCompletenessTest` dan ulang seal RustFS pada committed replay. |
| Signed cutoff valid, unknown cutoff, signature dan interlock | PASS | Committed replay memakai cutoff bertanda tangan. `Stage7DrOutboxAndCompletenessTest` dan `Stage7DualInterlockAndSessionDrTest` memeriksa cutoff unknown dan state interlock yang tidak valid. |
| WITA/UTC, batas token, session epoch dan staging completeness | PASS | `P6c4TargetedDrRemediationTest`, `Stage7DualInterlockAndSessionDrTest` dan `Stage7DrGateHardeningTest`. |
| Verifikasi dan koreksi 47 identitas historis | BLOCKED | Paket bukti offline otoritatif belum tersedia. Jurnal aktual belum direkonsiliasi. |
| Arsip ST approval, kegagalan sesudah commit dan retry | PASS | Stage3c `stage3c_autoarchive_retention_audit_and_dereporting_integration` memverifikasi endpoint `/approve`, intent persisten, backfill, exhausted quota dan arsip resmi di PostgreSQL + RustFS. |
| Tujuh jalur ST dan rollback sebelum commit | PASS | Approve, updateStatus dan update dicakup Stage3c. Official store, Hermes, restore dan bulk restore dicakup `SuratTugasPublicationRegressionTest`. Tes `test_approval_rolls_back_status_when_archive_source_cannot_be_recovered` menguji sumber hilang dan rusak. |
| Retensi, versioning, duplikasi, akses lintas kantor, ST/Cuti | PASS | Stage3c, Stage6 archive retention/backfill, `Stage7ArchiveVersioningAndQueueSafetyTest` dan `Stage7PendingArchiveRetentionTest`. |
| API langsung/rewrite, preview, streaming, CSP/CORS/presign, WebSocket | PASS | Lima alur Chrome dan 14 cek API. Reverb lulus autentikasi, reconnect, pergantian akun, logout dan penolakan autentikasi ulang saat DR relock. |
| Scenario B actual restore & reopen | NOT TESTED | Gate tetap PENDING. |

Nama tes yang menandai batas cakupan:

- `test_transfer_replaces_only_office_admin_assignment_in_projection`, `test_null_role_revocations_downgrade_and_later_grant_are_applied_in_order` dan `test_only_explicit_restoration_can_clear_a_deletion_tombstone` untuk scope IAM dan urutan lifecycle.
- `test_02_middle_sequence_gap_fails_closed_incomplete`, `test_04_missing_authoritative_watermark_yields_unknown_fail_closed`, `test_08_out_of_order_and_duplicate_delivery_handling`, `test_repeated_seal_reuses_verified_checkpoint` dan `test_13_invalid_hmac_signature_or_tampered_payload_or_checkpoint_fails_closed` untuk gap, cutoff, delivery dan integritas.
- `test_tz01_token_revocation_cutoff_and_invariant_handle_wita_wall_clock_and_microsecond_boundaries`, `test_tz02_postgresql_timestamptz_and_s3_journal_manifest_interlock_utc_consistency` dan `test_def03_dr_reconcile_wipes_sessions_remember_token_and_revokes_stale_web_sessions` untuk timestamp, token dan sesi.
- `test_approval_rolls_back_status_when_archive_source_cannot_be_recovered` untuk source hilang/rusak, `test_official_approval_and_restores_reconcile_the_same_archive_revision` untuk restore dari staging terverifikasi, dan `test_hermes_approval_uses_explicit_approver_and_schedules_archive` untuk caller CLI.

Bukti substantif lintas storage adalah Stage3c **5 tes / 760 asersi** dan Stage6 archive **1 tes / 62 asersi**. Suite PHP 8.4.27 gabungan lulus **106 tes / 2.088 asersi** tanpa notice, dan rerun fokus terhadap perubahan terakhir pada binding parent lulus **32 tes / 277 asersi**. Composer platform `--lock --no-dev` juga lulus. Tidak ada perubahan frontend sehingga build lama digunakan untuk verifikasi browser yang terdampak.

Fingerprint username atau NIP dengan SHA-256 tanpa kunci adalah **pseudonim**, sehingga perlu perlindungan dan inventaris sebagai bagian dari P6-HYGIENE-01. Digest tidak menggantikan bukti identitas. Rilis packaging dan riwayat migrasi H1 tetap mengikuti handoff, dan tidak ada migrasi baru untuk koreksi ini.

Status akhir tetap **NO-GO menuju staging rebuild**. Historical journal reconciliation dan Scenario B actual restore & reopen tetap tertunda. Source diff, daftar berkas, checksum, dan receipt SHA dicatat terpisah agar SHA kandidat dapat dirujuk tanpa mengubah commit yang dicatat.

Artefak utama berada di `next-rc-evidence/`. Log tambahan, screenshot, daftar berkas dan receipt kandidat berada di `next-rc-evidence/final-targeted/`. Receipt `candidate.txt` mencatat SHA kandidat dan parent serta digest laporan. Manifest `SHA256SUMS.txt` memuat checksum receipt, artefak utama dan bukti pendukung.
