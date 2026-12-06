/**
 * Semantic checks for UML component diagrams written in PlantUML.
 * Syntax is checked by the renderer; this checks that the diagram follows UML meaning:
 * - every declared interface is actually used by some consumer,
 * - a component never "uses" the interface it provides itself,
 * - consumers connect to a provider's interface instead of bypassing it,
 * - the boundary package doesn't just repeat the title.
 */

type Kind = "component" | "interface" | "other";
type Element = { id: string; name: string; kind: Kind; keyword?: string; stereotype?: string };
type Link = { from: string; to: string; directed: boolean; dashedOrSolid: string; label: string };

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, "$1").trim();

export function parseComponentDiagram(code: string) {
  const elements = new Map<string, Element>(); // key: id (alias or name)
  const byName = new Map<string, string>(); // lowercased display name -> id
  const links: Link[] = [];
  /** Bare names used in links that were never declared: PlantUML silently draws a stray element for each. */
  const undeclared = new Set<string>();
  let title: string | null = null;
  const packages: string[] = [];

  const add = (id: string, name: string, kind: Kind, keyword?: string, stereotype?: string) => {
    const el: Element = { id, name, kind, keyword, stereotype };
    elements.set(id, el);
    byName.set(name.toLowerCase(), id);
    return el;
  };
  const resolve = (token: string): string => {
    const t = token.trim();
    const bracket = /^\[(.+)\]$/.exec(t);
    if (bracket) {
      const name = bracket[1].trim();
      return byName.get(name.toLowerCase()) ?? add(name, name, "component").id;
    }
    const paren = /^\(\)\s*(.+)$/.exec(t);
    if (paren) {
      const name = unquote(paren[1]);
      return byName.get(name.toLowerCase()) ?? add(name, name, "interface").id;
    }
    const plain = unquote(t);
    if (elements.has(plain)) return plain;
    const found = byName.get(plain.toLowerCase());
    if (!found) undeclared.add(plain);
    return found ?? plain;
  };

  for (const rawLine of code.split("\n")) {
    const line = rawLine.replace(/'.*$/, "").trim();
    if (!line || line.startsWith("@") || line === "}" || line.startsWith("skinparam")) continue;

    const t = /^title\s+(.+)$/i.exec(line);
    if (t) {
      title = unquote(t[1]);
      continue;
    }
    const pkg = /^(package|rectangle|frame|folder|node|cloud)\s+("[^"]+"|\S+)(\s+as\s+\S+)?\s*\{?\s*$/.exec(line);
    if (pkg && line.endsWith("{")) {
      packages.push(unquote(pkg[2]));
      continue;
    }

    // [Name] <<stereo>> as alias   |   component "Name" as alias   |   component Name
    const comp =
      /^\[([^\]]+)\](?:\s*<<[^>]+>>)?(?:\s+as\s+(\w+))?(?:\s*<<[^>]+>>)?\s*$/.exec(line) ??
      /^component\s+("[^"]+"|[\w.]+)(?:\s*<<[^>]+>>)?(?:\s+as\s+(\w+))?(?:\s*<<[^>]+>>)?\s*\{?\s*$/.exec(line);
    if (comp) {
      const name = unquote(comp[1]);
      const stereo = /<<\s*([^>]+?)\s*>>/.exec(line)?.[1]?.toLowerCase();
      add(comp[2] ?? name, name, "component", "component", stereo);
      continue;
    }
    // () "Name" as alias   |   interface "Name" as alias   |   () Name
    const iface =
      /^\(\)\s+("[^"]+"|[\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(line) ??
      /^interface\s+("[^"]+"|[\w.]+)(?:\s*<<[^>]+>>)?(?:\s+as\s+(\w+))?\s*$/.exec(line);
    if (iface) {
      const name = unquote(iface[1]);
      add(iface[2] ?? name, name, "interface");
      continue;
    }
    // Other declared things (actor, database, cloud, queue, node...) without a body.
    const other = /^(actor|database|cloud|queue|node|storage|boundary|collections|file|artifact|agent|person)\s+("[^"]+"|[\w.]+)(?:\s*<<[^>]+>>)?(?:\s+as\s+(\w+))?\s*$/.exec(line);
    if (other) {
      const name = unquote(other[2]);
      add(other[3] ?? name, name, "other", other[1]);
      continue;
    }

    // Links: A --> B : label, A ..> B, A - B, B <-- A, [A] --> () "I"
    const link = /^(\[[^\]]+\]|\(\)\s*("[^"]+"|[\w.]+)|"[^"]+"|[\w.]+)\s+(<?[-.]+(?:\[[^\]]*\])?[-.]*>?)\s+(\[[^\]]+\]|\(\)\s*("[^"]+"|[\w.]+)|"[^"]+"|[\w.]+)\s*(?::\s*(.*))?$/.exec(
      line,
    );
    if (link) {
      const left = resolve(link[1]);
      const right = resolve(link[4]);
      const arrow = link[3];
      const label = link[6] ?? "";
      if (arrow.endsWith(">")) links.push({ from: left, to: right, directed: true, dashedOrSolid: arrow, label });
      else if (arrow.startsWith("<")) links.push({ from: right, to: left, directed: true, dashedOrSolid: arrow, label });
      else links.push({ from: left, to: right, directed: false, dashedOrSolid: arrow, label });
    }
  }
  return { elements, links, title, packages, undeclared };
}

