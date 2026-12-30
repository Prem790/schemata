import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";
import { listNames } from "@/lib/words";

type StreamLike = {
  running: boolean;
  spec: unknown;
  stage?: string;
  relation?: string;
  cards?: { type: DiagramType; phase: string }[];
};

/** "Sequence diagram", "Use case diagram": a diagram's name in a title. */
export const diagramName = (type: DiagramType) => `${DIAGRAM_LABELS[type]} diagram`;

/** The one line shown while a reply is being made, such as "Drawing the sequence diagram". */
export function statusText(s: StreamLike): string {
  if (s.spec) {
    const left = (s.cards ?? []).filter((c) => c.phase !== "done" && c.phase !== "failed");
    if (!left.length) return "Finishing";
    const names = listNames(left.map((c) => DIAGRAM_LABELS[c.type].toLowerCase()));
    return `${left.every((c) => c.phase === "repairing") ? "Fixing" : "Drawing"} the ${names} diagram${left.length > 1 ? "s" : ""}`;
  }
  const stage = s.stage ?? "";
  if (/not a bot/i.test(stage)) return "Checking you're not a bot";
  if (/checking the design|architect review|fixing \d+ design problem/i.test(stage)) return "Checking the design";
  if (/updating the design/i.test(stage)) return "Updating the design";
  if (/designing/i.test(stage)) return "Designing the system";
  return "Reading your request";
}

/** "19 seconds", "1 minute 5 seconds". */
export function durationText(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const unit = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return [minutes ? unit(minutes, "minute") : "", seconds ? unit(seconds, "second") : ""].filter(Boolean).join(" ");
}
