import { diagramShapes } from "@/lib/repo/draw";
import { frame } from "@/lib/repo/viewport";
import { FONT, cssColours, diagramSvgBody } from "@/lib/repo/export";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

/**
 * The repository's diagram as plain SVG, drawn on the server from the stored layout in the paper look, with exactly
 * the markup of the downloadable SVG (every label escaped by diagramSvgBody). Colours are CSS variables, so it follows
 * the theme without JavaScript. Shown first, to search engines and without JavaScript; RepoViewer swaps in the
 * interactive canvas once the page is idle.
 */
export function RepoDiagram({ graph, layout }: { graph: RepoGraph; layout: RepoLayout }) {
  const s = diagramShapes(graph, layout);
  const { width: w, height: h } = s;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      className="m-auto block h-auto max-w-none shrink-0"
      style={{ width: `clamp(calc(${w}px * var(--map-min, ${frame.minimum})), min(100%, ${(100 * w) / Math.max(1, h)}cqh), ${w * frame.maximum}px)` }}
      role="img"
      aria-label="Architecture diagram"
      fontFamily={FONT}
      // Built from the analysis with every text escaped (see diagramSvgBody and its tests).
      dangerouslySetInnerHTML={{ __html: diagramSvgBody(s, cssColours, { idPrefix: "rps", interactive: true }) }}
    />
  );
}
