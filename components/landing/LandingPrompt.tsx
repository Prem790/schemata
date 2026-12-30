"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/Composer";
import { track } from "@/lib/analytics/client";
import { EXAMPLES } from "@/lib/examples";
import { savePendingPrompt } from "@/lib/pendingPrompt";
import { normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

/**
 * The working prompt box on the landing page. Sending opens the app (/chat), which runs the prompt straight away:
 * in a new saved chat when signed in, otherwise in guest mode. `maxTypes`: 4 for guests, more when signed in, null
 * until we know.
 */
export function LandingPrompt({ maxTypes }: { maxTypes: number | null }) {
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>([]);

  const router = useRouter();
  const send = () => {
    track("landing_cta_clicked", { cta: "design_uml" });
    savePendingPrompt({ prompt: prompt.trim(), types });
    router.push("/chat");
  };

  const pick = (p: string, t: string[]) => {
    const n = normalizeDiagramTypes(t);
    setPrompt(p);
    if (n.ok) setTypes(n.types.slice(0, maxTypes ?? 4));
  };

  return (
    <div className="mt-8 w-full">
      <Composer prompt={prompt} setPrompt={setPrompt} types={types} setTypes={setTypes} max={maxTypes} onSend={send} sendLabel="Design it" />
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 px-4">
        <span className="text-xs text-muted-foreground">Or start from an example:</span>
        {EXAMPLES.map((ex) => (
          <button
            key={ex.title}
            type="button"
            onClick={() => pick(ex.prompt, ex.types)}
            className="min-h-9 rounded-full border border-border px-3 text-xs text-foreground transition-colors hover:border-input hover:bg-accent max-md:min-h-11"
          >
            {ex.title}
          </button>
        ))}
      </div>
    </div>
  );
}
