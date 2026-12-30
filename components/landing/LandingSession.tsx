"use client";

import { createContext, useContext, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { SessionUser } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { FunnelLink } from "@/components/FunnelLink";
import { HeaderAccount } from "./HeaderAccount";
import { OnApproach } from "@/components/OnApproach";

const Session = createContext<{
  user: SessionUser | null;
  historyEnabled: boolean;
} | null>(null);
export function LandingSession({ children }: { children: React.ReactNode }) {
  const [session, set] = useState<React.ContextType<typeof Session>>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/session", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(set)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return <Session.Provider value={session}>{children}</Session.Provider>;
}

export function LandingAccount() {
  const session = useContext(Session);
  return (
    <div className="flex h-10 w-[168px] items-center justify-end gap-2 max-sm:w-[152px]">
      {session?.user ? (
        <>
          <HeaderAccount user={session.user} />
          <Button asChild>
            <Link href="/chat">Go to chats</Link>
          </Button>
        </>
      ) : session?.historyEnabled === false ? (
        <Link href="/chat">Open app</Link>
      ) : (
        <>
          <Link href="/login?next=/" className="px-1">
            Log in
          </Link>
          <Button asChild>
            <FunnelLink intent="sign_up" href="/signup?next=/">
              Sign up <ArrowUpRight className="max-sm:hidden" />
            </FunnelLink>
          </Button>
        </>
      )}
    </div>
  );
}

const Prompt = dynamic(
  () => import("./LandingPrompt").then((m) => m.LandingPrompt),
  { ssr: false },
);
export function DesignPrompt({ maxTypes }: { maxTypes: number }) {
  const session = useContext(Session);
  return (
    <OnApproach>
      <Prompt maxTypes={session?.user ? maxTypes : 4} />
    </OnApproach>
  );
}
