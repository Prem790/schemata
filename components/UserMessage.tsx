import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";

export function UserMessage({ prompt, types }: { prompt: string; types: DiagramType[] }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl bg-zinc-100 px-4 py-3 dark:bg-zinc-800">
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{prompt}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {types.map((t) => (
            <span key={t} className="rounded-md bg-white px-2 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
              {DIAGRAM_LABELS[t]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
