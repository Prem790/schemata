import React from "react";
import { ImageResponse } from "next/og";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { diagramShapes } from "./draw";
import { SHEET, type Theme } from "./palette";
import { diagramSvgBody, hexColours } from "./export";
import { parseRepoName } from "./names";

export const OG_SIZE = { width: 1200, height: 630 };

/**
 * The link-preview image for a repository page: its name, the one-line summary, and the diagram's areas and boxes as
 * a small schematic (from the stored layout, drawn by the shared renderer with no text). Never calls GitHub.
 */
export async function repoOgImage(params: Promise<{ owner: string; repo: string }>, theme: Theme = "dark") {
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
  const sheet = SHEET[theme];
  const preview = a && L ? diagramSvgBody(diagramShapes(a.graph, L), hexColours(theme), { idPrefix: "preview", schematic: true }) : "";
  const image =
    L && preview
      ? "data:image/svg+xml;base64," +
        Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}" height="${L.height}">${preview}</svg>`).toString("base64")
      : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: sheet.bg,
          color: sheet.text,
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 60,
            top: 54,
            display: "flex",
            alignItems: "center",
            gap: 14,
            fontSize: 26,
            color: sheet.sub,
          }}
        >
          <div style={{ width: 34, height: 34, borderRadius: 9, background: "linear-gradient(135deg,#6366f1,#8b5cf6)", display: "flex" }} />
          Schemata · architecture
        </div>
        <div
          style={{
            position: "absolute",
            left: 60,
            top: 118,
            right: 60,
            display: "flex",
            fontSize: title.length > 36 ? 50 : 62,
            fontWeight: 700,
            letterSpacing: -1.5,
          }}
        >
          {title}
        </div>
        <div
          style={{ position: "absolute", left: 60, top: 206, right: 60, display: "flex", fontSize: 26, color: sheet.sub, lineHeight: 1.35 }}
        >
          {line}
        </div>
        {image && L && (
          // next/og renders a static data URI without a browser or a network request.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            width={L.width * scale}
            height={L.height * scale}
            style={{ position: "absolute", left: offX, top: area.y + (area.h - L.height * scale) / 2 }}
          />
        )}
      </div>
    ),
    OG_SIZE,
  );
}
