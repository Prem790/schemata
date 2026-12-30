"use client";

import dynamic from "next/dynamic";
import { OnApproach } from "@/components/OnApproach";
import { useSession } from "@/components/session";

const Prompt = dynamic(() => import("./LandingPrompt").then((m) => m.LandingPrompt), { ssr: false });

/** The homepage's design box. The diagram limit is shown once we know who is asking. */
export function DesignPrompt({ maxTypes }: { maxTypes: number }) {
  const session = useSession();
  return (
    <OnApproach>
      <Prompt maxTypes={session ? (session.user || !session.historyEnabled ? maxTypes : 4) : null} />
    </OnApproach>
  );
}
