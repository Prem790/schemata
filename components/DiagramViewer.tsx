"use client";

import { Download, ExternalLink, Maximize, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { download } from "./shared";

/**
 * Full-screen viewer: fit, zoom, 100%, drag or scroll to pan. Esc closes; + / - / 0 zoom. On touch screens, pinch to
 * zoom and drag to pan; a trackpad pinch (Ctrl + wheel) zooms too. Double-click or double-tap switches between fit
 * and 100%.
 */
export function DiagramViewer({ src, svg, name, title, onClose }: { src: string; svg: string; name: string; title: string; onClose: () => void }) {
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  // Fingers on the screen, for pinch zoom: where each is, and the spread and zoom when the pinch began.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const lastTap = useRef({ at: 0, touch: false });
  const toggleFit = () => setZoom((z) => (z === "fit" ? 1 : "fit"));

  const fitScale = () => {
    const area = areaRef.current;
    if (!area || !natural) return 1;
    return Math.min((area.clientWidth - 48) / natural.w, (area.clientHeight - 48) / natural.h, 1);
  };
  const current = zoom === "fit" ? fitScale() : zoom;
  const clamp = (z: number) => Math.min(4, Math.max(0.1, z));
  const step = (factor: number) => setZoom(clamp(current * factor));
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };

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
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture(e.pointerId);
    // Double-tap (touch): handled here, as touch screens don't reliably send dblclick.
    const touch = e.pointerType === "touch";
    if (touch && pointers.current.size === 1 && e.timeStamp - lastTap.current.at < 300) toggleFit();
    lastTap.current = { at: e.timeStamp, touch };
    if (pointers.current.size === 2) {
      // Second finger down: pinch instead of pan.
      drag.current = null;
      pinch.current = { dist: spread(), zoom: current };
    } else if (pointers.current.size === 1) {
      drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const el = areaRef.current;
    if (!el || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      setZoom(clamp(pinch.current.zoom * (spread() / pinch.current.dist)));
    } else if (drag.current) {
      el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
      el.scrollTop = drag.current.top - (e.clientY - drag.current.y);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    drag.current = null;
  };
  // Trackpad pinch arrives as a wheel event with Ctrl held; plain scrolling still pans.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom((z) => clamp((z === "fit" ? fitScale() : z) * Math.exp(-e.deltaY / 200)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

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
          className="flex-1 cursor-grab touch-none overflow-auto overscroll-contain bg-white p-3 active:cursor-grabbing sm:p-6"
          onDoubleClick={() => !lastTap.current.touch && toggleFit()}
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
