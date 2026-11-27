const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn, execFileSync } = require("child_process");
const { BACKEND_ROOT, buildSanitizedBaseEnv, waitForHttp, killProcessTree } = require("../helpers/e2e-env-bridge.cjs");
const { runStage4Bridge } = require("../stage4/helpers/stage4-php-bridge.cjs");
const { SecretRedactor, collectStage4RuntimeMetadata, apiJson, provisionOfficeAdminsViaIamHttp } = require("../stage4/helpers/stage4-runtime.cjs");

const BACKEND_URL = "http://127.0.0.1:8001";
const STAGE5_EVIDENCE_PATH = process.env.STAGE7_EVIDENCE_DIR
  ? path.join(path.resolve(process.env.STAGE7_EVIDENCE_DIR), "stage5-evidence", "stage5-load-performance.json")
  : path.join(BACKEND_ROOT, "storage", "e2e", "runs", "stage5-evidence", "stage5-load-performance.json");

function makeRunId() {
  const iso = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  return `st5-load-${iso}-${crypto.randomBytes(2).toString("hex")}`;
}

function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1));
  return Number(sortedAsc[idx].toFixed(2));
}

function summarizeLatencies(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    min_ms: sorted.length ? Number(sorted[0].toFixed(2)) : 0,
    mean_ms: sorted.length ? Number((sum / sorted.length).toFixed(2)) : 0,
    p50_ms: percentile(sorted, 50),
    p95_ms: percentile(sorted, 95),
    p99_ms: percentile(sorted, 99),
    max_ms: sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
  };
}

function sampleTelemetry() {
  const telemetry = { sampled_at: new Date().toISOString(), host: {}, containers: [], pg: {} };
  try {
    const rawRam = execFileSync(
      "powershell",
      ["-NoProfile", "-Command", "$os = Get-CimInstance Win32_OperatingSystem; \"$($os.TotalVisibleMemorySize)|$($os.FreePhysicalMemory)\""],
      { encoding: "utf8", timeout: 8000, windowsHide: true }
    ).trim();
    const [totalKb, freeKb] = rawRam.split("|").map(Number);
    telemetry.host = {
      total_ram_gb: Number(((totalKb || 0) / 1024 / 1024).toFixed(2)),
      free_ram_gb: Number(((freeKb || 0) / 1024 / 1024).toFixed(2)),
    };
  } catch (e) {
    telemetry.host = { error: e.message };
  }
  try {
    const rawStats = execFileSync(
      "docker",
      ["stats", "--no-stream", "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}", "bksda-e2e-db", "bksda-e2e-rustfs"],
      { encoding: "utf8", timeout: 8000, windowsHide: true }
    ).trim();
    telemetry.containers = rawStats
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [name, cpu, mem_usage, mem_pct] = line.split("|");
        return { name, cpu, mem_usage, mem_pct };
      });
  } catch (e) {
    telemetry.containers = [{ error: e.message }];
  }
  try {
    const sql = "SELECT count(*), count(*) FILTER (WHERE state = 'active'), COALESCE((SELECT count(*) FROM pg_locks WHERE NOT granted), 0) FROM pg_stat_activity WHERE datname = 'bksda_superapp_e2e';";
    const out = execFileSync(
      "docker",
      ["exec", "-i", "bksda-e2e-db", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],
      { input: sql, encoding: "utf8", timeout: 5000, windowsHide: true }
    ).trim();
    const [totalConns, activeConns, waitingLocks] = out.split("|").map(Number);
    telemetry.pg = { total_connections: totalConns || 0, active_connections: activeConns || 0, waiting_locks: waitingLocks || 0 };
  } catch (e) {
    telemetry.pg = { error: e.message };
  }
  return telemetry;
}

async function ensurePort8001Closed() {
  for (let i = 0; i < 20; i++) {
    try {
      await fetch(`${BACKEND_URL}/__e2e_identity`, { signal: AbortSignal.timeout(500) });
      await new Promise((r) => setTimeout(r, 250));
    } catch {
      return true;
    }
  }
  return false;
}

async function timedHttp(url, options = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, options);
    const text = await res.text();
    const ms = performance.now() - t0;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, ms, json, text, error: null };
  } catch (err) {
    return { status: 0, ms: performance.now() - t0, json: null, text: "", error: err.message };
  }
}

