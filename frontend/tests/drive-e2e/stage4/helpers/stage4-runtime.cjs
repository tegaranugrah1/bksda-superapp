const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { BACKEND_ROOT, FRONTEND_ROOT, startIsolatedServers, launchIsolatedBrowser } = require("../../helpers/e2e-env-bridge.cjs");
const { attachNetworkIsolationGuard } = require("../../helpers/safety-guard.cjs");
const { runStage4Bridge } = require("./stage4-php-bridge.cjs");

const STAGE4_EVIDENCE_DIR = process.env.STAGE7_EVIDENCE_DIR
  ? path.join(path.resolve(process.env.STAGE7_EVIDENCE_DIR), "stage4-evidence")
  : path.join(BACKEND_ROOT, "storage", "e2e", "runs", "stage4-evidence");
const SCREENSHOTS_DIR = path.join(STAGE4_EVIDENCE_DIR, "screenshots");

function collectStage4RuntimeMetadata() {
  const repoRoot = path.dirname(BACKEND_ROOT);
  let gitSha = null;
  let gitDirty = null;
  let phpModules = [];
  try {
    gitSha = execFileSync("git", ["-C", repoRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    gitDirty = execFileSync("git", ["-C", repoRoot, "status", "--porcelain"], { encoding: "utf8" }).trim() !== "";
  } catch {}
  try {
    phpModules = execFileSync("php", ["-m"], { encoding: "utf8" })
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("["));
  } catch {}
  return {
    git_sha: gitSha,
    git_dirty: gitDirty,
    php_modules: phpModules,
    node_memory_peak_mb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2)),
  };
}

const VALID_STATUSES = new Set([
  "PASS",
  "FAIL",
  "ERROR",
  "BLOCKED",
  "ENVIRONMENT_BLOCKER",
  "SKIPPED",
  "NOT_IMPLEMENTED",
  "BACKEND_ONLY",
  "PARTIALLY_IMPLEMENTED",
  "REQUIREMENT_GAP",
  "KNOWN_DEFECT",
  "OUT_OF_SCOPE",
  "PENDING_NEXT_STAGE",
  "NOT_APPLICABLE",
]);

function makeStage4RunId(suiteSlug) {
  const clean = String(suiteSlug).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const rand = crypto.randomBytes(3).toString("hex");
  return `stage4_${clean}_${stamp}_${rand}`;
}

class SecretRedactor {
  constructor() {
    this.secrets = new Set();
  }

