"use client";

import { useEffect, useMemo, useState } from "react";
import { toDrawio } from "@/lib/export/drawio";
import { toMermaid } from "@/lib/export/mermaid";
import { slug } from "@/lib/export/slug";
import type { DiagramType } from "@/lib/uml/types";
import { track } from "@/lib/analytics/client";
import { download } from "./shared";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

type Item = { description?: string; label: string; hint: string; href?: string; onSelect?: () => void };

/** A button with a menu of download choices. */
function Menu({ items, label, className }: { items: Item[]; label: string; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className={className}>
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {items.map((it) => {
          const text = (
            <>
              <span className="min-w-0 flex-1">
                {it.label}
                {it.description && <span className="block text-xs text-muted-foreground">{it.description}</span>}
              </span>
              <span className="text-xs text-muted-foreground">{it.hint}</span>
            </>
          );
          const onSelect = () => {
            it.onSelect?.();
            track("export_downloaded", { format: it.hint, surface: "design" });
            if (it.hint === ".md") track("markdown_exported");
          };
          return (
            <DropdownMenuItem key={it.label} asChild={!!it.href} onSelect={onSelect}>
              {it.href ? <a href={it.href}>{text}</a> : text}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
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
  className,
}: {
  type: DiagramType;
  plantuml: string;
  svg: string | null;
  /** Set once the diagram is saved (needed for PNG). */
  diagramId?: string;
  title: string;
  className?: string;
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
  return <Menu items={items} label="Download" className={className} />;
}

/** Download the whole design (PDF, Markdown, ZIP), under a saved reply. */
export function DesignDownload({ versionId, className }: { versionId: string; className?: string }) {
  const base = `/api/versions/${versionId}/export?format=`;
  return (
    <Menu
      label="Download design"
      className={className}
      items={[
        { label: "PDF", hint: "summary + all diagrams", href: `${base}pdf` },
        { label: "Markdown design doc", hint: ".md", href: `${base}md` },
        { label: "Export for coding agent", description: "The Build Kit: design, diagrams and step-by-step prompts", hint: ".zip", href: `${base}buildkit` },
        { label: "All files", hint: ".zip", href: `${base}zip` },
      ]}
    />
  );
}

/** Opens the dialog that makes, copies and turns off a read-only public link to one version. */
export function ShareButton({ versionId, className }: { versionId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" className={className} onClick={() => setOpen(true)}>
        Share
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">{open && <ShareLink versionId={versionId} />}</DialogContent>
      </Dialog>
    </>
  );
}

function ShareLink({ versionId }: { versionId: string }) {
  const [link, setLink] = useState<string | null | undefined>(undefined); // undefined = loading
  const [busy, setBusy] = useState<"POST" | "DELETE" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = `/api/versions/${versionId}/share`;

  useEffect(() => {
    let live = true;
    fetch(api)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setLink(d.link?.url ?? null))
      .catch(() => live && (setLink(null), setError("Couldn't load the link. Close this and try again.")));
    return () => {
      live = false;
    };
  }, [api]);

  const call = async (method: "POST" | "DELETE") => {
    setBusy(method);
    setError(null);
    try {
      const r = await fetch(api, { method });
      if (!r.ok) throw new Error();
      const d = await r.json();
      setLink(method === "POST" ? d.link.url : null);
      setCopied(false);
    } catch {
      setError(method === "POST" ? "Couldn't make the link. Try again." : "Couldn't turn the link off. Try again.");
    } finally {
      setBusy(null);
    }
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Your browser blocked copying. Select the link and copy it.");
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Share this design</DialogTitle>
        <DialogDescription>
          Anyone with the link can see your request, this version and its diagrams, and download its files, without signing in. They don&apos;t see your other
          versions, other designs or your name.
        </DialogDescription>
      </DialogHeader>
      {link === undefined ? (
        <div role="status" className="skeleton-late">
          <span className="sr-only">Checking for a link</span>
          <div className="h-10 rounded-lg bg-skeleton" />
        </div>
      ) : link ? (
        <div>
          <div className="flex gap-2">
            <input
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 rounded-lg border bg-muted px-3 font-mono text-xs"
              aria-label="Share link"
            />
            <Button size="lg" className="min-w-28" onClick={copy}>
              <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
            </Button>
          </div>
          <Button variant="ghost" className="mt-2 px-2 text-destructive" disabled={!!busy} onClick={() => call("DELETE")}>
            {busy ? "Turning off" : "Turn off link"}
          </Button>
        </div>
      ) : (
        <Button size="lg" disabled={!!busy} onClick={() => call("POST")}>
          {busy ? "Making the link" : "Make a link"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
