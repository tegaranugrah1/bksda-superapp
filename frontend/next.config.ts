import type { NextConfig } from "next";
import path from "path";

const isDev = process.env.NODE_ENV !== "production";
const isExplicitE2e =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_E2E_MODE === "true";
const isProdlikeE2eBuild =
    process.env.NODE_ENV === "production" &&
    process.env.BKSDA_PRODLIKE_E2E_BUILD === "1";

const devConnectSources = isDev
    ? "http://localhost:8000 http://127.0.0.1:8000 http://localhost:9000 http://localhost:9002 http://192.168.100.183:8000 http://192.168.100.183:9000 http://192.168.100.183:9002 http://192.168.100.176:8000 ws://localhost:8080 ws://127.0.0.1:8080 ws://192.168.100.183:8080 ws://192.168.100.183:3000 ws://192.168.100.183:8081"
    : "";

function extractStrictOrigin(
    rawUrl: string | undefined,
    allowedProtocols: string[]
): string | null {
    const trimmed = (rawUrl || "").trim();
    if (!trimmed || trimmed.includes("*")) {
        return null;
    }
    try {
        const parsed = new URL(trimmed);
        if (!allowedProtocols.includes(parsed.protocol)) {
            return null;
        }
        return parsed.origin;
    } catch {
        return null;
    }
}

const e2eConnectList = isExplicitE2e
    ? (process.env.NEXT_E2E_CONNECT_SOURCES || "")
          .split(/\s+/)
          .filter((origin) =>
              /^http:\/\/(localhost|127\.0\.0\.1):(8001|9012|9022)$/.test(
                  origin
              )
          )
    : [];

const e2eConnectSources = e2eConnectList.join(" ");

if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_E2E_MODE === "true") {
    throw new Error("FAIL-CLOSED: NEXT_PUBLIC_E2E_MODE=true terlarang pada NODE_ENV=production.");
}

const forbiddenProdlikeRegex = /(bksdakaltim\.|supabase\.co|resend\.com|brevo\.com|:8000\b|:8001\b|:8002\b|:8080\b|:8081\b|:9000\b|:9002\b|:9012\b|:9022\b|:3000\b|:3001\b|:5435\b|:5445\b|:5446\b)/i;

