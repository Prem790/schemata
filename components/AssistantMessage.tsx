"use client";

import { Check, ChevronRight, CircleX, Clock, MessageCircle, Sparkles } from "lucide-react";
import * as m from "motion/react-m";
import { useEffect, useState } from "react";
import type { CardState, Turn } from "@/lib/useGenerationStream";
import { progressStep } from "@/lib/progress";
import { DIAGRAM_LABELS } from "@/lib/uml/types";
import type { Breakdown } from "@/lib/generation/timing";
import { AnswerText } from "./AnswerText";
import { DiagramCard } from "./DiagramCard";
import { ProgressSteps } from "./ProgressSteps";
import { VersionActions } from "./ExportMenus";
import { DESIGN_PHRASES, FOLLOW_UP_OPENER, PhaseIcon, fmtSeconds, useRotatingPhrase } from "./shared";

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

      {s.answer && (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm leading-relaxed dark:border-zinc-800 dark:bg-zinc-900">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-500">
            <MessageCircle size={13} />
            Answer about v{s.parentVersionNo} · nothing was redrawn
          </p>
          <AnswerText text={s.answer} />
        </div>
      )}

      {s.error && s.limited && (
        <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Clock size={16} className="mt-0.5 shrink-0" />
          <span>{s.error}</span>
        </div>
      )}

      {s.error && !s.limited && (
        <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <CircleX size={16} className="mt-0.5 shrink-0" />
          <span>{s.error}</span>
        </div>
      )}

      {s.relation === "new_system" && (
        <p className="text-xs text-amber-700 dark:text-amber-500">
          This looks like a different system from the earlier messages, so it was designed from scratch. Start a new chat to keep separate designs apart.
        </p>
      )}

      {s.notices.map((n) => (
        <p key={n} className="text-xs text-amber-700 dark:text-amber-500">
          {n}
        </p>
      ))}

      {s.running && s.spec && s.cards.length > 0 && <ProgressSteps step={progressStep(s)} />}

      {/* While the design is being made the steps above show progress; the per-diagram line starts with drawing. */}
      {s.cards.length > 0 && (s.spec || !s.running) && <StatusLine cards={s.cards} running={s.running} updating={s.relation === "update"} />}

      {s.cards
        .filter((c) => c.phase !== "waiting" || s.spec)
        .map((c) => (
          <m.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
            <DiagramCard
              card={{ ...c, planned: s.plan.find((p) => p.type === c.type)?.mode }}
              canRate={!!turn.versionNo}
              designOpen={statusOf(s)?.label === "design has open problems"}
              title={s.spec?.title}
            />
          </m.div>
        ))}

      {/* Once a saved design is finished: download it whole, or share a read-only link. */}
      {!s.running && turn.versionId && s.cards.some((c) => c.phase === "done") && <VersionActions versionId={turn.versionId} />}

      {!s.running && s.cards.length > 0 && (
        <TimingLine
          summary={`${s.cards.filter((c) => c.phase === "done").length} of ${s.cards.length} diagrams · ${fmtSeconds(s.done?.totalMs ?? elapsed)}`}
          model={s.done?.breakdown?.models.join(", ") || s.model}
          breakdown={s.done?.breakdown}
        />
      )}
    </div>
  );
}

