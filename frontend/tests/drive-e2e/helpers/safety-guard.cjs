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

const FORBIDDEN_HOST_REGEX = /(bksdakaltim\.|supabase\.co|resend\.com|brevo\.com|:8000\b|:9002\b|:9000\b|:3000\b|:5435\b)/i;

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

function validateFrontendEnvConfig(frontendRoot) {
  const envFile = path.join(frontendRoot, ".env.e2e.local");
  const env = parseEnvFile(envFile);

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
  for (const [k, v] of Object.entries(env)) {
    if (FORBIDDEN_HOST_REGEX.test(v)) {
      throw new Error(`FAIL-CLOSED: ${k} mengarah ke host terlarang: ${v}`);
    }
  }
  return env;
}

async function verifyLiveServerIsolation({ backendUrl = "http://127.0.0.1:8001", frontendUrl = "http://127.0.0.1:3001" } = {}) {
  const idRes = await fetch(`${backendUrl}/__e2e_identity`);
  if (!idRes.ok) {
    throw new Error(`FAIL-CLOSED: ${backendUrl}/__e2e_identity mengembalikan HTTP ${idRes.status}`);
  }
  const beHeader = idRes.headers.get("x-bksda-e2e-service");
  if (beHeader !== "bksda-drive-e2e-v1") {
    throw new Error(`FAIL-CLOSED: Header X-Bksda-E2e-Service backend salah: ${beHeader}`);
  }
  const identity = await idRes.json();
  if (
    identity.guard_passed !== true ||
    identity.db_database !== "bksda_superapp_e2e" ||
    Number(identity.db_port) !== 5445 ||
    identity.drive_bucket !== "bksda-drive-e2e"
  ) {
    throw new Error(`FAIL-CLOSED: Payload /__e2e_identity tidak lolos validasi: ${JSON.stringify(identity)}`);
  }

  const proxyHealthRes = await fetch(`${frontendUrl}/api/health`);
  if (!proxyHealthRes.ok) {
    throw new Error(`FAIL-CLOSED: ${frontendUrl}/api/health mengembalikan HTTP ${proxyHealthRes.status}`);
  }
  const proxyHeader = proxyHealthRes.headers.get("x-bksda-e2e-service");
  if (proxyHeader !== "bksda-drive-e2e-v1") {
    throw new Error(`FAIL-CLOSED: Proxy /api/health tidak membawa X-Bksda-E2e-Service E2E: ${proxyHeader}`);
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
  if (
    !connectDirective.includes("http://127.0.0.1:8001") ||
    !connectDirective.includes("http://127.0.0.1:9012") ||
    /\*/.test(connectDirective) ||
    FORBIDDEN_HOST_REGEX.test(connectDirective)
  ) {
    throw new Error(`FAIL-CLOSED: CSP connect-src tidak terisolasi secara ketat: ${connectDirective}`);
  }

  const frameMatch = csp.match(/frame-src\s+([^;]+)/i);
  if (!frameMatch) {
    throw new Error(`FAIL-CLOSED: Directive frame-src CSP tidak ditemukan pada ${frontendUrl}/login`);
  }
  const frameDirective = frameMatch[1];
  if (
    !frameDirective.includes("http://127.0.0.1:9012") ||
    /\*/.test(frameDirective) ||
    FORBIDDEN_HOST_REGEX.test(frameDirective)
  ) {
    throw new Error(`FAIL-CLOSED: CSP frame-src tidak terisolasi secara ketat: ${frameDirective}`);
  }

  return {
    identity,
    proxyServiceHeader: proxyHeader,
    cspConnectSrc: connectDirective.trim(),
    cspFrameSrc: frameDirective.trim(),
  };
}

async function attachNetworkIsolationGuard(context) {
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
    if (!ALLOWED_BROWSER_HOSTS.has(parsed.host) || FORBIDDEN_HOST_REGEX.test(reqUrl)) {
      violations.push({ url: reqUrl, host: parsed.host, reason: "disallowed_origin" });
    }
  };
  context.on("request", onRequest);

  let activeRouteGuard = false;
  // Intercept & abort strictly FORBIDDEN origins only — do NOT intercept loopback 3001/8001/9012 via Fetch domain
  // so Chromium handles native CORS preflight, ETag exposure, and Content-Disposition streams without interference.
  try {
    await context.route((url) => {
      const href = url.href || "";
      if (href.startsWith("data:") || href.startsWith("blob:") || href.startsWith("about:")) {
        return false;
      }
      return !ALLOWED_BROWSER_HOSTS.has(url.host) || FORBIDDEN_HOST_REGEX.test(href);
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
    // Older host Firefox revision rejects bypassServiceWorker in Network.setRequestInterception;
    // passive context.on("request", onRequest) remains active and still enforces ALLOWED_BROWSER_HOSTS.
  }

  violations.activeRouteGuard = activeRouteGuard;
  return violations;
}

module.exports = {
  ALLOWED_BROWSER_HOSTS,
  parseEnvFile,
  validateFrontendEnvConfig,
  verifyLiveServerIsolation,
  attachNetworkIsolationGuard,
};
