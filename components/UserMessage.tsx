import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";

export function UserMessage({ prompt, types, versionNo }: { prompt: string; types: DiagramType[]; versionNo?: number }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl bg-secondary px-4 py-3 text-foreground">
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{prompt}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {versionNo && <span className="mr-0.5 text-xs font-medium text-muted-foreground">v{versionNo}</span>}
          {types.map((t) => (
            <span key={t} className="rounded-md bg-card px-2 py-0.5 text-xs text-secondary-foreground">
              {DIAGRAM_LABELS[t]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
