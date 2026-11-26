import type { NextConfig } from "next";
import path from "path";

const isDev = process.env.NODE_ENV !== "production";
const isExplicitE2e =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_E2E_MODE === "true";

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

const prodConnectSources =
    "https://*.bksdakaltim.web.id wss://*.bksdakaltim.web.id https://bksdakaltim.web.id https://bksdakaltim.net https://www.bksdakaltim.net https://api.bksdakaltim.net wss://api.bksdakaltim.net https://storage.bksdakaltim.net https://*.supabase.co";

const connectSrcDirective = (
    isExplicitE2e
        ? `connect-src 'self' ${e2eConnectSources}`
        : `connect-src 'self' ${devConnectSources} ${prodConnectSources}`
)
    .replace(/\s+/g, " ")
    .trim();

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
    "https://storage.bksdakaltim.net",
];

const storageFrameOrigins = isExplicitE2e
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
    distDir:
        isExplicitE2e && process.env.NEXT_DIST_DIR === ".next-e2e"
            ? ".next-e2e"
            : ".next",

    allowedDevOrigins: ["192.168.100.183", "192.168.100.176", "127.0.0.1", "localhost"],

    output: "standalone",

    compiler: {
        removeConsole: process.env.NODE_ENV === "production",
    },

    serverExternalPackages: ["playwright-core"],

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
            process.env.NEXT_PUBLIC_BACKEND_URL ||
            (process.env.NEXT_PUBLIC_API_URL ? process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/?$/, "") : null) ||
            (process.env.NODE_ENV === "development" ? "http://localhost:8000" : "https://api.bksdakaltim.net");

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
            {
                protocol: 'https',
                hostname: 'bksdakaltim.net',
                pathname: '/storage/**',
            },
            {
                protocol: 'https',
                hostname: 'www.bksdakaltim.net',
                pathname: '/storage/**',
            },
            {
                protocol: 'https',
                hostname: 'storage.bksdakaltim.net',
                pathname: '/**',
            },
            {
                protocol: 'https',
                hostname: 'iflvjdalryfosgbxvcon.supabase.co',
                pathname: '/**',
            },
            {
                protocol: 'https',
                hostname: '*.supabase.co',
                pathname: '/storage/**',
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
