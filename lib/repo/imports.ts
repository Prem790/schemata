import type { SourceFile } from "./source";

/**
 * The import graph, read from the code with regular expressions (Python, JavaScript/TypeScript, Go, Java/Kotlin):
 * which file imports which. Only imports that resolve to a file in the repository count; packages from outside
 * (react, requests, fmt...) are ignored. Relative imports, index and __init__ files, tsconfig path aliases, Python
 * source roots, Go module paths and Java packages are resolved. (A real parser, tree-sitter, comes in a later phase.)
 */
export type ImportGraph = {
  /** [importing file, imported file], each pair once. */
  edges: [string, string][];
  /** Code files read for imports. */
  parsedFiles: number;
  /** Languages that had at least one file read. */
  languages: string[];
};

const MAX_EDGES = 100_000;
const JS_EXT = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "vue", "svelte", "astro"];
const JS_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|vue|svelte|astro)$/;
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** "a/b/../c/./d" → "a/c/d"; null if it climbs above the repository. */
export function joinPath(dir: string, rel: string): string | null {
  const out = dir ? dir.split("/") : [];
  for (const seg of rel.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.join("/");
}

export function buildImportGraph(files: Map<string, SourceFile>): ImportGraph {
  const paths = new Set(files.keys());
  const edges = new Set<string>();
  const out: [string, string][] = [];
  const languages = new Set<string>();
  let parsed = 0;
  const add = (from: string, to: string | null) => {
    if (!to || to === from || out.length >= MAX_EDGES) return;
    const key = `${from}\n${to}`;
    if (edges.has(key)) return;
    edges.add(key);
    out.push([from, to]);
  };

  const js = jsResolver(files, paths);
  const py = pythonResolver(paths);
  const go = goResolver(files, paths);
  const java = javaResolver(files);

  for (const f of files.values()) {
    if (f.text === null) continue;
    if (JS_RE.test(f.path)) {
      parsed++;
      languages.add("JavaScript/TypeScript");
      for (const spec of jsImports(f.text)) add(f.path, js(f.path, spec));
    } else if (f.path.endsWith(".py")) {
      parsed++;
      languages.add("Python");
      for (const imp of pythonImports(f.text)) for (const target of py(f.path, imp)) add(f.path, target);
    } else if (f.path.endsWith(".go")) {
      parsed++;
      languages.add("Go");
      for (const spec of goImports(f.text)) for (const target of go(spec)) add(f.path, target);
    } else if (/\.(java|kt)$/.test(f.path)) {
      parsed++;
      languages.add("Java/Kotlin");
      for (const spec of javaImports(f.text)) add(f.path, java(spec));
    }
  }
  return { edges: out, parsedFiles: parsed, languages: [...languages] };
}

/** How many imports go from one group to another, with `assign` putting each file in a group (null: none). */
export function aggregate(graph: ImportGraph, assign: (path: string) => string | null): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const [from, to] of graph.edges) {
    const a = assign(from);
    const b = assign(to);
    if (!a || !b || a === b) continue;
    const row = out.get(a) ?? new Map<string, number>();
    row.set(b, (row.get(b) ?? 0) + 1);
    out.set(a, row);
  }
  return out;
}