/**
 * @param known Names from the design (elements and interfaces). When given, anything drawn that the design does
 *              not contain is reported: the diagram must not invent parts.
 */
export function lintComponentDiagram(code: string, known?: string[]): string[] {
  const { elements, links, title, packages, undeclared } = parseComponentDiagram(code);
  const issues: string[] = [];
  for (const u of undeclared) {
    if (!elements.has(u)) issues.push(`"${u}" is used in a link but never declared, so PlantUML draws a stray box. Use the alias of a declared element.`);
  }
  if (known?.length) {
    const sq = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const names = new Set(known.map(sq));
    for (const el of elements.values()) {
      if (!undeclared.has(el.id) && !names.has(sq(el.name))) issues.push(`${el.name} is not part of the design. Remove it, or use the design's name for it.`);
    }
  }
  const kind = (id: string) => elements.get(id)?.kind ?? "other";
  const name = (id: string) => elements.get(id)?.name ?? id;

  // Who provides each interface: an undirected link between a component and an interface.
  const providers = new Map<string, Set<string>>();
  for (const l of links) {
    if (l.directed) continue;
    const [c, i] = kind(l.from) === "interface" ? [l.to, l.from] : [l.from, l.to];
    if (kind(i) === "interface" && kind(c) !== "interface") {
      if (!providers.has(i)) providers.set(i, new Set());
      providers.get(i)!.add(c);
    }
  }

  // Consumers: directed links into an interface.
  const consumers = new Map<string, Set<string>>();
  for (const l of links) {
    if (!l.directed || kind(l.to) !== "interface") continue;
    if (!consumers.has(l.to)) consumers.set(l.to, new Set());
    consumers.get(l.to)!.add(l.from);
    if (providers.get(l.to)?.has(l.from)) {
      issues.push(`${name(l.from)} provides ${name(l.to)} but also "uses" it. Remove that link; the consumer of ${name(l.to)} should connect to it instead.`);
    }
  }

  for (const [id, el] of elements) {
    if (el.kind !== "interface") continue;
    const realConsumers = [...(consumers.get(id) ?? [])].filter((c) => !providers.get(id)?.has(c));
    if (realConsumers.length === 0) {
      issues.push(`Interface ${el.name} is declared but no consumer connects to it. Connect the component or actor that calls it with: Consumer ..> ${el.id} : uses.`);
    }
  }

  // Interfaces are offered and used; they never call anything. An interface with an outgoing arrow is
  // almost always a queue or topic drawn with the wrong symbol.
  for (const l of links) {
    if (l.directed && kind(l.from) === "interface") {
      issues.push(
        `${name(l.from)} is drawn as an interface (a circle) but points at ${name(l.to)}. Interfaces never call anything. If ${name(l.from)} is a queue or topic, declare it as queue "${name(l.from)}" and draw producer --> queue : publishes and queue --> ${name(l.to)} : delivers; otherwise reverse the arrow so ${name(l.to)} uses ${name(l.from)}.`,
      );
    }
  }

  // Direct calls that bypass an interface the target provides.
  const providedBy = new Map<string, string[]>(); // component -> its interfaces
  for (const [i, cs] of providers) for (const c of cs) providedBy.set(c, [...(providedBy.get(c) ?? []), i]);
  for (const l of links) {
    if (!l.directed || kind(l.to) !== "component" || kind(l.from) === "interface") continue;
    const ifaces = providedBy.get(l.to);
    if (ifaces?.length && l.from !== l.to) {
      issues.push(
        `${name(l.from)} connects directly to ${name(l.to)}. Connect it to ${name(l.to)}'s interface (${ifaces.map(name).join(" or ")}) instead.`,
      );
    }
  }

  // A UI reaches data only through a service interface.
  const BACKEND = new Set(["database", "queue", "storage", "collections", "cloud", "file"]);
  const isUi = (id: string) => elements.get(id)?.stereotype === "ui";
  const isBackend = (id: string) => BACKEND.has(elements.get(id)?.keyword ?? "");
  for (const l of links) {
    const [ui, other] = isUi(l.from) ? [l.from, l.to] : isUi(l.to) ? [l.to, l.from] : [null, null];
    if (ui && other && isBackend(other)) {
      const via = [...providers.keys()].filter((i) => ![...(providers.get(i) ?? [])].includes(ui)).map(name);
      issues.push(
        `UI ${name(ui)} connects directly to ${name(other)}. Remove that link; the UI should reach it through a service interface${via.length ? ` (e.g. ${via.slice(0, 2).join(" or ")})` : ""}, and that service connects to ${name(other)}.`,
      );
    }
  }

  // Nothing floats: every declared component, store, external system and actor is connected.
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  for (const [id, el] of elements) {
    if (el.kind !== "interface" && !linked.has(id)) {
      issues.push(`${el.name} is declared but not connected to anything. Connect it to the element that uses it.`);
    }
  }

  if (title && packages.some((p) => p.toLowerCase() === title!.toLowerCase())) {
    issues.push(`The boundary package repeats the title "${title}". Give the package a short different name (e.g. the platform name).`);
  }

  return [...new Set(issues)].slice(0, 25);
}

