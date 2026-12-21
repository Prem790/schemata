import type { MetadataRoute } from "next";
import { listGallery } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { repoPagePath } from "@/lib/repo/names";

const SITE = process.env.APP_URL || "https://schemata.co.in";

// Rebuilt at most once an hour.
export const revalidate = 3600;

/** Public pages, the repository gallery, and every analysed repository with 10+ stars (the indexable ones). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE}/repos`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE}/signup`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${SITE}/login`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ];
  if (!dbEnabled()) return pages;
  try {
    const repos = await listGallery(5000);
    return [
      ...pages,
      ...repos.map((r) => ({ url: `${SITE}${repoPagePath(r.owner, r.name)}`, lastModified: r.analysedAt, changeFrequency: "weekly" as const, priority: 0.6 })),
    ];
  } catch {
    return pages;
  }
}
