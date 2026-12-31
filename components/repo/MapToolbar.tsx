"use client";

import { Check, Layers, Maximize, Minimize, Minus, Plus, Search } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { RepoGraph } from "@/lib/repo/graph";
import { findParts } from "@/lib/repo/explore";
import { useStage } from "./stage";

export type MapCommand = "in" | "out" | "fit";
export type Group = { id: string; label: string };

const control = "map-control flex items-center justify-center gap-2 rounded-md border bg-card text-sm font-semibold shadow-sm hover:bg-accent";
const popup = "map-popup absolute bottom-full left-0 z-30 mb-2 max-h-[min(26rem,calc(var(--map-height)-72px))] w-72 max-w-[calc(100vw-3rem)] overflow-auto rounded-xl border bg-popover p-1.5 text-sm shadow-lg";
const row = "block w-full rounded-sm px-2.5 py-2 text-left hover:bg-accent focus-visible:bg-accent";

/** Find a part, fold layers, zoom and full screen. Drawn on the server, so it is there before the interactive map loads. */
export function MapToolbar({ graph, groups, folded, setFolded, run, search, active }: {
  graph: RepoGraph;
  groups: Group[];
  folded: Set<string>;
  setFolded: (next: Set<string>) => void;
  run: (command: MapCommand) => void;
  search: RefObject<HTMLInputElement | null>;
  active: boolean;
}) {
  const { openPart, full, setFull } = useStage();
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [key, setKey] = useState("Ctrl");
  const host = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => (query.trim() ? findParts(graph, query) : []), [query, graph]);
  useEffect(() => {
    if (/mac/i.test(navigator.platform)) setKey("Cmd");
  }, []);
  useEffect(() => {
    if (!query && !menu) return;
    const outside = (e: PointerEvent) => {
      if (host.current?.contains(e.target as Node)) return;
      setQuery("");
      setMenu(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [query, menu]);
  const choose = (id: string) => {
    setQuery("");
    openPart(id, true);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && (query || menu)) {
      e.preventDefault();
      e.stopPropagation();
      setQuery("");
      setMenu(false);
      return;
    }
    if (e.target === search.current) {
      if (e.key === "Enter" && matches.length) {
        e.preventDefault();
        choose(matches[0].id);
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        host.current?.querySelector<HTMLElement>("[data-match]")?.focus();
      }
      return;
    }
    const el = e.target as HTMLElement;
    if (el.hasAttribute("data-match") && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? el.nextElementSibling : el.previousElementSibling;
      (next instanceof HTMLElement ? next : search.current)?.focus();
    }
  };
  const toggle = (id: string) => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    setFolded(next);
  };
  return (
    <div className="map-toolbar" role="group" aria-label="Map controls">
      <div ref={host} className="map-find" onKeyDown={keys}>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            ref={search}
            type="search"
            aria-label="Find a part or file"
            placeholder="Find a part"
            value={query}
            onFocus={() => setMenu(false)}
            onChange={(e) => setQuery(e.target.value)}
            className="map-control w-full rounded-md border border-input bg-card pl-9 pr-2 text-base shadow-sm placeholder:text-muted-foreground sm:text-sm"
          />
          {query.trim() && (
            <div className={popup}>
              {!matches.length && <p className="px-2.5 py-2 text-muted-foreground">No part or file matches</p>}
              {matches.map((m) => (
                <button key={m.id} type="button" data-match="" className={row} onClick={() => choose(m.id)}>
                  <span className="font-semibold">{m.label}</span>
                  {m.main && <span className="block truncate font-mono text-xs text-muted-foreground">{m.main}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" aria-expanded={menu} aria-label="Layers" className={`${control} map-layers px-3`} onClick={() => setMenu(!menu)}>
          <Layers className="size-4" aria-hidden />
          <span className="map-wide">Layers</span>
        </button>
        {menu && (
          <div className={`${popup} flex flex-col`}>
            <div className="min-h-0 overflow-auto">
              <button type="button" className={`${row} font-semibold`} onClick={() => setFolded(new Set(folded.size ? [] : groups.map((g) => g.id)))}>
                {folded.size ? "Show every part" : "Fold every layer"}
              </button>
              {groups.map((g) => (
                <button key={g.id} type="button" role="switch" aria-checked={!folded.has(g.id)} className={`${row} flex items-center justify-between gap-3`} onClick={() => toggle(g.id)}>
                  {g.label}
                  {!folded.has(g.id) && <Check className="size-4 shrink-0" aria-hidden />}
                </button>
              ))}
            </div>
            <p className="mt-1.5 shrink-0 border-t px-2.5 pb-1 pt-2 text-xs text-muted-foreground">Solid arrows were seen in the code. Dashed arrows are inferred.</p>
          </div>
        )}
      </div>
      <span className="map-hint text-sm text-muted-foreground">{active ? "Scroll to zoom. Esc to stop" : `Hold ${key} and scroll to zoom`}</span>
      <div className="map-zoom flex rounded-md border border-input bg-card text-sm font-semibold shadow-sm">
        <button type="button" className="map-control grid w-11 place-items-center rounded-l-md hover:bg-accent" aria-label="Zoom out" onClick={() => run("out")}>
          <Minus className="size-4" aria-hidden />
        </button>
        <button type="button" className="map-control px-2 hover:bg-accent" aria-label="Fit the whole map" onClick={() => run("fit")}>
          Fit
        </button>
        <button type="button" className="map-control grid w-11 place-items-center rounded-r-md hover:bg-accent" aria-label="Zoom in" onClick={() => run("in")}>
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
      <button type="button" className={`${control} map-full px-3`} onClick={() => setFull(!full)} aria-label={full ? "Exit full screen" : "Full screen"}>
        {full ? <Minimize className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />}
        <span className="map-roomy">{full ? "Exit full screen" : "Full screen"}</span>
      </button>
    </div>
  );
}
