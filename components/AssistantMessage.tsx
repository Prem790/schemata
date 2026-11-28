"use client";

import { Check, ChevronRight, CircleX, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import type { CardState, Turn } from "@/lib/useGenerationStream";
import { DIAGRAM_LABELS } from "@/lib/uml/types";
import { DiagramCard } from "./DiagramCard";
import { PhaseIcon, fmtSeconds } from "./shared";

/** Seconds since `from`, ticking while `active`. */
function useElapsed(from: number, active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now - from;
}

export function AssistantMessage({ turn }: { turn: Turn }) {
  const s = turn.stream;
  const elapsed = useElapsed(turn.startedAt, s.running);

  return (
    <div className="space-y-4">
      <SpecBlock turn={turn} elapsed={elapsed} />

      {s.error && (
        <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <CircleX size={16} className="mt-0.5 shrink-0" />
          <span>{s.error}</span>
        </div>
      )}

      {s.notices.map((n) => (
        <p key={n} className="text-xs text-amber-700 dark:text-amber-500">
          {n}
        </p>
      ))}

      {s.cards.length > 0 && <StatusLine cards={s.cards} running={s.running} />}

      {s.cards
        .filter((c) => c.phase !== "waiting" || s.spec)
        .map((c) => (
          <DiagramCard key={c.id} card={c} />
        ))}

      {!s.running && s.cards.length > 0 && (
        <p className="text-xs text-zinc-500">
          {s.cards.filter((c) => c.phase === "done").length} of {s.cards.length} diagrams · {fmtSeconds(s.done?.totalMs ?? elapsed)}
          {s.model && <span className="font-mono"> · {s.model}</span>}
        </p>
      )}
    </div>
  );
}

/** The design step, shown like a "thinking" block: live while running, collapsible once done. */
function SpecBlock({ turn, elapsed }: { turn: Turn; elapsed: number }) {
  const s = turn.stream;
  const [open, setOpen] = useState(false);

  if (!s.spec) {
    if (!s.running) return null;
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-500">
        <Loader2 size={15} className="animate-spin" />
        <span>Designing the system…</span>
        <span className="tabular-nums text-zinc-400">{fmtSeconds(elapsed)}</span>
      </div>
    );
  }

  const spec = s.spec;
  const covered = spec.goals.filter((g) => g.coveredBy.length > 0).length;
  const counts = [
    [spec.components.length, "components"],
    [spec.externalSystems.length, "external systems"],
    [spec.dataStores.length, "data stores"],
    [spec.dataEntities.length, "entities"],
  ] as const;

  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="group flex max-w-full items-center gap-2 text-left text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200" aria-expanded={open}>
        <Sparkles size={15} className="shrink-0" />
        <span className="min-w-0 truncate">
          Designed <span className="text-zinc-800 dark:text-zinc-200">{spec.title}</span>
        </span>
        <span className="shrink-0 text-zinc-400">· {fmtSeconds(s.specMs ?? 0)}</span>
        {(s.specFixed || s.specIssues.length > 0) && (
          <span className={`hidden shrink-0 sm:inline ${s.specIssues.length ? "text-amber-600" : "text-zinc-400"}`}>
            · {s.specIssues.length ? `${s.specIssues.length} open issue${s.specIssues.length > 1 ? "s" : ""}` : "auto-corrected"}
          </span>
        )}
        <ChevronRight size={15} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>

      {open && (
        <div className="ml-[7px] mt-3 space-y-4 border-l border-zinc-200 pl-5 text-sm dark:border-zinc-800">
          <p className="leading-relaxed text-zinc-700 dark:text-zinc-300">{spec.summary}</p>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
            {counts.map(([n, label]) => (
              <span key={label}>
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{n}</span> {label}
              </span>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-500">
              Goals · {covered}/{spec.goals.length} covered
            </p>
            <ul className="space-y-1.5">
              {spec.goals.map((g) => (
                <li key={g.id} className="flex gap-2">
                  {g.coveredBy.length ? <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <CircleX size={14} className="mt-0.5 shrink-0 text-red-500" />}
                  <span>
                    {g.description}
                    <span className="block text-xs text-zinc-500">{g.coveredBy.join(", ") || "not covered"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {s.specAutoAdded.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-zinc-500">Auto-corrected</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-zinc-600 dark:text-zinc-400">
                {s.specAutoAdded.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          {s.specIssues.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-amber-700 dark:text-amber-500">Open design issues</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-amber-700 dark:text-amber-500">
                {s.specIssues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          )}

          {spec.assumptions.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-zinc-500">Assumptions</p>
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-zinc-600 dark:text-zinc-400">
                {spec.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatusLine({ cards, running }: { cards: CardState[]; running: boolean }) {
  const n = cards.length;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className="text-zinc-500">
        {running ? "Creating" : "Created"} {n} diagram{n > 1 ? "s" : ""}
      </span>
      {cards.map((c) => (
        <span key={c.id} className="inline-flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-400">
          <PhaseIcon card={c} />
          {DIAGRAM_LABELS[c.type]}
        </span>
      ))}
    </div>
  );
}
