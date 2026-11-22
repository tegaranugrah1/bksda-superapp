import fs from "node:fs";
import { NextResponse, type NextRequest } from "next/server";
import { chromium, type Browser } from "playwright-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_HTML_BYTES = 10 * 1024 * 1024; // 10 MB cap (includes inlined base64 Kop/TTD images)
const MAX_CONCURRENT_RENDERS = 3;
const PDF_RENDER_TIMEOUT_MS = 20_000;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i;
let activePdfRenders = 0;

const CHROMIUM_CANDIDATES = [
  process.env.CHROMIUM_EXECUTABLE_PATH,
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].filter((p): p is string => Boolean(p));

// ponytail: single Chromium process per Next server worker to avoid cold-start latency per click; recycle if disconnected.
let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (browserPromise) {
    try {
      const existing = await browserPromise;
      if (existing.isConnected()) return existing;
    } catch {
      browserPromise = null;
    }
  }

  const executablePath = CHROMIUM_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  browserPromise = chromium
    .launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    })
    .catch((err) => {
      browserPromise = null;
      throw err;
    });

  const browser = await browserPromise;
  browser.once("disconnected", () => {
    browserPromise = null;
  });
  return browser;
}

function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    return new URL(raw.trim()).origin.toLowerCase();
  } catch {
    return null;
  }
}

function isAllowedOrigin(request: NextRequest, originHeader: string): boolean {
  const normalized = normalizeOrigin(originHeader);
  if (!normalized) return false;

  const allowed = new Set<string>();
  const nextOrigin = normalizeOrigin(request.nextUrl.origin);
  if (nextOrigin) allowed.add(nextOrigin);

  const hostHeader = request.headers.get("host")?.trim();
  if (hostHeader && !/[\r\n\s/@\\]/.test(hostHeader)) {
    const rawProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const fallbackProto = request.nextUrl.protocol.replace(/:$/, "") || "http";
    for (const proto of rawProto === "http" || rawProto === "https" ? [rawProto, fallbackProto] : [fallbackProto]) {
      const hOrigin = normalizeOrigin(`${proto}://${hostHeader}`);
      if (hOrigin) allowed.add(hOrigin);
    }
  }

  for (const envOrigin of [process.env.NEXT_PUBLIC_APP_URL, process.env.FRONTEND_URL]) {
    const parsed = normalizeOrigin(envOrigin);
    if (parsed) allowed.add(parsed);
  }

  return allowed.has(normalized);
}

function getUserVerifyUrls(): string[] {
  const urls: string[] = [];
  if (process.env.INTERNAL_API_URL) {
    urls.push(`${process.env.INTERNAL_API_URL.replace(/\/$/, "")}/surat/templates`);
  }
  if (process.env.NODE_ENV === "production") {
    urls.push("http://nginx-backend/api/surat/templates");
  }
  const publicApi = process.env.NEXT_PUBLIC_API_URL;
  if (publicApi?.startsWith("http")) {
    urls.push(`${publicApi.replace(/\/$/, "")}/surat/templates`);
  }
  if (process.env.NODE_ENV !== "production") {
    urls.push("http://127.0.0.1:8000/api/surat/templates");
  }
  return Array.from(new Set(urls));
}

async function authorizeSuratRequest(request: NextRequest, validatedOrigin: string | null): Promise<{ ok: true } | { ok: false; status: number }> {
  const authHeader = request.headers.get("authorization");
  const cookieHeader = request.headers.get("cookie");
  const cookieToken = request.cookies.get("bksda_token")?.value;
  if (!authHeader && !cookieHeader && !cookieToken) {
    return { ok: false, status: 401 };
  }

  const origin = validatedOrigin || request.nextUrl.origin;
  const referer = `${origin}/`;

  // Forward Origin & Referer so Laravel Sanctum EnsureFrontendRequestsAreStateful accepts session cookies (laravel_session).
  const headers: Record<string, string> = {
    Accept: "application/json",
    Origin: origin,
    Referer: referer,
  };
  if (authHeader) {
    headers.Authorization = authHeader;
  } else if (cookieToken) {
    headers.Authorization = `Bearer ${cookieToken}`;
  }
  if (cookieHeader) headers.Cookie = cookieHeader;

  for (const url of getUserVerifyUrls()) {
    try {
      const res = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 423) {
        return { ok: false, status: res.status };
      }
      if (!res.ok) continue;

      return { ok: true };
    } catch {
      // Try next candidate backend URL on network error
    }
  }

  return { ok: false, status: 401 };
}

