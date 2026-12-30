"use client";

import {
  BaseEdge,
  type Edge,
  type EdgeProps,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  MiniMap,
  useKeyPress,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type DiagramEdge, type DiagramNode, TITLE_FONT, diagramShapes } from "@/lib/repo/draw";
import { exploreShapes } from "@/lib/repo/explore";
import { FONT, MONO } from "@/lib/repo/export";
import type { Layer, RepoLayout } from "@/lib/repo/graph";
import { FILE_GLYPH, ICON, ICON_PATHS, type IconKind } from "@/lib/repo/icons";
import { BOX, TWO_LINES } from "@/lib/repo/layoutText";
import { paperVar } from "@/lib/repo/palette";
import { openingViewport, viewportFor } from "@/lib/repo/viewport";
import type { MapCommand } from "./MapToolbar";
import { useStage } from "./stage";

type BandData = { label: string; layer: Layer };
type BoxData = { node: DiagramNode };
type LineData = { edge: DiagramEdge };
type Highlighted = {
  hovered: string | null;
  selected: string | null;
  /** With a part open: that part and the ones it connects to. The rest step back. */
  near: Set<string> | null;
  /** On the lit route, or cited by the last answer. */
  lit: Set<string>;
  current: string | null;
  /** Lit arrows by "from>to", with the direction the route runs along them. */
  route: Map<string, { current: boolean; back: boolean }>;
  playing: boolean;
};
const Highlight = createContext<Highlighted>({ hovered: null, selected: null, near: null, lit: new Set(), current: null, route: new Map(), playing: false });

/** A group's coloured area (its title is drawn above the arrows, see TitleNode). */
function BandNode({ data }: NodeProps<Node<BandData>>) {
  return <div className="h-full w-full rounded-[14px] border" style={{ borderColor: paperVar(data.layer, "border"), background: paperVar(data.layer, "area") }} />;
}

/** A group's title on a plate of its area's colour, above the arrows, at the spot diagramShapes chose. */
function TitleNode({ data }: NodeProps<Node<BandData>>) {
  return (
    <div
      className="flex h-full w-full items-center whitespace-nowrap rounded px-[7px] font-semibold leading-none"
      style={{ color: paperVar(data.layer, "title"), background: paperVar(data.layer, "area"), fontFamily: FONT, fontSize: TITLE_FONT }}
    >
      {data.label}
    </div>
  );
}

const hidden = "!pointer-events-none !min-h-0 !min-w-0 !h-px !w-px !border-0 !opacity-0";

