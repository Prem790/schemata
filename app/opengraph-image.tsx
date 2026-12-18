import { ImageResponse } from "next/og";
import { tileSvg } from "@/lib/brand";

// The link-preview image for chats and social posts (built once, at build time).
export const alt = "Schemata: describe a system in one line, get a checked design and every UML diagram";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LOGO = `data:image/svg+xml;base64,${Buffer.from(tileSvg()).toString("base64")}`;

// Faint diagram boxes in the background, so the card says "diagrams" at a glance.
const BOXES = [
  { x: 760, y: 70, w: 300, h: 120 },
  { x: 850, y: 260, w: 260, h: 110 },
  { x: 720, y: 440, w: 320, h: 120 },
];
// Connectors between the boxes (x, top, bottom).
const LINKS = [
  { x: 930, y1: 190, y2: 260 },
  { x: 960, y1: 370, y2: 440 },
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 18% 20%, rgba(99,102,241,0.35), transparent 45%), radial-gradient(circle at 85% 90%, rgba(139,92,246,0.25), transparent 45%)",
          color: "#fafafa",
          padding: "72px 80px",
          fontFamily: "sans-serif",
        }}
      >
        {BOXES.map((b, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: b.x,
              top: b.y,
              width: b.w,
              height: b.h,
              borderRadius: 18,
              border: "2px solid rgba(255,255,255,0.10)",
              background: "rgba(255,255,255,0.03)",
              display: "flex",
            }}
          />
        ))}
        {LINKS.map((l, i) => (
          <div
            key={`l${i}`}
            style={{
              position: "absolute",
              left: l.x - 1,
              top: l.y1,
              width: 3,
              height: l.y2 - l.y1,
              background: "rgba(129,140,248,0.45)",
              display: "flex",
            }}
          />
        ))}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 760 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={LOGO} width={96} height={96} alt="" />
            <div style={{ fontSize: 64, letterSpacing: -1.5 }}>Schemata</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ fontSize: 52, lineHeight: 1.1, letterSpacing: -1 }}>
              Describe a system in one line.
            </div>
            <div style={{ fontSize: 32, color: "#a1a1aa", lineHeight: 1.35, width: 620 }}>
              Get a checked software design and all 14 UML diagrams, drawn to match.
            </div>
          </div>
          <div style={{ fontSize: 26, color: "#818cf8" }}>schemata.co.in</div>
        </div>
      </div>
    ),
    size,
  );
}