/**
 * Free, deterministic clean-up for component diagrams: removes interface circles that nothing uses (and the line
 * attaching them to their provider). Models often give a scheduler a "TriggerAPI" that no one calls; deleting it is
 * correct UML and saves a whole LLM repair. Interfaces with a consumer, or that point at something (a queue drawn as
 * a circle, which the lint explains), are left alone.
 */
export function pruneUnusedInterfaces(code: string): { code: string; removed: string[] } {
  const { elements, links } = parseComponentDiagram(code);
  const kind = (id: string) => elements.get(id)?.kind ?? "other";
  const touchedByOthers = new Set<string>();
  const providerLinks = new Map<string, Set<string>>();
  for (const l of links) {
    for (const [self, other] of [[l.from, l.to], [l.to, l.from]] as const) {
      if (kind(self) !== "interface") continue;
      const isProvider = !l.directed && kind(other) !== "interface";
      if (isProvider) {
        if (!providerLinks.has(self)) providerLinks.set(self, new Set());
        providerLinks.get(self)!.add(other);
      } else {
        touchedByOthers.add(self); // used by a consumer, or pointing somewhere: not ours to delete
      }
    }
  }
  const unused = [...elements.values()].filter((e) => e.kind === "interface" && !touchedByOthers.has(e.id));
  if (!unused.length) return { code, removed: [] };

  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refs = unused.map((e) => new RegExp(`(^|[\\s(])(${esc(e.id)}|"${esc(e.name)}")(?=$|[\\s:])`));
  const isLink = (line: string) => /\s<?[-.]+(\[[^\]]*\])?[-.]*>?\s/.test(` ${line} `);
  const isDecl = (line: string) => /^\s*(\(\)|interface\s)/.test(line);
  const kept = code.split("\n").filter((line) => {
    const bare = line.replace(/'.*$/, "");
    if (!(isDecl(bare) || isLink(bare))) return true;
    return !refs.some((re) => re.test(bare));
  });
  return { code: kept.join("\n"), removed: unused.map((e) => e.name) };
}
