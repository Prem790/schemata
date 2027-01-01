/** Pictures kept in memory, and how many people may wait for a new one. About 50 KB each. */
const KEPT = 300;
const WAITING = 20;

const kept = new Map<string, Buffer>();
const drawing = new Map<string, Promise<Buffer>>();
let last: Promise<unknown> = Promise.resolve();

const image = (png: Buffer) =>
  // A browser or a chat app may keep it for an hour: a newer map then shows soon enough.
  new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } });

/**
 * A link-preview picture, drawn once per `key` and then kept. Drawing keeps the web server's only thread busy, so new
 * ones are drawn one after another, and when too many are waiting the rest are told to come back.
 */
export async function keptPicture(key: string, draw: () => Promise<Response>): Promise<Response> {
  const found = kept.get(key);
  if (found) {
    kept.delete(key); // move to the end: the least used goes first
    kept.set(key, found);
    return image(found);
  }
  let png = drawing.get(key);
  if (!png) {
    if (drawing.size >= WAITING) return new Response("Busy, try again in a minute.", { status: 503, headers: { "Retry-After": "60", "Cache-Control": "no-store" } });
    png = last.then(async () => {
      // Let waiting page visits go first.
      await new Promise((r) => setTimeout(r, 50));
      return Buffer.from(await (await draw()).arrayBuffer());
    });
    drawing.set(key, png);
    last = png.catch(() => {});
    png
      .then((b) => {
        if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
        kept.set(key, b);
      })
      .catch(() => {})
      .finally(() => drawing.delete(key));
  }
  return image(await png);
}
