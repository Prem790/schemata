import { buildKit } from "./buildkit";
import { strToU8, zipSync } from "fflate";
import type { ExportDiagram, ExportVersion } from "@/lib/db/exports";
import { renderPng } from "@/lib/uml/render";
import { toDrawio } from "./drawio";
import { toMarkdown } from "./markdown";
import { toMermaid } from "./mermaid";
import { toPdf } from "./pdf";
import { slug } from "./slug";

export const DIAGRAM_FORMATS = ["png", "svg", "puml", "mmd", "drawio"] as const;
export const VERSION_FORMATS = ["pdf", "md", "zip", "buildkit"] as const;
export type DiagramFormat = (typeof DIAGRAM_FORMATS)[number];
export type VersionFormat = (typeof VERSION_FORMATS)[number];

export type ExportFile = { milestones?: number; body: Uint8Array | string; contentType: string; filename: string };

const TYPES: Record<DiagramFormat | VersionFormat, string> = {
  png: "image/png",
  svg: "image/svg+xml",
  puml: "text/plain; charset=utf-8",
  mmd: "text/plain; charset=utf-8",
  drawio: "application/vnd.jgraph.mxfile",
  pdf: "application/pdf",
  md: "text/markdown; charset=utf-8",
  zip: "application/zip",
  buildkit: "application/zip",
};

/** Which per-diagram formats exist for this diagram (Mermaid and draw.io only for types they can express). */
export function diagramFormats(d: Pick<ExportDiagram, "type" | "plantuml" | "svg">): DiagramFormat[] {
  if (!d.plantuml) return [];
  return DIAGRAM_FORMATS.filter((f) => {
    if (f === "svg") return !!d.svg;
    if (f === "mmd") return toMermaid(d.type, d.plantuml!) !== null;
    if (f === "drawio") return toDrawio(d.type, d.plantuml!) !== null;
    return true;
  });
}

/** One diagram in one format, or null if that format isn't available for it (or the renderer is down, for PNG). */
export async function diagramFile(d: ExportDiagram, format: DiagramFormat, title: string): Promise<ExportFile | null> {
  if (!d.plantuml) return null;
  const filename = `${slug(title)}-${d.type}.${format}`;
  const file = (body: Uint8Array | string | null) => (body === null ? null : { body, contentType: TYPES[format], filename });
  switch (format) {
    case "png":
      return file(await renderPng(d.plantuml));
    case "svg":
      return file(d.svg);
    case "puml":
      return file(d.plantuml);
    case "mmd":
      return file(toMermaid(d.type, d.plantuml));
    case "drawio":
      return file(toDrawio(d.type, d.plantuml));
  }
}

/** PNGs of the version's drawn diagrams, a few at a time (the PlantUML server is small). */
async function pngsOf(diagrams: ExportDiagram[]): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const queue = diagrams.filter((d) => d.plantuml && d.status !== "failed");
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const png = await renderPng(d.plantuml!);
      if (png) out.set(d.id, png);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

/** A whole design version: the PDF, the Markdown design document, or a ZIP with the document and every diagram file. */
export async function versionFile(v: ExportVersion, format: VersionFormat): Promise<ExportFile> {
  const name = slug(v.spec.title);
  if (format === "buildkit") {
    const root = name + "-build-kit";
    const entries = buildKit(v);
    const files = Object.fromEntries(entries.map(f => [f.path, strToU8(f.content)]));
    return {
      body: zipSync({ [root]: files }, { level: 6, mtime: new Date(2000, 0, 1) }),
      contentType: TYPES.buildkit,
      filename: root + ".zip",
      milestones: entries.filter(f => f.path.startsWith("milestones/")).length,
    };
  }
  const drawn = v.diagrams.filter((d) => d.plantuml && d.status !== "failed");
  const doc = { spec: v.spec, originalPrompt: v.originalPrompt, versionNo: v.versionNo, createdAt: v.createdAt, diagrams: drawn };
  if (format === "md") return { body: toMarkdown(doc), contentType: TYPES.md, filename: `${name}.md` };
  const pngs = await pngsOf(drawn);
  if (format === "pdf") return { body: await toPdf(doc, pngs), contentType: TYPES.pdf, filename: `${name}.pdf` };

  const files: Record<string, Uint8Array> = { "README.md": strToU8(toMarkdown(doc, { imageDir: "diagrams" })) };
  for (const d of drawn) {
    const base = `diagrams/${d.type}`;
    files[`${base}.puml`] = strToU8(d.plantuml!);
    if (d.svg) files[`${base}.svg`] = strToU8(d.svg);
    const png = pngs.get(d.id);
    if (png) files[`${base}.png`] = png;
    const mmd = toMermaid(d.type, d.plantuml!);
    if (mmd) files[`${base}.mmd`] = strToU8(mmd);
    const drawio = toDrawio(d.type, d.plantuml!);
    if (drawio) files[`${base}.drawio`] = strToU8(drawio);
  }
  return { body: zipSync({ [name]: files }, { level: 6 }), contentType: TYPES.zip, filename: `${name}.zip` };
}
