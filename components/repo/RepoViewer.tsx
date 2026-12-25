"use client";

import { Check, Download, Link2, Maximize, Minimize } from "lucide-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { track } from "@/lib/analytics/client";
import { frame } from "@/lib/repo/viewport";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { paperCss } from "@/lib/repo/palette";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type CanvasProps = { initialPart?:string; embedded?: boolean; graph: RepoGraph; layout: RepoLayout; owner: string; name: string; sha: string };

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
  const pendingPart = useRef<string | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const [Canvas, setCanvas] = useState<ComponentType<CanvasProps> | null>(null);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const slug = `${props.owner}-${props.name}`.replace(/[^A-Za-z0-9._-]/g, "-");

  useEffect(() => {
    if (!props.embedded) track("repo_viewed", { repo: `${props.owner}/${props.name}` });
    let cancelled = false;
    const region = box.current!;
    let loading = false;
    let idle: number | undefined;
    const load = () => {
      if (loading) return;
      loading = true;
      import("./RepoCanvas").then(m => {
        if (!cancelled) setCanvas(() => m.default);
      }).catch(() => { loading = false; });
    };
    // Give the SVG a paint and avoid competing with initial hydration.
    const touch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    const timer = touch ? undefined : window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(load, {timeout:3000});
      else load();
    }, 1800);
    // On touch devices wait for intent. Keep the first requested part across the import.
    const inspect = (event: Event) => {
      if (!region.querySelector("svg[aria-label='Architecture diagram']")) return;
      const id = (event as CustomEvent<string>).detail;
      if (props.graph.parts.some(p=>p.id===id)) pendingPart.current=id;
      load();
    };
    window.addEventListener("repo-inspect",inspect);
    const events = touch ? ["focusin"] : ["pointerenter","focusin","wheel"];
    for (const event of events) region.addEventListener(event, load, {passive:true});
    window.addEventListener("keydown",load);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      for (const event of events) region.removeEventListener(event,load);
      window.removeEventListener("keydown",load);
      window.removeEventListener("repo-inspect",inspect);
    };
  }, [props.owner, props.name, props.embedded, props.graph]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const title = `${props.owner}/${props.name}`;
  const download = async (format: "png" | "svg" | "mmd") => {
    try {
      const {repoSvg,repoMermaid}=await import("@/lib/repo/export");
      const svg = repoSvg(props.graph, props.layout, title, { theme: box.current?.closest(".dark") ? "dark" : "light" });
      if (format === "svg") save(`${slug}.svg`, new Blob([svg], { type: "image/svg+xml" }));
      else if (format === "png") save(`${slug}.png`, await toPng(svg));
      else save(`${slug}.mmd`, new Blob([repoMermaid(props.graph)], { type: "text/plain" }));
      track("export_downloaded", { format: `.${format}`, surface: "repo" });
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
        {Canvas ? <Canvas {...props} initialPart={pendingPart.current} /> : <div
          onClick={event=>{
            const part=(event.target as Element).closest("[data-repo-part]")?.getAttribute("data-repo-part");
            window.dispatchEvent(new CustomEvent("repo-inspect",{detail:part}));
          }}
          className="flex h-full overflow-auto" style={{ containerType: "size", scrollbarWidth: "none", padding: `${frame.top}px ${frame.side}px ${frame.bottom}px` }}>{children}</div>}
      </div>
    </div>
  );
}