async function uploadSmallFile(token, filename, content, unitId, redactor) {
  const buf = Buffer.from(content, "utf8");
  const initRes = await apiJson(BACKEND_URL, token, "POST", "/api/drive/upload/init", {
    name: filename,
    size: buf.length,
    mime: "text/plain",
    unit_id: unitId ?? null,
    folder_id: null,
  });
  if (initRes.status !== 200 || !initRes.json?.presigned_url) {
    return { ok: false, stage: "init", status: initRes.status, body: redactor.redactValue(initRes.json) };
  }
  const putRes = await timedHttp(initRes.json.presigned_url, {
    method: "PUT",
    headers: { "Content-Type": "text/plain", "Content-Length": String(buf.length) },
    body: buf,
  });
  if (putRes.status < 200 || putRes.status >= 300) {
    return { ok: false, stage: "s3_put", status: putRes.status };
  }
  const compRes = await apiJson(BACKEND_URL, token, "POST", "/api/drive/upload/complete", {
    upload_id: initRes.json.upload_id,
  });
  if (compRes.status !== 201) {
    return { ok: false, stage: "complete", status: compRes.status, body: redactor.redactValue(compRes.json) };
  }
  return {
    ok: true,
    status: compRes.status,
    file: compRes.json?.file || null,
    s3PutMs: putRes.ms,
  };
}

