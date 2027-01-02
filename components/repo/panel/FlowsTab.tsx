"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { layerForKind, paperVar } from "@/lib/repo/palette";
import { partLabel, readable, stepEvidence, stepText } from "@/lib/repo/guide";
import { glide, useStage } from "../stage";
import { FileLink } from "./parts";

/** One journey through the code, step by step. The map lights the same route. */
export function FlowsTab() {
  const { graph, notes, flow, flowIndex, chooseFlow, step, goToStep, playing, play } = useStage();
  const list = useRef<HTMLOListElement>(null);
  // Keep the current step in sight inside the panel, without moving the page.
  useEffect(() => {
    const row = list.current?.children[step] as HTMLElement | undefined;
    const box = row?.closest<HTMLElement>(".panel-body");
    if (!playing || !row || !box || box.scrollHeight <= box.clientHeight + 1) return;
    box.scrollTo({ top: row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2, behavior: glide() });
  }, [step, playing]);
  if (!flow) return <p className="text-sm text-muted-foreground">This analysis has no flows.</p>;
  const colour = (id: string) => {
    const part = graph.parts.find((p) => p.id === id);
    const group = graph.groups.find((g) => g.id === part?.group);
    return paperVar(part?.kind === "actor" ? "actor" : (group?.layer ?? layerForKind(group?.kind ?? "other")), "title");
  };
  return (
    <div className="repo-paper text-sm">
      <div className="mb-2 flex items-center gap-3">
        {(notes?.flows.length ?? 0) > 1 ? (
          <select
            aria-label="Flow"
            className="h-11 min-w-0 flex-1 truncate rounded-lg border border-input bg-card px-3 text-base font-semibold sm:text-sm"
            value={flowIndex}
            onChange={(e) => chooseFlow(Number(e.target.value))}
          >
            {notes?.flows.map((f, i) => (
              <option key={i} value={i}>
                {readable(graph, f.title)}
              </option>
            ))}
          </select>
        ) : (
          <h2 className="min-w-0 flex-1 pl-1 text-lg font-semibold tracking-tight">{readable(graph, flow.title)}</h2>
        )}
        <Button type="button" variant="outline" className="h-11 w-24" onClick={() => play(!playing)}>
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />} {playing ? "Pause" : "Play"}
        </Button>
      </div>
      <ol ref={list} className="relative space-y-0.5">
        {flow.steps.map((s, i) => {
          const now = i === step;
          return (
            <li key={i} className={now ? "flow-now rounded-lg" : "rounded-lg"}>
              <button
                type="button"
                aria-current={now ? "step" : undefined}
                onClick={() => goToStep(i)}
                className={`grid w-full grid-cols-[1.75rem_1fr] rounded-lg px-3 py-2.5 text-left ${now ? "" : "hover:bg-accent"}`}
              >
                <span className="font-semibold tabular-nums" style={now ? undefined : { color: colour(s.part) }}>
                  {i + 1}
                </span>
                <span>
                  <span className="block font-semibold">{partLabel(graph, s.part)}</span>
                  <span className="block">{stepText(graph, flow, i)}</span>
                  <span className={`block text-xs ${now ? "" : "text-muted-foreground"}`}>{stepEvidence(graph, flow, i)}</span>
                </span>
              </button>
              {now && s.file && (
                <div className="-mt-1 pb-2.5 pl-10 pr-3">
                  <FileLink path={s.file} className="decoration-current hover:text-inherit" />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
