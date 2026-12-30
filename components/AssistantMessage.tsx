"use client";

import { Check, ChevronRight, CircleAlert } from "lucide-react";
import * as m from "motion/react-m";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { packRows, svgSize } from "@/lib/diagramSheet";
import { diagramName, durationText, statusText } from "@/lib/progress";
import { assumptionsOf, changeText, openIssues } from "@/lib/replyText";
import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";
import type { CardState, Turn } from "@/lib/useGenerationStream";
import { AnswerText } from "./AnswerText";
import { DiagramCard } from "./DiagramCard";
import { DesignDownload, ShareButton } from "./ExportMenus";
import { StatusLine, TextSkeleton } from "./ReplyProgress";
import { Button } from "./ui/button";

type Retry = (prompt: string, types: DiagramType[]) => void;

/**
 * One reply. While it is being made: a status line, two lines of text and a frame for each diagram. Then: what was
 * designed or changed and how long it took, problems (only if there are any), the diagrams, and what was assumed.
 */
export function AssistantMessage({ turn, onRetry }: { turn: Turn; onRetry?: Retry }) {
  const s = turn.stream;
  const spec = s.spec;
  const time = !s.running && s.done ? `Finished in ${durationText(s.done.totalMs)}.` : null;
  const again = onRetry && (() => onRetry(turn.prompt, turn.types));
  const issues = openIssues(s.specIssues);
  const assumed = spec ? assumptionsOf(spec) : [];
  const drawn = s.cards.some((c) => c.phase === "done");

  if (s.answer)
    return (
      <div className="max-w-[75ch] space-y-2">
        <AnswerText text={s.answer} />
        <p className="text-sm text-muted-foreground">
          About version {s.parentVersionNo}. Nothing was redrawn. {time}
        </p>
      </div>
    );

  return (
    <div className="space-y-5">
      {s.running && <StatusLine text={statusText(s)} startedAt={turn.startedAt} />}

      {spec ? (
        <p className="max-w-[90ch]">
          <strong className="font-semibold">{s.relation === "update" ? changeText(s.specChanges) || "The design is the same; only the diagrams changed." : `${spec.title}.`}</strong>{" "}
          {s.relation !== "update" && spec.summary} {time && <span className="text-muted-foreground">{time}</span>}
        </p>
      ) : s.running ? (
        <TextSkeleton />
      ) : null}

      {s.error ? (
        <Note tone={s.limited ? "warning" : "destructive"} action={s.limited ? undefined : again}>
          {s.error}
        </Note>
      ) : !spec && !s.running ? (
        <Note tone="warning" action={again}>
          Stopped before the design was ready.
        </Note>
      ) : null}

      {s.relation === "new_system" && (
        <Note tone="warning">This looks like a different system, so it was designed from scratch. Start a new design to keep the two apart.</Note>
      )}
      {s.notices.map((n) => (
        <Note key={n} tone="warning">
          {n}
        </Note>
      ))}
      {!s.running && issues.length > 0 && (
        <Note tone="warning" title={issues.length > 1 ? `${issues.length} things still to sort out in this design` : "Still to sort out in this design"}>
          <ul className="list-disc space-y-1 pl-4">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </Note>
      )}

      {(spec || s.running) && (
        <Cards
          // Before the server has listed them, one frame for each diagram asked for.
          cards={s.cards.length ? s.cards : turn.types.map((type) => ({ id: type, type, phase: "waiting" }))}
          running={s.running}
          canRate={!!turn.versionNo}
          title={spec?.title ?? "diagram"}
          onRetry={onRetry && ((type) => onRetry(`Draw the ${diagramName(type).toLowerCase()} again.`, [type]))}
        />
      )}

      {!s.running && assumed.length > 0 && (
        <div className="max-w-[90ch] text-sm">
          {assumed.length === 1 ? (
            <p>
              <strong className="font-semibold">Assumed:</strong> {assumed[0]} <span className="text-muted-foreground">Reply to change it.</span>
            </p>
          ) : (
            <>
              <p>
                <strong className="font-semibold">Assumed</strong> <span className="text-muted-foreground">Reply to change any of these.</span>
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-secondary-foreground">
                {assumed.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {spec && !s.running && <DesignDetails turn={turn} />}

      {!s.running && turn.versionId && drawn && (
        <div className="flex flex-wrap gap-2">
          <DesignDownload versionId={turn.versionId} className="font-semibold max-md:h-11" />
          <ShareButton versionId={turn.versionId} className="font-semibold max-md:h-11 sm:hidden" />
        </div>
      )}
    </div>
  );
}

function Note({ tone, title, action, children }: { tone: "warning" | "destructive"; title?: string; action?: () => void; children: React.ReactNode }) {
  const bad = tone === "destructive";
  return (
    <div role={bad ? "alert" : undefined} className={`flex max-w-[90ch] flex-wrap items-start gap-3 rounded-xl border bg-card px-4 py-3 text-sm ${bad ? "border-destructive/40" : "border-warning/40"}`}>
      <CircleAlert className={`mt-0.5 size-4 shrink-0 ${bad ? "text-destructive" : "text-warning"}`} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="mb-1 font-semibold">{title}</p>}
        {children}
      </div>
      {action && (
        <Button variant="secondary" className="font-semibold max-md:h-11" onClick={action}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** The diagrams: one under the other, and two side by side where both can be read at that width. */
function Cards({ cards, running, canRate, title, onRetry }: { cards: CardState[]; running: boolean; canRate: boolean; title: string; onRetry?: (t: DiagramType) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.offsetWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const widths = useMemo(() => cards.map((c) => (c.result?.svg ? (svgSize(c.result.svg)?.w ?? null) : null)), [cards]);
  // Cards keep their places while the reply is being drawn.
  const rows = running ? cards.map((_, i) => [i]) : packRows(widths, width);
  // One flat list on a 12-column grid, so a card is never taken down and put back when it moves up beside another.
  const span = new Map<number, number>();
  for (const [a, b] of rows) {
    if (b === undefined) span.set(a, 12);
    else {
      const left = Math.min(8, Math.max(4, Math.round((widths[a]! / (widths[a]! + widths[b]!)) * 12)));
      span.set(a, left);
      span.set(b, 12 - left);
    }
  }
  return (
    <div ref={ref} className="grid grid-cols-12 items-start gap-4">
      {cards.map((c, i) => (
        <m.div key={c.type} className="min-w-0" style={{ gridColumn: `span ${span.get(i) ?? 12}` }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
          <DiagramCard card={c} canRate={canRate} title={title} onRetry={onRetry && (() => onRetry(c.type))} />
        </m.div>
      ))}
    </div>
  );
}

/** What the design was built from: goals, limits, and what changed since the version before. Closed until asked for. */
function DesignDetails({ turn }: { turn: Turn }) {
  const s = turn.stream;
  const spec = s.spec!;
  const req = spec.requirements;
  // A goal is covered when a flow delivers it (listed in "satisfies"), not just because parts are named for it.
  // Designs saved before flows listed goals fall back to the parts named.
  const satisfied = new Set(spec.interactions.flatMap((i) => i.satisfies ?? []));
  const isCovered = (g: (typeof spec.goals)[number]) => (satisfied.size ? satisfied.has(g.id) : g.coveredBy.length > 0);
  const group = "text-sm [&>h2]:mb-1 [&>h2]:font-semibold";
  const list = "list-disc space-y-1 pl-4 text-secondary-foreground";
  return (
    <details className="group max-w-[90ch]">
      <summary className="flex w-fit list-none items-center gap-1 rounded-md text-sm font-semibold text-muted-foreground hover:text-foreground max-md:min-h-11 [&::-webkit-details-marker]:hidden">
        Design details <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="mt-3 space-y-5 rounded-2xl border bg-card p-4 sm:p-5">
        {s.relation === "update" && (
          <div className={group}>
            <h2>Changes from version {s.parentVersionNo}</h2>
            <p className="text-secondary-foreground">{spec.summary}</p>
            {s.plan.length > 0 && (
              <ul className={`mt-1 ${list}`}>
                {s.plan.map((p) => (
                  <li key={p.type}>
                    {DIAGRAM_LABELS[p.type]}: {p.mode === "reuse" ? "unchanged, kept as it was" : p.mode === "new" ? "drawn new" : `updated (${p.reason})`}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {req?.systemRole && (
          <div className={group}>
            <h2>What we are building</h2>
            <p className="text-secondary-foreground">{req.systemRole}</p>
          </div>
        )}
        {spec.goals.length > 0 && (
          <div className={group}>
            <h2>Goals</h2>
            <ul className="space-y-1.5">
              {spec.goals.map((g) => (
                <li key={g.id} className="flex gap-2">
                  {isCovered(g) ? (
                    <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  ) : (
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  )}
                  <span>
                    {g.description}
                    <span className="block text-xs text-muted-foreground">{isCovered(g) ? g.coveredBy.join(", ") : "No flow delivers this yet"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!!req?.constraints?.length && (
          <div className={group}>
            <h2>Limits</h2>
            <ul className={list}>
              {req.constraints.map((c) => (
                <li key={c.id}>
                  {c.description}: {c.budget}, from {c.startsAt} to {c.endsAt}.{c.onBreach ? ` If missed: ${c.onBreach}` : ""}
                  {!!c.stages?.length && <span className="block text-muted-foreground">Suggested split: {c.stages.join(", ")}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!!req?.invariants?.length && (
          <div className={group}>
            <h2>Must always hold</h2>
            <ul className={list}>
              {req.invariants.map((i) => (
                <li key={i.id}>{i.rule}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
