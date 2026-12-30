import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";

export function UserMessage({ prompt, types }: { prompt: string; types: DiagramType[] }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-4 py-3 text-foreground shadow-sm md:max-w-[70ch]">
        <p className="whitespace-pre-wrap break-words">{prompt}</p>
        {types.length > 0 && <p className="mt-1.5 text-xs text-secondary-foreground">{types.map((t) => DIAGRAM_LABELS[t]).join(", ")}</p>}
      </div>
    </div>
  );
}
