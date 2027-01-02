import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { DownloadMenu } from "@/components/DownloadMenu";
import { PageShell, PageTitle } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { config } from "@/lib/config";
import { type ExportVersion, getExportVersion, versionForShareToken } from "@/lib/db/exports";
import { dbEnabled } from "@/lib/db/pool";
import { diagramFormats } from "@/lib/export/files";
import { svgSize } from "@/lib/uml/svgSize";
import { DIAGRAM_LABELS } from "@/lib/uml/types";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/** The version a live link opens (loaded once per request, shared by the metadata and the page). */
const load = cache(async (token: string): Promise<ExportVersion | null> => {
  if (!dbEnabled()) return null;
  const versionId = await versionForShareToken(token);
  return versionId ? getExportVersion(versionId) : null;
});

const FORMAT_LABEL: Record<string, string> = { png: "PNG image", svg: "SVG image", puml: "PlantUML source", mmd: "Mermaid", drawio: "draw.io (editable)" };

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
  const whole = (format: string) => `/api/versions/${v.id}/export?format=${format}&${q}`;
  const drawn = v.diagrams.filter((d) => d.plantuml && d.status !== "failed");
  const assumptions = [...(req?.assumptions ?? []).map((a) => a.statement), ...spec.assumptions];
  const label = (type: (typeof drawn)[number]["type"]) => DIAGRAM_LABELS[type] ?? type;
  const jump =
    "inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 font-semibold text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground lg:min-h-9 lg:w-full";

  return (
    <PageShell className="max-w-[1440px]">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="min-w-0 max-w-3xl flex-1 basis-96">
          <PageTitle>{spec.title}</PageTitle>
          <p className="mt-3 text-secondary-foreground sm:text-lg sm:leading-7">{spec.summary}</p>
          <p className="mt-3 text-sm text-muted-foreground">Shared design, version {v.versionNo}. You can look and download, but not change it.</p>
        </div>
        <DownloadMenu
          label="Download design"
          variant="default"
          align="end"
          className="h-11 px-5"
          items={[
            { label: "PDF", hint: ".pdf", description: "The summary and every diagram", href: whole("pdf") },
            { label: "Markdown design doc", hint: ".md", href: whole("md") },
            { label: "Export for coding agent", hint: ".zip", description: "The Build Kit: design, diagrams and step-by-step prompts", href: whole("buildkit") },
            { label: "All files", hint: ".zip", href: whole("zip") },
          ]}
        />
      </header>

      <div className="mt-8 grid gap-x-10 gap-y-6 lg:mt-10 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="In this design" className="self-start text-sm max-lg:-mx-4 max-lg:overflow-x-auto max-lg:px-4 max-lg:pb-1 sm:max-lg:-mx-8 sm:max-lg:px-8 lg:sticky lg:top-6">
          <ul className="flex gap-1 lg:-ml-3 lg:flex-col lg:gap-0.5">
            {drawn.map((d) => (
              <li key={d.id}>
                <a href={`#${d.type}`} className={jump}>
                  {label(d.type)}
                </a>
              </li>
            ))}
            <li>
              <a href="#about" className={jump}>
                About this design
              </a>
            </li>
          </ul>
        </nav>

        <div className="min-w-0 space-y-10">
          {drawn.map((d, i) => {
            const size = svgSize(d.svg);
            const svg = `/api/diagrams/${d.id}/export?format=svg&inline=1&${q}`;
            return (
              <article key={d.id} id={d.type} className="scroll-mt-6">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <h2 className="text-2xl font-semibold tracking-[-0.02em]">{label(d.type)} diagram</h2>
                  <div className="flex gap-2 max-sm:-ml-3.5">
                    <Button asChild variant="ghost" className="max-md:h-11">
                      <a href={svg} target="_blank" rel="noreferrer">
                        Open full size
                      </a>
                    </Button>
                    <DownloadMenu
                      label="Download"
                      align="end"
                      className="max-md:h-11"
                      items={diagramFormats(d).map((f) => ({ label: FORMAT_LABEL[f], hint: `.${f}`, href: `/api/diagrams/${d.id}/export?format=${f}&${q}` }))}
                    />
                  </div>
                </div>
                {d.explanation && <p className="mt-2 max-w-[75ch] text-secondary-foreground">{d.explanation}</p>}
                {/* Diagrams always sit on white; shown as an image so nothing inside the SVG can run in the page. */}
                <div tabIndex={0} role="group" aria-label={`${label(d.type)} diagram`} className="mt-4 flex overflow-x-auto rounded-3xl bg-white p-4 shadow-md sm:p-6">
                  {/* A wide drawing shrinks to 70% at most, so its labels can be read; after that it scrolls sideways. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={svg}
                    alt={`${label(d.type)} diagram of ${spec.title}`}
                    width={size?.width}
                    height={size?.height}
                    className="m-auto h-auto max-w-full"
                    style={size ? { minWidth: Math.round(size.width * 0.7) } : undefined}
                    loading={i === 0 ? "eager" : "lazy"}
                  />
                </div>
              </article>
            );
          })}

          <section id="about" className="scroll-mt-6 border-t pt-10">
            <h2 className="text-2xl font-semibold tracking-[-0.02em]">About this design</h2>
            <div className="mt-5 grid gap-x-12 gap-y-7 leading-6 md:grid-cols-2">
              <Detail title="What was asked for">
                <p className="whitespace-pre-line">{v.originalPrompt}</p>
              </Detail>
              {req?.systemRole && (
                <Detail title="What it is">
                  <p>{req.systemRole}</p>
                </Detail>
              )}
              {!!req?.essentials?.length && <Detail title="Must have" list={req.essentials} />}
              {!!req?.constraints?.length && (
                <Detail title="Time limits" list={req.constraints.map((c) => `${c.budget}, from ${c.startsAt} to ${c.endsAt}.${c.onBreach ? ` If missed: ${c.onBreach}` : ""}`)} />
              )}
              {assumptions.length > 0 && <Detail title="What was assumed" list={[...new Set(assumptions)]} />}
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}

function Detail({ title, list, children }: { title: string; list?: string[]; children?: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <div className="mt-1.5 max-w-[65ch] text-secondary-foreground">
        {children}
        {list && (
          <ul className="list-disc space-y-1 pl-5">
            {list.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
