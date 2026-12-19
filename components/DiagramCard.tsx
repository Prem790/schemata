"use client";

import { AlertTriangle, Check, Code2, Copy, Image as ImageIcon, Info, Maximize2 } from "lucide-react";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import type { CardState } from "@/lib/useGenerationStream";
import { DIAGRAM_LABELS, HOW_TO_READ } from "@/lib/uml/types";
import { DiagramDownloads } from "./ExportMenus";
import { DRAWING_PHRASES, PhaseIcon, fmtSeconds, pickFor } from "./shared";
import { DiagramViewer } from "./DiagramViewer";
import { FeedbackControl } from "./FeedbackControl";

function phaseText(card: CardState & { planned?: "new" | "update" | "reuse" }, designOpen: boolean): string {
  if (card.phase === "waiting") return "Waiting for the design…";
  if (card.phase === "generating") return pickFor(card.id, DRAWING_PHRASES);
  if (card.phase === "repairing") return card.repairReason === "quality" ? "Making the UML police happy…" : "Fixing a syntax slip…";
  if (card.phase === "failed") return "Failed";
  const r = card.result;
  if (r?.mode === "reused") return "Unchanged";
  const prefix = r?.mode === "updated" ? "Updated" : "";
  if (r?.status === "repaired") return `${prefix ? `${prefix} · r` : "R"}epaired ${r.repairs === 1 ? "once" : `${r.repairs}×`}`;
  // "Valid" only when nothing is open; a diagram of a design with open problems merely renders.
  const clean = !designOpen && !r?.missing.length && !r?.issues.length;
  return prefix || (clean ? "Valid" : "Renders");
}

export function DiagramCard({
  card,
  canRate = false,
  designOpen = false,
  title = "diagram",
}: {
  card: CardState & { planned?: "new" | "update" | "reuse" };
  /** The diagram is saved (it can be rated, and downloaded as PNG). */
  canRate?: boolean;
  /** The designed system's name, for download file names. */
  title?: string;
  /** The design this diagram came from still has open problems. */
  designOpen?: boolean;
}) {
  const [showCode, setShowCode] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [copied, setCopied] = useState(false);
  const r = card.result;
  const label = DIAGRAM_LABELS[card.type];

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
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    setSvgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [svg]);

  const copy = async () => {
    if (!r?.plantuml) return;
    try {
      await navigator.clipboard.writeText(r.plantuml);
      toast.success("PlantUML copied");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const codeVisible = showCode || (!svg && !!r?.plantuml);

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <header className="flex items-center gap-2 border-b border-zinc-200 py-1.5 pl-4 pr-1.5 dark:border-zinc-800">
        <h3 className="text-sm font-medium">{label}</h3>
        <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
          <PhaseIcon card={card} /> {phaseText(card, designOpen)}
        </span>
        <div className="ml-auto flex items-center">
          {canRate && r && (card.phase === "done" || card.phase === "failed") && (
            <>
              <FeedbackControl
                diagramId={r.id}
                initial={{
                  rating: (r as { feedbackRating?: 1 | -1 | null }).feedbackRating ?? null,
                  tags: (r as { feedbackTags?: string[] | null }).feedbackTags ?? [],
                  comment: (r as { feedbackComment?: string | null }).feedbackComment ?? "",
                }}
              />
              <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
            </>
          )}
          {svgUrl && (
            <button className="icon-btn" onClick={() => setViewing(true)} title="Open full size" aria-label="Open full size">
              <Maximize2 size={15} />
            </button>
          )}
          {svgUrl && r?.plantuml && (
            <button className="icon-btn" onClick={() => setShowCode((v) => !v)} title={showCode ? "Show diagram" : "Show code"} aria-label={showCode ? "Show diagram" : "Show code"}>
              {showCode ? <ImageIcon size={15} /> : <Code2 size={15} />}
            </button>
          )}
          {r?.plantuml && (
            <button className="icon-btn" onClick={copy} title="Copy PlantUML" aria-label="Copy PlantUML">
              {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
            </button>
          )}
          {r?.plantuml && (card.phase === "done" || card.phase === "failed") && (
            <DiagramDownloads type={card.type} plantuml={r.plantuml} svg={r.svg} diagramId={canRate && r.svg ? r.id : undefined} title={title} />
          )}
        </div>
      </header>

      {/* Diagrams always sit on white so they stay readable in dark mode. */}
      <div className="bg-white">
        {svgUrl && !showCode && (
          <button type="button" onClick={() => setViewing(true)} className="flex w-full cursor-zoom-in justify-center overflow-hidden p-4" title="Click to open full size">
            <img src={svgUrl} alt={`${label} diagram`} className="max-h-[560px] max-w-full object-contain animate-in fade-in-0 duration-300" />
          </button>
        )}
        {codeVisible && r?.plantuml && <pre className="max-h-[560px] overflow-auto p-4 font-mono text-xs leading-relaxed text-zinc-800">{r.plantuml}</pre>}
        {!r && card.phase !== "failed" && (
          <div className="p-4">
            <div className="h-48 animate-pulse rounded-lg bg-zinc-100" />
          </div>
        )}
      </div>

      {card.phase === "failed" && (
        <div className="flex gap-2 border-t border-zinc-200 px-4 py-2.5 text-xs text-red-700 dark:border-zinc-800 dark:text-red-400">
          <AlertTriangle size={14} className="mt-px shrink-0" />
          <span className="break-words">{r?.error ?? card.lastError ?? "Generation failed."}</span>
        </div>
      )}

      {r?.svg && (
        <details open className="group border-t border-zinc-200 px-4 py-2.5 text-sm dark:border-zinc-800">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
            <Info size={13} />
            About this diagram
          </summary>
          <div className="mt-1.5 space-y-1.5 leading-relaxed">
            {r.explanation && <p className="text-zinc-700 dark:text-zinc-300">{r.explanation}</p>}
            <p className="text-xs text-zinc-500">
              <span className="font-medium">How to read it: </span>
              {HOW_TO_READ[card.type]}
            </p>
          </div>
        </details>
      )}

      {r?.svg && (
        <footer className="border-t border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {r.required.length > 0 && (
              <span>
                {r.required.length - r.missing.length}/{r.required.length} design elements
                {r.missing.length > 0 && <span className="text-amber-600"> · missing {r.missing.join(", ")}</span>}
              </span>
            )}
            {card.type === "component" && r.issues.length === 0 && <span>UML rules pass</span>}
            <span className="ml-auto tabular-nums">{fmtSeconds(r.latencyMs)}</span>
          </div>
          {r.issues.length > 0 && (
            <details className="mt-1 text-amber-700 dark:text-amber-500">
              <summary className="cursor-pointer">{r.issues.length} UML rule issue{r.issues.length > 1 ? "s" : ""}</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {r.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </details>
          )}
        </footer>
      )}

      {viewing && svgUrl && <DiagramViewer src={svgUrl} svg={r?.svg ?? ""} name={card.type} title={`${label} diagram`} onClose={() => setViewing(false)} />}
    </article>
  );
}