async function runRateLimiterSuite(accounts, credentials, tokens, canaryFileId, redactor) {
  const tmp01 = accounts["TMP-01"];
  const tmpCred = credentials?.["TMP-01"] || {};
  const tmpToken = tokens[String(tmp01.user_id)];
  const saToken = tokens[String(accounts["SA-01"].user_id)];
  const results = {};

  const burst = async (fn, count) => {
    const statuses = [];
    for (let i = 0; i < count; i++) {
      statuses.push((await fn(i)).status);
    }
    return statuses;
  };

  // 0A. Invalid login payload probe (validasi form 422, terpisah dari probe kredensial salah & login sah)
  runStage4Bridge("clear_throttle", {});
  const invalidLoginRes = await apiJson(BACKEND_URL, null, "POST", "/api/login", { username: "", password: "" });
  results.login_invalid_form_422 = {
    status: invalidLoginRes.status,
    passed: invalidLoginRes.status === 422,
  };

  // 0B. Valid login probe (200 OK dengan kredensial sah sebelum uji rate limiter)
  runStage4Bridge("clear_throttle", {});
  const validLoginRes = await apiJson(BACKEND_URL, null, "POST", "/api/login", {
    username: tmpCred.username || tmp01.username,
    password: tmpCred.password || "",
  });
  if (validLoginRes.json?.token) redactor.register(validLoginRes.json.token);
  results.login_valid_credentials_200 = {
    status: validLoginRes.status,
    passed: validLoginRes.status === 200 && Boolean(validLoginRes.json?.token),
  };

  // 1. Login per-user (5/min) — kredensial salah berformat valid mengembalikan 422 ValidationException, ke-6 => 429
  runStage4Bridge("clear_throttle", {});
  const loginUserStatuses = await burst(
    () => apiJson(BACKEND_URL, null, "POST", "/api/login", { username: tmp01.username, password: "wrong-password-123" }),
    6
  );
  results.login_per_user_5_per_min = {
    statuses: loginUserStatuses,
    throttled_at_6th: loginUserStatuses[5] === 429,
    passed: loginUserStatuses.slice(0, 5).every((s) => s === 422) && loginUserStatuses[5] === 429,
  };

  // 2. Login per-IP (30/min loopback) — kredensial salah unik per percobaan (422), ke-31 & ke-32 => 429
  runStage4Bridge("clear_throttle", {});
  const loginIpStatuses = await burst(
    (i) => apiJson(BACKEND_URL, null, "POST", "/api/login", { username: `bogus_user_5c_${i}`, password: "wrong-password-123" }),
    32
  );
  results.login_per_ip_30_per_min = {
    first_30_422: loginIpStatuses.slice(0, 30).every((s) => s === 422),
    statuses_31_32: loginIpStatuses.slice(30),
    passed: loginIpStatuses.slice(0, 30).every((s) => s === 422) && loginIpStatuses[30] === 429 && loginIpStatuses[31] === 429,
  };

  // 2B. Pemulihan pasca-reset cooldown throttle (login sah kembali 200)
  runStage4Bridge("clear_throttle", {});
  const recoveredLoginRes = await apiJson(BACKEND_URL, null, "POST", "/api/login", {
    username: tmpCred.username || tmp01.username,
    password: tmpCred.password || "",
  });
  if (recoveredLoginRes.json?.token) redactor.register(recoveredLoginRes.json.token);
  results.login_post_cooldown_recovery_200 = {
    status: recoveredLoginRes.status,
    passed: recoveredLoginRes.status === 200 && Boolean(recoveredLoginRes.json?.token),
  };

  // 3. Login 2FA (5/min)
  runStage4Bridge("clear_throttle", {});
  const tfaLoginStatuses = await burst(
    () => apiJson(BACKEND_URL, null, "POST", "/api/login/2fa", { challenge_token: "invalid-challenge", code: "000000" }),
    6
  );
  results.login_2fa_5_per_min = {
    statuses: tfaLoginStatuses,
    passed: tfaLoginStatuses.slice(0, 5).every((s) => s !== 429) && tfaLoginStatuses[5] === 429,
  };

  // 4. me/2fa/enable (5/min)
  runStage4Bridge("clear_throttle", {});
  const enable2faStatuses = await burst(
    () => apiJson(BACKEND_URL, tmpToken, "POST", "/api/me/2fa/enable", {}),
    6
  );
  results.me_2fa_enable_5_per_min = {
    statuses: enable2faStatuses,
    passed: enable2faStatuses[5] === 429,
  };

  // 5. Public download throttle (10/min)
  runStage4Bridge("clear_throttle", {});
  const pubShareRes = await apiJson(BACKEND_URL, saToken, "POST", `/api/drive/files/${canaryFileId}/shares`, { share_type: "public" });
  const pubToken = pubShareRes.json?.share?.token || "";
  if (pubToken) redactor.register(pubToken);
  const pubDlStatuses = await burst(
    () => apiJson(BACKEND_URL, null, "POST", `/api/drive/s/${pubToken}/download`, {}),
    12
  );
  results.drive_public_download_10_per_min = {
    statuses: pubDlStatuses,
    passed: pubDlStatuses.slice(0, 10).every((s) => s === 200) && pubDlStatuses.slice(10).every((s) => s === 429),
  };
  if (pubShareRes.json?.share?.id) {
    await apiJson(BACKEND_URL, saToken, "DELETE", `/api/drive/shares/${pubShareRes.json.share.id}`);
  }

  // 6. Admin endpoint throttle (30/min drive_admin_inactive)
  runStage4Bridge("clear_throttle", {});
  const adminStatuses = await burst(
    () => apiJson(BACKEND_URL, saToken, "GET", "/api/drive/admin/inactive-owners"),
    32
  );
  results.drive_admin_30_per_min = {
    first_30_ok: adminStatuses.slice(0, 30).every((s) => s === 200),
    statuses_31_32: adminStatuses.slice(30),
    passed: adminStatuses.slice(0, 30).every((s) => s === 200) && adminStatuses[30] === 429 && adminStatuses[31] === 429,
  };

  // 7. Portal dashboard throttle (120/min)
  runStage4Bridge("clear_throttle", {});
  const dashStatuses = await burst(
    () => apiJson(BACKEND_URL, tmpToken, "GET", "/api/me/dashboard"),
    122
  );
  results.portal_dashboard_120_per_min = {
    first_120_ok: dashStatuses.slice(0, 120).every((s) => s === 200),
    statuses_121_122: dashStatuses.slice(120),
    passed: dashStatuses.slice(0, 120).every((s) => s === 200) && dashStatuses[120] === 429 && dashStatuses[121] === 429,
  };

  // 8. Upload init throttle (300/min drive_upload) + abort created rows so quota stays clean
  runStage4Bridge("clear_throttle", {});
  const uploadStatuses = [];
  const abortIds = [];
  for (let i = 0; i < 303; i++) {
    const r = await apiJson(BACKEND_URL, tmpToken, "POST", "/api/drive/upload/init", {
      name: `rl_${i}.txt`,
      size: 1024,
      mime: "text/plain",
    });
    uploadStatuses.push(r.status);
    if (r.status === 200 && r.json?.upload_id) {
      abortIds.push(r.json.upload_id);
    }
    if (abortIds.length >= 200 && i >= 299) {
      // Wait abort until after throttle check so drive_upload counter isn't affected early
    }
  }
  runStage4Bridge("clear_throttle", {});
  for (const upId of abortIds) {
    await apiJson(BACKEND_URL, tmpToken, "POST", `/api/drive/upload/${upId}/abort`);
  }
  results.drive_upload_300_per_min = {
    first_300_200: uploadStatuses.slice(0, 300).every((s) => s === 200),
    statuses_301_303: uploadStatuses.slice(300),
    passed: uploadStatuses.slice(0, 300).every((s) => s === 200) && uploadStatuses.slice(300).some((s) => s === 429),
  };

  // 9. File-cache concurrent contention check (12 parallel /api/login calls) + cooldown reset
  runStage4Bridge("clear_throttle", {});
  const parallelLogin = await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      apiJson(BACKEND_URL, null, "POST", "/api/login", { username: `race_cache_${idx}`, password: "wrong-password-123" })
    )
  );
  results.file_cache_concurrent_contention = {
    parallel_requests: 12,
    statuses: parallelLogin.map((r) => r.status),
    server_errors: parallelLogin.filter((r) => r.status >= 500).length,
    note: "CACHE_STORE=file pada Windows dapat mengalami file-lock contention / race counter inc jika multi-worker PHP nyata aktif di produksi.",
  };

  runStage4Bridge("clear_throttle", {});
  const postCooldown = await apiJson(BACKEND_URL, tmpToken, "GET", "/api/me/dashboard");
  results.cooldown_reset = { status: postCooldown.status, passed: postCooldown.status === 200 };
  return results;
}

