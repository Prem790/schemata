"use client";

import { EXAMPLES } from "@/lib/examples";
import { DIAGRAM_LABELS, normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

export function EmptyState({ onPick }: { onPick: (prompt: string, types: DiagramType[]) => void }) {
  return (
    <div className="@container mx-auto flex min-h-full max-w-4xl flex-col justify-center px-4 py-10">
      <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">What system should we draw?</h2>
      <p className="mt-2 max-w-[60ch] text-muted-foreground">Describe it in plain words and choose the diagrams you need. Then ask for changes, and each one makes a new version.</p>
      <h3 className="mt-8 text-sm font-semibold">Start from an example</h3>
      <div className="mt-3 grid w-full gap-3 @2xl:grid-cols-3">
        {EXAMPLES.map((ex) => {
          const n = normalizeDiagramTypes(ex.types);
          const types = n.ok ? n.types : [];
          return (
            <button
              key={ex.title}
              type="button"
              onClick={() => onPick(ex.prompt, types)}
              className="flex flex-col rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-input hover:bg-accent"
            >
              <span className="font-semibold">{ex.title}</span>
              <span className="mt-1 line-clamp-3 text-sm text-secondary-foreground">{ex.prompt}</span>
              <span className="mt-auto pt-3 text-xs text-muted-foreground">{types.map((t) => DIAGRAM_LABELS[t]).join(", ")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
