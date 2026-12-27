"use client";
import { askBody } from "@/lib/repo/askContext";
import { track, visitorHeaders } from "@/lib/analytics/client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { moduleWords, proseTokens } from "@/lib/repo/display";
import type { RepoAnalysis } from "@/lib/db/repos";
import { githubUrl, repoPagePath } from "@/lib/repo/names";

import { RepoFeedback } from "./RepoFeedback";
import { useTurnstile } from "@/components/Turnstile";

// Loaded on the first click, so a page that never opens it downloads none of it.
const OwnAiChat = dynamic(() => import("./OwnAiChat"), { ssr: false, loading: () => <p>Loading the chat…</p> });

export type GuideProps = Pick<RepoAnalysis, "graph" | "facts" | "sha"> & {
  notes: RepoAnalysis["insights"];
  owner: string;
  name: string;
  signed: boolean;
  siteKey: string | null;
  allowance: number;
  /** TensorPass site key. Without one the visitor cannot use their own AI here. */
  ownAiKey: string | null;
  requestPart?: {label:string};
};
type Turn = { proof?: string; eventId?: string; question: string; answer: { text: string; paths: string[] } };
const sections = ["Overview", "Structure", "Flows", "Ask", "Share"] as const;
type Section = (typeof sections)[number];
const action =
  "rounded-lg border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
const heading = "mt-5 mb-2 text-base font-semibold";

function Copy({ text, label, badge }: { text: string; label: string; badge?: boolean }) {
  const [status, set] = useState("");
  return (
    <button
      className={action}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          if (badge) track("badge_copied");
          set("Copied");
        } catch {
          set("Copy unavailable");
        }
        setTimeout(() => set(""), 2000);
      }}
    >
      {status || label}
    </button>
  );
}

function inspect(id: string) {
  window.dispatchEvent(new CustomEvent("repo-inspect", { detail: id }));
}

