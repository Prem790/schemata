import { gzipSync } from "node:zlib";

/** One entry of a test archive. Paths longer than 100 bytes get a pax header, as GitHub's archives do. */
export type TarEntry = { path: string; content?: string | Buffer; type?: "file" | "dir" | "symlink"; mtime?: number };

function header(name: string, size: number, flag: string, mtime: number): Buffer {
  const h = Buffer.alloc(512);
  h.write(name.slice(0, 100), 0, "utf8");
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  h.write(`${mtime.toString(8).padStart(11, "0")}\0`, 136);
  h.write("        ", 148);
  h.write(flag, 156);
  h.write("ustar\0", 257);
  h.write("00", 263);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return h;
}
const padded = (b: Buffer) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)]);

/** A gzipped tar like GitHub's: a pax global header, then everything under "<top>/". */
export function tarGz(entries: TarEntry[], top = "acme-shop-1234567"): Buffer {
  const blocks: Buffer[] = [];
  const global = Buffer.from("52 comment=1234567890123456789012345678901234567890\n");
  blocks.push(header("pax_global_header", global.length, "g", 0), padded(global));
  blocks.push(header(`${top}/`, 0, "5", 0));
  for (const e of entries) {
    const path = `${top}/${e.path}${e.type === "dir" ? "/" : ""}`;
    const body = e.type === "file" || !e.type ? Buffer.from(e.content ?? "") : Buffer.alloc(0);
    if (Buffer.byteLength(path) > 100) {
      // A pax record is "<length> path=<value>\n", where the length counts its own digits too.
      const rec = ` path=${path}\n`;
      const bytes = Buffer.byteLength(rec);
      let len = bytes + 1;
      while (String(len).length + bytes !== len) len = String(len).length + bytes;
      const pax = Buffer.from(`${len}${rec}`);
      blocks.push(header("PaxHeader", pax.length, "x", 0), padded(pax));
    }
    const flag = e.type === "dir" ? "5" : e.type === "symlink" ? "2" : "0";
    blocks.push(header(path.slice(0, 100), body.length, flag, e.mtime ?? 1_700_000_000), padded(body));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}
