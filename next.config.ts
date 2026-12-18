import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small.
  output: "standalone",
  // Put page titles and descriptions in <head> for every visitor (not streamed in later), so link previews and
  // search engines always see them. Our metadata is static, so this costs nothing.
  htmlLimitedBots: /.*/,
  experimental: {
    // `import { Dialog } from "radix-ui"` would otherwise ship every Radix component to the browser.
    optimizePackageImports: ["radix-ui"],
  },
};

export default nextConfig;
