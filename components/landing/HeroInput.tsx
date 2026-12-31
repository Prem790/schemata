"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/Composer";
import { FunnelLink } from "@/components/FunnelLink";
import { useSession } from "@/components/session";
import { track } from "@/lib/analytics/client";
import { EXAMPLES } from "@/lib/examples";
import type { InputMode } from "@/lib/inputMode";
import { savePendingPrompt } from "@/lib/pendingPrompt";
import { normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

const REPOS = ["psf/requests", "expressjs/express", "gin-gonic/gin"];

/**
 * The homepage's input: the chat's bar, with both modes. A repository opens its page; a description opens the chat,
 * which runs it straight away. `maxTypes`: diagrams allowed once signed in.
 */
export function HeroInput({ maxTypes }: { maxTypes: number }) {
  const router = useRouter();
  const session = useSession();
  const max = session ? (session.user || !session.historyEnabled ? maxTypes : 4) : null;
  const [mode, setMode] = useState<InputMode>("map");
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>([]);

  const send = () => {
    track("landing_cta_clicked", { cta: "design_uml" });
    savePendingPrompt({ prompt: prompt.trim(), types });
    router.push("/chat");
  };
  const pick = (p: string, t: string[]) => {
    const n = normalizeDiagramTypes(t);
    setPrompt(p);
    if (n.ok) setTypes(n.types.slice(0, max ?? 4));
    setTimeout(() => document.querySelector<HTMLTextAreaElement>("#prompt")?.focus());
  };
  const example = "inline-flex min-h-8 items-center rounded-sm font-semibold underline decoration-input underline-offset-4 transition-colors hover:text-link max-md:min-h-11";
  return (
    <div className="hero-input">
      <Composer mode={mode} setMode={setMode} prompt={prompt} setPrompt={setPrompt} types={types} setTypes={setTypes} max={max} onSend={send} sendLabel="Design it" surface="home" lit />
      <p className="mt-1.5 flex flex-wrap items-center gap-x-4 px-1 text-sm text-muted-foreground">
        Try{" "}
        {mode === "map"
          ? REPOS.map((r) => (
              <FunnelLink key={r} intent="try_example" href={`/${r}`} prefetch={false} className={example}>
                {r}
              </FunnelLink>
            ))
          : EXAMPLES.map((e) => (
              <button key={e.title} type="button" onClick={() => pick(e.prompt, e.types)} className={example}>
                {e.title}
              </button>
            ))}
      </p>
    </div>
  );
}
