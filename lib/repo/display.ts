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
