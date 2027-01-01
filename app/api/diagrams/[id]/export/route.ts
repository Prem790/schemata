import { dbEnabled } from "@/lib/db/pool";
import { getExportDiagram } from "@/lib/db/exports";
import { DIAGRAM_FORMATS, type DiagramFormat, diagramFile } from "@/lib/export/files";
import { canRead, fail, send, tooMany } from "@/lib/export/http";
import { takeRender } from "@/lib/export/limits";
import { clientNetwork } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/diagrams/:id/export?format=png|svg|puml|mmd|drawio[&share=<token>][&inline=1]
 * One diagram as a file, for its owner or anyone with a live share link to its version.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!dbEnabled()) return fail(404, "history_disabled", "Saving is off on this server.");
  const { id } = await ctx.params;
  const format = new URL(req.url).searchParams.get("format") as DiagramFormat;
  if (!DIAGRAM_FORMATS.includes(format)) return fail(400, "invalid_format", `format must be one of ${DIAGRAM_FORMATS.join(", ")}.`);
  if (!UUID.test(id)) return fail(404, "not_found", "Diagram not found.");
  // PNG is rendered by the PlantUML server: limited per visitor. The other formats are stored text.
  if (format === "png") {
    const limit = takeRender(clientNetwork(req));
    if (!limit.ok) return tooMany(limit.retryAfterSec, req);
  }
  try {
    const diagram = await getExportDiagram(id);
    const access = diagram && (await canRead(req, { id: diagram.versionId, ownerId: diagram.ownerId }));
    if (!diagram || !access) return fail(404, "not_found", "Diagram not found.");
    const file = await diagramFile(diagram, format, diagram.title);
    if (!file) {
      return format === "png"
        ? fail(503, "render_unavailable", "Couldn't render the image right now. Try again shortly.")
        : fail(404, "format_unavailable", `This diagram can't be exported as ${format}.`);
    }
    return send(file, req, { shared: access === "share" });
  } catch (err) {
    console.error("[export] diagram failed:", (err as Error).message);
    return fail(503, "export_failed", "Export failed. Try again shortly.");
  }
}
