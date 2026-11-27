# Laporan Akhir Pra-Verifikasi & Register Release Gate Stage 7 (`stage7-final-production-readiness-report`)

**Tanggal:** 27 November 2026 *(Revisi Sinkronisasi R8)*  
**Worktree Unified RC Aktif:** `E:\bksda-superapp-stage7-sync` (`chore/stage7-prod-sync-check` — berbasis `feat/portal-soft-forest-redesign` `727f50e4` + controlled sync `origin/production-server` `3722a84a` [`b6ff389a`] + remediasi Unified RC `R1`–`R8` & `DEF-01`–`DEF-07`) — belum di-`push` dan belum di-merge ke `production-server` (`0f70a313`)  
**Pemisahan Dokumen vs Bukti Final Commit-Bound:** Dokumen repository ini mendokumentasikan arsitektur, kontrak uji, prosedur operasional, dan status pra-regresi final. Exact Final RC SHA, SHA-256 snapshot eksternal, hasil 1x Full Commit-Bound Regression (`Layer 1–6`), dan `trusted-runner-manifest.json` dicatat secara immutable pada laporan penerimaan eksternal di luar commit (`CHECKPOINT-REVIEW-1-FINAL-ACCEPTANCE-REPORT.md`).  
**Target:** Ekosistem BKSDA SuperApp (BKSDA Drive, Centralized IAM Kepegawaian SSoT, Master Lokasi, Surat Tugas ↔ Cuti, DeReporting, Mobile App & Hermes Agent)  
**Skill & Disiplin:** `/ponytail` (`full`), `/security-audit`, Bahasa Indonesia

---

## 1. Consolidated Release Gate Status & Pemisahan Historical Pass vs Commit-Bound Final RC

> [!CAUTION]
> **Keputusan Resmi Status Rilis Saat Ini:**  
> **`STAGE 7 PRE-REGRESSION DOCS SYNCED (MENUNGGU 1X COMMIT-BOUND REGRESSION FINAL RC)`** · **`FASE 5 (DEV AUDIT :5435/:9002): NOT AUTHORIZED`** · **`FASE 6 (STAGING VM 100): NOT AUTHORIZED`** · **`DR_INFRA_PENDING: OPEN`** · **`PRODUCTION READINESS: NOT READY / NO-GO`** · **`PRODUCTION DEPLOYMENT: NOT AUTHORIZED`**

Berikut pemisahan tegas antara **baseline historis** (`Stage 7.1`–`7.6` / pre-remediasi RC), **keterbatasan lingkungan**, dan **prasyarat infrastruktur/otorisasi yang tetap terbuka** (`HISTORICAL_PASS` dicatat sebagai riwayat — bukti otoritatif Final RC berasal dari 1x eksekusi commit-bound `Layer 1–6` di `trusted-runner-manifest.json`):

