const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");

const NEXT_CONFIG_PATH = path.resolve(__dirname, "../../next.config.ts");
const RAW_TS = fs.readFileSync(NEXT_CONFIG_PATH, "utf8");
const COMPILED_JS = ts.transpileModule(RAW_TS, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;

function evalNextConfig(envOverrides) {
  const env = { ...envOverrides };
  const moduleObj = { exports: {} };
  const proc = {
    env,
    cwd: () => path.dirname(NEXT_CONFIG_PATH),
  };
  const customRequire = (id) => {
    if (id === "path") return path;
    if (id === "next") return {};
    throw new Error(`Unexpected import in next.config.ts: ${id}`);
  };
  vm.runInNewContext(
    COMPILED_JS,
    {
      module: moduleObj,
      exports: moduleObj.exports,
      require: customRequire,
      process: proc,
      URL,
      __dirname: path.dirname(NEXT_CONFIG_PATH),
      __filename: NEXT_CONFIG_PATH,
    },
    { timeout: 2000 }
  );
  return moduleObj.exports.default || moduleObj.exports;
}

const VALID_PRODLIKE_ENV = {
  NODE_ENV: "production",
  BKSDA_PRODLIKE_E2E_BUILD: "1",
  NEXT_DIST_DIR: ".next-prodlike",
  NEXT_PUBLIC_BACKEND_URL: "http://127.0.0.1:8088",
  NEXT_PUBLIC_API_URL: "http://127.0.0.1:8088/api",
  NEXT_PUBLIC_STORAGE_URL: "http://127.0.0.1:9032/bksda-drive-prodlike",
  NEXT_PUBLIC_STORAGE_ORIGIN: "http://127.0.0.1:9032",
  NEXT_PUBLIC_WS_URL: "ws://127.0.0.1:8088",
  NEXT_PUBLIC_REVERB_HOST: "127.0.0.1",
  NEXT_PUBLIC_REVERB_PORT: "8089",
  NEXT_BACKEND_INTERNAL_URL: "http://nginx-backend-prodlike:80",
};

const NEGATIVE_CASES = [
  {
    name: "NEG-1: Reject NEXT_PUBLIC_E2E_MODE=true during NODE_ENV=production",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_E2E_MODE: "true" },
    expectMatch: /NEXT_PUBLIC_E2E_MODE=true terlarang/i,
  },
  {
    name: "NEG-2: Reject production backend domain inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_BACKEND_URL: "https://api.bksdakaltim.web.id" },
    expectMatch: /origin\/wildcard terlarang/i,
  },
  {
    name: "NEG-3: Reject production storage domain inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_STORAGE_URL: "https://storage.bksdakaltim.web.id/bksda" },
    expectMatch: /origin\/wildcard terlarang/i,
  },
  {
    name: "NEG-4: Reject dev RustFS :9002 inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_STORAGE_URL: "http://127.0.0.1:9002/bksda" },
    expectMatch: /origin\/wildcard terlarang/i,
  },
  {
    name: "NEG-5: Reject standard E2E RustFS :9012 inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_STORAGE_ORIGIN: "http://127.0.0.1:9012" },
    expectMatch: /origin\/wildcard terlarang/i,
  },
  {
    name: "NEG-6: Reject occupied host port :8080 or dev backend :8000/:8001 inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_BACKEND_URL: "http://127.0.0.1:8080" },
    expectMatch: /origin\/wildcard terlarang/i,
  },
  {
    name: "NEG-7: Reject .next-e2e distDir inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_DIST_DIR: ".next-e2e" },
    expectMatch: /NEXT_DIST_DIR tidak boleh \.next-e2e/i,
  },
  {
    name: "NEG-8: Reject local prodlike/e2e origins in standard NODE_ENV=production without BKSDA_PRODLIKE_E2E_BUILD=1",
    env: {
      NODE_ENV: "production",
      NEXT_PUBLIC_BACKEND_URL: "http://127.0.0.1:8088",
      NEXT_PUBLIC_STORAGE_URL: "http://127.0.0.1:9032/bksda-drive-prodlike",
    },
    expectMatch: /tanpa BKSDA_PRODLIKE_E2E_BUILD=1/i,
  },
  {
    name: "NEG-9: Reject wildcard or non-loopback host inside prodlike build",
    env: { ...VALID_PRODLIKE_ENV, NEXT_PUBLIC_BACKEND_URL: "https://attacker.example:8088" },
    expectMatch: /wajib memakai loopback/i,
  },
  {
    name: "NEG-10: Reject wildcard in standard production build env",
    env: {
      NODE_ENV: "production",
      NEXT_PUBLIC_BACKEND_URL: "https://*.bksdakaltim.web.id",
    },
    expectMatch: /FAIL-CLOSED \[PRODUCTION\]/i,
  },
];

