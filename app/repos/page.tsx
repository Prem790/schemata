import { FunnelLink } from "@/components/FunnelLink";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Star } from "lucide-react";

import { RepoShell } from "@/components/repo/RepoScreen";
import { galleryLanguages, listGallery } from "@/lib/db/repos";
import { dbEnabled } from "@/lib/db/pool";
import { repoPagePath } from "@/lib/repo/names";
import { currentUser } from "@/lib/session";
import { countText } from "@/lib/words";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Repository architecture diagrams",
  description: "Architecture diagrams of popular open-source GitHub repositories: their parts, how they connect and how they work.",
  alternates: { canonical: "/repos" },
};

const PER_PAGE = 60;

/** The gallery: analysed public repositories with 10 or more stars, most stars first. */
export default async function ReposPage({ searchParams }: { searchParams: Promise<{ page?: string; language?: string }> }) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(100, Number.parseInt(params.page ?? "1", 10) || 1));
  const language = typeof params.language === "string" ? params.language.trim().slice(0,80) : "";
  const [items,languages] = dbEnabled() ? await Promise.all([
    listGallery(PER_PAGE + 1, (page - 1) * PER_PAGE, 10, language), galleryLanguages()
  ]) : [[],[]];
  const pageUrl = (n: number) => "/repos?" + new URLSearchParams({page:String(n), ...(language ? {language} : {})});

  const user = dbEnabled() ? await currentUser(new Request("http://localhost/", { headers: await headers() })) : null;
  return (
    <RepoShell user={user} back="/repos">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">Repository diagrams</h1>
        <p className="max-w-2xl text-muted-foreground">
          How open-source projects are built. Open any public repository by swapping <span className="font-mono">github.com</span> for{" "}
          <span className="font-mono">schemata.co.in</span> in its address, or paste it here.
        </p>

      </div>
      <form action="/repos" className="flex flex-wrap items-center gap-3 text-sm">
        <label htmlFor="language">Primary language</label>
        <select key={language} name="language" id="language" defaultValue={language} className="rounded-lg border bg-background px-3 py-2">
          <option value="">All languages</option>
          {languages.map(l => <option value={l} key={l}>{l}</option>)}
        </select>
        <button className="rounded-lg border px-3 py-2 hover:bg-accent">Filter</button>
        {language && <Link href="/repos" className="underline">Clear</Link>}
        <span className="ml-auto text-muted-foreground">Most stars first</span>
      </form>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">{language ? "No diagrams match this language." : "No repositories here yet."}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.slice(0, PER_PAGE).map((r) => (
            <li key={`${r.owner}/${r.name}`}>
              <FunnelLink intent="gallery" href={repoPagePath(r.owner, r.name)} className="block h-full rounded-2xl bg-card border border-border p-6 transition hover:-translate-y-1 hover:shadow-md hover:border-primary/40">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {r.owner}/{r.name}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Star className="size-3.5" /> {countText(r.stars)}
                  </span>
                </span>
                {r.language && <span className="mt-2 block text-xs text-muted-foreground">{r.language}</span>}
                <span className="mt-4 line-clamp-3 block text-sm text-muted-foreground">{r.summary}</span>
              </FunnelLink>
            </li>
          ))}
        </ul>
      )}
      <nav className="flex justify-between text-sm" aria-label="Pages">
        {page > 1 ? <Link href={pageUrl(page - 1)}>← Previous</Link> : <span />}
        {items.length > PER_PAGE ? <Link href={pageUrl(page + 1)}>Next →</Link> : <span />}
      </nav>
    </RepoShell>
  );
}
