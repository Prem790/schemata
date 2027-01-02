/**
 * A fixed window per visitor address, in this process's memory: Schemata runs one web process. It holds at most
 * `maxAddresses` windows, so invented addresses cannot fill memory. When all are in use it refuses new addresses, or
 * (`whenFull: "forget"`, for limits that must never shut out a new visitor) forgets the oldest one.
 */
export function createRateLimit({ limit = 60, windowMs = 60_000, maxAddresses = 10_000, whenFull = "refuse" as "refuse" | "forget" } = {}) {
  const windows = new Map<string, { start: number; count: number }>();
  return (address: string, now = Date.now()): { ok: boolean; retryAfter: number } => {
    // A Map keeps insertion order, so the ended windows come first.
    for (const [key, w] of windows) {
      if (now - w.start < windowMs) break;
      windows.delete(key);
    }
    let w = windows.get(address);
    if (!w) {
      if (windows.size >= maxAddresses) {
        if (whenFull === "refuse") return { ok: false, retryAfter: Math.ceil(windowMs / 1000) };
        windows.delete(windows.keys().next().value!);
      }
      w = { start: now, count: 0 };
      windows.set(address, w);
    }
    w.count += 1;
    return { ok: w.count <= limit, retryAfter: Math.ceil((w.start + windowMs - now) / 1000) };
  };
}
