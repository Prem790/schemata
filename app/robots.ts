import type { MetadataRoute } from "next";

const SITE = process.env.APP_URL || "https://schemata.co.in";

/** Search engines may read the public pages; the API and shared designs stay out. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/s/"] },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
