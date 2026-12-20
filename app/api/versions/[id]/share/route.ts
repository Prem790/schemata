import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import { captureServer } from "@/lib/analytics/server";
import { createShareLink, getShareLink, revokeShareLink } from "@/lib/db/exports";
import { fail } from "@/lib/export/http";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const url = (token: string) => `${config.appUrl}/s/${token}`;

async function owner(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<{ userId: string; id: string } | Response> {
  if (!dbEnabled()) return fail(404, "history_disabled", "Saving is off on this server.");
  const userId = await currentUserId(req);
  if (!userId) return fail(401, "not_signed_in", "Sign in first.");
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "not_found", "Design not found.");
  return { userId, id };
}

/** GET /api/versions/:id/share: this version's live link, if one is on. { link: { url, createdAt } | null } */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await owner(req, ctx);
  if (o instanceof Response) return o;
  const link = await getShareLink(o.userId, o.id);
  return NextResponse.json({ link: link ? { url: url(link.token), createdAt: link.createdAt } : null });
}

/** POST /api/versions/:id/share: turn a read-only public link on (or return the one that's on). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await owner(req, ctx);
  if (o instanceof Response) return o;
  const link = await createShareLink(o.userId, o.id);
  if (!link) return fail(404, "not_found", "Design not found.");
  captureServer("share_link_created", o.userId);
  return NextResponse.json({ link: { url: url(link.token), createdAt: link.createdAt } });
}

/** DELETE /api/versions/:id/share: turn the link off. Anyone who opens it afterwards sees "not found". */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const o = await owner(req, ctx);
  if (o instanceof Response) return o;
  await revokeShareLink(o.userId, o.id);
  return NextResponse.json({ ok: true });
}
