import { mapAccuracy, siteFeedback } from "@/lib/feedback/site";
import { spendLast24h } from "@/lib/db/usageLog";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PageShell, PageTitle } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { config } from "@/lib/config";
import { latestDailyMaps } from "@/lib/db/dailyMaps";
import { type AuditAction, recentActions, recordVisit } from "@/lib/db/audit";
import { type Totals, adminStats } from "@/lib/db/admin";
import { dbEnabled } from "@/lib/db/pool";
import { recentAnalyses } from "@/lib/db/repos";
import { DAILY_HOUR, DAILY_REPOS } from "@/lib/repo/daily";
import { repoPagePath } from "@/lib/repo/names";
import { clientNetwork, currentUser } from "@/lib/session";
import { countText } from "@/lib/words";

export const dynamic = "force-dynamic";

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const secs = (n: number | null) => (n === null ? "–" : `${n.toFixed(1)} s`);
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");
const int = countText;
const MORNING = { made: "New map", up_to_date: "No new commits", started: "Being made", failed: "Failed" };
const ACTION: Record<AuditAction, string> = {
  account_created: "Created an account",
  signed_in: "Signed in",
  sign_in_failed: "Wrong password",
  password_reset: "Reset the password",
  account_deleted: "Deleted the account",
  admin_opened: "Opened this page",
  feedback_exported: "Downloaded feedback",
};

/** The signed-in person, if they are listed in ADMIN_EMAILS (looked up once, for the tab's title and the page). */
const admin = cache(async () => {
  if (!dbEnabled()) return null;
  const user = await currentUser(new Request("http://localhost/admin", { headers: await headers() }));
  return user && config.adminEmails.includes(user.email.toLowerCase()) ? user : null;
});

