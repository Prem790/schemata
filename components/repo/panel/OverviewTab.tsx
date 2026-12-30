"use client";

import { ChevronRight, Play } from "lucide-react";
import { readable } from "@/lib/repo/guide";
import { RepoFeedback } from "../RepoFeedback";
import { useStage } from "../stage";
import { CopyButton, FileLink, Prose, sectionTitle } from "./parts";

/** What the repository does, how it works and where to start reading. Part of the server HTML. */
export function OverviewTab({ analysisId }: { analysisId: string }) {
  const { graph, notes, facts, sha, chooseFlow } = useStage();
  const words = (s: string) => readable(graph, s);
  const commands = facts ? [...facts.run.install, ...facts.run.run] : [];
  return (
    <div className="text-sm">
      <p className="text-base">{graph.summary}</p>

      {!!notes?.flows.length && (
        <div className="mt-4 space-y-2">
          {notes.flows.map((f, i) => (
            <button key={i} type="button" className="flex min-h-11 w-full items-center gap-2.5 rounded-lg bg-secondary px-3.5 py-2 text-left font-semibold hover:bg-accent" onClick={() => chooseFlow(i)}>
              <Play className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">{words(f.title)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ))}
        </div>
      )}

      {notes?.howItWorks.length
        ? notes.howItWorks.map((h, i) => (
            <div key={i}>
              <h2 className={sectionTitle}>{words(h.heading)}</h2>
              <ul className="list-disc space-y-1.5 pl-4 text-secondary-foreground marker:text-muted-foreground">
                {h.bullets.map((b, j) => (
                  <li key={j}>
                    <Prose text={b} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        : graph.howItWorks.map((p, i) => (
            <p key={i} className="mt-3 text-secondary-foreground">
              {words(p)}
            </p>
          ))}

      {!!notes?.startHere.length && (
        <>
          <h2 className={sectionTitle}>Start reading here</h2>
          <ul className="space-y-2.5">
            {notes.startHere.map((f) => (
              <li key={f.path}>
                <FileLink path={f.path} />
                <span className="block text-secondary-foreground">{words(f.why)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <details className="mt-6 border-t pt-3">
        <summary className="py-3 font-semibold sm:py-1.5">Run it, stack and entry points</summary>
        <div className="space-y-4 pb-2 pt-2">
          {commands.length > 0 && (
            <div>
              <p className="text-muted-foreground">Check a command before you run it.</p>
              {commands.map((c, i) => (
                <div key={i} className="mt-2 flex items-center justify-between gap-3">
                  <code className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">{c}</code>
                  <CopyButton text={c} label="Copy" />
                </div>
              ))}
            </div>
          )}
          <Facts title="Stack" rows={notes?.stack.map((s) => [s.name, words(s.reason)]) ?? []} />
          <Facts title="Tools" rows={facts?.run.tools.map((t) => [t.name, t.version]) ?? []} />
          <Facts title="Environment variables" rows={facts?.envVars.map((v) => [v.name, ""]) ?? []} code />
          <Facts title="Entry points" rows={facts?.entryPoints.map((e) => [e.name, <FileLink key="f" path={e.file} />]) ?? []} />
          <Facts title="Routes" rows={facts?.routes.map((r) => [`${r.method} ${r.path}`, <FileLink key="f" path={r.file} />]) ?? []} code />
          <Facts title="Words used here" rows={notes?.glossary.map((t) => [t.term, words(t.meaning)]) ?? []} />
        </div>
      </details>

      <div className="mt-4 border-t pt-1">
        <RepoFeedback analysisId={analysisId} />
        <p className="text-xs text-muted-foreground">
          Written by AI from the files at commit <span className="font-mono">{sha.slice(0, 7)}</span>. It can be wrong.
        </p>
      </div>
    </div>
  );
}

function Facts({ title, rows, code }: { title: string; rows: [string, React.ReactNode][]; code?: boolean }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-1 space-y-1">
        {rows.map(([name, value], i) => (
          <li key={i}>
            <span className={code ? "font-mono text-xs [overflow-wrap:anywhere]" : "font-medium"}>{name}</span>
            {value && <span className="block text-muted-foreground">{value}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