if (isProdlikeE2eBuild) {
    if (process.env.NEXT_DIST_DIR === ".next-e2e") {
        throw new Error("FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: NEXT_DIST_DIR tidak boleh .next-e2e pada build prodlike.");
    }
    for (const [k, rawVal] of [
        ["NEXT_PUBLIC_BACKEND_URL", process.env.NEXT_PUBLIC_BACKEND_URL || ""],
        ["NEXT_PUBLIC_API_URL", process.env.NEXT_PUBLIC_API_URL || ""],
        ["NEXT_PUBLIC_STORAGE_URL", process.env.NEXT_PUBLIC_STORAGE_URL || ""],
        ["NEXT_PUBLIC_STORAGE_ORIGIN", process.env.NEXT_PUBLIC_STORAGE_ORIGIN || ""],
        ["NEXT_PUBLIC_WS_URL", process.env.NEXT_PUBLIC_WS_URL || ""],
        ["NEXT_PUBLIC_REVERB_HOST", process.env.NEXT_PUBLIC_REVERB_HOST || ""],
        ["NEXT_E2E_CONNECT_SOURCES", process.env.NEXT_E2E_CONNECT_SOURCES || ""],
    ]) {
        const val = rawVal.trim();
        if (!val) continue;
        if (val.includes("*") || forbiddenProdlikeRegex.test(val)) {
            throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: ${k} memuat origin/wildcard terlarang: ${val}`);
        }
        const tokens = val.split(/\s+/).filter(Boolean);
        for (const token of tokens) {
            if (/^(https?|wss?):\/\//i.test(token)) {
                const parsed = new URL(token);
                if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) {
                    throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: ${k} wajib memakai loopback 127.0.0.1/localhost: ${token}`);
                }
                if (!["8088", "8089", "9032", "3002"].includes(parsed.port)) {
                    throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: ${k} memakai port di luar profil prodlike: ${token}`);
                }
            } else if (!["127.0.0.1", "localhost"].includes(token)) {
                throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: Host ${k} tidak valid untuk prodlike: ${token}`);
            }
        }
    }
    if (process.env.NEXT_PUBLIC_REVERB_PORT && !["8088", "8089"].includes(process.env.NEXT_PUBLIC_REVERB_PORT.trim())) {
        throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: NEXT_PUBLIC_REVERB_PORT tidak valid: ${process.env.NEXT_PUBLIC_REVERB_PORT}`);
    }
    if (process.env.NEXT_BACKEND_INTERNAL_URL) {
        const internal = new URL(process.env.NEXT_BACKEND_INTERNAL_URL.trim());
        const internalAllowed =
            (["127.0.0.1", "localhost"].includes(internal.hostname) && internal.port === "8088") ||
            internal.hostname === "nginx-backend-prodlike";
        if (!internalAllowed || forbiddenProdlikeRegex.test(process.env.NEXT_BACKEND_INTERNAL_URL)) {
            throw new Error(`FAIL-CLOSED [BKSDA_PRODLIKE_E2E_BUILD]: NEXT_BACKEND_INTERNAL_URL tidak terisolasi: ${process.env.NEXT_BACKEND_INTERNAL_URL}`);
        }
    }
} else if (process.env.NODE_ENV === "production") {
    if (process.env.NEXT_DIST_DIR === ".next-e2e") {
        throw new Error("FAIL-CLOSED: NEXT_DIST_DIR=.next-e2e terlarang pada production build standar.");
    }
    const localOrE2ePattern = /(127\.0\.0\.1|localhost|:8088\b|:8089\b|:9032\b|:8001\b|:9012\b|:3001\b|:3002\b|:9002\b|:8000\b|:3000\b)/i;
    for (const [k, rawVal] of [
        ["NEXT_PUBLIC_BACKEND_URL", process.env.NEXT_PUBLIC_BACKEND_URL || ""],
        ["NEXT_PUBLIC_API_URL", process.env.NEXT_PUBLIC_API_URL || ""],
        ["NEXT_PUBLIC_STORAGE_URL", process.env.NEXT_PUBLIC_STORAGE_URL || ""],
        ["NEXT_PUBLIC_STORAGE_ORIGIN", process.env.NEXT_PUBLIC_STORAGE_ORIGIN || ""],
        ["NEXT_PUBLIC_WS_URL", process.env.NEXT_PUBLIC_WS_URL || ""],
        ["NEXT_PUBLIC_REVERB_HOST", process.env.NEXT_PUBLIC_REVERB_HOST || ""],
    ]) {
        const val = rawVal.trim();
        if (val && (val.includes("*") || localOrE2ePattern.test(val))) {
            throw new Error(`FAIL-CLOSED [PRODUCTION]: ${k} memuat wildcard atau mengarah ke origin lokal/E2E tanpa BKSDA_PRODLIKE_E2E_BUILD=1: ${val}`);
        }
    }
}

function buildProdConnectSources(): string {
    const origins = new Set<string>();

    for (const raw of [
        process.env.NEXT_PUBLIC_BACKEND_URL,
        process.env.NEXT_PUBLIC_API_URL,
        process.env.NEXT_PUBLIC_STORAGE_ORIGIN,
        process.env.NEXT_PUBLIC_STORAGE_URL,
    ]) {
        const origin = extractStrictOrigin(raw, ["https:"]);
        if (origin) {
            origins.add(origin);
        }
    }

    for (const raw of [
        process.env.NEXT_PUBLIC_BACKEND_URL,
        process.env.NEXT_PUBLIC_API_URL,
    ]) {
        const origin = extractStrictOrigin(raw, ["https:"]);
        if (origin) {
            origins.add(`wss://${new URL(origin).host}`);
        }
    }

    const explicitWsOrigin = extractStrictOrigin(process.env.NEXT_PUBLIC_WS_URL, ["wss:"]);
    if (explicitWsOrigin) {
        origins.add(explicitWsOrigin);
    }

    const rawReverbHost = (process.env.NEXT_PUBLIC_REVERB_HOST || "").trim();
    if (rawReverbHost && !rawReverbHost.includes("*")) {
        const reverbOrigin = extractStrictOrigin(
            /^[a-z]+:\/\//i.test(rawReverbHost) ? rawReverbHost : `https://${rawReverbHost}`,
            ["https:", "wss:"]
        );
        if (reverbOrigin) {
            const parsed = new URL(reverbOrigin);
            const rawPort = (process.env.NEXT_PUBLIC_REVERB_PORT || "").trim();
            const hasExplicitPort = parsed.port !== "";
            const portSuffix =
                !hasExplicitPort && /^\d+$/.test(rawPort) && rawPort !== "443" && rawPort !== "80"
                    ? `:${rawPort}`
                    : "";
            const hostPort = `${parsed.hostname}${portSuffix}`;
            origins.add(`https://${hostPort}`);
            origins.add(`wss://${hostPort}`);
        }
    }

    if (
        Array.from(origins).some((origin) => new URL(origin).hostname.endsWith("bksdakaltim.web.id"))
    ) {
        origins.add("https://bksdakaltim.web.id");
    }

    if (origins.size === 0) {
        return "https://bksdakaltim.web.id https://api.bksdakaltim.web.id wss://api.bksdakaltim.web.id https://storage.bksdakaltim.web.id";
    }

    return Array.from(origins).join(" ");
}

