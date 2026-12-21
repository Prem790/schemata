/** One colour per kind of area in a repository diagram (readable on light and dark backgrounds). */
const GROUP_COLOURS: Record<string, string> = {
  frontend: "#6366f1",
  backend: "#0ea5e9",
  api: "#8b5cf6",
  data: "#f59e0b",
  worker: "#14b8a6",
  infra: "#64748b",
  library: "#22c55e",
  external: "#ef4444",
  tooling: "#a855f7",
  docs: "#94a3b8",
  tests: "#84cc16",
  other: "#71717a",
};
export const groupColour = (kind: string) => GROUP_COLOURS[kind] ?? GROUP_COLOURS.other;