export function RepoGuide({
  notes,
  graph,
  facts,
  owner,
  name,
  sha,
  signed,
  siteKey,
  allowance, ownAiKey, requestPart,
}: GuideProps) {
  const [section, setSection] = useState<Section>("Overview");
  const viewed = useRef<Section | null>(null);
  useEffect(() => {
    if (viewed.current === section) return;
    viewed.current = section;
    if (section !== "Share") track("guide_tab_viewed", { tab: section.toLowerCase() });
    if (section === "Ask" && !signed) track("signup_prompt_shown", {trigger:"ask_history"});
  }, [section, signed]);
  const [folded, fold] = useState<string[]>([]);
  const [query, search] = useState("");
  const [index, choose] = useState(0);
  const [step, jump] = useState(0);
  const [playing, play] = useState(false);
  const [question, ask] = useState("");
  const [turns, history] = useState<Turn[]>([]);
  const [confirming, confirmClear] = useState(false);
  const [pending, wait] = useState(false);
  const [error, report] = useState("");
  const [ownAi, useOwnAi] = useState(false);
  const [origin, setOrigin] = useState("");
  const host = useRef<HTMLElement>(null);
  const flow = notes?.flows[index];
  const storage = "repo-ask:" + owner + "/" + name + "@" + sha;
  const { ref, getToken } = useTurnstile(section === "Ask" ? siteKey : null);
  const request = (question?: string, turnstile_token?: string) =>
    fetch("/api/repos/ask", {
      method: "POST",
      headers: { ...visitorHeaders(), "Content-Type": "application/json" },
      body: askBody({ owner, name, sha, question, turnstile_token }, turns, signed),
    });
  useEffect(() => {
    setOrigin(location.origin);
    function focus(e: Event) {
      play(false);
      setSection("Ask");
      ask("How does " + (e as CustomEvent<string>).detail + " work?");
      host.current?.scrollIntoView({ block: "start" });
      requestAnimationFrame(() =>
        host.current?.querySelector("textarea")?.focus(),
      );
    }
    const openFragment = () => {
      if (location.hash === "#ask") { setSection("Ask"); return; }
      const part = graph.parts.find(
        (p) => location.hash === "#ask=" + encodeURIComponent(p.id),
      );
      if (part) focus(new CustomEvent("repo-ask", { detail: part.label }));
    };
    openFragment();
    window.addEventListener("hashchange", openFragment);
    if (requestPart) focus(new CustomEvent("repo-ask", {detail:requestPart.label}));
    return () => {

      window.removeEventListener("hashchange", openFragment);
    };
  }, [requestPart]);
  const asking = section === "Ask";
  useEffect(() => {
    if (!asking) return;
    let active = true;
    history([]);
    if (signed) {
      wait(true);
      request()
        .then((r) => r.json())
        .then((data) => {
          if (active && Array.isArray(data)) history(data);
        })
        .catch(() => {
          if (active) report("History could not be loaded.");
        })
        .finally(() => {
          if (active) wait(false);
        });
    } else
      try {
        const data = JSON.parse(localStorage.getItem(storage) || "[]");
        if (Array.isArray(data)) history(data);
      } catch {}
    return () => {
      active = false;
    };
  }, [storage, signed, asking]);
  useEffect(() => {
    if (section !== "Flows" || !flow?.steps[step]) return;
    inspect(flow.steps[step].part);
    if (playing && step === 0)
      document.querySelector(".repo-flow")?.scrollIntoView({ block: "center" });
    if (!playing) return;
    const timer = setTimeout(() => {
      if (step + 1 < flow.steps.length) jump(step + 1);
      else play(false);
    }, 2500);
    return () => clearTimeout(timer);
  }, [section, flow, step, playing]);
  function showFlow(i: number) {
    choose(i);
    jump(0);
    play(false);
    setSection("Flows");
  }
  const link = (path: string) => (
    <a
      className="break-all font-mono text-xs text-primary underline"
      target="_blank"
      rel="noreferrer"
      href={githubUrl(
        owner,
        name,
        sha,
        path.replace(/\/$/, ""),
        path.endsWith("/"),
      )}
    >
      {path}
    </a>
  );
  const label = (id: string) =>
    graph.parts.find((p) => p.id === id)?.label ?? id;
  const tree = new Map<string, string>();
  for (const f of notes?.folders ?? [])
    tree.set(f.path.replace(/\/$/, "") + "/", f.description);
  for (const f of notes?.files ?? []) tree.set(f.path, f.description);
  for (const p of graph.parts)
    for (const path of p.paths) if (!tree.has(path)) tree.set(path, p.label);
  for (const path of [...tree.keys()]) {
    const pieces = path.split("/");
    for (let i = 1; i < pieces.length; i++) {
      const folder = pieces.slice(0, i).join("/") + "/";
      if (!tree.has(folder)) tree.set(folder, "");
    }
  }
  const rows = [...tree]
    .sort(([a], [b]) => a.localeCompare(b))
    .filter((r) => r.join(" ").toLowerCase().includes(query.toLowerCase()));
  const lines = rows
    .map(
      ([p, d]) =>
        "  ".repeat(p.replace(/\/$/, "").split("/").length - 1) + p + "  " + d,
    )
    .join("\n");
  const url = origin + repoPagePath(owner, name);
  const md = [
    "# " + owner + "/" + name,
    graph.summary,
    ...graph.howItWorks.map(readable),
    "## Structure",
    "~~~",
    lines,
    "~~~",
    "## Components",
    ...graph.parts.map((p) => "- " + p.label + " — " + p.description),
    "## Flows",
    ...(notes?.flows ?? []).map(
      (f) =>
        "### " +
        readable(f.title) +
        "\n" +
        f.steps
          .map(
            (s, i) => i + 1 + ". " + label(s.part) + " — " + readable(s.action),
          )
          .join("\n"),
    ),
    url,
  ].join("\n\n");
  async function clearAnswers() {
    wait(true);
    report("");
    try {
      if (signed) {
        const res = await fetch("/api/repos/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ owner, name, sha, clear: true }),
        });
        if (!res.ok) throw Error();
      } else localStorage.removeItem(storage);
      history([]);
      confirmClear(false);
    } catch {
      report("Could not clear this history. Try again.");
    } finally {
      wait(false);
    }
  }
  function readable(text: string) {
    const ids = new Map(
      graph.parts.filter((p) => p.id.length > 2).map((p) => [p.id, p.label]),
    );
    return proseTokens(text)
      .map((id) => ids.get(id) ?? moduleWords(id))
      .join("");
  }
  function linked(text: string) {
    return proseTokens(text).map((token, i) => {
      const part = graph.parts.find((p) => p.id === token && token.length > 2);
      return part ? (
        <a
          className="text-primary font-medium underline decoration-dotted underline-offset-4"
          key={i}
          href={"#part-" + part.id}
          onClick={(e) => {
            const diagram = document.querySelector(".repo-flow");
            if (diagram) {
              e.preventDefault();
              inspect(part.id);
              diagram.scrollIntoView({ block: "center" });
            }
          }}
        >
          {part.label}
        </a>
      ) : (
        moduleWords(token)
      );
    });
  }
  async function submit() {
    if (!question.trim() || pending) return;
    wait(true);
    report("");
    try {
      const token = signed ? undefined : await getToken();
      if (!signed && siteKey && !token) return report("Verification failed. Reload and try again.");
      const r = await request(question, token);
      const result = await r.json();
      if (!r.ok) {
        report(result.error);
        return;
      }
      const next = [...turns, result].slice(-20);
      history(next);
      ask("");
      const related = graph.parts.find((p) =>
        result.answer.paths.some(
          (path: string) => path === p.main || p.paths.includes(path),
        ),
      );
      if (related) inspect(related.id);
      if (!signed)
        try {
          localStorage.setItem(storage, JSON.stringify(next));
        } catch {
          report("This browser could not save your answer.");
        }
    } catch {
      report("The request failed. Please try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <section
      ref={host}
      aria-label="Repository guide"
      className="scroll-mt-16 rounded-2xl border bg-background p-4 text-sm leading-relaxed sm:p-6"
    >
      <nav
        aria-label="Explore repository"
        className="guide-nav mb-4 flex flex-wrap gap-1 border-b pb-3"
      >
        {sections
          .filter((s) => s !== "Flows" || notes?.flows.length)
          .map((s) => (
            <button
              key={s}
              className="rounded-lg px-3 py-2 font-medium hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              aria-pressed={section === s}
              onClick={() => {
                confirmClear(false);
                setSection(s);
                play(false);
                search("");
              }}
            >
              {s}
            </button>
          ))}
      </nav>
      {section === "Overview" && (
        <>
          <p className="max-w-3xl text-base">{graph.summary}</p>
          {!notes?.howItWorks.length &&
            graph.howItWorks.map((p, i) => (
              <p className="mt-2" key={i}>
                {readable(p)}
              </p>
            ))}
          <p className="text-muted-foreground">
            {notes?.actors.map((a) => a.label).join(" · ")}
          </p>
          <div className="grid gap-x-8 md:grid-cols-2">
            {notes?.howItWorks.map((h, i) => (
              <div key={i}>
                <h3 className={heading}>{readable(h.heading)}</h3>
                <ul className="list-disc space-y-1 pl-4">
                  {h.bullets.map((b, j) => (
                    <li key={j}>{linked(b)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {!!notes?.startHere.length && (
            <>
              <h3 className={heading}>Start here</h3>
              {notes.startHere.map((f) => (
                <p key={f.path}>
                  {link(f.path)} — {readable(f.why)}
                </p>
              ))}
            </>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {notes?.flows.map((f, i) => (
              <button key={i} className={action} onClick={() => showFlow(i)}>
                ▶ {readable(f.title)}
              </button>
            ))}
          </div>
          <details className="mt-4 border-t pt-3">
            <summary className="cursor-pointer font-medium">
              Run locally, stack and entry points
            </summary>
            <p className="my-2">Review commands before running them.</p>
            {facts && [...facts.run.install, ...facts.run.run].length
              ? [...facts.run.install, ...facts.run.run].map((c, i) => (
                  <div
                    key={i}
                    className="my-2 flex items-center justify-between gap-3"
                  >
                    <code className="break-all">{c}</code>
                    <Copy text={c} label="Copy" />
                  </div>
                ))
              : "No install or run commands found."}
            <p>
              Tools ·{" "}
              {facts?.run.tools
                .map((t) => t.name + " " + t.version)
                .join(", ") || "None found"}
            </p>
            <p>
              Environment ·{" "}
              {facts?.envVars.map((v) => v.name).join(", ") || "None found"}
            </p>
            {notes?.stack.map((s) => (
              <p key={s.name}>
                <b>{s.name}</b> — {readable(s.reason)}
              </p>
            ))}
            {facts?.entryPoints.map((e, i) => (
              <p key={i}>
                {e.name} · {link(e.file)}
              </p>
            ))}
            {facts?.routes.map((r, i) => (
              <p key={i}>
                {r.method} {r.path} · {link(r.file)}
              </p>
            ))}
            {notes?.glossary.map((t) => (
              <p key={t.term}>
                <b>{t.term}</b> — {readable(t.meaning)}
              </p>
            ))}
          </details>
        </>
      )}
      <div hidden={section !== "Structure"}>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Filter paths"
            className="min-w-0 flex-1 rounded-lg border bg-transparent p-2"
            placeholder="Find a file or folder"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Copy text={lines} label="Copy tree" />
        </div>
        <p className="my-3 text-muted-foreground">
          {rows.length} annotated paths · {sha.slice(0, 7)}
        </p>
        {rows
          .filter(
            ([path]) =>
              query ||
              !folded.some(
                (folder) => path !== folder && path.startsWith(folder),
              ),
          )
          .map(([path, d]) => (
            <div key={path} className="grid gap-1 border-t py-2 sm:grid-cols-2">
              <span
                style={{
                  paddingLeft: Math.min(6, path.split("/").length - 1) * 10,
                }}
              >
                {path.endsWith("/") && !query && (
                  <button
                    aria-expanded={!folded.includes(path)}
                    aria-label={"Toggle " + path}
                    className="mr-2"
                    onClick={() =>
                      fold((old) =>
                        old.includes(path)
                          ? old.filter((x) => x !== path)
                          : [...old, path],
                      )
                    }
                  >
                    {folded.includes(path) ? "▸" : "▾"}
                  </button>
                )}
                {link(path)}
              </span>
              <span>{d}</span>
            </div>
          ))}
      </div>
      {section === "Flows" && playing && flow && (
        <div className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-xl items-center gap-3 rounded-xl border bg-background p-3 shadow-xl">
          <span aria-live="polite" className="flex-1">
            {step + 1}/{flow.steps.length} · {readable(flow.steps[step].action)}
          </span>
          <button
            className={action}
            onClick={() => {
              play(false);
              host.current?.scrollIntoView();
            }}
          >
            Stop
          </button>
        </div>
      )}
      {section === "Flows" &&
        (flow ? (
          <div>
            <select
              aria-label="Execution flow"
              className="max-w-full rounded-lg border bg-background p-2"
              value={index}
              onChange={(e) => showFlow(+e.target.value)}
            >
              {notes?.flows.map((f, i) => (
                <option value={i} key={i}>
                  {readable(f.title)}
                </option>
              ))}
            </select>
            <div className="my-3 flex gap-2">
              <button
                className={action}
                disabled={!step}
                onClick={() => jump(step - 1)}
              >
                Previous
              </button>
              <button
                className={action}
                onClick={() => {
                  if (!playing && step === flow.steps.length - 1) jump(0);
                  if (!playing) track("flow_played", { steps: flow.steps.length });
                  play(!playing);
                }}
              >
                {playing ? "Pause" : "Play"}
              </button>
              <button
                className={action}
                disabled={step + 1 >= flow.steps.length}
                onClick={() => jump(step + 1)}
              >
                Next
              </button>
            </div>
            {flow.steps.map((s, i) => (
              <div key={i} className="border-t py-2">
                <button
                  className="w-full rounded-lg p-2 text-left aria-current:bg-muted aria-current:text-primary"
                  aria-current={step === i ? "step" : undefined}
                  onClick={() => {
                    jump(i);
                    inspect(s.part);
                  }}
                >
                  {i + 1}. <b>{label(s.part)}</b> — {readable(s.action)}
                </button>
                {s.file && link(s.file)}
              </div>
            ))}
          </div>
        ) : (
          <p>No verified execution flows in this analysis.</p>
        ))}
      {section === "Ask" && ownAiKey && (
        <div role="group" aria-label="Who answers" className="mb-4 flex flex-wrap gap-2">
          <button className={action + " aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary"} aria-pressed={!ownAi} onClick={() => useOwnAi(false)}>
            Schemata answers
          </button>
          <button className={action + " aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary"} aria-pressed={ownAi} onClick={() => useOwnAi(true)}>
            Use your own AI
          </button>
        </div>
      )}
      {section === "Ask" && ownAiKey && ownAi && (
        <OwnAiChat
          owner={owner}
          name={name}
          siteKey={ownAiKey}
          suggestions={notes?.flows.slice(0, 2).map((f) => "How does this flow work? " + readable(f.title)) ?? []}
        />
      )}
      {section === "Ask" && !(ownAiKey && ownAi) && (
        <>
          <p className="mb-3 text-muted-foreground">
            Answers use source excerpts at {sha.slice(0, 7)}.{" "}
            {signed
              ? allowance + " questions per day. History is saved to your account."
              : allowance + " questions per network per day. History stays in this browser."}
            {!signed && <>{" "}<a className="underline" href={"/signup?next=" + encodeURIComponent(repoPagePath(owner,name) + "#ask")} onClick={() => track("signup_prompt_clicked", {trigger:"ask_history"})}>Sign up to save future answers</a></>}
          </p>
          <p className="text-xs text-muted-foreground mb-3">
            Each question is answered independently from public source excerpts.{" "}
            <a className="underline" href="/privacy">
              Privacy
            </a>
          </p>
          {turns.length > 0 &&
            (confirming ? (
              <div
                className="flex flex-wrap gap-2 items-center mb-4"
                role="group"
                aria-label="Confirm deletion"
              >
                Clear all questions and answers for this commit?
                <button
                  disabled={pending}
                  className={action + " text-destructive"}
                  onClick={clearAnswers}
                >
                  Delete history
                </button>
                <button disabled={pending} onClick={() => confirmClear(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className={action + " mb-4"}
                disabled={pending}
                onClick={() => confirmClear(true)}
              >
                Clear history
              </button>
            ))}
          {!signed && <div ref={ref} />}
          {turns.map(({ question: q, answer: a, eventId }, i) => (
            <article className="mb-4 border-b pb-3" key={eventId ?? i}>
              <h3 className="font-semibold">{q}</h3>
              <p className="my-2 whitespace-pre-wrap">{a.text}</p>
              {a.paths.map((p) => (
                <div key={p}>{link(p)}</div>
              ))}
              {eventId && <RepoFeedback eventId={eventId} />}
            </article>
          ))}
          {notes?.flows.slice(0, 2).map((f) => (
            <button
              className={action}
              key={f.title}
              onClick={() =>
                ask("How does this flow work? " + readable(f.title))
              }
            >
              {readable(f.title)}
            </button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <textarea
              aria-label="Repository question"
              className="my-3 block w-full rounded-xl border bg-transparent p-3"
              maxLength={800}
              rows={3}
              disabled={pending}
              placeholder="Ask about the code"
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            <button className={action} disabled={pending || !question.trim()}>
              {pending ? "Reading files…" : "Ask repository"}
            </button>
            <p role="status">{error}</p>
          </form>
        </>
      )}
      {section === "Share" && (
        <div className="flex flex-wrap items-center gap-3">
          <Copy label="Copy repository link" text={url} />
          <Copy
            badge
            label="Copy README badge"
            text={
              "[![View architecture on Schemata](https://img.shields.io/badge/architecture-Schemata-5746df)](" +
              url +
              ")"
            }
          />
          <Copy
            label="Copy embed code"
            text={
              '<iframe title="Repository architecture" src="' +
              origin +
              "/repos/embed/" +
              owner +
              "/" +
              name +
              '" width="100%" height="760" loading="lazy"></iframe>'
            }
          />
          <a
            className={action}
            onClick={() => track("markdown_exported")}
            download={name + ".md"}
            href={"data:text/markdown;charset=utf-8," + encodeURIComponent(md)}
          >
            Download Markdown
          </a>
          <a className="underline" href="/repos">
            Browse repository gallery
          </a>
        </div>
      )}
    </section>
  );
}
