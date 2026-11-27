const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { chromium } = require("playwright");
const {
  verifyLiveServerIsolation,
  attachNetworkIsolationGuard,
} = require("./helpers/safety-guard.cjs");
const {
  BACKEND_ROOT,
  FRONTEND_ROOT,
  runPhpE2eAction,
  startIsolatedServers,
  launchIsolatedChromium,
} = require("./helpers/e2e-env-bridge.cjs");
const { makeTextFixture, makeBinaryFixture } = require("./helpers/fixtures.cjs");

function snapshotDirStat(dirPath) {
  if (!fs.existsSync(dirPath)) return { exists: false };
  const st = fs.statSync(dirPath);
  const buildIdPath = path.join(dirPath, "BUILD_ID");
  const buildId = fs.existsSync(buildIdPath) ? fs.readFileSync(buildIdPath, "utf8").trim() : null;
  return { exists: true, mtimeMs: st.mtimeMs, buildId };
}

async function main() {
  const runId = `stage2_browser_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const dotNextBefore = snapshotDirStat(path.join(FRONTEND_ROOT, ".next"));

  let servers = null;
  let browser = null;
  let browserLauncher = null;
  let smokeProvisioned = false;
  let cleanupResult = null;
  let networkViolations = [];

  try {
    servers = await startIsolatedServers();
    const isolation = await verifyLiveServerIsolation({
      backendUrl: servers.backendUrl,
      frontendUrl: servers.frontendUrl,
    });

    const smokeUser = runPhpE2eAction("provision_smoke", {
      run_id: runId,
      pid: process.pid,
    });
    smokeProvisioned = true;

    const launched = await launchIsolatedChromium(chromium);
    browser = launched.browser;
    browserLauncher = launched.launcher;
    const context = await browser.newContext();
    networkViolations = await attachNetworkIsolationGuard(context);
    const page = await context.newPage();
    const browserConsoleErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        browserConsoleErrors.push(msg.text());
      }
    });

    // 1. UI Login via :3001/login (proxied ke :8001/api/login)
    await page.goto(`${servers.frontendUrl}/login`, { waitUntil: "networkidle", timeout: 60000 });
    await page.fill('input[name="username"]', smokeUser.credentials.username);
    await page.fill('input[name="password"]', smokeUser.credentials.password);

    const [loginResp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/login") && r.request().method() === "POST"),
      page.click('button[type="submit"]'),
    ]);
    if (loginResp.status() !== 200) {
      throw new Error(`UI login gagal: HTTP ${loginResp.status()}`);
    }
    const deadline = Date.now() + 60000;
    let hasToken = false;
    while (Date.now() < deadline) {
      try {
        hasToken = await page.evaluate(() => Boolean(window.localStorage.getItem("bksda_token")));
        if (hasToken && page.url().includes("/portal")) {
          break;
        }
      } catch {
        // Navigation transition in progress; retry cleanly
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!hasToken) {
      throw new Error(`Token bksda_token tidak ditemukan setelah login (url=${page.url()})`);
    }

    // 2. Navigate ke /drive & verifikasi API /api/drive via :3001
    const [driveResp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/drive") && r.request().method() === "GET", { timeout: 60000 }),
      page.goto(`${servers.frontendUrl}/drive`, { waitUntil: "domcontentloaded", timeout: 60000 }),
    ]);
    if (driveResp.status() !== 200) {
      throw new Error(`/drive API gagal: HTTP ${driveResp.status()}`);
    }

    // 3. Browser single-part presigned PUT + complete + presigned GET (verifikasi CSP + RustFS CORS)
    const singleFixture = makeTextFixture(runId);
    const multiFixture = makeBinaryFixture(65536, runId);

    const browserUploadResults = await page.evaluate(
      async ({ single, multi }) => {
        const token = window.localStorage.getItem("bksda_token");
        if (!token) throw new Error("Missing bksda_token in localStorage");

        async function apiJson(url, method, body) {
          const res = await fetch(url, {
            method,
            headers: {
              "Authorization": `Bearer ${token}`,
              "Accept": "application/json",
              "Content-Type": "application/json",
            },
            body: body ? JSON.stringify(body) : undefined,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(`${method} ${url} failed ${res.status}: ${JSON.stringify(data)}`);
          }
          return data;
        }

        function b64ToBytes(b64) {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          return arr;
        }

        async function sha256HexBytes(uint8) {
          const digest = await crypto.subtle.digest("SHA-256", uint8);
          return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
        }

        // A. Single-part presigned upload
        const initSingle = await apiJson("/api/drive/upload/init", "POST", {
          name: single.filename,
          size: single.size,
          mime: single.mime,
          is_multipart: false,
        });
        if (!initSingle.presigned_url || !initSingle.presigned_url.startsWith("http://127.0.0.1:9012/bksda-drive-e2e/")) {
          throw new Error(`Invalid presigned_url origin: ${initSingle.presigned_url}`);
        }
        const singleBytes = b64ToBytes(single.base64);
        const putSingleRes = await fetch(initSingle.presigned_url, {
          method: "PUT",
          headers: { "Content-Type": single.mime },
          body: singleBytes,
        });
        if (!putSingleRes.ok) {
          throw new Error(`Browser presigned PUT gagal: HTTP ${putSingleRes.status}`);
        }
        const completeSingle = await apiJson("/api/drive/upload/complete", "POST", {
          upload_id: initSingle.upload_id,
        });
        const singleFileId = completeSingle.file?.id ?? completeSingle.id;
        const dlSingle = await apiJson(`/api/drive/files/${singleFileId}/url`, "GET");
        if (!dlSingle.url || !dlSingle.url.startsWith("http://127.0.0.1:9012/bksda-drive-e2e/")) {
          throw new Error(`Invalid presigned GET url: ${dlSingle.url}`);
        }
        const getSingleRes = await fetch(dlSingle.url);
        if (!getSingleRes.ok) {
          throw new Error(`Browser presigned GET gagal: HTTP ${getSingleRes.status}`);
        }
        const gotSingleHash = await sha256HexBytes(new Uint8Array(await getSingleRes.arrayBuffer()));

        // B. Multipart presigned upload (verifies CORS ExposeHeaders: ETag & completeUpload parts)
        const initMulti = await apiJson("/api/drive/upload/init", "POST", {
          name: multi.filename,
          size: multi.size,
          mime: multi.mime,
          is_multipart: true,
        });
        if (!initMulti.is_multipart || !Array.isArray(initMulti.parts) || initMulti.parts.length < 1) {
          throw new Error(`Multipart init gagal: ${JSON.stringify(initMulti)}`);
        }
        const multiBytes = b64ToBytes(multi.base64);
        const uploadedParts = [];
        for (const p of initMulti.parts) {
          const putPart = await fetch(p.url, {
            method: "PUT",
            body: multiBytes,
          });
          if (!putPart.ok) {
            throw new Error(`Browser multipart PUT part ${p.part_number} gagal: HTTP ${putPart.status}`);
          }
          const etag = putPart.headers.get("etag");
          if (!etag) {
            throw new Error("Header ETag tidak terekspos oleh CORS RustFS E2E ke browser");
          }
          uploadedParts.push({ PartNumber: p.part_number, ETag: etag });
        }
        const completeMulti = await apiJson("/api/drive/upload/complete", "POST", {
          upload_id: initMulti.upload_id,
          parts: uploadedParts,
        });
        const multiFileId = completeMulti.file?.id ?? completeMulti.id;
        const dlMulti = await apiJson(`/api/drive/files/${multiFileId}/url`, "GET");
        const getMultiRes = await fetch(dlMulti.url);
        if (!getMultiRes.ok) {
          throw new Error(`Browser multipart presigned GET gagal: HTTP ${getMultiRes.status}`);
        }
        const gotMultiHash = await sha256HexBytes(new Uint8Array(await getMultiRes.arrayBuffer()));

        return {
          singleFileId,
          singlePresignedHost: new URL(initSingle.presigned_url).host,
          singleSha256Match: gotSingleHash === single.sha256,
          multiFileId,
          multiPresignedHost: new URL(initMulti.parts[0].url).host,
          multiPartsCount: uploadedParts.length,
          multiSha256Match: gotMultiHash === multi.sha256,
        };
      },
      { single: singleFixture, multi: multiFixture }
    );

    if (!browserUploadResults.singleSha256Match || !browserUploadResults.multiSha256Match) {
      throw new Error(`Checksum mismatch pada browser presigned transfer: ${JSON.stringify(browserUploadResults)}`);
    }
    if (networkViolations.length > 0) {
      throw new Error(`Browser network isolation violation detected: ${JSON.stringify(networkViolations)}`);
    }

    await browser.close();
    browser = null;
    await servers.stop();
    servers = null;

    cleanupResult = runPhpE2eAction("cleanup_smoke", { run_id: runId });
    smokeProvisioned = false;

    if (!cleanupResult.integrity || cleanupResult.integrity.clean !== true) {
      throw new Error(`Scan integritas pasca-smoke gagal: ${JSON.stringify(cleanupResult)}`);
    }

    const dotNextAfter = snapshotDirStat(path.join(FRONTEND_ROOT, ".next"));
    const dotNextE2e = snapshotDirStat(path.join(FRONTEND_ROOT, ".next-e2e"));
    if (!dotNextE2e.exists) {
      throw new Error("frontend/.next-e2e tidak terbuat oleh Next.js E2E (:3001).");
    }

    const evidence = {
      status: "PASS",
      run_id: runId,
      executed_at: new Date().toISOString(),
      browser_launcher: browserLauncher,
      isolation,
      browser_upload_results: browserUploadResults,
      browser_console_errors: browserConsoleErrors,
      network_violations: networkViolations,
      cleanup: cleanupResult.receipt,
      integrity: cleanupResult.integrity,
      build_isolation: {
        dot_next_before: dotNextBefore,
        dot_next_after: dotNextAfter,
        dot_next_build_id_unchanged: dotNextBefore.buildId === dotNextAfter.buildId,
        dot_next_e2e_created: dotNextE2e.exists,
      },
    };

    const evidencePath = path.join(BACKEND_ROOT, "storage", "e2e", "runs", "stage2-smoke-evidence.json");
    const tmpEvidence = `${evidencePath}.tmp`;
    fs.writeFileSync(tmpEvidence, JSON.stringify(evidence, null, 2), "utf8");
    fs.renameSync(tmpEvidence, evidencePath);

    console.log(JSON.stringify(evidence, null, 2));
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (servers) {
      await servers.stop().catch(() => {});
    }
    if (smokeProvisioned) {
      try {
        runPhpE2eAction("cleanup_smoke", { run_id: runId });
      } catch (e) {
        console.error("Cleanup fallback gagal:", e.message);
        process.exitCode = 1;
      }
    }
    if (networkViolations.length > 0) {
      console.error("NETWORK VIOLATIONS CAPTURED:", JSON.stringify(networkViolations));
    }
  }
}

main().catch((err) => {
  console.error("STAGE 2 BROWSER SMOKE FAILED:", err);
  process.exit(1);
});
