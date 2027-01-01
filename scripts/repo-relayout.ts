// Recomputes stored diagram layouts from the stored graphs, with no model calls, so layout and drawing improvements
// (box sizes, spacing...) reach analyses already made. Also puts old descriptions that quote code into plain words. Admin and command line only.
//   npm run repo:relayout -- owner/repo
//   npm run repo:relayout -- --all
import { closeDb } from "@/lib/db/pool";
import { analysesForRelayout, saveLayout } from "@/lib/db/repos";
import { layoutGraph, layoutQuality } from "@/lib/repo/layout";
import { parseRepoName } from "@/lib/repo/names";
import { plainDescription } from "@/lib/repo/signals";

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const target = args.find((a) => !a.startsWith("--"));
  const [owner, name] = (target ?? "").replace(/^https:\/\/github\.com\//, "").split("/");
  const names = target ? parseRepoName(owner ?? "", name ?? "") : null;
  if (!all && !names) throw new Error("Usage: npm run repo:relayout -- owner/repo | --all");

  const rows = await analysesForRelayout(all ? null : names);
  if (!rows.length) throw new Error("No analyses found.");
  let done = 0;
  for (const r of rows) {
    try {
      const graph = { ...r.graph, parts: r.graph.parts.map((p) => ({ ...p, description: plainDescription(p.description) })) };
      const layout = await layoutGraph(graph);
      const reworded = graph.parts.some((p, i) => p.description !== r.graph.parts[i].description);
      await saveLayout(r.id, layout, reworded ? graph : undefined);
      const q = layoutQuality(r.graph, layout);
      done++;
      console.log(`${r.owner}/${r.name} @ ${r.sha.slice(0, 7)} (engine v${r.engineVersion}): ${layout.width}×${layout.height}, ${q.throughBoxes} arrows through boxes, ${q.crossings} crossings`);
    } catch (err) {
      console.error(`${r.owner}/${r.name} @ ${r.sha.slice(0, 7)}: ${(err as Error).message}`);
    }
  }
  console.log(`Laid out again: ${done} of ${rows.length}.`);
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
