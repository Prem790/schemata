// Engine v2, the parts done by code: the tarball reader, supporting files, the import graph and the facts.
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { TARBALL_LIMITS, TarballTooBigError, fetchTarball, readTarGz } from "@/lib/github/tarball";
import { extractFacts, tomlSections } from "@/lib/repo/facts";
import { aggregate, buildImportGraph, jsImports, looseJson, prefixAssigner, pythonImports } from "@/lib/repo/imports";
import { tame } from "@/lib/repo/source";
import { isSkipped } from "@/lib/repo/select";
import type { RepoSource, SourceFile } from "@/lib/repo/source";
import { isSupporting, supportKind } from "@/lib/repo/supporting";
import { tarGz } from "./helpers/tar";

const keep = (p: string) => !isSkipped(p);
const read = (buf: Buffer, limits: Partial<Record<keyof typeof TARBALL_LIMITS, number>> = {}) => readTarGz(Readable.from([buf]), keep, { ...TARBALL_LIMITS, ...limits });

describe("tarball reader", () => {
  it("lists files and folders under the top folder, keeps text, and skips binaries, links and skipped paths", async () => {
    const long = `src/${"deep/".repeat(25)}file.ts`;
    const t = await read(
      tarGz([
        { path: "src", type: "dir" },
        { path: "src/app.ts", content: "export const a = 1;", mtime: 1_750_000_000 },
        { path: "logo.png", content: Buffer.from([137, 80, 78, 71]) },
        { path: "data.dat", content: Buffer.from([1, 0, 2, 3]) },
        { path: "node_modules/x/index.js", content: "x" },
        { path: "link", type: "symlink" },
        { path: long, content: "// long name" },
      ]),
    );
    expect(t.files.map((f) => f.path).sort()).toEqual(["data.dat", long, "src/app.ts"].sort());
    expect(t.files.find((f) => f.path === "src/app.ts")?.text).toBe("export const a = 1;");
    expect(t.files.find((f) => f.path === "data.dat")?.text).toBeNull(); // binary
    expect(t.files.find((f) => f.path === long)?.text).toBe("// long name");
    expect(t.dirs).toContain("src");
    expect(t.dirs).toContain("src/deep/deep");
    expect(t.skipped).toBe(2); // the image and node_modules
    expect(t.newestMtime).toBe(new Date(1_750_000_000 * 1000).toISOString());
  });

  it("keeps big files listed without their text, and stops at the file cap", async () => {
    const big = "x".repeat(300);
    const t = await read(tarGz([{ path: "a.ts", content: big }, { path: "b.ts", content: "ok" }]), { fileBytes: 100 });
    expect(t.files.map((f) => [f.path, f.size, f.text])).toEqual([
      ["a.ts", 300, null],
      ["b.ts", 2, "ok"],
    ]);
    const capped = await read(tarGz(Array.from({ length: 5 }, (_, i) => ({ path: `f${i}.ts`, content: "x" }))), { files: 3 });
    expect(capped.files).toHaveLength(3);
    expect(capped.truncated).toBe(true);
  });

  it("stops over the compressed size cap, from the header or while reading", async () => {
    const buf = tarGz([{ path: "a.ts", content: randomBytes(4000).toString("hex") }]);
    await expect(read(buf, { compressedBytes: 100 })).rejects.toBeInstanceOf(TarballTooBigError);
    const fetchMock = vi.fn(async () => new Response("x", { headers: { "content-length": String(60 * 1024 * 1024) } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchTarball("o", "r", "a".repeat(40), { keep })).rejects.toBeInstanceOf(TarballTooBigError);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(`https://codeload.github.com/o/r/tar.gz/${"a".repeat(40)}`);
    vi.unstubAllGlobals();
  });
});

describe("supporting files", () => {
  it("knows tests, samples, docs, scripts, CI and Docker from runtime code", () => {
    for (const p of ["tests/test_api.py", "src/app.test.ts", "pkg/server_test.go", "conftest.py", "samples/demo/main.py", "docs/index.md", "scripts/release.sh", ".github/workflows/ci.yml", "Docker/Dockerfile", "Dockerfile", "README.md", "jest.config.js", "src/main/java/a/UserServiceTest.java"]) {
      expect(isSupporting(p), p).toBe(true);
    }
    for (const p of ["src/app.ts", "optics_framework/api/keywords.py", "cmd/api/main.go", "src/main/java/a/Contest.java", "lib/testing_utils_runtime.ts"]) {
      expect(isSupporting(p), p).toBe(false);
    }
    expect(supportKind("e2e/login.spec.ts")).toBe("tests");
    expect(supportKind("examples/x.py")).toBe("examples");
  });
});

const src = (files: Record<string, string>, extra: Partial<RepoSource> = {}): RepoSource => {
  const map = new Map<string, SourceFile>(Object.entries(files).map(([path, text]) => [path, { path, size: text.length, text }]));
  const dirs = new Set<string>();
  for (const p of map.keys()) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) dirs.add(p.slice(0, i));
  return { mode: "tarball", entries: [], files: map, dirs, lastCommitAt: "2026-12-01T00:00:00.000Z", notes: [], stats: {} as never, ...extra };
};

describe("import graph", () => {
  it("reads JS/TS import forms", () => {
    const t = `import a from "./a";\nimport { b,\n c } from '../b';\nimport "./side";\nexport * from "./re";\nconst x = require("./r");\nconst y = await import("./lazy");\nimport type { T } from "./types";`;
    expect(jsImports(t)).toEqual(["./a", "../b", "./side", "./re", "./types", "./r", "./lazy"]);
  });

  it("resolves JS/TS: relative, index files, .js written for .ts, tsconfig aliases and workspace packages", () => {
    const s = src({
      "tsconfig.json": `{ // comments allowed\n "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] }, }, }`,
      "src/app.ts": `import { db } from "./db/index.js";\nimport { ui } from "@/ui";\nimport React from "react";\nimport { x } from "@acme/shared/x";`,
      "src/db/index.ts": "export const db = 1;",
      "src/ui/index.tsx": "export const ui = 1;",
      "packages/shared/package.json": `{ "name": "@acme/shared" }`,
      "packages/shared/src/x.ts": "export const x = 1;",
    });
    const g = buildImportGraph(s.files);
    expect(g.edges.sort()).toEqual([
      ["src/app.ts", "packages/shared/src/x.ts"],
      ["src/app.ts", "src/db/index.ts"],
      ["src/app.ts", "src/ui/index.tsx"],
    ]);
  });

  it("resolves Python: absolute from the root or src/, relative, packages and submodules", () => {
    expect(pythonImports("from .a import (b,\n c)\nimport os, pkg.util as u\nfrom ..core import engine  # x")).toEqual([
      { level: 1, module: "a", names: ["b", "c"] },
      { level: 2, module: "core", names: ["engine"] },
      { level: 0, module: "os", names: [] },
      { level: 0, module: "pkg.util", names: [] },
    ]);
    const s = src({
      "pyproject.toml": "[project]\nname='pkg'",
      "src/pkg/__init__.py": "",
      "src/pkg/cli.py": "from pkg.core import engine\nfrom . import util\nimport requests",
      "src/pkg/util.py": "",
      "src/pkg/core/__init__.py": "",
      "src/pkg/core/engine.py": "from ..util import helper",
    });
    const g = buildImportGraph(s.files);
    expect(g.edges.sort()).toEqual([
      ["src/pkg/cli.py", "src/pkg/core/engine.py"],
      ["src/pkg/cli.py", "src/pkg/util.py"],
      ["src/pkg/core/engine.py", "src/pkg/util.py"],
    ]);
  });

  it("resolves Go module packages and Java classes and packages", () => {
    const s = src({
      "go.mod": "module github.com/acme/svc\n\ngo 1.22",
      "cmd/api/main.go": `package main\nimport (\n  "fmt"\n  "github.com/acme/svc/internal/store"\n)\nfunc main() {}`,
      "internal/store/store.go": "package store",
      "internal/store/store_test.go": "package store",
      "src/main/java/com/acme/App.java": "package com.acme;\nimport com.acme.db.Repo;\nimport com.acme.web.*;\nimport java.util.List;",
      "src/main/java/com/acme/db/Repo.java": "package com.acme.db;",
      "src/main/java/com/acme/web/Controller.java": "package com.acme.web;",
    });
    const g = buildImportGraph(s.files);
    expect(g.edges.sort()).toEqual([
      ["cmd/api/main.go", "internal/store/store.go"],
      ["src/main/java/com/acme/App.java", "src/main/java/com/acme/db/Repo.java"],
      ["src/main/java/com/acme/App.java", "src/main/java/com/acme/web/Controller.java"],
    ]);
    const agg = aggregate(g, prefixAssigner([{ id: "api", paths: ["cmd/"] }, { id: "store", paths: ["internal/store/"] }]));
    expect(agg.get("api")?.get("store")).toBe(1);
  });
});

describe("facts", () => {
  const repo = src({
    "README.md": "# Shop\n```bash\n$ pip install -e .\nshop serve --port 8000\n```\n",
    "pyproject.toml": `[project]\nname = "shop"\nrequires-python = ">=3.10"\ndependencies = [\n  "fastapi>=0.110",\n  "SQLAlchemy[asyncio]",\n  "openai",\n]\n\n[project.scripts]\nshop = "shop.cli:main"\n\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n`,
    "shop/__init__.py": "",
    "shop/cli.py": `import os\nKEY = os.environ.get("OPENAI_API_KEY")\nif __name__ == "__main__":\n    main()`,
    "shop/api.py": `from fastapi import FastAPI\napp = FastAPI()\n@app.get("/items")\ndef items(): ...\n@app.post("/items")\ndef add(): ...\nuvicorn.run(app)`,
    "web/app/(shop)/cart/page.tsx": "export default function Page() {}",
    "web/app/api/orders/route.ts": "export async function POST() {}\nexport const GET = () => {}",
    "web/package.json": `{ "name": "web", "scripts": { "dev": "next dev" }, "dependencies": { "next": "15", "react": "19" }, "devDependencies": { "vitest": "3" }, "engines": { "node": ">=22" } }`,
    ".env.example": "DATABASE_URL=\nSTRIPE_KEY=x",
    "tests/test_api.py": "",
    ".github/workflows/ci.yml": "on: push",
    "LICENSE": "MIT License\n\nPermission is hereby granted, free of charge",
    "Dockerfile": `FROM python:3.12\nCMD ["shop", "serve"]`,
  });
  const f = extractFacts(repo);

  it("finds the languages, dependencies and stack", () => {
    expect(f.languages[0].name).toBe("Python");
    expect(f.dependencies.filter((d) => !d.dev).map((d) => d.name)).toEqual(expect.arrayContaining(["fastapi", "sqlalchemy", "openai", "next", "react"]));
    expect(f.dependencies.find((d) => d.name === "pytest")?.dev).toBe(true);
    expect(f.stack).toEqual(expect.arrayContaining(["Python", "FastAPI", "SQLAlchemy", "OpenAI", "Next.js", "React"]));
  });

  it("finds entry points and routes", () => {
    expect(f.entryPoints).toEqual(
      expect.arrayContaining([
        { kind: "cli", name: "shop", file: "shop/cli.py", detail: "shop.cli:main" },
        { kind: "main", name: "cli.py", file: "shop/cli.py", detail: null },
        { kind: "server", name: "api.py", file: "shop/api.py", detail: null },
        expect.objectContaining({ kind: "docker", file: "Dockerfile" }),
      ]),
    );
    expect(f.routes).toEqual(
      expect.arrayContaining([
        { method: "GET", path: "/items", file: "shop/api.py" },
        { method: "POST", path: "/items", file: "shop/api.py" },
        { method: "PAGE", path: "/cart", file: "web/app/(shop)/cart/page.tsx" },
        { method: "POST", path: "/api/orders", file: "web/app/api/orders/route.ts" },
        { method: "GET", path: "/api/orders", file: "web/app/api/orders/route.ts" },
      ]),
    );
  });

  it("finds how to run it, the environment variables and health signals", () => {
    expect(f.run.install).toEqual(["pip install -e ."]);
    expect(f.run.scripts).toEqual([{ name: "dev", command: "next dev", file: "web/package.json" }]);
    expect(f.run.tools).toEqual(expect.arrayContaining([{ name: "Node.js", version: ">=22", file: "web/package.json" }, { name: "Python", version: ">=3.10", file: "pyproject.toml" }]));
    expect(f.envVars.map((e) => e.name)).toEqual(["DATABASE_URL", "STRIPE_KEY", "OPENAI_API_KEY"]);
    expect(f.health).toEqual({ tests: true, ci: "GitHub Actions", licence: "MIT", contributing: false, lastCommitAt: "2026-12-01T00:00:00.000Z" });
  });

  it("reads TOML sections", () => {
    const sec = tomlSections("a = 1\n[project]\nname = 'x'\n[tool.poetry]\nb = 2");
    expect([...sec.keys()]).toEqual(["", "project", "tool.poetry"]);
  });
});

describe("files made to slow the reader down", () => {
  // Each of these took minutes, or would have, before the patterns were made to read the text once.
  const full = (s: string) => tame(s.repeat(Math.ceil(195_000 / s.length)).slice(0, 195_000) + "!x");
  const text = [" ", "\n", " \n", `import${" ".repeat(500)}`, `import${" ".repeat(290)}`, "\nimport a", "\nimport a b ", `from ${".".repeat(5000)}`, "from x import (", '"\\', "/*", "\nimport ("];

  it("reads every one of them in well under two seconds", () => {
    for (const t of text.map(full)) {
      const files = new Map(["a.ts", "b.py", "c.go", "D.java", "package.json", "tsconfig.json"].map((path) => [path, { path, size: t.length, text: t }]));
      const start = performance.now();
      buildImportGraph(files);
      expect(performance.now() - start, JSON.stringify(t.slice(0, 20))).toBeLessThan(2000);
    }
  }, 60_000);

  it("still reads ordinary imports and settings", () => {
    expect(jsImports(`import "./first"\nexport const a\nimport "./side"\nimport type { T } from './t';\nexport default x\nimport y from "y"\nconst s = "import z";import {\n  q,\n  r as s\n} from "./q"`)).toEqual(["./first", "./side", "./t", "y", "./q"]);
    expect(pythonImports("import os\r\nfrom . import a\nimport x.y as z # why\nimport sys; print()").map((i) => i.module || i.names[0])).toEqual(["a", "os", "x.y"]);
    expect(looseJson('{ // note\n "a": "http://x", /* b */ "c": [1,], }')).toEqual({ a: "http://x", c: [1] });
    expect(tame(`a${" ".repeat(20)}b\n\n\nc`)).toBe(`a${" ".repeat(20)}b\n\n\nc`);
  });
});
