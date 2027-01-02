import { NextResponse } from "next/server";
import { z } from "zod";
import { captureServer } from "@/lib/analytics/server";
import { recordAction } from "@/lib/db/audit";
import { dbEnabled } from "@/lib/db/pool";
import * as store from "@/lib/db/store";
import { readJson } from "@/lib/http/json";
import { clientNetwork, currentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ confirmEmail: z.string().max(320) });

/** Sign-in cookies to clear (Better Auth adds __Secure- on HTTPS). */
const COOKIES = ["schemata.session_token", "schemata.session_data", "schemata.dont_remember"];

/**
 * DELETE /api/account { confirmEmail }: deletes the signed-in user's account and everything in it, at once and for
 * good. The person must type their account's email to confirm. Signs them out.
 */
export async function DELETE(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ error: { code: "no_accounts", message: "Accounts are off." } }, { status: 404 });
  const user = await currentUser(req);
  if (!user) return NextResponse.json({ error: { code: "not_signed_in", message: "Sign in first." } }, { status: 401 });

  const parsed = Body.safeParse((await readJson(req)).value);
  if (!parsed.success || parsed.data.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json(
      { error: { code: "email_mismatch", message: "Type your account's email exactly to confirm." } },
      { status: 400 },
    );
  }

  try {
    await store.deleteUser(user.id);
  } catch (err) {
    console.error("[account] delete failed:", (err as Error).message);
    return NextResponse.json({ error: { code: "db_unavailable", message: "Couldn't delete the account. Try again in a minute." } }, { status: 503 });
  }

  await recordAction("account_deleted", { email: user.email, ip: clientNetwork(req) });
  captureServer("account_deleted", user.id);
  const res = NextResponse.json({ deleted: true });
  for (const name of COOKIES) {
    res.cookies.set(name, "", { path: "/", maxAge: 0 });
    res.cookies.set(`__Secure-${name}`, "", { path: "/", maxAge: 0, secure: true });
  }
  return res;
}