/** The aggregate as a flat list, strongest first. */
export function flatten(agg: Map<string, Map<string, number>>): { from: string; to: string; count: number }[] {
  const out: { from: string; to: string; count: number }[] = [];
  for (const [from, row] of agg) for (const [to, count] of row) out.push({ from, to, count });
  return out.sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** How many files import each file. */
export function importedBy(graph: ImportGraph, include: (path: string) => boolean = () => true): Map<string, number> {
  const n = new Map<string, number>();
  for (const [from, to] of graph.edges) if (include(from)) n.set(to, (n.get(to) ?? 0) + 1);
  return n;
}

/** Puts each path in the module whose path is the longest prefix of it ("pkg/api/" holds "pkg/api/x.py"). */
export function prefixAssigner(modules: { id: string; paths: string[] }[]): (path: string) => string | null {
  const prefixes = modules.flatMap((m) => m.paths.map((p) => ({ p: p.replace(/\/$/, ""), id: m.id }))).sort((a, b) => b.p.length - a.p.length);
  return (path) => prefixes.find(({ p }) => path === p || path.startsWith(`${p}/`))?.id ?? null;
}

// ---------- JavaScript and TypeScript ----------

/** Import specifiers in JS/TS: import/export ... from, side-effect imports, require() and import(). */
export function jsImports(text: string): string[] {
  const out: string[] = [];
  // One pass over the text, never going back: what stands between "import" and the quoted name can be very long in a
  // file made to slow us down, and a single pattern for all of it would then try every way to split it.
  const head = /(?:^|[\n;}])[^\S\n]*(?:import|export)(?=\s)/g;
  const between = /[\w*{}\s,$]*/y;
  const quoted = /["']([^"'\n]+)["']/y;
  while (head.exec(text)) {
    between.lastIndex = head.lastIndex;
    const names = between.exec(text)![0].trimEnd();
    quoted.lastIndex = head.lastIndex = between.lastIndex;
    if (names && !/\sfrom$/.test(names) && !/[\n}][^\S\n]*import$/.test(names) && names.trim() !== "type") continue;
    const m = quoted.exec(text);
    if (m) out.push(m[1]);
  }
  for (const m of text.matchAll(/\b(?:require|import)\(\s*["']([^"'\n]+)["']\s*\)/g)) out.push(m[1]);
  return out;
}

type Alias = { dir: string; base: string; paths: [string, string[]][] };

function jsResolver(files: Map<string, SourceFile>, paths: Set<string>) {
  // tsconfig/jsconfig path aliases and baseUrl, applying to files under that config's folder.
  const aliases: Alias[] = [];
  // Packages of a monorepo by name: "@acme/ui" → its folder and entry.
  const packages = new Map<string, { dir: string; main: string | null }>();
  for (const f of files.values()) {
    if (f.text === null) continue;
    const b = baseOf(f.path);
    if (/^(tsconfig|jsconfig)(\.[\w-]+)?\.json$/.test(b)) {
      const json = looseJson(f.text) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | null;
      const opts = json?.compilerOptions;
      if (!opts) continue;
      const dir = dirOf(f.path);
      const base = joinPath(dir, opts.baseUrl ?? ".") ?? dir;
      aliases.push({ dir, base, paths: Object.entries(opts.paths ?? {}).filter(([, v]) => Array.isArray(v)) });
    } else if (b === "package.json") {
      const json = looseJson(f.text) as { name?: string; main?: string; module?: string; source?: string } | null;
      if (json?.name) packages.set(json.name, { dir: dirOf(f.path), main: json.source ?? json.module ?? json.main ?? null });
    }
  }
  aliases.sort((a, b) => b.dir.length - a.dir.length);

  const tryFile = (base: string | null): string | null => {
    if (base === null) return null;
    if (paths.has(base) && JS_RE.test(base)) return base;
    const stem = base.replace(/\.(js|jsx|mjs|cjs)$/, "");
    for (const e of JS_EXT) if (paths.has(`${stem}.${e}`)) return `${stem}.${e}`;
    for (const e of JS_EXT) if (paths.has(`${base}/index.${e}`)) return `${base}/index.${e}`;
    return null;
  };

  return (from: string, spec: string): string | null => {
    const clean = spec.split("?")[0];
    if (clean.startsWith(".")) return tryFile(joinPath(dirOf(from), clean));
    const config = aliases.find((a) => !a.dir || from.startsWith(`${a.dir}/`));
    if (config) {
      for (const [pattern, targets] of config.paths) {
        const star = pattern.indexOf("*");
        const matches = star < 0 ? clean === pattern : clean.startsWith(pattern.slice(0, star)) && clean.endsWith(pattern.slice(star + 1));
        if (!matches) continue;
        const rest = star < 0 ? "" : clean.slice(star, clean.length - (pattern.length - star - 1));
        for (const t of targets) {
          const hit = tryFile(joinPath(config.base, t.replace("*", rest)));
          if (hit) return hit;
        }
      }
      const fromBase = tryFile(joinPath(config.base, clean));
      if (fromBase) return fromBase;
    }
    // A package of this repository (monorepo workspaces).
    const parts = clean.split("/");
    const name = clean.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const pkg = packages.get(name);
    if (!pkg) return null;
    const sub = clean.slice(name.length + 1);
    if (sub) return tryFile(joinPath(pkg.dir, sub)) ?? tryFile(joinPath(pkg.dir, `src/${sub}`));
    return (pkg.main ? tryFile(joinPath(pkg.dir, pkg.main)) : null) ?? tryFile(joinPath(pkg.dir, "src/index")) ?? tryFile(joinPath(pkg.dir, "index"));
  };
}

