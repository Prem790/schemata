"use client";

import {
  Background,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Panel,
  Position,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { FileText, Folder, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTheme } from "@/components/theme";
import { groupColour } from "@/lib/repo/colours";
import type { RepoGraph, RepoLayout, RepoPart } from "@/lib/repo/graph";
import { githubUrl } from "@/lib/repo/names";

type GroupData = { label: string; colour: string };
type PartData = { part: RepoPart; colour: string; dim: boolean; active: boolean };

function GroupNode({ data }: NodeProps<Node<GroupData>>) {
  return (
    <div className="h-full w-full rounded-xl border" style={{ borderColor: `${data.colour}73`, background: `${data.colour}12` }}>
      <div className="px-3.5 pt-2.5 text-[13px] font-semibold" style={{ color: data.colour }}>
        {data.label}
      </div>
    </div>
  );
}

function PartNode({ data }: NodeProps<Node<PartData>>) {
  return (
    <div
      className="flex h-full w-full items-center justify-center rounded-[9px] border-[1.5px] bg-background px-2 text-center text-[12.5px] leading-tight text-foreground transition-opacity"
      style={{ borderColor: data.colour, opacity: data.dim ? 0.35 : 1, boxShadow: data.active ? `0 0 0 3px ${data.colour}55` : undefined }}
      title={data.part.description}
    >
      <Handle type="target" position={Position.Left} className="!pointer-events-none !opacity-0" />
      <span className="line-clamp-2">{data.part.label}</span>
      <Handle type="source" position={Position.Right} className="!pointer-events-none !opacity-0" />
    </div>
  );
}

const nodeTypes = { area: GroupNode, part: PartNode };

/**
 * The interactive diagram: zoom, pan, fit and full screen; selecting a box animates its arrows and opens a panel with
 * its files. Positions come from the layout computed once by the worker. Every link is built by code.
 */
export default function RepoCanvas({ graph, layout, owner, name, sha }: { graph: RepoGraph; layout: RepoLayout; owner: string; name: string; sha: string }) {
  const { resolved } = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const kindOf = useMemo(() => new Map(graph.groups.map((g) => [g.id, g.kind])), [graph]);
  const touching = useMemo(() => {
    if (!selected) return null;
    const s = new Set([selected]);
    for (const e of graph.edges) if (e.from === selected || e.to === selected) s.add(e.from === selected ? e.to : e.from);
    return s;
  }, [selected, graph]);

  const nodes = useMemo<Node[]>(() => {
    const list: Node[] = [];
    for (const g of graph.groups) {
      const b = layout.groups[g.id];
      if (!b) continue;
      list.push({
        id: `g:${g.id}`,
        type: "area",
        position: { x: b.x, y: b.y },
        data: { label: g.label, colour: groupColour(g.kind) },
        style: { width: b.width, height: b.height },
        selectable: false,
        draggable: false,
        zIndex: 0,
      });
    }
    for (const p of graph.parts) {
      const b = layout.parts[p.id];
      if (!b || !layout.groups[p.group]) continue;
      list.push({
        id: p.id,
        type: "part",
        parentId: `g:${p.group}`,
        position: { x: b.x, y: b.y },
        data: { part: p, colour: groupColour(kindOf.get(p.group) ?? "other"), dim: !!touching && !touching.has(p.id), active: selected === p.id },
        style: { width: b.width, height: b.height },
        draggable: false,
        zIndex: 1,
      });
    }
    return list;
  }, [graph, layout, kindOf, touching, selected]);

  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e, i) => {
        const on = !!selected && (e.from === selected || e.to === selected);
        return {
          id: `e${i}`,
          source: e.from,
          target: e.to,
          label: e.label || undefined,
          type: "smoothstep",
          animated: on,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          style: { strokeWidth: on ? 2 : 1.3, opacity: selected && !on ? 0.2 : 0.85 },
          labelStyle: { fontSize: 11 },
          labelBgStyle: { fillOpacity: 0.85 },
          zIndex: 2,
        };
      }),
    [graph, selected],
  );

  const part = selected ? graph.parts.find((p) => p.id === selected) : null;

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      forceColorMode={resolved}
      fitView
      fitViewOptions={{ padding: 0.12 }}
      minZoom={0.2}
      maxZoom={2.5}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable
      edgesFocusable={false}
      onNodeClick={(_, n) => setSelected((s) => (n.type === "part" ? (s === n.id ? null : n.id) : null))}
      onPaneClick={() => setSelected(null)}
      proOptions={{ hideAttribution: true }}
      aria-label={`Architecture diagram of ${owner}/${name}`}
    >
      <Background gap={20} size={1} />
      <Controls showInteractive={false} position="bottom-left" />
      {part && (
        <Panel position="top-right" className="!m-3 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-border bg-background/95 p-4 shadow-lg backdrop-blur">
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
  );
}
