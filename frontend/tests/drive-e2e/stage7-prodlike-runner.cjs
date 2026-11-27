#!/usr/bin/env node
/**
 * Stage 7.3 Production-Like Multi-Worker & Resource Boundary Runner
 * Targets isolated docker-compose.stage7-prodlike.yml ONLY:
 *   Backend Nginx :8088 | Reverb WS :8089 | RustFS :9032 | Next FE :3002
 */
"use strict";

const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const ENV_DOCKER_FILE = path.join(REPO_ROOT, "docker", "e2e", ".env.prodlike.docker");
const COMPOSE_FILE = path.join(REPO_ROOT, "docker-compose.stage7-prodlike.yml");
const EVIDENCE_PATH = process.env.STAGE7_EVIDENCE_DIR
  ? path.join(path.resolve(process.env.STAGE7_EVIDENCE_DIR), "stage7-prodlike-evidence.json")
  : path.join(REPO_ROOT, "backend", "storage", "e2e", "runs", "stage7-prodlike-evidence.json");

const RUNTIME_CONTAINERS = [
  "bksda-prodlike-backend",
  "bksda-prodlike-nginx",
  "bksda-prodlike-reverb",
  "bksda-prodlike-queue-1",
  "bksda-prodlike-queue-2",
  "bksda-prodlike-scheduler",
  "bksda-prodlike-frontend",
];

const BACKEND_URL = "http://127.0.0.1:8088";
const REVERB_DIRECT_URL = "ws://127.0.0.1:8089";
const REVERB_PROXY_URL = "ws://127.0.0.1:8088";
const FRONTEND_URL = "http://127.0.0.1:3002";

function parseEnvFile(filePath) {
  const out = {};
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

class Redactor {
  constructor() {
    this.secrets = new Set();
  }
  add(val) {
    if (typeof val === "string" && val.length >= 6) {
      this.secrets.add(val);
    }
  }
  sanitize(val) {
    if (typeof val === "string") {
      let s = val;
      for (const sec of this.secrets) {
        if (s.includes(sec)) {
          s = s.split(sec).join("[REDACTED]");
        }
      }
      return s;
    }
    if (Array.isArray(val)) return val.map((v) => this.sanitize(v));
    if (val && typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        out[k] = /password|secret|token|authorization|key/i.test(k) && typeof v === "string"
          ? "[REDACTED]"
          : this.sanitize(v);
      }
      return out;
    }
    return val;
  }
}

function execDocker(args, extraEnv = {}) {
  return execFileSync("docker", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    maxBuffer: 20 * 1024 * 1024,
  }).trim();
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function httpJson(url, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(url, opts);
  const text = await res.text();
  const ms = performance.now() - t0;
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json, ms };
}

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

async function testWebSocketHandshake(wsUrl) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch {}
        resolve({ ok: false, error: "timeout", ms: Number((performance.now() - t0).toFixed(2)) });
      }
    }, 6000);

    const ws = new globalThis.WebSocket(wsUrl);
    ws.addEventListener("message", (ev) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const ms = Number((performance.now() - t0).toFixed(2));
      let parsed = null;
      try { parsed = JSON.parse(String(ev.data)); } catch {}
      try { ws.close(); } catch {}
      resolve({
        ok: parsed?.event === "pusher:connection_established",
        event: parsed?.event || null,
        ms,
      });
    });
    ws.addEventListener("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: "ws_error", ms: Number((performance.now() - t0).toFixed(2)) });
    });
  });
}

async function connectAndSubscribePrivateChannel(wsUrl, bearerToken, channelName, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    let settled = false;
    let socketId = null;
    let authStatus = null;
    let resolveClosed;
    const closedPromise = new Promise((r) => {
      resolveClosed = r;
    });
    const finishClosed = (reason, code = null) => {
      resolveClosed({ closed: true, code, reason, closed_at_ms: performance.now() });
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try { ws.close(); } catch {}
        reject(new Error(`WS private subscribe timeout (${channelName})`));
      }
    }, timeoutMs);

    const ws = new globalThis.WebSocket(wsUrl);
    ws.addEventListener("close", (ev) => {
      finishClosed(ev.reason || "ws_close", ev.code ?? null);
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`WS closed before subscribe (${ev.code})`));
      }
    });
    ws.addEventListener("error", () => {
      finishClosed("ws_error");
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`WS error before subscribe (${wsUrl})`));
      }
    });
    ws.addEventListener("message", async (ev) => {
      if (settled) return;
      let parsed = null;
      try { parsed = JSON.parse(String(ev.data)); } catch { return; }

      if (parsed?.event === "pusher:connection_established" && !socketId) {
        try {
          const dataObj = typeof parsed.data === "string" ? JSON.parse(parsed.data) : parsed.data;
          socketId = dataObj?.socket_id || null;
          const authRes = await httpJson(`${BACKEND_URL}/api/broadcasting/auth`, {
            method: "POST",
            headers: authHeaders(bearerToken),
            body: JSON.stringify({ socket_id: socketId, channel_name: channelName }),
          });
          authStatus = authRes.status;
          if (authStatus !== 200 || !authRes.json?.auth) {
            throw new Error(`broadcasting/auth returned HTTP ${authStatus}`);
          }
          ws.send(JSON.stringify({
            event: "pusher:subscribe",
            data: { auth: authRes.json.auth, channel: channelName },
          }));
        } catch (err) {
          settled = true;
          clearTimeout(timer);
          try { ws.close(); } catch {}
          reject(err);
        }
      } else if (parsed?.event === "pusher_internal:subscription_succeeded" && parsed?.channel === channelName) {
        settled = true;
        clearTimeout(timer);
        resolve({
          ws,
          socketId,
          authStatus,
          channel: channelName,
          ms: Number((performance.now() - t0).toFixed(2)),
          closedPromise,
        });
      }
    });
  });
}

