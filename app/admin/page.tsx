import { mapAccuracy, siteFeedback } from "@/lib/feedback/site";
import { spendLast24h } from "@/lib/db/usageLog";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/Logo";
import { config } from "@/lib/config";
import { type Totals, adminStats } from "@/lib/db/admin";
import { dbEnabled } from "@/lib/db/pool";
import { recentAnalyses } from "@/lib/db/repos";
import { repoPagePath } from "@/lib/repo/names";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const secs = (n: number | null) => (n === null ? "–" : `${n.toFixed(1)} s`);
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const int = (n: number) => n.toLocaleString("en-IN");

/** Usage, errors and model spend for the owner. Anyone not listed in ADMIN_EMAILS gets "not found". */
export default async function AdminPage() {
  if (!dbEnabled()) notFound();
  const user = await currentUser(new Request("http://localhost/admin", { headers: await headers() }));
  if (!user || !config.adminEmails.includes(user.email.toLowerCase())) notFound();

  const [s, analyses, spend, feedback, accuracy] = await Promise.all([adminStats(30), recentAnalyses(30), spendLast24h(), siteFeedback(), mapAccuracy()]);
  const maxCost = Math.max(...s.days.map((d) => d.costUsd), 0);
  const sentryOrg = process.env.SENTRY_ORG;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Schemata home">
            <Logo size={24} />
            <span>Schemata admin</span>
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted-foreground">
            {sentryOrg && (
              <a href={`https://${sentryOrg}.sentry.io/issues/`} target="_blank" rel="noreferrer" className="hover:text-foreground">
                Errors (Sentry)
              </a>
            )}
            {process.env.POSTHOG_KEY && (
              <a href={(process.env.POSTHOG_HOST ?? "").includes("eu.") ? "https://eu.posthog.com" : "https://us.posthog.com"} target="_blank" rel="noreferrer" className="hover:text-foreground">
                Analytics (PostHog)
              </a>
            )}
            <Link href="/chat" className="hover:text-foreground">
              App
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-2 text-sm">Last 24 hours including estimated costs · {usd(spend)} {config.spendCaps.total ? "of " + usd(config.spendCaps.total) : "(total cap off)"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {int(s.usersTotal)} accounts in total. Days are in {s.timeZone}. A design is one generation, follow-ups included; failed means no
            diagram could be made.
          </p>
        </div>

        {s.unpricedCalls > 0 && (
          <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {int(s.unpricedCalls)} model calls in the last 30 days have no price, so spend below is too low. Add their models to LLM_PRICES.
          </p>
        )}

        <section className="grid gap-4 md:grid-cols-3" aria-label="Totals">
          <TotalsCard title="Last 24 hours" t={s.totals.day} />
          <TotalsCard title="Last 7 days" t={s.totals.week} />
          <TotalsCard title="Last 30 days" t={s.totals.month} />
        </section>

        <Panel title="Per day (last 30 days)">
          <Table
            head={["Day", "Sign-ups", "Users", "Guests", "Designs", "Failed", "Error rate", "Avg time", "Repos", "Spend"]}
            rows={s.days.map((d) => [
              d.day,
              int(d.signups),
              int(d.users),
              int(d.guests),
              int(d.designs),
              int(d.failed),
              pct(d.failed, d.designs),
              secs(d.avgSeconds),
              int(d.repos),
              <span key="c" className="flex items-center justify-end gap-2">
                <span className="hidden h-1.5 rounded-full bg-primary/60 sm:inline-block" style={{ width: maxCost ? `${Math.max(2, (d.costUsd / maxCost) * 64)}px` : 0 }} aria-hidden />
                {usd(d.costUsd)}
              </span>,
            ])}
          />
        </Panel>

        <div className="grid gap-8 lg:grid-cols-2">
          <Panel title="Model spend by step (30 days)">
            <Table
              head={["Step", "Calls", "Failed", "Tokens in", "Tokens out", "Avg time", "Spend"]}
              rows={s.byPurpose.map((p) => [p.purpose, int(p.calls), int(p.failed), int(p.tokensIn), int(p.tokensOut), `${(p.avgMs / 1000).toFixed(1)} s`, usd(p.costUsd)])}
              empty="No model calls yet."
            />
          </Panel>
          <Panel title="By model (30 days)">
            <Table
              head={["Model", "Calls", "Spend", "Repo calls", "Repo spend", "Repo avg time"]}
              rows={s.byModel.map((m) => [
                m.model,
                int(m.calls),
                usd(m.costUsd),
                int(m.repoCalls),
                usd(m.repoCostUsd),
                m.repoAvgMs === null ? "–" : `${(m.repoAvgMs / 1000).toFixed(1)} s`,
              ])}
              empty="No model calls yet."
            />
          </Panel>
          <Panel title="Top accounts by spend (30 days)">
            <Table head={["Account", "Designs", "Spend"]} rows={s.topUsers.map((u) => [u.email ?? "(deleted)", int(u.designs), usd(u.costUsd)])} empty="No designs by signed-in users yet." />
          </Panel>
          <Panel title="Latest failed designs">
            <Table
              head={["When", "Who", "Time"]}
              rows={s.recentFailures.map((f) => [
                new Date(f.at).toLocaleString("en-IN", { timeZone: s.timeZone, dateStyle: "medium", timeStyle: "short" }),
                f.kind === "user" ? "Signed in" : f.kind === "guest" ? "Guest" : "API token",
                secs(f.seconds),
              ])}
              empty="No failed designs."
            />
          </Panel>
        </div>

        <Panel title="Latest repository analyses">
          <Table
            head={["When", "Repository", "Commit", "Engine", "Model", "Parts", "Time", "Spend"]}
            rows={analyses.map((a) => [
              new Date(a.createdAt).toLocaleString("en-IN", { timeZone: s.timeZone, dateStyle: "medium", timeStyle: "short" }),
              <Link key={a.id} href={repoPagePath(a.owner, a.name)} className="hover:underline">
                {a.owner}/{a.name}
              </Link>,
              <span key={`${a.id}-sha`} className="font-mono">
                {a.sha.slice(0, 7)}
              </span>,
              `v${a.engineVersion}`,
              `${a.model ?? "–"}${a.isMock ? " (mock)" : ""}`,
              int(a.parts),
              a.totalMs === null ? "–" : secs(a.totalMs / 1000),
              a.costUsd === null ? "–" : usd(a.costUsd),
            ])}
            empty="No repositories analysed yet."
          />
        </Panel>
        <Panel title="Map accuracy by engine">
          <Table head={["Engine", "Accurate", "Votes", "Accuracy"]} rows={accuracy.map(a => ["v" + a.engine_version, a.positive, a.total, pct(a.positive, a.total)])} empty="No map ratings yet." />
        </Panel>
        <Panel title="Site feedback">
          <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
            <span>Latest 50 messages</span>
            <a className="underline" href="/api/feedback/general/export" download>Download all feedback as CSV</a>
          </div>
          <div className="max-h-[32rem] divide-y overflow-y-auto">
            {feedback.length === 0 && <p>No feedback yet.</p>}
            {feedback.map((f,i) => <article key={i} className="space-y-1 break-words py-3 text-sm">
              <p className="text-muted-foreground">{f.created_at.toISOString()} · {f.path} · {f.email || "Anonymous"} · {f.rating ? f.rating + "/5" : "No rating"}</p>
              <p className="whitespace-pre-wrap">{f.message}</p>
            </article>)}
          </div>
        </Panel>
      </main>
    </div>
  );
}

function TotalsCard({ title, t }: { title: string; t: Totals }) {
  const stats: [string, string][] = [
    ["Designs", int(t.designs)],
    ["Error rate", pct(t.failed, t.designs)],
    ["Users", int(t.users)],
    ["Guests", int(t.guests)],
    ["Sign-ups", int(t.signups)],
    ["Avg time", secs(t.avgSeconds)],
    ["Repo analyses", int(t.repos)],
    ["Spend", usd(t.costUsd)],
    ["Per design", t.designs ? usd(t.costUsd / t.designs) : "–"],
  ];
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 font-medium">{title}</h2>
      {children}
    </section>
  );
}

function Table({ head, rows, empty = "Nothing yet." }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="rounded-xl border border-border px-4 py-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`whitespace-nowrap px-3 py-2 tabular-nums ${j === 0 ? "text-left" : "text-right"}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
