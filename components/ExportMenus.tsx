"use client";

import { Check, ChevronDown, Copy, Download, Link2, Loader2, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { toDrawio } from "@/lib/export/drawio";
import { toMermaid } from "@/lib/export/mermaid";
import { slug } from "@/lib/export/slug";
import type { DiagramType } from "@/lib/uml/types";
import { track } from "@/lib/analytics/client";
import { download } from "./shared";

type Item = { description?: string; label: string; hint: string; href?: string; onSelect?: () => void };

/** A small dropdown of download choices. */
function Menu({ items, label, title, compact = false }: { items: Item[]; label: string; title: string; compact?: boolean }) {
  // Where the menu opens: a fixed layer at the button, so a card's clipped edges never cut it off. Icon menus (in a
  // card's top-right corner) line up with the button's right edge, text buttons with their left edge; near the
  // bottom of the screen the menu opens upwards.
  const [at, setAt] = useState<React.CSSProperties | null>(null);
  const open = at !== null;
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (open || !r) return setAt(null);
    const vertical = r.bottom + 48 * items.length + 16 > window.innerHeight ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 };
    const horizontal = compact ? { right: window.innerWidth - r.right } : { left: Math.max(8, Math.min(r.left, window.innerWidth - 340)) };
    setAt({ ...vertical, ...horizontal });
  };
  const setOpen = (v: boolean) => !v && setAt(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : e.type !== "mousedown" || !ref.current?.contains(e.target as Node)) setAt(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);
  const row = "flex w-full items-baseline justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800";
  return (
    <div ref={ref} className="relative">
      {compact ? (
        <button className="icon-btn" onClick={toggle} title={title} aria-label={title} aria-expanded={open}>
          <Download size={15} />
        </button>
      ) : (
        <button
          onClick={toggle}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          <Download size={13} /> {label} <ChevronDown size={12} />
        </button>
      )}
      {at && (
        <div role="menu" style={at} className="fixed z-40 min-w-56 max-w-[calc(100vw-1rem)] rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          {items.map((it) =>
            it.href ? (
              <a
                key={it.label}
                role="menuitem"
                href={it.href}
                className={row}
                onClick={() => {
                  track("export_downloaded", { format: it.hint, surface: "design" });
                  if (it.hint === ".md") track("markdown_exported");
                  setOpen(false);
                }}
              >
                <span>{it.label}{it.description && <span className="block text-xs text-muted-foreground">{it.description}</span>}</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">{it.hint}</span>
              </a>
            ) : (
              <button
                key={it.label}
                role="menuitem"
                className={row}
                onClick={() => {
                  it.onSelect?.();
                  track("export_downloaded", { format: it.hint, surface: "design" });
                  if (it.hint === ".md") track("markdown_exported");
                  setOpen(false);
                }}
              >
                <span>{it.label}</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">{it.hint}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Downloads for one diagram. SVG, PlantUML, Mermaid and draw.io are made right here in the browser from the diagram
 * itself; PNG is rendered by the server, so it's offered once the diagram is saved.
 */
export function DiagramDownloads({
  type,
  plantuml,
  svg,
  diagramId,
  title,
}: {
  type: DiagramType;
  plantuml: string;
  svg: string | null;
  /** Set once the diagram is saved (needed for PNG). */
  diagramId?: string;
  title: string;
}) {
  const name = `${slug(title)}-${type}`;
  const [mermaid, drawio] = useMemo(() => [toMermaid(type, plantuml), toDrawio(type, plantuml)], [type, plantuml]);
  const items: Item[] = [
    ...(diagramId ? [{ label: "PNG image", hint: ".png", href: `/api/diagrams/${diagramId}/export?format=png` }] : []),
    ...(svg ? [{ label: "SVG image", hint: ".svg", onSelect: () => download(`${name}.svg`, svg, "image/svg+xml") }] : []),
    { label: "PlantUML source", hint: ".puml", onSelect: () => download(`${name}.puml`, plantuml, "text/plain") },
    ...(mermaid ? [{ label: "Mermaid", hint: ".mmd", onSelect: () => download(`${name}.mmd`, mermaid, "text/plain") }] : []),
    ...(drawio ? [{ label: "draw.io (editable)", hint: ".drawio", onSelect: () => download(`${name}.drawio`, drawio, "application/xml") }] : []),
  ];
  return <Menu items={items} label="Download" title="Download this diagram" compact />;
}

/** Download the whole design (PDF, Markdown, ZIP) and share it, under a saved answer. */
export function VersionActions({ versionId }: { versionId: string }) {
  const [sharing, setSharing] = useState(false);
  const base = `/api/versions/${versionId}/export?format=`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Menu
        label="Download design"
        title="Download this design"
        items={[
          { label: "PDF", hint: "summary + all diagrams", href: `${base}pdf` },
          { label: "Markdown design doc", hint: ".md", href: `${base}md` },
          { label: "Export for coding agent", description: "Design, diagrams and step-by-step prompts", hint: ".zip", href: `${base}buildkit` },
          { label: "All files", hint: ".zip", href: `${base}zip` },
        ]}
      />
      <button
        onClick={() => setSharing(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        <Share2 size={13} /> Share
      </button>
      {sharing && <ShareDialog versionId={versionId} onClose={() => setSharing(false)} />}
    </div>
  );
}

/** Turn a read-only public link to this design version on or off, and copy it. */
function ShareDialog({ versionId, onClose }: { versionId: string; onClose: () => void }) {
  const [link, setLink] = useState<string | null | undefined>(undefined); // undefined = loading
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = `/api/versions/${versionId}/share`;

  useEffect(() => {
    fetch(api)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setLink(d.link?.url ?? null))
      .catch(() => (setLink(null), setError("Couldn't load the link. Try again.")));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [api, onClose]);

  const call = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(api, { method });
      if (!r.ok) throw new Error();
      const d = await r.json();
      setLink(method === "POST" ? d.link.url : null);
      setCopied(false);
    } catch {
      setError("That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2">
          <Link2 size={16} />
          <h2 id="share-title" className="font-semibold tracking-tight">Share this design</h2>
          <button className="icon-btn ml-auto" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <p className="mt-2 text-sm text-zinc-500">
          Anyone with the link can see your original request, this design version and its diagrams, and download its files, without
          signing in. They don&apos;t see your other versions, other
          chats, or your name. You can turn the link off at any time.
        </p>

        {link === undefined ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-zinc-500">
            <Loader2 size={14} className="animate-spin" /> Loading…
          </div>
        ) : link ? (
          <>
            <div className="mt-4 flex gap-2">
              <input readOnly value={link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-800" aria-label="Share link" />
              <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:opacity-90 dark:bg-zinc-100 dark:text-zinc-900">
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <button disabled={busy} onClick={() => call("DELETE")} className="mt-3 text-xs font-medium text-red-600 hover:underline disabled:opacity-50">
              {busy ? "Turning off…" : "Turn off link"}
            </button>
          </>
        ) : (
          <button
            disabled={busy}
            onClick={() => call("POST")}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} Create link
          </button>
        )}
        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}
      </div>
    </div>
  );
}
