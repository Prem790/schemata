import type { TreeEntry } from "@/lib/github/repo";

/** What we read of a repository, at most. Big repositories are read in part, never refused. */
export const READ_LIMITS = {
  treeEntries: 5000,
  keyFiles: 40,
  totalBytes: 300_000,
  fileBytes: 20_000,
  readmeBytes: 40_000,
  perTopFolder: 8,
} as const;

const SKIP_DIRS = new Set([
  "node_modules", "dist", "build", "out", "vendor", ".git", ".next", ".nuxt", ".svelte-kit", ".output", "coverage",
  "target", "__pycache__", ".venv", "venv", ".tox", ".mypy_cache", ".pytest_cache", "bower_components", ".cache",
  ".idea", ".vscode", "Pods", "DerivedData", ".gradle", "obj", ".yarn", ".pnpm-store", "site-packages", ".terraform",
  "storybook-static", "public/build", "_build", "deps",
]);
const LOCK_FILES = new Set([
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock", "cargo.lock", "poetry.lock", "gemfile.lock",
  "composer.lock", "go.sum", "pipfile.lock", "mix.lock", "pubspec.lock", "packages.lock.json", "flake.lock", "uv.lock",
]);
const SKIP_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "bmp", "tif", "tiff", "avif", "heic", "psd", "ai", "sketch", "fig",
  "woff", "woff2", "ttf", "otf", "eot", "mp4", "mp3", "wav", "ogg", "mov", "webm", "avi", "flac", "zip", "tar", "gz",
  "tgz", "bz2", "xz", "7z", "rar", "jar", "war", "exe", "dll", "so", "dylib", "bin", "wasm", "pdf", "class", "pyc", "o",
  "a", "lib", "map", "snap", "lockb", "sqlite", "db", "parquet", "pkl", "pt", "onnx", "h5", "npz", "ipynb_checkpoints",
]);

const lower = (s: string) => s.toLowerCase();
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const ext = (p: string) => {
  const b = base(p);
  const i = b.lastIndexOf(".");
  return i > 0 ? lower(b.slice(i + 1)) : "";
};
const depth = (p: string) => p.split("/").length - 1;

/** Generated or bundled files that say nothing about how a project is built. */
function isGenerated(path: string): boolean {
  const b = lower(base(path));
  return (
    /\.min\.(js|css)$/.test(b) ||
    /\.(pb|pb\.gw)\.go$/.test(b) ||
    /_pb2(_grpc)?\.py$/.test(b) ||
    /\.generated\./.test(b) ||
    /\.g\.(dart|cs)$/.test(b) ||
    /\.d\.ts$/.test(b) ||
    /^\.ds_store$/.test(b) ||
    /\.(bundle|chunk)\.js$/.test(b)
  );
}

/** True for a path we leave out entirely: build output, dependencies, lock files, media, binaries, generated code. */
export function isSkipped(path: string): boolean {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i++) if (SKIP_DIRS.has(parts[i]) || SKIP_DIRS.has(`${parts[i]}/${parts[i + 1]}`)) return true;
  const b = lower(base(path));
  if (LOCK_FILES.has(b) || b.endsWith(".lock")) return true;
  if (SKIP_EXT.has(ext(path))) return true;
  return isGenerated(path);
}

/**
 * The tree we work with: skipped paths removed (a skipped folder takes everything under it), then at most 5,000
 * entries, shallowest first, so a huge repository keeps its overall shape.
 */
export function filterTree(entries: TreeEntry[]): { entries: TreeEntry[]; skipped: number; cut: number } {
  const kept = entries.filter((e) => !(e.type === "dir" ? SKIP_DIRS.has(base(e.path)) || isSkipped(`${e.path}/x`) : isSkipped(e.path)));
  kept.sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path));
  const limited = kept.slice(0, READ_LIMITS.treeEntries);
  return { entries: limited, skipped: entries.length - kept.length, cut: kept.length - limited.length };
}