| # | Subjek | Status Historis / Pra-Final RC | Ketentuan Commit-Bound Final RC & Batasan Nyata |
|---|---|---|---|
| **1** | **Workstream `7.1` — Hardening Code & Opsi A (`2026_11_27_000003`)** | **`HISTORICAL_PASS`** (`727f50e4`) | Migrasi aditif `drive_uploads.user_id` nullable + `reservation_type` (`'user_upload'`/`'system_archive'`) + `drive_archive_pending`; `2026_11_27_000002` utuh tidak diubah; diuji ulang di Layer 1–2B Final RC. |
| **2** | **Workstream `7.2` — Controlled Release Branch Integration** | **`VERIFIED` *(Local Worktree Only)*** | `git fetch origin production-server` (`3722a84a`); merge di worktree terisolasi `chore/stage7-prod-sync-check` (`b6ff389a`, `8` konflik manual + `12` auto-merge tanpa blanket `ours`/`theirs`). Ancestor `3722a84a` utuh pada Final RC; belum di-push/merge ke `production-server`. |
| **3** | **Workstream `7.3` / Layer 5 — Production-Like Multi-Worker (`bksda-stage7-prodlike`)** | **`HISTORICAL_PASS`** *(diperketat R5 + UID parity)* | Run awal `7.3` (`20.31 ops/s` di `workers_8`) dicatat historis. Unified RC menambahkan `user: www-data` + `service_healthy`, `cutoff_key_present_in_runtime: false`, runtime Reverb DR-lock disconnect/stop-listen/reconnect (`R5`), dan `queue:work --once` pause `>90s`; pada host Windows 16 GiB `workers_8` dapat di-skip sebagai `ENVIRONMENT_LIMITATION` bila RAM bebas `< 2560 MiB`. |
| **4** | **Layer 1 — Laravel PHPUnit & Layer 2A Frontend Static/Build** | **`PENDING_FINAL_RC_RUN`** *(historis `08764688` + explicit Stage 7)* | Menguji penuh suite `phpunit.xml` (termasuk `R1` `Stage7DrOutboxAndCompletenessTest`, `R2` `Stage7DualInterlockAndSessionDrTest`, `R3` `Stage7PendingArchiveRetentionTest`; 5 kegagalan lama pada template Excel gitignored `SPJDIPA.xlsx`/`Folu.xlsx` ditandai sebagai preflight deployment wajib), plus `npx tsc --noEmit`, `prodlike-next-config.test.cjs`, dan `npm run build`. |
| **5** | **Layer 2B — PG `:5445` & RustFS `:9012` Real Integration** | **`PENDING_FINAL_RC_RUN`** | Mencakup `DriveIntegrationE2E`, `Stage3cAcceptanceE2E`, `Stage5Layer4E2E` (termasuk `R4` backup/restore non-empty staging & `R6` multi-connection PG outbox concurrency), `Stage6*`, `SuratTugasPostgresConcurrencyTest`, serta `scanIntegrity()` & `reconcileQuotas()`. |
| **6** | **Layer 3 — Playwright Browser Full-Stack E2E (`:8001`/`:3001`)** | **`PENDING_FINAL_RC_RUN`** *(1 Host OS `idmwfp` Blocker)* | `stage2-infra-smoke`, `stage4/run-stage4.cjs` (`12/12` suite: `6 NOT_IMPLEMENTED` diklasifikasikan resmi sebagai **`OPTIONAL_BACKLOG`**), `stage5-load-performance`, & `stage6-quota-audit-ui`. Pada host Windows yang mengaktifkan kernel driver `idmwfp` (`IDM`), download `.pdf` Chromium/Firefox terblokir di lapisan WFP (`ENVIRONMENT_BLOCKER`), sementara WebKit `2370` memverifikasi download PDF + SHA-256 penuh. |
| **7** | **Layer 4 — Concurrency, Fault Injection, Storage Resilience & WORM Probe** | **`PENDING_FINAL_RC_RUN`** | `Stage5*` (`1` host disk-full `BLOCKED` safety, `1 GiB` `SKIPPED_SAFETY_CEILING`), ditambah `bksda-stage7-worm-probe` (`11/11` pada `:9012`, lalu wajib `down -v`). |
| **8** | **Workstream `7.5A` — DR E2E Lengkap (`:5446`/`:9022`/`:8002`)** | **`PASS_WITH_DR_INFRA_PENDING`** *(R4 non-empty staging)* | `Stage5BackupRestoreAndDrSecurityE2eTest` memverifikasi backup/restore DB + S3 + persistent local staging (`archive-pending` & `archive-ops`), Check-5b SHA-256, `8/8` negative restore guard, HTTP `503` pasca-restore & restart, `7/7` manifest reject, `11/11` mutasi tertutup, dan teardown penuh. |
| **9** | **Workstream `7.5B` — Probe Object Lock RustFS E2E (`:9012`)** | **`VERIFIED_ON_E2E_ONLY`** | Image `rustfs/rustfs` E2E `:9012` mendukung Object Lock `GOVERNANCE`/`COMPLIANCE`, `LegalHold`, `PutBucketPolicy` block root bypass, dan penolakan hapus `HTTP 403 AccessDenied` dengan cleanup bersih (`bucket_cleaned_up: true`). |
| **10** | **Mobile Application — Web-First Split Gate (`DEC-06`)** | **`JEST PASS` / `DEVICE: ENVIRONMENT_LIMITATION`** | Mengikuti strategi **Web-First dengan release gate Mobile terpisah (`DEC-06`)**: static `npx tsc --noEmit` & `npx jest` (`80/80` suites, `448/448` tests) diverifikasi di Layer 6; **Native Android physical-device E2E wajib dijalankan sebelum rilis Android**, sementara Native iOS belum diuji di host Windows (`adb`/`java`/`gradle`/`emulator`/Xcode absen). |
| **11** | **Hermes Agent** | **`PENDING_FINAL_RC_RUN`** | `node --test hermes-agent/assistant/tests/dr503-recovery.test.mjs` (`2/2`) + tes kerahasiaan Cuti 3-tier `HermesSuratTugasCommand`. |
| **12** | **Workstream `7.6` — Audit Read-Only Dev DB (`:5435`) & RustFS (`:9002`)** | **`PROPOSAL_ONLY (ZERO_CONNECTION)`** | Proposal revisi (`R8`: zero `REVOKE FROM PUBLIC`, zero `DROP OWNED BY`, `audit_ro_stage7` restricted views tanpa PII/2FA/`s3_key`, `Q01`–`Q31` schema-aware, serta audit S3 `s3:ListBucket`-only `:9002`) sudah diverifikasi dry-run hanya ke `:5445`/`:9012`; **nol koneksi ke `:5435` atau `:9002`**. |
| **13** | **`DR_INFRA_PENDING` · `PRODUCTION READINESS` · `DEPLOYMENT`** | **`OPEN` · `NOT READY / NO-GO` · `NOT AUTHORIZED`** | Infra independen fisik **A1** (off-host WORM Object Lock + offline manifest key management yang disetujui) belum diprovisioning, Fase 5 & Fase 6 (`VM 100`) belum dijalankan, dan `DESIGN.md` tidak diubah. |