/** Others see no hint that this page exists. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await admin()) ? "Admin" : "Page not found", robots: { index: false, follow: false } };
}

/** Usage, errors and model spend for the owner. Anyone not listed in ADMIN_EMAILS gets "not found". */
export default async function AdminPage() {
  const user = await admin();
  if (!user) notFound();

  await recordVisit("admin_opened", { userId: user.id, email: user.email, ip: clientNetwork(new Request("http://localhost/admin", { headers: await headers() })) });
  const [morning, actions, s, analyses, spend, feedback, accuracy] = await Promise.all([latestDailyMaps(), recentActions(), adminStats(30), recentAnalyses(30), spendLast24h(), siteFeedback(), mapAccuracy()]);
  const maxCost = Math.max(...s.days.map((d) => d.costUsd), 0);
  const sentryOrg = process.env.SENTRY_ORG;
  const when = (at: Date | string) => new Date(at).toLocaleString("en-IN", { timeZone: s.timeZone, dateStyle: "medium", timeStyle: "short" });

  return (
    <PageShell user={user} next="/admin" className="max-w-[1440px] space-y-10">
      <div>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <PageTitle>Admin</PageTitle>
          <div className="flex flex-wrap gap-2">
            {sentryOrg && (
              <Button asChild variant="secondary" className="max-md:h-11">
                <a href={`https://${sentryOrg}.sentry.io/issues/`} target="_blank" rel="noreferrer">
                  Errors (Sentry)
                </a>
              </Button>
            )}
            {process.env.POSTHOG_KEY && (
              <Button asChild variant="secondary" className="max-md:h-11">
                <a href={(process.env.POSTHOG_HOST ?? "").includes("eu.") ? "https://eu.posthog.com" : "https://us.posthog.com"} target="_blank" rel="noreferrer">
                  Analytics (PostHog)
                </a>
              </Button>
            )}
          </div>
        </div>
        <p className="mt-4 text-lg">
          <strong className="font-semibold tabular-nums">{usd(spend)}</strong> spent in the last 24 hours{config.spendCaps.total ? `, of ${usd(config.spendCaps.total)} allowed` : " (total cap off)"}, with estimates.
        </p>
        <p className="mt-1 max-w-[80ch] text-sm text-muted-foreground">
          {int(s.usersTotal)} {s.usersTotal === 1 ? "account" : "accounts"} in total. Days are in {s.timeZone}. A design is one generation, follow-ups included; failed means no
          diagram could be made.
        </p>
      </div>

      {s.unpricedCalls > 0 && (
        <p role="alert" className="rounded-2xl border border-warning bg-card px-4 py-3 text-sm text-warning">
          {int(s.unpricedCalls)} model calls in the last 30 days have no price, so spend below is too low. Add their models to LLM_PRICES.
        </p>
      )}

      <Panel title="Totals">
        <Table
          head={["", "Last 24 hours", "Last 7 days", "Last 30 days"]}
          rows={totals([s.totals.day, s.totals.week, s.totals.month])}
        />
      </Panel>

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
              <span className="hidden h-1.5 rounded-full bg-muted-foreground sm:inline-block" style={{ width: maxCost ? `${Math.max(2, (d.costUsd / maxCost) * 64)}px` : 0 }} aria-hidden />
              {usd(d.costUsd)}
            </span>,
          ])}
        />
      </Panel>

      <div className="grid gap-x-8 gap-y-10 lg:grid-cols-2 [&>*]:min-w-0">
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
              when(f.at),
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
            when(a.createdAt),
            <Link key={a.id} href={repoPagePath(a.owner, a.name)} className="font-semibold underline decoration-input underline-offset-4 hover:text-link">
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
      <Panel title="Morning maps">
        <p className="mb-3 max-w-[80ch] text-sm text-muted-foreground">
          The latest run over the {DAILY_REPOS.length} repositories we keep mapped. It starts at {DAILY_HOUR} am and may spend {usd(config.dailyMapsUsd)} a day
          {config.dailyMapsUsd ? "" : " (off)"}.
        </p>
        <Table head={["Repository", "Result", "When", "Note"]} rows={morning.map((m) => [m.repo, MORNING[m.outcome], when(m.at), m.note ?? "–"])} empty="No run yet." />
      </Panel>
      <Panel title="Sign-ins and account actions">
        <p className="mb-3 max-w-[80ch] text-sm text-muted-foreground">
          The latest 50, kept for 90 days. A code stands for an email without an account here, such as a deleted one or a mistyped one; the same email always gives the same code.
        </p>
        <Table
          head={["When", "What", "Who", "Network", "Details"]}
          rows={actions.map((a) => [when(a.at), ACTION[a.action] ?? a.action, a.email ?? a.who ?? "–", a.ip ?? "–", a.detail ?? "–"])}
          empty="Nothing recorded yet."
        />
      </Panel>
      <Panel title="Map accuracy by engine">
        <Table head={["Engine", "Accurate", "Votes", "Accuracy"]} rows={accuracy.map(a => ["v" + a.engine_version, a.positive, a.total, pct(a.positive, a.total)])} empty="No map ratings yet." />
      </Panel>
      <Panel title="Site feedback">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">Latest 50 messages</span>
          <Button asChild variant="secondary" className="max-md:h-11">
            <a href="/api/feedback/general/export" download>
              Download all as CSV
            </a>
          </Button>
        </div>
        {feedback.length === 0 ? (
          <Empty>No feedback yet.</Empty>
        ) : (
          <div tabIndex={0} role="group" aria-label="Feedback messages" className="max-h-[32rem] divide-y overflow-y-auto rounded-2xl border bg-card px-4 shadow-sm">
            {feedback.map((f, i) => (
              <article key={i} className="space-y-1 break-words py-4 text-sm">
                <p className="whitespace-pre-wrap text-base">{f.message}</p>
                <p className="text-muted-foreground">
                  {when(f.created_at)}, {f.path}, {f.email || "anonymous"}, {f.rating ? `${f.rating} of 5` : "no rating"}
                </p>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </PageShell>
  );
}

/** One row for each number, with a column for each period. */
function totals(periods: Totals[]): React.ReactNode[][] {
  const rows: [string, (t: Totals) => string][] = [
    ["Designs", (t) => int(t.designs)],
    ["Error rate", (t) => pct(t.failed, t.designs)],
    ["Users", (t) => int(t.users)],
    ["Guests", (t) => int(t.guests)],
    ["Sign-ups", (t) => int(t.signups)],
    ["Avg time", (t) => secs(t.avgSeconds)],
    ["Repo analyses", (t) => int(t.repos)],
    ["Spend", (t) => usd(t.costUsd)],
    ["Spend per design", (t) => (t.designs ? usd(t.costUsd / t.designs) : "–")],
  ];
  return rows.map(([name, value]) => [name, ...periods.map(value)]);
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border bg-card px-4 py-6 text-sm text-muted-foreground">{children}</p>;
}

/** The first column stays in place while the rest scrolls sideways. */
function Table({ head, rows, empty = "Nothing yet." }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div tabIndex={0} role="group" aria-label={head.filter(Boolean).join(", ")} className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            {head.map((h, i) => {
              const Cell = h ? "th" : "td";
              return (
                <Cell key={h} scope={h ? "col" : undefined} className={`whitespace-nowrap px-4 py-3 font-medium ${i === 0 ? "sticky left-0 bg-card text-left" : "text-right"}`}>
                  {h}
                </Cell>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y border-t">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`whitespace-nowrap px-4 py-2.5 tabular-nums ${j === 0 ? "sticky left-0 bg-card text-left" : "text-right"}`}>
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
