import { readFile } from "node:fs/promises";
import { join } from "node:path";
import React from "react";
import { ImageResponse } from "next/og";
import { BRAND_MARK, BRAND_TILE, tileSvg } from "@/lib/brand";
import { diagramShapes } from "@/lib/repo/draw";
import { diagramSvgBody, hexColours } from "@/lib/repo/export";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { BOX, TWO_LINES } from "@/lib/repo/layoutText";
import { SHEET, TONES, type Theme } from "@/lib/repo/palette";

export const OG_SIZE = { width: 1200, height: 630 };

const LOGO = dataUri(tileSvg());
// The app's colours as plain values: this image is drawn without a browser, so it can't read app/globals.css.
const PAGE = {
  dark: { bg: "#0a0e15", text: "#edf1f8", sub: "#c6d0e0", line: "#263145" },
  light: { bg: "#e9eef6", text: BRAND_TILE, sub: "#38445a", line: "#c9d3e3" },
};
const MAP_LEFT = 560;

function dataUri(svg: string): string {
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600; style: "normal" }[]> | undefined;
const font = (file: string) => readFile(join(process.cwd(), "lib/og", file));
/** Funnel Display and Funnel Sans as TTF: the renderer can't read the site's WOFF2 files. */
const loadFonts = () =>
  (fonts ??= Promise.all([font("funnel-display-600.ttf"), font("funnel-sans-400.ttf")]).then(([display, sans]) => [
    { name: "Display", data: display, weight: 600 as const, style: "normal" as const },
    { name: "Sans", data: sans, weight: 400 as const, style: "normal" as const },
  ]));

export type CardMap = {
  graph: RepoGraph;
  layout: RepoLayout;
  /** A lit route: the boxes' outlines and the arrows' paths, in map units. */
  route?: { boxes: { x: number; y: number; width: number; height: number; round: boolean }[]; lines: string[] };
};

/** The link-preview card: words on the left, a real map running off the right and bottom edges. */
export async function linkCard({ title, titleSize, line, foot, map, theme = "dark" }: { title: string[]; titleSize: number; line: string; foot?: string; map: CardMap | null; theme?: Theme }) {
  const page = PAGE[theme];
  const sheet = SHEET[theme];
  const s = map && diagramShapes(map.graph, map.layout);
  // As wide as its space when the text stays readable; otherwise the right side is cut off.
  const scale = s ? Math.max(0.8, Math.min(1.15, (OG_SIZE.width - MAP_LEFT - 40) / s.width)) : 1;
  const w = s ? Math.ceil(s.width * scale) : 0;
  const h = s ? Math.ceil(s.height * scale) : 0;
  const lit = theme === "dark" ? BRAND_MARK : BRAND_TILE;
  const route = map?.route
    ? map.route.lines.map((d) => `<path d="${d}" fill="none" stroke="${BRAND_MARK}" stroke-opacity="${theme === "dark" ? 0.2 : 1}" stroke-width="11" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${lit}" stroke-width="3" stroke-linejoin="round"/>`).join("") +
      map.route.boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="${b.round ? b.height / 2 : 9}" fill="none" stroke="${lit}" stroke-width="2.5"/>`).join("")
    : "";
  const picture = s && map ? dataUri(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${s.width} ${s.height}">${diagramSvgBody(s, hexColours(theme), { idPrefix: "card", schematic: true })}${route}</svg>`) : null;
  const left = MAP_LEFT + 28 + Math.max(0, (OG_SIZE.width - MAP_LEFT - 40 - w) / 2);
  const top = Math.max(28, (OG_SIZE.height - h) / 2);

  return new ImageResponse(
    (
      // No "overflow: hidden": the picture ends at its edge anyway, and clipping every label took over a second.
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: page.bg, color: page.text, fontFamily: "Sans" }}>
        {s && picture && (
          <div style={{ position: "absolute", left: MAP_LEFT, top: 0, width: OG_SIZE.width - MAP_LEFT, height: OG_SIZE.height, display: "flex", background: sheet.bg, borderLeft: `1px solid ${page.line}` }} />
        )}
        {s && picture && (
          // next/og renders a static data URI without a browser or a network request.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt="" width={w} height={h} style={{ position: "absolute", left, top }} />
        )}
        {s?.nodes.map((n) => (
          <div
            key={n.id}
            style={{
              position: "absolute",
              left: left + n.x * scale,
              top: top + n.y * scale,
              width: n.width * scale,
              height: n.height * scale,
              padding: `0 ${BOX.pad * scale}px`,
              display: "flex",
              flexDirection: "column",
              alignItems: n.shape === "actor" ? "center" : "flex-start",
              justifyContent: "center",
              fontFamily: "Display",
              fontWeight: 600,
              fontSize: (n.lines.length > 1 ? TWO_LINES.font : 13) * scale,
              color: n.shape === "actor" ? sheet.text : TONES[theme][n.layer].title,
            }}
          >
            {n.lines.map((l, i) => (
              <div key={i} style={{ display: "flex", whiteSpace: "nowrap" }}>
                {l}
              </div>
            ))}
          </div>
        ))}
        <div style={{ width: s ? MAP_LEFT : "100%", height: "100%", padding: "56px 48px 52px 60px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontFamily: "Display", fontWeight: 600, fontSize: 32 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={LOGO} width={52} height={52} alt="" style={{ borderRadius: 12, border: `1px solid ${page.line}` }} />
            Schemata
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", flexDirection: "column", fontFamily: "Display", fontWeight: 600, fontSize: titleSize, lineHeight: 1, letterSpacing: titleSize * -0.04 }}>
              {title.map((t, i) => (
                <div key={i} style={{ display: "flex" }}>
                  {t}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", marginTop: 24, fontSize: 25, lineHeight: 1.4, color: page.sub }}>{line}</div>
          </div>
          <div style={{ display: "flex", fontSize: 23, color: page.sub }}>{foot ?? ""}</div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await loadFonts() },
  );
}
