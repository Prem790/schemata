"use client";

import { Check, Download, Link2, Maximize, Minimize } from "lucide-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { track } from "@/lib/analytics/client";
import { frame } from "@/lib/repo/viewport";
import { repoMermaid, repoSvg } from "@/lib/repo/export";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { paperCss } from "@/lib/repo/palette";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type CanvasProps = { embedded?: boolean; graph: RepoGraph; layout: RepoLayout; owner: string; name: string; sha: string };

function save(filename: string, body: Blob) {
  const url = URL.createObjectURL(body);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** PNG at twice the size, from the same SVG file. */
async function toPng(svg: string): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth * scale;
    canvas.height = img.naturalHeight * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The diagram with its toolbar (download PNG / SVG / Mermaid, copy link, full screen). The server-drawn SVG
 * (`children`) shows first; the interactive canvas replaces it once the page is idle, so it never slows the first view.
 */
export function RepoViewer({ children, ...props }: CanvasProps & { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [Canvas, setCanvas] = useState<ComponentType<CanvasProps> | null>(null);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const slug = `${props.owner}-${props.name}`.replace(/[^A-Za-z0-9._-]/g, "-");

  useEffect(() => {
    track("repo_viewed", { repo: `${props.owner}/${props.name}` });
    let cancelled = false;
    const load = () => import("./RepoCanvas").then((m) => !cancelled && setCanvas(() => m.default));
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const idle = w.requestIdleCallback ? w.requestIdleCallback(load, { timeout: 2500 }) : setTimeout(load, 1200);
    return () => {
      cancelled = true;
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle as number);
      else clearTimeout(idle as ReturnType<typeof setTimeout>);
    };
  }, [props.owner, props.name]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const title = `${props.owner}/${props.name}`;
  const download = async (format: "png" | "svg" | "mmd") => {
    try {
      const svg = repoSvg(props.graph, props.layout, title, { theme: box.current?.closest(".dark") ? "dark" : "light" });
      if (format === "svg") save(`${slug}.svg`, new Blob([svg], { type: "image/svg+xml" }));
      else if (format === "png") save(`${slug}.png`, await toPng(svg));
      else save(`${slug}.mmd`, new Blob([repoMermaid(props.graph)], { type: "text/plain" }));
      track("export_downloaded", { format: `.${format}`, source: "repo" });
    } catch {
      toast.error("Couldn't make that file. Try another format.");
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href.split("#")[0]);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-2">
        <h1 className="mr-auto min-w-0 truncate text-lg font-semibold tracking-tight">{props.owner}/{props.name}</h1>
        <Button variant="outline" size="sm" onClick={copyLink} aria-label={copied ? "Copied" : "Copy link"}>
          {copied ? <Check /> : <Link2 />} <span className="hidden sm:inline">Copy link</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" aria-label="Download">
              <Download /> <span className="hidden sm:inline">Download</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => download("png")}>PNG image</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => download("svg")}>SVG image</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => download("mmd")}>Mermaid (.mmd)</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          size="sm"
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())}
          aria-label={full ? "Exit full screen" : "Full screen"}
        >
          {full ? <Minimize /> : <Maximize />}
        </Button>
      </div>
      {/* The diagram's own colours (light and dark), shared by the canvas and the server-drawn SVG. */}
      <style dangerouslySetInnerHTML={{ __html: paperCss() }} />
      <div
        ref={box}
        className={`repo-paper max-sm:[--repo-head:182px] overflow-hidden rounded-xl border border-border ${full ? "h-screen rounded-none" : "w-full"}`}
        // Reserve the same room before and after loading the interactive canvas.
        style={{
          background: "var(--rp-bg)",
          backgroundImage: "radial-gradient(var(--rp-dot) 1px, transparent 1.1px)",
          backgroundSize: "20px 20px",
          ...(full ? {} : { height: "max(420px, calc(100svh - var(--repo-head, 148px)))" }),
        }}
      >
        {Canvas ? <Canvas {...props} /> : <div className="flex h-full overflow-auto" style={{ containerType: "size", scrollbarWidth: "none", padding: `${frame.top}px ${frame.side}px ${frame.bottom}px` }}>{children}</div>}
      </div>
    </div>
  );
}