const prodConnectSources = buildProdConnectSources();

const prodlikeConnectSources =
    "http://127.0.0.1:8088 http://localhost:8088 ws://127.0.0.1:8088 ws://localhost:8088 ws://127.0.0.1:8089 ws://localhost:8089 http://127.0.0.1:9032 http://localhost:9032";

const connectSrcDirective = (
    isProdlikeE2eBuild
        ? `connect-src 'self' ${prodlikeConnectSources}`
        : isExplicitE2e
          ? `connect-src 'self' ${e2eConnectSources}`
          : `connect-src 'self' ${devConnectSources} ${prodConnectSources}`
)
    .replace(/\s+/g, " ")
    .trim();

const prodlikeStorageFrameOrigins = Array.from(
    new Set(
        [
            extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_ORIGIN, ["http:"]),
            extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_URL, ["http:"]),
            "http://127.0.0.1:9032",
            "http://localhost:9032",
        ].filter(
            (origin): origin is string =>
                origin !== null && /^http:\/\/(localhost|127\.0\.0\.1):9032$/.test(origin)
        )
    )
);

const e2eStorageFrameOrigins = Array.from(
    new Set(
        [
            extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_URL, ["http:"]),
            ...e2eConnectList,
        ].filter(
            (origin): origin is string =>
                origin !== null &&
                /^http:\/\/(localhost|127\.0\.0\.1):9012$/.test(origin)
        )
    )
);

const devStorageFrameOrigins = isDev && !isExplicitE2e
    ? Array.from(
          new Set(
              [
                  extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_URL, [
                      "http:",
                      "https:",
                  ]) || "http://localhost:9002",
              ].filter(Boolean)
          )
      )
    : [];

const configuredProdStorageOrigins = Array.from(
    new Set(
        [
            extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_ORIGIN, [
                "https:",
            ]),
            extractStrictOrigin(process.env.NEXT_PUBLIC_STORAGE_URL, [
                "https:",
            ]),
        ].filter((origin): origin is string => origin !== null)
    )
);

const verifiedProdFallbackStorageOrigins = [
    "https://storage.bksdakaltim.web.id",
];

const storageFrameOrigins = isProdlikeE2eBuild
    ? prodlikeStorageFrameOrigins
    : isExplicitE2e
      ? e2eStorageFrameOrigins
      : isDev
        ? devStorageFrameOrigins
        : configuredProdStorageOrigins.length > 0
          ? configuredProdStorageOrigins
          : verifiedProdFallbackStorageOrigins;

const frameSrcDirective = [
    "frame-src 'self' blob: data: https://www.youtube.com https://www.youtube-nocookie.com",
    ...storageFrameOrigins,
]
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: http: https:",
    "font-src 'self' data: https:",
    connectSrcDirective,
    frameSrcDirective,
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
].join("; ");