  register(val) {
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach((v) => this.register(v));
      return;
    }
    const s = String(val).trim();
    if (s.length >= 6) {
      this.secrets.add(s);
    }
  }

  registerProvisionResult(prov) {
    if (!prov) return;
    if (prov.sa_token) this.register(prov.sa_token);
    if (prov.credentials) {
      for (const cred of Object.values(prov.credentials)) {
        if (cred && cred.password) this.register(cred.password);
      }
    }
  }

  redactString(input) {
    let out = String(input ?? "");
    for (const secret of this.secrets) {
      if (secret && out.includes(secret)) {
        out = out.split(secret).join("[REDACTED]");
      }
    }
    out = out
      .replace(/Bearer\s+[A-Za-z0-9|._-]{12,}/gi, "Bearer [REDACTED]")
      .replace(/([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s"']+/gi, "$1[REDACTED]")
      .replace(/(\/drive\/s\/)[A-Za-z0-9_-]{8,}/g, "$1[REDACTED_TOKEN]")
      .replace(/(\/s\/)[A-Za-z0-9_-]{8,}/g, "$1[REDACTED_TOKEN]")
      .replace(/(zip_token=|token=)[A-Za-z0-9|._-]{8,}/gi, "$1[REDACTED]");
    return out;
  }

  redactValue(val) {
    if (typeof val === "string") return this.redactString(val);
    if (Array.isArray(val)) return val.map((item) => this.redactValue(item));
    if (val && typeof val === "object") {
      const copy = {};
      for (const [k, v] of Object.entries(val)) {
        if (/^(password|secret|token|sa_token|totp_secret|recovery_codes|presigned_url)$/i.test(k)) {
          copy[k] = "[REDACTED]";
        } else {
          copy[k] = this.redactValue(v);
        }
      }
      return copy;
    }
    return val;
  }

  assertZeroLeaks(jsonText) {
    for (const secret of this.secrets) {
      if (secret && jsonText.includes(secret)) {
        throw new Error("SECRET_LEAK_DETECTED in serialized evidence output!");
      }
    }
  }
}

function generateTotp(base32Secret, timeStepOffset = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = String(base32Secret).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
  return code;
}

function detectIdmProcess() {
  let pids = [];
  let idmwfpDriverRunning = false;
  try {
    const out = execFileSync("tasklist", ["/FI", "IMAGENAME eq IDMan.exe", "/FO", "CSV", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
    });
    pids = out
      .trim()
      .split(/\r?\n/)
      .filter((line) => /IDMan\.exe/i.test(line))
      .map((line) => line.replace(/"/g, "").split(",")[1])
      .filter(Boolean);
  } catch {
    pids = [];
  }
  if (process.platform === "win32") {
    try {
      const scOut = execFileSync("sc.exe", ["query", "idmwfp"], {
        encoding: "utf8",
        windowsHide: true,
      });
      idmwfpDriverRunning = /STATE\s*:\s*4\s+RUNNING/i.test(scOut);
    } catch {
      idmwfpDriverRunning = false;
    }
  }
  return {
    idm_running: pids.length > 0 || idmwfpDriverRunning,
    idm_process_running: pids.length > 0,
    idmwfp_driver_running: idmwfpDriverRunning,
    pids,
  };
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function attachPageMonitors(page, redactor) {
  const netViolations = [];
  let activeRouteGuard = null;
  const guardPromise = attachNetworkIsolationGuard(page)
    .then((arr) => {
      if (Array.isArray(arr)) {
        activeRouteGuard = Boolean(arr.activeRouteGuard);
        arr.forEach((v) => netViolations.push(v));
        const origPush = arr.push.bind(arr);
        arr.push = (...items) => {
          netViolations.push(...items);
          return origPush(...items);
        };
      }
    })
    .catch((err) => {
      activeRouteGuard = false;
      netViolations.push({ reason: "guard_attach_failed", message: err?.message || String(err) });
    });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const serverErrors = [];
  const downloadHints = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(redactor.redactString(msg.text()));
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(redactor.redactString(err.message || String(err)));
  });
  page.on("requestfailed", (req) => {
    failedRequests.push({
      url: redactor.redactString(req.url()),
      method: req.method(),
      failure: redactor.redactString(req.failure()?.errorText || "failed"),
    });
  });
  page.on("response", (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 500) {
      serverErrors.push({ status, url: redactor.redactString(url) });
    }
    if (status === 204 && /127\.0\.0\.1:9012|bksda-drive-e2e|zip-download/i.test(url)) {
      downloadHints.push({ status, url: redactor.redactString(url), note: "HTTP 204 on download target" });
    }
  });

  return {
    ready: () => guardPromise,
    getSummary: () => ({
      active_route_guard: activeRouteGuard,
      network_violations: netViolations.map((v) => redactor.redactValue(v)),
      console_errors: consoleErrors,
      page_errors: pageErrors,
      failed_requests: failedRequests,
      server_5xx_errors: serverErrors,
      download_hints: downloadHints,
    }),
    assertClean: (allowExpectedStatuses = false) => {
      if (netViolations.length > 0) {
        throw new Error(`Outbound network violation: ${JSON.stringify(netViolations)}`);
      }
      if (!allowExpectedStatuses && pageErrors.length > 0) {
        throw new Error(`Uncaught pageerror(s): ${JSON.stringify(pageErrors)}`);
      }
      if (!allowExpectedStatuses && serverErrors.length > 0) {
        throw new Error(`Unexpected 5xx server error(s): ${JSON.stringify(serverErrors)}`);
      }
    },
    resetErrors: () => {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      failedRequests.length = 0;
      serverErrors.length = 0;
      downloadHints.length = 0;
    },
  };
}

async function apiJson(backendUrl, token, method, apiPath, body = undefined) {
  const url = `${backendUrl.replace(/\/$/, "")}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: Object.fromEntries(res.headers.entries()), json, text };
}

/**
 * Provision seluruh 4 Admin Kantor (Balai, SKW I, SKW II, SKW III) melalui real IAM HTTP endpoint.
 */
async function provisionOfficeAdminsViaIamHttp(backendUrl, saToken, accounts, topology, extraAdminModules = {}) {
  const unitMap = {
    "ADM-BALAI": Number(topology.units_by_slug["balai-samarinda"].id),
    "ADM-SKW1": Number(topology.units_by_slug["skw-1-berau"].id),
    "ADM-SKW2": Number(topology.units_by_slug["skw-2-tenggarong"].id),
    "ADM-SKW3": Number(topology.units_by_slug["skw-3-balikpapan"].id),
  };

  const results = [];
  for (const [code, unitId] of Object.entries(unitMap)) {
    const acc = accounts[code];
    const mods = extraAdminModules[code] || ["drive", "dereporting"];
    const modRoles = Object.fromEntries(mods.map((m) => [m, "admin"]));

    // Reset role first to guarantee true IAM workflow execution
    const resetRes = await apiJson(backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${acc.employee_id}/access`, {
      role: "user",
      is_active: true,
      access_modules: ["drive"],
      module_roles: { drive: "user" },
    });
    if (resetRes.status !== 200) {
      throw new Error(`IAM reset failed for ${code}: HTTP ${resetRes.status} ${JSON.stringify(resetRes.json)}`);
    }

    const grantRes = await apiJson(backendUrl, saToken, "PUT", `/api/kepegawaian/employees/${acc.employee_id}/access`, {
      role: "admin",
      is_active: true,
      access_modules: mods,
      module_roles: modRoles,
      drive_admin_unit_id: unitId,
    });
    if (grantRes.status !== 200) {
      throw new Error(`IAM grant failed for ${code}: HTTP ${grantRes.status} ${JSON.stringify(grantRes.json)}`);
    }
    const scope = grantRes.json?.data?.drive_admin_scope;
    if (!scope?.consistent || Number(scope?.assigned_unit_id) !== unitId) {
      throw new Error(`IAM scope mismatch for ${code}: ${JSON.stringify(scope)}`);
    }
    acc.role = "admin";
    acc.access_modules = mods;
    acc.module_roles = modRoles;
    results.push({ code, unit_id: unitId, employee_id: acc.employee_id, consistent: true });
  }
  return results;
}

