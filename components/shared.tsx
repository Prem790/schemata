import { AlertTriangle, Check, Loader2 } from "lucide-react";
import type { CardState } from "@/lib/useGenerationStream";

export const fmtSeconds = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

export function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Small status icon for a diagram: waiting, working, valid, valid-with-notes, failed. */
export function PhaseIcon({ card }: { card: CardState }) {
  if (card.phase === "done") {
    const r = card.result;
    const notes = r?.status === "repaired" || !!r?.issues.length || !!r?.missing.length;
    return <Check size={13} className={notes ? "text-amber-600" : "text-emerald-600"} />;
  }
  if (card.phase === "failed") return <AlertTriangle size={13} className="text-red-500" />;
  if (card.phase === "waiting") return <span className="inline-block h-1.5 w-1.5 rounded-full bg-zinc-300" />;
  return <Loader2 size={13} className="animate-spin text-zinc-400" />;
}
