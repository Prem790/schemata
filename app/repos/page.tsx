import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Star } from "lucide-react";
import { RepoInput } from "@/components/repo/RepoInput";
import { RepoShell } from "@/components/repo/RepoScreen";
import { listGallery } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { repoPagePath } from "@/lib/repo/names";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Repository architecture diagrams",
  description: "Architecture diagrams of popular open-source GitHub repositories: their parts, how they connect and how they work.",
  alternates: { canonical: "/repos" },
};

const PER_PAGE = 60;

/** The gallery: analysed public repositories with 10 or more stars, most recently analysed first. */
export default async function ReposPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = Math.max(1, Math.min(100, Number.parseInt((await searchParams).page ?? "1", 10) || 1));
  const items = dbEnabled() ? await listGallery(PER_PAGE + 1, (page - 1) * PER_PAGE) : [];
  const user = dbEnabled() ? await currentUser(new Request("http://localhost/", { headers: await headers() })) : null;
  return (
    <RepoShell user={user} back="/repos">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">Repository diagrams</h1>
        <p className="max-w-2xl text-muted-foreground">
          How open-source projects are built. Open any public repository by swapping <span className="font-mono">github.com</span> for{" "}
          <span className="font-mono">schemata.co.in</span> in its address, or paste it here.
        </p>
        <RepoInput className="max-w-xl" />
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">No repositories here yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.slice(0, PER_PAGE).map((r) => (
            <li key={`${r.owner}/${r.name}`}>
              <Link href={repoPagePath(r.owner, r.name)} className="block h-full rounded-xl border border-border p-4 transition-colors hover:bg-accent/50">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {r.owner}/{r.name}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Star className="size-3.5" /> {r.stars.toLocaleString("en-IN")}
                  </span>
                </span>
                <span className="mt-1.5 line-clamp-3 block text-sm text-muted-foreground">{r.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <nav className="flex justify-between text-sm" aria-label="Pages">
        {page > 1 ? <Link href={page === 2 ? "/repos" : `/repos?page=${page - 1}`}>← Newer</Link> : <span />}
        {items.length > PER_PAGE ? <Link href={`/repos?page=${page + 1}`}>Older →</Link> : <span />}
      </nav>
    </RepoShell>
  );
}
