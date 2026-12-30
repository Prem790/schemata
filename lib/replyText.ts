import type { DesignSpec } from "@/lib/schemas";
import { listNames } from "@/lib/words";

/** Plain wording for a finished reply: what changed, what was assumed and what is still open. */

const LABELS = ["deployment node", "external system", "state machine", "data store", "component", "actor", "entity", "flow", "goal"];

/** "+ component NotificationService" and its like (lib/generation/update.ts) as a sentence or two. */
export function changeText(changes: string[]): string {
  const parsed = changes.flatMap((c) => {
    const sign = c[0];
    const rest = c.slice(1).trim();
    const label = LABELS.find((l) => rest.startsWith(`${l} `));
    return label ? [{ sign, label, name: rest.slice(label.length + 1).trim() }] : [];
  });
  // Goals and servers follow from the parts and flows, so they are only named when nothing else changed.
  const main = parsed.filter((c) => c.label !== "goal" && c.label !== "deployment node");
  const shown = main.length ? main : parsed;
  const name = (c: (typeof parsed)[number]) =>
    c.label === "flow" ? `the “${c.name}” flow` : c.label === "goal" ? `the goal “${c.name.replace(/\.$/, "")}”` : c.name;
  return (
    [
      ["+", "Added"],
      ["~", "Changed"],
      ["−", "Removed"],
    ] as const
  )
    .map(([sign, verb]) => {
      const names = [...new Set(shown.filter((c) => c.sign === sign).map(name))];
      return names.length ? `${verb} ${listNames(names)}.` : "";
    })
    .filter(Boolean)
    .join(" ");
}

/** Problems still open, without the review's own labels. */
export function openIssues(issues: string[]): string[] {
  return [...new Set(issues.map((i) => i.replace(/^Review \((?:high|medium|low)\):\s*/i, "").trim()).filter(Boolean))];
}

/** Every choice the design made that the person didn't: shown under the reply, without having to open anything. */
export function assumptionsOf(spec: DesignSpec): string[] {
  const req = spec.requirements;
  const rank = { high: 0, medium: 1, low: 2 };
  const all = [
    ...(req?.ambiguities ?? []).map((a) => ({ impact: a.impact, text: `${a.question.trim()} ${a.choice.trim()}` })),
    ...(req?.assumptions ?? []).map((a) => ({ impact: a.impact, text: a.statement })),
    ...spec.assumptions.map((text) => ({ impact: "low" as const, text })),
  ];
  const text = all.sort((a, b) => rank[a.impact] - rank[b.impact]).map((a) => a.text.trim().replace(/[^.!?]$/, "$&."));
  return [...new Set(text)].filter(Boolean);
}
