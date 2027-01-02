import { NextResponse } from "next/server";
import { createAuthGuard } from "@/lib/auth/guard";
import { getAuth } from "@/lib/auth/server";
import { recordAction } from "@/lib/db/audit";
import { clientNetwork } from "@/lib/http/clientIp";
import { dbEnabled } from "@/lib/db/pool";
import { reportProblem } from "@/lib/problems";
import { trackEmailFailures } from "@/lib/email/failures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Like Better Auth's own limits, off in development.
const g = globalThis as unknown as { __authGuard?: ReturnType<typeof createAuthGuard> };
const guard = (g.__authGuard ??= createAuthGuard({
  limits: process.env.NODE_ENV === "production",
  onWrongPassword: (email, req) => recordAction("sign_in_failed", { email, ip: clientNetwork(req) }),
}));

const unavailable = () => NextResponse.json({ code: "AUTH_UNAVAILABLE", message: "Sign-in is unavailable right now. Try again in a minute." }, { status: 503 });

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
    // Better Auth answers a broken database with an empty page; the form needs words to show.
    if (result.status >= 500) {
      reportProblem("database", "sign-in failed", new Error(`sign-in answered ${result.status}`));
      return unavailable();
    }
    return result;
  } catch (err) {
    reportProblem("database", "sign-in failed", err);
    return unavailable();
  }
}

export { handler as GET, handler as POST };