---

## 2. Arsitektur Final, Policy Freeze & Deployment Topology

Seluruh fondasi arsitektur & kebijakan Stage 1–7 tetap dijaga tanpa pelonggaran:
- **Single Source of Truth:** IAM Kepegawaian (`EmployeeAccessController`) untuk seluruh hak akses administratif & modul; *Master Lokasi* (`LocationController`) untuk **4 kantor, 14 resort, 8 ruangan Balai = 26 lokasi** (baseline uji **41 baseline + 6 sementara = 47 akun**, **22 fase**, **4 layer**, **7 tahap** tanpa Stage 8).
- **Model 3-Role Tunggal:** `Super Admin`, `Admin Kantor` (1 kantor induk, kuota read-only), dan `User` (`owner`/`editor`/`viewer` di `drive_shares`), tanpa *Manager Resort* maupun *Admin Resort*.
- **Privasi & Keamanan Dasar:** Drive sebagai layanan dasar pegawai aktif (**`FND-03` = `EXPECTED_BEHAVIOR`**), zero bypass *Drive Saya* bagi `Super Admin`/`Admin Kantor`, public sharing hanya `FILE`, revokasi token saat deaktivasi/reset sandi, penolakan `403` saat module withdrawal/demosi tanpa resurrection, dan audit log bebas bypass privasi.
- **Strategi Web-First & Stage 4 `OPTIONAL_BACKLOG` (`DEC-06`):** Rilis Web dipisahkan dari gate perangkat native Android/iOS; **6 item `NOT_IMPLEMENTED` pada Stage 4** (`TC-401-07`, `TC-402-05`, `TC-405-06..08`, `TC-410-03`) berstatus resmi **`OPTIONAL_BACKLOG`** (non-blocking untuk rilis Web).
- **Target Compose Production & UID Parity (`www-data`):**
  - **Target produksi aktif:** [docker-compose.dokploy.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.dokploy.yml) (`restart: always`, menyertakan `reverb` + `reverb-dr-wrapper.sh`, `queue`, dan `scheduler` yang seluruhnya berjalan sebagai `user: www-data` dengan `depends_on: backend: condition: service_healthy` memakai healthcheck `grep -q php-fpm /proc/1/comm`).
  - **Compose production-like terisolasi:** [docker-compose.stage7-prodlike.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.stage7-prodlike.yml) menggunakan **`restart: unless-stopped`** (disposabel lokal, ber-paritas `user: www-data` & `service_healthy`).
  - **Legacy compose:** [docker-compose.prod.yml](file:///E:/bksda-superapp-stage7-sync/docker-compose.prod.yml) berstatus **`DEPRECATED / LEGACY`** (tanpa service `reverb`; dipertahankan hanya untuk kompatibilitas guard).
  - **Aturan Wajib Operator `docker exec`:** Setiap perintah CLI/Artisan (`migrate`, `drive:dr-reconcile`, `drive:dr-deliver-journal`, `drive:dr-generate-manifest`, `drive:backfill-archive`) **WAJIB** dijalankan dengan **`docker exec -u www-data ...`** agar berkas lock/state (`dr-recovery-gate.lock`, `dr-gate.json`) dan staging lokal tidak pernah terbuat milik `root:root`.
- **Manajemen 5 Kunci DR & Kebijakan Offline Key (`Alternatif A1`):**
  1. `APP_KEY` (+ `APP_PREVIOUS_KEYS`) — enkripsi Laravel/cookie/2FA;
  2. `DRIVE_DR_STATE_HMAC_KEY` — penandatanganan state file & dual-interlock lokal;
  3. `DRIVE_DR_JOURNAL_SIGNING_KEY` (+ `DRIVE_DR_JOURNAL_KEY_ID` / `DRIVE_DR_JOURNAL_PREVIOUS_KEYS`) — penandatanganan batch outbox oleh delivery worker online;
  4. `DRIVE_DR_MANIFEST_HMAC_KEY` — penandatanganan offline manifest DR (`--signing-key-file`, **dilarang** hadir di container runtime aplikasi);
  5. `DRIVE_DR_CUTOFF_SIGNING_KEY` (+ `DRIVE_DR_CUTOFF_KEY_ID` / `DRIVE_DR_CUTOFF_PREVIOUS_KEYS`) — kunci otoritas independen untuk `authoritative_incident_cutoff` pasca-insiden (**dilarang** hadir di runtime aplikasi maupun worker delivery online).
  - Kebijakan resmi menggunakan **approved A1 independent physical storage (off-host WORM Object Lock) & offline manifest key management (`0400`)**; `KMS/HSM/Vault` dicatat hanya sebagai **opsi peningkatan terpisah**, bukan syarat wajib.
- **`DESIGN.md` & UI:** Tetap `Soft Forest Workspace` (`Plus Jakarta Sans`), Bahasa Indonesia, **0-diff** pada [DESIGN.md](file:///E:/bksda-superapp-stage7-sync/DESIGN.md).

---

## 3. Verifikasi Snapshot, Register Remediasi (`R1`–`R8` / `DEF-01`–`DEF-07`) & 23 Release Gates (`Gate #1`–`Gate #23`)

- **Snapshot Eksternal RC:** Dibuat dari Final RC commit worktree `chore/stage7-prod-sync-check` ke direktori eksternal via `create_post_stage4_snapshot.php --out-dir=...` sehingga working tree git tetap bersih (`git_dirty: false`, `mismatches: []`, `source_reconstruction_verified: true`). Nilai exact `FINAL_RC_SHA` dan hash `checksums.sha256` tercatat di laporan penerimaan eksternal.
- **Migrasi Aditif Terverifikasi di PG E2E `:5445` (`000002` & `000003` untouched):**
  - `2026_11_27_000002_add_official_archive_versioning_to_drive_files` dan `2026_11_27_000003_add_system_archive_reservation_and_pending_table` **dipertahankan 0-diff** terhadap `727f50e4`.
  - Unified RC menambahkan 3 migrasi aditif terpisah: `000004` (`harden_pending_archive_revision_and_staging`), `000005` (`create_dr_security_outbox_table`), dan `000006` (`create_dr_recovery_interlocks_table`). Dev `:5435` dan production **belum dimigrasi**.

### Register Defect (`DEF-01`–`DEF-07`) & Remediasi (`R1`–`R8`)

| ID | Ringkasan Temuan & Remediasi Unified RC | Komponen Kunci |
|---|---|---|
| **`DEF-01` / `R3`** | Revision-aware pending & staging (`A→B→A`), `25 MiB` per-file / `512 MiB` aggregate cap fail-closed, `recoverInterruptedStaging()`, proteksi replace/delete, out-of-order stale job guard | Migrasi `000004` + `PendingArchiveStagingService` + `ArchiveOfficialDocument` + `Stage7PendingArchiveRetentionTest` |
| **`DEF-02`** | `DRIVE_BUCKET` conflict & missing fail-closed, `APP_ENV=build`, `NEXT_BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_REVERB_*`, UID `www-data` & `service_healthy` di Dokploy/Prodlike | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.{dokploy,stage7-prodlike}.yml`, `prodlike-next-config.test.cjs` |
| **`DEF-03`** | `--apply` menyapu `sessions`, file sesi, `remember_token`, & menaikkan `dr_recovery_epoch` (`401 reason=dr_session_revoked`) | `DriveDrReconcileCommand` + `EnsureAccountSecure` + `Stage7DualInterlockAndSessionDrTest` |
| **`DEF-04` / `R5`** | Guard broadcast 3 event (`PortalNotificationCreated`, `UserAccessChanged`, `AdminInboxChanged`), `503` `/api/broadcasting/auth`, `reverb-dr-wrapper.sh` memutus WS aktif & menghentikan listener selama `LOCKED`, reconnect & reauth pasca `--reopen` | `reverb-dr-wrapper.sh` + `stage7-prodlike-runner.cjs` + `prodlike_probe.php` |
| **`DEF-05` / `R2`** | Dual-interlock DB (`000006`) + file state HMAC, `--dry-run` zero mutation, cross-process `flock` pada lockfile terpisah (`www-data` parity) + fault/crash tests tanpa deadlock LOCKED-first bootstrap | `DrRecoveryGate` + `Stage7DualInterlockAndSessionDrTest` |
| **`DEF-06`** | `BackfillArchiveDocuments` memfilter `AssignmentLetter::OFFICIAL_STATUSES` & pulih dari `staging_path` saat source lokal dihapus | `BackfillArchiveDocuments` + `Stage7PendingArchiveRetentionTest` + `Stage3cAcceptanceE2E` |
| **`DEF-07` / `R1` / `R8`** | Pemisahan `online_checkpoint` vs `authoritative_incident_cutoff` (`drive:dr-deliver-journal` & `drive:dr-generate-manifest` menolak false `COMPLETE` / `--sign` saat post-checkpoint tail tidak terverifikasi), 5 kunci DR, koreksi dokumen & revisi proposal `:5435`/`:9002` | `DeliverDrJournalCommand`, `GenerateDrManifestCommand`, `Stage7DrOutboxAndCompletenessTest`, dokumen Stage 7 |
| **`R4` / `R6` / `R7`** | Backup/restore DR non-empty local staging (`archive-pending` + `archive-ops` + Check-5b SHA-256), multi-connection PG `:5445` outbox `pg_advisory_xact_lock(7042005)` monotonicity, `trusted-runner-manifest.json` + diagnosa `idmwfp` pada `TC-411-02` | `Stage5BackupRestoreAndDrSecurityE2eTest`, `Stage5ConcurrencyE2eTest`, `stage4-runtime.cjs` |

### Register 23 Mandatory Release Gates (`Gate #1`–`Gate #23`)

| Gate | Nama Gate | Status Pra-Final Regression | Cakupan, Target & Syarat Penutup |
|---|---|---|---|
| `Gate #1` | Final unified release candidate | **`READY_FOR_COMMIT_AND_SNAPSHOT`** | Branch `chore/stage7-prod-sync-check` bersih (`git_dirty: false`) + snapshot eksternal terikat SHA. |
| `Gate #2` | Integrated regression | **`PENDING_FINAL_RC_RUN`** | 1x Full Commit-Bound Regression (`Layer 1–6`) + `trusted-runner-manifest.json` pada Final RC SHA (termasuk identifikasi `idmwfp` pada `TC-411-02` & 5 Excel gitignored). |
| `Gate #3` | Archive confidentiality | **`VERIFIED_CORE`** *(re-run Final RC)* | `Stage7SuratTugasCutiConfidentialityTest` + `Stage3cAcceptanceE2E` (`archiveHistoryAccessFor`). |
| `Gate #4` | Archive freshness | **`VERIFIED_CORE`** *(re-run Final RC)* | `DEF-06` `OFFICIAL_STATUSES` + SHA-256 freshness. |
| `Gate #5` | Pending archive retention | **`VERIFIED_WITH_R3`** *(re-run Final RC)* | `DEF-01` (`000004` + `R3`: concurrent replacement, caps `25/512 MiB`, crash recovery, stale historical job). |
| `Gate #6` | Quota reservation (`Opsi A`) | **`VERIFIED_CORE`** *(re-run Final RC)* | `000003` utuh + `reconcileQuotas()` `consistent: true`. |
| `Gate #7` | Actual PHP-FPM compatibility | **`VERIFIED_IN_PRODLIKE`** *(re-run Final RC)* | `PHP 8.4` (`128M`, OPcache, `0` OOM) di `bksda-stage7-prodlike`. |
| `Gate #8` | Multi-worker benchmark | **`VERIFIED_1_4W` / `ENV_LIMIT_8W`** | `workers_1/2/4` (`0` 5xx) di `prodlike`; `workers_8` terikat batas RAM host Windows 16 GiB. |
| `Gate #9` | Database cache | **`VERIFIED_IN_PRODLIKE`** *(re-run Final RC)* | `CACHE_STORE=database` tanpa Redis (`422x5->429`). |
| `Gate #10` | Database queue pause | **`VERIFIED_IN_PRODLIKE`** *(re-run Final RC)* | `queue:work --once` advisory lock + `release(60)` >90s pause (`attempts=0`, `503`) + restart parity `www-data` -> resume `0` failed jobs. |
| `Gate #11` | Scheduler | **`VERIFIED_IN_PRODLIKE`** *(re-run Final RC)* | `schedule:run` & `drive:reconcile-org-folders --dry-run` sebagai `www-data` exit `0`. |
| `Gate #12` | Reverb | **`VERIFIED_WITH_R5`** *(re-run Final RC)* | App guard 3 event + `503` `/api/broadcasting/auth` + `reverb-dr-wrapper.sh` WS disconnect/stop-listen/restart/reconnect (`R5`). |
| `Gate #13` | Hermes Agent | **`VERIFIED_CORE`** *(re-run Final RC)* | `dr503-recovery.test.mjs` (`2/2`) + `HermesSuratTugasCommand`. |
| `Gate #14` | Durable DR journal | **`REQUIREMENT_GAP`** (`DR_INFRA_PENDING: OPEN`) | Outbox `000005` + `R1` fail-closed manifest completeness + `R6` PG concurrency + probe WORM `11/11` teruji lokal; **infra A1 off-host WORM & offline manifest key management production masih `OPEN`**. |
| `Gate #15` | Actual operator authorization | **`PENDING_EXECUTION`** *(Lokal `R2`/`DEF-03` OK)* | Dual-interlock (`R2`) + session/epoch wipe (`DEF-03`) diuji lokal; operator & dual-control nyata menunggu Staging `VM 100`. |
| `Gate #16` | Production RPO/RTO | **`PENDING_EXECUTION`** *(Lab `:5446` saja)* | Lab DR `:5446` terukur lokal (termasuk `R4` non-empty staging); RPO/RTO skala production menunggu Staging `VM 100`. |
| `Gate #17` | Development read-only role | **`PROPOSAL_REVISED_R8`** *(Menunggu Fase 5)* | Proposal `bksda_ro_auditor` (`audit_ro_stage7` restricted views, zero `PUBLIC` mutation, zero `DROP OWNED BY`) siap disetujui Fase 5; nol koneksi ke `:5435`. |
| `Gate #18` | Development audit (`:5435` & `:9002`) | **`PENDING_EXECUTION`** *(Fase 5)* | Proposal `Q01`–`Q31` + RustFS `:9002` `s3:ListBucket`-only telah dry-run sintetis di `:5445`/`:9012`; menunggu persetujuan Fase 5. |
| `Gate #19` | Native Mobile E2E | **`ENVIRONMENT_LIMITATION`** (`DEC-06`) | Web-First split (`DEC-06`): `tsc` + Jest `448/448` di Layer 6; **Native Android physical-device E2E wajib sebelum rilis Android** (iOS tertunda). |
| `Gate #20` | Backup dan migration | **`VERIFIED_WITH_R4`** *(Dev/Staging/Prod belum)* | `000001`–`000006` + backup/restore persistent local staging (`archive-pending` & `archive-ops`, Check-5b SHA-256) diuji di `:5445`/`:5446`; `:5435`/Staging/Prod belum dimigrasi. |
| `Gate #21` | Staging | **`PENDING_EXECUTION`** *(Fase 6)* | Rehearsal Staging Proxmox (`VM 100`) belum diotorisasi. |
| `Gate #22` | Production configuration | **`VERIFIED_COMPOSE_RUNBOOK`** *(Docs R8)* | Compose YAML (`dokploy`, `prodlike`, `e2e`, `base`) lulus `config --quiet`; `docker-compose.prod.yml` berstatus legacy deprecated; preflight `SPJDIPA.xlsx`/`Folu.xlsx` terdokumentasi. |
| `Gate #23` | Deployment authorization | **`NO-GO` (`NOT AUTHORIZED`)** | Diblokir oleh Checkpoint Review #1, Fase 5, Fase 6 (`VM 100`), dan `DR_INFRA_PENDING: OPEN`. |

---

## 4. Preflight Deployment Production & Checklist Wajib Sebelum Otorisasi Lanjut

1. **Checklist Template Keuangan Gitignored (`SPJDIPA.xlsx` & `Folu.xlsx`):**
   - `SpjDipaExcelService` dan `SpjFoluExcelService` membaca template `backend/storage/app/templates/SPJDIPA.xlsx` dan `backend/storage/app/templates/Folu.xlsx` (atau root fallback) yang bersifat **gitignored** (dalam suite unit PHPUnit, 5 test `KeuanganSpjDipaExcelTest`/`KeuanganSpjTest` memverifikasi perilaku terhadap workbook nyata tersebut ketika template terpasang; di env tanpa file binary produksi tersebut, test gagal karena missing template bukan karena regresi logika).
   - **Wajib sebelum go-live Staging/Production:** Pastikan `SPJDIPA.xlsx` dan `Folu.xlsx` ter-mount/tersedia dan terbaca oleh user `www-data` di dalam volume persisten `/var/www/storage/app/templates/` sebelum mengaktifkan modul Keuangan.
2. **Standar Eksekusi `docker exec`:** Gunakan selalu `docker exec -u www-data <container> php artisan ...` pada `docker-compose.dokploy.yml` maupun `docker-compose.stage7-prodlike.yml`.
3. **Penutupan `DR_INFRA_PENDING: OPEN` (`Alternatif A1`):** Provisioning bucket WORM Object Lock terisolasi pada penyimpanan fisik independen di luar cluster aplikasi, pemisahan 5 kunci DR (`DRIVE_DR_MANIFEST_HMAC_KEY` dan `DRIVE_DR_CUTOFF_SIGNING_KEY` dikelola secara offline `0400` di luar container runtime/delivery), serta uji `drive:dr-deliver-journal` + `drive:dr-generate-manifest` + `drive:dr-reconcile`. *(Opsi KMS/HSM/Vault dapat ditambahkan kemudian sebagai peningkatan opsional.)*
4. **Persetujuan Bertahap (`STOP AT CHECKPOINT REVIEW #1`):**
   - **Fase 5 (`NOT AUTHORIZED`):** Persetujuan eksplisit pemilik lingkungan dev untuk menjalankan audit read-only `:5435` (`Q01`–`Q31`) dan RustFS `:9002` (`s3:ListBucket` only) sesuai [stage7-dev-db-readonly-audit-proposal.md](file:///E:/bksda-superapp-stage7-sync/docs/testing/drive-e2e/stage7-dev-db-readonly-audit-proposal.md).
   - **Fase 6 (`NOT AUTHORIZED`):** Rehearsal Staging Proxmox (`VM 100`) termasuk Native Android physical-device E2E sebelum rilis Android (`DEC-06`).
   - **Production Deployment (`NOT AUTHORIZED`):** Menunggu seluruh 23 gate tertutup dan persetujuan rilis eksplisit.
