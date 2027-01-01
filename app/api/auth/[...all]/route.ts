import { NextResponse } from "next/server";
import { createAuthGuard } from "@/lib/auth/guard";
import { getAuth } from "@/lib/auth/server";
import { dbEnabled } from "@/lib/db/pool";
import { trackEmailFailures } from "@/lib/email/failures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Like Better Auth's own limits, off in development.
const g = globalThis as unknown as { __authGuard?: ReturnType<typeof createAuthGuard> };
const guard = (g.__authGuard ??= createAuthGuard({ limits: process.env.NODE_ENV === "production" }));

/** Every sign-in endpoint (Better Auth, under /api/auth): email and password, codes, Google, GitHub, sign-out. */
async function handler(req: Request): Promise<Response> {
  if (!dbEnabled()) {
    return NextResponse.json({ error: { code: "history_disabled", message: "Sign-in is off on this server (no database)." } }, { status: 404 });
  }
  try {
    const auth = await getAuth();
    const { result, emailFailed } = await trackEmailFailures(() => guard(req, (r) => auth.handler(r)));
    // A code email that didn't go out: say so, instead of letting the page claim it was sent.
    if (emailFailed) {
      return NextResponse.json(
        { code: "EMAIL_NOT_SENT", message: "We couldn't send the email. Try again in a minute." },
        { status: 503 },
      );
    }
    return result;
  } catch (err) {
    console.error("[auth]", (err as Error).message);
    return NextResponse.json({ error: { code: "auth_unavailable", message: "Sign-in is unavailable right now. Try again shortly." } }, { status: 503 });
  }
}

export { handler as GET, handler as POST };
