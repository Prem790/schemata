"use client";
import { track, visitorHeaders } from "@/lib/analytics/client";

import { takeGenerate } from "./RepoInput";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTurnstile } from "@/components/Turnstile";

const repos = (n: number) => `${n} ${n === 1 ? "repository" : "repositories"}`;

/** The line under "Generate diagram": what a click costs, and for a signed-in user how many are left today. */
export function allowanceText(admin: boolean, guest: boolean, usage: { limit: number; remaining: number } | null, allowance: { user: number; guest: number }): string {
  if (admin) return "Free for admins.";
  if (guest) {
    const signedIn = allowance.user > 0 ? `${allowance.user} a day when signed in` : "more when signed in";
    return allowance.guest > 0 ? `Free: ${repos(allowance.guest)} a day without an account, ${signedIn}.` : `Sign in to analyse a repository, ${signedIn}.`;
  }
  if (allowance.user <= 0) return "";
  if (!usage) return `Uses 1 of your ${allowance.user} daily repository analyses.`;
  if (usage.remaining <= 0) return `You've used all ${usage.limit} repository analyses for today.`;
  return `Uses 1 analysis · ${usage.remaining} of ${usage.limit} left today.`;
}

/** generate: no diagram yet. refresh: newer commits. upgrade: made by an older engine. admin: the owner's free rerun. */
type Mode = "generate" | "refresh" | "upgrade" | "admin";
type Initial = { status: "queued" | "running" | "failed"; progress: string | null; error: string | null } | null;

/**
 * The only way an analysis starts: a person clicks "Generate diagram" (or "Refresh" on an outdated one). Guests pass
 * the bot check on that click. While it runs, the page shows its progress, then reloads with the result.
 */
export function RepoActions({
  owner,
  name,
  mode,
  guest,
  admin = false,
  usage = null,
  allowance,
  turnstileSiteKey,
  initial,
  pagePath,
}: {
  owner: string;
  name: string;
  mode: Mode;
  guest: boolean;
  admin?: boolean;
  /** Today's repository analyses for a signed-in user, when known. */
  usage?: { limit: number; remaining: number } | null;
  /** Daily limits from the server's settings, so the text never disagrees with them. */
  allowance: { user: number; guest: number };
  turnstileSiteKey: string | null;
  initial: Initial;
  pagePath: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "starting" | "running">(initial && initial.status !== "failed" ? "running" : "idle");
  const [progress, setProgress] = useState<string | null>(initial?.progress ?? null);
  const [error, setError] = useState<{ message: string; signIn?: boolean; limited?: boolean } | null>(initial?.status === "failed" ? { message: friendly(initial.error) } : null);
  // The bot check's script loads only when a guest clicks, so viewing a repository page never downloads it.
  const [armed, setArmed] = useState(false);
  const turnstile = useTurnstile(guest ? (armed ? turnstileSiteKey : undefined) : null);
  const started = useRef(Date.now());

  // While an analysis runs: ask where it stands every 1.5 s; reload the page when it's ready.
  useEffect(() => {
    if (phase !== "running") return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/repos/status?owner=${encodeURIComponent(owner)}&name=${encodeURIComponent(name)}`, { cache: "no-store" });
        const s = await r.json();
        if (stop) return;
        // "none": nothing is running and no current analysis came out (for example a worker still on an older
        // engine finished the job). Stop waiting and show what there is.
        if (s.state === "ready" || s.state === "none") return finish();
        if (s.state === "failed") {
          setPhase("idle");
          setError({ message: friendly(s.error) });
          return;
        }
        setProgress(s.progress ?? (s.state === "queued" ? "Waiting for a free worker…" : null));
      } catch {}
      if (!stop) setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 800);
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finish only uses state setters and the router
  }, [phase, owner, name, router]);

  // Back to the button, then reload the page's data. The button can stay on the page after the reload (the admin bar
  // and the notices keep it), so it must not be left showing the progress line.
  const finish = () => {
    setPhase("idle");
    setProgress(null);
    router.refresh();
  };

  const start = async (force = mode === "admin") => {
    setError(null);
    setPhase("starting");
    started.current = Date.now();
    if (guest && turnstileSiteKey) {
      setProgress("Waiting for browser verification...");
      setArmed(true);
    }
    const token = guest && turnstileSiteKey ? await turnstile.getToken() : undefined;
    if(guest && turnstileSiteKey && !token){
      setPhase("idle");
      setError({message:"Browser verification didn’t finish. Allow the verification widget and try again, or sign in.",signIn:true});
      return;
    }
    setProgress("Starting analysis...");
    const res = await fetch("/api/repos/analyse", {
      method: "POST",
      headers: { ...visitorHeaders(), "content-type": "application/json" },
      body: JSON.stringify({ owner, name, turnstile_token: token, regenerate: force || undefined }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.ok && body?.status === "ready") return finish();
    if (res?.ok) {
      setProgress("Starting…");
      return setPhase("running");
    }
    setPhase("idle");
    const limited = res?.status === 429 && !!body?.error?.signInHelps;
    if (limited) track("signup_prompt_shown", {trigger:"limit"});
    setError({ limited, message: body?.error?.message ?? "Couldn't start the analysis. Try again in a minute.", signIn: !!body?.error?.signInHelps || (guest && !!body?.error?.code?.startsWith("bot_check")) });
  };

  useEffect(() => {
    const consume = () => {
      if (takeGenerate(pagePath) && phase === "idle") void start(false);
    };
    consume();
    window.addEventListener("repo-generate", consume);
    return () => window.removeEventListener("repo-generate", consume);
  }, [pagePath, phase]);

  if (phase !== "idle") {
    return (
      <div className="space-y-2">
        {guest && <div ref={turnstile.ref} />}
        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm" role="status" aria-live="polite">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span>{progress ?? "Starting..."}</span>
          <span className="ml-auto text-xs text-muted-foreground">Usually under a minute</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {guest && <div ref={turnstile.ref} />}
      {mode === "generate" ? (
        <Button size="lg" onClick={() => void start()}>
          <Sparkles /> Generate diagram
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => void start()}>
          <RefreshCw /> {mode === "refresh" ? "Refresh" : "Regenerate"}
        </Button>
      )}
      {mode === "generate" && (
        <p className="text-xs text-muted-foreground">
          {allowanceText(admin, guest, usage, allowance)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}{" "}
          {error.signIn && (
            <Link onClick={() => error.limited && track("signup_prompt_clicked", {trigger:"limit"})} className="font-medium underline underline-offset-2" href={`/login?next=${encodeURIComponent(pagePath)}`}>
              Sign in
            </Link>
          )}
        </p>
      )}
    </div>
  );
}

/** Errors from the worker, in words for people. */
function friendly(error: string | null | undefined): string {
  if (!error) return "The analysis didn't finish. Try again.";
  if (/private|doesn't exist|refused|empty|no commits/i.test(error)) return error;
  if (/rate limit/i.test(error)) return "GitHub is busy right now. Try again in a few minutes.";
  return "The analysis didn't finish. Try again; it won't count against your allowance.";
}