async function runSingleLoadTier(tierSize, vuAccounts, tokens, topology, canaries, redactor, phaseMode = "steady") {
  const latencies = [];
  const rustfsLatencies = [];
  const statusCounts = {};
  const crossOfficeLeaks = [];
  let negativeCrossOfficePassed = 0;
  let negativeCrossOfficeTotal = 0;
  let totalOps = 0;
  let errorCount = 0;
  let unexpected5xx = 0;
  let unexpected429 = 0;

  const unitIdToSlug = {};
  for (const [slug, unit] of Object.entries(topology.units_by_slug)) {
    unitIdToSlug[Number(unit.id)] = slug;
  }

  const recordStatus = (code, ms) => {
    totalOps++;
    const key = String(code);
    statusCounts[key] = (statusCounts[key] || 0) + 1;
    latencies.push(ms);
    if (code >= 500 || code === 0) {
      errorCount++;
      unexpected5xx++;
    } else if (code === 429) {
      errorCount++;
      unexpected429++;
    } else if (code >= 400) {
      errorCount++;
    }
  };

  const tStart = performance.now();
  const telemetryBefore = sampleTelemetry();

  const tasks = vuAccounts.slice(0, tierSize).map(async (acc, vuIdx) => {
    const token = tokens[String(acc.user_id)];
    const ownUnitId = Number(acc.drive_unit_id);
    const ownSlug = unitIdToSlug[ownUnitId];
    const ownCanary = canaries.offices[ownSlug];
    const foreignMarkers = Object.entries(canaries.offices)
      .filter(([slug]) => slug !== ownSlug && acc.role !== "super_admin")
      .map(([, c]) => c.marker);

    // Build realistic 75% read / 25% write mix per VU
    const opsPerVu = phaseMode === "cold" ? 2 : phaseMode === "warmup" ? 4 : phaseMode === "burst" ? 6 : 8;
    const createdFolderIds = [];

    for (let step = 0; step < opsPerVu; step++) {
      const mod = (vuIdx + step) % 4;
      if (mod !== 3) {
        // READ path (~75%)
        if (step % 3 === 0) {
          const r = await timedHttp(`${BACKEND_URL}/api/drive?unit_id=${ownUnitId}`, {
            headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          });
          recordStatus(r.status, r.ms);
          for (const fm of foreignMarkers) {
            if (r.text && r.text.includes(fm)) {
              crossOfficeLeaks.push({ vu: acc.code, endpoint: "/api/drive", leaked_marker: fm });
            }
          }
        } else if (step % 3 === 1 && ownCanary) {
          const r = await timedHttp(`${BACKEND_URL}/api/drive/files/${ownCanary.file_id}/url`, {
            headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          });
          recordStatus(r.status, r.ms);
          const signedUrl = r.json?.url || r.json?.download_url;
          if (r.status === 200 && signedUrl) {
            const dl = await timedHttp(signedUrl, { method: "GET" });
            rustfsLatencies.push(dl.ms);
            if (dl.status !== 200 || !dl.text.includes(ownCanary.marker)) {
              crossOfficeLeaks.push({ vu: acc.code, endpoint: "rustfs_get", status: dl.status });
            }
          }
        } else {
          const r = await timedHttp(`${BACKEND_URL}/api/me/dashboard`, {
            headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          });
          recordStatus(r.status, r.ms);
        }
      } else {
        // WRITE path (~25%): folder create/rename/star or small upload+complete+trash
        if (step % 2 === 1) {
          const r = await timedHttp(`${BACKEND_URL}/api/drive/folders`, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ name: `LD5C_${tierSize}_${vuIdx}_${step}`, unit_id: ownUnitId }),
          });
          recordStatus(r.status, r.ms);
          const fid = r.json?.folder?.id;
          if (r.status === 201 && fid) {
            createdFolderIds.push(fid);
            const ren = await timedHttp(`${BACKEND_URL}/api/drive/folder/${fid}/rename`, {
              method: "PUT",
              headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ name: `LD5C_R_${tierSize}_${vuIdx}_${step}` }),
            });
            recordStatus(ren.status, ren.ms);
          }
        } else {
          const tUp = performance.now();
          const up = await uploadSmallFile(token, `ld_${tierSize}_${vuIdx}_${step}.txt`, `Load ${tierSize} VU ${acc.code}\n`, ownUnitId, redactor);
          const upMs = performance.now() - tUp;
          if (up.ok) {
            recordStatus(201, upMs);
            if (up.s3PutMs) rustfsLatencies.push(up.s3PutMs);
            if (up.file?.id) {
              const del = await timedHttp(`${BACKEND_URL}/api/drive/file/${up.file.id}`, {
                method: "DELETE",
                headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
              });
              recordStatus(del.status, del.ms);
            }
          } else {
            recordStatus(up.status || 0, upMs);
          }
        }
      }
    }

    // Periodic Cross-Office Negative Probe for non-SA users
    if (acc.role !== "super_admin") {
      const otherEntry = Object.entries(canaries.offices).find(([slug]) => slug !== ownSlug);
      if (otherEntry) {
        negativeCrossOfficeTotal++;
        const probe = await timedHttp(`${BACKEND_URL}/api/drive/files/${otherEntry[1].file_id}/url`, {
          headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        });
        if (probe.status === 403 || probe.status === 404) {
          negativeCrossOfficePassed++;
        } else {
          crossOfficeLeaks.push({ vu: acc.code, expected_denied_file: otherEntry[0], got_status: probe.status });
        }
      }
    }
  });

  const midTelemetryPromise = new Promise((resolve) => setTimeout(() => resolve(sampleTelemetry()), 250));
  await Promise.all(tasks);
  const telemetryDuring = await midTelemetryPromise;
  const elapsedSec = Math.max(0.001, (performance.now() - tStart) / 1000);
  const telemetryAfter = sampleTelemetry();

  return {
    tier_vus: tierSize,
    phase_mode: phaseMode,
    elapsed_sec: Number(elapsedSec.toFixed(3)),
    requests_total: totalOps,
    throughput_rps: Number((totalOps / elapsedSec).toFixed(2)),
    status_counts: statusCounts,
    error_count: errorCount,
    unexpected_5xx: unexpected5xx,
    unexpected_429: unexpected429,
    error_rate_pct: Number(((errorCount / Math.max(1, totalOps)) * 100).toFixed(2)),
    http_latency_ms: summarizeLatencies(latencies),
    rustfs_object_io_latency_ms: summarizeLatencies(rustfsLatencies),
    cross_office_isolation: {
      negative_probes_passed: negativeCrossOfficePassed,
      negative_probes_total: negativeCrossOfficeTotal,
      leak_incidents: crossOfficeLeaks,
      clean: crossOfficeLeaks.length === 0 && negativeCrossOfficePassed === negativeCrossOfficeTotal,
    },
    telemetry: {
      before: telemetryBefore,
      during: telemetryDuring,
      after: telemetryAfter,
    },
  };
}