function stripTagBlocksLinear(html: string, tag: string): string {
  const lower = html.toLowerCase();
  const openToken = `<${tag}`;
  const closeToken = `</${tag}>`;
  let out = "";
  let cursor = 0;

  while (cursor < html.length) {
    const start = lower.indexOf(openToken, cursor);
    if (start === -1) {
      out += html.slice(cursor);
      break;
    }
    const nextChar = lower[start + openToken.length];
    if (nextChar && !/[\s/>]/.test(nextChar)) {
      out += html.slice(cursor, start + openToken.length);
      cursor = start + openToken.length;
      continue;
    }
    out += html.slice(cursor, start);
    const close = lower.indexOf(closeToken, start + openToken.length);
    if (close === -1) {
      // Unclosed dangerous tag: stop before it instead of backtracking.
      break;
    }
    cursor = close + closeToken.length;
  }

  return out;
}

function sanitizeHtmlForPdf(rawHtml: string): string {
  let cleaned = rawHtml;
  for (const tag of ["script", "iframe", "object", "embed", "form"]) {
    cleaned = stripTagBlocksLinear(cleaned, tag);
  }
  return cleaned
    .replace(/<\/?(?:script|iframe|object|embed|base|link|form)\b/gi, "<span data-blocked-tag")
    .replace(/<meta\b/gi, "<span data-blocked-meta")
    .replace(/([\s/])on([a-z]+\s*=)/gi, "$1data-blocked-on$2")
    .replace(/javascript\s*:/gi, "blocked:");
}

function sanitizePdfFilename(rawName: unknown): string {
  const base = typeof rawName === "string" ? rawName.trim() : "";
  const clean = base.replace(/[^a-zA-Z0-9_.-]/g, "_").replace(/\.+$/g, "");
  const stem = clean.toLowerCase().endsWith(".pdf") ? clean : `${clean || "Surat_Dinas"}.pdf`;
  return stem.slice(0, 120);
}

export async function POST(request: NextRequest) {
  const originHeader = request.headers.get("origin");
  if (originHeader && !isAllowedOrigin(request, originHeader)) {
    return NextResponse.json({ message: "Cross-origin request rejected." }, { status: 403 });
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json({ message: "Content-Type harus application/json." }, { status: 415 });
  }

  const auth = await authorizeSuratRequest(request, normalizeOrigin(originHeader));
  if (!auth.ok) {
    return NextResponse.json({ message: "Unauthorized" }, { status: auth.status });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_HTML_BYTES * 2) {
    return NextResponse.json({ message: "Payload HTML terlalu besar." }, { status: 413 });
  }

  let body: { html?: unknown; filename?: unknown };
  try {
    const rawBody = await request.text();
    if (!rawBody || Buffer.byteLength(rawBody, "utf8") > MAX_HTML_BYTES) {
      return NextResponse.json({ message: "Payload HTML tidak valid atau terlalu besar." }, { status: 400 });
    }
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ message: "Body JSON tidak valid." }, { status: 400 });
  }

  if (typeof body.html !== "string" || body.html.trim().length === 0) {
    return NextResponse.json({ message: "Konten HTML wajib diisi." }, { status: 400 });
  }

  if (activePdfRenders >= MAX_CONCURRENT_RENDERS) {
    return NextResponse.json({ message: "Server PDF sedang sibuk. Silakan coba beberapa saat lagi." }, { status: 429 });
  }

  const safeHtml = sanitizeHtmlForPdf(body.html);
  const safeFilename = sanitizePdfFilename(body.filename);

  activePdfRenders++;
  let context: Awaited<ReturnType<Browser["newContext"]>> | null = null;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    // Block all non-inline network fetches & active data/blob URIs inside headless Chromium
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === "about:blank" || SAFE_DATA_IMAGE_RE.test(url)) {
        return route.continue();
      }
      return route.abort();
    });

    await page.setContent(safeHtml, { waitUntil: "load", timeout: 15000 });
    await page.emulateMedia({ media: "print" });

    let pdfTimer: ReturnType<typeof setTimeout> | undefined;
    const pdfBuffer = await Promise.race([
      page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
      }),
      new Promise<never>((_, reject) => {
        pdfTimer = setTimeout(() => reject(new Error("PDF render timeout")), PDF_RENDER_TIMEOUT_MS);
      }),
    ]).finally(() => {
      if (pdfTimer) clearTimeout(pdfTimer);
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[export-pdf] Failed to render PDF:", err);
    return NextResponse.json({ message: "Gagal merender PDF vektor di server." }, { status: 500 });
  } finally {
    activePdfRenders = Math.max(0, activePdfRenders - 1);
    if (context) {
      await context.close().catch(() => {});
    }
  }
}
