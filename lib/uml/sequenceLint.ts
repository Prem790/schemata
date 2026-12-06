/**
 * Semantic checks for UML sequence diagrams written in PlantUML (used when the model draws one; the code-drawn
 * diagram is correct by construction). The renderer only checks syntax; these catch what it silently accepts:
 * - a participant used in a message but never declared (PlantUML invents a plain box for it),
 * - a declared participant that never sends or receives anything (e.g. data entities drawn as lifelines),
 * - a participant that is not part of the design,
 * - a dashed reply going to someone who never called the sender,
 * - an asynchronous message into a database (reads and writes are calls).
 */

const KEYWORDS = "actor|participant|boundary|control|entity|database|collections|queue";
const DECL = new RegExp(`^(${KEYWORDS})\\s+("[^"]+"|[\\w.]+)(?:\\s+as\\s+(\\w+))?`, "i");
const DECL_AS_FIRST = new RegExp(`^(${KEYWORDS})\\s+(\\w+)\\s+as\\s+("[^"]+")`, "i");
const ARROW = /^("[^"]+"|[\w.]+)\s*([-.]*-+>{1,2}[xo]?|<{1,2}-+[-.]*)\s*("[^"]+"|[\w.]+)\s*(?::.*)?$/;

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, "$1");
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function lintSequenceDiagram(code: string, known?: string[]): string[] {
  const issues: string[] = [];
  const declared = new Map<string, { name: string; keyword: string }>(); // id -> display name
  const byName = new Map<string, string>();
  const used = new Set<string>();
  const undeclared = new Set<string>();
  const calls = new Set<string>(); // "caller>callee" for solid requests

  const resolve = (token: string) => {
    const t = unquote(token);
    if (declared.has(t)) return t;
    const id = byName.get(t.toLowerCase());
    if (id) return id;
    undeclared.add(t);
    return t;
  };

  for (const raw of code.split("\n")) {
    const line = raw.replace(/^\s+|\s+$/g, "");
    if (!line || line.startsWith("'") || line.startsWith("@")) continue;
    const d1 = DECL_AS_FIRST.exec(line);
    const d = d1 ? null : DECL.exec(line);
    if (d1 || d) {
      const keyword = (d1 ?? d)![1].toLowerCase();
      const name = d1 ? unquote(d1[3]) : unquote(d![2]);
      const id = d1 ? d1[2] : (d![3] ?? name);
      declared.set(id, { name, keyword });
      byName.set(name.toLowerCase(), id);
      continue;
    }
    const a = ARROW.exec(line);
    if (!a) continue;
    let [from, arrow, to] = [resolve(a[1]), a[2], resolve(a[3])];
    if (arrow.startsWith("<")) [from, to] = [to, from];
    used.add(from);
    used.add(to);
    const dashed = arrow.includes("--");
    if (!dashed) calls.add(`${from}>${to}`);
    else if (from !== to && !calls.has(`${to}>${from}`)) {
      issues.push(`${declared.get(from)?.name ?? from} sends a reply to ${declared.get(to)?.name ?? to}, but ${declared.get(to)?.name ?? to} never called it. Replies (dashed arrows) only go back to the caller.`);
    }
    if (arrow.includes(">>") && declared.get(to)?.keyword === "database") {
      issues.push(`${declared.get(from)?.name ?? from} sends an asynchronous message to database ${declared.get(to)!.name}. Reads and writes are calls: use -> and a reply if data comes back.`);
    }
  }

  for (const u of undeclared) {
    issues.push(`"${u}" sends or receives messages but is never declared. Declare it with the right keyword (actor, boundary, control, database, queue, participant), or use the alias of a declared participant.`);
  }
  for (const [id, p] of declared) {
    if (!used.has(id)) issues.push(`${p.name} is declared but never sends or receives a message. Remove it (data records are not participants).`);
  }
  if (known?.length) {
    const names = new Set(known.map(squash));
    for (const [, p] of declared) {
      if (!names.has(squash(p.name))) issues.push(`${p.name} is not part of the design. Remove it, or use the design's name for it.`);
    }
  }
  return [...new Set(issues)].slice(0, 20);
}
