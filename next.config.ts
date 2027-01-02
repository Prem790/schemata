import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

/**
 * Sent with every page. Scripts are not limited here: our pages are built once for everyone, so the small scripts Next
 * puts in them can't carry a per-visit key. Everything a stranger writes is escaped or shown as a picture instead.
 */
const SECURITY_HEADERS = [
  // The browser remembers to use HTTPS only (ignored on http://localhost).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see that a visitor came from us, never which page: share links hold their key in the address.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=(), usb=()" },
];
const NO_FRAMES = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Only the map embed is made to be shown inside other sites. API answers set their own, stricter policy.
      { source: "/((?!repos/embed/|api/).*)", headers: NO_FRAMES },
    ];
  },
  // Keep hot reload manifests separate from concurrent release builds.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  // Standalone output keeps the Docker image small.
  output: "standalone",
  // The link-preview images read these fonts from disk while the app runs.
  outputFileTracingIncludes: { "/**": ["./lib/og/*.ttf"] },
  async redirects() {
    // Preserve old /?c=... conversation links without making the landing page dynamic.
    return [{source:"/",has:[{type:"query",key:"c",value:"(?<conversation>.+)"}],destination:"/chat?c=:conversation",permanent:false}];
  },
  // Browser-side keys, read at build time: the Sentry DSN and the PostHog project key are public by design.
  // Empty means that feature is off in the browser.
  env: {
    NEXT_PUBLIC_SENTRY_DSN: process.env.SENTRY_DSN ?? "",
    NEXT_PUBLIC_POSTHOG_KEY: process.env.POSTHOG_KEY ?? "",
    NEXT_PUBLIC_POSTHOG_HOST: process.env.POSTHOG_HOST ?? "",
  },
  // Put page titles and descriptions in <head> for every visitor (not streamed in later), so link previews and
  // search engines always see them. Our metadata is static, so this costs nothing.
  htmlLimitedBots: /.*/,
  experimental: {
    // `import { Dialog } from "radix-ui"` would otherwise ship every Radix component to the browser.
    optimizePackageImports: ["radix-ui"],
    // Keep refreshed pages (the sitemap) in memory: in the container the app may not write to its own files.
    isrFlushToDisk: false,
  },
};

// Sentry: with SENTRY_AUTH_TOKEN (and SENTRY_ORG / SENTRY_PROJECT) set at build time, source maps are uploaded so error
// stack traces show the original code, then deleted from the build so they are never served. Without the token the
// build is unchanged and nothing is uploaded.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeTracing: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});
