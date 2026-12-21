import { groupColour } from "./colours";
import type { RepoGraph, RepoLayout } from "./graph";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The diagram as a standalone SVG file (light colours, every value inline so it looks the same anywhere), with the
 * repository's name as a title. All text is escaped.
 */
export function repoSvg(graph: RepoGraph, layout: RepoLayout, title: string): string {
  const pad = 24;
  const top = 44;
  const w = Math.ceil(layout.width + pad * 2);
  const h = Math.ceil(layout.height + pad * 2 + top);
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">`,
    `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#71717a"/></marker></defs>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${pad}" y="${pad + 14}" font-size="17" font-weight="600" fill="#18181b">${esc(title)}</text>`,
    `<g transform="translate(${pad} ${pad + top})">`,
  ];
  for (const g of graph.groups) {
    const b = layout.groups[g.id];
    if (!b) continue;
    const c = groupColour(g.kind);
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="12" fill="${c}" fill-opacity="0.07" stroke="${c}" stroke-opacity="0.45"/>`);
    out.push(`<text x="${b.x + 14}" y="${b.y + 24}" font-size="13" font-weight="600" fill="${c}">${esc(clip(g.label, 40))}</text>`);
  }
  for (const e of layout.edges) {
    out.push(`<polyline points="${e.points.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#71717a" stroke-width="1.3" marker-end="url(#a)"/>`);
  }
  for (const p of graph.parts) {
    const b = layout.parts[p.id];
    const g = layout.groups[p.group];
    if (!b || !g) continue;
    const c = groupColour(graph.groups.find((x) => x.id === p.group)?.kind ?? "other");
    const x = g.x + b.x;
    const y = g.y + b.y;
    out.push(`<rect x="${x}" y="${y}" width="${b.width}" height="${b.height}" rx="9" fill="#ffffff" stroke="${c}" stroke-width="1.4"/>`);
    out.push(`<text x="${x + b.width / 2}" y="${y + b.height / 2 + 4}" text-anchor="middle" font-size="12.5" fill="#18181b">${esc(clip(p.label, Math.floor(b.width / 7.2)))}</text>`);
  }
  out.push(`</g></svg>`);
  return out.join("\n");
}

/** Mermaid flowchart of the same diagram: one subgraph per area, labelled arrows. Labels are quoted and escaped. */
export function repoMermaid(graph: RepoGraph): string {
  const q = (s: string) => `"${s.replace(/"/g, "#quot;").replace(/[<>]/g, "")}"`;
  const id = (s: string) => `n_${s.replace(/[^A-Za-z0-9_]/g, "_")}`;
  const lines = ["flowchart LR"];
  for (const g of graph.groups) {
    lines.push(`  subgraph ${id(`g_${g.id}`)}[${q(g.label)}]`);
    for (const p of graph.parts.filter((x) => x.group === g.id)) {
      lines.push(p.kind === "external" || p.kind === "database" ? `    ${id(p.id)}[(${q(p.label)})]` : `    ${id(p.id)}[${q(p.label)}]`);
    }
    lines.push("  end");
  }
  for (const e of graph.edges) lines.push(e.label ? `  ${id(e.from)} -->|${q(e.label)}| ${id(e.to)}` : `  ${id(e.from)} --> ${id(e.to)}`);
  return lines.join("\n") + "\n";
}