/** JSON as written in tsconfig files: comments and trailing commas allowed. */
export function looseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {}
  try {
    const stripped = text.replace(/("(?:[^"\\]|\\[\s\S])*(?:"|$))|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (m, str) => str ?? "").replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(stripped);
  } catch {
    return null;
  }
}

// ---------- Python ----------

type PyImport = { level: number; module: string; names: string[] };

/** `import a.b, c` and `from .x import y, z` (also with parentheses over several lines). */
export function pythonImports(text: string): PyImport[] {
  const out: PyImport[] = [];
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.{0,30})((?:\w[\w.]*)?)[ \t]+import[ \t]+(\([^)]{0,20000}\)|[^\n#]+)/gm)) {
    const names = m[3].replace(/[()\\]/g, " ").split(",").map((s) => s.trim().split(/\s+/)[0]).filter((s) => /^\w+$/.test(s));
    out.push({ level: m[1].length, module: m[2], names });
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\r\n#]+)/gm)) {
    if (!/^[\w. \t,]+$/.test(m[1])) continue;
    for (const part of m[1].split(",")) {
      const mod = part.trim().split(/\s+/)[0];
      if (/^[\w.]+$/.test(mod)) out.push({ level: 0, module: mod, names: [] });
    }
  }
  return out;
}

/** Finds the file of a dotted Python module ("pkg.cli" → "src/pkg/cli.py" or "pkg/cli/__init__.py"). */
export function pythonModules(paths: Set<string>) {
  // Where absolute imports start: the root, every "src" folder, and the folder of each Python project file.
  const roots = new Set<string>([""]);
  for (const p of paths) {
    const b = baseOf(p);
    if (b === "pyproject.toml" || b === "setup.py" || b === "setup.cfg") {
      const d = dirOf(p);
      roots.add(d);
      roots.add(d ? `${d}/src` : "src");
    }
    const segs = p.split("/");
    const i = segs.indexOf("src");
    if (i >= 0) roots.add(segs.slice(0, i + 1).join("/"));
  }
  const rootList = [...roots];
  const moduleFile = (base: string | null): string | null => {
    if (base === null) return null;
    if (paths.has(`${base}.py`)) return `${base}.py`;
    if (paths.has(`${base}/__init__.py`)) return `${base}/__init__.py`;
    return null;
  };
  const absolute = (dotted: string): string | null => {
    const rel = dotted.replace(/\./g, "/");
    for (const r of rootList) {
      const hit = moduleFile(r ? `${r}/${rel}` : rel);
      if (hit) return hit;
    }
    return null;
  };
  return { moduleFile, absolute };
}

