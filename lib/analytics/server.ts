import { safeProperties } from "./privacy";
// Product events sent from the server (PostHog), only when POSTHOG_KEY is set: sign-ups, designs made, guest chats
// saved after sign-up, share links and deleted accounts. Fire and forget: never awaited by a request, never throws.
// distinct_id is an account id, "guest:<random guest id>" or "api"; never an email address.

type Props = Record<string, string | number | boolean | null | undefined>;

export function captureServer(event: string, distinctId: string, properties: Props = {}): void {
  const key = process.env.POSTHOG_KEY;
  if (!key || /[@?]/.test(distinctId)) return;
  const host = (process.env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/+$/, "");
  const anonymous = !distinctId || distinctId.startsWith("guest:") || distinctId === "api";
  fetch(`${host}/i/v0/e/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: key,
      event,
      distinct_id: distinctId || "anonymous",
      properties: { ...safeProperties(event, properties), channel: "server", ...(anonymous ? { $process_person_profile: false } : {}) },
      timestamp: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(5000),
  }).catch((err) => console.error(`[analytics] ${event} not sent:`, (err as Error).message));
}

/** Analytics only. Never use an untrusted header as a user id or for rate limits. */
export function visitor(req: Request, fallback: string) {
  const id = req.headers.get("x-schemata-visitor");
  return id && /^guest:[a-f0-9-]{36}$/i.test(id) ? id : fallback;
}
