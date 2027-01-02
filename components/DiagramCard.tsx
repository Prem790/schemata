"use client";

import { AlertTriangle, Code2, Image as ImageIcon, Minus, MoreHorizontal, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { svgSize } from "@/lib/diagramSheet";
import { pictureOnly } from "@/lib/pictureOnly";
import { openIssues } from "@/lib/replyText";
import { diagramName } from "@/lib/progress";
import { HOW_TO_READ } from "@/lib/uml/types";
import type { CardState } from "@/lib/useGenerationStream";
import { DiagramDownloads } from "./ExportMenus";
import { DiagramViewer } from "./DiagramViewer";
import { FeedbackForm, useDiagramFeedback, type Rating } from "./FeedbackControl";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { useDiagramSheet } from "./useDiagramSheet";

/** Buttons in a card: 36 px beside a mouse, 44 px on phones. */
const tool = "font-semibold max-md:h-11 max-sm:px-3";

/** One diagram: a white sheet that zooms and moves in a soft frame, what it shows, and what you can do with it. */
export function DiagramCard({
  card,
  canRate = false,
  title = "diagram",
  onRetry,
}: {
  card: CardState;
  /** The diagram is saved (it can be rated, and downloaded as PNG). */
  canRate?: boolean;
  /** The designed system's name, for download file names. */
  title?: string;
  /** Asks for this diagram again after it failed. */
  onRetry?: () => void;
}) {
  const [showCode, setShowCode] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState(false);
  const r = card.result;
  const name = diagramName(card.type);
  const saved = r as { feedbackRating?: Rating; feedbackTags?: string[] | null; feedbackComment?: string | null } | undefined;
  const feedback = useDiagramFeedback(canRate ? r?.id : undefined, {
    rating: saved?.feedbackRating ?? null,
    tags: saved?.feedbackTags ?? [],
    comment: saved?.feedbackComment ?? "",
  });

  // Show the SVG through an <img> so any markup inside it can never run scripts in the page.
  // The blob URL is made and freed in the same effect: a card that mounts with its SVG already there (a reopened
  // chat) then never shows a URL that React's development double-mount has already freed.
  const svg = r?.svg ?? null;
  const [svgUrl, setSvgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!svg) {
      setSvgUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([pictureOnly(svg)], { type: "image/svg+xml" }));
    setSvgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [svg]);
  const size = useMemo(() => (svg ? svgSize(svg) : null), [svg]);
  const code = showCode || (!svg && !!r?.plantuml);
  const sheet = useDiagramSheet(code ? null : size);

  const copy = async () => {
    if (!r?.plantuml) return;
    try {
      await navigator.clipboard.writeText(r.plantuml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Your browser blocked copying. Choose Show code and copy it from there.");
    }
  };

  // Still being drawn: the shape of the card. What is happening is said once, above the cards.
  if (!r && card.phase !== "failed") return <CardSkeleton title={name} />;

  const failed = card.phase === "failed";
  const problems = [...(r?.missing.length ? [`Not in the drawing: ${r.missing.join(", ")}.`] : []), ...openIssues(r?.issues ?? [])];

  return (
    <article aria-label={name} className="rounded-3xl border bg-card p-2 shadow-md" style={{ container: "card / inline-size" }}>
      <div className="d-card">
        <h2 className="d-title min-w-0 py-2.5 pl-3 text-base font-semibold sm:text-lg">
          {name}
          {r?.mode === "reused" && <span className="ml-2 whitespace-nowrap font-sans text-xs font-normal text-muted-foreground">Unchanged</span>}
        </h2>

        {r?.plantuml && (
          <div className="d-tools flex flex-wrap items-center gap-1.5 px-1 py-2">
            {svgUrl && (
              <Button variant="secondary" className={tool} onClick={() => setViewing(true)}>
                Open
              </Button>
            )}
            <DiagramDownloads type={card.type} plantuml={r.plantuml} svg={r.svg} diagramId={canRate && r.svg ? r.id : undefined} title={title} className={tool} />
            <Button variant="secondary" className={`${tool} min-w-26`} onClick={copy}>
              <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
            </Button>
            {(svg || canRate) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon" className="max-md:size-11" aria-label={`More for the ${name.toLowerCase()}`}>
                    <MoreHorizontal className="size-4" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                {/* "Something's wrong" opens a form in the card, which keeps the focus it takes. */}
                <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={(e) => rating && e.preventDefault()}>
                  {svg && (
                    <DropdownMenuItem onSelect={() => setShowCode((v) => !v)}>
                      {showCode ? <ImageIcon /> : <Code2 />} {showCode ? "Show diagram" : "Show code"}
                    </DropdownMenuItem>
                  )}
                  {canRate && (
                    <>
                      <DropdownMenuItem disabled={feedback.busy} onSelect={() => feedback.send({ rating: feedback.value.rating === 1 ? null : 1, tags: [], comment: "" })}>
                        <ThumbsUp fill={feedback.value.rating === 1 ? "currentColor" : "none"} /> {feedback.value.rating === 1 ? "Remove “Good diagram”" : "Good diagram"}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setTimeout(() => setRating(true))}>
                        <ThumbsDown fill={feedback.value.rating === -1 ? "currentColor" : "none"} /> Something&apos;s wrong
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}

        {failed && (
          <div role="alert" className="d-sheet m-1 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 px-4 py-3 text-sm">
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
            <span className="min-w-0 flex-1 break-words">
              {r?.plantuml ? "This diagram couldn't be drawn. Copy its code to draw it elsewhere. " : "This diagram wasn't made. "}
              <span className="text-muted-foreground">{r?.error ?? card.lastError}</span>
            </span>
            {onRetry && (
              <Button variant="secondary" className={tool} onClick={onRetry}>
                Try again
              </Button>
            )}
          </div>
        )}

        {failed ? null : code && r?.plantuml ? (
          <pre tabIndex={0} aria-label={`${name}: PlantUML code`} className="d-sheet max-h-[640px] overflow-auto rounded-xl bg-muted p-4 font-mono text-xs leading-5">
            {r.plantuml}
          </pre>
        ) : svg ? (
          <div className="d-sheet d-frame">
            <div {...sheet.view} className="d-view" role="group" aria-label={`${name}. Arrow keys move it, plus and minus zoom.`}>
              <div className="flex min-w-full p-4" style={size ? { width: size.w * sheet.scale + 32, height: size.h * sheet.scale + 32 } : undefined}>
                {svgUrl && (
                  <img
                    src={svgUrl}
                    alt={`${name} of ${title}`}
                    draggable={false}
                    className={size ? "m-auto max-w-none select-none" : "mx-auto max-w-full"}
                    style={size ? { width: size.w * sheet.scale, height: size.h * sheet.scale } : undefined}
                  />
                )}
              </div>
            </div>
          </div>
        ) : null}

        {svg && !code && size && (
          <div className="d-zoom m-1.5 flex items-center gap-3 justify-self-end">
            {sheet.cropped && <span className="text-xs text-muted-foreground max-sm:hidden">Drag to move</span>}
            <div role="group" aria-label={`Zoom the ${name.toLowerCase()}`} className="flex rounded-lg bg-secondary shadow-xs">
            <ZoomButton label="Zoom out" onClick={() => sheet.zoomTo(sheet.scale * 0.8)}>
              <Minus className="size-4" aria-hidden />
            </ZoomButton>
            <button
              type="button"
              className="min-w-14 rounded-md px-2 text-sm font-semibold hover:bg-accent"
              onClick={() => sheet.zoomTo(sheet.isFit && sheet.canFit ? "open" : "fit")}
              title={sheet.isFit && sheet.canFit ? "Back to a readable size" : "Show the whole diagram"}
            >
              {sheet.isFit && sheet.canFit ? "Read" : "Fit"}
            </button>
            <ZoomButton label="Zoom in" onClick={() => sheet.zoomTo(sheet.scale * 1.25)}>
              <Plus className="size-4" aria-hidden />
            </ZoomButton>
            </div>
          </div>
        )}

        {svg && (
          <div className="d-about px-3 pb-2 pt-2.5 text-sm">
            {r?.explanation && <p className="max-w-[75ch] text-secondary-foreground">{r.explanation}</p>}
            <details className="mt-1 text-muted-foreground">
              <summary className="w-fit rounded-sm py-1 text-xs hover:text-foreground max-md:min-h-11 max-md:content-center">How to read this diagram</summary>
              <p className="max-w-[75ch] pb-1 text-xs">{HOW_TO_READ[card.type]}</p>
            </details>
          </div>
        )}
      </div>

      {!failed && problems.length > 0 && (
        <div className="m-1 rounded-xl border border-warning/40 px-4 py-3 text-sm">
          <p className="font-semibold text-warning">Check this diagram</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {rating && <FeedbackForm feedback={feedback} onClose={() => setRating(false)} />}
      {viewing && svgUrl && <DiagramViewer src={svgUrl} svg={svg ?? ""} name={card.type} title={name} onClose={() => setViewing(false)} />}
    </article>
  );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-9 place-items-center rounded-lg hover:bg-accent max-md:size-11">
      {children}
    </button>
  );
}

/** A card's frame while its diagram is on the way. */
export function CardSkeleton({ title }: { title?: string }) {
  return (
    <div className="rounded-3xl border bg-card p-2 shadow-md" aria-hidden>
      {title ? <p className="py-2.5 pl-3 font-display text-lg font-semibold text-muted-foreground">{title}</p> : <div className="mx-3 my-4 h-4 w-40 rounded-sm bg-skeleton" />}
      <div className="skeleton-late">
        <div className="h-64 rounded-xl bg-skeleton sm:h-80" />
      </div>
      <div className="skeleton-late px-3 py-4">
        <div className="h-3.5 w-3/5 rounded-sm bg-skeleton" />
      </div>
    </div>
  );
}
