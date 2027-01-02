import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { clientNetwork } from "@/lib/http/clientIp";
import { recordAction } from "@/lib/db/audit";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { buildGroups, toJsonl } from "@/lib/feedback/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const token = config.exportToken;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * GET /api/feedback/export  (Authorization: Bearer $EXPORT_TOKEN)
 * Training data for the RL trainer: JSON Lines, one ART trajectory group per line.
 * ?since=2026-11-01 limits to newer generations; ?format=summary returns counts instead of data.
 */
export async function GET(req: Request) {
  if (!config.exportToken) return NextResponse.json({ error: { code: "export_disabled", message: "Set EXPORT_TOKEN to enable the export." } }, { status: 404 });
  if (!authorized(req)) return NextResponse.json({ error: { code: "unauthorized", message: "Missing or wrong export token." } }, { status: 401 });
  if (!dbEnabled()) return NextResponse.json({ error: { code: "history_disabled", message: "No database configured." } }, { status: 404 });

  await recordAction("feedback_exported", { ip: clientNetwork(req), detail: "training data, with the export token" });
  const url = new URL(req.url);
  const since = url.searchParams.get("since") ?? undefined;
  if (since && Number.isNaN(Date.parse(since))) {
    return NextResponse.json({ error: { code: "invalid_request", message: "since must be a date." } }, { status: 400 });
  }
  const { groups, skipped } = buildGroups(await store.getTrainingRows(since));

  if (url.searchParams.get("format") === "summary") {
    const trajectories = groups.flatMap((g) => g.trajectories);
    return NextResponse.json({
      groups: groups.length,
      trajectories: trajectories.length,
      rated: trajectories.filter((t) => t.metadata.rated).length,
      trainable_groups: groups.filter((g) => new Set(g.trajectories.map((t) => t.reward)).size > 1).length,
      skipped_without_prompts: skipped,
    });
  }
  return new Response(toJsonl(groups), {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Content-Disposition": `attachment; filename="schemata-trajectories-${new Date().toISOString().slice(0, 10)}.jsonl"`,
    },
  });
}
