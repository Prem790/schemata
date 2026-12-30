"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTurnstile } from "@/components/Turnstile";
import { track, visitorHeaders } from "@/lib/analytics/client";
import { askBody } from "@/lib/repo/askContext";
import { citedParts, readable } from "@/lib/repo/guide";
import { repoPagePath } from "@/lib/repo/names";
import { RepoFeedback } from "../RepoFeedback";
import type { AskSettings } from "../RepoPanel";
import { glide, useStage } from "../stage";
import { FileLink } from "./parts";

// Loaded on the first click, so a page that never opens it downloads none of it.
const OwnAiChat = dynamic(() => import("../OwnAiChat"), { ssr: false, loading: () => <p className="text-muted-foreground">Opening the chat…</p> });

type Turn = { proof?: string; eventId?: string; question: string; answer: { text: string; paths: string[] } };

/** Questions about the code. Schemata answers from the repository's files, or the visitor's own AI does. */
export function AskTab({ signed, allowance, siteKey, ownAiKey }: AskSettings) {
  const { owner, name, sha, graph, notes, tab, draft, cite, look, showMap } = useStage();
  const [own, setOwn] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<"history" | "answer" | "clear" | null>(null);
  const [error, setError] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLElement>(null);
  const storage = `repo-ask:${owner}/${name}@${sha}`;
  const { ref, getToken } = useTurnstile(tab === "ask" && !signed ? siteKey : null);
  const suggestions = notes?.flows.slice(0, 2).map((f) => readable(graph, f.title)) ?? [];

  const send = (question?: string, turnstile_token?: string) =>
    fetch("/api/repos/ask", {
      method: "POST",
      headers: { ...visitorHeaders(), "Content-Type": "application/json" },
      body: askBody({ owner, name, sha, question, turnstile_token }, turns, signed),
    });

  useEffect(() => {
    let live = true;
    if (!signed) {
      try {
        const saved = JSON.parse(localStorage.getItem(storage) || "[]");
        if (Array.isArray(saved)) setTurns(saved);
      } catch {}
      return;
    }
    setPending("history");
    send()
      .then((r) => r.json())
      .then((saved) => live && Array.isArray(saved) && setTurns(saved))
      .catch(() => live && setError("Your earlier questions could not be loaded."))
      .finally(() => live && setPending(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each commit
  }, [storage, signed]);

  useEffect(() => {
    if (!draft) return;
    setOwn(false);
    setQuestion(draft.text);
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  }, [draft]);

  async function submit() {
    if (!question.trim() || pending) return;
    setPending("answer");
    setError("");
    try {
      const token = signed ? undefined : await getToken();
      if (!signed && siteKey && !token) return setError("The check that you're a person didn't finish. Reload and try again.");
      const r = await send(question, token);
      const result = await r.json();
      if (!r.ok) return setError(typeof result.error === "string" ? result.error : "The question didn't go through. Try again.");
      const next = [...turns, result as Turn].slice(-20);
      setTurns(next);
      setQuestion("");
      cite(citedParts(graph, result.answer.paths));
      requestAnimationFrame(() => latest.current?.scrollIntoView({ block: "nearest", behavior: glide() }));
      if (!signed)
        try {
          localStorage.setItem(storage, JSON.stringify(next));
        } catch {
          setError("This browser could not save your answer.");
        }
    } catch {
      setError("The question didn't go through. Try again.");
    } finally {
      setPending(null);
    }
  }

  async function clear() {
    setPending("clear");
    setError("");
    try {
      if (signed) {
        const r = await fetch("/api/repos/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ owner, name, sha, clear: true }) });
        if (!r.ok) throw Error();
      } else localStorage.removeItem(storage);
      setTurns([]);
      cite([]);
      setConfirming(false);
    } catch {
      setError("Your questions could not be deleted. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex min-h-full flex-col text-sm">
      {ownAiKey && (
        <div role="group" aria-label="Who answers" className="mb-3 flex gap-1 rounded-lg border p-1">
          {([false, true] as const).map((mine) => (
            <button key={String(mine)} type="button" aria-pressed={own === mine} onClick={() => setOwn(mine)} className="min-h-11 flex-1 sm:min-h-9 rounded-md px-2 font-semibold hover:bg-accent aria-pressed:bg-secondary">
              {mine ? "Use your own AI" : "Schemata AI"}
            </button>
          ))}
        </div>
      )}
      {ownAiKey && own ? (
        <OwnAiChat owner={owner} name={name} siteKey={ownAiKey} suggestions={suggestions.map((s) => `How does this flow work? ${s}`)} />
      ) : (
        <>
          <div className="flex-1">
            {!turns.length && pending !== "history" && (
              <p className="text-secondary-foreground">Ask how something works. The answer comes from the files at commit <span className="font-mono text-xs">{sha.slice(0, 7)}</span>, and the parts it uses light up on the map.</p>
            )}
            {turns.map(({ question: q, answer: a, eventId }, i) => {
              const ids = citedParts(graph, a.paths);
              return (
                <article key={eventId ?? i} ref={i === turns.length - 1 ? latest : undefined} className="border-b py-3 first:pt-0">
                  <h2 className="rounded-lg bg-secondary px-3 py-2 font-sans font-semibold">{q}</h2>
                  <p className="mt-2.5 whitespace-pre-wrap">{a.text}</p>
                  {a.paths.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {a.paths.map((p) => (
                        <li key={p}>
                          <FileLink path={p} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {ids.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        cite(ids);
                        look(ids);
                        showMap();
                      }}
                    >
                      Show {ids.length === 1 ? "this part" : `these ${ids.length} parts`} on the map
                    </Button>
                  )}
                  {eventId && <RepoFeedback eventId={eventId} />}
                </article>
              );
            })}
            {pending === "answer" && (
              <div role="status" className="py-3">
                <p className="mb-3 text-muted-foreground">Reading the files</p>
                <div aria-hidden className="skeleton-late space-y-2">
                  <div className="h-3.5 w-11/12 rounded-sm bg-skeleton" />
                  <div className="h-3.5 w-4/5 rounded-sm bg-skeleton" />
                </div>
              </div>
            )}
          </div>
          {!turns.length && suggestions.length > 0 && (
            <div className="mt-4 space-y-2">
              {suggestions.map((s) => (
                <button key={s} type="button" className="block min-h-11 w-full rounded-lg bg-secondary px-3.5 py-2 text-left font-medium hover:bg-accent" onClick={() => { setQuestion(`How does this flow work? ${s}`); box.current?.focus({ preventScroll: true }); }}>
                  How does “{s}” work?
                </button>
              ))}
            </div>
          )}
          <form
            className="ask-form"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {!signed && <div ref={ref} />}
            <div className="rounded-xl border border-input bg-card p-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
              <textarea
                ref={box}
                aria-label="Your question"
                className="block w-full resize-none bg-transparent px-2 py-1.5 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                maxLength={800}
                rows={2}
                disabled={pending === "answer"}
                placeholder="Ask about the code"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void submit();
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2 pl-2">
                <span className="text-xs text-muted-foreground">{allowance} questions a day{signed ? "" : " per network"}</span>
                <Button type="submit" variant="secondary" className="min-w-20" disabled={!!pending || !question.trim()}>
                  {pending === "answer" ? "Asking" : "Ask"}
                </Button>
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-2 text-destructive">
                {error}
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              {signed ? "Saved to your account. " : "Saved in this browser only. "}
              {!signed && (
                <a className="underline underline-offset-4" href={`/signup?next=${encodeURIComponent(`${repoPagePath(owner, name)}#ask`)}`} onClick={() => track("signup_prompt_clicked", { trigger: "ask_history" })}>
                  Sign up to keep them
                </a>
              )}
              {!signed && ". "}
              <a className="underline underline-offset-4" href="/privacy">
                Privacy
              </a>
              {turns.length > 0 && !confirming && (
                <>
                  .{" "}
                  <button type="button" className="underline underline-offset-4" disabled={!!pending} onClick={() => setConfirming(true)}>
                    Delete these questions
                  </button>
                </>
              )}
            </p>
            {confirming && (
              <div role="group" aria-label="Confirm deletion" className="mt-2 flex flex-wrap items-center gap-2">
                <span className="w-full">Delete every question and answer for this commit?</span>
                <Button type="button" size="sm" variant="destructive" disabled={!!pending} onClick={clear}>
                  Delete
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={!!pending} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </form>
        </>
      )}
    </div>
  );
}
