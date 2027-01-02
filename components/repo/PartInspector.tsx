"use client";

import { ArrowDownLeft, ArrowUpRight, Code2, FileText, Folder, Focus, MessageCircleQuestion } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics/client";
import type { RepoEdge } from "@/lib/repo/graph";
import { repoPagePath } from "@/lib/repo/names";
import { layerForKind, paperVar } from "@/lib/repo/palette";
import { FileLink } from "./panel/parts";
import { useStage } from "./stage";

/** The open part: what it does, its files and its connections with their evidence. In the panel, or over an embedded map. */
export function PartDetails() {
  const { graph, owner, name, sha, part: id, embedded, focused, setFocused, look, openPart, askAbout, showMap } = useStage();
  const part = graph.parts.find((p) => p.id === id);
  const [preview, setPreview] = useState(false);
  const [code, setCode] = useState<string | null>();
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!part || opened.current === part.id) return;
    opened.current = part.id;
    track("inspector_opened", { has_evidence: graph.edges.some((e) => (e.from === part.id || e.to === part.id) && !!e.evidence) });
  }, [part, graph]);
  useEffect(() => {
    if (!preview || code !== undefined || !part) return;
    const ctrl = new AbortController();
    fetch(`/api/repos/preview?${new URLSearchParams({ owner, name, sha, part: part.id })}`, { signal: ctrl.signal })
      .then(async (r) => {
        const data = r.ok ? await r.json() : null;
        if (!ctrl.signal.aborted) setCode(data?.text ?? null);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setCode(null);
      });
    return () => ctrl.abort();
  }, [preview, code, owner, name, sha, part]);
  if (!part) return null;

  const paths = [...new Set([...(part.main ? [part.main] : []), ...part.paths])];
  const group = graph.groups.find((g) => g.id === part.group);
  const layer = group?.layer ?? layerForKind(group?.kind ?? "other");
  return (
    <div className="repo-paper text-sm">
      {group && (
        <span className="inline-block rounded-sm border px-2 py-0.5 text-xs font-semibold" style={{ color: paperVar(layer, "title"), background: paperVar(layer, "area"), borderColor: paperVar(layer, "border") }}>
          {group.label}
        </span>
      )}
      <h2 className="mt-2 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{part.label}</h2>
      <p className="mt-1 text-secondary-foreground">{part.description}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {embedded ? (
          <Button asChild variant="secondary" size="sm">
            <a target="_blank" rel="noopener noreferrer" href={`${repoPagePath(owner, name)}#ask=${encodeURIComponent(part.id)}`}>
              Ask about it on Schemata
            </a>
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" onClick={() => askAbout(part.label)}>
            <MessageCircleQuestion className="size-4" aria-hidden /> Ask about it
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={focused}
          onClick={() => {
            const near = graph.edges.filter((e) => e.from === part.id || e.to === part.id).flatMap((e) => [e.from, e.to]);
            setFocused(!focused);
            look(focused ? [part.id] : [part.id, ...near]);
            showMap();
          }}
        >
          <Focus className="size-4" aria-hidden /> {focused ? "Show the whole map" : "Only its connections"}
        </Button>
      </div>

      {paths.length > 0 && (
        <section>
          <h3 className="mb-1.5 mt-5 font-display text-lg font-semibold tracking-tight">Files</h3>
          <ul className="sm:space-y-1.5">
            {paths.map((p) => (
              <li key={p} className="flex gap-2">
                {p.endsWith("/") ? <Folder className="mt-[15px] size-3.5 sm:mt-1.5 shrink-0 text-muted-foreground" aria-hidden /> : <FileText className="mt-[15px] size-3.5 sm:mt-1.5 shrink-0 text-muted-foreground" aria-hidden />}
                <FileLink path={p} />
              </li>
            ))}
          </ul>
          {part.main && (
            <Button type="button" variant="outline" size="sm" className="mt-3" aria-expanded={preview} onClick={() => setPreview(!preview)}>
              <Code2 className="size-4" aria-hidden /> {preview ? "Hide the code" : "Preview the code"}
            </Button>
          )}
          {preview && (
            <div className="mt-2" aria-live="polite">
              {code === undefined ? (
                <p className="text-muted-foreground">Fetching the file</p>
              ) : code === null ? (
                <p className="text-muted-foreground">No preview for this file. Open it on GitHub.</p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">First {code.split("\n").length} lines</p>
                  <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs">
                    <code>{code}</code>
                  </pre>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {(["from", "to"] as const).map((side) => {
        const edges = graph.edges.filter((e) => e[side] === part.id);
        if (!edges.length) return null;
        return (
          <section key={side}>
            <h3 className="mb-1 mt-5 flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
              {side === "from" ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownLeft className="size-4" aria-hidden />}
              {side === "from" ? "Uses" : "Used by"}
            </h3>
            <ul>
              {edges.map((e) => {
                const other = graph.parts.find((p) => p.id === (side === "from" ? e.to : e.from));
                if (!other) return null;
                return (
                  <li key={other.id} className="border-b last:border-b-0 sm:py-2">
                    <button type="button" className="block min-h-11 w-full text-left hover:underline sm:min-h-6" onClick={() => openPart(other.id, true)}>
                      {side === "from" ? (
                        <>
                          {e.label} <strong className="font-semibold">{other.label}</strong>
                        </>
                      ) : (
                        <>
                          <strong className="font-semibold">{other.label}</strong> {e.label}
                        </>
                      )}
                    </button>
                    <Evidence edge={e} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Evidence({ edge: e }: { edge: RepoEdge }) {
  const ev = e.evidence;
  const heading = e.source === "code" ? "Seen in the code" : e.source === "inferred" ? "Inferred, not seen in the code" : "No evidence recorded";
  if (e.source !== "code" || (!ev && !e.weight)) return <p className="pb-3 text-xs text-muted-foreground sm:pb-0">{heading}</p>;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="py-[13px] sm:py-[3px]">{heading}</summary>
      {!!e.weight && (
        <p>
          {e.weight} import {e.weight === 1 ? "link" : "links"}. An import shows a dependency, not the order things run in.
        </p>
      )}
      {ev && (
        <p className="mt-1 [overflow-wrap:anywhere] [&_a]:py-0">
          {ev.kind === "call" ? "Call site " : ev.kind === "interface" ? "Interface " : "Import "}
          <FileLink path={ev.file} line={ev.line}>
            {ev.file}
            {ev.line && `#L${ev.line}`}
          </FileLink>
          {ev.via && (
            <>
              {" "}
              imports <FileLink path={ev.via} />, which
            </>
          )}
          {ev.target && (
            <>
              {" "}
              imports <FileLink path={ev.target} />
            </>
          )}
        </p>
      )}
    </details>
  );
}
