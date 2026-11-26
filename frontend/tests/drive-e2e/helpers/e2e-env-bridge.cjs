const fs = require("fs");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { parseEnvFile, validateFrontendEnvConfig } = require("./safety-guard.cjs");

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const BACKEND_ROOT = path.join(REPO_ROOT, "backend");
const FRONTEND_ROOT = path.join(REPO_ROOT, "frontend");

const STRIP_ENV_KEYS = [
  "APP_ENV", "APP_KEY", "APP_DEBUG", "APP_URL", "PUBLIC_APP_URL", "FRONTEND_URL",
  "DB_CONNECTION", "DB_HOST", "DB_PORT", "DB_DATABASE", "DB_USERNAME", "DB_PASSWORD",
  "DRIVE_BUCKET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_BUCKET",
  "AWS_ENDPOINT", "STORAGE_PUBLIC_ENDPOINT", "AWS_URL", "MAIL_MAILER",
  "RESEND_API_KEY", "BREVO_SMTP_KEY", "BROADCAST_CONNECTION", "CACHE_STORE",
  "CACHE_PREFIX", "SESSION_DRIVER", "SESSION_COOKIE", "QUEUE_CONNECTION",
  "REVERB_APP_KEY", "SUPABASE_ENDPOINT", "SUPABASE_BUCKET", "SUPABASE_URL",
  "NEXT_PUBLIC_E2E_MODE", "NEXT_DIST_DIR", "NEXT_PUBLIC_BACKEND_URL",
  "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_STORAGE_URL", "NEXT_E2E_CONNECT_SOURCES",
  "NEXT_PUBLIC_REVERB_APP_KEY", "NEXT_PUBLIC_REVERB_HOST", "NEXT_PUBLIC_REVERB_PORT",
  "NEXT_PUBLIC_REVERB_SCHEME", "PORT", "HOST",
  "E2E_OVERRIDE_TWO_FACTOR_ENFORCE", "E2E_OVERRIDE_DRIVE_PUBLIC_SHARE",
];

function buildSanitizedBaseEnv() {
  const clean = { ...process.env };
  for (const key of STRIP_ENV_KEYS) {
    delete clean[key];
  }
  return clean;
}

function runPhpE2eAction(action, payloadObj = {}) {
  const script = `<?php
require '${BACKEND_ROOT.replace(/\\/g, "/")}/tests/Support/DriveE2E/phpunit-e2e-bootstrap.php';
$input = json_decode(getenv('E2E_BRIDGE_INPUT') ?: '{}', true) ?: [];
$action = (string) ($input['action'] ?? '');
$runId = (string) ($input['run_id'] ?? '');
if ($action === 'provision_smoke') {
    \\Tests\\Support\\DriveE2E\\IntegrityAndCleanupService::acquireRunLock($runId, 'BROWSER_E2E');
    $res = \\Tests\\Support\\DriveE2E\\AccountRegistryBuilder::provisionSingleSmokeAccount($runId);
    \\Tests\\Support\\DriveE2E\\IntegrityAndCleanupService::writeManifestAtomic($runId, [
        'status' => 'running',
        'pid' => (int) ($input['pid'] ?? getmypid()),
        'profile' => 'BROWSER_E2E',
        'resources' => [
            'user_ids' => [$res['account']['user_id']],
            'employee_ids' => [$res['account']['employee_id']],
            'drive_unit_member_ids' => $res['account']['drive_unit_member_id'] ? [$res['account']['drive_unit_member_id']] : [],
        ],
    ]);
    echo json_encode($res);
} elseif ($action === 'cleanup_smoke') {
    $receipt = \\Tests\\Support\\DriveE2E\\IntegrityAndCleanupService::cleanupRun($runId, true);
    \\Tests\\Support\\DriveE2E\\IntegrityAndCleanupService::releaseRunLock($runId);
    $scan = \\Tests\\Support\\DriveE2E\\IntegrityAndCleanupService::scanIntegrity();
    echo json_encode(['receipt' => $receipt, 'integrity' => $scan]);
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
    maxBuffer: 1024 * 1024,
  });
  return JSON.parse(out.trim());
}

async function waitForHttp(url, timeoutMs = 90000, label = url) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "timeout";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) {
        return res;
      }
      lastErr = `HTTP ${res.status}`;
    } catch (e) {
      lastErr = e.message;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timeout menunggu ${label} siap (${timeoutMs}ms): ${lastErr}`);
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], { stdio: "ignore" });
    } else {
      process.kill(-proc.pid, "SIGTERM");
    }
  } catch {
    // Already exited
  }
}

