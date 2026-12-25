"use client";
import { track } from "@/lib/analytics/client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Code2, FileText, Folder, Focus, X } from "lucide-react";
import type { RepoGraph, RepoPart } from "@/lib/repo/graph";
import { githubUrl, repoPagePath } from "@/lib/repo/names";

type Props = { embedded?: boolean;
  owner: string; name: string; sha: string; graph: RepoGraph; part: RepoPart;
  focused: boolean; toggleFocus: () => void; close: () => void; navigate: (id:string) => void;
};

export function PartInspector({embedded,owner,name,sha,graph,part,focused,toggleFocus,close,navigate}: Props) {
  const [preview,setPreview] = useState(false);
  const [code,setCode] = useState<string|null>();
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (opened.current === part.id) return;
    opened.current = part.id;
    track("inspector_opened", {has_evidence: graph.edges.some(e => (e.from === part.id || e.to === part.id) && !!e.evidence)});
  }, [part.id, graph]);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus({preventScroll:true}); },[]);
  useEffect(() => {
    if (!preview || code !== undefined) return;
    const ctrl = new AbortController();
    const q = new URLSearchParams({owner,name,sha,part:part.id});
    fetch("/api/repos/preview?"+q,{signal:ctrl.signal}).then(async (r) => {
      const data = r.ok ? await r.json() : null;
      if (!ctrl.signal.aborted) setCode(data?.text ?? null);
    }).catch(() => { if (!ctrl.signal.aborted) setCode(null); });
    return () => ctrl.abort();
  },[preview,code,owner,name,sha,part.id]);
  const link = (file:string,line?:number) => githubUrl(owner,name,sha,file.replace(/\/$/,""),file.endsWith("/")) + (line ? "#L"+line : "");
  const paths = [...new Set([...(part.main ? [part.main] : []),...part.paths])];
  const group = graph.groups.find((g) => g.id===part.group);
  return (
    <aside ref={panel} tabIndex={-1} aria-label="Component inspector"
      className="absolute inset-x-0 bottom-0 z-30 flex max-h-[52%] flex-col rounded-t-2xl border bg-background text-foreground shadow-xl outline-none sm:inset-y-3 sm:left-auto sm:right-3 sm:max-h-none sm:w-[350px] sm:rounded-xl">
      <header className="flex items-center gap-2 border-b p-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{group?.label}</p>
          <h2 className="break-words text-sm font-semibold">{part.label}</h2>
          {embedded ? <a target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline" href={repoPagePath(owner,name)+"#ask="+encodeURIComponent(part.id)}>Ask on Schemata ↗</a> : <button className="text-xs text-primary underline" onClick={()=>window.dispatchEvent(new CustomEvent("repo-ask",{detail:part.label}))}>Ask about this part</button>}
        </div>
        <button onClick={toggleFocus} aria-pressed={focused} className="flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"><Focus size={14}/>{focused ? "Exit focus" : "Focus"}</button>
        <button className="rounded-md p-2 hover:bg-muted" aria-label="Close" onClick={close}><X size={16}/></button>
      </header>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 text-xs leading-relaxed">
        <p className="text-sm">{part.description}</p>
        {paths.length > 0 && <section>
          <h3 className="mb-1 font-semibold">Source <span className="font-mono font-normal text-muted-foreground">@ {sha.slice(0,7)}</span></h3>
          <ul className="max-h-32 overflow-auto">
            {paths.map((p) => <li key={p}><a href={link(p)} target="_blank" rel="noopener noreferrer" className="flex gap-2 py-1 font-mono hover:underline">
              {p.endsWith("/") ? <Folder size={14} className="shrink-0"/> : <FileText size={14} className="shrink-0"/>}
              <span className="break-all">{p}</span>
            </a></li>)}
          </ul>
          {part.main && <button aria-expanded={preview} className="mt-2 flex items-center gap-1.5 rounded-md border px-2 py-1.5 font-medium hover:bg-muted" onClick={()=>setPreview(!preview)}><Code2 size={15}/>{preview ? "Hide code" : "Preview code"}</button>}
          {preview && <div className="mt-2" aria-live="polite">
            {code === undefined ? "Loading source..." : code === null ? "Preview unavailable. Open the source on GitHub." :
              <><div className="text-muted-foreground">First {code.split("\n").length} lines</div>
              <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-5 text-slate-100"><code>{code}</code></pre></>}
          </div>}
        </section>}
        {(["from","to"] as const).map((side) => {
          const edges = graph.edges.filter((e) => e[side] === part.id);
          return <section key={side}>
            <h3 className="mb-1 flex items-center gap-2 font-semibold">{side==="from" ? <ArrowUpRight size={15}/> : <ArrowDownLeft size={15}/>}
              {side==="from" ? "Outgoing" : "Incoming"} ({edges.length})</h3>
            {!edges.length && <p className="text-muted-foreground">No recorded connections</p>}
            {edges.map((e) => {
              const other = graph.parts.find((p) => p.id === (side==="from" ? e.to : e.from));
              if (!other) return null;
              const ev=e.evidence;
              return <div key={other.id} className="border-b py-2 last:border-b-0">
                <button className="block w-full text-left font-medium hover:underline" onClick={()=>navigate(other.id)}>
                  {side==="from" ? <>{e.label} <strong>{other.label}</strong></> : <><strong>{other.label}</strong> &middot; {e.label}</>}
                </button>
                <details className="mt-1 text-muted-foreground">
                  <summary className="cursor-pointer">{e.source==="code" ? "Code evidence" : e.source==="inferred" ? "Inferred" : "Evidence unavailable"}{e.secondary && " / Additional link"}</summary>
                  {e.source==="inferred" && <p>Inferred relationship. No direct call verified.</p>}
                  {e.weight && <p>{e.weight} import {e.weight===1?"link":"links"}. Imports identify a dependency. Execution order is unverified.</p>}
                  {ev ? <div className="break-all">
                    {ev.kind === "call" ? "Call site " : ev.kind === "interface" ? "Interface " : "Import " }
                    <a className="underline" target="_blank" rel="noopener noreferrer" href={link(ev.file,ev.line)}>{ev.file}{ev.line && "#L"+ev.line}</a>
                    {ev.via && <> imports <a className="underline" target="_blank" rel="noopener noreferrer" href={link(ev.via)}>{ev.via}</a>, which</>}
                    {ev.target && <> imports <a className="underline" target="_blank" rel="noopener noreferrer" href={link(ev.target)}>{ev.target}</a></>}
                  </div> : !e.weight && e.source==="code" && <p>No source location was stored for this connection.</p>}
                </details>
              </div>;
            })}
          </section>;
        })}
      </div>
    </aside>
  );
}
