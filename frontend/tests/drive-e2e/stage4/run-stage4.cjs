const fs = require("fs");
const path = require("path");
const { startIsolatedServers, launchIsolatedBrowser } = require("../helpers/e2e-env-bridge.cjs");
const {
  STAGE4_EVIDENCE_DIR,
  collectStage4RuntimeMetadata,
  SecretRedactor,
  detectIdmProcess,
} = require("./helpers/stage4-runtime.cjs");
const { runStage4Bridge } = require("./helpers/stage4-php-bridge.cjs");

const SUITES = [
  { key: "01", file: "stage4-01-auth-iam.cjs" },
  { key: "02", file: "stage4-02-portal-navigation.cjs" },
  { key: "03", file: "stage4-03-personal-drive.cjs" },
  { key: "04", file: "stage4-04-office-resort-isolation.cjs" },
  { key: "05", file: "stage4-05-file-operations.cjs" },
  { key: "06", file: "stage4-06-internal-sharing.cjs" },
  { key: "07", file: "stage4-07-public-link.cjs" },
  { key: "08", file: "stage4-08-lifecycle-handover.cjs" },
  { key: "09", file: "stage4-09-autoarchive.cjs" },
  { key: "10", file: "stage4-10-dereporting.cjs" },
  { key: "11", file: "stage4-11-responsive-accessibility.cjs" },
  { key: "12", file: "stage4-12-security-negative.cjs" },
];

function parseArgs(argv) {
  const opts = {
    suites: null,
    browser: "chromium",
    viewport: { width: 1440, height: 900 },
    timeoutMs: 300000,
    runId: `stage4_master_${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`,
  };
  for (const arg of argv) {
    if (arg.startsWith("--suite=")) {
      opts.suites = arg
        .slice("--suite=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--browser=")) {
      opts.browser = arg.slice("--browser=".length).trim().toLowerCase();
    } else if (arg.startsWith("--viewport=")) {
      const [w, h] = arg.slice("--viewport=".length).split("x").map(Number);
      if (w > 0 && h > 0) opts.viewport = { width: w, height: h };
    } else if (arg.startsWith("--timeout-ms=")) {
      opts.timeoutMs = Math.max(30000, Number(arg.slice("--timeout-ms=".length)) || 240000);
    } else if (arg.startsWith("--run-id=")) {
      opts.runId = arg.slice("--run-id=".length).trim();
    }
  }
  return opts;
}

