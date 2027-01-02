/** "A", "A and B", "A, B and C", "A, B and 3 more". */
export function listNames(names: string[], max = 3): string {
  const shown = names.length > max ? names.slice(0, max) : names;
  const rest = names.length - shown.length;
  const items = rest ? [...shown, `${rest} more`] : shown;
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "105,578": grouped the same way for everyone, whatever the server's language. */
export function countText(n: number): string {
  return n.toLocaleString("en-US");
}
