"use client";

import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import dynamic from "next/dynamic";
import { track } from "@/lib/analytics/client";
import type { RepoLayout } from "@/lib/repo/graph";
import { byLayer } from "@/lib/repo/guide";
import { paperCss } from "@/lib/repo/palette";
import { type MapCommand, MapToolbar } from "./MapToolbar";
import type { CanvasProps } from "./RepoCanvas";
import { useStage } from "./stage";

const PartDetails = dynamic(() => import("./PartInspector").then((m) => m.PartDetails), { ssr: false });

/**
 * The map with its controls. The server-drawn SVG (`children`) shows first; the interactive map replaces it once the
 * page is idle, or as soon as someone uses it, so it never slows the first view.
 *
 * The wheel and a finger move the page, not the map: zooming needs Ctrl (Cmd on a Mac), or a click inside the map first.
 */
export function RepoViewer({ layout, children }: { layout: RepoLayout; children: React.ReactNode }) {
  const stage = useStage();
  const { graph, owner, name, embedded, part, lit, camera, full, openPart, closePart, mapRef } = stage;
  const [Canvas, setCanvas] = useState<ComponentType<CanvasProps> | null>(null);
  const [folded, setFolded] = useState(() => new Set<string>());
  const [active, setActive] = useState(false);
  const [hint, setHint] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const loading = useRef(false);
  const hinted = useRef(false);
  const controls = useRef<((command: MapCommand) => void) | null>(null);
  const waiting = useRef<MapCommand | null>(null);
  const groups = useMemo(() => byLayer(graph.groups).filter((g) => layout.groups[g.id] && !(layout.v === 2 && g.layer === "actor")), [graph, layout]);

  const load = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    import("./RepoCanvas")
      .then((m) => setCanvas(() => m.default))
      .catch(() => {
        loading.current = false;
      });
  }, []);

  useEffect(() => {
    if (!embedded) track("repo_viewed", { repo: `${owner}/${name}` });
  }, [embedded, owner, name]);
  useEffect(() => {
    // Touch devices wait for a tap. Elsewhere, load after the first paint and the page's own start-up work.
    if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    let idle: number | undefined;
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(load, { timeout: 3000 });
      else load();
    }, 1800);
    return () => {
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [load]);
  // Anything that changes what the map shows needs the interactive one.
  useEffect(() => {
    if (part || lit || camera?.ids.length || full || folded.size) load();
  }, [part, lit, camera, full, folded, load]);

  const run = (command: MapCommand) => {
    if (controls.current) return controls.current(command);
    waiting.current = command;
    load();
  };
  const ready = useCallback((run: (command: MapCommand) => void) => {
    controls.current = run;
    if (waiting.current) run(waiting.current);
    waiting.current = null;
  }, []);

  useEffect(() => {
    if (!active) return;
    const outside = (e: PointerEvent) => !mapRef.current?.contains(e.target as Node) && setActive(false);
    // A click on empty map leaves the keyboard on the page, so Esc is heard there.
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setActive(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [active, mapRef]);
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(""), 2200);
    return () => clearTimeout(timer);
  }, [hint]);
  const tell = (text: string) => {
    if (hinted.current || active) return;
    hinted.current = true;
    setHint(text);
  };

  // Ctrl (or Cmd) and the wheel never zoom the browser page from here, also over the controls and before the map has loaded.
  // React listens passively, so this needs a listener of its own.
  useEffect(() => {
    const frame = mapRef.current;
    if (!frame) return;
    const stop = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      load();
    };
    frame.addEventListener("wheel", stop, { passive: false, capture: true });
    return () => frame.removeEventListener("wheel", stop, { capture: true });
  }, [mapRef, load]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      search.current?.focus();
    }
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (part || active) e.preventDefault();
    if (part) closePart();
    setActive(false);
  };

  return (
    <div ref={mapRef} className="map-frame" onKeyDown={keys}>
      {/* The map's own colours (light and dark), shared by the interactive map and the server-drawn SVG. */}
      <style dangerouslySetInnerHTML={{ __html: paperCss() }} />
      <div
        className={`repo-paper map-canvas ${active ? "map-active" : ""}`}
        onPointerEnter={(e) => e.pointerType === "mouse" && load()}
        onFocusCapture={load}
        onClickCapture={() => setActive(true)}
        onWheel={(e) => !e.ctrlKey && !e.metaKey && tell(/mac/i.test(navigator.platform) ? "Hold Cmd and scroll to zoom" : "Hold Ctrl and scroll to zoom")}
        onTouchMove={() => tell("Tap the map first, then drag to move it")}
      >
        {Canvas ? (
          <Canvas layout={layout} folded={folded} unfold={(id) => setFolded((old) => new Set([...old].filter((x) => x !== id)))} active={active} onReady={ready} />
        ) : (
          <div
            className="map-still"
            onClick={(e) => {
              load();
              const id = (e.target as Element).closest("[data-repo-part]")?.getAttribute("data-repo-part");
              if (id) openPart(id);
            }}
          >
            {children}
          </div>
        )}
        <p role="status" className={`map-tip ${hint ? "opacity-100" : "opacity-0"}`}>
          {hint}
        </p>
      </div>
      <MapToolbar graph={graph} groups={groups} folded={folded} setFolded={setFolded} run={run} search={search} active={active} />
      {embedded && part && (
        <aside aria-label="Part details" className="map-sheet">
          <button type="button" className="absolute right-3 top-3 grid size-11 place-items-center sm:size-9 rounded-md hover:bg-accent" aria-label="Close" onClick={closePart}>
            <X className="size-4" />
          </button>
          <PartDetails key={part} />
        </aside>
      )}
    </div>
  );
}
