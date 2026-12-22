import { diagramShapes } from "@/lib/repo/draw";
import { cssColours, diagramSvgBody } from "@/lib/repo/export";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

/**
 * The repository's diagram as plain SVG, drawn on the server from the stored layout in the paper look, with exactly
 * the markup of the downloadable SVG (every label escaped by diagramSvgBody). Colours are CSS variables, so it follows
 * the theme without JavaScript. Shown first, to search engines and without JavaScript; RepoViewer swaps in the
 * interactive canvas once the page is idle.
 */
export function RepoDiagram({ graph, layout }: { graph: RepoGraph; layout: RepoLayout }) {
  const s = diagramShapes(graph, layout);
  const pad = 24;
  const w = s.width + pad * 2;
  const h = s.height + pad * 2;
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${w} ${h}`}
      width={w}
      height={h}
      className="mx-auto block max-w-none"
      role="img"
      aria-label="Architecture diagram"
      fontFamily="var(--font-sans, Inter, system-ui, sans-serif)"
      // Built from the analysis with every text escaped (see diagramSvgBody and its tests).
      dangerouslySetInnerHTML={{ __html: diagramSvgBody(s, cssColours, { idPrefix: "rps" }) }}
    />
  );
}
