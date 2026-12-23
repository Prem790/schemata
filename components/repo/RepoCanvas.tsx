"use client";

import {
  Background,
  BackgroundVariant,
  BaseEdge,
  type Edge,
  type EdgeProps,
  Handle,
  type Node,
  type NodeProps,
  Panel,
  Position,
  ReactFlow,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { FileText, Folder, Minus, Plus, Scan, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type DiagramEdge, type DiagramNode, diagramShapes } from "@/lib/repo/draw";
import { openingViewport } from "@/lib/repo/viewport";
import { FONT, MONO } from "@/lib/repo/export";
import type { Layer, RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { githubUrl } from "@/lib/repo/names";
import { FILE_GLYPH, ICON, ICON_PATHS, type IconKind } from "@/lib/repo/icons";
import { BOX } from "@/lib/repo/layoutText";
import { paperVar } from "@/lib/repo/palette";

type BandData = { label: string; layer: Layer };
type BoxData = { node: DiagramNode; dim: boolean; active: boolean; hot: boolean };
type LineData = { edge: DiagramEdge; on: boolean; dim: boolean };

/** A group's coloured area (its title is drawn above the arrows, see TitleNode). */
function BandNode({ data }: NodeProps<Node<BandData>>) {
  return <div className="h-full w-full rounded-[14px] border" style={{ borderColor: paperVar(data.layer, "border"), background: paperVar(data.layer, "area") }} />;
}

/** A group's title on a plate of its area's colour, above the arrows, at the spot diagramShapes chose. */
function TitleNode({ data }: NodeProps<Node<BandData>>) {
  return (
    <div
      className="flex h-full w-full items-center rounded px-[7px] text-[10.5px] font-semibold uppercase leading-none tracking-[0.1em]"
      style={{ color: paperVar(data.layer, "title"), background: paperVar(data.layer, "area"), fontFamily: MONO }}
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
  const n = data.node;
  const actor = n.shape === "actor";
  return (
    <div
      className={`flex h-full w-full flex-col justify-center border leading-tight transition-[opacity,box-shadow] duration-150 ${
        actor ? "items-center rounded-full text-center" : "items-start rounded-[9px]"
      }`}
      style={{
        paddingInline: BOX.pad - 1,
        fontFamily: FONT,
        background: paperVar(n.layer, "box"),
        borderColor: data.active || data.hot ? paperVar(n.layer, "title") : paperVar(n.layer, "boxBorder"),
        opacity: data.dim ? 0.35 : 1,
        boxShadow: data.active ? `0 0 0 3px ${paperVar(n.layer, "border")}` : paperVar("shadow"),
      }}
      title={n.description}
    >
      <Handle type="target" position={Position.Top} className={hidden} />
      <span className="flex max-w-full items-center" style={{ gap: ICON.gap }}>
        <KindIcon kind={n.icon} layer={n.layer} />
        <span className="truncate text-[12.5px] font-semibold" style={{ color: paperVar("text") }}>
          {n.label}
        </span>
      </span>
      {n.sub && (
        <span className="mt-[3px] flex w-full items-center" style={{ paddingLeft: BOX.textX - BOX.pad, gap: BOX.badgeGap }}>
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
  if (!data) return null;
  const { edge, on, dim } = data;
  const l = edge.label;
  const colour = on ? paperVar("lineStrong") : paperVar("line");
  return (
    <>
      <defs>
        <marker id={`${id}-m`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
          <path d="M0,0.5 L10,5 L0,9.5 z" fill={colour} />
        </marker>
      </defs>
      <BaseEdge
        id={id}
        path={edge.d}
        markerEnd={`url(#${id}-m)`}
        className={on ? "repo-edge-on" : undefined}
        style={{
          stroke: colour,
          strokeWidth: on ? 1.8 : 1.25,
          strokeDasharray: edge.dashed ? "4 4" : undefined,
          opacity: dim ? 0.18 : 1,
          transition: "opacity 150ms",
        }}
      />
      {l && !dim && (
        <g className="pointer-events-none">
          <rect x={l.x} y={l.y + 2} width={l.width} height={l.height - 4} rx={3} fill={l.on ? paperVar(l.on, "area") : paperVar("bg")} />
          <text
            x={l.x + l.width / 2}
            y={l.y + l.height / 2 + 3.4}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={on ? 600 : 400}
            fontFamily={MONO}
            fill={on ? paperVar("lineStrong") : paperVar("label")}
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
export { openingViewport };

function Toolbar({ viewport, fit }: { viewport: ReturnType<typeof openingViewport>; fit: ReturnType<typeof openingViewport> }) {
  const rf = useReactFlow();
  const { zoom } = useViewport();
  const previous = useRef(viewport);
  useEffect(() => {
    const current = rf.getViewport();
    const last = previous.current;
    // Preserve manual pan and zoom while the surrounding page resizes.
    if (current.zoom === last.zoom && current.x === last.x && current.y === last.y) void rf.setViewport(viewport);
    previous.current = viewport;
  }, [rf, viewport]);
  const btn =
    "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1";
  return (
    <div
      className="flex items-center gap-0.5 rounded-lg border p-0.5 shadow-sm backdrop-blur"
      style={{ background: `color-mix(in srgb, ${paperVar("bg")} 88%, white)`, borderColor: paperVar("dot"), color: paperVar("text") }}
    >
      <button type="button" className={btn} onClick={() => rf.zoomOut({ duration: 150 })} aria-label="Zoom out">
        <Minus size={14} />
      </button>
      <span className="w-11 text-center text-[11.5px] tabular-nums" style={{ fontFamily: MONO }} aria-live="polite">
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" className={btn} onClick={() => rf.zoomIn({ duration: 150 })} aria-label="Zoom in">
        <Plus size={14} />
      </button>
      <span className="mx-0.5 h-4 w-px" style={{ background: paperVar("dot") }} />
      <button type="button" className={`${btn} gap-1`} onClick={() => rf.setViewport(fit, { duration: 250 })} aria-label="Fit the whole diagram">
        <Scan size={13} /> Fit
      </button>
      <button type="button" className={btn} onClick={() => rf.zoomTo(1, { duration: 200 })} aria-label="Zoom to 100%">
        100%
      </button>
    </div>
  );
}

/**
 * The interactive diagram in the paper look. Hovering a box highlights its arrows (and shows the ones hidden by
 * default); selecting it animates them and opens a panel with its files. Positions and arrow routes come from the
 * layout computed once by the worker. Every link is built by code.
 */
export default function RepoCanvas({ graph, layout, owner, name, sha }: { graph: RepoGraph; layout: RepoLayout; owner: string; name: string; sha: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const shapes = useMemo(() => diagramShapes(graph, layout), [graph, layout]);
  const focus = selected ?? hovered;
  const near = useMemo(() => {
    if (!focus) return null;
    const s = new Set([focus]);
    for (const e of shapes.edges) if (e.from === focus || e.to === focus) s.add(e.from === focus ? e.to : e.from);
    return s;
  }, [focus, shapes]);

  const nodes = useMemo<Node[]>(
    () => [
      ...shapes.bands.map((b) => ({
        id: `band:${b.id}`,
        type: "band",
        position: { x: b.x, y: b.y },
        data: { label: b.label, layer: b.layer },
        style: { width: b.width, height: b.height },
        selectable: false,
        draggable: false,
        focusable: false,
        zIndex: 0,
      })),
      ...shapes.bands.map((b) => ({
        id: `title:${b.id}`,
        type: "title",
        position: { x: b.title.x, y: b.title.y },
        data: { label: b.title.text, layer: b.layer },
        style: { width: b.title.width, height: b.title.height },
        selectable: false,
        draggable: false,
        focusable: false,
        zIndex: 4,
      })),
      ...shapes.nodes.map((n) => ({
        id: n.id,
        type: "box",
        position: { x: n.x, y: n.y },
        data: { node: n, dim: !!near && !near.has(n.id), active: selected === n.id, hot: hovered === n.id },
        style: { width: n.width, height: n.height },
        draggable: false,
        zIndex: 2,
      })),
    ],
    [shapes, near, selected, hovered],
  );

  const edges = useMemo<Edge[]>(
    () =>
      shapes.edges
        .filter((e) => !e.secondary || (focus && (e.from === focus || e.to === focus)))
        .map((e) => {
          const on = !!focus && (e.from === focus || e.to === focus);
          return { id: `e${e.index}`, source: e.from, target: e.to, type: "routed", data: { edge: e, on, dim: !!focus && !on }, zIndex: on ? 3 : 1, focusable: false };
        }),
    [shapes, focus],
  );

  const part = selected ? graph.parts.find((p) => p.id === selected) : null;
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
  const viewport = useMemo(() => openingViewport(layout.width, size.width, layout.height, size.height), [layout, size]);
  if (!size.width || !size.height) return <div ref={wrap} className="h-full w-full" />;

  return (
    <div ref={wrap} className="h-full w-full">
      <ReactFlow
        className="repo-flow"
        defaultViewport={viewport}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        forceColorMode="light"
        minZoom={0.05}
        maxZoom={2.5}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        edgesFocusable={false}
        onNodeClick={(_, n) => setSelected((s) => (n.type === "box" ? (s === n.id ? null : n.id) : null))}
        onNodeMouseEnter={(_, n) => n.type === "box" && setHovered(n.id)}
        onNodeMouseLeave={() => setHovered(null)}
        onPaneClick={() => setSelected(null)}
        proOptions={{ hideAttribution: true }}
        aria-label={`Architecture diagram of ${owner}/${name}`}
        style={{ background: paperVar("bg") }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.3} color={paperVar("dot")} />
        <Panel position="top-right" className="!m-3">
          <Toolbar viewport={viewport} fit={openingViewport(layout.width, size.width, layout.height, size.height, true)} />
        </Panel>
        <Panel
          position="bottom-right"
          className="!m-3 flex items-center gap-3 rounded-lg border px-3 py-1.5 text-[10.5px]"
          style={{ background: `color-mix(in srgb, ${paperVar("bg")} 88%, white)`, borderColor: paperVar("dot"), color: paperVar("label"), fontFamily: MONO }}
        >
          <span className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="1.4" />
            </svg>
            from the code
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" y1="3" x2="22" y2="3" stroke="currentColor" strokeWidth="1.4" strokeDasharray="4 4" />
            </svg>
            inferred by AI
          </span>
        </Panel>
        {part && (
          <Panel position="top-left" className="!m-3 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-border bg-background/95 p-4 text-foreground shadow-lg backdrop-blur">
            <div className="flex items-start gap-2">
              <h3 className="flex-1 font-medium">{part.label}</h3>
              <button type="button" className="icon-btn -m-1" onClick={() => setSelected(null)} aria-label="Close">
                <X size={15} />
              </button>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{part.description}</p>
            {part.paths.length > 0 && (
              <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-xs">
                {part.paths.map((p) => {
                  const dir = p.endsWith("/");
                  return (
                    <li key={p}>
                      <a
                        className="inline-flex items-center gap-1.5 font-mono text-muted-foreground hover:text-foreground"
                        href={githubUrl(owner, name, sha, p.replace(/\/$/, ""), dir)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                      >
                        {dir ? <Folder className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
                        <span className="truncate">{p}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