async function runWithTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Suite timeout (${ms}ms) exceeded in ${label}`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const selected = opts.suites
    ? SUITES.filter((s) =>
        opts.suites.some((raw) => {
          const k = raw.trim().toLowerCase();
          return s.key === k || (/^\d+$/.test(k) && s.key === k.padStart(2, "0")) || s.file.toLowerCase() === k;
        })
      )
    : SUITES;

  if (selected.length === 0) {
    throw new Error(`No suites matched filter: ${JSON.stringify(opts.suites)}`);
  }

  // Interrupted-run recovery before starting shared isolated servers
  const recovery = runStage4Bridge("recover_interrupted", { exclude_run_id: opts.runId });
  const idmHostStatus = detectIdmProcess();

  const playwright = require("playwright");
  let servers = null;
  let launched = null;
  let shuttingDown = false;

  const emergencyShutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.error(`[run-stage4] Caught ${signal}, shutting down isolated servers & recovering locks...`);
    try {
      if (launched?.browser) await launched.browser.close().catch(() => {});
      if (servers) await servers.stop().catch(() => {});
      runStage4Bridge("recover_interrupted", { exclude_run_id: opts.runId });
    } catch {
      // ignore emergency cleanup errors
    }
    process.exit(130);
  };
  process.once("SIGINT", () => emergencyShutdown("SIGINT"));
  process.once("SIGTERM", () => emergencyShutdown("SIGTERM"));

  const startedAt = new Date().toISOString();
  const suiteResults = [];
  const summaryRedactor = new SecretRedactor();

  try {
    servers = await startIsolatedServers();
    launched = await launchIsolatedBrowser(opts.browser, playwright);

    for (const s of selected) {
      // Flush E2E throttle cache safely between independent suites so sequential suites never share 1-min IP windows
      runStage4Bridge("clear_throttle", {});

      const mod = require(path.join(__dirname, s.file));
      const t0 = Date.now();
      let res;
      try {
        res = await runWithTimeout(
          mod.runSuite({
            servers,
            browser: launched.browser,
            engine: opts.browser,
            viewport: opts.viewport,
            evidenceDir: STAGE4_EVIDENCE_DIR,
          }),
          opts.timeoutMs,
          s.file
        );
      } catch (err) {
        const errText = summaryRedactor.redactString(err.stack || err.message || String(err));
        console.error(`[run-stage4] Suite error in ${s.file}:`, errText);
        res = {
          suite_id: s.file.replace(/\.cjs$/, ""),
          suite_passed: false,
          counts: { ERROR: 1 },
          error: errText,
          cases: [
            {
              tc_id: `${s.key}-ERR`,
              phase: "Orchestrator",
              title: `Execution error in ${s.file}`,
              status: "ERROR",
              details: { message: summaryRedactor.redactString(err.message || String(err)) },
            },
          ],
          cleanup: { integrity_clean: false, quotas_consistent: false },
        };
      }
      res.duration_ms = Date.now() - t0;
      suiteResults.push(res);
      console.log(
        JSON.stringify({
          suite: s.file,
          passed: res.suite_passed,
          duration_ms: res.duration_ms,
          counts: res.counts,
          cleanup: res.cleanup,
        })
      );
    }
  } finally {
    if (launched?.browser) await launched.browser.close().catch(() => {});
    if (servers) await servers.stop().catch(() => {});
  }

  const finalCheck = runStage4Bridge("recover_interrupted", { exclude_run_id: opts.runId });
  const totalCounts = {};
  for (const r of suiteResults) {
    for (const [k, v] of Object.entries(r.counts || {})) {
      totalCounts[k] = (totalCounts[k] || 0) + Number(v || 0);
    }
  }

  const allSuitesPassed = suiteResults.every((r) => Boolean(r.suite_passed));
  const summary = summaryRedactor.redactValue({
    stage: "stage4-browser-e2e",
    master_run_id: opts.runId,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    runtime_traceability: collectStage4RuntimeMetadata(),
    browser: opts.browser,
    launcher: launched?.launcher || null,
    viewport: opts.viewport,
    idm_host_status: idmHostStatus,
    pre_run_recovery: recovery.recovered,
    post_run_integrity: finalCheck.integrity,
    post_run_quotas: finalCheck.quotas,
    all_suites_passed: allSuitesPassed,
    total_counts: totalCounts,
    suites: suiteResults.map((r) => ({
      suite_id: r.suite_id,
      run_id: r.run_id,
      suite_passed: r.suite_passed,
      duration_ms: r.duration_ms,
      counts: r.counts,
      cleanup: r.cleanup,
      cases: r.cases,
      evidence_path: r.evidence_path,
      error: r.error || null,
    })),
  });

  fs.mkdirSync(STAGE4_EVIDENCE_DIR, { recursive: true });
  const summaryPath = path.join(STAGE4_EVIDENCE_DIR, "stage4-summary.json");
  const jsonText = JSON.stringify(summary, null, 2);
  summaryRedactor.assertZeroLeaks(jsonText);
  fs.writeFileSync(`${summaryPath}.tmp`, jsonText, "utf8");
  fs.renameSync(`${summaryPath}.tmp`, summaryPath);

  // Archive snapshot copy of this master run without overwriting historical baseline archives
  const masterArchiveDir = path.join(path.dirname(STAGE4_EVIDENCE_DIR), opts.runId);
  fs.mkdirSync(masterArchiveDir, { recursive: true });
  fs.writeFileSync(path.join(masterArchiveDir, "stage4-summary.json"), jsonText, "utf8");
  for (const r of suiteResults) {
    if (r.evidence_path && fs.existsSync(r.evidence_path)) {
      fs.copyFileSync(r.evidence_path, path.join(masterArchiveDir, path.basename(r.evidence_path)));
    }
  }

  console.log(
    JSON.stringify(
      {
        summary_path: summaryPath,
        all_suites_passed: allSuitesPassed,
        total_counts: totalCounts,
        post_run_clean: Boolean(finalCheck.integrity?.clean),
        post_run_quotas_consistent: Boolean(finalCheck.quotas?.consistent),
      },
      null,
      2
    )
  );
  process.exit(allSuitesPassed && finalCheck.integrity?.clean && finalCheck.quotas?.consistent ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
