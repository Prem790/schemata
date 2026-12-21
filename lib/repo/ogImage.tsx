import { ImageResponse } from "next/og";
import { analysisAt, getRepo, latestAnalysis } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { groupColour } from "./colours";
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
  const a = repo ? ((repo.latestSha ? await analysisAt(repo.id, repo.latestSha) : null) ?? (await latestAnalysis(repo.id))) : null;
  const title = repo ? `${repo.owner}/${repo.name}` : n ? `${n.owner}/${n.name}` : "Schemata";
  const line = (a?.graph.summary ?? repo?.description ?? "Architecture diagram of a GitHub repository").slice(0, 150);

  // Fit the layout into the lower area of the card.
  const area = { x: 60, y: 300, w: 1080, h: 280 };
  const L = a?.layout;
  const scale = L ? Math.min(area.w / L.width, area.h / L.height, 1.2) : 1;
  const offX = L ? area.x + (area.w - L.width * scale) / 2 : 0;
  const boxes: { x: number; y: number; w: number; h: number; c: string; group: boolean }[] = [];
  if (a && L) {
    for (const g of a.graph.groups) {
      const b = L.groups[g.id];
      if (!b) continue;
      const c = groupColour(g.kind);
      boxes.push({ x: offX + b.x * scale, y: area.y + b.y * scale, w: b.width * scale, h: b.height * scale, c, group: true });
      for (const part of a.graph.parts.filter((x) => x.group === g.id)) {
        const pb = L.parts[part.id];
        if (pb) boxes.push({ x: offX + (b.x + pb.x) * scale, y: area.y + (b.y + pb.y) * scale, w: pb.width * scale, h: pb.height * scale, c, group: false });
      }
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
              borderRadius: b.group ? 12 : 7,
              border: `${b.group ? 1.5 : 2}px solid ${b.c}`,
              background: b.group ? `${b.c}1f` : "#18181b",
            }}
          />
        ))}
      </div>
    ),
    OG_SIZE,
  );
}