const MANIFESTS = new Set([
  "package.json", "pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "pipfile", "go.mod", "cargo.toml",
  "pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "gemfile", "composer.json",
  "mix.exs", "package.swift", "cmakelists.txt", "makefile", "deno.json", "pubspec.yaml", "build.sbt", "project.clj",
  "stack.yaml", "dune-project", "nx.json", "turbo.json", "lerna.json", "pnpm-workspace.yaml",
]);
const INFRA = /^(dockerfile.*|.*\.dockerfile|docker-compose.*\.ya?ml|compose\.ya?ml|procfile|fly\.toml|vercel\.json|netlify\.toml|serverless\.ya?ml|app\.ya?ml|render\.yaml|railway\.json|.*\.tf|helmfile\.yaml|chart\.yaml|skaffold\.yaml|wrangler\.toml)$/;
const ENTRY = /^(main|index|app|server|cli|run|start|bootstrap|program|application|manage|wsgi|asgi|__main__|lib|mod)\.[a-z]+$/;
const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "kts", "scala", "rb", "php", "cs", "fs", "swift",
  "m", "c", "cc", "cpp", "h", "hpp", "ex", "exs", "erl", "clj", "dart", "lua", "zig", "vue", "svelte", "astro", "hs", "ml",
]);
const ROUTES = /(^|\/)(routes?|routers?|controllers?|api|handlers?|endpoints?|resolvers?|views)(\/|\.|$)|(^|\/)urls\.py$|(^|\/)route\.(ts|js)$/;
const CONFIG = /^(next|vite|nuxt|astro|svelte|remix|webpack|rollup|angular|tailwind)\.config\.[a-z]+$|^(settings|config|configuration|application)\.(py|ya?ml|json|toml|properties|ts|js)$|^\.env\.example$|^nginx\.conf$|^angular\.json$/;
const SCHEMA = /^(schema\.prisma|schema\.(sql|graphql|gql)|models?\.(py|ts|js|go|rb)|.*\.proto|openapi\.(ya?ml|json)|swagger\.(ya?ml|json))$/;

/** How useful a file is for understanding the project's structure (0: not a key file). */
export function keyFileScore(path: string): number {
  const b = lower(base(path));
  const d = depth(path);
  if (/^readme(\.(md|markdown|rst|txt))?$/.test(b)) return d === 0 ? 1000 : 0;
  if (MANIFESTS.has(b) || /\.(csproj|fsproj|sln)$/.test(b)) return Math.max(0, 95 - d * 15);
  if (INFRA.test(b)) return Math.max(0, 85 - d * 10);
  if (SCHEMA.test(b)) return Math.max(0, 70 - d * 6);
  if (ENTRY.test(b) && CODE_EXT.has(ext(path))) return Math.max(0, 75 - d * 8);
  if (/(^|\/)cmd\/[^/]+\/main\.go$/.test(path)) return 70;
  if (ROUTES.test(lower(path)) && CODE_EXT.has(ext(path))) return Math.max(0, 60 - d * 5);
  if (CONFIG.test(b)) return Math.max(0, 50 - d * 6);
  return 0;
}

/**
 * The README and up to 40 key files, best first, within about 300 KB in total (each file counted at most at its
 * read cap), and at most 8 from one top-level folder so one big package doesn't crowd out the rest.
 */
export function pickKeyFiles(entries: TreeEntry[]): TreeEntry[] {
  const scored = entries
    .filter((e) => e.type === "file" && e.size > 0)
    .map((e) => ({ e, score: keyFileScore(e.path) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.path.length - b.e.path.length || a.e.path.localeCompare(b.e.path));
  const picked: TreeEntry[] = [];
  const perTop = new Map<string, number>();
  let total = 0;
  for (const { e } of scored) {
    if (picked.length >= READ_LIMITS.keyFiles) break;
    const cap = /^readme/i.test(base(e.path)) ? READ_LIMITS.readmeBytes : READ_LIMITS.fileBytes;
    const cost = Math.min(e.size, cap);
    if (total + cost > READ_LIMITS.totalBytes) continue;
    const top = e.path.includes("/") ? e.path.split("/")[0] : "";
    if (top && (perTop.get(top) ?? 0) >= READ_LIMITS.perTopFolder) continue;
    picked.push(e);
    total += cost;
    if (top) perTop.set(top, (perTop.get(top) ?? 0) + 1);
  }
  return picked;
}

/**
 * The tree as the model sees it: every folder with its file count, then files, shallowest first, within about 60 KB.
 * (The full filtered tree is still used to check every path the model returns.)
 */
export function treeOutline(entries: TreeEntry[], maxChars = 60_000): { text: string; complete: boolean } {
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (e.type !== "file") continue;
    const dir = e.path.includes("/") ? e.path.slice(0, e.path.lastIndexOf("/")) : "";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  const lines: string[] = [];
  let size = 0;
  let complete = true;
  const push = (line: string) => {
    if (size + line.length + 1 > maxChars) {
      complete = false;
      return false;
    }
    lines.push(line);
    size += line.length + 1;
    return true;
  };
  for (const e of entries.filter((x) => x.type === "dir")) if (!push(`${e.path}/  (${counts.get(e.path) ?? 0} files)`)) break;
  for (const e of entries.filter((x) => x.type === "file")) if (!push(e.path)) break;
  return { text: lines.join("\n"), complete };
}
