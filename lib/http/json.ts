/** A JSON body of at most `limit` bytes, read piece by piece so an endless one is cut off. `value` is null if it isn't JSON. */
export async function readJson(req: Request, limit = 8192): Promise<{ value?: unknown; tooLarge?: true; empty?: true }> {
  if (Number(req.headers.get("content-length")) > limit)
    return { tooLarge: true };
  const reader = req.body?.getReader();
  if (!reader) return { value: null, empty: true };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        return { tooLarge: true };
      }
      chunks.push(chunk.value);
      size += chunk.value.byteLength;
    }
    if (!size) return { value: null, empty: true };
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    // The database can't store a zero character, and nobody types one: refused here, before any work is done.
    if (/(?<!\\)(?:\\\\)*\\u0000/.test(text)) return { value: null };
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { value: null };
  } finally {
    reader.releaseLock();
  }
}