async function main() {
  try {
    await fetch(`${BACKEND_URL}/__e2e_identity`, { signal: AbortSignal.timeout(700) });
    throw new Error("FAIL-CLOSED: Port 127.0.0.1:8001 sudah terpakai sebelum Stage 5C dimulai.");
  } catch (e) {
    if (e.message.startsWith("FAIL-CLOSED:")) throw e;
  }

  const runId = makeRunId();
  const redactor = new SecretRedactor();
  const beLogs = [];
  const backendProc = spawn(
    "php",
    ["-d", "variables_order=EGPCS", "-S", "127.0.0.1:8001", "tests/Support/DriveE2E/e2e-server-router.php"],
    { cwd: BACKEND_ROOT, env: buildSanitizedBaseEnv(), shell: false, windowsHide: true }
  );
  backendProc.stdout.on("data", (d) => beLogs.push(d.toString()));
  backendProc.stderr.on("data", (d) => beLogs.push(d.toString()));

  let prov = null;
  let cleanup = null;
  let errorCaught = null;
  let report = null;

  try {
    await waitForHttp(`${BACKEND_URL}/__e2e_identity`, 30000, "Laravel E2E (:8001)");
    const idRes = await apiJson(BACKEND_URL, null, "GET", "/__e2e_identity");
    if (idRes.status !== 200 || idRes.json?.guard_passed !== true || idRes.json?.service_identity !== "bksda-drive-e2e-v1") {
      throw new Error(`FAIL-CLOSED /__e2e_identity invalid: ${JSON.stringify(idRes.json)}`);
    }

    runStage4Bridge("recover_interrupted", { exclude_run_id: runId });
    prov = runStage4Bridge("provision_stage4", { run_id: runId, pid: process.pid, with_51mb: false });
    redactor.registerProvisionResult(prov);

    await provisionOfficeAdminsViaIamHttp(BACKEND_URL, prov.sa_token, prov.accounts, prov.topology);

    const baselineAccounts = Object.values(prov.accounts).filter((a) => !String(a.code).startsWith("TMP-"));
    const allUserIds = Object.values(prov.accounts).map((a) => Number(a.user_id));
    const tokenOut = runStage4Bridge("issue_tokens", { run_id: runId, user_ids: allUserIds });
    const tokens = tokenOut.tokens || {};
    Object.values(tokens).forEach((t) => redactor.register(t));

    // Seed office & personal canary files with distinct markers
    const saToken = tokens[String(prov.accounts["SA-01"].user_id)];
    const canaries = { offices: {}, personal: null };
    for (const [slug, unit] of Object.entries(prov.topology.units_by_slug)) {
      const marker = `CANARY_${slug.toUpperCase()}_${runId}`;
      const up = await uploadSmallFile(saToken, `canary_${slug}.txt`, `${marker}\n`, Number(unit.id), redactor);
      if (!up.ok || !up.file?.id) {
        throw new Error(`Gagal seed canary ${slug}: ${JSON.stringify(up)}`);
      }
      canaries.offices[slug] = { unit_id: Number(unit.id), file_id: Number(up.file.id), marker };
    }
    const balaiUser = prov.accounts["USR-BALAI-1"];
    const pMarker = `CANARY_PERSONAL_BALAI1_${runId}`;
    const pUp = await uploadSmallFile(tokens[String(balaiUser.user_id)], "canary_personal.txt", `${pMarker}\n`, null, redactor);
    if (!pUp.ok || !pUp.file?.id) {
      throw new Error(`Gagal seed personal canary: ${JSON.stringify(pUp)}`);
    }
    canaries.personal = { user_id: Number(balaiUser.user_id), file_id: Number(pUp.file.id), marker: pMarker };

    const firstCanaryId = Object.values(canaries.offices)[0].file_id;
    const rateLimiterResults = await runRateLimiterSuite(prov.accounts, prov.credentials, tokens, firstCanaryId, redactor);

    // Cold-start probe + 4 concurrency tiers (5, 10, 20, 41)
    runStage4Bridge("clear_throttle", {});
    const coldProbe = await runSingleLoadTier(5, baselineAccounts, tokens, prov.topology, canaries, redactor, "cold");
    const tiers = [];
    for (const n of [5, 10, 20, 41]) {
      runStage4Bridge("clear_throttle", {});
      const phaseMode = n === 41 ? "burst" : "steady";
      tiers.push(await runSingleLoadTier(n, baselineAccounts, tokens, prov.topology, canaries, redactor, phaseMode));
    }

    // Cooldown recovery probe after 41-VU burst
    await new Promise((r) => setTimeout(r, 1000));
    runStage4Bridge("clear_throttle", {});
    const cooldownProbe = await runSingleLoadTier(5, baselineAccounts, tokens, prov.topology, canaries, redactor, "warmup");

    report = {
      workstream: "5-C Part 1 HTTP Load & Rate Limiters",
      run_id: runId,
      generated_at: new Date().toISOString(),
      runtime_traceability: collectStage4RuntimeMetadata(),
      classification: "SINGLE_WORKER_HTTP_BASELINE",
      runtime_architecture: {
        backend: "PHP 8.5.3 Windows built-in CLI server (single-worker serial HTTP loop)",
        true_parallel_http_workers: 1,
        concurrent_virtual_users_max: baselineAccounts.length,
        cache_store: "file",
        session_driver: "file",
        queue_connection: "sync",
        note: "41 concurrent client requests queued over a single PHP worker; true multi-worker HTTP parallelism stays deferred to PRODUCTION-LIKE MULTI-WORKER HTTP BENCHMARK.",
      },
      baseline_vu_count: baselineAccounts.length,
      rate_limiters: rateLimiterResults,
      cold_start_phase: coldProbe,
      load_tiers: tiers,
      cooldown_phase: cooldownProbe,
    };
  } catch (err) {
    errorCaught = err;
  } finally {
    if (prov) {
      try {
        cleanup = runStage4Bridge("cleanup_stage4", {
          run_id: runId,
          final_status: "cleaned",
          execution_status: errorCaught ? "ERROR" : "PASS",
        });
      } catch (cleanupErr) {
        console.error("[stage5-load] cleanup error:", cleanupErr.message);
        if (!errorCaught) errorCaught = cleanupErr;
      }
    }
    killProcessTree(backendProc);
    const portClosed = await ensurePort8001Closed();
    if (report && cleanup) {
      report.cleanup = {
        cleanup_status: cleanup.receipt?.cleanup_status || "cleaned",
        integrity_clean: Boolean(cleanup.integrity?.clean),
        quotas_consistent: Boolean(cleanup.quotas?.consistent),
        orphan_db_count: cleanup.integrity?.orphan_db_count ?? -1,
        orphan_s3_count: cleanup.integrity?.orphan_s3_count ?? -1,
        port_8001_closed_after_run: portClosed,
      };
      fs.mkdirSync(path.dirname(STAGE5_EVIDENCE_PATH), { recursive: true });
      const redacted = redactor.redactValue(report);
      const jsonText = JSON.stringify(redacted, null, 2);
      redactor.assertZeroLeaks(jsonText);
      const tmp = `${STAGE5_EVIDENCE_PATH}.tmp`;
      fs.writeFileSync(tmp, jsonText, "utf8");
      fs.renameSync(tmp, STAGE5_EVIDENCE_PATH);
    }
    if (!portClosed) {
      console.error("FAIL-CLOSED: Port 127.0.0.1:8001 still open after runner shutdown.");
      process.exitCode = 1;
    }
  }

  if (errorCaught) {
    console.error("[stage5-load] FAILED:", errorCaught);
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      ok: true,
      evidence: STAGE5_EVIDENCE_PATH,
      classification: report.classification,
      tiers_executed: report.load_tiers.map((t) => `${t.tier_vus}VU:${t.throughput_rps}rps`),
      integrity_clean: report.cleanup?.integrity_clean,
      quotas_consistent: report.cleanup?.quotas_consistent,
    })
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
