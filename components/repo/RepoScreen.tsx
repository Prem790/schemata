import "./repo.css";
import { captureServer } from "@/lib/analytics/server";
import { RepoVisit } from "./RepoVisit";
import { RepoFeedback } from "./RepoFeedback";
import { SiteFeedback, SiteFooter, SideAccess } from "@/components/landing/SiteNav";
import { DeferredGuide } from "./DeferredGuide";
import { ExternalLink, FileText, Folder, Star } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HeaderAccount } from "@/components/landing/HeaderAccount";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { isAdminEmail } from "@/lib/admin";
import { config } from "@/lib/config";
import { type RepoUsage, repoUsage } from "@/lib/db/rateLimit";
import type { RepoAnalysis } from "@/lib/db/repos";
import type { RepoRow } from "@/lib/db/repos";
import type { RepoCheck } from "@/lib/repo/check";
import { githubUrl, repoPagePath } from "@/lib/repo/names";
import { type RepoState, repoState } from "@/lib/repo/state";
import type { SessionUser } from "@/lib/session";
import { RepoInput } from "./RepoInput";
import { RepoActions } from "./RepoActions";
import { layerForKind, TONES } from "@/lib/repo/palette";
import { RepoDiagram } from "./RepoDiagram";
import { RepoViewer } from "./RepoViewer";

/**
 * The page for one public GitHub repository (/<owner>/<repo>). Shows the saved analysis, or a preview with a
 * "Generate diagram" button; nothing is analysed without that click.
 */
export async function RepoScreen({ check, requested, user }: { check: RepoCheck; requested: { owner: string; name: string; via: "root" | "r" }; user: SessionUser | null }) {
  if (!check.ok) return <Unavailable requested={requested} message={check.message} user={user} />;
  const repo = check.repo;
  // One address per repository: GitHub's own spelling, at /<owner>/<repo> (or /r/... for owners named like our pages).
  const canonical = repoPagePath(repo.owner, repo.name);
  const here = requested.via === "r" ? `/r/${requested.owner}/${requested.name}` : `/${requested.owner}/${requested.name}`;
  if (here !== canonical) redirect(canonical);

  const state = await repoState(repo);
  const engine = state.analysis?.engineVersion;
  const account = user?.id;
  const admin = isAdminEmail(user?.email);
  // Only needed for the Generate button; if the count can't be read, the button shows the plain limit instead.
  const usage = user && !admin && !state.analysis ? await repoUsage(user.id).catch(() => null) : null;
  // Confirm the cached page mounted, avoiding speculative Next link prefetches.
  async function recordHit(anonymous: string) {
    "use server";
    if (engine == null || typeof anonymous !== "string" || !/^guest:[a-f0-9-]{36}$/i.test(anonymous)) return;
    captureServer("repo_cached_hit", account ?? anonymous, {engine});
  }
  return (
    <RepoShell user={user} back={canonical}>
      <RepoVisit path={canonical} recordHit={engine != null && process.env.POSTHOG_KEY ? recordHit : undefined} />
      {!state.analysis?.layout && <RepoHeader repo={repo} />}
      <Body repo={repo} state={state} user={user} admin={admin} usage={usage} path={canonical} />
    </RepoShell>
  );
}

export function RepoShell({ user, back, children }: { user: SessionUser | null; back: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="repo-top flex min-h-16 flex-wrap items-center justify-between gap-3 py-2 px-4 sm:px-6">
        <SideAccess/><Link href="/" className="flex items-center gap-2 mr-auto font-semibold tracking-tight" aria-label="Schemata home">
          <Logo size={26} />
          <span>Schemata</span>
        </Link>
        <RepoInput key={back} compact initial={back === "/" || back === "/repos" ? undefined : back.replace(/^\/(?:r\/)?/, "")} className="order-last w-full sm:order-none sm:w-auto sm:max-w-xl sm:flex-1" />
        <nav className="flex items-center gap-2" aria-label="Account">
          <SiteFeedback />
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/repos">Repositories</Link>
          </Button>
          {user ? (
            <>
              <HeaderAccount user={user} />
              <Button asChild size="sm">
                <Link href="/chat">Go to chats</Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href={`/login?next=${encodeURIComponent(back)}`}>Log in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href={`/signup?next=${encodeURIComponent(back)}`}>Sign up</Link>
              </Button>
            </>
          )}
        </nav>
      </header>
      <main className="space-y-6 px-3 pb-16 pt-2 sm:px-5 [&>section]:mx-auto [&>section]:max-w-6xl">{children}</main><SiteFooter/>
    </div>
  );
}

