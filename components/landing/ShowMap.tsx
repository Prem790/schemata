import type { Showcase } from "@/lib/showcase/map";

/*
 * The homepage's one real map, drawn on the server. Its markup is in the page once (MapSource), and every section
 * shows it through <use>, so four views of it cost about as much as one.
 */

const layers = ["areas", "lines", "boxes"] as const;

export function MapSource({ show }: { show: Showcase }) {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      {layers.map((l) => (
        <g key={l} id={`sm-${l}`} dangerouslySetInnerHTML={{ __html: show.layers[l] }} />
      ))}
    </svg>
  );
}

export function Layer({ show: { map }, name, className }: { show: Showcase; name: (typeof layers)[number]; className?: string }) {
  return (
    <svg viewBox={`0 0 ${map.width} ${map.height}`} width={map.width} height={map.height} className={className} aria-hidden focusable="false">
      <use href={`#sm-${name}`} />
    </svg>
  );
}

/** The flow's arrows, lit. `data-leg` is the step an arrow leads to. */
export function RouteLines({ show }: { show: Showcase }) {
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      {show.legs.map((l, i) => (
        <g key={i} className="leg" data-leg={i + 1}>
          <path className="leg-band" d={l.d} />
          <path className="leg-line" d={l.d} />
          <path className="leg-pulse" d={l.d} pathLength={100} />
          {l.label && (
            <>
              <rect className="leg-plate" x={l.label.x} y={l.label.y} width={l.label.width} height={l.label.height} rx="4" />
              <text x={l.label.x + l.label.width / 2} y={l.label.y + 12.6} textAnchor="middle" fontSize="11">
                {l.label.text}
              </text>
            </>
          )}
        </g>
      ))}
    </g>
  );
}

export function RouteBoxes({ show }: { show: Showcase }) {
  return (
    <g fill="none">
      {show.steps.map((s, i) => (
        <g key={s.part} className="stop" data-stop={i}>
          <Outline {...s.box} round={s.actor} />
        </g>
      ))}
    </g>
  );
}

export function Outline({ x, y, width, height, round = false }: { x: number; y: number; width: number; height: number; round?: boolean }) {
  const r = round ? height / 2 : 9;
  return (
    <>
      <rect className="stop-band" x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={r + 3} />
      <rect className="stop-line" x={x} y={y} width={width} height={height} rx={r} />
    </>
  );
}

/** The flat map with the flow lit, all in one plane. */
export function FlatMap({ show }: { show: Showcase }) {
  const { map } = show;
  return (
    <svg viewBox={`0 0 ${map.width} ${map.height}`} width={map.width} height={map.height} className="block overflow-visible" aria-hidden focusable="false">
      <use href="#sm-areas" />
      <use href="#sm-lines" />
      <RouteLines show={show} />
      <use href="#sm-boxes" />
      <RouteBoxes show={show} />
    </svg>
  );
}

/** Part of the map, cropped to `view`. */
export function MapCrop({ view, className, label, children }: { view: { x: number; y: number; width: number; height: number }; className?: string; label: string; children?: React.ReactNode }) {
  return (
    <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} className={className} role="img" aria-label={label} preserveAspectRatio="xMidYMid slice">
      <use href="#sm-areas" />
      <use href="#sm-lines" />
      <use href="#sm-boxes" />
      {children}
    </svg>
  );
}
