import type { NextConfig } from "next";

// Defence-in-depth headers on every web route (the API function already sets
// its own via helmet). HSTS is set here as well as at the Vercel edge so the
// policy survives a move to any other host. No script-src CSP: Next injects
// inline bootstrap scripts that would need per-request nonces (a middleware
// concern) — instead we lock down the injection vectors that don't require
// nonces (framing, object/base, sniffing).
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
  // A cross-origin window this app opens (or that opens it) gets no handle
  // back into it — closes off tabnabbing and cross-window leaks.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
  },
];

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source (just-in-time packages)
  transpilePackages: ["@pharmachain/ui", "@pharmachain/core", "@pharmachain/auth"],
  // Self-contained server output for the optional Docker deployment
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // Rewrite barrel imports to per-file imports at build time — smaller
    // client chunks and faster compiles. lucide-react is already on Next's
    // built-in list; these cover the workspace packages.
    optimizePackageImports: ["@pharmachain/ui", "@pharmachain/core"],
  },
  async headers() {
    // Applies to every Next-served route; excludes the /api/backend function
    // (it sets its own headers via helmet) to avoid duplicate/conflicting ones.
    return [
      { source: "/((?!api/backend/).*)", headers: SECURITY_HEADERS },
      // Sign in with Google opens a Google popup where the browser has no FedCM, and
      // same-origin leaves that popup blank. Listed last so it overrides the value above.
      {
        source: "/(login|register)",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }],
      },
    ];
  },
};

export default nextConfig;
