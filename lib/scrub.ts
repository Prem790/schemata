/** Secrets that can end up inside an error: nothing of this kind may reach the log or Sentry. */
const SECRETS: [RegExp, string][] = [
  [/\/s\/[\w-]{16,}/g, "/s/[link]"], // a share link's address is its key
  [/\b(?:sk|pk|rk|gho|ghu|ghp|phx|phc)[-_][\w*-]{6,}/g, "[key]"],
  [/\bAIza[\w-]{20,}/g, "[key]"],
  [/\borg-[\w-]{6,}/g, "[organization]"],
  [/\bBearer\s+\S+/gi, "Bearer [key]"],
  [/:\/\/[^\s/:@]+:[^\s/@]+@/g, "://[login]@"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]"],
  // A diagram sent to PlantUML is written into the address.
  [/\/(svg|png)\/[\w-]{30,}/g, "/$1/[diagram]"],
];

export function scrubText(text: string): string {
  return SECRETS.reduce((t, [find, replace]) => t.replace(find, replace), text);
}

/** For Sentry's beforeSend: the same, for every text anywhere in the report. */
export function scrubEvent<T>(event: T, depth = 0): T {
  if (typeof event === "string") return scrubText(event) as T;
  if (!event || typeof event !== "object" || depth > 12) return event;
  const o = event as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "string" || (v && typeof v === "object")) o[k] = scrubEvent(v, depth + 1);
  }
  return event;
}
