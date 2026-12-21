import { groupColour } from "@/lib/repo/colours";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

export { groupColour };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The repository's diagram as plain SVG, drawn on the server from the stored layout: coloured areas, boxes and
 * arrows. Each box links to its entry in the list of parts below. Text is React text, never HTML. Shown first and
 * without JavaScript; RepoViewer swaps in the interactive canvas once the page is idle.
 */
export function RepoDiagram({ graph, layout }: { graph: RepoGraph; layout: RepoLayout }) {
  const pad = 16;
  const w = layout.width + pad * 2;
  const h = layout.height + pad * 2;
  return (
    <svg viewBox={`${-pad} ${-pad} ${w} ${h}`} width={w} height={h} className="mx-auto my-4 block max-w-none" role="img" aria-label="Architecture diagram">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground" />
          </marker>
        </defs>
        {graph.groups.map((g) => {
          const b = layout.groups[g.id];
          if (!b) return null;
          const c = groupColour(g.kind);
          return (
            <g key={g.id}>
              <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={12} fill={c} fillOpacity={0.07} stroke={c} strokeOpacity={0.45} />
              <text x={b.x + 14} y={b.y + 24} fontSize={13} fontWeight={600} fill={c}>
                {clip(g.label, 40)}
              </text>
            </g>
          );
        })}
        {layout.edges.map((e, i) => (
          <polyline
            key={i}
            points={e.points.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            className="stroke-muted-foreground"
            strokeOpacity={0.7}
            strokeWidth={1.3}
            markerEnd="url(#arrow)"
          />
        ))}
        {graph.parts.map((p) => {
          const b = layout.parts[p.id];
          const g = layout.groups[p.group];
          if (!b || !g) return null;
          const kind = graph.groups.find((x) => x.id === p.group)?.kind ?? "other";
          return (
            <a key={p.id} href={`#part-${p.id}`}>
              <title>{p.description}</title>
              <rect x={g.x + b.x} y={g.y + b.y} width={b.width} height={b.height} rx={9} className="fill-background" stroke={groupColour(kind)} strokeWidth={1.4} />
              <text x={g.x + b.x + b.width / 2} y={g.y + b.y + b.height / 2 + 4} textAnchor="middle" fontSize={12.5} className="fill-foreground">
                {clip(p.label, Math.floor(b.width / 7.2))}
              </text>
            </a>
          );
        })}
    </svg>
  );
}
