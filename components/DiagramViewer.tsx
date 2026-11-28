"use client";

import { Download, ExternalLink, Maximize, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { download } from "./shared";

/** Full-screen viewer: fit, zoom, 100%, drag or scroll to pan. Esc closes; + / - / 0 zoom. */
export function DiagramViewer({ src, svg, name, title, onClose }: { src: string; svg: string; name: string; title: string; onClose: () => void }) {
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const fitScale = () => {
    const area = areaRef.current;
    if (!area || !natural) return 1;
    return Math.min((area.clientWidth - 48) / natural.w, (area.clientHeight - 48) / natural.h, 1);
  };
  const current = zoom === "fit" ? fitScale() : zoom;
  const step = (factor: number) => setZoom(Math.min(4, Math.max(0.1, current * factor)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") step(1.25);
      else if (e.key === "-") step(0.8);
      else if (e.key === "0") setZoom(1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  });

  const onPointerDown = (e: React.PointerEvent) => {
    const el = areaRef.current;
    if (!el || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const el = areaRef.current;
    if (!el || !drag.current) return;
    el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.top - (e.clientY - drag.current.y);
  };
  const onPointerUp = () => (drag.current = null);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/60 p-2 sm:p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="flex flex-1 flex-col overflow-hidden rounded-xl bg-white text-zinc-900 shadow-2xl dark:bg-zinc-900 dark:text-zinc-100" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-1 border-b border-zinc-200 py-1.5 pl-4 pr-1.5 dark:border-zinc-800">
          <h2 className="mr-auto truncate text-sm font-medium">{title}</h2>
          <button className="icon-btn" onClick={() => step(0.8)} title="Zoom out (−)" aria-label="Zoom out">
            <Minus size={16} />
          </button>
          <button className="min-w-12 rounded-md px-1 py-1 text-xs tabular-nums hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => setZoom(1)} title="Actual size (0)">
            {Math.round(current * 100)}%
          </button>
          <button className="icon-btn" onClick={() => step(1.25)} title="Zoom in (+)" aria-label="Zoom in">
            <Plus size={16} />
          </button>
          <button className="icon-btn" onClick={() => setZoom("fit")} title="Fit to screen" aria-label="Fit to screen">
            <Maximize size={15} />
          </button>
          <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
          <a className="icon-btn" href={src} target="_blank" rel="noreferrer" title="Open in new tab" aria-label="Open in new tab">
            <ExternalLink size={15} />
          </a>
          <button className="icon-btn" onClick={() => download(`${name}.svg`, svg, "image/svg+xml")} title="Download SVG" aria-label="Download SVG">
            <Download size={15} />
          </button>
          <button className="icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close">
            <X size={17} />
          </button>
        </header>
        <div
          ref={areaRef}
          className="flex-1 cursor-grab overflow-auto bg-white p-6 active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <img
            src={src}
            alt={title}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={natural ? { width: natural.w * current, height: natural.h * current, maxWidth: "none" } : undefined}
            className="mx-auto block select-none"
          />
        </div>
      </div>
    </div>
  );
}