function RepoHeader({ repo }: { repo: RepoRow }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">Architecture of</p>
      <h2 className="text-3xl font-semibold tracking-tight break-all sm:text-4xl">
        {repo.owner}/<span className="text-primary">{repo.name}</span>
      </h2>
      {repo.description && <p className="max-w-3xl text-muted-foreground">{repo.description}</p>}
      <p className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Star className="size-4" /> {repo.stars.toLocaleString("en-IN")}
        </span>
        <a className="inline-flex items-center gap-1 hover:text-foreground" href={githubUrl(repo.owner, repo.name)} target="_blank" rel="noopener noreferrer nofollow">
          View on GitHub <ExternalLink className="size-3.5" />
        </a>
      </p>
    </div>
  );
}

function Body({ repo, state, user, admin, usage, path }: { repo: RepoRow; state: RepoState; user: SessionUser | null; admin: boolean; usage: RepoUsage | null; path: string }) {
  const actions = (mode: "generate" | "refresh" | "upgrade" | "admin") => (
    <RepoActions
      owner={repo.owner}
      name={repo.name}
      mode={mode}
      guest={!user}
      admin={admin}
      usage={usage}
      allowance={{ user: config.rateLimits.repoUserPerDay, guest: config.rateLimits.repoGuestPerDay }}
      turnstileSiteKey={user ? null : (config.turnstileSiteKey ?? null)}
      initial={state.job ? { status: state.job.status as "queued" | "running" | "failed", progress: state.job.progress, error: state.job.error } : null}
      pagePath={path}
    />
  );

  const a = state.analysis;
  if (!a) {
    return (
      <section className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
        <h2 className="text-lg font-medium">No diagram yet</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
          Schemata reads this repository's file tree, README and key files, and draws its parts, how they connect, and how it works.
        </p>
        <div className="mt-6 flex justify-center">{actions("generate")}</div>
      </section>
    );
  }

  const g = a.graph;
  const byGroup = g.groups.map((grp) => ({ grp, parts: g.parts.filter((p) => p.group === grp.id) }));
  const label = (id: string) => g.parts.find((p) => p.id === id)?.label ?? id;
  return (
    <>
      {a.layout ? (
        <RepoViewer key={a.id + String(a.createdAt)} graph={g} layout={a.layout} owner={repo.owner} name={repo.name} sha={a.sha}>
          <RepoDiagram graph={g} layout={a.layout} />
        </RepoViewer>
      ) : (
        <Notice label="Diagram unavailable" text="The layout could not be generated. You can still browse the analysis below." />
      )}

      {a.layout && <section><RepoHeader repo={repo} /></section>}
      {/* Admins get one bar with a free Regenerate; the notices below then carry no button of their own. */}
      {admin && <AdminBar analysis={a}>{actions("admin")}</AdminBar>}
      {state.outdated ? (
        <Notice label="Outdated:" text="this repository has newer commits than this diagram.">{!admin && actions("refresh")}</Notice>
      ) : state.olderEngine ? (
        <Notice label="Improved diagram available:" text="Schemata reads repositories better than when this diagram was made.">
          {!admin && actions("upgrade")}
        </Notice>
      ) : (
        !admin && state.job && <div>{actions("refresh")}</div>
      )}

      <RepoFeedback key={"rating-" + a.id} analysisId={a.id} />
      <DeferredGuide key={a.id} owner={repo.owner} name={repo.name} sha={a.sha} signed={!!user} siteKey={user ? null : config.turnstileSiteKey ?? null} ownAiKey={config.aiConnectSiteKey ?? null} allowance={user ? config.askLimits.user : config.askLimits.guest} graph={g} facts={a.facts} notes={a.insights} />
      {a.notes.length > 0 && <section className="space-y-3">
        {a.notes.map((n) => (
          <p key={n} className="text-sm text-muted-foreground">
            {n}
          </p>
        ))}
      </section>}

      <section>
        {g.edges.length > 0 && (
          <details>
            <summary className="cursor-pointer font-medium">Connections ({g.edges.length})</summary>
            <ul className="space-y-1.5 text-sm">
              {g.edges.map((e, i) => (
                <li key={i}>
                  <a href={`#part-${e.from}`} className="font-medium hover:underline">
                    {label(e.from)}
                  </a>{" "}
                  <span className="text-muted-foreground">{e.label || "→"}</span>{" "}
                  <a href={`#part-${e.to}`} className="font-medium hover:underline">
                    {label(e.to)}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="space-y-6">
        <h2 className="text-xl font-semibold tracking-tight">Parts</h2>
        {byGroup.map(({ grp, parts }) => (
          <div key={grp.id}>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <span className="size-2.5 rounded-sm" style={{ background: TONES.light[grp.layer ?? layerForKind(grp.kind)].title }} aria-hidden />
              {grp.label}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {parts.map((p) => (
                <article key={p.id} id={`part-${p.id}`} className="scroll-mt-20 rounded-xl border border-border p-4 target:ring-2 target:ring-primary">
                  <h4 className="font-medium">{p.label}</h4>
                  <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
                  {p.paths.length > 0 && (
                    <ul className="mt-3 space-y-1 text-xs">
                      {p.paths.map((path) => {
                        const isDir = path.endsWith("/");
                        return (
                          <li key={path}>
                            <a
                              className="inline-flex min-h-6 items-center gap-1.5 font-mono text-muted-foreground hover:text-foreground"
                              href={githubUrl(repo.owner, repo.name, a.sha, path.replace(/\/$/, ""), isDir)}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                            >
                              {isDir ? <Folder className="size-3.5" /> : <FileText className="size-3.5" />}
                              {path}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Analysed at commit <span className="font-mono">{a.sha.slice(0, 7)}</span> on{" "}
          {new Date(a.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}. Generated by AI from the repository's files; it can be
          wrong.
        </p>
      </section>
    </>
  );
}

function Notice({ label, text, children }: { label: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <span>
        <span className="font-medium">{label}</span> {text}
      </span>
      {children && <div className="ml-auto">{children}</div>}
    </div>
  );
}

/** For admins only: which engine and model made this analysis, how long it took and what it cost, and a free rerun. */
function AdminBar({ analysis: a, children }: { analysis: RepoAnalysis; children: React.ReactNode }) {
  const facts = [
    `engine v${a.engineVersion}`,
    a.model ?? "unknown model",
    a.isMock ? "mock" : null,
    a.totalMs !== null ? `${(a.totalMs / 1000).toFixed(0)} s` : null,
    a.costUsd !== null ? `$${a.costUsd.toFixed(a.costUsd < 0.01 ? 4 : 2)}` : "cost unknown",
    new Date(a.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }),
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-sm">
      <span className="font-medium">Admin</span>
      <span className="text-muted-foreground">{facts.join(" · ")}</span>
      <div className="ml-auto">{children}</div>
    </div>
  );
}

function Unavailable({ requested, message, user }: { requested: { owner: string; name: string }; message: string; user: SessionUser | null }) {
  return (
    <RepoShell user={user} back="/">
      <section className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-2xl font-semibold tracking-tight break-all">
          {requested.owner}/{requested.name}
        </h1>
        <p className="mt-3 text-muted-foreground">{message}</p>
        <Button asChild className="mt-6">
          <Link href="/">Back to Schemata</Link>
        </Button>
      </section>
    </RepoShell>
  );
}
