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
  MiniMap,
  type ReactFlowInstance,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Layers, Minus, Plus, Scan, Search } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type DiagramEdge, type DiagramNode, diagramShapes } from "@/lib/repo/draw";
import { openingViewport } from "@/lib/repo/viewport";
import { FONT, MONO } from "@/lib/repo/export";
import type { Layer, RepoGraph, RepoLayout } from "@/lib/repo/graph";
import dynamic from "next/dynamic";
const PartInspector = dynamic(() => import("./PartInspector").then(m => m.PartInspector), {ssr:false});
import { exploreShapes, findParts } from "@/lib/repo/explore";
import { FILE_GLYPH, ICON, ICON_PATHS, type IconKind } from "@/lib/repo/icons";
import { BOX } from "@/lib/repo/layoutText";
import { paperVar } from "@/lib/repo/palette";

type BandData = { label: string; layer: Layer };
type BoxData = { node: DiagramNode };
type LineData = { edge: DiagramEdge };
const Highlight = createContext<{ focus: string | null; selected: string | null; near: Set<string> | null }>({ focus: null, selected: null, near: null });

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
  const { focus, selected, near } = useContext(Highlight);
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
        borderColor: focus === n.id ? paperVar(n.layer, "title") : paperVar(n.layer, "boxBorder"),
        opacity: near && !near.has(n.id) ? 0.5 : 1,
        boxShadow: selected === n.id ? `0 0 0 3px ${paperVar(n.layer, "border")}` : paperVar("shadow"),
      }}
      title={n.description}
    >
      <Handle type="target" position={Position.Top} className={hidden} />
      <span className="flex max-w-full items-center" style={{ gap: ICON.gap }}>
        <KindIcon kind={n.icon} layer={n.layer} />
        <span className="truncate text-[13px] font-semibold" style={{ color: paperVar("text") }}>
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
  const { focus } = useContext(Highlight);
  if (!data) return null;
  const { edge } = data;
  const on = focus === edge.from || focus === edge.to;
  const dim = !!focus && !on;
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
        interactionWidth={0}
        id={id}
        path={edge.d}
        markerEnd={`url(#${id}-m)`}
        className={on ? "repo-edge-on" : undefined}
        style={{
          stroke: colour,
          strokeWidth: on ? 2.2 : edge.primary ? 1.85 : 1.3,
          strokeDasharray: edge.dashed ? "4 4" : undefined,
          opacity: edge.secondary && !on ? 0 : dim ? 0.18 : 1,
          transition: "opacity 150ms",
        }}
      />
      {l && (
        <g className="pointer-events-none" opacity={edge.secondary && !on ? 0 : dim ? 0.2 : 1}>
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
export default function RepoCanvas({ graph, layout, owner, name, sha, embedded, initialPart }: { initialPart?:string; embedded?:boolean; graph: RepoGraph; layout: RepoLayout; owner: string; name: string; sha: string }) {
  const [selected, setSelected] = useState<string | null>(initialPart ?? null);
  const [hovered, setHovered] = useState<string | null>(null);
  const base = useMemo(() => diagramShapes(graph, layout), [graph, layout]);
  const rf = useRef<ReactFlowInstance | null>(null);
  const beforeSelection = useRef<ReturnType<typeof openingViewport> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query,setQuery] = useState("");
  const [menu,setMenu] = useState(false);
  const [isolate,setIsolate] = useState(false);
  const [overview,setOverview] = useState(false);
  const [folded,setFolded] = useState(new Set<string>());
  const activeGroups = useMemo(() => overview && !selected ? new Set(base.bands.map((b)=>b.id)) : folded, [overview,selected,base,folded]);
  const shapes = useMemo(() => exploreShapes(base,graph,activeGroups,isolate ? selected : null),[base,graph,activeGroups,isolate,selected]);
  const matches = useMemo(()=>query.trim() ? findParts(graph,query) : [],[query,graph]);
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
        data: { node: n },
        focusable: true,
        ariaLabel: n.id.startsWith("group:") ? n.description : n.label,
        ariaRole: "button" as const,
        style: { width: n.width, height: n.height },
        draggable: false,
        zIndex: 2,
      })),
    ],
    [shapes],
  );

  const edges = useMemo<Edge[]>(
    () =>
      shapes.edges.map((edge) => ({
        id: "e" + edge.index, source: edge.from, target: edge.to, type: "routed",
        data: { edge }, zIndex: 1, focusable: false, selectable: false,
      })),
    [shapes],
  );
  const highlight = useMemo(() => ({ focus, selected, near }), [focus, selected, near]);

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
  function reset() {
    setQuery(""); setMenu(false); setHovered(null);
  }
  function close() {
    const id = selected;
    reset(); setSelected(null); setIsolate(false);
    if (id && beforeSelection.current) void rf.current?.setViewport(beforeSelection.current,{duration:180});
    beforeSelection.current=null;
    if (id) requestAnimationFrame(()=>wrap.current?.querySelector<HTMLElement>('[data-id="'+CSS.escape(id)+'"]')?.focus({preventScroll:true}));
  }
  function center(id:string, focusMode:boolean) {
    const node = base.nodes.find((n)=>n.id===id);
    if (!node || !rf.current) return;
    const mobile = window.matchMedia("(max-width: 639px)").matches;
    const width = size.width - (mobile ? 0 : 380);
    const height = size.height * (mobile ? 0.48 : 1);
    const related = new Set([id]);
    if (focusMode) for (const e of graph.edges) {
      if (e.from===id) related.add(e.to);
      if (e.to===id) related.add(e.from);
    }
    const group = base.nodes.filter((n)=>related.has(n.id));
    const left = Math.min(...group.map((n)=>n.x)), top = Math.min(...group.map((n)=>n.y));
    const right = Math.max(...group.map((n)=>n.x+n.width)), bottom = Math.max(...group.map((n)=>n.y+n.height));
    const zoom = Math.max(0.15,Math.min(1.25,(width-32)/(right-left),(height-(mobile ? 120 : 100))/(bottom-top)));
    void rf.current.setViewport({zoom, x:width/2-(left+right)*zoom/2, y:height/2+(mobile ? 44 : 20)-(top+bottom)*zoom/2},{duration:180});
  }
  function toggleGroup(id:string) {
    const next = new Set(activeGroups);
    if (next.has(id)) next.delete(id); else next.add(id);
    setFolded(next); setOverview(false); setSelected(null); setIsolate(false); reset();
  }
  useEffect(() => {
    function inspect(event: Event) {
      const id = (event as CustomEvent<string>).detail;
      if (graph.parts.some(p => p.id === id)) select(id);
    }
    window.addEventListener("repo-inspect", inspect);
    return () => window.removeEventListener("repo-inspect", inspect);
  });
  function select(id:string) {
    if (id.startsWith("group:")) {
      const key=id.slice(6);
      const band=base.bands.find((b)=>b.id===key);
      toggleGroup(key);
      if (band) void rf.current?.setCenter(band.x+band.width/2,band.y+band.height/2,{zoom:1,duration:180});
      return;
    }
    const p=graph.parts.find((item)=>item.id===id);
    if(!p) return;
    if(!selected) beforeSelection.current=rf.current?.getViewport() ?? null;
    reset(); setOverview(false); setSelected(id);
    setFolded((current)=>{ const next=new Set(current); next.delete(p.group); return next; });
    center(id,isolate);
  }
  function keyboard(e:React.KeyboardEvent<HTMLDivElement>) {
    if (e.key==="Escape") {
      e.preventDefault();
      if(menu || query) { reset(); input.current?.focus(); }
      else if(selected) close();
      else input.current?.blur();
      return;
    }
    if (e.target===input.current) {
      if(e.key==="Enter" && matches.length){ e.preventDefault(); select(matches[0].id); }
      if(e.key==="ArrowDown") {e.preventDefault();wrap.current?.querySelector<HTMLButtonElement>("[data-match]")?.focus();}
      return;
    }
    if (e.key==="/" && !e.ctrlKey && !e.metaKey) {e.preventDefault();input.current?.focus();return;}
    const target=e.target as HTMLElement;
    if(target.hasAttribute("data-match") && ["ArrowDown","ArrowUp"].includes(e.key)){
      e.preventDefault();
      const next=e.key==="ArrowDown" ? target.nextElementSibling : target.previousElementSibling;
      (next instanceof HTMLElement ? next : input.current)?.focus();return;
    }
    const box=target.closest<HTMLElement>(".react-flow__node-box");
    if(!box?.dataset.id) return;
    if(e.key==="Enter" || e.key===" ") { e.preventDefault(); e.stopPropagation();select(box.dataset.id); }
    if(["ArrowDown","ArrowUp","ArrowLeft","ArrowRight"].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
      const boxes=Array.from(wrap.current!.querySelectorAll<HTMLElement>(".react-flow__node-box"));
      const offset=e.key==="ArrowUp" || e.key==="ArrowLeft" ? -1 : 1;
      boxes[(boxes.indexOf(box)+offset+boxes.length)%boxes.length]?.focus({preventScroll:true});
    }
  }
  if (!size.width || !size.height) return <div ref={wrap} className="h-full w-full" />;

  return (
    <div ref={wrap} className="relative h-full w-full" onKeyDownCapture={keyboard}>
      <Highlight.Provider value={highlight}>
        <ReactFlow
          className="repo-flow"
          defaultViewport={viewport}
          onInit={(instance)=>{rf.current=instance;}}
          onMoveEnd={(_, view)=>setOverview(view.zoom < 0.62)}
          nodesFocusable
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          forceColorMode="light"
          minZoom={0.05}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          edgesFocusable={false}
          onNodeClick={(_, n) => {if(n.type==="box") {if(selected===n.id) close(); else select(n.id);}}}
          onNodeMouseEnter={(_, n) => n.type === "box" && setHovered(n.id)}
          onNodeMouseLeave={(_, n) => setHovered((id) => id === n.id ? null : id)}
          onPaneClick={close}
          proOptions={{ hideAttribution: true }}
          aria-label={`Architecture diagram of ${owner}/${name}`}
          style={{ background: paperVar("bg") }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={paperVar("dot")} />
          {graph.parts.length >= 20 && size.width >= 900 && !part && <MiniMap pannable zoomable position="bottom-left" style={{width:135,height:85}}/>}
          <Panel position="top-right" className={part && size.width>=600 ? "!mr-[380px] !mt-3" : "!m-3"}>
            <Toolbar viewport={viewport} fit={openingViewport(layout.width, size.width, layout.height, size.height, true)} />
          </Panel>
          <Panel
            position="bottom-right"
            className="!m-3 hidden items-center gap-3 sm:flex rounded-lg border px-3 py-1.5 text-[10.5px]"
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
              inferred
            </span>
          </Panel>
        </ReactFlow>
      </Highlight.Provider>
      <div className={"absolute left-3 z-20 flex items-start gap-1.5 " + (size.width < 600 || (part && size.width < 900) ? "top-14" : "top-3")}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 text-muted-foreground" size={14}/>
          <input ref={input} type="search" aria-label="Search components and files" placeholder="Find a part or file  /" value={query}
            onChange={(e)=>{setQuery(e.target.value);setMenu(false);}}
            onFocus={()=>setMenu(false)}
            className="h-9 w-44 rounded-lg border bg-background pl-8 pr-2 text-xs shadow-sm focus-visible:ring-2 focus-visible:ring-primary"/>
          {query.trim() && <div className="absolute top-10 max-h-56 w-64 overflow-auto rounded-lg border bg-background p-1 text-xs shadow-lg">
            {!matches.length && <p className="p-2">No matching components</p>}
            {matches.map((m)=><button key={m.id} data-match="" className="block w-full rounded-md p-2 text-left hover:bg-muted focus:bg-muted"
              onClick={()=>select(m.id)}>{m.label}<span className="block truncate text-muted-foreground">{m.main}</span></button>)}
          </div>}
        </div>
        <button aria-expanded={menu} className="flex h-9 items-center gap-1.5 rounded-lg border bg-background px-2 text-xs shadow-sm" onClick={()=>{setMenu(!menu);setQuery("");}}>
          <Layers size={14}/> Groups
        </button>
        {menu && <div className="absolute top-10 max-h-60 w-64 overflow-auto rounded-lg border bg-background p-1 text-xs shadow-lg">
          <button className="block w-full rounded-md p-2 text-left font-semibold hover:bg-muted" onClick={()=>{
            const expand=activeGroups.size>0;
            setFolded(new Set(expand ? [] : base.bands.map(b=>b.id)));setOverview(false);setSelected(null);setIsolate(false);reset();
          }}>{activeGroups.size ? "Expand all" : "Collapse all"}</button>
          {base.bands.map(b=><button key={b.id} className="flex w-full justify-between gap-2 rounded-md p-2 text-left hover:bg-muted"
            aria-expanded={!activeGroups.has(b.id)} onClick={()=>toggleGroup(b.id)}>
            {b.label}{activeGroups.has(b.id)?<Plus size={14}/>:<Minus size={14}/>}
          </button>)}
        </div>}
      </div>
      {part && <PartInspector key={part.id} {...{owner,name,sha,graph,part,close,embedded}} navigate={select} focused={isolate}
        toggleFocus={()=>{setIsolate(!isolate);center(part.id,!isolate);}}/>}
    </div>
  );
}
