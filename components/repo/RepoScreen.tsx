import "./repo.css";
import { AlertTriangle, CircleCheck, ExternalLink, Info, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/landing/SiteNav";
import { PageTitle } from "@/components/PageShell";
import { SiteHeader } from "@/components/SiteHeader";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { isAdminEmail } from "@/lib/admin";
import { captureServer } from "@/lib/analytics/server";
import { config } from "@/lib/config";
import { type RepoUsage, repoUsage } from "@/lib/db/rateLimit";
import type { RepoAnalysis, RepoRow } from "@/lib/db/repos";
import type { RepoCheck } from "@/lib/repo/check";
import { githubUrl, repoPagePath } from "@/lib/repo/names";
import { type RepoState, repoState } from "@/lib/repo/state";
import type { SessionUser } from "@/lib/session";
import { MapDock } from "./MapDock";
import { RepoActions } from "./RepoActions";
import { RepoDiagram } from "./RepoDiagram";
import { RepoInput } from "./RepoInput";
import { RepoLists } from "./RepoLists";
import { DownloadMenu, FullScreenButton, ShareMenu } from "./RepoMenus";
import { RepoPanel } from "./RepoPanel";
import { RepoViewer } from "./RepoViewer";
import { RepoVisit } from "./RepoVisit";
import { RepoStage, StageFrame } from "./stage";
import { countText } from "@/lib/words";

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
      <Body repo={repo} state={state} checked={!check.stale} user={user} admin={admin} usage={usage} path={canonical} />
    </RepoShell>
  );
}

export function RepoShell({ user, back, children }: { user: SessionUser | null; back: string; children: React.ReactNode }) {
  const gallery = back === "/repos";
  return (
    <div className="page-tint min-h-dvh text-foreground">
      <SiteHeader user={user} next={back}>
        <RepoInput
          key={back}
          compact
          placeholder={gallery ? undefined : "Map another repo"}
          className={gallery ? "order-last lg:order-none lg:ml-auto lg:w-72 xl:w-80" : "ml-auto hidden w-72 lg:block xl:w-80"}
        />
      </SiteHeader>
      <main className="repo-main">{children}</main>
      <SiteFooter />
    </div>
  );
}

