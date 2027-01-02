import { ArrowRight, Check, FileText, Folder } from "lucide-react";
import Link from "next/link";
import { AnswerText } from "@/components/AnswerText";
import { FunnelLink } from "@/components/FunnelLink";
import { SiteHeader } from "@/components/SiteHeader";
import { githubUrl } from "@/lib/repo/names";
import { paperCss } from "@/lib/repo/palette";
import { ANSWER } from "@/lib/showcase/answer";
import { CHECKED, PRODUCTS, ROWS, SOURCES, WHEN } from "@/lib/showcase/compare";
import { DESIGN, KIT } from "@/lib/showcase/design";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "@/lib/showcase/list";
import type { Pictures } from "@/lib/showcase/live";
import type { Showcase } from "@/lib/showcase/map";
import { DIAGRAM_GROUPS, DIAGRAM_LABELS } from "@/lib/uml/types";
import { HeroInput } from "./HeroInput";
import { HeroRoute, Walkthrough } from "./Route";
import { FlatMap, Layer, MapCrop, MapSource, Outline, RouteBoxes, RouteLines } from "./ShowMap";
import { SiteFooter } from "./SiteNav";

const [owner, name] = SHOWCASE_REPO.split("/");

export const QUESTIONS: [string, React.ReactNode][] = [
  [
    "Which repositories can I open?",
    "Any public GitHub repository. Paste its link, or type owner/repo. If it has a saved map you see it at once. If not, you get a preview and a Generate diagram button; nothing is analysed until you press it.",
  ],
  [
    "What can a map get wrong?",
    "The parts and their descriptions are written by AI, so a name can be off or a small part can be missing. Solid arrows were read from the code. Dotted ones are the AI's reading and can be wrong. Large repositories are read in part, starting with the files that matter most, and the page says so when that happens.",
  ],
  [
    "What can a UML design get wrong?",
    "It is a design made from your description, so it fills gaps with assumptions. Those are listed under every reply. Tell it which ones are wrong and it makes a new version.",
  ],
  [
    "Do I need an account?",
    "No. Guests can open every saved map, and each day map one new repository, ask three questions and make three designs. With an account you get more of each, and your designs and questions are saved.",
  ],
  [
    "Does it work with private repositories?",
    "No. Schemata reads public repositories only.",
  ],
  [
    "Can I put a map in my README?",
    "Yes. Open the map, press Share and copy the README badge or the embed code. You can also download the map as SVG, PNG or Mermaid, or the whole guide as Markdown.",
  ],
];

function Title({ children, text }: { children: React.ReactNode; text?: React.ReactNode }) {
  return (
    <div className="max-w-[46rem]">
      <h2>{children}</h2>
      {text && <p className="lead mt-3">{text}</p>}
    </div>
  );
}

const quiet = "inline-flex min-h-11 items-center gap-1.5 font-semibold underline decoration-input underline-offset-4 transition-colors hover:text-link";

