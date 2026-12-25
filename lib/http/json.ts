export async function readJson(req: Request, limit = 8192) {
  if (Number(req.headers.get("content-length")) > limit)
    return { tooLarge: true };
  const reader = req.body?.getReader();
  if (!reader) return { value: null };
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        return { tooLarge: true };
      }
      bytes.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
    return {
      value: JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          bytes.subarray(0, size),
        ),
      ) as unknown,
    };
  } catch {
    return { value: null };
  } finally {
    reader.releaseLock();
  }
}
