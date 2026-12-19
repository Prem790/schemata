"use client";

import { Check } from "lucide-react";
import { PROGRESS_STEPS } from "@/lib/progress";
import { cn } from "@/lib/utils";

/** Understanding → Designing → Checking → Drawing, with the current step highlighted. `detail`: what's happening now. */
export function ProgressSteps({ step, detail, elapsed }: { step: number; detail?: string; elapsed?: string }) {
  return (
    <div className="space-y-1.5" role="status" aria-live="polite">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs" aria-label="Progress">
        {PROGRESS_STEPS.map((name, i) => {
          const done = i < step;
          const current = i === step;
          return (
            <li key={name} className="flex items-center gap-1.5" aria-current={current ? "step" : undefined}>
              {i > 0 && <span className={cn("h-px w-4 sm:w-6", done || current ? "bg-primary/60" : "bg-border")} aria-hidden />}
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors",
                  done && "text-muted-foreground",
                  current && "bg-primary/10 font-medium text-foreground",
                  !done && !current && "text-muted-foreground/60",
                )}
              >
                {done ? (
                  <Check className="size-3" />
                ) : (
                  <span className={cn("size-1.5 rounded-full", current ? "animate-pulse bg-primary" : "bg-current opacity-50")} aria-hidden />
                )}
                {name}
              </span>
            </li>
          );
        })}
      </ol>
      {(detail || elapsed) && (
        <p className="pl-1 text-xs text-muted-foreground">
          {detail}
          {elapsed && <span className="ml-2 tabular-nums">{elapsed}</span>}
        </p>
      )}
    </div>
  );
}
