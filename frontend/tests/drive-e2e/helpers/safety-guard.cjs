const fs = require("fs");
const path = require("path");

const ALLOWED_BROWSER_HOSTS = new Set([
  "127.0.0.1:3001",
  "localhost:3001",
  "127.0.0.1:8001",
  "localhost:8001",
  "127.0.0.1:9012",
  "localhost:9012",
]);

const ALLOWED_PRODLIKE_HOSTS = new Set([
  "127.0.0.1:3002",
  "localhost:3002",
  "127.0.0.1:8088",
  "localhost:8088",
  "127.0.0.1:8089",
  "localhost:8089",
  "127.0.0.1:9032",
  "localhost:9032",
]);

const FORBIDDEN_HOST_REGEX = /(bksdakaltim\.|supabase\.co|resend\.com|brevo\.com|:8000\b|:9002\b|:9000\b|:3000\b|:5435\b)/i;
const FORBIDDEN_PRODLIKE_HOST_REGEX = /(bksdakaltim\.|supabase\.co|resend\.com|brevo\.com|:8000\b|:8001\b|:8002\b|:8080\b|:8081\b|:9002\b|:9000\b|:9012\b|:9022\b|:3000\b|:3001\b|:5435\b|:5445\b|:5446\b)/i;

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`FAIL-CLOSED: File konfigurasi E2E tidak ditemukan: ${filePath}`);
  }
  const out = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const idx = line.indexOf("=");
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

function isForbiddenOriginForProfile(value, profile = "BROWSER_E2E") {
  const regex = profile === "PRODUCTION_LIKE_E2E" ? FORBIDDEN_PRODLIKE_HOST_REGEX : FORBIDDEN_HOST_REGEX;
  return regex.test(String(value || ""));
}

