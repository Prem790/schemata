/**
 * A fixed window per visitor address, in this process's memory: Schemata runs one web process. It holds at most
 * `maxAddresses` windows and refuses new addresses while all are in use, so invented addresses cannot fill memory.
 */
export function createRateLimit({ limit = 60, windowMs = 60_000, maxAddresses = 10_000 } = {}) {
  const windows = new Map<string, { start: number; count: number }>();
  return (address: string, now = Date.now()): { ok: boolean; retryAfter: number } => {
    // A Map keeps insertion order, so the ended windows come first.
    for (const [key, w] of windows) {
      if (now - w.start < windowMs) break;
      windows.delete(key);
    }
    let w = windows.get(address);
    if (!w) {
      if (windows.size >= maxAddresses) return { ok: false, retryAfter: Math.ceil(windowMs / 1000) };
      w = { start: now, count: 0 };
      windows.set(address, w);
    }
    w.count += 1;
    return { ok: w.count <= limit, retryAfter: Math.ceil((w.start + windowMs - now) / 1000) };
  };
}
