import { joinPath, looseJson, pythonModules } from "./imports";
import type { RepoSource, SourceFile } from "./source";
import { isSupporting, supportKind } from "./supporting";

/**
 * Facts about a repository, worked out by code from its files (never by the model): languages, tech stack, entry
 * points and routes, how to install and run it, environment variables, and health signals. They are shown as they
 * are, and given to the model as ground truth.
 */
export type RepoFacts = {
  languages: { name: string; bytes: number; percent: number }[];
  fileCount: number;
  /** Short names for the header chips: main languages, then frameworks and tools found in the manifests. */
  stack: string[];
  dependencies: { name: string; ecosystem: Ecosystem; dev: boolean; file: string }[];
  entryPoints: { kind: "cli" | "main" | "server" | "web" | "docker"; name: string; file: string; detail: string | null }[];
  routes: { method: string; path: string; file: string }[];
  run: {
    install: string[];
    run: string[];
    scripts: { name: string; command: string; file: string }[];
    tools: { name: string; version: string; file: string }[];
  };
  envVars: { name: string; file: string }[];
  health: { tests: boolean; ci: string | null; licence: string | null; contributing: boolean; lastCommitAt: string | null };
};
type Ecosystem = "npm" | "python" | "go" | "maven" | "gradle" | "cargo" | "composer" | "ruby";

const CAPS = { languages: 8, stack: 12, dependencies: 150, entryPoints: 40, routes: 60, commands: 15, scripts: 15, envVars: 60 } as const;

const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const depth = (p: string) => p.split("/").length - 1;
const uniq = <T,>(xs: T[], key: (x: T) => string) => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = key(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export function extractFacts(src: RepoSource): RepoFacts {
  const files = [...src.files.values()];
  const text = (f: SourceFile) => f.text ?? "";
  const withText = files.filter((f) => f.text !== null);
  const runtime = withText.filter((f) => !isSupporting(f.path));
  const byName = (re: RegExp) => withText.filter((f) => re.test(baseOf(f.path))).sort((a, b) => depth(a.path) - depth(b.path));

  const dependencies = readDependencies(byName);
  const entry = findEntryPoints(src, runtime, byName);
  return {
    languages: languageMix(files),
    fileCount: files.length,
    stack: stackChips(languageMix(files), dependencies),
    dependencies: dependencies.slice(0, CAPS.dependencies),
    entryPoints: entry.slice(0, CAPS.entryPoints),
    routes: findRoutes(src, runtime).slice(0, CAPS.routes),
    run: runInfo(byName, text),
    envVars: envVars(withText).slice(0, CAPS.envVars),
    health: health(src, files, byName),
  };
}

// ---------- Languages ----------

const LANGUAGES: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript",
  cjs: "JavaScript", py: "Python", go: "Go", rs: "Rust", java: "Java", kt: "Kotlin", kts: "Kotlin", scala: "Scala", rb: "Ruby",
  php: "PHP", cs: "C#", fs: "F#", swift: "Swift", c: "C", h: "C", cc: "C++", cpp: "C++", cxx: "C++", hpp: "C++", m: "Objective-C",
  ex: "Elixir", exs: "Elixir", erl: "Erlang", dart: "Dart", lua: "Lua", zig: "Zig", hs: "Haskell", ml: "OCaml", clj: "Clojure",
  r: "R", jl: "Julia", vue: "Vue", svelte: "Svelte", astro: "Astro", html: "HTML", css: "CSS", scss: "SCSS", sass: "SCSS",
  less: "CSS", sh: "Shell", bash: "Shell", zsh: "Shell", ps1: "PowerShell", sql: "SQL", tf: "HCL", proto: "Protocol Buffers",
  sol: "Solidity", groovy: "Groovy", pl: "Perl",
};