function createTsconfigGuard(
  tsconfigPath = path.join(FRONTEND_ROOT, "tsconfig.json"),
  backupPath = path.join(BACKEND_ROOT, "storage", "e2e", "backups", "tsconfig.e2e.bak")
) {
  if (fs.existsSync(tsconfigPath) && !fs.existsSync(backupPath)) {
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, fs.readFileSync(tsconfigPath));
  }
  const restore = () => {
    process.removeListener("exit", restore);
    process.removeListener("SIGINT", restore);
    process.removeListener("SIGTERM", restore);
    if (!fs.existsSync(backupPath)) return;
    const origBytes = fs.readFileSync(backupPath);
    if (!fs.existsSync(tsconfigPath) || !fs.readFileSync(tsconfigPath).equals(origBytes)) {
      fs.writeFileSync(tsconfigPath, origBytes);
    }
    fs.rmSync(backupPath, { force: true });
  };
  process.once("exit", restore);
  process.once("SIGINT", restore);
  process.once("SIGTERM", restore);
  return { restore, backupPath };
}

const ALLOWED_BACKEND_OVERRIDES = {
  E2E_OVERRIDE_TWO_FACTOR_ENFORCE: "two_factor_enforce",
  E2E_OVERRIDE_DRIVE_PUBLIC_SHARE: "drive_public_share_enabled",
};

function sanitizeBackendOverrides(overrides = {}) {
  const result = {};
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_BACKEND_OVERRIDES, key)) {
      throw new Error(`Forbidden backend override key: ${key}`);
    }
    if (value !== "true" && value !== "false" && typeof value !== "boolean") {
      throw new Error(`Invalid override value for ${key}: ${value}`);
    }
    result[key] = String(value);
  }
  return result;
}

async function fetchBackendIdentity() {
  const res = await fetch("http://127.0.0.1:8001/__e2e_identity", { method: "GET" });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text) };
}

async function waitForPortClosed(url, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      await fetch(url, { method: "GET" });
      await new Promise((r) => setTimeout(r, 150));
    } catch {
      return;
    }
  }
}