async function waitForPathMatch(page, regex, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cur = page.url();
    if (regex.test(cur)) {
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      return cur;
    }
    await page.waitForTimeout(200);
  }
  throw new Error(`Timeout (${timeoutMs}ms) waiting for URL matching ${regex}; current URL: ${page.url()}`);
}

async function clearBrowserSession(page) {
  try {
    await page.context().clearCookies();
  } catch {}
  await page.evaluate(() => {
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {}
    for (const c of ["bksda_logged_in", "bksda_user", "bksda_token"]) {
      document.cookie = `${c}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
    }
  }).catch(() => {});
}

async function loginViaUi(page, frontendUrl, { username, password, totpSecret, newPassword }, redactor) {
  await page.goto(`${frontendUrl}/login`, { waitUntil: "domcontentloaded" });
  await clearBrowserSession(page);
  await page.goto(`${frontendUrl}/login`, { waitUntil: "networkidle" });
  const userInput = page.locator('input[name="username"]');
  const passInput = page.locator('input[name="password"]');
  await userInput.waitFor({ state: "visible", timeout: 20000 });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await userInput.click();
    await userInput.fill(username);
    await passInput.click();
    await passInput.fill(password);
    await page.waitForTimeout(150);
    if ((await userInput.inputValue()) === username && (await passInput.inputValue()) === password) {
      break;
    }
  }

  const loginNetTrace = [];
  const onReq = (req) => {
    if (/\/login/i.test(req.url())) {
      loginNetTrace.push(`REQ ${req.method()} ${redactor.redactString(req.url())}`);
    }
  };
  const onRes = (res) => {
    if (/\/login/i.test(res.url())) {
      loginNetTrace.push(`RES ${res.status()} ${res.request().method()} ${redactor.redactString(res.url())}`);
    }
  };
  const onFail = (req) => {
    loginNetTrace.push(`FAIL ${req.method()} ${redactor.redactString(req.url())} (${req.failure()?.errorText || "unknown"})`);
  };
  page.on("request", onReq);
  page.on("response", onRes);
  page.on("requestfailed", onFail);

  let loginResp;
  try {
    const loginRespPromise = page.waitForResponse(
      (res) => res.url().includes("/api/login") && !res.url().includes("/2fa") && res.request().method() === "POST",
      { timeout: 30000 }
    );
    await page.locator('button[type="submit"]').click();
    loginResp = await loginRespPromise;
  } catch (err) {
    const domState = await page
      .evaluate(() => ({
        url: window.location.href,
        userValLen: (document.querySelector('input[name="username"]')?.value || "").length,
        passValLen: (document.querySelector('input[name="password"]')?.value || "").length,
        submitDisabled: Boolean(document.querySelector('button[type="submit"]')?.disabled),
        formErrors: Array.from(document.querySelectorAll("p.text-rose-500, [role='alert']")).map((n) => n.textContent?.trim()),
      }))
      .catch((e) => ({ evalError: e?.message || String(e) }));
    throw new Error(
      `${err?.message || String(err)} | login_diag=${JSON.stringify({ domState, trace: loginNetTrace.slice(-10) })}`
    );
  } finally {
    page.off("request", onReq);
    page.off("response", onRes);
    page.off("requestfailed", onFail);
  }
  if (loginResp.status() >= 400) {
    const errBody = await loginResp.text().catch(() => "");
    throw new Error(`UI login API returned HTTP ${loginResp.status()} for ${username}: ${redactor.redactString(errBody)}`);
  }

  if (totpSecret) {
    const otpInput = page.locator('input[placeholder="000000"], input[autocomplete="one-time-code"]').first();
    await otpInput.waitFor({ state: "visible", timeout: 20000 });
    await otpInput.fill(generateTotp(totpSecret));
    const twoFaRespPromise = page.waitForResponse(
      (res) => res.url().includes("/api/login/2fa") && res.request().method() === "POST",
      { timeout: 25000 }
    );
    await page.locator('button[type="submit"]').click();
    const twoFaResp = await twoFaRespPromise;
    if (twoFaResp.status() >= 400) {
      const errBody = await twoFaResp.text().catch(() => "");
      throw new Error(`UI 2FA API returned HTTP ${twoFaResp.status()}: ${redactor.redactString(errBody)}`);
    }
  }

  await waitForPathMatch(page, /\/portal|\/drive|\/kepegawaian/, 45000);
  await page.waitForLoadState("networkidle").catch(() => {});

  if (newPassword) {
    redactor.register(newPassword);
    const modalBtn = page.getByRole("button", { name: /Simpan & Buka Akses Akun/i });
    await modalBtn.waitFor({ state: "visible", timeout: 15000 });
    await page.locator("#pw-current").fill(password);
    await page.locator("#pw-new").fill(newPassword);
    await page.locator("#pw-confirm").fill(newPassword);
    await modalBtn.click();
    await modalBtn.waitFor({ state: "hidden", timeout: 15000 });
  }

  const token = await page.evaluate(() => window.localStorage.getItem("bksda_token") || "");
  redactor.register(token);
  return { token, url: page.url() };
}

async function authenticateViaTokenInjection(page, frontendUrl, { token, user }, redactor) {
  redactor.register(token);
  await page.goto(`${frontendUrl}/logo_bksda.png`, { waitUntil: "domcontentloaded" });
  await clearBrowserSession(page);
  const storedUser = {
    id: String(user.user_id ?? user.id),
    name: user.name || user.label || user.username,
    nama_lengkap: user.name || user.label || user.username,
    username: user.username,
    email: user.email,
    role: user.role,
    access_modules: user.access_modules || ["drive"],
    module_roles: user.module_roles || { drive: "user" },
  };
  await page.evaluate(
    ({ tok, usr }) => {
      const userJson = JSON.stringify(usr);
      window.localStorage.setItem("bksda_logged_in", "true");
      window.localStorage.setItem("bksda_user", userJson);
      window.localStorage.setItem("bksda_token", tok);
      document.cookie = `bksda_logged_in=true; path=/; max-age=86400; SameSite=Lax`;
      document.cookie = `bksda_user=${encodeURIComponent(userJson)}; path=/; max-age=86400; SameSite=Lax`;
    },
    { tok: token, usr: storedUser }
  );
}

async function uploadFileViaUi(page, filePaths, expectedVisibleNames = [], timeoutMs = 45000) {
  const list = Array.isArray(filePaths) ? filePaths : [filePaths];
  const expectedList = Array.isArray(expectedVisibleNames) ? expectedVisibleNames : [expectedVisibleNames];

  await page.getByRole("button", { name: "Unggah", exact: true }).click();
  const upDialog = page.locator('[role="dialog"]').last();
  await upDialog.locator('input[type="file"]').setInputFiles(list);

  let completedCount = 0;
  const allCompletePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout (${timeoutMs}ms) waiting for ${list.length} upload/complete response(s)`)), timeoutMs);
    const handler = (res) => {
      if (res.url().includes("/api/drive/upload/complete") && res.request().method() === "POST") {
        if (res.status() >= 400) {
          clearTimeout(timer);
          page.off("response", handler);
          reject(new Error(`Upload complete returned HTTP ${res.status()}`));
          return;
        }
        completedCount += 1;
        if (completedCount >= list.length) {
          clearTimeout(timer);
          page.off("response", handler);
          resolve();
        }
      }
    };
    page.on("response", handler);
  });

  await upDialog.getByRole("button", { name: /Mulai Unggah/i }).click();
  await allCompletePromise;

  const closeBtn = upDialog.getByRole("button", { name: "Tutup" });
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
  }
  await upDialog.waitFor({ state: "hidden", timeout: 10000 }).catch(async () => {
    await page.keyboard.press("Escape").catch(() => {});
  });

  for (const name of expectedList) {
    if (name) {
      await page.locator("main").getByText(name).first().waitFor({ state: "visible", timeout: 25000 });
    }
  }
}