(async () => {
  for (const testCase of NEGATIVE_CASES) {
    assert.throws(
      () => evalNextConfig(testCase.env),
      testCase.expectMatch,
      `Expected fail-closed throw for ${testCase.name}`
    );
    console.log(`PASS ${testCase.name}`);
  }

  const prodlikeCfg = evalNextConfig(VALID_PRODLIKE_ENV);
  assert.strictEqual(prodlikeCfg.distDir, ".next-prodlike");
  const prodlikeHeaders = await prodlikeCfg.headers();
  const cspHeader = prodlikeHeaders[0].headers.find((h) => h.key.toLowerCase() === "content-security-policy");
  assert(cspHeader && cspHeader.value, "Prodlike CSP header must exist");
  assert(cspHeader.value.includes("http://127.0.0.1:8088"), "connect-src must include prodlike backend 8088");
  assert(cspHeader.value.includes("http://127.0.0.1:9032"), "CSP must include prodlike storage 9032");
  assert(cspHeader.value.includes("ws://127.0.0.1:8089"), "connect-src must allow prodlike Reverb WS 8089");
  assert(!/bksdakaltim\.|:9002\b|:9012\b|:8080\b|:8081\b/.test(cspHeader.value), `CSP leaked non-prodlike origin: ${cspHeader.value}`);
  console.log("PASS POS-1: Valid BKSDA_PRODLIKE_E2E_BUILD=1 isolates CSP & distDir cleanly");

  const realProdCfg = evalNextConfig({
    NODE_ENV: "production",
    NEXT_PUBLIC_BACKEND_URL: "https://api.bksdakaltim.web.id",
    NEXT_PUBLIC_API_URL: "https://api.bksdakaltim.web.id/api",
    NEXT_PUBLIC_STORAGE_URL: "https://storage.bksdakaltim.web.id",
    NEXT_PUBLIC_STORAGE_ORIGIN: "https://storage.bksdakaltim.web.id",
  });
  assert.strictEqual(realProdCfg.distDir, ".next");
  const realProdHeaders = await realProdCfg.headers();
  const realCsp = realProdHeaders[0].headers.find((h) => h.key.toLowerCase() === "content-security-policy");
  assert(realCsp.value.includes("https://bksdakaltim.web.id"));
  assert(realCsp.value.includes("https://storage.bksdakaltim.web.id"));
  assert(!/:8088\b|:9032\b/.test(realCsp.value), "Standard production must never emit prodlike ports");
  console.log("PASS POS-2: Standard NODE_ENV=production remains strictly locked to bksdakaltim.web.id");

  const stagingPrivateCfg = evalNextConfig({
    NODE_ENV: "production",
    NEXT_PUBLIC_BACKEND_URL: "https://api.staging-rc.example.test",
    NEXT_PUBLIC_API_URL: "https://api.staging-rc.example.test/api",
    NEXT_PUBLIC_STORAGE_URL: "https://storage.staging-rc.example.test/bksda",
    NEXT_PUBLIC_STORAGE_ORIGIN: "https://storage.staging-rc.example.test",
    NEXT_PUBLIC_REVERB_HOST: "ws.staging-rc.example.test",
    NEXT_PUBLIC_REVERB_PORT: "443",
  });
  const stagingPrivateHeaders = await stagingPrivateCfg.headers();
  const stagingPrivateCsp = stagingPrivateHeaders[0].headers.find((h) => h.key.toLowerCase() === "content-security-policy");
  assert(stagingPrivateCsp && stagingPrivateCsp.value, "Staging private CSP header must exist");
  assert(stagingPrivateCsp.value.includes("https://api.staging-rc.example.test"), "connect-src must include staging API");
  assert(stagingPrivateCsp.value.includes("wss://api.staging-rc.example.test"), "connect-src must include staging API WS");
  assert(stagingPrivateCsp.value.includes("https://storage.staging-rc.example.test"), "CSP must include staging storage");
  assert(stagingPrivateCsp.value.includes("wss://ws.staging-rc.example.test"), "connect-src must include staging Reverb host");
  assert(!/bksdakaltim\.web\.id|staging\.bksda-internal\.local/.test(stagingPrivateCsp.value), `Staging CSP leaked unexpected domain: ${stagingPrivateCsp.value}`);
  console.log("PASS POS-3: Custom private staging env derives dynamic connect-src/frame-src without hardcoded domains");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
