/**
 * The sidebar's date headings: Today, Yesterday, Previous 7 days, Previous 30 days, then one per month. Items keep
 * their order (newest first). `now` is given so tests don't depend on the clock.
 */
export function groupByDate<T extends { updatedAt: string | Date }>(items: T[], now = new Date()): { name: string; items: T[] }[] {
  // Counted in calendar days, so a clock change (a 23 or 25 hour day) never moves an item.
  const daysAgo = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getTime();
  const heading = (at: Date) => {
    const t = at.getTime();
    if (t >= daysAgo(0)) return "Today";
    if (t >= daysAgo(1)) return "Yesterday";
    if (t >= daysAgo(7)) return "Previous 7 days";
    if (t >= daysAgo(30)) return "Previous 30 days";
    const sameYear = at.getFullYear() === now.getFullYear();
    return at.toLocaleDateString("en", sameYear ? { month: "long" } : { month: "long", year: "numeric" });
  };
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = heading(new Date(item.updatedAt));
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].map(([name, items]) => ({ name, items }));
}