function validateFrontendEnvConfig(frontendRoot, options = {}) {
  const profile = options.profile || "BROWSER_E2E";
  const isProdlike = profile === "PRODUCTION_LIKE_E2E";
  const envFile = path.join(frontendRoot, options.envFileName || (isProdlike ? ".env.prodlike.e2e" : ".env.e2e.local"));
  const env = parseEnvFile(envFile);

  if (isProdlike) {
    if (env.BKSDA_PRODLIKE_E2E_BUILD !== "1") {
      throw new Error("FAIL-CLOSED: BKSDA_PRODLIKE_E2E_BUILD harus '1' untuk PRODUCTION_LIKE_E2E");
    }
    if (!["http://127.0.0.1:8088", "http://localhost:8088"].includes((env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/+$/, ""))) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_BACKEND_URL prodlike tidak valid: ${env.NEXT_PUBLIC_BACKEND_URL}`);
    }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):8088\/api\/?$/.test(env.NEXT_PUBLIC_API_URL || "")) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_API_URL prodlike tidak valid: ${env.NEXT_PUBLIC_API_URL}`);
    }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):9032(\/|$)/.test(env.NEXT_PUBLIC_STORAGE_URL || "")) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_STORAGE_URL prodlike tidak valid: ${env.NEXT_PUBLIC_STORAGE_URL}`);
    }
    if ((env.NEXT_PUBLIC_WS_URL || env.NEXT_PUBLIC_REVERB_HOST) && isForbiddenOriginForProfile(env.NEXT_PUBLIC_WS_URL || env.NEXT_PUBLIC_REVERB_HOST, profile)) {
      throw new Error("FAIL-CLOSED: Konfigurasi WebSocket prodlike mengarah ke host terlarang");
    }
  } else {
    if (env.NEXT_PUBLIC_E2E_MODE !== "true") {
      throw new Error("FAIL-CLOSED: NEXT_PUBLIC_E2E_MODE harus 'true' di .env.e2e.local");
    }
    if (env.NEXT_DIST_DIR !== ".next-e2e") {
      throw new Error("FAIL-CLOSED: NEXT_DIST_DIR harus '.next-e2e' di .env.e2e.local");
    }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):8001\/?$/.test(env.NEXT_PUBLIC_BACKEND_URL || "")) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_BACKEND_URL tidak valid: ${env.NEXT_PUBLIC_BACKEND_URL}`);
    }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):8001\/api\/?$/.test(env.NEXT_PUBLIC_API_URL || "")) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_API_URL tidak valid: ${env.NEXT_PUBLIC_API_URL}`);
    }
    if (!/^http:\/\/(127\.0\.0\.1|localhost):9012(\/|$)/.test(env.NEXT_PUBLIC_STORAGE_URL || "")) {
      throw new Error(`FAIL-CLOSED: NEXT_PUBLIC_STORAGE_URL tidak valid: ${env.NEXT_PUBLIC_STORAGE_URL}`);
    }
  }
  for (const [k, v] of Object.entries(env)) {
    if (isForbiddenOriginForProfile(v, profile)) {
      throw new Error(`FAIL-CLOSED: ${k} mengarah ke host terlarang (${profile}): ${v}`);
    }
  }
  return env;
}

async function verifyLiveServerIsolation(options = {}) {
  const profile = options.profile || "BROWSER_E2E";
  const isProdlike = profile === "PRODUCTION_LIKE_E2E";
  const backendUrl = options.backendUrl || (isProdlike ? "http://127.0.0.1:8088" : "http://127.0.0.1:8001");
  const frontendUrl = options.frontendUrl || (isProdlike ? "http://127.0.0.1:3002" : "http://127.0.0.1:3001");
  const expectedStorageOrigin = isProdlike ? "http://127.0.0.1:9032" : "http://127.0.0.1:9012";
  const expectedServiceHeader = isProdlike ? "bksda-drive-stage7-prodlike-v1" : "bksda-drive-e2e-v1";
  const expectedDb = isProdlike ? "bksda_superapp_prodlike" : "bksda_superapp_e2e";
  const expectedBucket = isProdlike ? "bksda-drive-prodlike" : "bksda-drive-e2e";

  const idRes = await fetch(`${backendUrl}/__e2e_identity`);
  if (!idRes.ok) {
    throw new Error(`FAIL-CLOSED: ${backendUrl}/__e2e_identity mengembalikan HTTP ${idRes.status}`);
  }
  const beHeader = idRes.headers.get("x-bksda-e2e-service");
  if (beHeader !== expectedServiceHeader) {
    throw new Error(`FAIL-CLOSED: Header X-Bksda-E2e-Service backend salah (${profile}): ${beHeader}`);
  }
  const identity = await idRes.json();
  const validPort = isProdlike ? [5432, 5447].includes(Number(identity.db_port)) : Number(identity.db_port) === 5445;
  if (
    identity.guard_passed !== true ||
    identity.db_database !== expectedDb ||
    !validPort ||
    identity.drive_bucket !== expectedBucket
  ) {
    throw new Error(`FAIL-CLOSED: Payload /__e2e_identity tidak lolos validasi (${profile}): ${JSON.stringify(identity)}`);
  }

  const proxyHealthRes = await fetch(`${frontendUrl}/api/health`);
  if (!proxyHealthRes.ok) {
    throw new Error(`FAIL-CLOSED: ${frontendUrl}/api/health mengembalikan HTTP ${proxyHealthRes.status}`);
  }
  const proxyHeader = proxyHealthRes.headers.get("x-bksda-e2e-service");
  if (proxyHeader !== expectedServiceHeader) {
    throw new Error(`FAIL-CLOSED: Proxy /api/health tidak membawa X-Bksda-E2e-Service (${profile}): ${proxyHeader}`);
  }

  const pageRes = await fetch(`${frontendUrl}/login`);
  if (!pageRes.ok) {
    throw new Error(`FAIL-CLOSED: ${frontendUrl}/login mengembalikan HTTP ${pageRes.status}`);
  }
  const csp = pageRes.headers.get("content-security-policy") || "";
  const connectMatch = csp.match(/connect-src\s+([^;]+)/i);
  if (!connectMatch) {
    throw new Error(`FAIL-CLOSED: Directive connect-src CSP tidak ditemukan pada ${frontendUrl}/login`);
  }
  const connectDirective = connectMatch[1];
  const expectedBeOrigin = isProdlike ? "http://127.0.0.1:8088" : "http://127.0.0.1:8001";
  if (
    !connectDirective.includes(expectedBeOrigin) ||
    !connectDirective.includes(expectedStorageOrigin) ||
    /\*/.test(connectDirective) ||
    isForbiddenOriginForProfile(connectDirective, profile)
  ) {
    throw new Error(`FAIL-CLOSED: CSP connect-src tidak terisolasi secara ketat (${profile}): ${connectDirective}`);
  }

  const frameMatch = csp.match(/frame-src\s+([^;]+)/i);
  if (!frameMatch) {
    throw new Error(`FAIL-CLOSED: Directive frame-src CSP tidak ditemukan pada ${frontendUrl}/login`);
  }
  const frameDirective = frameMatch[1];
  if (
    !frameDirective.includes(expectedStorageOrigin) ||
    /\*/.test(frameDirective) ||
    isForbiddenOriginForProfile(frameDirective, profile)
  ) {
    throw new Error(`FAIL-CLOSED: CSP frame-src tidak terisolasi secara ketat (${profile}): ${frameDirective}`);
  }

  return {
    profile,
    identity,
    proxyServiceHeader: proxyHeader,
    cspConnectSrc: connectDirective.trim(),
    cspFrameSrc: frameDirective.trim(),
  };
}

async function attachNetworkIsolationGuard(context, options = {}) {
  const profile = options.profile || "BROWSER_E2E";
  const allowedHosts = profile === "PRODUCTION_LIKE_E2E" ? ALLOWED_PRODLIKE_HOSTS : ALLOWED_BROWSER_HOSTS;
  const violations = [];
  const onRequest = (req) => {
    const reqUrl = req.url();
    if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:") || reqUrl.startsWith("about:")) {
      return;
    }
    let parsed;
    try {
      parsed = new URL(reqUrl);
    } catch {
      violations.push({ url: reqUrl, reason: "invalid_url" });
      return;
    }
    if (!allowedHosts.has(parsed.host) || isForbiddenOriginForProfile(reqUrl, profile)) {
      violations.push({ url: reqUrl, host: parsed.host, reason: "disallowed_origin" });
    }
  };
  context.on("request", onRequest);

  let activeRouteGuard = false;
  try {
    await context.route((url) => {
      const href = url.href || "";
      if (href.startsWith("data:") || href.startsWith("blob:") || href.startsWith("about:")) {
        return false;
      }
      return !allowedHosts.has(url.host) || isForbiddenOriginForProfile(href, profile);
    }, async (route) => {
      const reqUrl = route.request().url();
      let host = "";
      try {
        host = new URL(reqUrl).host;
      } catch {}
      violations.push({ url: reqUrl, host, reason: "aborted_disallowed_origin" });
      await route.abort("blockedbyclient");
    });
    activeRouteGuard = true;
  } catch (err) {
    if (!/Protocol error.*(bypassServiceWorker|setRequestInterception)/i.test(err?.message || String(err))) {
      throw err;
    }
  }

  violations.activeRouteGuard = activeRouteGuard;
  return violations;
}

module.exports = {
  ALLOWED_BROWSER_HOSTS,
  ALLOWED_PRODLIKE_HOSTS,
  parseEnvFile,
  validateFrontendEnvConfig,
  verifyLiveServerIsolation,
  attachNetworkIsolationGuard,
};
