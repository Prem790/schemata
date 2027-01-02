import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

/** Files made in the browser from the saved map: PNG, SVG and Mermaid, plus the Markdown export. */
export type MapFormat = "png" | "svg" | "mmd";

export function save(filename: string, body: Blob) {
  const url = URL.createObjectURL(body);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** PNG at twice the size, from the same SVG file. */
async function toPng(svg: string): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth * scale;
    canvas.height = img.naturalHeight * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadMap(o: { owner: string; name: string; graph: RepoGraph; layout: RepoLayout; format: MapFormat; dark: boolean }) {
  const { repoSvg, repoMermaid } = await import("@/lib/repo/export");
  const slug = `${o.owner}-${o.name}`.replace(/[^A-Za-z0-9._-]/g, "-");
  if (o.format === "mmd") return save(`${slug}.mmd`, new Blob([repoMermaid(o.graph)], { type: "text/plain" }));
  const svg = repoSvg(o.graph, o.layout, `${o.owner}/${o.name}`, { theme: o.dark ? "dark" : "light" });
  save(`${slug}.${o.format}`, o.format === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await toPng(svg));
}
