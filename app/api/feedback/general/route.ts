import { captureServer, visitor } from "@/lib/analytics/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";
import { submitFeedback } from "@/lib/feedback/site";
import { guestCookieHeader, guestIdentity } from "@/lib/guest/cookie";
import { verifyTurnstile } from "@/lib/guest/turnstile";
import { readJson } from "@/lib/http/json";
import { clientNetwork, currentUser } from "@/lib/session";

const input = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  message: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((s) => !s.includes("\0")),
  email: z.string().trim().email().max(254).optional(),
  path: z
    .string()
    .max(4096)
    .transform((s) => s.split(/[?#]/, 1)[0])
    .refine(
      (s) =>
        s.startsWith("/") && !s.startsWith("//") && !/[\\\x00-\x1f]/.test(s),
    ),
  turnstile_token: z.string().max(4096).optional(),
});
const fail = (status: number, error: string) =>
  Response.json({ error }, { status });
export async function GET(req: Request) {
  if (!dbEnabled()) return fail(503, "Feedback is unavailable.");
  const user = await currentUser(req);
  return Response.json(
    {
      signed: !!user,
      siteKey: user ? null : (config.turnstileSiteKey ?? null),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: Request) {
  if (!dbEnabled()) return fail(503, "Feedback is unavailable.");
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return fail(400, "Expected JSON.");
  // Allow a full UTF-8 message plus the page path and challenge token.
  const body = await readJson(req, 32768);
  if (body.tooLarge) return fail(413, "Feedback is too large.");
  const parsed = input.safeParse(body.value);
  if (!parsed.success) return fail(400, "Check the message, rating and email.");
  const { message, path, email, rating, turnstile_token } = parsed.data;
  const user = await currentUser(req);
  const ip = clientNetwork(req);
  if (!user && !(await verifyTurnstile(turnstile_token, req)).ok)
    return fail(403, "Verification failed. Reload and try again.");
  const guest = user ? null : guestIdentity(req);
  const ok = await submitFeedback(
    {
      message,
      path,
      rating,
      email: user ? user.email : email,
      userId: user?.id,
      guestId: guest?.id,
      agent: req.headers.get("user-agent")?.slice(0, 512) ?? null,
    },
    ip,
  );
  const distinct = user?.id ?? visitor(req, "guest:" + guest!.id);
  if (!ok) {
    captureServer("limit_hit", distinct, { kind: "feedback", limit: "feedback_hourly" });
    return fail(
      429,
      "You can send five messages per hour. Please try again later.",
    );
  }
  captureServer("feedback_submitted", distinct, { rating: rating ?? null, tags: 0 });
  return Response.json(
    { ok: true },
    {
      status: 201,
      headers: guest?.isNew
        ? { "Set-Cookie": guestCookieHeader(guest.id) }
        : {},
    },
  );
}
