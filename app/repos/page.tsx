import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { LanguageFilter } from "@/components/repo/LanguageFilter";
import { MapCard } from "@/components/repo/MapCard";
import { RepoShell } from "@/components/repo/RepoScreen";
import { dbEnabled } from "@/lib/db/pool";
import { countGallery, galleryLanguages, listGallery } from "@/lib/db/repos";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Repository architecture diagrams",
  description: "Architecture diagrams of popular open-source GitHub repositories: their parts, how they connect and how they work.",
  alternates: { canonical: "/repos" },
};

const PER_PAGE = 10;
const pageLink = "inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-semibold transition-colors hover:bg-accent";

/** The gallery: analysed public repositories with 10 or more stars, most stars first. */
export default async function ReposPage({ searchParams }: { searchParams: Promise<{ page?: string; language?: string }> }) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(250, Number.parseInt(params.page ?? "1", 10) || 1));
  const language = typeof params.language === "string" ? params.language.trim().slice(0, 80) : "";
  const [items, languages, total] = dbEnabled()
    ? await Promise.all([listGallery(PER_PAGE, (page - 1) * PER_PAGE, 10, language), galleryLanguages(), countGallery(10, language)])
    : [[], [], 0];
  const pages = Math.ceil(total / PER_PAGE);
  const pageUrl = (n: number) => "/repos?" + new URLSearchParams({ page: String(n), ...(language ? { language } : {}) });
  const user = dbEnabled() ? await currentUser(new Request("http://localhost/", { headers: await headers() })) : null;
  return (
    <RepoShell user={user} back="/repos">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-4 lg:pt-8">
        <div className="max-w-3xl">
          <h1 className="text-balance text-[2.125rem] font-semibold leading-10 tracking-[-0.035em] lg:text-[2.75rem] lg:leading-[3.125rem]">How open-source projects are built</h1>
          <p className="mt-3 text-secondary-foreground lg:text-lg">
            Open any public repository by swapping <strong className="font-semibold text-foreground">github.com</strong> for{" "}
            <strong className="font-semibold text-foreground">schemata.co.in</strong> in its address.
          </p>
        </div>
        <LanguageFilter languages={languages} value={language} />
      </div>
      {items.length === 0 ? (
        <div className="rounded-3xl border border-dashed px-6 py-14 text-center text-muted-foreground">
          <p>{page > 1 ? "That's past the last page of the gallery." : language ? `No maps in ${language} yet.` : "No repositories here yet."}</p>
          {(page > 1 || language) && (
            <Link href={page > 1 ? pageUrl(1) : "/repos"} className={`${pageLink} mt-3 text-foreground`}>
              {page > 1 ? "Go to the first page" : "See every map"}
            </Link>
          )}
        </div>
      ) : (
        <>
          <h2 className="sr-only">Maps, most stars first</h2>
          <ul className="gallery-list">
            {items.map((r, i) => (
              <li key={`${r.owner}/${r.name}`}>
                <MapCard repo={r} first={i < 3} />
              </li>
            ))}
          </ul>
        </>
      )}
      {items.length > 0 && pages > 1 && (
        <nav className="grid grid-cols-[1fr_auto_1fr] items-center" aria-label="Pages">
          {page > 1 ? (
            <Link href={pageUrl(page - 1)} className={`${pageLink} justify-self-start`}>
              <ArrowLeft className="size-4" aria-hidden /> Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm tabular-nums text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={pageUrl(page + 1)} className={`${pageLink} justify-self-end`}>
              Next <ArrowRight className="size-4" aria-hidden />
            </Link>
          )}
        </nav>
      )}
    </RepoShell>
  );
}