async function spawnBackendProcess(beEnv, logs, overrides = {}) {
  const cleanOverrides = sanitizeBackendOverrides(overrides);
  const backendSpawnEnv = {
    ...buildSanitizedBaseEnv(),
    ...beEnv,
    ...cleanOverrides,
    E2E_PROFILE: "INTEGRATION_E2E",
    LARAVEL_STORAGE_PATH: path.join(BACKEND_ROOT, "storage", "e2e"),
  };

  const backendProc = spawn(
    "php",
    [
      "-d",
      "variables_order=EGPCS",
      "-S",
      "127.0.0.1:8001",
      "-t",
      "public",
      "tests/Support/DriveE2E/e2e-server-router.php",
    ],
    {
      cwd: BACKEND_ROOT,
      env: backendSpawnEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );
  backendProc.stdout.on("data", (d) => logs.backend.push(d.toString()));
  backendProc.stderr.on("data", (d) => logs.backend.push(d.toString()));

  await waitForHttp("http://127.0.0.1:8001/__e2e_identity", 30000, "Laravel E2E (:8001)");
  const { status, json } = await fetchBackendIdentity();
  if (status !== 200 || !json.guard_passed) {
    killProcessTree(backendProc);
    throw new Error(`Laravel E2E identity check failed (${status}): ${JSON.stringify(json)}`);
  }
  for (const [overrideKey, identityField] of Object.entries(ALLOWED_BACKEND_OVERRIDES)) {
    if (Object.prototype.hasOwnProperty.call(cleanOverrides, overrideKey)) {
      const expectedBool = cleanOverrides[overrideKey] === "true";
      if (Boolean(json[identityField]) !== expectedBool) {
        killProcessTree(backendProc);
        throw new Error(
          `Override verification mismatch for ${overrideKey}: expected ${expectedBool}, got ${json[identityField]}`
        );
      }
    }
  }
  return backendProc;
}

async function startIsolatedServers(options = {}) {
  const feEnv = validateFrontendEnvConfig(FRONTEND_ROOT);
  const beEnv = parseEnvFile(path.join(BACKEND_ROOT, ".env.e2e"));
  const logs = { backend: [], frontend: [] };

  let currentBackendProc = await spawnBackendProcess(beEnv, logs, options.backendEnvOverrides || {});

  const guardRequireFlag = `--require=${path.join(__dirname, "node-outbound-guard.cjs").replace(/\\/g, "/")}`;
  const baseEnvSanitized = buildSanitizedBaseEnv();
  const prevNodeOpts = String(baseEnvSanitized.NODE_OPTIONS || "").trim();
  const frontendSpawnEnv = {
    ...baseEnvSanitized,
    ...feEnv,
    NODE_ENV: "development",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_OPTIONS: prevNodeOpts ? `${prevNodeOpts} ${guardRequireFlag}` : guardRequireFlag,
  };

  const tsconfigGuard = createTsconfigGuard();

  const nextBin = path.join(FRONTEND_ROOT, "node_modules", "next", "dist", "bin", "next");
  const frontendProc = spawn(
    process.execPath,
    [nextBin, "dev", "-H", "127.0.0.1", "-p", "3001"],
    {
      cwd: FRONTEND_ROOT,
      env: frontendSpawnEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );
  frontendProc.stdout.on("data", (d) => logs.frontend.push(d.toString()));
  frontendProc.stderr.on("data", (d) => logs.frontend.push(d.toString()));

  try {
    await waitForHttp("http://127.0.0.1:3001/login", 120000, "Next.js E2E (:3001)");
  } catch (err) {
    killProcessTree(frontendProc);
    killProcessTree(currentBackendProc);
    tsconfigGuard.restore();
    const tail = logs.frontend.join("").slice(-1500);
    throw new Error(`${err.message}\nNext.js E2E stderr/stdout tail:\n${tail}`);
  }

  return {
    backendUrl: "http://127.0.0.1:8001",
    frontendUrl: "http://127.0.0.1:3001",
    logs,
    restartBackendWithOverrides: async (overrides = {}) => {
      // Stop ONLY the runner-spawned backend PID (never kill by port blindly).
      killProcessTree(currentBackendProc);
      await waitForPortClosed("http://127.0.0.1:8001/__e2e_identity", 5000);
      currentBackendProc = await spawnBackendProcess(beEnv, logs, overrides);
      return fetchBackendIdentity();
    },
    restoreStandardBackend: async () => {
      killProcessTree(currentBackendProc);
      await waitForPortClosed("http://127.0.0.1:8001/__e2e_identity", 5000);
      currentBackendProc = await spawnBackendProcess(beEnv, logs, {});
      return fetchBackendIdentity();
    },
    stop: async () => {
      killProcessTree(frontendProc);
      killProcessTree(currentBackendProc);
      await new Promise((r) => setTimeout(r, 500));
      tsconfigGuard.restore();
    },
  };
}

async function launchIsolatedChromium(chromium) {
  try {
    const browser = await chromium.launch({ headless: true });
    return { browser, launcher: { mode: "playwright-default" } };
  } catch (firstErr) {
    const localBase = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
    if (localBase && fs.existsSync(localBase)) {
      const dirs = fs
        .readdirSync(localBase)
        .filter((d) => /^chromium-\d+$/i.test(d))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
      for (const dir of dirs) {
        const exe = path.join(localBase, dir, "chrome-win64", "chrome.exe");
        if (fs.existsSync(exe)) {
          const browser = await chromium.launch({ headless: true, executablePath: exe });
          return { browser, launcher: { mode: "local-ms-playwright", revision: dir, executablePath: exe } };
        }
      }
    }
    for (const channel of ["chrome", "msedge"]) {
      try {
        const browser = await chromium.launch({ headless: true, channel });
        return { browser, launcher: { mode: "channel", channel } };
      } catch {
        // try next channel
      }
    }
    throw firstErr;
  }
}

async function launchIsolatedBrowser(engineName, playwright) {
  if (engineName === "chromium") {
    return launchIsolatedChromium(playwright.chromium);
  }
  if (engineName !== "firefox" && engineName !== "webkit") {
    throw new Error(`Unsupported Playwright engine: ${engineName}`);
  }
  const engine = playwright[engineName];
  try {
    const browser = await engine.launch({ headless: true });
    return { browser, launcher: { mode: "playwright-default", engine: engineName } };
  } catch (firstErr) {
    const localBase = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
    if (localBase && fs.existsSync(localBase)) {
      const prefixRe = engineName === "firefox" ? /^firefox-\d+$/i : /^webkit-\d+$/i;
      const dirs = fs
        .readdirSync(localBase)
        .filter((d) => prefixRe.test(d))
        .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
      if (engineName === "webkit") {
        // Older incompatible host WebKit builds (e.g. webkit-2248 vs required webkit-2370) hang inspector IPC on newContext().
        throw new Error(
          `Executable doesn't exist for Playwright webkit (requires exact revision matching playwright-core/browsers.json; host cache only has incompatible revisions: [${dirs.join(", ")}]): ${firstErr.message}`
        );
      }
      for (const dir of dirs) {
        const exe = path.join(localBase, dir, "firefox", "firefox.exe");
        if (fs.existsSync(exe)) {
          const browser = await engine.launch({ headless: true, executablePath: exe });
          return { browser, launcher: { mode: "local-ms-playwright", engine: engineName, revision: dir, executablePath: exe } };
        }
      }
    }
    throw firstErr;
  }
}

module.exports = {
  REPO_ROOT,
  BACKEND_ROOT,
  FRONTEND_ROOT,
  buildSanitizedBaseEnv,
  createTsconfigGuard,
  waitForHttp,
  killProcessTree,
  runPhpE2eAction,
  startIsolatedServers,
  launchIsolatedChromium,
  launchIsolatedBrowser,
};
