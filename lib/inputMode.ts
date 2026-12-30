import { parseRepoInput } from "@/lib/repo/names";

/** What the input bar does: open a repository's map, or start (or change) a design. */
export type InputMode = "map" | "design";

/**
 * True when the text is nothing but a GitHub repository address. Pasting one switches the bar to "Map a repo"; a link
 * inside a longer description, or a bare "input/output", leaves it alone.
 */
export function isRepoLink(text: string): boolean {
  const t = text.trim();
  return !!t && !/\s/.test(t) && /^(?:git@github\.com:|(?:https?:\/\/)?(?:www\.)?github\.com\/)/i.test(t) && parseRepoInput(t) !== null;
}

/** The diagram limit in words. No number until we know who is asking: 4 for guests, more once signed in. */
export function limitText(max: number | null): string {
  return max === null ? "Choose the diagrams to draw" : `Choose up to ${max}`;
}
