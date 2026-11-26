const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const {
  verifyLiveServerIsolation,
  attachNetworkIsolationGuard,
} = require("./helpers/safety-guard.cjs");
const {
  BACKEND_ROOT,
  FRONTEND_ROOT,
  buildSanitizedBaseEnv,
  startIsolatedServers,
  launchIsolatedChromium,
} = require("./helpers/e2e-env-bridge.cjs");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function runStage3bPhpBridge(action, payloadObj = {}) {
  const script = `<?php
require '${BACKEND_ROOT.replace(/\\/g, "/")}/tests/Support/DriveE2E/phpunit-e2e-bootstrap.php';
use App\\Jobs\\ArchiveOfficialDocument;
use App\\Models\\DriveFile;
use App\\Models\\DriveUnit;
use App\\Models\\User;
use App\\Modules\\Bmn\\Models\\Location;
use App\\Modules\\Kepegawaian\\Models\\Employee;
use App\\Modules\\SuratTugas\\Models\\AssignmentLetter;
use App\\Support\\Security\\DriveAccess;
use Illuminate\\Support\\Facades\\DB;
use Illuminate\\Support\\Facades\\Hash;
use Illuminate\\Support\\Facades\\Storage;
use Tests\\Support\\DriveE2E\\IntegrityAndCleanupService;

$input = json_decode(getenv('E2E_BRIDGE_INPUT') ?: '{}', true) ?: [];
$action = (string) ($input['action'] ?? '');
$runId = (string) ($input['run_id'] ?? '');

if ($action === 'provision') {
    IntegrityAndCleanupService::acquireRunLock($runId, 'BROWSER_E2E');
    $auditCursor = (int) (DB::table('audit_logs')->max('id') ?? 0);
    $folderCursor = (int) (DB::table('drive_folders')->max('id') ?? 0);
    $fileCursor = (int) (DB::table('drive_files')->max('id') ?? 0);
    $shareCursor = (int) (DB::table('drive_shares')->max('id') ?? 0);

    $balaiLoc = Location::where('code', 'balai-samarinda')->firstOrFail();
    $balaiUnit = DriveUnit::where('id', $balaiLoc->drive_unit_id)->firstOrFail();
    $short = bin2hex(random_bytes(3));
    $mkPass = fn () => 'E2e!Ui#' . bin2hex(random_bytes(6));

    $userIds = [];
    $empIds = [];
    $memberIds = [];

    $mkAccount = function (string $prefix, string $name, string $role, bool $asOfficeAdmin = false) use (&$userIds, &$empIds, &$memberIds, $balaiLoc, $balaiUnit, $short, $mkPass): array {
        $nip = '9988' . random_int(10000000, 99999999) . random_int(1000, 9999);
        $pwd = $mkPass();
        $emp = Employee::create([
            'nip' => $nip,
            'nama_lengkap' => $name,
            'email' => strtolower("{$prefix}.{$short}") . '@e2e.bksda.invalid',
            'jabatan' => "{$name} E2E",
            'satuan_kerja' => $balaiLoc->effectiveUnitKerja(),
            'location_id' => $balaiLoc->id,
            'is_active' => true,
        ]);
        $empIds[] = (int) $emp->id;

        $user = User::create([
            'name' => $name,
            'username' => $nip,
            'email' => $emp->email,
            'password' => Hash::make($pwd),
            'must_change_password' => false,
            'role' => $asOfficeAdmin ? 'admin' : $role,
            'access_modules' => ['drive'],
            'module_roles' => ['drive' => ($role === 'super_admin' || $asOfficeAdmin) ? 'admin' : 'user'],
            'permissions' => [],
            'is_active' => true,
        ]);
        $userIds[] = (int) $user->id;

        if ($asOfficeAdmin) {
            $memberIds[] = (int) DB::table('drive_unit_members')->insertGetId([
                'drive_unit_id' => $balaiUnit->id,
                'user_id' => $user->id,
                'role' => DriveAccess::ROLE_OFFICE_ADMIN,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        return [
            'user_id' => (int) $user->id,
            'employee_id' => (int) $emp->id,
            'username' => $nip,
            'password' => $pwd,
        ];
    };

    $sa = $mkAccount('sa', 'Super Admin UI E2E', 'super_admin', false);
    $adm = $mkAccount('adm', 'Admin Kantor Balai UI E2E', 'pegawai', true);
    $usr = $mkAccount('usr', 'Pegawai Balai UI E2E', 'pegawai', false);

    $stRel = "surat_tugas/ui-smoke-{$runId}.pdf";
    Storage::disk('local')->put($stRel, "%PDF-1.4\n%E2E Stage 3B UI Smoke Archive\n");
    $letter = AssignmentLetter::create([
        'nomor_surat' => 'ST-UI-' . strtoupper($short),
        'maksud_tujuan' => 'Uji Tampilan Arsip Terkunci Stage 3B',
        'tanggal_mulai' => date('Y-m-d'),
        'tanggal_selesai' => date('Y-m-d'),
        'tempat_tujuan' => 'Samarinda',
        'sumber_dana' => 'dipa',
        'status' => 'approved',
        'file_surat_path' => $stRel,
        'created_by' => $adm['user_id'],
    ]);
    $letter->employees()->attach($usr['employee_id']);

    ArchiveOfficialDocument::dispatchSync(
        'surat_tugas',
        $letter->id,
        'local',
        $stRel,
        "ST-UI-Arsip-{$short}.pdf",
        $balaiUnit->id,
        $adm['user_id'],
        true
    );

    $archiveFile = DriveFile::where('source_module', 'surat_tugas')->where('source_id', (string) $letter->id)->firstOrFail();

    IntegrityAndCleanupService::writeManifestAtomic($runId, [
        'status' => 'running',
        'pid' => (int) ($input['pid'] ?? getmypid()),
        'profile' => 'BROWSER_E2E',
        'cursors' => [
            'audit_logs' => $auditCursor,
            'drive_folders' => $folderCursor,
            'drive_files' => $fileCursor,
            'drive_shares' => $shareCursor,
        ],
        'resources' => [
            'user_ids' => $userIds,
            'employee_ids' => $empIds,
            'drive_unit_member_ids' => $memberIds,
            'st_assignment_letter_ids' => [(string) $letter->id],
            'local_files' => [$stRel],
            'drive_file_ids' => [(int) $archiveFile->id],
            'drive_folder_ids' => [(int) $archiveFile->folder_id],
            's3_objects' => [['bucket' => (string) config('filesystems.disks.drive.bucket', 'bksda-drive-e2e'), 'key' => (string) $archiveFile->s3_key]],
        ],
    ]);

    echo json_encode([
        'accounts' => [
            'super_admin' => $sa,
            'office_admin' => $adm,
            'user' => $usr,
        ],
        'balai_unit_id' => (int) $balaiUnit->id,
        'archive_year_folder_id' => (int) $archiveFile->folder_id,
        'archive_file_name' => (string) $archiveFile->name,
        'cursors' => [
            'audit_logs' => $auditCursor,
            'drive_folders' => $folderCursor,
            'drive_files' => $fileCursor,
            'drive_shares' => $shareCursor,
        ],
    ]);
} elseif ($action === 'cleanup') {
    $cursors = $input['cursors'] ?? [];
    foreach (DB::table('drive_folders')->where('id', '>', (int) ($cursors['drive_folders'] ?? 0))->pluck('id') as $fid) {
        IntegrityAndCleanupService::appendPendingResource($runId, 'drive_folder_id', (int) $fid);
    }
    foreach (DB::table('drive_files')->where('id', '>', (int) ($cursors['drive_files'] ?? 0))->get(['id', 's3_key']) as $f) {
        IntegrityAndCleanupService::appendPendingResource($runId, 'drive_file_id', (int) $f->id);
        if (! empty($f->s3_key)) {
            IntegrityAndCleanupService::appendPendingResource($runId, 's3_key', (string) $f->s3_key);
        }
    }
    foreach (DB::table('drive_shares')->where('id', '>', (int) ($cursors['drive_shares'] ?? 0))->pluck('id') as $sid) {
        IntegrityAndCleanupService::appendPendingResource($runId, 'drive_share_id', (int) $sid);
    }
    foreach (DB::table('audit_logs')->where('id', '>', (int) ($cursors['audit_logs'] ?? 0))->pluck('id') as $aid) {
        IntegrityAndCleanupService::appendPendingResource($runId, 'audit_log_id', (int) $aid);
    }

    $receipt = IntegrityAndCleanupService::cleanupRun($runId, true);
    IntegrityAndCleanupService::releaseRunLock($runId);
    $integrity = IntegrityAndCleanupService::scanIntegrity();
    $quotas = IntegrityAndCleanupService::reconcileQuotas();
    echo json_encode([
        'receipt' => $receipt,
        'integrity' => $integrity,
        'quotas' => $quotas,
    ]);
} else {
    fwrite(STDERR, "Unknown action: $action\\n");
    exit(2);
}
`;
  const env = buildSanitizedBaseEnv();
  env.E2E_PROFILE = "INTEGRATION_E2E";
  env.E2E_BRIDGE_INPUT = JSON.stringify({ action, ...payloadObj });

  const out = execFileSync("php", [], {
    cwd: BACKEND_ROOT,
    env,
    input: script,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(out.trim());
}

async function loginViaUi(context, frontendUrl, creds) {
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto(`${frontendUrl}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.fill('input[name="username"]', creds.username);
  await page.fill('input[name="password"]', creds.password);

  const [loginResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/login") && r.request().method() === "POST", { timeout: 60000 }),
    page.click('button[type="submit"]'),
  ]);
  if (loginResp.status() !== 200) {
    throw new Error(`UI login gagal untuk ${creds.username}: HTTP ${loginResp.status()}`);
  }

  const deadline = Date.now() + 60000;
  let hasToken = false;
  while (Date.now() < deadline) {
    try {
      hasToken = await page.evaluate(() => Boolean(window.localStorage.getItem("bksda_token")));
      if (hasToken && !page.url().includes("/login")) break;
    } catch {
      // ignore navigation race
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!hasToken) {
    throw new Error(`Token localStorage tidak terbentuk untuk ${creds.username}`);
  }

  return { page, consoleErrors, pageErrors };
}

async function main() {
  const runId = `stage3b_ui_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const tsconfigPath = path.join(FRONTEND_ROOT, "tsconfig.json");
  const tsconfigShaBefore = sha256File(tsconfigPath);

  let servers = null;
  let browser = null;
  let provisioned = null;
  let networkViolationsAll = [];

  try {
    servers = await startIsolatedServers();
    const isolation = await verifyLiveServerIsolation({
      backendUrl: servers.backendUrl,
      frontendUrl: servers.frontendUrl,
    });

    provisioned = runStage3bPhpBridge("provision", { run_id: runId, pid: process.pid });
    const launched = await launchIsolatedChromium(chromium);
    browser = launched.browser;

    const results = {};

    // 1. SUPER ADMIN
    {
      const ctx = await browser.newContext();
      const netViolations = await attachNetworkIsolationGuard(ctx);
      const { page, consoleErrors, pageErrors } = await loginViaUi(ctx, servers.frontendUrl, provisioned.accounts.super_admin);

      const [driveResp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/drive") && r.request().method() === "GET", { timeout: 60000 }),
        page.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded", timeout: 60000 }),
      ]);
      if (driveResp.status() !== 200) throw new Error(`SA /drive HTTP ${driveResp.status()}`);

      await page.waitForSelector('button:has-text("Arsip Nonaktif")', { timeout: 20000 });
      const hasOfficeAdminBtn = (await page.locator('button:has-text("Kelola Admin Kantor")').count()) > 0;
      const hasHandoverBtn = (await page.locator('button:has-text("Arsip Nonaktif")').count()) > 0;
      const hasLegacyText = ((await page.textContent("body")) || "").includes("Atur Admin Resor");

      // Verifikasi halaman IAM Kepegawaian & endpoint terpusat `drive_admin_scope` via sesi UI Super Admin
      await page.goto(`${servers.frontendUrl}/kepegawaian/employees`, { waitUntil: "domcontentloaded", timeout: 60000 });
      const iamScopePayload = await page.evaluate(async (empId) => {
        const token = window.localStorage.getItem("bksda_token");
        const res = await fetch(`/api/kepegawaian/employees/${empId}/access`, {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
        });
        return { status: res.status, body: await res.json() };
      }, provisioned.accounts.office_admin.employee_id);

      const iamScopeConsistent =
        iamScopePayload.status === 200 &&
        iamScopePayload.body?.data?.drive_admin_scope?.consistent === true &&
        iamScopePayload.body?.data?.drive_admin_scope?.assigned_unit_id === provisioned.balai_unit_id;

      results.super_admin = {
        has_kelola_admin_kantor: hasOfficeAdminBtn,
        has_arsip_nonaktif: hasHandoverBtn,
        has_legacy_atur_admin_resor: hasLegacyText,
        iam_office_admin_scope_consistent: iamScopeConsistent,
        console_errors: consoleErrors,
        page_errors: pageErrors,
      };
      networkViolationsAll.push(...netViolations);
      await ctx.close();

      if (hasOfficeAdminBtn || !hasHandoverBtn || hasLegacyText || !iamScopeConsistent) {
        throw new Error(`Super Admin capability UI mismatch: ${JSON.stringify(results.super_admin)}`);
      }
    }

    // 2. ADMIN KANTOR BALAI
    {
      const ctx = await browser.newContext();
      const netViolations = await attachNetworkIsolationGuard(ctx);
      const { page, consoleErrors, pageErrors } = await loginViaUi(ctx, servers.frontendUrl, provisioned.accounts.office_admin);

      const [driveResp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/drive") && r.request().method() === "GET", { timeout: 60000 }),
        page.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded", timeout: 60000 }),
      ]);
      if (driveResp.status() !== 200) throw new Error(`ADM /drive HTTP ${driveResp.status()}`);

      await page.waitForSelector('button:has-text("Arsip Nonaktif")', { timeout: 20000 });
      const hasOfficeAdminBtn = (await page.locator('button:has-text("Kelola Admin Kantor")').count()) > 0;
      const hasHandoverBtn = (await page.locator('button:has-text("Arsip Nonaktif")').count()) > 0;
      const hasAdminKantorBadge = (await page.locator('span:has-text("Admin Kantor")').count()) > 0;
      const hasLegacyText = ((await page.textContent("body")) || "").includes("Atur Admin Resor");

      results.office_admin = {
        has_kelola_admin_kantor: hasOfficeAdminBtn,
        has_arsip_nonaktif: hasHandoverBtn,
        has_sidebar_admin_kantor_badge: hasAdminKantorBadge,
        has_legacy_atur_admin_resor: hasLegacyText,
        console_errors: consoleErrors,
        page_errors: pageErrors,
      };
      networkViolationsAll.push(...netViolations);
      await ctx.close();

      if (hasOfficeAdminBtn || !hasHandoverBtn || !hasAdminKantorBadge || hasLegacyText) {
        throw new Error(`Admin Kantor capability UI mismatch: ${JSON.stringify(results.office_admin)}`);
      }
    }

    // 3. ORDINARY USER + LOCKED OFFICIAL ARCHIVE BADGE CHECK
    {
      const ctx = await browser.newContext();
      const netViolations = await attachNetworkIsolationGuard(ctx);
      const { page, consoleErrors, pageErrors } = await loginViaUi(ctx, servers.frontendUrl, provisioned.accounts.user);

      const archiveUrl = `${servers.frontendUrl}/drive?space=${provisioned.balai_unit_id}&folder_id=${provisioned.archive_year_folder_id}`;
      const [driveResp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/api/drive") && r.request().method() === "GET", { timeout: 60000 }),
        page.goto(archiveUrl, { waitUntil: "domcontentloaded", timeout: 60000 }),
      ]);
      if (driveResp.status() !== 200) throw new Error(`User /drive archive HTTP ${driveResp.status()}`);

      await page.waitForSelector(`text=${provisioned.archive_file_name}`, { timeout: 20000 });
      const hasOfficeAdminBtn = (await page.locator('button:has-text("Kelola Admin Kantor")').count()) > 0;
      const hasHandoverBtn = (await page.locator('button:has-text("Arsip Nonaktif")').count()) > 0;
      const hasArsipResmiBadge = (await page.locator('span:has-text("Arsip Resmi")').count()) > 0;
      const hasLegacyText = ((await page.textContent("body")) || "").includes("Atur Admin Resor");

      // Buka menu opsi berkas arsip resmi -> Preview & Unduh ada, tanpa Ganti Nama / Buang ke Sampah / Pindahkan ke...
      await page.click(`button[aria-label="Opsi berkas ${provisioned.archive_file_name}"]`);
      await page.waitForSelector('[role="menu"]', { timeout: 10000 });
      const menuText = (await page.locator('[role="menu"]').textContent()) || "";
      const hasPreview = menuText.includes("Preview");
      const hasDownload = menuText.includes("Unduh");
      const hasDestructiveAction =
        menuText.includes("Ganti Nama") ||
        menuText.includes("Buang ke Sampah") ||
        menuText.includes("Pindahkan ke...") ||
        menuText.includes("Alihkan Kepemilikan");

      results.ordinary_user = {
        has_kelola_admin_kantor: hasOfficeAdminBtn,
        has_arsip_nonaktif: hasHandoverBtn,
        has_legacy_atur_admin_resor: hasLegacyText,
        has_arsip_resmi_badge: hasArsipResmiBadge,
        archive_menu_has_preview_and_download: hasPreview && hasDownload,
        archive_menu_has_destructive_action: hasDestructiveAction,
        console_errors: consoleErrors,
        page_errors: pageErrors,
      };
      networkViolationsAll.push(...netViolations);
      await ctx.close();

      if (
        hasOfficeAdminBtn ||
        hasHandoverBtn ||
        hasLegacyText ||
        !hasArsipResmiBadge ||
        !hasPreview ||
        !hasDownload ||
        hasDestructiveAction
      ) {
        throw new Error(`Ordinary User / Arsip Resmi UI mismatch: ${JSON.stringify(results.ordinary_user)}`);
      }
    }

    if (networkViolationsAll.length > 0) {
      throw new Error(`Network isolation violations detected: ${JSON.stringify(networkViolationsAll)}`);
    }

    await browser.close();
    browser = null;
    await servers.stop();
    servers = null;

    const cleanupRes = runStage3bPhpBridge("cleanup", {
      run_id: runId,
      cursors: provisioned.cursors,
    });
    const cursors = provisioned.cursors;
    provisioned = null;

    const tsconfigShaAfter = sha256File(tsconfigPath);
    if (tsconfigShaBefore !== tsconfigShaAfter) {
      throw new Error(`tsconfig.json berubah: ${tsconfigShaBefore} !== ${tsconfigShaAfter}`);
    }
    if (!cleanupRes.integrity?.clean || !cleanupRes.quotas?.consistent) {
      throw new Error(`Post-smoke integrity/quota tidak bersih: ${JSON.stringify(cleanupRes)}`);
    }

    const evidence = {
      status: "PASS",
      run_id: runId,
      executed_at: new Date().toISOString(),
      isolation,
      role_checks: results,
      network_violations: networkViolationsAll,
      tsconfig_sha256_before: tsconfigShaBefore,
      tsconfig_sha256_after: tsconfigShaAfter,
      tsconfig_unchanged: tsconfigShaBefore === tsconfigShaAfter,
      integrity: cleanupRes.integrity,
      quotas: cleanupRes.quotas,
    };

    const outPath = path.join(BACKEND_ROOT, "storage", "e2e", "runs", "stage3b-browser-ui-smoke.json");
    const tmpPath = `${outPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(evidence, null, 2), "utf8");
    fs.renameSync(tmpPath, outPath);

    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (servers) {
      await servers.stop().catch(() => {});
    }
    if (provisioned) {
      try {
        runStage3bPhpBridge("cleanup", { run_id: runId, cursors: provisioned.cursors });
      } catch (err) {
        console.error("Cleanup fallback gagal:", err.message);
        process.exitCode = 1;
      }
    }
  }
}

main().catch((err) => {
  console.error("STAGE 3B CAPABILITY UI SMOKE FAILED:", err);
  process.exit(1);
});