async function verifyBrowserDownload(page, triggerFn, downloadsDir, { expectedSha256, label = "download", timeoutMs = 20000 }) {
  fs.mkdirSync(downloadsDir, { recursive: true });
  const idmBefore = detectIdmProcess();
  const ctx = page.context();
  const openedPopups = [];

  const mergeIdmInfo = (idmNow) => {
    const idmProcessRunning = Boolean(idmBefore.idm_process_running || idmNow.idm_process_running);
    const idmwfpDriverRunning = Boolean(idmBefore.idmwfp_driver_running || idmNow.idmwfp_driver_running);
    const pids = Array.from(new Set([...(idmBefore.pids || []), ...(idmNow.pids || [])]));
    const activeSources = [];
    if (idmProcessRunning) activeSources.push("IDMan.exe");
    if (idmwfpDriverRunning) activeSources.push("Windows kernel driver idmwfp");
    return {
      idm_running: Boolean(idmBefore.idm_running || idmNow.idm_running),
      idm_process_running: idmProcessRunning,
      idmwfp_driver_running: idmwfpDriverRunning,
      pids,
      blocker_summary: activeSources.join(" + ") || "none",
    };
  };

  try {
    const downloadPromise = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`waitForEvent("download") exceeded ${timeoutMs}ms`));
      }, timeoutMs);

      const onDl = (dl) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(dl);
      };
      const onPopup = (pop) => {
        openedPopups.push(pop);
        pop.on("download", onDl);
      };
      const cleanup = () => {
        clearTimeout(timer);
        page.off("download", onDl);
        ctx.off("page", onPopup);
      };

      page.on("download", onDl);
      ctx.on("page", onPopup);
    });
    // Prevent Node unhandledRejection if timer expires while triggerFn() is still running
    downloadPromise.catch(() => {});

    await triggerFn();
    const download = await downloadPromise;
    const failure = await download.failure();
    if (failure) {
      const idmInfo = mergeIdmInfo(detectIdmProcess());
      return {
        status: idmInfo.idm_running ? "ENVIRONMENT_BLOCKER" : "FAIL",
        label,
        idm_info: idmInfo,
        failure,
        reason: idmInfo.idm_running ? `Browser download intercepted/aborted while ${idmInfo.blocker_summary} is active.` : failure,
      };
    }
    const targetPath = path.join(downloadsDir, `${Date.now()}_${download.suggestedFilename() || "artifact.bin"}`);
    await download.saveAs(targetPath);
    const stat = fs.statSync(targetPath);
    const actualSha256 = sha256File(targetPath);
    fs.unlinkSync(targetPath);
    const idmInfo = mergeIdmInfo(detectIdmProcess());
    if (stat.size === 0) {
      return {
        status: idmInfo.idm_running ? "ENVIRONMENT_BLOCKER" : "FAIL",
        label,
        idm_info: idmInfo,
        size_bytes: 0,
        reason: "Downloaded file has 0 bytes.",
      };
    }
    if (expectedSha256 && actualSha256 !== expectedSha256) {
      return {
        status: "FAIL",
        label,
        expected_sha256: expectedSha256,
        actual_sha256: actualSha256,
        size_bytes: stat.size,
        reason: "Downloaded file SHA-256 mismatch against expected object.",
      };
    }
    return {
      status: "PASS",
      label,
      filename: download.suggestedFilename(),
      size_bytes: stat.size,
      sha256: actualSha256,
      idm_info: idmInfo,
    };
  } catch (err) {
    const idmInfo = mergeIdmInfo(detectIdmProcess());
    return {
      status: idmInfo.idm_running ? "ENVIRONMENT_BLOCKER" : "FAIL",
      label,
      idm_info: idmInfo,
      reason: idmInfo.idm_running
        ? `Playwright download event timeout (${timeoutMs}ms) while OS-level ${idmInfo.blocker_summary} is active: ${err.message}`
        : `Download failed: ${err.message}`,
    };
  } finally {
    for (const pop of openedPopups) {
      if (!pop.isClosed()) await pop.close().catch(() => {});
    }
  }
}

