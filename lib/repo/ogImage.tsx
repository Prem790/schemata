import { ImageResponse } from "next/og";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { diagramShapes } from "./draw";
import { TONES } from "./palette";
import { parseRepoName } from "./names";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * The link-preview image for a repository page: its name, the one-line summary, and the diagram's areas and boxes as
 * a small schematic (from the stored layout; no labels, so it stays readable at preview size). Never calls GitHub.
 */
export async function repoOgImage(params: Promise<{ owner: string; repo: string }>) {
  const p = await params;
  const n = parseRepoName(p.owner, p.repo);
  const repo = n && dbEnabled() ? await getRepo(n.owner, n.name).catch(() => null) : null;
  const a = repo ? await servedAnalysis(repo.id, repo.latestSha) : null;
  const title = repo ? `${repo.owner}/${repo.name}` : n ? `${n.owner}/${n.name}` : "Schemata";
  const line = (a?.graph.summary ?? repo?.description ?? "Architecture diagram of a GitHub repository").slice(0, 150);

  // Fit the layout into the lower area of the card.
  const area = { x: 60, y: 300, w: 1080, h: 280 };
  const L = a?.layout;
  const scale = L ? Math.min(area.w / L.width, area.h / L.height, 1.2) : 1;
  const offX = L ? area.x + (area.w - L.width * scale) / 2 : 0;
  const boxes: { x: number; y: number; w: number; h: number; c: string; f: string; group: boolean; round: boolean }[] = [];
  if (a && L) {
    const shapes = diagramShapes(a.graph, L);
    for (const b of shapes.bands) boxes.push({ x: offX + b.x * scale, y: area.y + b.y * scale, w: b.width * scale, h: b.height * scale, c: TONES.dark[b.layer].border, f: TONES.dark[b.layer].area, group: true, round: false });
    for (const n of shapes.nodes) {
      boxes.push({ x: offX + n.x * scale, y: area.y + n.y * scale, w: n.width * scale, h: n.height * scale, c: TONES.dark[n.layer].boxBorder, f: TONES.dark[n.layer].box, group: false, round: n.shape === "actor" });
    }
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#09090b", color: "#fafafa", fontFamily: "sans-serif" }}>
        <div style={{ position: "absolute", left: 60, top: 54, display: "flex", alignItems: "center", gap: 14, fontSize: 26, color: "#a1a1aa" }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: "linear-gradient(135deg,#6366f1,#8b5cf6)", display: "flex" }} />
          Schemata · architecture
        </div>
        <div style={{ position: "absolute", left: 60, top: 118, right: 60, display: "flex", fontSize: title.length > 36 ? 50 : 62, fontWeight: 700, letterSpacing: -1.5 }}>
          {title}
        </div>
        <div style={{ position: "absolute", left: 60, top: 206, right: 60, display: "flex", fontSize: 26, color: "#a1a1aa", lineHeight: 1.35 }}>{line}</div>
        {boxes.map((b, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: b.x,
              top: b.y,
              width: b.w,
              height: b.h,
              display: "flex",
              borderRadius: b.round ? b.h / 2 : b.group ? 12 : 7,
              border: `${b.group ? 1.5 : 2}px solid ${b.c}`,
              background: b.f,
            }}
          />
        ))}
      </div>
    ),
    OG_SIZE,
  );
}
