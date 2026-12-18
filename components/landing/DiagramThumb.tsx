import type { DiagramType } from "@/lib/uml/types";

/*
 * Small schematic drawings of each UML diagram type for the landing-page gallery.
 * Lines use the text colour (currentColor); the accent shapes use the brand colour, so they work in light and dark.
 */

const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const BOX = { ...LINE, fill: "var(--card)" } as const;
const ACCENT = { fill: "var(--primary)", stroke: "none" } as const;
const ACCENT_BOX = { ...LINE, stroke: "var(--primary)", fill: "var(--card)" } as const;
const DASH = { ...LINE, strokeDasharray: "3 3" } as const;
const ROWS = { ...LINE, strokeWidth: 1, opacity: 0.45 } as const;

function Arrow({ x, y, dir = "right", open = false }: { x: number; y: number; dir?: "right" | "left" | "down" | "up"; open?: boolean }) {
  const r = { right: 0, down: 90, left: 180, up: 270 }[dir];
  return (
    <path
      d="M-5 -3.5L0 0L-5 3.5"
      transform={`translate(${x} ${y}) rotate(${r})`}
      {...LINE}
      {...(open ? {} : { fill: "currentColor" })}
    />
  );
}

const DRAWINGS: Record<DiagramType, React.ReactNode> = {
  class: (
    <>
      <rect x="10" y="12" width="40" height="46" rx="3" {...BOX} />
      <path d="M10 24h40M16 32h24M16 39h18M16 46h22" {...ROWS} />
      <path d="M10 24h40" {...LINE} />
      <rect x="74" y="18" width="38" height="36" rx="3" {...BOX} />
      <path d="M74 29h38" {...LINE} />
      <path d="M80 37h22M80 44h16" {...ROWS} />
      <path d="M58 35h16" {...LINE} />
      <path d="M50 35l4-3.5 4 3.5-4 3.5z" {...ACCENT} />
    </>
  ),
  object: (
    <>
      <rect x="8" y="14" width="44" height="30" rx="3" {...BOX} />
      <path d="M15 24h24" {...LINE} strokeWidth={1.2} />
      <path d="M15 33h28M15 38h20" {...ROWS} />
      <rect x="72" y="30" width="42" height="30" rx="3" {...ACCENT_BOX} />
      <path d="M79 40h22" {...LINE} strokeWidth={1.2} />
      <path d="M79 48h26M79 53h16" {...ROWS} />
      <path d="M52 32c10 0 12 13 20 13" {...LINE} />
    </>
  ),
  component: (
    <>
      <rect x="8" y="22" width="40" height="28" rx="3" {...BOX} />
      <rect x="40" y="26" width="5" height="3" {...ACCENT} />
      <rect x="40" y="32" width="5" height="3" {...ACCENT} />
      <rect x="76" y="22" width="40" height="28" rx="3" {...BOX} />
      <rect x="108" y="26" width="5" height="3" {...ACCENT} />
      <rect x="108" y="32" width="5" height="3" {...ACCENT} />
      <path d="M48 36h12" {...LINE} />
      <circle cx="63" cy="36" r="3.5" {...ACCENT_BOX} />
      <path d="M68 30.5a7 7 0 0 1 0 11" {...LINE} />
      <path d="M69 36h7" {...DASH} />
    </>
  ),
  "composite-structure": (
    <>
      <rect x="8" y="8" width="108" height="56" rx="4" {...BOX} />
      <rect x="20" y="22" width="32" height="26" rx="3" {...BOX} />
      <rect x="72" y="22" width="32" height="26" rx="3" {...BOX} />
      <rect x="48" y="31" width="7" height="7" {...ACCENT} />
      <rect x="69" y="31" width="7" height="7" {...ACCENT} />
      <rect x="4.5" y="31" width="7" height="7" {...ACCENT} />
      <path d="M55 34.5h14M11.5 34.5H20" {...LINE} />
    </>
  ),
  deployment: (
    <>
      <path d="M8 22l6-6h34v34l-6 6" {...LINE} />
      <rect x="8" y="22" width="40" height="34" {...BOX} />
      <path d="M42 22l6-6" {...LINE} />
      <rect x="15" y="31" width="22" height="14" rx="2" {...ACCENT_BOX} />
      <path d="M76 22l6-6h34v34l-6 6" {...LINE} />
      <rect x="76" y="22" width="40" height="34" {...BOX} />
      <path d="M110 22l6-6" {...LINE} />
      <path d="M86 32h20M86 39h14" {...ROWS} />
      <path d="M48 39h28" {...LINE} />
    </>
  ),
  package: (
    <>
      <path d="M8 18h18l3 6h21v34H8z" {...BOX} />
      <path d="M8 24h21" {...LINE} />
      <path d="M74 18h18l3 6h21v34H74z" {...ACCENT_BOX} />
      <path d="M74 24h21" {...LINE} stroke="var(--primary)" />
      <path d="M50 41h22" {...DASH} />
      <Arrow x={73} y={41} open />
    </>
  ),
  profile: (
    <>
      <rect x="34" y="6" width="56" height="22" rx="3" {...ACCENT_BOX} />
      <path d="M44 17h36" {...ROWS} />
      <rect x="34" y="46" width="56" height="20" rx="3" {...BOX} />
      <path d="M44 56h36" {...ROWS} />
      <path d="M62 46V34" {...LINE} />
      <path d="M57 34h10l-5-6z" fill="currentColor" />
    </>
  ),
  usecase: (
    <>
      <circle cx="16" cy="22" r="5" {...LINE} />
      <path d="M16 27v15M8 32h16M16 42l-6 10M16 42l6 10" {...LINE} />
      <rect x="40" y="6" width="80" height="60" rx="4" {...BOX} />
      <ellipse cx="80" cy="24" rx="26" ry="9" {...ACCENT_BOX} />
      <ellipse cx="80" cy="49" rx="26" ry="9" {...BOX} />
      <path d="M26 33l28-7M26 36l28 11" {...LINE} />
    </>
  ),
  activity: (
    <>
      <circle cx="12" cy="36" r="4.5" fill="currentColor" />
      <path d="M16.5 36H26" {...LINE} />
      <rect x="26" y="27" width="26" height="18" rx="9" {...BOX} />
      <path d="M52 36h8" {...LINE} />
      <path d="M68 28l8 8-8 8-8-8z" {...ACCENT_BOX} />
      <path d="M68 28v-8h14M68 44v8h14" {...LINE} />
      <rect x="82" y="12" width="26" height="16" rx="8" {...BOX} />
      <rect x="82" y="44" width="26" height="16" rx="8" {...BOX} />
      <path d="M108 20h6v16M108 52h6V36" {...LINE} />
      <circle cx="116" cy="36" r="4.5" {...LINE} />
      <circle cx="116" cy="36" r="2.2" fill="currentColor" />
    </>
  ),
  state: (
    <>
      <circle cx="10" cy="36" r="4.5" fill="currentColor" />
      <path d="M14.5 36H24" {...LINE} />
      <Arrow x={24} y={36} />
      <rect x="25" y="26" width="32" height="20" rx="8" {...ACCENT_BOX} />
      <path d="M57 36h14" {...LINE} />
      <Arrow x={71} y={36} />
      <rect x="72" y="26" width="32" height="20" rx="8" {...BOX} />
      <path d="M88 26c0-14-46-14-46 0" {...LINE} />
      <Arrow x={42} y={26} dir="down" />
      <path d="M104 36h6" {...LINE} />
      <circle cx="115" cy="36" r="4.5" {...LINE} />
      <circle cx="115" cy="36" r="2.2" fill="currentColor" />
    </>
  ),
  sequence: (
    <>
      {[18, 62, 106].map((x, i) => (
        <g key={x}>
          <rect x={x - 13} y="6" width="26" height="11" rx="2" {...(i === 1 ? ACCENT_BOX : BOX)} />
          <path d={`M${x} 17v50`} {...DASH} opacity={0.6} />
        </g>
      ))}
      <path d="M18 28h44" {...LINE} />
      <Arrow x={62} y={28} />
      <path d="M62 40h44" {...LINE} />
      <Arrow x={106} y={40} />
      <path d="M106 52H62" {...DASH} />
      <Arrow x={62} y={52} dir="left" open />
      <path d="M62 62H18" {...DASH} />
      <Arrow x={18} y={62} dir="left" open />
    </>
  ),
  communication: (
    <>
      <rect x="8" y="10" width="34" height="16" rx="3" {...BOX} />
      <rect x="82" y="10" width="34" height="16" rx="3" {...BOX} />
      <rect x="45" y="48" width="34" height="16" rx="3" {...ACCENT_BOX} />
      <path d="M42 18h40M25 26l24 22M99 26L75 48" {...LINE} />
      <circle cx="62" cy="13" r="5" {...ACCENT} />
      <circle cx="31" cy="40" r="5" {...ACCENT} />
      <circle cx="93" cy="40" r="5" {...ACCENT} />
    </>
  ),
  "interaction-overview": (
    <>
      <circle cx="10" cy="36" r="4.5" fill="currentColor" />
      <path d="M14.5 36H22" {...LINE} />
      <rect x="22" y="22" width="34" height="28" rx="2" {...BOX} />
      <path d="M22 30h12l3-3v-5" {...LINE} />
      <path d="M28 38h22M28 43h16" {...ROWS} />
      <path d="M56 36h8" {...LINE} />
      <path d="M72 28l8 8-8 8-8-8z" {...ACCENT_BOX} />
      <path d="M80 36h6" {...LINE} />
      <rect x="86" y="22" width="32" height="28" rx="2" {...BOX} />
      <path d="M86 30h12l3-3v-5" {...LINE} />
      <path d="M92 38h20M92 43h14" {...ROWS} />
    </>
  ),
  timing: (
    <>
      <path d="M26 8v58M8 37h112" {...LINE} opacity={0.35} />
      <path d="M8 66h112" {...LINE} />
      <path d="M30 30h24V14h30v16h32" {...LINE} stroke="var(--primary)" strokeWidth={2} />
      <path d="M30 58h40V46h20v12h26" {...LINE} strokeWidth={2} />
      <path d="M10 14h10M10 30h10M10 46h10M10 58h10" {...ROWS} />
    </>
  ),
};

export function DiagramThumb({ type, className }: { type: DiagramType; className?: string }) {
  return (
    <svg viewBox="0 0 124 72" className={className} aria-hidden>
      {DRAWINGS[type]}
    </svg>
  );
}
