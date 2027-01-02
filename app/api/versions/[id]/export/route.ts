import { captureServer, visitor } from "@/lib/analytics/server";
import { dbEnabled } from "@/lib/db/pool";
import { getExportVersion } from "@/lib/db/exports";
import { VERSION_FORMATS, type VersionFormat, versionFile } from "@/lib/export/files";
import { canRead, fail, send, tooMany } from "@/lib/export/http";
import { takeRender, withBuildSlot } from "@/lib/export/limits";
import { clientNetwork } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/versions/:id/export?format=pdf|md|zip|buildkit[&share=<token>]
 * A whole design version as a PDF, a Markdown design document, or a ZIP of the document plus every diagram file.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!dbEnabled()) return fail(404, "history_disabled", "Saving is off on this server.");
  const { id } = await ctx.params;
  const format = new URL(req.url).searchParams.get("format") as VersionFormat;
  if (!VERSION_FORMATS.includes(format)) return fail(400, "invalid_format", `format must be one of ${VERSION_FORMATS.join(", ")}.`);
  if (!UUID.test(id)) return fail(404, "not_found", "Design not found.");
  // PDF and ZIP render every diagram on the PlantUML server: limited per visitor, and a few at a time server-wide.
  // Markdown is stored text.
  const renders = format === "pdf" || format === "zip";
  if (renders) {
    const limit = takeRender(clientNetwork(req));
    if (!limit.ok) return tooMany(limit.retryAfterSec, req);
  }
  try {
    const version = await getExportVersion(id);
    const access = version && (await canRead(req, version));
    if (!version || !access) return fail(404, "not_found", "Design not found.");
    const file = renders ? await withBuildSlot(() => versionFile(version, format)) : await versionFile(version, format);
    if (!file) return fail(503, "busy", "The server is busy building other exports. Try again shortly.");
    const response = send(file, req, { shared: access === "share" });
    // Only Build Kit files carry a milestone count. Ordinary ZIP exports do not.
    if (file.milestones !== undefined)
      captureServer("buildkit_exported", access === "share" ? visitor(req,"api") : version.ownerId, { milestones: file.milestones });
    return response;
  } catch (err) {
    console.error("[export] version failed:", (err as Error).message);
    return fail(503, "export_failed", "Export failed. Try again shortly.");
  }
}