/** The design step, shown like a "thinking" block: live while running, collapsible once done. */
function SpecBlock({ turn, elapsed }: { turn: Turn; elapsed: number }) {
  const s = turn.stream;
  const [open, setOpen] = useState(false);
  // Until the design is back we don't know if this is an update or a new design, so the wording stays neutral.
  const phrase = useRotatingPhrase(DESIGN_PHRASES, s.running && !s.spec, s.parentVersionNo ? FOLLOW_UP_OPENER : undefined);

  if (!s.spec) {
    if (!s.running) return null;
    return (
      <ProgressSteps step={progressStep(s)} detail={s.stage ?? phrase} elapsed={fmtSeconds(elapsed)} />
    );
  }

  const spec = s.spec;
  // A goal is covered when a flow delivers it (listed in "satisfies"), not just because parts are named for it.
  // Designs saved before flows listed goals fall back to the parts named.
  const satisfied = new Set(spec.interactions.flatMap((i) => i.satisfies ?? []));
  const isCovered = (g: (typeof spec.goals)[number]) => (satisfied.size ? satisfied.has(g.id) : g.coveredBy.length > 0);
  const covered = spec.goals.filter(isCovered).length;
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
          {s.relation === "update" ? "Updated" : s.relation === "new_system" ? "New design" : "Designed"}{" "}
          <span className="text-zinc-800 dark:text-zinc-200">{spec.title}</span>
        </span>
        {s.relation === "new_system" && s.parentVersionNo && (
          <span className="shrink-0 text-amber-600">· unrelated to v{s.parentVersionNo}</span>
        )}
        {s.relation === "update" && s.parentVersionNo && (
          <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
            · {s.specChanges.length ? `${s.specChanges.length} change${s.specChanges.length > 1 ? "s" : ""}` : "no design changes"} from v{s.parentVersionNo}
          </span>
        )}
        <span className="shrink-0 text-zinc-500 dark:text-zinc-400">· {fmtSeconds(s.specMs ?? 0)}</span>
        {statusOf(s) && (
          <span className={`shrink-0 ${statusOf(s)!.className}`}>· {statusOf(s)!.label}</span>
        )}
        {(s.specFixed || s.specIssues.length > 0) && (
          <span className={`hidden shrink-0 sm:inline ${s.specIssues.length ? "text-amber-600" : "text-zinc-500 dark:text-zinc-400"}`}>
            · {s.specIssues.length ? `${s.specIssues.length} open issue${s.specIssues.length > 1 ? "s" : ""}` : "auto-corrected"}
          </span>
        )}
        <ChevronRight size={15} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>

      {open && (
        <div className="ml-[7px] mt-3 space-y-4 border-l border-zinc-200 pl-5 text-sm dark:border-zinc-800">
          {s.relation === "update" && s.parentVersionNo && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-zinc-500">Changes from v{s.parentVersionNo}</p>
              {s.specChanges.length ? (
                <ul className="space-y-0.5 font-mono text-xs">
                  {s.specChanges.map((c) => (
                    <li key={c} className={c.startsWith("+") ? "text-emerald-700 dark:text-emerald-500" : c.startsWith("−") ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-500"}>
                      {c}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">The design itself is unchanged; the request was applied to the diagrams.</p>
              )}
              {s.plan.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {s.plan.map((p) => (
                    <li key={p.type}>
                      <span className="font-medium">{DIAGRAM_LABELS[p.type]}</span>:{" "}
                      {p.mode === "reuse" ? "unchanged, kept as is" : p.mode === "new" ? "drawn new" : `updated (${p.reason})`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="leading-relaxed text-zinc-700 dark:text-zinc-300">{spec.summary}</p>

          {spec.requirements && <RequirementsBlock req={spec.requirements} />}

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
            {counts.map(([n, label]) => (
              <span key={label}>
                <span className="font-medium text-zinc-800 dark:text-zinc-200">{n}</span> {label}
              </span>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-500">
              Goals · {covered}/{spec.goals.length} delivered by a flow
            </p>
            <ul className="space-y-1.5">
              {spec.goals.map((g) => (
                <li key={g.id} className="flex gap-2">
                  {isCovered(g) ? <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <CircleX size={14} className="mt-0.5 shrink-0 text-red-500" />}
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

          {s.review && (
            <p className="text-xs text-zinc-500">
              Architect review ({s.review.rounds} round{s.review.rounds > 1 ? "s" : ""} max):{" "}
              {s.review.open.length ? `${s.review.open.length} problem${s.review.open.length > 1 ? "s" : ""} still open (listed below)` : "no open problems"}
            </p>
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

function StatusLine({ cards, running, updating }: { cards: CardState[]; running: boolean; updating: boolean }) {
  const reused = cards.filter((c) => c.result?.mode === "reused").length;
  const n = cards.length - reused;
  const verb = running ? "Drawing" : updating ? "Updated" : "Created";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className="text-zinc-500">
        {n > 0 ? `${verb} ${n} diagram${n > 1 ? "s" : ""}` : "No diagrams needed changes"}
        {reused > 0 && ` · ${reused} unchanged`}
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

/** Footer: how many diagrams and how long it took. (The detailed per-stage timing is recorded for the benchmark, not shown.) */
function TimingLine({ summary }: { summary: string; model?: string | null; breakdown?: Breakdown }) {
  return <p className="text-xs text-zinc-500">{summary}</p>;
}

type Req = NonNullable<NonNullable<Turn["stream"]["spec"]>["requirements"]>;

/** What the design was built to satisfy: the system's role, measurable constraints (with their exact window) and decisions. */
function RequirementsBlock({ req }: { req: Req }) {
  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-800">
      <p className="text-zinc-600 dark:text-zinc-400">
        <span className="font-medium text-zinc-800 dark:text-zinc-200">Role: </span>
        {req.systemRole}
      </p>
      {(req.essentials ?? []).length > 0 && (
        <p className="text-zinc-600 dark:text-zinc-400">
          <span className="font-medium text-zinc-800 dark:text-zinc-200">Essentials: </span>
          {req.essentials.join(", ")}
        </p>
      )}
      {(req.constraints ?? []).length > 0 && (
        <div>
          <p className="mb-1 font-medium text-zinc-500">Constraints</p>
          <ul className="space-y-1.5">
            {(req.constraints ?? []).map((c) => (
              <li key={c.id} className="text-zinc-700 dark:text-zinc-300">
                <span className="font-medium">{c.id}</span> {c.description}: {c.budget}, from <em>{c.startsAt}</em> to <em>{c.endsAt}</em>
                {(c.stages ?? []).length > 0 && <span className="block text-zinc-500">Proposed stages (an assumption): {c.stages.join(" · ")}</span>}
                <span className="block text-zinc-500">On breach: {c.onBreach}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(req.invariants ?? []).length > 0 && (
        <div>
          <p className="mb-1 font-medium text-zinc-500">Must always hold</p>
          <ul className="list-disc space-y-0.5 pl-4 text-zinc-600 dark:text-zinc-400">
            {(req.invariants ?? []).map((i) => (
              <li key={i.id}>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">{i.id}</span> {i.rule}
              </li>
            ))}
          </ul>
        </div>
      )}
      {((req.ambiguities ?? []).length > 0 || (req.assumptions ?? []).length > 0) && (
        <div>
          <p className="mb-1 font-medium text-zinc-500">Assumed (say so in a follow-up to change one)</p>
          <ul className="list-disc space-y-0.5 pl-4 text-zinc-600 dark:text-zinc-400">
            {[...(req.ambiguities ?? [])]
              .sort((a, b) => rank(a.impact) - rank(b.impact))
              .map((d) => (
                <li key={d.question}>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">{d.question}</span> {d.choice}{" "}
                  <span className="text-zinc-500">({d.reason})</span>
                  {d.impact === "high" && <span className="ml-1 text-amber-600">· high impact</span>}
                </li>
              ))}
            {(req.assumptions ?? [])
              .filter((a) => a.impact !== "low")
              .map((a) => (
                <li key={a.statement}>
                  {a.statement} <span className="text-zinc-500">({a.reason})</span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const rank = (impact: string) => (impact === "high" ? 0 : impact === "medium" ? 1 : 2);

/** Whether the design passed review, shown next to its title. Saved versions derive it from their stored issues. */
function statusOf(s: Turn["stream"]): { label: string; className: string } | null {
  const status =
    s.designStatus ??
    (s.specIssues.some((i) => i.startsWith("Review (high)") || !i.startsWith("Review ("))
      ? s.specIssues.length
        ? "open_problems"
        : undefined
      : s.specIssues.length
        ? "warnings"
        : undefined);
  if (status === "validated") return { label: "reviewed, no open problems", className: "text-emerald-600" };
  if (status === "warnings") return { label: "reviewed, minor gaps", className: "text-amber-600" };
  if (status === "open_problems") return { label: "design has open problems", className: "text-red-600" };
  return null;
}