async function waitContainerRunning(containerName, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const out = execDocker(["inspect", "--format", "{{.State.Running}}|{{.HostConfig.RestartPolicy.Name}}", containerName]);
      const [running, policy] = out.split("|");
      if (running === "true") {
        return { running: true, restart_policy: policy || null };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Container ${containerName} gagal kembali running dalam ${timeoutMs}ms`);
}

async function waitWsListenerStopped(wsUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await testWebSocketHandshake(wsUrl);
    if (!last.ok) {
      return { stopped: true, probe: last, stopped_at_ms: performance.now() };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`WS listener masih aktif pada ${wsUrl}: ${JSON.stringify(last)}`);
}

async function uploadBufferSingle(token, filename, mime, buf, unitId, folderId, redactor) {
  const initRes = await httpJson(`${BACKEND_URL}/api/drive/upload/init`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({
      name: filename,
      size: buf.length,
      mime,
      unit_id: unitId,
      folder_id: folderId,
      is_multipart: false,
    }),
  });
  if (initRes.status !== 200 || !initRes.json?.presigned_url) {
    return { ok: false, stage: "init", status: initRes.status, message: initRes.json?.message || null };
  }
  redactor.add(initRes.json.presigned_url);
  const putRes = await fetch(initRes.json.presigned_url, {
    method: "PUT",
    headers: { "Content-Type": mime, "Content-Length": String(buf.length) },
    body: buf,
  });
  if (!putRes.ok) {
    return { ok: false, stage: "s3_put", status: putRes.status };
  }
  const compRes = await httpJson(`${BACKEND_URL}/api/drive/upload/complete`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ upload_id: initRes.json.upload_id }),
  });
  return {
    ok: compRes.status === 201,
    stage: "complete",
    status: compRes.status,
    file: compRes.json?.file || null,
    message: compRes.json?.message || null,
    total_ms: Number((initRes.ms + compRes.ms).toFixed(2)),
  };
}

function buildValidGeoJsonOfExactMax(targetBytes, exceedByOne = false) {
  const features = [];
  const header = '{"type":"FeatureCollection","features":[';
  const footer = "]}";
  let currentLen = Buffer.byteLength(header + footer);
  let i = 0;
  while (true) {
    const feat = JSON.stringify({
      type: "Feature",
      properties: { id: i, area: `PL_${i}`, note: "BKSDA-GEOJSON-STAGE7-BENCHMARK-PAYLOAD-ITEM-0123456789" },
      geometry: { type: "Point", coordinates: [117.145 + (i % 100) * 0.0001, -0.495 - (i % 100) * 0.0001] },
    });
    const addLen = Buffer.byteLength(feat) + (features.length > 0 ? 1 : 0);
    if (currentLen + addLen + 16 >= targetBytes) {
      break;
    }
    features.push(feat);
    currentLen += addLen;
    i++;
  }
  const bodyWithoutClose = header + features.join(",");
  const neededPad = (exceedByOne ? targetBytes + 1 : targetBytes) - Buffer.byteLength(bodyWithoutClose) - 2;
  const padding = neededPad > 0 ? " ".repeat(neededPad) : "";
  return Buffer.from(bodyWithoutClose + padding + footer, "utf8");
}

function buildStreamingKmlBuffer(targetBytes) {
  const head = Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document><name>Stage7 KML 49 MiB</name>\n', "utf8");
  const tail = Buffer.from("</Document>\n</kml>\n", "utf8");
  const padDesc = "KONSERVASI-KALTIM-".repeat(450); // ~8.1 KiB per Placemark (~82k XML nodes total @ 49 MiB)
  const chunks = [head];
  let total = head.length + tail.length;
  let idx = 0;
  while (total < targetBytes - 9000) {
    const pm = Buffer.from(
      `<Placemark><name>P${idx}</name><description>${padDesc}</description><Point><coordinates>117.1500,-0.5000,0</coordinates></Point></Placemark>\n`,
      "utf8"
    );
    chunks.push(pm);
    total += pm.length;
    idx++;
  }
  chunks.push(tail);
  return { buf: Buffer.concat(chunks), placemarks: idx };
}

async function runBenchmarkTier(tokens, folderId, vuCount) {
  const latencies = [];
  const perEndpoint = {
    me_dashboard: [],
    drive_index: [],
    share_candidates: [],
    upload_cycle: [],
  };
  const statuses = {};
  let expected4xx = 0;
  let error5xx = 0;
  let inFlight = 0;
  let maxInFlightOverlap = 0;
  const selected = tokens.slice(0, vuCount);
  const opsPerVu = vuCount >= 20 ? 3 : 4;
  const tStart = performance.now();

  const track = async (endpointKey, fn) => {
    inFlight++;
    if (inFlight > maxInFlightOverlap) maxInFlightOverlap = inFlight;
    try {
      const res = await fn();
      perEndpoint[endpointKey].push(res.ms);
      latencies.push(res.ms);
      statuses[String(res.status)] = (statuses[String(res.status)] || 0) + 1;
      if ([403, 422, 429].includes(res.status)) expected4xx++;
      if (res.status >= 500 || res.status === 0) error5xx++;
      return res;
    } finally {
      inFlight--;
    }
  };

  await Promise.all(selected.map(async (tok, idx) => {
    for (let step = 0; step < opsPerVu; step++) {
      const mod = (idx + step) % 4;
      if (mod === 0) {
        await track("me_dashboard", () => httpJson(`${BACKEND_URL}/api/me/dashboard`, { headers: { Authorization: `Bearer ${tok}`, Accept: "application/json" } }));
      } else if (mod === 1) {
        await track("drive_index", () => httpJson(`${BACKEND_URL}/api/drive`, { headers: { Authorization: `Bearer ${tok}`, Accept: "application/json" } }));
      } else if (mod === 2) {
        await track("share_candidates", () => httpJson(`${BACKEND_URL}/api/drive/shares/candidates?q=PL`, { headers: { Authorization: `Bearer ${tok}`, Accept: "application/json" } }));
      } else {
        await track("upload_cycle", async () => {
          const up = await uploadBufferSingle(tok, `pl_vu_${vuCount}_${idx}_${step}.txt`, "text/plain", Buffer.from(`VU=${vuCount} IDX=${idx} STEP=${step}\n`), null, null, { add() {} });
          if (up.ok && up.file?.id) {
            await httpJson(`${BACKEND_URL}/api/drive/file/${up.file.id}`, { method: "DELETE", headers: authHeaders(tok) });
            await httpJson(`${BACKEND_URL}/api/drive/file/${up.file.id}/force`, { method: "DELETE", headers: authHeaders(tok) });
          }
          return { status: up.status, ms: up.total_ms || 0 };
        });
      }
    }
  }));

  const elapsedSec = Math.max(0.001, (performance.now() - tStart) / 1000);
  latencies.sort((a, b) => a - b);
  const endpointSummary = {};
  for (const [ep, arr] of Object.entries(perEndpoint)) {
    const s = [...arr].sort((a, b) => a - b);
    endpointSummary[ep] = {
      count: s.length,
      p50_ms: percentile(s, 50),
      p95_ms: percentile(s, 95),
      p99_ms: percentile(s, 99),
    };
  }
  return {
    vu_count: vuCount,
    sample_count: latencies.length,
    total_ops: latencies.length,
    statuses,
    expected_4xx: expected4xx,
    error_5xx: error5xx,
    max_in_flight_overlap: maxInFlightOverlap,
    throughput_ops_sec: Number((latencies.length / elapsedSec).toFixed(2)),
    p50_ms: percentile(latencies, 50),
    p95_ms: percentile(latencies, 95),
    p99_ms: percentile(latencies, 99),
    per_endpoint: endpointSummary,
  };
}

function collectRuntimeTraceability() {
  let gitSha = null;
  let gitDirty = null;
  try {
    gitSha = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    gitDirty = execFileSync("git", ["-C", REPO_ROOT, "status", "--porcelain"], { encoding: "utf8" }).trim() !== "";
  } catch {}
  const phpModules = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "-m"])
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("["));
  const imageDigests = {};
  for (const name of [...RUNTIME_CONTAINERS, "bksda-prodlike-db", "bksda-prodlike-rustfs"]) {
    try {
      const img = execDocker(["inspect", "--format", "{{.Image}}|{{.Config.Image}}", name]);
      const [imageId, imageTag] = img.split("|");
      imageDigests[name] = { image_id: imageId || null, image_tag: imageTag || null };
    } catch {}
  }
  return {
    git_sha: gitSha,
    git_dirty: gitDirty,
    php_modules: phpModules,
    image_digests: imageDigests,
    host_total_mem_mb: Math.round(os.totalmem() / (1024 * 1024)),
    host_free_mem_mb: Math.round(os.freemem() / (1024 * 1024)),
  };
}

function verifyManifestKeyAbsentFromRuntimeContainers() {
  const findings = [];
  for (const c of RUNTIME_CONTAINERS) {
    const envRaw = execDocker(["inspect", "--format", "{{range .Config.Env}}{{println .}}{{end}}", c]);
    const envLines = envRaw.split(/\r?\n/);
    const hasManifestKey = envLines.some((line) => line.startsWith("DRIVE_DR_MANIFEST_HMAC_KEY="));
    const hasCutoffKey = envLines.some((line) => line.startsWith("DRIVE_DR_CUTOFF_SIGNING_KEY="));
    findings.push({
      container: c,
      manifest_hmac_key_absent: !hasManifestKey,
      cutoff_key_absent: !hasCutoffKey,
    });
  }
  return {
    passed: findings.every((f) => f.manifest_hmac_key_absent && f.cutoff_key_absent),
    manifest_hmac_key_present_in_runtime: findings.some((f) => !f.manifest_hmac_key_absent),
    cutoff_key_present_in_runtime: findings.some((f) => !f.cutoff_key_absent),
    containers: findings,
  };
}

async function sampleFpmWorkerPids(sampleCount = 12) {
  const responses = await Promise.all(
    Array.from({ length: sampleCount }, () => httpJson(`${BACKEND_URL}/__e2e_identity`))
  );
  const pids = new Set();
  let lastMemLimit = null;
  let lastSessionDriver = null;
  let manifestPresentInAny = false;
  let cutoffPresentInAny = false;
  for (const r of responses) {
    if (r.json?.worker_pid) pids.add(Number(r.json.worker_pid));
    if (r.json?.memory_limit) lastMemLimit = r.json.memory_limit;
    if (r.json?.session_driver) lastSessionDriver = r.json.session_driver;
    if (r.json?.manifest_hmac_key_present_in_runtime) manifestPresentInAny = true;
    if (r.json?.cutoff_key_present_in_runtime) cutoffPresentInAny = true;
  }
  return {
    sample_count: sampleCount,
    distinct_worker_pids: Array.from(pids).sort((a, b) => a - b),
    distinct_worker_pid_count: pids.size,
    memory_limit: lastMemLimit,
    session_driver: lastSessionDriver,
    manifest_hmac_key_present_in_runtime: manifestPresentInAny,
    cutoff_key_present_in_runtime: cutoffPresentInAny,
  };
}

function sampleContainerStats() {
  const out = execDocker([
    "stats", "--no-stream", "--format", "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}",
    "bksda-prodlike-db", "bksda-prodlike-rustfs", "bksda-prodlike-backend",
    "bksda-prodlike-nginx", "bksda-prodlike-reverb", "bksda-prodlike-queue-1",
    "bksda-prodlike-queue-2", "bksda-prodlike-scheduler", "bksda-prodlike-frontend",
  ]);
  return out.split(/\r?\n/).filter(Boolean).map((line) => {
    const [name, cpu, mem_usage, mem_pct] = line.split("|");
    return { name, cpu, mem_usage, mem_pct };
  });
}

async function waitBackendHealthy() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await httpJson(`${BACKEND_URL}/__e2e_identity`);
      if (r.status === 200 && r.json?.guard_passed) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("bksda-prodlike backend gagal sehat pasca restart worker.");
}

async function main() {
  const redactor = new Redactor();
  const dockerEnv = parseEnvFile(ENV_DOCKER_FILE);
  const reverbKey = dockerEnv.PRODLIKE_REVERB_APP_KEY || "";
  redactor.add(reverbKey);
  Object.values(dockerEnv).forEach((v) => redactor.add(v));

  const sessionRaw = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "cat", "/var/www/storage/prodlike/runs/prodlike-session.json"]);
  const session = JSON.parse(sessionRaw);
  for (const acc of session.accounts) {
    redactor.add(acc.token);
    redactor.add(acc.password);
  }

  const startedAt = new Date().toISOString();
  const evidence = {
    executed_at: startedAt,
    started_at: startedAt,
    finished_at: null,
    profile: "PRODUCTION_LIKE_E2E",
    runtime_traceability: collectRuntimeTraceability(),
    key_separation_runtime_check: verifyManifestKeyAbsentFromRuntimeContainers(),
    preflight: {},
    reverb_ws: {},
    reverb_dr_lock: {},
    cache_rate_limiter: {},
    queue_and_dr_pause: {},
    scheduler_and_org: {},
    php_fpm_scaling_benchmarks: {},
    large_gis_and_multipart: {},
    zip_128m_stress: {},
    container_stats: {},
    final_integrity_and_metrics: {},
  };
  if (!evidence.key_separation_runtime_check.passed) {
    throw new Error(`Key separation failed: ${JSON.stringify(evidence.key_separation_runtime_check)}`);
  }

  // 1. Preflight endpoints (Backend Identity, API Health, Next.js Login CSP & Health Proxy)
  const idRes = await httpJson(`${BACKEND_URL}/__e2e_identity`);
  const apiHealth = await httpJson(`${BACKEND_URL}/api/health`);
  const feLogin = await fetch(`${FRONTEND_URL}/login`);
  const feCsp = feLogin.headers.get("content-security-policy") || "";
  const feHtml = await feLogin.text();
  const feApiHealth = await httpJson(`${FRONTEND_URL}/api/health`);

  evidence.preflight = {
    identity_status: idRes.status,
    identity: idRes.json,
    api_health_status: apiHealth.status,
    fe_login_status: feLogin.status,
    fe_csp_allows_8088: feCsp.includes("127.0.0.1:8088"),
    fe_csp_allows_8089: feCsp.includes("127.0.0.1:8089"),
    fe_csp_allows_9032: feCsp.includes("127.0.0.1:9032"),
    fe_zero_prod_domain: !feCsp.includes("bksdakaltim.") && !feHtml.includes("api.bksdakaltim.") && !feHtml.includes("storage.bksdakaltim."),
    fe_proxy_health_status: feApiHealth.status,
  };
  if (idRes.status !== 200 || !idRes.json?.guard_passed || feLogin.status !== 200 || feApiHealth.status !== 200) {
    throw new Error(`Preflight failed: ${JSON.stringify(evidence.preflight)}`);
  }

  // 2. Reverb WebSocket Handshakes
  const directWs = await testWebSocketHandshake(`${REVERB_DIRECT_URL}/app/${reverbKey}?protocol=7&client=js&version=8.4.0&flash=false`);
  const proxyWs = await testWebSocketHandshake(`${REVERB_PROXY_URL}/app/${reverbKey}?protocol=7&client=js&version=8.4.0&flash=false`);
  evidence.reverb_ws = { direct_8089: directWs, nginx_proxy_8088: proxyWs, passed: directWs.ok && proxyWs.ok };
  if (!evidence.reverb_ws.passed) {
    throw new Error(`Reverb WS failed: ${JSON.stringify(evidence.reverb_ws)}`);
  }

  // 3. Multi-Worker CACHE_STORE=database Login Rate Limiter (5x 422 -> 6th 429)
  const rlUser = `pl_rl_probe_${crypto.randomBytes(3).toString("hex")}`;
  const rlStatuses = [];
  for (let i = 0; i < 6; i++) {
    const r = await httpJson(`${BACKEND_URL}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ username: rlUser, password: "wrong-password-stage7" }),
    });
    rlStatuses.push(r.status);
  }
  evidence.cache_rate_limiter = {
    cache_store: "database",
    statuses: rlStatuses,
    passed: rlStatuses.slice(0, 5).every((s) => s === 422) && rlStatuses[5] === 429,
  };
  if (!evidence.cache_rate_limiter.passed) {
    throw new Error(`Rate limiter failed: ${JSON.stringify(evidence.cache_rate_limiter)}`);
  }

  // 4. Queue Advisory Lock + R5 Reverb Runtime DR-Lock + Queue >90s Pause/Resume & Scheduler
  const uBalaiForWs = session.accounts.find((a) => a.code === "USR-BALAI-1");
  const advOut = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--advisory-lock"]);
  const advRes = JSON.parse(advOut);
  if (!advRes.ok) {
    throw new Error(`Advisory lock probe failed: ${advOut}`);
  }

  const wsTokenId = String(uBalaiForWs.token).split("|")[0];
  const privateChannel = `private-App.Models.User.${uBalaiForWs.user_id}.${wsTokenId}`;
  const openWsUrl = `${REVERB_DIRECT_URL}/app/${reverbKey}?protocol=7&client=js&version=8.4.0&flash=false`;
  const proxyWsUrl = `${REVERB_PROXY_URL}/app/${reverbKey}?protocol=7&client=js&version=8.4.0&flash=false`;

  // 4a. Open live authenticated WS + private channel subscription before entering DR lock
  const liveConn = await connectAndSubscribePrivateChannel(openWsUrl, uBalaiForWs.token, privateChannel);
  const tLockEnterStartMs = performance.now();
  const beginRaw = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--dr-pause-begin"]);
  const beginRes = JSON.parse(beginRaw);

  // 4b. Verify existing WS disconnect + listener isolation on :8089 and :8088
  const [wsCloseInfo, directStopInfo, proxyStopInfo] = await Promise.all([
    Promise.race([
      liveConn.closedPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error("Existing WS client did not disconnect on DR lock")), 15000)),
    ]),
    waitWsListenerStopped(openWsUrl, 15000),
    waitWsListenerStopped(proxyWsUrl, 15000),
  ]);
  const wsIsolationMs = Math.round(
    Math.max(wsCloseInfo.closed_at_ms, directStopInfo.stopped_at_ms, proxyStopInfo.stopped_at_ms) - tLockEnterStartMs
  );

  // 4c. Channel auth 503 + all 3 broadcast event classes rejected while LOCKED
  const lockedAuthRes = await httpJson(`${BACKEND_URL}/api/broadcasting/auth`, {
    method: "POST",
    headers: authHeaders(uBalaiForWs.token),
    body: JSON.stringify({ socket_id: "1234.5678", channel_name: privateChannel }),
  });
  const bcCheckRaw = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--dr-pause-broadcast-check"]);
  const bcCheckRes = JSON.parse(bcCheckRaw);

  // 4d. Restart reverb-prodlike while LOCKED -> restart: unless-stopped brings container up, wrapper keeps WS stopped
  execDocker(["restart", "bksda-prodlike-reverb"]);
  const reverbStateAfterRestart = await waitContainerRunning("bksda-prodlike-reverb", 20000);
  await new Promise((r) => setTimeout(r, 4000));
  const postRestartDirectWs = await testWebSocketHandshake(openWsUrl);
  const postRestartProxyWs = await testWebSocketHandshake(proxyWsUrl);
  const postRestartAuthRes = await httpJson(`${BACKEND_URL}/api/broadcasting/auth`, {
    method: "POST",
    headers: authHeaders(uBalaiForWs.token),
    body: JSON.stringify({ socket_id: "1234.5679", channel_name: privateChannel }),
  });

  // 4e. Exercise actual worker reservation + Queue::before release(60) via queue:work --once inside queue-1
  const maxInitialJobId = Array.isArray(beginRes.initial_job_ids) && beginRes.initial_job_ids.length
    ? Math.max(...beginRes.initial_job_ids)
    : Number(beginRes.max_job_id_before_dispatch || 0);
  execDocker(["exec", "-u", "www-data", "bksda-prodlike-queue-1", "php", "/var/www/artisan", "queue:work", "database", "--once", "--tries=3"]);
  execDocker(["exec", "-u", "www-data", "bksda-prodlike-queue-1", "php", "/var/www/artisan", "queue:work", "database", "--once", "--tries=3"]);
  const sampleCycle1 = JSON.parse(
    execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--dr-pause-sample"])
  );

  // 4f. Restart queue workers while LOCKED, wait past cycle-1 release(60) expiry, reserve+release(60) a 2nd time, and sustain >90s pause
  execDocker(["restart", "bksda-prodlike-queue-1", "bksda-prodlike-queue-2"]);
  const [q1RestartState, q2RestartState] = await Promise.all([
    waitContainerRunning("bksda-prodlike-queue-1", 20000),
    waitContainerRunning("bksda-prodlike-queue-2", 20000),
  ]);

  const cycle1MaxAvailableAt = Math.max(...(sampleCycle1.jobs || []).map((j) => Number(j.available_at || 0)), 0);
  const waitUntilCycle1DueMs = Math.max(0, (cycle1MaxAvailableAt - Number(sampleCycle1.db_now || 0) + 3) * 1000);
  if (waitUntilCycle1DueMs > 0) {
    await new Promise((r) => setTimeout(r, waitUntilCycle1DueMs));
  }

  execDocker(["exec", "-u", "www-data", "bksda-prodlike-queue-2", "php", "/var/www/artisan", "queue:work", "database", "--once", "--tries=3"]);
  execDocker(["exec", "-u", "www-data", "bksda-prodlike-queue-2", "php", "/var/www/artisan", "queue:work", "database", "--once", "--tries=3"]);

  const elapsedSoFarMs = performance.now() - tLockEnterStartMs;
  const remainingTo95sMs = Math.max(0, 95000 - elapsedSoFarMs);
  if (remainingTo95sMs > 0) {
    await new Promise((r) => setTimeout(r, remainingTo95sMs));
  }

  const cycle1MaxId = Number(sampleCycle1?.max_job_id || maxInitialJobId);
  const sampleCycle2 = JSON.parse(
    execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--dr-pause-sample"])
  );
  const totalPauseDurationMs = Math.round(performance.now() - tLockEnterStartMs);

  // 4g. Authorized --apply + --reopen (one-off DRIVE_DR_MANIFEST_HMAC_KEY via docker exec -e only)
  const resumeRaw = execDocker([
    "exec", "-u", "www-data",
    "-e", `DRIVE_DR_MANIFEST_HMAC_KEY=${dockerEnv.PRODLIKE_DR_MANIFEST_KEY || ""}`,
    "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--dr-pause-resume",
  ]);
  const resumeRes = JSON.parse(resumeRaw);

  // 4h. Verify Reverb auto-resumes via wrapper without manual restart -> reconnect + reauthorization succeed
  let reopenedConn = null;
  let reopenErr = null;
  const reopenDeadline = Date.now() + 20000;
  while (Date.now() < reopenDeadline) {
    try {
      reopenedConn = await connectAndSubscribePrivateChannel(openWsUrl, uBalaiForWs.token, privateChannel, 6000);
      break;
    } catch (e) {
      reopenErr = e.message;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  const reopenedWsOk = Boolean(reopenedConn && reopenedConn.authStatus === 200);
  const reopenedWsSummary = reopenedConn
    ? {
        ok: true,
        auth_status: reopenedConn.authStatus,
        channel: reopenedConn.channel,
        ms: reopenedConn.ms,
      }
    : { ok: false, error: reopenErr || "reconnect_failed" };
  if (reopenedConn?.ws) {
    try { reopenedConn.ws.close(); } catch {}
  }

  evidence.reverb_dr_lock = {
    passed: Boolean(
      liveConn.authStatus === 200
      && wsCloseInfo.closed
      && directStopInfo.stopped
      && proxyStopInfo.stopped
      && lockedAuthRes.status === 503
      && bcCheckRes.ok
      && reverbStateAfterRestart.running
      && reverbStateAfterRestart.restart_policy === "unless-stopped"
      && !postRestartDirectWs.ok
      && !postRestartProxyWs.ok
      && postRestartAuthRes.status === 503
      && reopenedWsOk
    ),
    ws_isolation_ms: wsIsolationMs,
    pre_lock_subscription: {
      auth_status: liveConn.authStatus,
      channel: liveConn.channel,
      ms: liveConn.ms,
    },
    disconnect_on_lock: {
      closed: wsCloseInfo.closed,
      code: wsCloseInfo.code,
      reason: wsCloseInfo.reason,
      direct_8089_stopped: directStopInfo.stopped,
      proxy_8088_stopped: proxyStopInfo.stopped,
    },
    locked_channel_auth_status: lockedAuthRes.status,
    broadcast_rejection_checks: bcCheckRes,
    locked_container_restart: {
      container: "bksda-prodlike-reverb",
      running: reverbStateAfterRestart.running,
      restart_policy: reverbStateAfterRestart.restart_policy,
      direct_8089_rejected_after_restart: !postRestartDirectWs.ok,
      proxy_8088_rejected_after_restart: !postRestartProxyWs.ok,
      channel_auth_status_after_restart: postRestartAuthRes.status,
    },
    post_reopen_reconnect_and_reauth: reopenedWsSummary,
  };
  if (!evidence.reverb_dr_lock.passed) {
    throw new Error(`Reverb DR-lock acceptance failed: ${JSON.stringify(evidence.reverb_dr_lock)}`);
  }

  const queuePauseOk = Boolean(
    advRes.ok
    && beginRes.ok
    && sampleCycle1?.jobs_count === 2
    && sampleCycle1?.min_job_id > maxInitialJobId
    && sampleCycle1?.min_delay_sec >= 55
    && sampleCycle1?.archived_count === 0
    && sampleCycle1?.failed_delta === 0
    && q1RestartState.running && q1RestartState.restart_policy === "unless-stopped"
    && q2RestartState.running && q2RestartState.restart_policy === "unless-stopped"
    && totalPauseDurationMs >= 90000
    && sampleCycle2?.jobs_count === 2
    && sampleCycle2?.min_job_id > cycle1MaxId
    && sampleCycle2?.min_delay_sec >= 55
    && sampleCycle2?.archived_count === 0
    && sampleCycle2?.failed_delta === 0
    && sampleCycle2?.http_health_status === 503
    && resumeRes.ok
  );

  evidence.queue_and_dr_pause = {
    ok: queuePauseOk,
    advisory_lock_test: advRes,
    dr_pause_resume_test: {
      initial_job_ids: beginRes.initial_job_ids,
      pause_duration_ms: totalPauseDurationMs,
      cycle_1_reserved_and_released: {
        job_ids: sampleCycle1?.job_ids,
        min_job_id: sampleCycle1?.min_job_id,
        max_attempts: sampleCycle1?.max_attempts,
        min_delay_sec: sampleCycle1?.min_delay_sec,
        failed_delta: sampleCycle1?.failed_delta,
        archived_count: sampleCycle1?.archived_count,
      },
      worker_restarts_while_locked: {
        queue_1: q1RestartState,
        queue_2: q2RestartState,
      },
      cycle_2_post_90s_pause: {
        job_ids: sampleCycle2?.job_ids,
        min_job_id: sampleCycle2?.min_job_id,
        max_attempts: sampleCycle2?.max_attempts,
        min_delay_sec: sampleCycle2?.min_delay_sec,
        failed_delta: sampleCycle2?.failed_delta,
        archived_count: sampleCycle2?.archived_count,
        http_status_during_pause: sampleCycle2?.http_health_status,
      },
      resume: resumeRes,
    },
  };
  if (!evidence.queue_and_dr_pause.ok) {
    throw new Error(`Queue/DR >90s pause probe failed: ${JSON.stringify(evidence.queue_and_dr_pause)}`);
  }
  const schOut = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--scheduler-and-org"]);
  evidence.scheduler_and_org = JSON.parse(schOut);
  if (!evidence.scheduler_and_org.ok) {
    throw new Error(`Scheduler/org probe failed: ${schOut}`);
  }

  // 5. PHP-FPM Multi-Worker Scaling Benchmarks (1 baseline, 2, 4, and 8 if host RAM permits × 5/10/20/41 VUs)
  const baselineDriveTokens = session.accounts
    .filter((a) => a.group === "baseline" && Array.isArray(a.access_modules) && a.access_modules.includes("drive"))
    .map((a) => a.token);
  const vuTokens = baselineDriveTokens.slice(0, 41);

  const workerPlan = [1, 2, 4];
  const freeMemMb = Math.round(os.freemem() / (1024 * 1024));
  if (freeMemMb >= 2560) {
    workerPlan.push(8);
  } else {
    evidence.php_fpm_scaling_benchmarks.workers_8 = {
      skipped: true,
      reason: "insufficient_host_ram",
      host_free_mem_mb: freeMemMb,
    };
  }

  for (const workers of workerPlan) {
    execDocker([
      "compose", "--env-file", ENV_DOCKER_FILE, "-f", COMPOSE_FILE,
      "up", "-d", "--no-deps", "--force-recreate", "backend-prodlike",
    ], { PHP_FPM_WORKERS: String(workers) });
    await waitBackendHealthy();

    // Warmup 5 sequential requests before sampling PIDs and load tiers
    for (let w = 0; w < 5; w++) {
      await httpJson(`${BACKEND_URL}/api/health`);
    }

    const fpmProcCount = Number(execDocker(["exec", "bksda-prodlike-backend", "sh", "-c", "ps -o pid,comm | grep php-fpm | wc -l"]));
    const pidProbe = await sampleFpmWorkerPids(Math.max(12, workers * 3));
    if (pidProbe.manifest_hmac_key_present_in_runtime || pidProbe.cutoff_key_present_in_runtime) {
      throw new Error(`DR signing key leaked into backend-prodlike runtime on workers=${workers}`);
    }

    const tiers = {};
    for (const vu of [5, 10, 20, 41]) {
      tiers[`vu_${vu}`] = await runBenchmarkTier(vuTokens, session.balai_general_folder_id, vu);
      if (tiers[`vu_${vu}`].error_5xx > 0) {
        throw new Error(`Unexpected 5xx on workers=${workers} vu=${vu}: ${JSON.stringify(tiers[`vu_${vu}`])}`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    const postTierMetricsRaw = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--integrity-and-metrics"]);
    const postTierMetrics = JSON.parse(postTierMetricsRaw);
    const maxObservedOverlap = Math.max(...Object.values(tiers).map((t) => t.max_in_flight_overlap || 0));

    evidence.php_fpm_scaling_benchmarks[`workers_${workers}`] = {
      configured_workers: workers,
      is_primary_baseline: workers === 1,
      observed_php_fpm_processes: fpmProcCount,
      fpm_saturation_ratio: Number((Math.min(workers, maxObservedOverlap) / workers).toFixed(2)),
      worker_pid_probe: pidProbe,
      post_tier_metrics: postTierMetrics,
      tiers,
    };
    evidence.container_stats[`workers_${workers}`] = sampleContainerStats();
    await new Promise((r) => setTimeout(r, 1000));
  }

  // Restore PHP_FPM_WORKERS=4 for edge upload & ZIP stress
  execDocker([
    "compose", "--env-file", ENV_DOCKER_FILE, "-f", COMPOSE_FILE,
    "up", "-d", "--no-deps", "--force-recreate", "backend-prodlike",
  ], { PHP_FPM_WORKERS: "4" });
  await waitBackendHealthy();

  const uBalai = session.accounts.find((a) => a.code === "USR-BALAI-1");
  const balaiUnitId = session.balai_unit_id;
  const folderId = session.balai_general_folder_id;

  // 6. 10 MiB valid GeoJSON (201) + 10 MiB+1B GeoJSON (422) + 49 MiB streaming KML (201)
  const MAX_JSON = 10 * 1024 * 1024;
  const geoValidBuf = buildValidGeoJsonOfExactMax(MAX_JSON - 64, false);
  const geoValidRes = await uploadBufferSingle(uBalai.token, "stage7_10mib_valid.geojson", "application/geo+json", geoValidBuf, balaiUnitId, null, redactor);
  const geoOverBuf = buildValidGeoJsonOfExactMax(MAX_JSON, true);
  const geoOverRes = await uploadBufferSingle(uBalai.token, "stage7_over10mib.geojson", "application/geo+json", geoOverBuf, balaiUnitId, null, redactor);
  const kmlGen = buildStreamingKmlBuffer(49 * 1024 * 1024);
  const kmlRes = await uploadBufferSingle(uBalai.token, "stage7_49mib_stream.kml", "application/vnd.google-earth.kml+xml", kmlGen.buf, balaiUnitId, null, redactor);

  evidence.large_gis_and_multipart.geojson_valid = {
    bytes: geoValidBuf.length, status: geoValidRes.status, passed: geoValidRes.status === 201, ms: geoValidRes.total_ms,
  };
  evidence.large_gis_and_multipart.geojson_over_limit = {
    bytes: geoOverBuf.length, status: geoOverRes.status, passed: geoOverRes.status === 422, ms: geoOverRes.total_ms,
  };
  evidence.large_gis_and_multipart.kml_49mib = {
    bytes: kmlGen.buf.length, placemarks: kmlGen.placemarks, status: kmlRes.status, message: kmlRes.message || null, passed: kmlRes.status === 201, ms: kmlRes.total_ms,
  };

  if (!evidence.large_gis_and_multipart.geojson_valid.passed || !evidence.large_gis_and_multipart.geojson_over_limit.passed || !evidence.large_gis_and_multipart.kml_49mib.passed) {
    throw new Error(`GIS boundary check failed: ${JSON.stringify(evidence.large_gis_and_multipart)}`);
  }

  // 7. 500 MiB Presigned Multipart Upload & Download SHA-256 Verification
  const SIZE_500M = 500 * 1024 * 1024;
  const mpInit = await httpJson(`${BACKEND_URL}/api/drive/upload/init`, {
    method: "POST",
    headers: authHeaders(uBalai.token),
    body: JSON.stringify({
      name: "stage7_500mib_multipart.txt",
      size: SIZE_500M,
      mime: "text/plain",
      unit_id: balaiUnitId,
      is_multipart: true,
    }),
  });
  if (mpInit.status !== 200 || !mpInit.json?.is_multipart || !Array.isArray(mpInit.json.parts)) {
    throw new Error(`500 MiB multipart init failed: status=${mpInit.status}`);
  }

  const partSize = Number(mpInit.json.part_size);
  const upHash = crypto.createHash("sha256");
  const completedParts = [];
  const tMp0 = performance.now();
  const basePattern = Buffer.from("BKSDA-STAGE7-500MIB-MULTIPART-STREAM-BLOCK-0123456789ABCDEF\n", "utf8");

  for (const p of mpInit.json.parts) {
    redactor.add(p.url);
    const offset = (p.part_number - 1) * partSize;
    const len = Math.min(partSize, SIZE_500M - offset);
    const chunk = Buffer.allocUnsafe(len);
    for (let pos = 0; pos < len; pos += basePattern.length) {
      basePattern.copy(chunk, pos, 0, Math.min(basePattern.length, len - pos));
    }
    upHash.update(chunk);
    const putRes = await fetch(p.url, {
      method: "PUT",
      headers: { "Content-Length": String(len) },
      body: chunk,
    });
    if (!putRes.ok) {
      throw new Error(`Part ${p.part_number} PUT failed with HTTP ${putRes.status}`);
    }
    const etag = putRes.headers.get("etag");
    if (!etag) throw new Error(`Missing ETag for part ${p.part_number}`);
    completedParts.push({ PartNumber: p.part_number, ETag: etag });
  }
  const expectedSha = upHash.digest("hex");

  const mpComp = await httpJson(`${BACKEND_URL}/api/drive/upload/complete`, {
    method: "POST",
    headers: authHeaders(uBalai.token),
    body: JSON.stringify({ upload_id: mpInit.json.upload_id, parts: completedParts }),
  });
  if (mpComp.status !== 201) {
    throw new Error(`500 MiB multipart complete failed: ${mpComp.status} ${mpComp.text}`);
  }

  const mpFileId = mpComp.json.file.id;
  const dlUrlRes = await httpJson(`${BACKEND_URL}/api/drive/files/${mpFileId}/url?download=1`, {
    headers: { Authorization: `Bearer ${uBalai.token}`, Accept: "application/json" },
  });
  redactor.add(dlUrlRes.json?.url);
  const dlResp = await fetch(dlUrlRes.json.url);
  if (!dlResp.ok) throw new Error(`500 MiB download HTTP ${dlResp.status}`);
  const dlHash = crypto.createHash("sha256");
  let dlBytes = 0;
  for await (const chunk of dlResp.body) {
    dlBytes += chunk.length;
    dlHash.update(chunk);
  }
  const downloadedSha = dlHash.digest("hex");
  const mpElapsedMs = Number((performance.now() - tMp0).toFixed(2));

  evidence.large_gis_and_multipart.multipart_500mib = {
    bytes: SIZE_500M,
    parts_count: completedParts.length,
    complete_status: mpComp.status,
    downloaded_bytes: dlBytes,
    sha256_match: expectedSha === downloadedSha && expectedSha === mpComp.json.file.content_sha256,
    elapsed_ms: mpElapsedMs,
  };
  if (!evidence.large_gis_and_multipart.multipart_500mib.sha256_match) {
    throw new Error(`500 MiB SHA-256 mismatch!`);
  }

  // Delete 500 MiB file cleanly before ZIP test
  await httpJson(`${BACKEND_URL}/api/drive/file/${mpFileId}`, { method: "DELETE", headers: authHeaders(uBalai.token) });
  await httpJson(`${BACKEND_URL}/api/drive/file/${mpFileId}/force`, { method: "DELETE", headers: authHeaders(uBalai.token) });

  // 8. Repeated ZIP download inside 128M PHP-FPM container (seed 4 files in target folder, 5 sequential + 2 concurrent)
  const createdZipFileIds = [];
  for (let i = 0; i < 4; i++) {
    const fBuf = crypto.randomBytes(512 * 1024);
    const zipSrc = Buffer.concat([Buffer.from("%PDF-1.4\n"), fBuf]);
    const up = await uploadBufferSingle(uBalai.token, `zip_src_${i}.pdf`, "application/pdf", zipSrc, balaiUnitId, folderId, redactor);
    if (!up.ok) throw new Error(`ZIP seed file ${i} upload failed: ${up.status}`);
    createdZipFileIds.push(up.file.id);
  }

  const runSingleZip = async () => {
    const tokRes = await httpJson(`${BACKEND_URL}/api/drive/folders/${folderId}/zip-token`, {
      method: "POST",
      headers: authHeaders(uBalai.token),
    });
    if (tokRes.status !== 200 || !tokRes.json?.download_url) {
      return { ok: false, status: tokRes.status };
    }
    redactor.add(tokRes.json.download_url);
    const dl = await fetch(tokRes.json.download_url);
    const ab = await dl.arrayBuffer();
    const buf = Buffer.from(ab);
    return {
      ok: dl.status === 200 && buf.subarray(0, 4).toString("binary") === "PK\x03\x04",
      status: dl.status,
      bytes: buf.length,
    };
  };

  const seqZips = [];
  for (let i = 0; i < 5; i++) {
    seqZips.push(await runSingleZip());
  }
  const parZips = await Promise.all([runSingleZip(), runSingleZip()]);

  const fpmLogs = execDocker(["logs", "--tail", "200", "bksda-prodlike-backend"]);
  const hasOom = /Allowed memory size|Out of memory|SIGKILL/i.test(fpmLogs);
  evidence.zip_128m_stress = {
    sequential_5x: seqZips,
    parallel_2x: parZips,
    php_fpm_oom_detected: hasOom,
    passed: seqZips.every((z) => z.ok) && parZips.every((z) => z.ok) && !hasOom,
  };
  if (!evidence.zip_128m_stress.passed) {
    throw new Error(`ZIP 128M stress failed: ${JSON.stringify(evidence.zip_128m_stress)}`);
  }

  for (const id of createdZipFileIds) {
    await httpJson(`${BACKEND_URL}/api/drive/file/${id}`, { method: "DELETE", headers: authHeaders(uBalai.token) });
    await httpJson(`${BACKEND_URL}/api/drive/file/${id}/force`, { method: "DELETE", headers: authHeaders(uBalai.token) });
  }

  const finalMetricsRaw = execDocker(["exec", "-u", "www-data", "bksda-prodlike-backend", "php", "/var/www/tests/Support/DriveE2E/prodlike_probe.php", "--integrity-and-metrics"]);
  evidence.final_integrity_and_metrics = JSON.parse(finalMetricsRaw);
  evidence.finished_at = new Date().toISOString();

  fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
  const cleanJson = redactor.sanitize(evidence);
  fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(cleanJson, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ ok: true, evidence_path: EVIDENCE_PATH, summary: cleanJson.preflight }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
