import { captureServer, visitor } from "@/lib/analytics/server";
import { NextResponse } from "next/server";
import { versionForShareToken } from "@/lib/db/exports";
import { currentUserId } from "@/lib/session";
import type { ExportFile } from "./files";

export function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * How this request may read the given version: through a live share link for exactly that version
 * (?share=<token>), as its signed-in owner, or not at all (null: callers answer "not found", so ids can't be
 * probed). The answer also decides caching: only reads through a share link may be cached publicly.
 */
export async function canRead(req: Request, version: { id: string; ownerId: string }): Promise<"owner" | "share" | null> {
  const share = new URL(req.url).searchParams.get("share");
  if (share && (await versionForShareToken(share)) === version.id) return "share";
  return (await currentUserId(req)) === version.ownerId ? "owner" : null;
}

/** 429 for a visitor over the image-export limit. */
export function tooMany(retryAfterSec: number, req: Request) {
  captureServer("limit_hit", visitor(req, "api"), { kind: "design", limit: "export_rate" });
  const res = fail(429, "rate_limited", "Too many image exports. Wait a minute and try again.");
  res.headers.set("Retry-After", String(retryAfterSec));
  return res;
}

/**
 * Sends an export. Downloads are attachments; ?inline=1 shows it in the page (used for diagram images). SVG is
 * locked down by a content security policy so a diagram opened on its own can never run scripts.
 */
export function send(file: ExportFile, req: Request, opts: { shared: boolean }): Response {
  const inline = new URL(req.url).searchParams.get("inline") === "1";
  const headers = new Headers({
    "Content-Type": file.contentType,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.filename}"`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    // Shared links can be turned off at any moment, so nothing is cached for long.
    "Cache-Control": opts.shared ? "public, max-age=60" : "private, max-age=60",
  });
  if (opts.shared) headers.set("X-Robots-Tag", "noindex");
  const body = typeof file.body === "string" ? file.body : Buffer.from(file.body);
  return new Response(body, { headers });
}