function pythonResolver(paths: Set<string>) {
  const { moduleFile, absolute } = pythonModules(paths);
  return (from: string, imp: PyImport): string[] => {
    if (imp.level > 0) {
      // One dot is the file's own package; each further dot goes up one folder.
      let dir: string | null = dirOf(from);
      for (let i = 1; i < imp.level; i++) {
        if (!dir) {
          dir = null;
          break;
        }
        dir = dirOf(dir);
      }
      if (dir === null) return [];
      const base = imp.module ? joinPath(dir, imp.module.replace(/\./g, "/")) : dir;
      if (base === null) return [];
      const targets = imp.names.map((n) => moduleFile(base ? `${base}/${n}` : n)).filter((x): x is string => !!x);
      if (targets.length) return targets;
      const own = moduleFile(base);
      return own ? [own] : [];
    }
    if (!imp.module) return [];
    if (imp.names.length) {
      const subs = imp.names.map((n) => absolute(`${imp.module}.${n}`)).filter((x): x is string => !!x);
      if (subs.length) return subs;
    }
    const hit = absolute(imp.module);
    return hit ? [hit] : [];
  };
}

// ---------- Go ----------

export function goImports(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/^import[ \t]+(?:[\w.]+[ \t]+)?"([^"]+)"/gm)) out.push(m[1]);
  for (const block of text.matchAll(/^import[ \t]*\(([\s\S]{0,20000}?)\)/gm)) for (const m of block[1].matchAll(/"([^"]+)"/g)) out.push(m[1]);
  return out;
}

function goResolver(files: Map<string, SourceFile>, paths: Set<string>) {
  const modules: { name: string; dir: string }[] = [];
  for (const f of files.values()) {
    if (baseOf(f.path) !== "go.mod" || f.text === null) continue;
    const name = /^module[ \t]+(\S+)/m.exec(f.text)?.[1];
    if (name) modules.push({ name, dir: dirOf(f.path) });
  }
  modules.sort((a, b) => b.name.length - a.name.length);
  // A Go import names a package (a folder): it points at that folder's main non-test file.
  const byDir = new Map<string, string[]>();
  for (const p of paths) {
    if (!p.endsWith(".go") || p.endsWith("_test.go")) continue;
    const d = dirOf(p);
    byDir.set(d, [...(byDir.get(d) ?? []), p]);
  }
  return (spec: string): string[] => {
    const mod = modules.find((m) => spec === m.name || spec.startsWith(`${m.name}/`));
    if (!mod) return [];
    const dir = joinPath(mod.dir, spec.slice(mod.name.length + 1));
    const list = dir === null ? undefined : byDir.get(dir);
    if (!list?.length) return [];
    const folder = baseOf(dir!);
    return [list.find((p) => baseOf(p) === `${folder}.go`) ?? [...list].sort()[0]];
  };
}

// ---------- Java and Kotlin ----------

export function javaImports(text: string): string[] {
  return [...text.matchAll(/^[ \t]*import[ \t]+(?:static[ \t]+)?(\w+(?:\.\w+)*(?:\.\*)?)[ \t]*;?/gm)].map((m) => m[1]);
}

function javaResolver(files: Map<string, SourceFile>) {
  const classes = new Map<string, string>();
  const packages = new Map<string, string>();
  for (const f of files.values()) {
    if (f.text === null || !/\.(java|kt)$/.test(f.path)) continue;
    const pkg = /^[ \t]*package[ \t]+([\w.]+)/m.exec(f.text)?.[1];
    if (!pkg) continue;
    classes.set(`${pkg}.${baseOf(f.path).replace(/\.(java|kt)$/, "")}`, f.path);
    if (!packages.has(pkg)) packages.set(pkg, f.path);
  }
  return (spec: string): string | null => {
    if (spec.endsWith(".*")) return packages.get(spec.slice(0, -2)) ?? classes.get(spec.slice(0, -2)) ?? null;
    // a.b.C, or a.b.C.member for static imports and nested classes.
    let s = spec;
    for (let i = 0; i < 3 && s.includes("."); i++) {
      const hit = classes.get(s);
      if (hit) return hit;
      s = s.slice(0, s.lastIndexOf("."));
    }
    return null;
  };
}