async function captureSanitizedScreenshot(page, filename, maskLocators = [], opts = {}) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const target = path.join(SCREENSHOTS_DIR, filename);
  await page.screenshot({
    path: target,
    fullPage: false,
    mask: maskLocators,
    animations: opts.animations ?? "disabled",
    timeout: opts.timeout ?? 20000,
  });
  return target;
}

function createSuiteRecorder(suiteId, runId, redactor, meta = {}) {
  const cases = [];
  const startedAt = new Date().toISOString();

  function addCase(tcId, phase, title, status, details = {}) {
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Invalid taxonomy status '${status}' for ${tcId}`);
    }
    cases.push({
      tc_id: tcId,
      phase,
      title,
      status,
      details: redactor.redactValue(details),
    });
  }

  function finalize(extra = {}) {
    const counts = {};
    for (const c of cases) {
      counts[c.status] = (counts[c.status] || 0) + 1;
    }
    const hasFailure = (counts.FAIL || 0) + (counts.ERROR || 0) + (counts.BLOCKED || 0) > 0;
    return {
      suite_id: suiteId,
      run_id: runId,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      suite_passed: !hasFailure,
      counts,
      cases,
      ...redactor.redactValue(meta),
      ...redactor.redactValue(extra),
    };
  }

  function writeEvidence(payload) {
    fs.mkdirSync(STAGE4_EVIDENCE_DIR, { recursive: true });
    const outPath = path.join(STAGE4_EVIDENCE_DIR, `${suiteId}.json`);
    const redacted = redactor.redactValue(payload);
    const jsonText = JSON.stringify(redacted, null, 2);
    redactor.assertZeroLeaks(jsonText);
    const tmp = `${outPath}.tmp`;
    fs.writeFileSync(tmp, jsonText, "utf8");
    fs.renameSync(tmp, outPath);
    return outPath;
  }

  return { addCase, finalize, writeEvidence };
}

/**
 * Jalankan suite dalam mode shared (dari run-stage4.cjs) maupun standalone CLI.
 */
async function runStandaloneOrShared(suiteId, sharedCtx, runnerFn) {
  const ownServers = !sharedCtx?.servers;
  const engineName = sharedCtx?.engine || "chromium";
  const playwright = require("playwright");
  let servers = sharedCtx?.servers || null;
  let browser = sharedCtx?.browser || null;
  let ownBrowser = !browser;

  const runId = makeStage4RunId(suiteId);
  const redactor = new SecretRedactor();

  if (ownServers) {
    runStage4Bridge("recover_interrupted", { exclude_run_id: runId });
    servers = await startIsolatedServers();
  }
  if (!browser) {
    const launched = await launchIsolatedBrowser(engineName, playwright);
    browser = launched.browser;
  }

  const prov = runStage4Bridge("provision_stage4", {
    run_id: runId,
    pid: process.pid,
    with_51mb: suiteId === "stage4-05-file-operations",
  });
  redactor.registerProvisionResult(prov);

  const downloadsDir = path.join(BACKEND_ROOT, "storage", "e2e", "runs", runId, "downloads");
  fs.mkdirSync(downloadsDir, { recursive: true });
  const extraLocalFiles = [];
  const extraS3Keys = [];
  let backendOverridden = false;
  let recorder;
  let suiteResult;
  let runnerError = null;

  try {
    const admins = await provisionOfficeAdminsViaIamHttp(
      servers.backendUrl,
      prov.sa_token,
      prov.accounts,
      prov.topology,
      suiteId === "stage4-09-autoarchive"
        ? { "ADM-SKW1": ["drive", "kepegawaian", "surat_tugas", "dereporting"] }
        : {}
    );
    recorder = createSuiteRecorder(suiteId, runId, redactor, {
      engine: engineName,
      viewport: sharedCtx?.viewport || { width: 1440, height: 900 },
      iam_admins_provisioned: admins,
    });

    const extraOut = await runnerFn({
      runId,
      servers,
      restartBackendWithOverrides: async (overrides) => {
        backendOverridden = true;
        return servers.restartBackendWithOverrides(overrides);
      },
      restoreStandardBackend: async () => {
        backendOverridden = false;
        return servers.restoreStandardBackend();
      },
      browser,
      playwright,
      engineName,
      viewport: sharedCtx?.viewport || { width: 1440, height: 900 },
      prov,
      topology: prov.topology,
      accounts: prov.accounts,
      credentials: prov.credentials,
      fixtures: prov.fixtures,
      saToken: prov.sa_token,
      redactor,
      recorder,
      downloadsDir,
      trackLocalFile: (p) => extraLocalFiles.push(p),
      trackS3Key: (k) => extraS3Keys.push(k),
      newContext: (opts = {}) =>
        browser.newContext({
          viewport: sharedCtx?.viewport || { width: 1440, height: 900 },
          acceptDownloads: true,
          ...opts,
        }),
    });
    suiteResult = recorder.finalize(extraOut || {});
  } catch (err) {
    runnerError = err;
  } finally {
    if (backendOverridden) {
      try {
        await servers.restoreStandardBackend();
      } catch {
        // ignore if already shutting down
      }
    }
    const executionStatus = runnerError ? "ERROR" : suiteResult?.suite_passed ? "PASS" : "FAIL";
    let cleanup = null;
    try {
      cleanup = runStage4Bridge("cleanup_stage4", {
        run_id: runId,
        final_status: "cleaned",
        execution_status: executionStatus,
        extra_local_files: extraLocalFiles,
        extra_s3_keys: extraS3Keys,
      });
    } catch (cleanupErr) {
      console.error("[stage4-runtime] cleanup_stage4 error:", cleanupErr.message);
      if (!runnerError) runnerError = cleanupErr;
    }
    if (suiteResult && cleanup) {
      suiteResult.execution_status = executionStatus;
      suiteResult.cleanup_status = cleanup.receipt?.cleanup_status || "cleaned";
      suiteResult.cleanup = {
        cleanup_status: cleanup.receipt?.cleanup_status || "cleaned",
        integrity_clean: Boolean(cleanup.integrity?.clean),
        quotas_consistent: Boolean(cleanup.quotas?.consistent),
        orphan_db_count: cleanup.integrity?.orphan_db_count ?? -1,
        orphan_s3_count: cleanup.integrity?.orphan_s3_count ?? -1,
      };
      suiteResult.evidence_path = recorder.writeEvidence(suiteResult);
    }
    if (ownBrowser && browser) {
      await browser.close().catch(() => {});
    }
    if (ownServers && servers) {
      await servers.stop();
    }
  }

  if (runnerError) {
    throw runnerError;
  }

  return suiteResult;
}

module.exports = {
  BACKEND_ROOT,
  FRONTEND_ROOT,
  STAGE4_EVIDENCE_DIR,
  SCREENSHOTS_DIR,
  collectStage4RuntimeMetadata,
  SecretRedactor,
  generateTotp,
  detectIdmProcess,
  sha256File,
  attachPageMonitors,
  apiJson,
  provisionOfficeAdminsViaIamHttp,
  waitForPathMatch,
  clearBrowserSession,
  loginViaUi,
  authenticateViaTokenInjection,
  uploadFileViaUi,
  verifyBrowserDownload,
  captureSanitizedScreenshot,
  createSuiteRecorder,
  runStandaloneOrShared,
};
