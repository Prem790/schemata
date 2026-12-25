"use client";

import { ArrowUpRight } from "lucide-react";
import { EXAMPLES } from "@/lib/examples";
import { RepoInput } from "./repo/RepoInput";
import { DIAGRAM_LABELS, normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

export function EmptyState({ onPick }: { onPick: (prompt: string, types: DiagramType[]) => void }) {
  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 py-12">
      <h2 className="text-2xl font-semibold tracking-tight">What system should we diagram?</h2>
      <p className="mt-2 text-center text-sm text-muted-foreground">
        Describe it in plain words, pick the UML diagrams you need, and get validated PlantUML back.
      </p>
      <div className="mt-8 grid w-full gap-3 sm:grid-cols-3">
        {EXAMPLES.map((ex) => {
          const n = normalizeDiagramTypes(ex.types);
          const types = n.ok ? n.types : [];
          return (
            <button
              key={ex.title}
              onClick={() => onPick(ex.prompt, types)}
              className="group rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-100/60 dark:border-zinc-800 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium">{ex.title}</span>
                <ArrowUpRight size={14} className="shrink-0 text-zinc-400 group-hover:text-zinc-600" />
              </div>
              <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{ex.prompt}</p>
              <p className="mt-3 text-[11px] text-muted-foreground">{types.map((t) => DIAGRAM_LABELS[t]).join(" · ")}</p>
            </button>
          );
        })}
      </div>
      <div className="mt-8 w-full max-w-md">
        <p className="mb-2 text-center text-xs text-muted-foreground">Or map an existing GitHub repository</p>
        <RepoInput compact />
      </div>
    </div>
  );
}
