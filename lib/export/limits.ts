/**
 * Limits for the exports that make the PlantUML server render images (PNG, PDF, ZIP). In memory: one app server,
 * and a restart forgetting the counts is harmless. Everything else (SVG, PlantUML, Mermaid, draw.io, Markdown) is
 * made from stored text and isn't limited.
 */

/** Image exports per visitor IP per minute. */
export const RENDERS_PER_MINUTE = 20;
/** PDF and ZIP builds running at once on the whole server (each renders every diagram). */
export const MAX_BUILDS = 2;

const WINDOW_MS = 60_000;
const g = globalThis as unknown as { __exportHits?: Map<string, number[]>; __exportBuilds?: { running: number } };
const hits = (g.__exportHits ??= new Map<string, number[]>());
const builds = (g.__exportBuilds ??= { running: 0 });

/** Counts one image export for this IP: ok, or how many seconds until the oldest request leaves the window. */
export function takeRender(ip: string, now = Date.now()): { ok: true } | { ok: false; retryAfterSec: number } {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= RENDERS_PER_MINUTE) {
    hits.set(ip, recent);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1000)) };
  }
  recent.push(now);
  hits.set(ip, recent);
  // Forget visitors who have been quiet for a minute, so the map can't grow without bound.
  if (hits.size > 5000) for (const [key, times] of hits) if (now - times[times.length - 1] >= WINDOW_MS) hits.delete(key);
  return { ok: true };
}

/** Runs a PDF/ZIP build if fewer than MAX_BUILDS are running; null (and nothing run) when the server is busy. */
export async function withBuildSlot<T>(build: () => Promise<T>): Promise<T | null> {
  if (builds.running >= MAX_BUILDS) return null;
  builds.running++;
  try {
    return await build();
  } finally {
    builds.running--;
  }
}
