import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { LegalLinks } from "@/components/LegalPage";
import { Logo } from "@/components/Logo";
import { config } from "@/lib/config";
import { type ExportVersion, getExportVersion, versionForShareToken } from "@/lib/db/exports";
import { dbEnabled } from "@/lib/db/pool";
import { diagramFormats } from "@/lib/export/files";
import { DIAGRAM_LABELS } from "@/lib/uml/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/** The version a live link opens (loaded once per request, shared by the metadata and the page). */
const load = cache(async (token: string): Promise<ExportVersion | null> => {
  if (!dbEnabled()) return null;
  const versionId = await versionForShareToken(token);
  return versionId ? getExportVersion(versionId) : null;
});

const FORMAT_LABEL: Record<string, string> = { png: "PNG", svg: "SVG", puml: "PlantUML", mmd: "Mermaid", drawio: "draw.io" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const v = await load(token);
  // Shared designs are for the people the link was sent to: never in search results.
  const robots = { index: false, follow: false };
  if (!v) return { title: "Link not available", robots };
  // The preview image in chats and social posts: the component diagram, else the first diagram drawn.
  const preview = v.diagrams.find((d) => d.type === "component" && d.plantuml) ?? v.diagrams.find((d) => d.plantuml);
  const image = preview ? `${config.appUrl}/api/diagrams/${preview.id}/export?format=png&inline=1&share=${token}` : undefined;
  return {
    title: v.spec.title,
    description: v.spec.summary,
    robots,
    openGraph: { title: v.spec.title, description: v.spec.summary, siteName: "Schemata", type: "article", ...(image ? { images: [image] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title: v.spec.title, description: v.spec.summary },
  };
}

/** A read-only view of one shared design version: no chat, no other versions, nothing about who made it. */
export default async function SharedDesignPage({ params }: Props) {
  const { token } = await params;
  const v = await load(token);
  if (!v) notFound();
  const { spec } = v;
  const req = spec.requirements;
  const q = `share=${token}`;
  const drawn = v.diagrams.filter((d) => d.plantuml && d.status !== "failed");
  const assumptions = [...(req?.assumptions ?? []).map((a) => a.statement), ...spec.assumptions];
  const pill =
    "inline-flex items-center rounded-md border border-input px-2.5 py-1 text-xs font-medium hover:bg-accent";

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center gap-2.5 px-5 py-3">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo size={24} /> Schemata
          </Link>
          <Link href="/signup" className="ml-auto rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90">
            Design your own system
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-8">
        <p className="text-sm text-muted-foreground">Shared design, version {v.versionNo}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{spec.title}</h1>
        <p className="mt-2 max-w-3xl leading-7 text-secondary-foreground">{spec.summary}</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Download:</span>
          <a className={pill} href={`/api/versions/${v.id}/export?format=pdf&${q}`}>PDF</a>
          <a className={pill} href={`/api/versions/${v.id}/export?format=md&${q}`}>Markdown</a>
          <a className={pill} href={`/api/versions/${v.id}/export?format=zip&${q}`}>All files (ZIP)</a>
          <a className={pill} href={`/api/versions/${v.id}/export?format=buildkit&${q}`} title="Download implementation prompts, design notes and diagrams">Export for coding agent</a>
        </div>

        <section className="mt-8 grid gap-6 rounded-xl border border-border bg-card p-5 text-sm leading-6 md:grid-cols-2">
          <div>
            <h2 className="font-semibold">Request</h2>
            <p className="mt-1 whitespace-pre-line text-secondary-foreground">{v.originalPrompt}</p>
            {req?.systemRole && (
              <>
                <h2 className="mt-4 font-semibold">What we are building</h2>
                <p className="mt-1 text-secondary-foreground">{req.systemRole}</p>
              </>
            )}
            {!!req?.essentials?.length && (
              <>
                <h2 className="mt-4 font-semibold">Essentials</h2>
                <p className="mt-1 text-secondary-foreground">{req.essentials.join(" · ")}</p>
              </>
            )}
          </div>
          <div>
            {!!req?.constraints?.length && (
              <>
                <h2 className="font-semibold">Time limits</h2>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-secondary-foreground">
                  {req.constraints.map((c) => (
                    <li key={c.id}>
                      {c.budget}, from {c.startsAt} to {c.endsAt}.{c.onBreach ? ` If missed: ${c.onBreach}` : ""}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {assumptions.length > 0 && (
              <>
                <h2 className={req?.constraints?.length ? "mt-4 font-semibold" : "font-semibold"}>Assumptions</h2>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-secondary-foreground">
                  {assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>

        <div className="mt-8 space-y-8">
          {drawn.map((d) => (
            <article key={d.id} className="overflow-hidden rounded-xl border border-border bg-card">
              <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
                <h2 className="text-sm font-medium">{DIAGRAM_LABELS[d.type] ?? d.type}</h2>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  {diagramFormats(d).map((f) => (
                    <a key={f} className={pill} href={`/api/diagrams/${d.id}/export?format=${f}&${q}`}>
                      {FORMAT_LABEL[f]}
                    </a>
                  ))}
                </div>
              </header>
              {d.explanation && <p className="px-4 pt-3 text-xs leading-5 text-muted-foreground">{d.explanation}</p>}
              {/* Diagrams always sit on white; shown as an image so nothing inside the SVG can run in the page. */}
              <div className="flex justify-center overflow-x-auto bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/diagrams/${d.id}/export?format=svg&inline=1&${q}`} alt={`${DIAGRAM_LABELS[d.type] ?? d.type} diagram`} className="max-w-full" loading="lazy" />
              </div>
            </article>
          ))}
        </div>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-5xl px-5 py-5">
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