const nextConfig: NextConfig = {
    poweredByHeader: false,
    distDir:
        isExplicitE2e && process.env.NEXT_DIST_DIR === ".next-e2e"
            ? ".next-e2e"
            : isProdlikeE2eBuild && process.env.NEXT_DIST_DIR
              ? process.env.NEXT_DIST_DIR
              : ".next",

    allowedDevOrigins: ["192.168.100.183", "192.168.100.176", "127.0.0.1", "localhost"],

    output: "standalone",

    compiler: {
        removeConsole: process.env.NODE_ENV === "production",
    },

    serverExternalPackages: ["playwright-core"],
    // The PDF route loads browser metadata and server assets at runtime.
    outputFileTracingIncludes: {
        "/surat/export-pdf": ["./node_modules/playwright-core/**/*"],
    },

    experimental: {
        optimizePackageImports: ["lucide-react", "recharts"],
    },

    webpack: (config, { dev }) => {
        if (dev) {
            config.watchOptions = {
                poll: 1000,
                aggregateTimeout: 300,
                ignored: ['**/node_modules', '**/.git', '**/.next', '**/backend/**'],
            };
        }
        return config;
    },

    turbopack: {
        root: path.resolve(__dirname),
    },

    async redirects() {
        return [
            {
                source: "/",
                destination: "https://bksdakaltim.ksdae.kehutanan.go.id/",
                permanent: false,
            },
            {
                source: "/kepegawaian/settings/st-templates",
                destination: "/kepegawaian/settings",
                permanent: true,
            },
        ];
    },

    async rewrites() {
        const backendUrl =
            process.env.NEXT_BACKEND_INTERNAL_URL ||
            process.env.NEXT_PUBLIC_BACKEND_URL ||
            (process.env.NEXT_PUBLIC_API_URL ? process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/?$/, "") : null) ||
            (process.env.NODE_ENV === "development" ? "http://localhost:8000" : "https://api.bksdakaltim.web.id");

        return [
            {
                source: "/api/:path*",
                destination: `${backendUrl}/api/:path*`,
            },
            {
                source: "/sanctum/:path*",
                destination: `${backendUrl}/sanctum/:path*`,
            },
            {
                source: "/storage/:path*",
                destination: `${backendUrl}/storage/:path*`,
            },
        ];
    },

    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    {
                        key: "X-Robots-Tag",
                        value: "noindex, nofollow, noarchive",
                    },
                    {
                        key: "X-Frame-Options",
                        value: "SAMEORIGIN",
                    },
                    {
                        key: "X-Content-Type-Options",
                        value: "nosniff",
                    },
                    {
                        key: "X-XSS-Protection",
                        value: "1; mode=block",
                    },
                    {
                        key: "Referrer-Policy",
                        value: "strict-origin-when-cross-origin",
                    },
                    {
                        key: "Permissions-Policy",
                        value: "camera=(), microphone=(), geolocation=()",
                    },
                    {
                        key: "Content-Security-Policy",
                        value: contentSecurityPolicy,
                    },
                ],
            },
        ];
    },

    images: {
        unoptimized: true,
        remotePatterns: [
            {
                protocol: 'http',
                hostname: 'localhost',
                port: '8000',
                pathname: '/assets/**',
            },
            {
                protocol: 'http',
                hostname: 'localhost',
                port: '8000',
                pathname: '/storage/**',
            },
            {
                protocol: 'https',
                hostname: 'bksdakaltim.ksdae.kehutanan.go.id',
                pathname: '/**',
            },
            {
                protocol: 'https',
                hostname: 'bksdakaltim.web.id',
                pathname: '/storage/**',
            },
            {
                protocol: 'https',
                hostname: 'storage.bksdakaltim.web.id',
                pathname: '/**',
            },
            ...(isExplicitE2e
                ? [
                      {
                          protocol: 'http' as const,
                          hostname: '127.0.0.1',
                          port: '8001',
                          pathname: '/storage/**',
                      },
                      {
                          protocol: 'http' as const,
                          hostname: '127.0.0.1',
                          port: '9012',
                          pathname: '/**',
                      },
                  ]
                : []),
        ],
    },
};

export default nextConfig;
