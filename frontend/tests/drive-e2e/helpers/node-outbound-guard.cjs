"use strict";

const net = require("net");
const http = require("http");
const https = require("https");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "::ffff:127.0.0.1", "0.0.0.0"]);
const FORBIDDEN_PORTS = new Set([3000, 8000, 5432, 5434, 5435, 9000, 9002, 9003, 5050, 6379, 6380, 33062]);
const FORBIDDEN_HOST_RE = /(bksdakaltim\.|supabase\.co|resend\.com|brevo\.com)/i;

function assertAllowed(source, host, port, rawTarget = "") {
  const h = String(host || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  const target = String(rawTarget || `${h}:${port ?? ""}`);
  if (FORBIDDEN_HOST_RE.test(h) || FORBIDDEN_HOST_RE.test(target)) {
    throw new Error(`FAIL-CLOSED NODE OUTBOUND BLOCKED (${source}): forbidden domain in ${target}`);
  }
  if (!h || !LOOPBACK_HOSTS.has(h)) {
    throw new Error(`FAIL-CLOSED NODE OUTBOUND BLOCKED (${source}): non-loopback host ${target}`);
  }
  const p = port === undefined || port === null || port === "" ? null : Number(port);
  if (p !== null && FORBIDDEN_PORTS.has(p)) {
    throw new Error(`FAIL-CLOSED NODE OUTBOUND BLOCKED (${source}): forbidden dev/prod port ${target}`);
  }
}

function inspectUrl(source, input) {
  const raw = input instanceof URL ? input.href : String(input || "");
  if (raw.startsWith("data:") || raw.startsWith("blob:") || raw.startsWith("about:")) return;
  const u = input instanceof URL ? input : new URL(raw);
  const p = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
  assertAllowed(source, u.hostname, p, u.href);
}

const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === "string" && (first.startsWith("\\\\.\\pipe\\") || first.startsWith("/"))) {
    return origConnect.apply(this, args);
  }
  if (first && typeof first === "object") {
    if (first.path) return origConnect.apply(this, args);
    assertAllowed("net.connect", first.host || first.hostname || "localhost", first.port);
  } else if (typeof first === "number" || /^\d+$/.test(String(first || ""))) {
    const host = typeof args[1] === "string" ? args[1] : "localhost";
    assertAllowed("net.connect", host, Number(first));
  }
  return origConnect.apply(this, args);
};

function guardHttpCall(source, origFn, isHttps = false) {
  return function guardedHttp(input, options, cb) {
    if (typeof input === "string" || input instanceof URL) {
      inspectUrl(source, input);
    } else if (input && typeof input === "object") {
      const host = input.hostname || input.host || "localhost";
      const port = input.port || (isHttps ? 443 : 80);
      assertAllowed(source, String(host).replace(/:\d+$/, ""), port);
    }
    return origFn.call(this, input, options, cb);
  };
}

http.request = guardHttpCall("http.request", http.request, false);
http.get = guardHttpCall("http.get", http.get, false);
https.request = guardHttpCall("https.request", https.request, true);
https.get = guardHttpCall("https.get", https.get, true);

if (typeof globalThis.fetch === "function") {
  const origFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = function guardedFetch(input, init) {
    inspectUrl("fetch", typeof input === "object" && input && "url" in input ? input.url : input);
    return origFetch(input, init);
  };
}

module.exports = { assertAllowed, LOOPBACK_HOSTS, FORBIDDEN_PORTS };