/** `show` and `pictures`: the live maps (lib/showcase/live.ts). */
export function Landing({ maxTypes, show, pictures }: { maxTypes: number; show: Showcase; pictures: Pictures }) {
  const { map, steps, solid, dotted } = show;
  const size = { width: map.width, height: map.height };
  const cited = show.cited[0];
  const folders = [...new Set(KIT.files.map((f) => f.split("/").slice(0, -1).join("/")))].filter(Boolean);
  return (
    <div className="launch">
      <style dangerouslySetInnerHTML={{ __html: paperCss() }} />
      <SiteHeader />
      <main>
        <section className="hero">
          <div className="repo-paper">
            <MapSource show={show} />
          </div>
          <div className="hero-copy">
            <h1>
              Map the repo.
              <br />
              Design the rest.
            </h1>
            <p className="lead">Follow a request through real code, or describe an idea and get the UML for it.</p>
            <HeroInput maxTypes={maxTypes} />
          </div>
          <HeroRoute steps={steps} title={map.flow} repo={SHOWCASE_REPO} size={size}>
            <div data-pan className="slab repo-paper">
              <div className="slab-sheet map-paper" />
              <Layer show={show} name="areas" />
              <svg viewBox={`0 0 ${map.width} ${map.height}`} className="slab-lines" aria-hidden focusable="false">
                <use href="#sm-lines" />
                <RouteLines show={show} />
              </svg>
              <svg viewBox={`0 0 ${map.width} ${map.height}`} className="slab-boxes" aria-hidden focusable="false">
                <use href="#sm-boxes" />
                <RouteBoxes show={show} />
              </svg>
            </div>
          </HeroRoute>
        </section>

        <section className="wide" id="maps">
          <Title text="A map comes with its main flows, played step by step. This is one from psf/requests. Each step names the part and its file, and says whether the arrow was seen in the code.">Follow one request through the code</Title>
          <div className="mt-8">
            <Walkthrough steps={steps} source={githubUrl(owner, name, map.sha, "")} size={size}>
              <FlatMap show={show} />
            </Walkthrough>
          </div>
          <FunnelLink intent="try_example" href={`/${SHOWCASE_REPO}`} prefetch={false} className={`${quiet} mt-4`}>
            Open the {SHOWCASE_REPO} map <ArrowRight className="size-4" aria-hidden />
          </FunnelLink>
        </section>

        <section className="wide ask" id="ask">
          <div>
            <Title text="An answer names the files it came from, and their parts light up on the map.">Ask, and see where the answer lives</Title>
            <div className="mt-8 space-y-4">
              <p className="ml-auto w-fit max-w-[34rem] rounded-2xl rounded-br-sm bg-secondary px-4 py-3 shadow-sm">{ANSWER.question}</p>
              <div className="max-w-[36rem]">
                <AnswerText text={ANSWER.text} />
                <p className="mt-3 text-sm text-muted-foreground">
                  From{" "}
                  {ANSWER.paths.map((p) => (
                    <a key={p} href={githubUrl(owner, name, map.sha, p)} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-xs text-foreground underline decoration-input underline-offset-4 hover:text-link">
                      {p}
                    </a>
                  ))}
                </p>
              </div>
            </div>
          </div>
          <div className="repo-paper map-paper ask-map">
            <MapCrop
              className="block size-full"
              label={`The map of ${SHOWCASE_REPO} with ${cited.label} lit`}
              view={{ x: Math.max(0, cited.box.x - 60), y: cited.box.y - 130, width: 400, height: 330 }}
            >
              <g className="stop" data-on="">
                <Outline {...cited.box} />
              </g>
            </MapCrop>
          </div>
        </section>

        <section className="wide" id="gallery">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
            <Title>Maps of projects you know</Title>
            <Link href="/repos" className={quiet}>
              See the gallery <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="gallery-wall">
            {SHOWCASE_MAPS.map((m) => {
              return (
                <li key={m.slug}>
                  <FunnelLink intent="try_example" href={`/${m.slug}`} prefetch={false} className="map-card group">
                    <span className="map-card-picture">
                      {(["light", "dark"] as const).map((t) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={t} src={pictures[m.slug][t]} alt="" loading="lazy" decoding="async" className={t === "light" ? "dark:hidden" : "hidden dark:block"} />
                      ))}
                    </span>
                    <span className="block p-5">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-display text-lg font-semibold group-hover:underline">{m.slug}</span>
                        <span className="text-sm text-muted-foreground">{m.language}</span>
                      </span>
                      <span className="mt-1 block text-sm text-secondary-foreground">{m.summary}</span>
                    </span>
                  </FunnelLink>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="band" id="design">
          <div className="wide">
            <Title text="Describe the system in a sentence. It becomes one design, and every diagram is drawn from that design, so the names agree.">One prompt, and the UML for it</Title>
            <p className="mt-8 w-fit max-w-[44rem] rounded-2xl rounded-bl-sm bg-card px-5 py-4 text-lg shadow-md">{DESIGN.prompt}</p>
            <div className="sheets">
              {(["component", "sequence"] as const).map((t) => (
                <figure key={t} className={`sheet-${t}`}>
                  <div className="sheet" tabIndex={0} role="group" aria-label={`${DIAGRAM_LABELS[t]} diagram`}>
                    {/* PlantUML's own output, on the white sheet it is drawn for. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={DESIGN[t].src} width={DESIGN[t].width} height={DESIGN[t].height} alt={`${DIAGRAM_LABELS[t]} diagram of the ${DESIGN.title}`} loading="lazy" decoding="async" />
                  </div>
                  <figcaption>{DIAGRAM_LABELS[t]} diagram</figcaption>
                </figure>
              ))}
            </div>
            <div className="mt-10 grid gap-x-10 gap-y-6 md:grid-cols-[1.2fr_1fr_1fr_1fr]">
              <div>
                <h3 className="text-xl font-semibold">All 14 UML types</h3>
                <FunnelLink intent="design_uml" href="/chat" className={`${quiet} mt-1`}>
                  Open the designer <ArrowRight className="size-4" aria-hidden />
                </FunnelLink>
              </div>
              {DIAGRAM_GROUPS.map((g) => (
                <div key={g.name}>
                  <h4 className="text-sm text-muted-foreground">{g.name}</h4>
                  <ul className="mt-1.5 space-y-1">
                    {g.types.map((t) => (
                      <li key={t.type}>{DIAGRAM_LABELS[t.type]}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="wide" id="build-kit">
          <Title text="The Build Kit is a ZIP of a design you saved: the design as text, its diagrams, and one prompt for each milestone. Your agent builds them in order.">
            Hand the design to your coding agent
          </Title>
          <div className="kit">
            <div className="kit-tree" role="group" aria-label={`Files in ${KIT.folder}.zip`}>
              <p className="mb-2 break-all font-mono text-xs font-medium">{KIT.folder}/</p>
              <ul className="font-mono text-xs leading-7">
                {[...folders.map((f) => `${f}/`), ...KIT.files]
                  .sort((a, b) => a.localeCompare(b))
                  .map((f) => {
                    const folder = f.endsWith("/");
                    const depth = f.replace(/\/$/, "").split("/").length;
                    return (
                      <li key={f} style={{ paddingLeft: `${depth * 14}px` }}>
                        <span className={`flex items-center gap-2 rounded-sm px-2 ${f === KIT.open ? "kit-open" : folder ? "" : "text-secondary-foreground"}`}>
                          {folder ? <Folder className="size-3.5 shrink-0" aria-hidden /> : <FileText className="size-3.5 shrink-0" aria-hidden />}
                          <span className="truncate">{f.replace(/\/$/, "").split("/").at(-1)}</span>
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>
            <div className="kit-file">
              <p className="mb-4 text-sm text-muted-foreground">
                Part of <span className="font-mono text-xs">{KIT.open}</span>
              </p>
              <pre className="whitespace-pre-wrap font-mono text-xs leading-6">{KIT.excerpt.join("\n\n")}</pre>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">In the chat, open Download design under a saved reply and choose Export for coding agent.</p>
        </section>

        <section className="wide" id="checked">
          <Title>Checked, not guessed</Title>
          <div className="checked">
            {[
              { ...solid, head: "Solid: read from the code", text: solid.target ? <>One file imports the other: <code>{solid.file}</code> brings in <code>{solid.target}</code>.</> : <>Found in <code>{solid.file}</code>.</> },
              { ...dotted, head: "Dotted: inferred", text: <>No import or call was found between these two parts. The AI inferred it from what they do, so check it before you rely on it.</> },
            ].map((e) => (
              <figure key={e.head}>
                <div className="repo-paper map-paper arrow-crop">
                  <MapCrop view={e.view} className="block size-full" label={`${e.from} to ${e.to}`} />
                </div>
                <figcaption>
                  <strong>{e.head}</strong>
                  <span>{e.text}</span>
                </figcaption>
              </figure>
            ))}
            <div className="uml-checks">
              <h3 className="text-xl font-semibold">Before you see a UML diagram</h3>
              <ul>
                {[
                  ["It has to draw.", "PlantUML renders it. If that fails, it is repaired and tried again."],
                  ["It has to follow the rules of its type.", "Arrows that break the notation are fixed, or listed on the card."],
                  ["It has to match the design.", "A part of the design that is missing from the drawing is named on the card."],
                ].map(([a, b]) => (
                  <li key={a}>
                    <Check className="mt-1 size-4 shrink-0 text-success" aria-hidden />
                    <span>
                      <strong className="font-semibold">{a}</strong> <span className="text-secondary-foreground">{b}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="wide" id="compare">
          <Title>Which tool for which job</Title>
          <ul className="when">
            {WHEN.map((w) => (
              <li key={w.product}>
                <strong className="font-semibold">{w.product}</strong> <span className="text-secondary-foreground">{w.use}</span>
              </li>
            ))}
          </ul>
          <table className="compare">
            <caption className="sr-only">Schemata, GitDiagram and draw.io compared</caption>
            <thead>
              <tr>
                <td />
                {PRODUCTS.map((p) => (
                  <th key={p} scope="col">
                    {p}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.what}>
                  <th scope="row">{r.what}</th>
                  {r.cells.map((c, i) => (
                    <td key={PRODUCTS[i]} data-product={PRODUCTS[i]} className={c === "Not listed" ? "text-muted-foreground" : undefined}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 max-w-[75ch] text-sm text-muted-foreground">
            Read on {CHECKED}. “Not listed” means we didn&apos;t find it on that product&apos;s pages:{" "}
            {SOURCES.map((s, i) => (
              <span key={s.href}>
                {i > 0 && ", "}
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="underline decoration-input underline-offset-4 hover:text-link">
                  {s.label}
                </a>
              </span>
            ))}
            .
          </p>
        </section>

        <section className="wide questions" id="questions">
          <h2>Questions</h2>
          <div>
            {QUESTIONS.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
