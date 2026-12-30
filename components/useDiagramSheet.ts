"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SHEET_PAD, fitScale, openScale, type Size } from "@/lib/diagramSheet";

const clamp = (z: number) => Math.min(4, Math.max(0.1, z));

/**
 * Zooming and moving a drawing inside its card. It opens at a readable size (cropped if it is wide), "Fit" shows all of
 * it, and the point under the pointer stays put while zooming. A plain wheel is left to the page; Ctrl or Cmd with the
 * wheel, a trackpad pinch and two fingers zoom.
 */
export function useDiagramSheet(size: Size | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<"open" | "fit" | number>("open");
  const [area, setArea] = useState<{ w: number; max: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  /** The point of the drawing to keep still, and where it is on the screen, while the scale changes. */
  const anchor = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const pinch = useRef<{ dist: number; scale: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setArea({ w: el.offsetWidth, max: parseFloat(getComputedStyle(el).maxHeight) || 640 });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [size]);

  const open = size && area ? openScale(size, area.w) : 1;
  const fit = size && area ? fitScale(size, { w: area.w, h: area.max }) : 1;
  const scale = zoom === "open" ? open : zoom === "fit" ? fit : zoom;

  const cropped = !!size && !!area && (size.w * scale + SHEET_PAD * 2 > area.w + 1 || size.h * scale + SHEET_PAD * 2 > area.max + 1);

  const zoomTo = useCallback(
    (next: "open" | "fit" | number, at?: { x: number; y: number }) => {
      const el = ref.current;
      if (el && typeof next === "number") {
        const x = at?.x ?? el.clientWidth / 2;
        const y = at?.y ?? el.clientHeight / 2;
        anchor.current = { px: (el.scrollLeft + x) / scale, py: (el.scrollTop + y) / scale, x, y };
      }
      setZoom(typeof next === "number" ? clamp(next) : next);
    },
    [scale],
  );

  useLayoutEffect(() => {
    const el = ref.current;
    const a = anchor.current;
    anchor.current = null;
    if (!el || !a) return;
    el.scrollLeft = a.px * scale - a.x;
    el.scrollTop = a.py * scale - a.y;
  }, [scale]);

  // Zoom gestures have to stop the browser's own, which React's passive listeners can't.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const point = (x: number, y: number) => {
      const r = el.getBoundingClientRect();
      return { x: x - r.left, y: y - r.top };
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(scale * Math.exp(-e.deltaY / 300), point(e.clientX, e.clientY));
    };
    const onTouch = (e: TouchEvent) => {
      if (e.touches.length !== 2) return void (pinch.current = null);
      e.preventDefault();
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
      pinch.current ??= { dist, scale };
      zoomTo(pinch.current.scale * (dist / pinch.current.dist), point((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2));
    };
    const onEnd = () => (pinch.current = null);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouch, { passive: false });
    el.addEventListener("touchmove", onTouch, { passive: false });
    el.addEventListener("touchend", onEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouch);
      el.removeEventListener("touchmove", onTouch);
      el.removeEventListener("touchend", onEnd);
    };
  }, [scale, zoomTo]);
  /** Dragging with a mouse or pen. A finger scrolls by itself. */
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const end = () => {
    drag.current = null;
    setDragging(false);
  };
  const view = {
    ref,
    tabIndex: 0,
    "data-dragging": dragging,
    "data-movable": cropped,
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      const el = e.currentTarget;
      drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
      el.setPointerCapture(e.pointerId);
      setDragging(true);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      e.currentTarget.scrollLeft = d.left - (e.clientX - d.x);
      e.currentTarget.scrollTop = d.top - (e.clientY - d.y);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      const move: Record<string, [number, number]> = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] };
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "+" || e.key === "=") zoomTo(scale * 1.25);
      else if (e.key === "-") zoomTo(scale * 0.8);
      else if (e.key === "0") zoomTo("fit");
      else if (e.key === "Escape") el.blur();
      else if (move[e.key]) el.scrollBy(...move[e.key]);
      else return;
      e.preventDefault();
    },
  };
  return { view, scale, zoomTo, cropped, isFit: Math.abs(scale - fit) < 0.005, canFit: open - fit > 0.005 };
}