/** A box's kind icon, from the same path data as the SVG renderers. */
function KindIcon({ kind, layer }: { kind: IconKind; layer: Layer }) {
  return (
    <svg width={ICON.size} height={ICON.size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <path d={ICON_PATHS[kind]} fill="none" stroke={paperVar(layer, "title")} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BoxNode({ data }: NodeProps<Node<BoxData>>) {
  const { hovered, selected, near, lit, current } = useContext(Highlight);
  const n = data.node;
  const on = lit.has(n.id) || selected === n.id;
  const actor = n.shape === "actor";
  const two = n.lines.length > 1;
  return (
    <div
      className={`flex h-full w-full flex-col justify-center border leading-tight transition-[opacity,box-shadow] ${
        actor ? "items-center rounded-full text-center" : "items-start rounded-[9px]"
      }`}
      style={{
        paddingInline: BOX.pad - 1,
        fontFamily: FONT,
        background: paperVar(n.layer, "box"),
        borderColor: on ? "var(--lit-line)" : hovered === n.id ? paperVar(n.layer, "title") : paperVar(n.layer, "boxBorder"),
        opacity: near && !near.has(n.id) ? 0.45 : 1,
        boxShadow: !on
          ? paperVar("shadow")
          : selected === n.id || current === n.id
            ? "0 0 0 1px var(--lit-line), 0 0 0 7px var(--lit-halo)"
            : "0 0 0 1px var(--lit-line), 0 0 0 3px var(--lit-halo)",
      }}
      title={n.description && n.description !== n.label ? `${n.label}\n${n.description}` : n.label}
    >
      <Handle type="target" position={Position.Top} className={hidden} />
      <span className={`flex max-w-full ${two && !actor ? "items-start" : "items-center"}`} style={{ gap: ICON.gap }}>
        <KindIcon kind={n.icon} layer={n.layer} />
        <span className={`min-w-0 font-semibold ${two ? "" : "truncate text-[13px]"}`} style={{ color: paperVar("text"), ...(two && { fontSize: TWO_LINES.font, lineHeight: `${TWO_LINES.leading}px` }) }}>
          {two
            ? n.lines.map((line) => (
                <span key={line} className="block truncate">
                  {line}
                </span>
              ))
            : n.lines[0]}
        </span>
      </span>
      {n.sub && (
        <span className={`flex w-full items-center ${two ? "mt-px" : "mt-[3px]"}`} style={{ paddingLeft: BOX.textX - BOX.pad, gap: BOX.badgeGap }}>
          <span className="truncate text-[10.5px]" style={{ color: paperVar("sub"), fontFamily: MONO }}>
            {n.sub}
          </span>
          {n.badge && (
            <span
              className="ml-auto inline-flex shrink-0 items-center gap-[2px] rounded-full font-medium leading-[14px]"
              style={{ fontSize: BOX.badgeFont, paddingInline: BOX.badgePad - 1, background: paperVar(n.layer, "area"), color: paperVar(n.layer, "title") }}
              title={n.badge.title}
              aria-label={n.badge.title}
            >
              <svg width={8} height={8} viewBox="0 0 24 24" aria-hidden>
                <path d={FILE_GLYPH} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinejoin="round" />
              </svg>
              {n.badge.text}
            </span>
          )}
        </span>
      )}
      <Handle type="source" position={Position.Bottom} className={hidden} />
    </div>
  );
}

/** An arrow along the route stored with the layout (never re-routed in the browser), with its label on the line. */
function RoutedEdge({ id, data }: EdgeProps<Edge<LineData>>) {
  const { hovered, selected, route, playing } = useContext(Highlight);
  if (!data) return null;
  const { edge } = data;
  const touches = (part: string | null) => !!part && (edge.from === part || edge.to === part);
  const lit = route.get(`${edge.from}>${edge.to}`);
  const on = touches(hovered) || touches(selected);
  const dim = !!selected && !touches(selected) && !lit;
  const hiddenEdge = edge.secondary && !on && !lit;
  const l = edge.label;
  const colour = lit ? "var(--lit-line)" : on ? paperVar("lineStrong") : paperVar("line");
  return (
    <>
      <defs>
        <marker id={`${id}-m`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={lit ? 5 : 6.5} markerHeight={lit ? 5 : 6.5} orient="auto-start-reverse">
          <path d="M0,0.5 L10,5 L0,9.5 z" fill={colour} />
        </marker>
      </defs>
      {lit && <path d={edge.d} fill="none" stroke="var(--lit-halo)" strokeWidth={lit.current ? 13 : 9} strokeLinecap="round" strokeLinejoin="round" />}
      <BaseEdge
        interactionWidth={0}
        id={id}
        path={edge.d}
        markerEnd={`url(#${id}-m)`}
        className={on && !lit ? "repo-edge-on" : undefined}
        style={{
          stroke: colour,
          strokeWidth: lit ? 2.8 : on ? 2.2 : edge.primary ? 1.85 : 1.3,
          strokeDasharray: edge.dashed ? "4 4" : undefined,
          opacity: hiddenEdge ? 0 : dim ? 0.18 : 1,
          transition: "opacity 175ms",
        }}
      />
      {/* The moving light on the step being played. */}
      {lit?.current && playing && (
        <path d={edge.d} pathLength={1} fill="none" stroke="var(--lit-pulse)" strokeWidth={5} strokeLinecap="round" className={lit.back ? "lit-pulse lit-back" : "lit-pulse"} />
      )}
      {l && (
        <g className="pointer-events-none" opacity={hiddenEdge ? 0 : dim ? 0.2 : 1}>
          <rect x={l.x} y={l.y + 2} width={l.width} height={l.height - 4} rx={3} fill={l.on ? paperVar(l.on, "area") : paperVar("bg")} />
          <text
            x={l.x + l.width / 2}
            y={l.y + l.height / 2 + 3.4}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={on || lit ? 600 : 400}
            fontFamily={MONO}
            fill={on || lit ? paperVar("lineStrong") : paperVar("label")}
          >
            {l.text}
          </text>
        </g>
      )}
    </>
  );
}

const nodeTypes = { band: BandNode, title: TitleNode, box: BoxNode };
const edgeTypes = { routed: RoutedEdge };

type View = ReturnType<typeof openingViewport>;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves the view: the toolbar's buttons, and the parts the page asks the map to look at. */
function Camera({ opening, fit, target, onReady }: { opening: View; fit: View; target: View | null; onReady: CanvasProps["onReady"] }) {
  const rf = useReactFlow();
  const previous = useRef(opening);
  const whole = useRef(fit);
  whole.current = fit;
  useEffect(() => {
    const now = rf.getViewport();
    const last = previous.current;
    // Keep a view the visitor chose while the page around the map changes size.
    if (now.zoom === last.zoom && now.x === last.x && now.y === last.y) void rf.setViewport(opening);
    previous.current = opening;
  }, [rf, opening]);
  useEffect(() => {
    onReady((command) => {
      const time = { duration: still() ? 0 : 250 };
      if (command === "in") void rf.zoomIn(time);
      else if (command === "out") void rf.zoomOut(time);
      else void rf.setViewport(whole.current, time);
    });
  }, [rf, onReady]);
  useEffect(() => {
    if (target) void rf.setViewport(target, { duration: still() ? 0 : 400 });
  }, [rf, target]);
  return null;
}

/** A small overview, only while part of a large map is out of view. */
function Overview({ layout, width, height }: { layout: RepoLayout; width: number; height: number }) {
  const { x, y, zoom } = useViewport();
  const whole = x >= -2 && y >= -2 && x + layout.width * zoom <= width + 2 && y + layout.height * zoom <= height + 2;
  if (width < 600 || whole) return null;
  return (
    <MiniMap
      pannable
      position="top-right"
      ariaLabel="Overview of the whole map"
      className="map-overview"
      style={{ width: 96, height: 64 }}
      bgColor={paperVar("bg")}
      maskColor={`color-mix(in srgb, ${paperVar("dot")} 72%, transparent)`}
      nodeBorderRadius={10}
      nodeColor={(n) => {
        const data = n.data as Partial<BandData & BoxData>;
        return n.type === "band" ? paperVar(data.layer!, "border") : n.type === "box" ? paperVar(data.node!.layer, "title") : "transparent";
      }}
    />
  );
}

export type CanvasProps = {
  layout: RepoLayout;
  folded: Set<string>;
  unfold: (group: string) => void;
  /** The wheel zooms, and a finger pans. Otherwise both move the page. */
  active: boolean;
  onReady: (run: (command: MapCommand) => void) => void;
};

/**
 * The interactive map. Positions and arrow routes come from the layout the worker computed once. Hovering a part
 * brightens its arrows (and shows the ones hidden by default); opening one shows its details in the panel; a flow or an
 * answer lights its parts.
 */
export default function RepoCanvas({ layout, folded, unfold, active, onReady }: CanvasProps) {
  const { graph, owner, name, embedded, part, openPart, closePart, focused, lit, camera } = useStage();
  const [hovered, setHovered] = useState<string | null>(null);
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  // Cmd on a Mac, Ctrl elsewhere. A pinch on a Mac trackpad also arrives as Ctrl.
  const command = useKeyPress(["Meta", "Control"]);
  const zoom = useRef(1);
  // The view can only be moved once React Flow has started.
  const [started, setStarted] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = wrap.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  const base = useMemo(() => diagramShapes(graph, layout), [graph, layout]);
  // A lit or open part is never hidden inside a folded layer.
  const shown = useMemo(() => {
    const wanted = new Set([...(part ? [part] : []), ...(lit?.kind === "route" ? lit.steps : (lit?.ids ?? []))]);
    const groups = new Set(graph.parts.filter((p) => wanted.has(p.id)).map((p) => p.group));
    return new Set([...folded].filter((g) => !groups.has(g)));
  }, [folded, graph, part, lit]);
  const shapes = useMemo(() => exploreShapes(base, graph, shown, focused ? part : null), [base, graph, shown, focused, part]);

  const highlight = useMemo<Highlighted>(() => {
    const near = part ? new Set([part]) : null;
    if (near) for (const e of shapes.edges) if (e.from === part || e.to === part) near.add(e.from === part ? e.to : e.from);
    const route: Highlighted["route"] = new Map();
    if (lit?.kind === "route")
      for (let i = 1; i < lit.steps.length; i++) {
        const [a, b] = [lit.steps[i - 1], lit.steps[i]];
        const forward = graph.edges.some((e) => e.from === a && e.to === b);
        const key = forward ? `${a}>${b}` : `${b}>${a}`;
        const now = i === lit.current;
        if (now || !route.has(key)) route.set(key, { current: now, back: !forward });
      }
    return {
      hovered,
      selected: part,
      near,
      lit: new Set(lit?.kind === "route" ? lit.steps : (lit?.ids ?? [])),
      current: lit?.kind === "route" ? lit.steps[lit.current] : null,
      route,
      playing: lit?.kind === "route" && lit.playing,
    };
  }, [hovered, part, lit, shapes, graph]);

  const nodes = useMemo<Node[]>(() => {
    const fixed = { selectable: false, draggable: false, focusable: false };
    return [
      ...shapes.bands.map((b) => ({ ...fixed, id: `band:${b.id}`, type: "band", position: { x: b.x, y: b.y }, data: { label: b.label, layer: b.layer }, style: { width: b.width, height: b.height }, zIndex: 0 })),
      ...shapes.bands.map((b) => ({ ...fixed, id: `title:${b.id}`, type: "title", position: { x: b.title.x, y: b.title.y }, data: { label: b.title.text, layer: b.layer }, style: { width: b.title.width, height: b.title.height }, zIndex: 4 })),
      ...shapes.nodes.map((n) => ({
        id: n.id,
        type: "box",
        position: { x: n.x, y: n.y },
        data: { node: n },
        focusable: true,
        draggable: false,
        ariaLabel: n.id.startsWith("group:") ? n.description : n.label,
        ariaRole: "button" as const,
        style: { width: n.width, height: n.height },
        zIndex: 2,
      })),
    ];
  }, [shapes]);
  const edges = useMemo<Edge[]>(
    () => shapes.edges.map((edge) => ({ id: `e${edge.index}`, source: edge.from, target: edge.to, type: "routed", data: { edge }, zIndex: 1, focusable: false, selectable: false })),
    [shapes],
  );

  const opening = useMemo(() => openingViewport(layout.width, size.width, layout.height, size.height), [layout, size]);
  const fit = useMemo(() => openingViewport(layout.width, size.width, layout.height, size.height, true), [layout, size]);
  // "Show the whole map" from before the map loaded: it opens at its opening view anyway.
  const first = useRef(camera);
  const target = useMemo(() => {
    const boxes = base.nodes.filter((n) => camera?.ids.includes(n.id));
    if (!size.width || !camera) return null;
    if (!camera.ids.length) return camera === first.current ? null : openingViewport(layout.width, size.width, layout.height, size.height, true);
    return boxes.length ? viewportFor(boxes, size.width, size.height, embedded && size.width >= 700 ? 380 : 0) : null;
  }, [camera, base, size, embedded, layout]);

  // Closing a part's details returns the keyboard to its box.
  const last = useRef(part);
  useEffect(() => {
    const id = last.current;
    last.current = part;
    if (id && !part && (!document.activeElement || document.activeElement === document.body))
      wrap.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }, [part]);

  const press = (id: string) => {
    if (id.startsWith("group:")) unfold(id.slice(6));
    else if (part === id) closePart();
    // Bring it closer when its label is too small to read, or when an embedded map's details would cover it.
    else openPart(id, embedded || zoom.current < 0.5);
  };
  const keyboard = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>(".react-flow__node-box");
    if (!box?.dataset.id) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      press(box.dataset.id);
    }
    if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      const boxes = Array.from(wrap.current!.querySelectorAll<HTMLElement>(".react-flow__node-box"));
      const offset = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1;
      boxes[(boxes.indexOf(box) + offset + boxes.length) % boxes.length]?.focus({ preventScroll: true });
    }
  };
  if (!size.width || !size.height) return <div ref={wrap} className="h-full w-full" />;

  return (
    <div ref={wrap} className="h-full w-full" onKeyDownCapture={keyboard}>
      <Highlight.Provider value={highlight}>
        <ReactFlow
          className="repo-flow"
          defaultViewport={opening}
          onInit={() => setStarted(true)}
          onViewportChange={(v) => {
            zoom.current = v.zoom;
          }}
          nodesFocusable
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          forceColorMode="light"
          minZoom={0.05}
          maxZoom={2.5}
          zoomOnScroll={active || command}
          preventScrolling={active || command}
          zoomOnDoubleClick={false}
          panOnDrag={active || !touch}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          edgesFocusable={false}
          onNodeClick={(_, n) => n.type === "box" && press(n.id)}
          onNodeMouseEnter={(_, n) => n.type === "box" && setHovered(n.id)}
          onNodeMouseLeave={(_, n) => setHovered((id) => (id === n.id ? null : id))}
          onPaneClick={() => part && closePart()}
          proOptions={{ hideAttribution: true }}
          aria-label={`Architecture diagram of ${owner}/${name}`}
          style={{ background: "transparent" }}
        >
          {started && <Camera opening={opening} fit={fit} target={target} onReady={onReady} />}
          <Overview layout={layout} width={size.width} height={size.height} />
        </ReactFlow>
      </Highlight.Provider>
    </div>
  );
}