/** The name, where the map came from, and what you can do with it. `children` are the page's actions. */
function TitleBar({ repo, analysis, notice, children }: { repo: RepoRow; analysis: RepoAnalysis | null; notice?: React.ReactNode; children?: React.ReactNode }) {
  const language = analysis?.facts?.languages[0]?.name;
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-80">
        <h1 className="text-[2.125rem] font-semibold leading-10 tracking-[-0.035em] [overflow-wrap:anywhere] sm:text-4xl">
          <span className="sr-only">{repo.owner}/</span>
          {repo.name}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-sm text-muted-foreground">
            <a className="inline-flex items-center gap-1 underline decoration-border underline-offset-4 hover:text-link" href={githubUrl(repo.owner, repo.name)} target="_blank" rel="noopener noreferrer nofollow">
              {repo.owner} on GitHub <ExternalLink className="size-3.5" aria-hidden />
            </a>
            {`, ${countText(repo.stars)} ${repo.stars === 1 ? "star" : "stars"}`}
            {language && `, ${language}`}
            {analysis && (
              <span className="max-sm:hidden">
                , commit <span className="font-mono text-xs">{analysis.sha.slice(0, 7)}</span>
              </span>
            )}
          </p>
          {notice}
        </div>
        {!analysis && repo.description && <p className="mt-3 max-w-3xl text-secondary-foreground">{repo.description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

function Body({ repo, state, checked, user, admin, usage, path }: { repo: RepoRow; state: RepoState; checked: boolean; user: SessionUser | null; admin: boolean; usage: RepoUsage | null; path: string }) {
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
  if (!a)
    return (
      <>
        <TitleBar repo={repo} analysis={null} />
        {actions("generate")}
      </>
    );

  const g = a.graph;
  // While a job runs, an admin's own bar shows its progress, so the notice doesn't repeat it.
  const updates = !admin || !state.job;
  const making = state.job?.status === "queued" || state.job?.status === "running";
  const notice = making ? (
    <Notice kind="making" title="New map on its way" text="This map stays until the new one is ready.">
      {updates && actions("refresh")}
    </Notice>
  ) : state.outdated ? (
    <Notice kind="attention" title="Out of date" text="This map is out of date: the repository has newer commits.">
      {updates && actions("refresh")}
    </Notice>
  ) : state.olderEngine ? (
    <Notice kind="attention" title="Better map available" text="Schemata reads repositories better than when this map was made.">
      {updates && actions("upgrade")}
    </Notice>
  ) : checked && a.sha === repo.latestSha ? (
    // Only said when GitHub confirmed the latest commit in the last few minutes.
    <Notice kind="current" title="Up to date with the latest commit" text="Up to date with the latest commit." />
  ) : null;
  return (
    <RepoStage key={a.id + String(a.createdAt)} data={{ graph: g, facts: a.facts, notes: a.insights, sha: a.sha, owner: repo.owner, name: repo.name }}>
      {/* Paint the title, the map and the summary together: without this the summary can arrive a frame later. */}
      <link rel="expect" href="#panel-overview" blocking="render" />
      <TitleBar repo={repo} analysis={a} notice={notice}>
        <Button asChild variant="secondary" className="hidden h-11 sm:inline-flex">
          <a href={githubUrl(repo.owner, repo.name)} target="_blank" rel="noopener noreferrer nofollow">
            Open on GitHub
          </a>
        </Button>
        {a.layout && <DownloadMenu layout={a.layout} />}
        <div className="max-sm:order-first">
          <ShareMenu />
        </div>
        {a.layout && <FullScreenButton />}
      </TitleBar>
      <StageFrame>
        {a.layout ? (
          <RepoViewer layout={a.layout}>
            <RepoDiagram graph={g} layout={a.layout} />
          </RepoViewer>
        ) : (
          <div className="map-frame">
            <div className="map-canvas grid place-content-center px-6 text-center">
              <p className="text-lg font-semibold">The map could not be drawn</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">Everything else that was read is here: the overview, the flows, the files and the parts below.</p>
            </div>
          </div>
        )}
        <RepoPanel
          analysisId={a.id}
          ask={{ signed: !!user, allowance: user ? config.askLimits.user : config.askLimits.guest, siteKey: user ? null : (config.turnstileSiteKey ?? null), ownAiKey: config.aiConnectSiteKey ?? null }}
        />
        {a.layout && <MapDock />}
      </StageFrame>
      {admin && <AdminBar analysis={a}>{actions("admin")}</AdminBar>}
      <RepoLists graph={g} owner={repo.owner} name={repo.name} sha={a.sha} />
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        {a.notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
        <p>
          Read at commit <span className="font-mono text-xs">{a.sha.slice(0, 7)}</span> on {new Date(a.createdAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}. Written by AI from the repository&apos;s files, so it can be wrong.
        </p>
      </div>
    </RepoStage>
  );
}

const NOTICE = {
  attention: { icon: AlertTriangle, colour: "text-warning" },
  making: { icon: LoaderCircle, colour: "text-foreground" },
  current: { icon: CircleCheck, colour: "text-success" },
};

/** One line beside the commit, so the map keeps its place on the screen. The full sentence is in the tooltip and for screen readers. */
function Notice({ kind, title, text, children }: { kind: keyof typeof NOTICE; title: string; text: string; children?: React.ReactNode }) {
  const { icon: Icon, colour } = NOTICE[kind];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <p className={`inline-flex items-center gap-1.5 font-semibold ${colour}`} title={text}>
        <Icon className="size-4 shrink-0" aria-hidden />
        <span aria-hidden>{title}</span>
        <span className="sr-only">{text}</span>
      </p>
      {children}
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
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-sm">
      <Info className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 basis-56">
        <span className="font-semibold">Admin.</span> <span className="text-muted-foreground">{facts.join(", ")}</span>
      </p>
      {children}
    </div>
  );
}

function Unavailable({ requested, message, user }: { requested: { owner: string; name: string }; message: string; user: SessionUser | null }) {
  return (
    <RepoShell user={user} back="/">
      <section className="mx-auto w-full max-w-3xl py-14 lg:py-24">
        <PageTitle>
          {requested.owner}/{requested.name}
        </PageTitle>
        <p className="mt-4 max-w-[34rem] text-secondary-foreground sm:text-lg sm:leading-7">{message}</p>
        <Button asChild className="mt-8 h-11 px-5">
          <Link href="/">Map another repository</Link>
        </Button>
      </section>
    </RepoShell>
  );
}
