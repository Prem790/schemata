"use client";
import { track } from "@/lib/analytics/client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/Composer";
import { EXAMPLES } from "@/lib/examples";
import { savePendingPrompt } from "@/lib/pendingPrompt";
import { normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

/**
 * The working prompt box on the landing page. Sending opens the app (/chat), which runs the prompt straight away:
 * in a new saved chat when signed in, otherwise in guest mode. `maxTypes`: 4 for guests, more when signed in.
 */
export function LandingPrompt({ maxTypes }: { maxTypes: number }) {
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>(["component", "sequence"]);

  const router = useRouter();
  const send = () => {
    track("landing_cta_clicked", { cta: "design_uml" });
    savePendingPrompt({ prompt: prompt.trim(), types });
    router.push("/chat");
  };

  const pick = (p: string, t: string[]) => {
    const n = normalizeDiagramTypes(t);
    setPrompt(p);
    if (n.ok) setTypes(n.types.slice(0, maxTypes));
  };

  return (
    <div className="w-full">
      <Composer
        prompt={prompt}
        setPrompt={setPrompt}
        types={types}
        setTypes={setTypes}
        max={maxTypes}
        running={false}
        onSend={send}
        onStop={() => {}}
        placeholder="Describe the system you want to design…"
      />
      <div className="-mt-1 flex flex-wrap items-center justify-center gap-2 px-4">
        <span className="text-xs text-muted-foreground">Or start from an example:</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.title}
            type="button"
            onClick={() => pick(ex.prompt, ex.types)}
            className="rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:border-primary/50 hover:bg-accent"
          >
            {ex.title}
          </button>
        ))}
      </div>
    </div>
  );
}
