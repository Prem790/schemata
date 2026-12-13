import type { DesignSpec, Interaction } from "@/lib/schemas";
import { DIAGRAM_LABELS } from "@/lib/uml/types";
import type { ExportDiagram } from "@/lib/db/exports";
import { toMermaid } from "./mermaid";

export type DesignDoc = {
  spec: DesignSpec;
  originalPrompt: string;
  versionNo: number;
  createdAt: string;
  diagrams: ExportDiagram[];
};

/** Text that can't break a Markdown table or list. */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim();

/**
 * The design as one Markdown document: what it is, requirements, parts, flows, then every diagram. Standalone,
 * diagrams are Mermaid (GitHub renders it) or PlantUML source; with `imageDir` (inside the ZIP) they are images
 * next to the file, with their source underneath.
 */
export function toMarkdown(doc: DesignDoc, opts: { imageDir?: string } = {}): string {
  const { spec } = doc;
  const req = spec.requirements;
  const out: string[] = [`# ${spec.title}`, "", spec.summary, ""];
  out.push(`> Design version ${doc.versionNo}, ${new Date(doc.createdAt).toISOString().slice(0, 10)}. Generated with [Schemata](https://schemata.co.in).`, "");
  out.push("## Request", "", ...doc.originalPrompt.split("\n").map((l) => `> ${l}`), "");

  if (req?.systemRole) out.push("## What we are building", "", req.systemRole, "");
  if (req?.essentials?.length) out.push("## Essentials", "", ...req.essentials.map((e) => `- ${e}`), "");
  if (req?.constraints?.length) {
    out.push("## Time limits", "", "| | Limit | From | To | If missed |", "| --- | --- | --- | --- | --- |");
    for (const c of req.constraints) out.push(`| ${cell(c.id)} | ${cell(c.budget)} | ${cell(c.startsAt)} | ${cell(c.endsAt)} | ${cell(c.onBreach)} |`);
    out.push("");
  }
  const assumptions = [...(req?.assumptions ?? []).map((a) => `${a.statement}${a.reason ? ` (${a.reason})` : ""}`), ...spec.assumptions];
  if (assumptions.length) out.push("## Assumptions", "", ...assumptions.map((a) => `- ${a}`), "");

  if (spec.goals.length) out.push("## Goals", "", ...spec.goals.map((g) => `- **${g.id}** ${g.description}`), "");
  if (spec.components.length) {
    out.push("## Components", "", "| Name | Kind | Responsibility |", "| --- | --- | --- |");
    for (const c of spec.components) out.push(`| ${cell(c.name)} | ${c.kind} | ${cell(c.responsibility)} |`);
    out.push("");
  }
  const outside = [...spec.actors.map((a) => ({ ...a, kind: "person" })), ...spec.externalSystems.map((e) => ({ ...e, kind: "outside system" }))];
  if (outside.length) {
    out.push("## People and outside systems", "", "| Name | Kind | Role |", "| --- | --- | --- |");
    for (const x of outside) out.push(`| ${cell(x.name)} | ${x.kind} | ${cell(x.description)} |`);
    out.push("");
  }
  if (spec.dataStores.length) out.push("## Data stores", "", ...spec.dataStores.map((d) => `- **${d.name}** (${d.kind})${d.holds.length ? `: ${d.holds.join(", ")}` : ""}`), "");
  if (spec.interactions.length) {
    out.push("## Flows", "");
    for (const f of spec.interactions) out.push(...flow(f));
  }

  const drawn = doc.diagrams.filter((d) => d.plantuml && d.status !== "failed");
  if (drawn.length) {
    out.push("## Diagrams", "");
    for (const d of drawn) {
      const label = DIAGRAM_LABELS[d.type] ?? d.type;
      out.push(`### ${label}`, "");
      if (d.explanation) out.push(d.explanation, "");
      const mermaid = toMermaid(d.type, d.plantuml!);
      if (opts.imageDir) {
        out.push(`![${label} diagram](${opts.imageDir}/${d.type}.svg)`, "");
        out.push("<details><summary>PlantUML source</summary>", "", "```plantuml", d.plantuml!, "```", "", "</details>", "");
      } else if (mermaid) {
        out.push("```mermaid", mermaid, "```", "");
        out.push("<details><summary>PlantUML source</summary>", "", "```plantuml", d.plantuml!, "```", "", "</details>", "");
      } else {
        out.push("```plantuml", d.plantuml!, "```", "");
      }
    }
  }
  return `${out.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

/** A flow as numbered steps, with each alternative outcome after the step where it branches. */
function flow(f: Interaction): string[] {
  const out = [`### ${f.name}${f.kind ? ` (${f.kind})` : ""}`, ""];
  if (f.trigger) out.push(`Starts when: ${f.trigger}`, "");
  f.steps.forEach((s, i) => {
    const reply = s.reply?.trim() ? ` → ${s.reply.trim()}` : "";
    out.push(`${i + 1}. ${s.from} → ${s.to}: ${s.message}${s.async ? " (async)" : ""}${reply}`);
    for (const a of f.alternatives ?? []) {
      if (a.afterStep !== i + 1) continue;
      out.push(`   - **If ${a.condition}:** ${a.steps.map((x) => `${x.from} → ${x.to}: ${x.message}`).join("; ")}. Outcome: ${a.outcome}.`);
    }
  });
  if (f.outcome) out.push("", `Outcome: ${f.outcome}`);
  return [...out, ""];
}