function languageMix(files: SourceFile[]): RepoFacts["languages"] {
  const bytes = new Map<string, number>();
  for (const f of files) {
    const ext = baseOf(f.path).includes(".") ? baseOf(f.path).split(".").pop()!.toLowerCase() : "";
    const lang = LANGUAGES[ext];
    if (lang) bytes.set(lang, (bytes.get(lang) ?? 0) + f.size);
  }
  const total = [...bytes.values()].reduce((a, b) => a + b, 0);
  if (!total) return [];
  const sorted = [...bytes.entries()].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, CAPS.languages - 1);
  const rest = sorted.slice(CAPS.languages - 1).reduce((a, [, n]) => a + n, 0);
  const out = top.map(([name, n]) => ({ name, bytes: n, percent: Math.round((n / total) * 1000) / 10 }));
  if (rest) out.push({ name: "Other", bytes: rest, percent: Math.round((rest / total) * 1000) / 10 });
  return out;
}

// ---------- Dependencies and stack ----------

/** Sections of a TOML file by header ("project", "tool.poetry.dependencies"); "" is the part before the first. */
export function tomlSections(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let name = "";
  let body: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (h) {
      out.set(name, (out.get(name) ? `${out.get(name)}\n` : "") + body.join("\n"));
      name = h[1].replace(/["']/g, "");
      body = [];
    } else body.push(line);
  }
  out.set(name, (out.get(name) ? `${out.get(name)}\n` : "") + body.join("\n"));
  return out;
}
/** `key = value` pairs of a TOML section (value as written, quotes removed for plain strings). */
function tomlPairs(section: string | undefined): [string, string][] {
  if (!section) return [];
  const out: [string, string][] = [];
  for (const m of section.matchAll(/^\s*["']?([\w.\-@/]+)["']?\s*=\s*(.+?)\s*$/gm)) out.push([m[1], m[2].replace(/^["'](.*)["']$/, "$1")]);
  return out;
}
/** The strings of a TOML array value `key = [ "a", "b" ]`, possibly over several lines. */
function tomlArray(section: string | undefined, key: string): string[] {
  if (!section) return [];
  const start = new RegExp(`^\\s*${key.replace(/[-.]/g, "\\$&")}\\s*=\\s*\\[`, "m").exec(section);
  if (!start) return [];
  // Read the quoted strings up to the closing bracket (brackets inside strings, like "pkg[extra]", don't count).
  const out: string[] = [];
  for (let i = start.index + start[0].length; i < section.length; i++) {
    const c = section[i];
    if (c === "]") break;
    if (c === "#") i = section.indexOf("\n", i) < 0 ? section.length : section.indexOf("\n", i);
    else if (c === '"' || c === "'") {
      const end = section.indexOf(c, i + 1);
      if (end < 0) break;
      out.push(section.slice(i + 1, end));
      i = end;
    }
  }
  return out;
}
const pyName = (req: string) => (/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(req)?.[1] ?? "").toLowerCase().replace(/_/g, "-");

function readDependencies(byName: (re: RegExp) => SourceFile[]): RepoFacts["dependencies"] {
  const out: RepoFacts["dependencies"] = [];
  const push = (name: string, ecosystem: Ecosystem, dev: boolean, file: string) => name && out.push({ name, ecosystem, dev, file });

  for (const f of byName(/^package\.json$/)) {
    const j = looseJson(f.text!) as { dependencies?: object; devDependencies?: object; peerDependencies?: object } | null;
    for (const n of Object.keys(j?.dependencies ?? {})) push(n, "npm", false, f.path);
    for (const n of Object.keys(j?.peerDependencies ?? {})) push(n, "npm", false, f.path);
    for (const n of Object.keys(j?.devDependencies ?? {})) push(n, "npm", true, f.path);
  }
  for (const f of byName(/^pyproject\.toml$/)) {
    const s = tomlSections(f.text!);
    for (const d of tomlArray(s.get("project"), "dependencies")) push(pyName(d), "python", false, f.path);
    for (const [k] of tomlPairs(s.get("tool.poetry.dependencies"))) if (k !== "python") push(k.toLowerCase(), "python", false, f.path);
    for (const [name, body] of s) {
      if (/^tool\.poetry\.(dev-dependencies|group\.[\w-]+\.dependencies)$/.test(name)) for (const [k] of tomlPairs(body)) push(k.toLowerCase(), "python", true, f.path);
    }
    for (const d of tomlArray(s.get("dependency-groups"), "dev")) push(pyName(d), "python", true, f.path);
  }
  for (const f of byName(/^requirements.*\.txt$/i)) {
    const dev = /dev|test|lint|doc/i.test(baseOf(f.path)) || isSupporting(f.path);
    for (const line of f.text!.split(/\r?\n/)) if (!/^\s*(#|-|$)/.test(line)) push(pyName(line), "python", dev, f.path);
  }
  for (const f of byName(/^setup\.py$/)) {
    const m = /install_requires\s*=\s*\[([\s\S]*?)\]/.exec(f.text!);
    if (m) for (const x of m[1].matchAll(/["']([^"']+)["']/g)) push(pyName(x[1]), "python", false, f.path);
  }
  for (const f of byName(/^go\.mod$/)) {
    const block = /^require\s*\(([\s\S]{0,20000}?)\)/m.exec(f.text!)?.[1] ?? "";
    for (const m of [...block.matchAll(/^\s*(\S+)\s+v\S+(.*)$/gm), ...f.text!.matchAll(/^require\s+(\S+)\s+v\S+(.*)$/gm)]) push(m[1], "go", /indirect/.test(m[2]), f.path);
  }
  for (const f of byName(/^pom\.xml$/)) {
    for (const m of f.text!.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
      const id = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(m[1])?.[1];
      if (id) push(id, "maven", /<scope>\s*test\s*<\/scope>/.test(m[1]), f.path);
    }
  }
  for (const f of byName(/^build\.gradle(\.kts)?$/)) {
    for (const m of f.text!.matchAll(/^\s*(\w+)\s*\(?\s*["']([\w.\-]+):([\w.\-]+)(?::[^"']*)?["']/gm)) push(m[3], "gradle", /test/i.test(m[1]), f.path);
  }
  for (const f of byName(/^cargo\.toml$/i)) {
    const s = tomlSections(f.text!);
    for (const [k] of tomlPairs(s.get("dependencies"))) push(k, "cargo", false, f.path);
    for (const [k] of tomlPairs(s.get("dev-dependencies"))) push(k, "cargo", true, f.path);
  }
  for (const f of byName(/^composer\.json$/)) {
    const j = looseJson(f.text!) as { require?: object; "require-dev"?: object } | null;
    for (const n of Object.keys(j?.require ?? {})) if (n !== "php" && !n.startsWith("ext-")) push(n, "composer", false, f.path);
    for (const n of Object.keys(j?.["require-dev"] ?? {})) push(n, "composer", true, f.path);
  }
  for (const f of byName(/^gemfile$/i)) for (const m of f.text!.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) push(m[1], "ruby", false, f.path);
  return uniq(out, (d) => `${d.ecosystem}:${d.name}`);
}

/** Well-known dependencies, by name, to the name people know them by. */
const KNOWN: [RegExp, string][] = [
  [/^next$/, "Next.js"], [/^react$/, "React"], [/^react-native$/, "React Native"], [/^expo$/, "Expo"], [/^vue$/, "Vue"], [/^nuxt$/, "Nuxt"],
  [/^svelte$/, "Svelte"], [/^@sveltejs\/kit$/, "SvelteKit"], [/^@angular\/core$/, "Angular"], [/^solid-js$/, "Solid"], [/^astro$/, "Astro"],
  [/^express$/, "Express"], [/^fastify$/, "Fastify"], [/^@nestjs\/core$/, "NestJS"], [/^koa$/, "Koa"], [/^hono$/, "Hono"], [/^electron$/, "Electron"],
  [/^@trpc\/server$/, "tRPC"], [/^graphql$/, "GraphQL"], [/^@apollo\/server$|^apollo-server/, "Apollo"], [/^socket\.io$/, "Socket.IO"],
  [/^prisma$|^@prisma\/client$/, "Prisma"], [/^drizzle-orm$/, "Drizzle"], [/^typeorm$/, "TypeORM"], [/^sequelize$/, "Sequelize"],
  [/^mongoose$|^mongodb$|^pymongo$/, "MongoDB"], [/^pg$|^postgres$|^psycopg2?(-binary)?$|^asyncpg$|^github\.com\/jackc\/pgx/, "PostgreSQL"],
  [/^mysql2?$|^pymysql$/, "MySQL"], [/^redis$|^ioredis$|^github\.com\/redis\/go-redis/, "Redis"], [/^tailwindcss$/, "Tailwind CSS"],
  [/^vite$/, "Vite"], [/^three$/, "Three.js"], [/^d3$/, "D3"], [/^openai$/, "OpenAI"], [/^@anthropic-ai\/sdk$|^anthropic$/, "Anthropic"],
  [/^@google\/genai$|^google-genai$|^google-generativeai$/, "Gemini"], [/^langchain/, "LangChain"], [/^langgraph$|^@langchain\/langgraph$/, "LangGraph"],
  [/^django$/, "Django"], [/^flask$/, "Flask"], [/^fastapi$/, "FastAPI"], [/^starlette$/, "Starlette"], [/^sqlalchemy$/, "SQLAlchemy"],
  [/^celery$/, "Celery"], [/^pydantic$/, "Pydantic"], [/^pandas$/, "pandas"], [/^numpy$/, "NumPy"], [/^torch$/, "PyTorch"],
  [/^tensorflow$/, "TensorFlow"], [/^scikit-learn$/, "scikit-learn"], [/^transformers$/, "Transformers"], [/^streamlit$/, "Streamlit"],
  [/^appium-python-client$|^appium$|^webdriverio$/, "Appium"], [/^playwright$|^@playwright\/test$/, "Playwright"], [/^selenium$|^selenium-webdriver$/, "Selenium"],
  [/^typer$|^click$/, "CLI (Typer/Click)"], [/^opencv-python(-headless)?$/, "OpenCV"], [/^mcp$|^@modelcontextprotocol\/sdk$|^fastmcp$/, "MCP"],
  [/^github\.com\/gin-gonic\/gin$/, "Gin"], [/^github\.com\/labstack\/echo/, "Echo"], [/^github\.com\/gofiber\/fiber/, "Fiber"],
  [/^gorm\.io\/gorm$/, "GORM"], [/^github\.com\/spf13\/cobra$/, "Cobra"], [/^google\.golang\.org\/grpc$|^grpcio$|^@grpc\/grpc-js$/, "gRPC"],
  [/^spring-boot/, "Spring Boot"], [/^hibernate-core$/, "Hibernate"], [/^tokio$/, "Tokio"], [/^actix-web$/, "Actix Web"], [/^axum$/, "Axum"],
  [/^rails$/, "Rails"], [/^laravel\/framework$/, "Laravel"], [/^symfony\//, "Symfony"],
];

function stackChips(languages: RepoFacts["languages"], deps: RepoFacts["dependencies"]): string[] {
  const out = languages.filter((l) => l.name !== "Other" && l.percent >= 5).slice(0, 3).map((l) => l.name);
  for (const dev of [false, true]) {
    for (const d of deps.filter((x) => x.dev === dev)) {
      const known = KNOWN.find(([re]) => re.test(d.name.toLowerCase()));
      if (known && !out.includes(known[1])) out.push(known[1]);
    }
  }
  return out.slice(0, CAPS.stack);
}

// ---------- Entry points and routes ----------

function findEntryPoints(src: RepoSource, runtime: SourceFile[], byName: (re: RegExp) => SourceFile[]): RepoFacts["entryPoints"] {
  const out: RepoFacts["entryPoints"] = [];
  const paths = new Set(src.files.keys());
  const py = pythonModules(paths);

  for (const f of byName(/^package\.json$/)) {
    if (isSupporting(f.path)) continue;
    const j = looseJson(f.text!) as { name?: string; bin?: string | Record<string, string> } | null;
    if (!j?.bin) continue;
    const bins = typeof j.bin === "string" ? { [j.name ?? baseOf(dirOf(f.path) || "cli")]: j.bin } : j.bin;
    for (const [name, rel] of Object.entries(bins)) {
      const file = joinPath(dirOf(f.path), String(rel));
      if (file) out.push({ kind: "cli", name, file: paths.has(file) ? file : f.path, detail: null });
    }
  }
  for (const f of byName(/^pyproject\.toml$/)) {
    const s = tomlSections(f.text!);
    for (const section of ["project.scripts", "tool.poetry.scripts", "project.gui-scripts"]) {
      for (const [name, target] of tomlPairs(s.get(section))) {
        const [mod, fn] = target.split(":");
        out.push({ kind: "cli", name, file: py.absolute(mod.trim()) ?? f.path, detail: fn ? `${mod.trim()}:${fn.trim()}` : mod.trim() });
      }
    }
  }
  for (const f of byName(/^setup\.py$/)) {
    for (const m of f.text!.matchAll(/["']([\w.-]+)\s*=\s*([\w.]+):(\w+)["']/g)) out.push({ kind: "cli", name: m[1], file: py.absolute(m[2]) ?? f.path, detail: `${m[2]}:${m[3]}` });
  }
  for (const f of runtime) {
    const b = baseOf(f.path);
    const t = f.text!;
    if (b === "__main__.py") out.push({ kind: "main", name: `python -m ${dirOf(f.path).split("/").pop() || "."}`, file: f.path, detail: null });
    else if (f.path.endsWith(".py") && /^if\s+__name__\s*==\s*["']__main__["']\s*:/m.test(t)) out.push({ kind: "main", name: b, file: f.path, detail: null });
    else if (f.path.endsWith(".go") && /^package\s+main\b/m.test(t) && /^func\s+main\s*\(/m.test(t)) out.push({ kind: "main", name: dirOf(f.path) || b, file: f.path, detail: null });
    else if (/\.(java|kt)$/.test(f.path) && /@SpringBootApplication/.test(t)) out.push({ kind: "server", name: b.replace(/\.(java|kt)$/, ""), file: f.path, detail: "Spring Boot application" });
    else if (/\.(java|kt)$/.test(f.path) && /static\s+void\s+main\s*\(|^fun\s+main\s*\(/m.test(t)) out.push({ kind: "main", name: b, file: f.path, detail: null });
    else if (/\.rs$/.test(f.path) && b === "main.rs" && /fn\s+main\s*\(/.test(t)) out.push({ kind: "main", name: dirOf(f.path) || b, file: f.path, detail: null });
    if (/\b(app|server|fastify)\.listen\s*\(|\buvicorn\.run\s*\(|\bhttp\.ListenAndServe(TLS)?\s*\(|\.Run\(\s*["':]|\bcreateServer\s*\(|\bserve\s*\(\s*\{?\s*fetch/.test(t)) {
      out.push({ kind: "server", name: b, file: f.path, detail: null });
    }
  }
  for (const p of src.files.keys()) {
    if (/(?:^|\/)(?:app\/page|pages\/index)\.(tsx|jsx|ts|js)$/.test(p) && !isSupporting(p)) out.push({ kind: "web", name: "Web app", file: p, detail: null });
  }
  for (const f of byName(/^(dockerfile.*|.*\.dockerfile)$/i)) {
    const cmd = /^\s*(?:ENTRYPOINT|CMD)\s+(.+)$/gim.exec(f.text!)?.[1];
    if (cmd) out.push({ kind: "docker", name: baseOf(f.path), file: f.path, detail: cmd.trim().slice(0, 160) });
  }
  return uniq(out, (e) => `${e.kind}:${e.name}:${e.file}`);
}

const HTTP = "GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS";

function findRoutes(src: RepoSource, runtime: SourceFile[]): RepoFacts["routes"] {
  const out: RepoFacts["routes"] = [];
  // File-system routes (Next.js app and pages routers).
  for (const p of src.files.keys()) {
    if (isSupporting(p)) continue;
    const app = /(?:^|\/)app\/(?:(.*)\/)?(page|route)\.(tsx|ts|jsx|js)$/.exec(p);
    if (app) {
      const route = `/${app[1] ?? ""}`.replace(/\/\([^)]*\)/g, "").replace(/\/+$/, "") || "/";
      if (app[2] === "page") out.push({ method: "PAGE", path: route, file: p });
      else {
        const t = src.files.get(p)?.text ?? "";
        const methods = [...t.matchAll(new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+(${HTTP})\\b`, "g"))].map((m) => m[1]);
        for (const m of methods.length ? methods : ["ANY"]) out.push({ method: m, path: route, file: p });
      }
      continue;
    }
    const pages = /(?:^|\/)pages\/(.+?)\.(tsx|ts|jsx|js)$/.exec(p);
    if (pages && !/(^|\/)_(app|document|error)$/.test(pages[1])) {
      const route = `/${pages[1]}`.replace(/\/index$/, "") || "/";
      out.push({ method: route.startsWith("/api/") ? "ANY" : "PAGE", path: route, file: p });
    }
  }
  for (const f of runtime) {
    const t = f.text!;
    if (f.path.endsWith(".py")) {
      for (const m of t.matchAll(/@\w+\.(get|post|put|patch|delete|route|api_route|websocket)\(\s*["']([^"']*)["']/g)) out.push({ method: m[1] === "route" || m[1] === "api_route" ? "ANY" : m[1].toUpperCase(), path: m[2] || "/", file: f.path });
      for (const m of t.matchAll(/\bpath\(\s*["']([^"']*)["']\s*,/g)) out.push({ method: "ANY", path: `/${m[1]}`, file: f.path });
    } else if (/\.(js|ts|mjs|cjs)$/.test(f.path)) {
      for (const m of t.matchAll(/\b(?:app|router|server|api|route)\.(get|post|put|patch|delete|all)\(\s*["'`](\/[^"'`]*)["'`]/g)) out.push({ method: m[1] === "all" ? "ANY" : m[1].toUpperCase(), path: m[2], file: f.path });
    } else if (f.path.endsWith(".go")) {
      for (const m of t.matchAll(/\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete)\(\s*"(\/[^"]*)"/g)) out.push({ method: m[1].toUpperCase(), path: m[2], file: f.path });
      for (const m of t.matchAll(/\b(?:HandleFunc|Handle)\(\s*"((?:(?:GET|POST|PUT|PATCH|DELETE) )?\/[^"]*)"/g)) {
        const [method, path] = m[1].includes(" ") ? m[1].split(" ") : ["ANY", m[1]];
        out.push({ method, path, file: f.path });
      }
    } else if (/\.(java|kt)$/.test(f.path)) {
      const base = /@RequestMapping\(\s*(?:value\s*=\s*|path\s*=\s*)?["']([^"']*)["']/.exec(t)?.[1] ?? "";
      for (const m of t.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?["']([^"']*)["']/g)) out.push({ method: m[1].toUpperCase(), path: `${base}${m[2]}` || "/", file: f.path });
    }
  }
  return uniq(out, (r) => `${r.method} ${r.path}`);
}

// ---------- How to run it ----------

const CMD = /^(npm|npx|pnpm|yarn|bun|bunx|deno|node|pip3?|pipx|poetry|uv|uvx|python3?|py|pytest|go|cargo|make|docker|docker-compose|mvn|\.\/mvnw|gradle|\.\/gradlew|java|dotnet|composer|php|bundle|rails|ruby|brew|apt(-get)?|git clone|cd|cp|export|mix|flutter|swift|helm|kubectl)\b/;
const INSTALL = /^(npm (i|install|ci)\b|pnpm (i|install)\b|yarn( install)?$|bun install|pip3? install|pipx install|poetry install|uv (sync|pip install|tool install)|go (get|install|mod download)|cargo (build|install|fetch)|mvn (install|package|clean install)|\.\/mvnw (install|package)|gradle build|\.\/gradlew build|composer install|bundle install|brew install|apt(-get)? install|git clone|dotnet restore|mix deps\.get|flutter pub get)/;

function runInfo(byName: (re: RegExp) => SourceFile[], text: (f: SourceFile) => string): RepoFacts["run"] {
  const install: string[] = [];
  const run: string[] = [];
  const readme = byName(/^readme(\.(md|markdown|rst|txt))?$/i).find((f) => !f.path.includes("/"));
  if (readme) {
    for (const block of text(readme).matchAll(/```[ \t]*(bash|sh|shell|console|zsh|powershell|cmd|text|)?[ \t]*\n([\s\S]*?)```/gi)) {
      for (const raw of block[2].split(/\r?\n/)) {
        const line = raw.replace(/^\s*(\$|>|PS>|#)\s+/, "").trim();
        if (!line || line.length > 200 || !CMD.test(line)) continue;
        (INSTALL.test(line) ? install : run).push(line);
      }
    }
  }
  const scripts: RepoFacts["run"]["scripts"] = [];
  const pkg = byName(/^package\.json$/).find((f) => !f.path.includes("/")) ?? byName(/^package\.json$/)[0];
  if (pkg) {
    const j = looseJson(text(pkg)) as { scripts?: Record<string, string>; engines?: Record<string, string> } | null;
    for (const [name, command] of Object.entries(j?.scripts ?? {})) scripts.push({ name, command: String(command).slice(0, 200), file: pkg.path });
  }
  const make = byName(/^makefile$/i).find((f) => !f.path.includes("/"));
  if (make) for (const m of text(make).matchAll(/^([A-Za-z0-9][\w.-]*)\s*:(?!=)/gm)) scripts.push({ name: `make ${m[1]}`, command: `make ${m[1]}`, file: make.path });

  const tools: RepoFacts["run"]["tools"] = [];
  for (const f of byName(/^package\.json$/).slice(0, 1)) {
    const j = looseJson(text(f)) as { engines?: Record<string, string>; packageManager?: string } | null;
    for (const [k, v] of Object.entries(j?.engines ?? {})) tools.push({ name: k === "node" ? "Node.js" : k, version: String(v), file: f.path });
    if (j?.packageManager) tools.push({ name: j.packageManager.split("@")[0], version: j.packageManager.split("@")[1]?.split("+")[0] ?? "", file: f.path });
  }
  for (const f of byName(/^\.nvmrc$|^\.node-version$/).slice(0, 1)) tools.push({ name: "Node.js", version: text(f).trim(), file: f.path });
  for (const f of byName(/^\.python-version$/).slice(0, 1)) tools.push({ name: "Python", version: text(f).trim(), file: f.path });
  for (const f of byName(/^pyproject\.toml$/).slice(0, 1)) {
    const s = tomlSections(text(f));
    const v = tomlPairs(s.get("project")).find(([k]) => k === "requires-python")?.[1] ?? tomlPairs(s.get("tool.poetry.dependencies")).find(([k]) => k === "python")?.[1];
    if (v) tools.push({ name: "Python", version: v, file: f.path });
  }
  for (const f of byName(/^go\.mod$/).slice(0, 1)) {
    const v = /^go\s+(\S+)/m.exec(text(f))?.[1];
    if (v) tools.push({ name: "Go", version: v, file: f.path });
  }
  for (const f of byName(/^pom\.xml$/).slice(0, 1)) {
    const v = /<(?:java\.version|maven\.compiler\.(?:source|release))>\s*([^<\s]+)/.exec(text(f))?.[1];
    if (v) tools.push({ name: "Java", version: v, file: f.path });
  }
  return {
    install: [...new Set(install)].slice(0, CAPS.commands),
    run: [...new Set(run)].slice(0, CAPS.commands),
    scripts: scripts.slice(0, CAPS.scripts),
    tools: uniq(tools, (t) => t.name).filter((t) => t.version),
  };
}

function envVars(files: SourceFile[]): RepoFacts["envVars"] {
  const out: RepoFacts["envVars"] = [];
  const NAME = "([A-Z][A-Z0-9_]{1,63})";
  const patterns = [
    new RegExp(`process\\.env\\.${NAME}\\b`, "g"),
    new RegExp(`process\\.env\\[\\s*["']${NAME}["']\\s*\\]`, "g"),
    new RegExp(`import\\.meta\\.env\\.${NAME}\\b`, "g"),
    new RegExp(`os\\.(?:environ\\.get|getenv|environ\\.setdefault)\\(\\s*["']${NAME}["']`, "g"),
    new RegExp(`os\\.environ\\[\\s*["']${NAME}["']\\s*\\]`, "g"),
    new RegExp(`os\\.(?:Getenv|LookupEnv)\\(\\s*"${NAME}"`, "g"),
    new RegExp(`System\\.getenv\\(\\s*"${NAME}"`, "g"),
    new RegExp(`ENV\\[\\s*["']${NAME}["']\\s*\\]`, "g"),
    new RegExp(`env::var\\(\\s*"${NAME}"`, "g"),
  ];
  // Example env files first: they are the documented list.
  const examples = files.filter((f) => /^\.env\.(example|sample|template|dist|defaults)$|^example\.env$|^\.env\.local\.example$/i.test(baseOf(f.path)));
  for (const f of examples) for (const m of f.text!.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,63})\s*=/gm)) out.push({ name: m[1], file: f.path });
  for (const f of files) {
    if (isSupporting(f.path) && supportKind(f.path) !== "docker") continue;
    for (const re of patterns) for (const m of f.text!.matchAll(re)) out.push({ name: m[1], file: f.path });
  }
  const IGNORE = new Set(["NODE_ENV", "PATH", "HOME", "PWD", "CI", "DEBUG", "TZ", "LANG", "USER", "SHELL", "TERM", "PORT_"]);
  return uniq(out.filter((e) => !IGNORE.has(e.name)), (e) => e.name);
}

// ---------- Health ----------

const LICENCES: [RegExp, string][] = [
  [/MIT License|Permission is hereby granted, free of charge/i, "MIT"],
  [/Apache License,?\s+Version 2\.0/i, "Apache-2.0"],
  [/GNU AFFERO GENERAL PUBLIC LICENSE/i, "AGPL-3.0"],
  [/GNU LESSER GENERAL PUBLIC LICENSE/i, "LGPL"],
  [/GNU GENERAL PUBLIC LICENSE\s+Version 3/i, "GPL-3.0"],
  [/GNU GENERAL PUBLIC LICENSE\s+Version 2/i, "GPL-2.0"],
  [/Mozilla Public License,?\s+(v\.|version)\s*2\.0/i, "MPL-2.0"],
  [/BSD 3-Clause|Neither the name of/i, "BSD-3-Clause"],
  [/BSD 2-Clause|Redistribution and use in source and binary forms/i, "BSD-2-Clause"],
  [/ISC License/i, "ISC"],
  [/This is free and unencumbered software released into the public domain/i, "Unlicense"],
];

function health(src: RepoSource, files: SourceFile[], byName: (re: RegExp) => SourceFile[]): RepoFacts["health"] {
  const has = (re: RegExp) => files.some((f) => re.test(f.path));
  const ci = has(/^\.github\/workflows\/[^/]+\.ya?ml$/)
    ? "GitHub Actions"
    : has(/^\.gitlab-ci\.ya?ml$/)
      ? "GitLab CI"
      : has(/^\.circleci\//)
        ? "CircleCI"
        : has(/^azure-pipelines\.ya?ml$/)
          ? "Azure Pipelines"
          : has(/^jenkinsfile$/i)
            ? "Jenkins"
            : has(/^\.travis\.ya?ml$/)
              ? "Travis CI"
              : null;
  const licenceFile = byName(/^(license|licence|copying)(\.(md|txt|rst))?$/i).find((f) => !f.path.includes("/"));
  let licence = licenceFile ? (LICENCES.find(([re]) => re.test(licenceFile.text!))?.[1] ?? "See LICENSE") : null;
  if (!licence) {
    const pkg = byName(/^package\.json$/).find((f) => !f.path.includes("/"));
    const l = pkg ? (looseJson(pkg.text!) as { license?: string } | null)?.license : undefined;
    if (l) licence = l;
  }
  if (!licence && files.some((f) => /^(license|licence|copying)/i.test(f.path))) licence = "See LICENSE";
  return {
    tests: files.some((f) => supportKind(f.path) === "tests"),
    ci,
    licence,
    contributing: has(/^(\.github\/)?contributing(\.(md|rst|txt))?$/i),
    lastCommitAt: src.lastCommitAt,
  };
}
