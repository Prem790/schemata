/** Expand module IDs in prose. Preserve inline code, paths, URLs, commands and member expressions. */
export function proseTokens(text: string) {
  return text.split(
    /(`[^`]*`|https?:\/\/\S+|[\w./-]*\/[\w./-]+|[\w-]+(?:\.[\w-]+)+|[\w-]+)/g,
  );
}

// A previous analysis pass may mention a module that got merged into another card.
// Restrict the fallback to names ending in component nouns, leaving adjectives intact.
export function moduleWords(value: string) {
  if (
    !/^[a-z][a-z0-9]*(?:[_-][a-z0-9]+)*[_-](?:utils|helpers?|handlers?|api|sdk|facade|adapters?|services?|client|server|engine|core|runtime|models?|orchestration|middleware|routing|config|storage|lifecycle|dispatch|factory|entry|bootstrap)$/.test(
      value,
    )
  )
    return value;
  return value
    .replace(/[_-]/g, " ")
    .replace(/\b(api|sdk|http|cli|llm)\b/g, (w) => w.toUpperCase())
    .replace(/\butils$/, "utilities");
}

/** Words too small to say what a label or a name is about. */
const SMALL = new Set(["a", "an", "the", "and", "or", "of", "to", "for", "from", "in", "on", "by", "with", "its"]);
const stems = (s: string) =>
  (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !SMALL.has(w)).map((w) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/([^s])s$/, "$1") : w));

/**
 * One arrow as a sentence: "Router calls Session store." When the arrow's label already names its target ("creates
 * sessions" into "Session orchestration"), the name would be said twice, so it reads "Public API → Session orchestration: creates sessions."
 */
export function arrowSentence(from: string, label: string, to: string): string {
  const target = new Set(stems(to));
  return stems(label).some((w) => target.has(w)) ? `${from} → ${to}: ${label}.` : `${from} ${label} ${to}.`;
}
