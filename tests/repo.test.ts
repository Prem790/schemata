import { describe, expect, it } from "vitest";
import type { TreeEntry } from "@/lib/github/repo";
import { checkGraph } from "@/lib/repo/graph";
import { githubUrl, isReservedOwner, parseRepoInput, parseRepoName, repoPagePath } from "@/lib/repo/names";
import { READ_LIMITS, filterTree, isSkipped, keyFileScore, pickKeyFiles, treeOutline } from "@/lib/repo/select";

describe("repository names and addresses", () => {
  it("accepts GitHub's names and drops .git", () => {
    expect(parseRepoName("vercel", "next.js")).toEqual({ owner: "vercel", name: "next.js" });
    expect(parseRepoName("a-b", "repo.git")).toEqual({ owner: "a-b", name: "repo" });
    for (const [o, n] of [["-x", "r"], ["x--", "r"], ["x", ".."], ["x", "a/b"], ["x".repeat(40), "r"], ["x", "<script>"]]) {
      expect(parseRepoName(o, n)).toBeNull();
    }
  });

  it("keeps our own first segments out of owner names, with /r/ for such owners", () => {
    for (const s of ["chat", "Login", "admin", "s", "r", "api", "settings", "repos", "_next"]) expect(isReservedOwner(s)).toBe(true);
    expect(isReservedOwner("facebook")).toBe(false);
    expect(repoPagePath("facebook", "react")).toBe("/facebook/react");
    expect(repoPagePath("admin", "tools")).toBe("/r/admin/tools");
  });

  it("reads pasted GitHub addresses", () => {
    expect(parseRepoInput("https://github.com/vercel/next.js/tree/canary/packages")).toEqual({ owner: "vercel", name: "next.js" });
    expect(parseRepoInput("git@github.com:psf/requests.git")).toEqual({ owner: "psf", name: "requests" });
    expect(parseRepoInput("psf/requests")).toEqual({ owner: "psf", name: "requests" });
    expect(parseRepoInput("https://example.com/a/b")).toBeNull();
  });

  it("builds GitHub links from the repository and commit, encoding paths", () => {
    const sha = "a".repeat(40);
    expect(githubUrl("o", "r")).toBe("https://github.com/o/r");
    expect(githubUrl("o", "r", sha, "src/app.ts")).toBe(`https://github.com/o/r/blob/${sha}/src/app.ts`);
    expect(githubUrl("o", "r", sha, "my dir", true)).toBe(`https://github.com/o/r/tree/${sha}/my%20dir`);
    expect(githubUrl("o", "r", sha, "javascript:alert(1)")).toBe(`https://github.com/o/r/blob/${sha}/javascript%3Aalert(1)`);
  });
});

const f = (path: string, size = 1000): TreeEntry => ({ path, type: "file", size });
const d = (path: string): TreeEntry => ({ path, type: "dir", size: 0 });

describe("what we read of a repository", () => {
  it("skips dependencies, build output, lock files, media and generated code", () => {
    for (const p of ["node_modules/x/index.js", "web/dist/app.js", "package-lock.json", "go.sum", "logo.png", "a.min.js", "api/x.pb.go", "types.d.ts", "vendor/lib.go"]) {
      expect(isSkipped(p)).toBe(true);
    }
    for (const p of ["src/index.ts", "README.md", "cmd/api/main.go", "Dockerfile"]) expect(isSkipped(p)).toBe(false);
  });

  it("caps the tree at 5,000 entries, shallowest first", () => {
    const many = Array.from({ length: 6000 }, (_, i) => f(`deep/a/b/file${i}.ts`));
    const out = filterTree([d("node_modules"), f("node_modules/x.js"), f("README.md"), ...many]);
    expect(out.entries).toHaveLength(READ_LIMITS.treeEntries);
    expect(out.entries[0].path).toBe("README.md");
    expect(out.skipped).toBe(2);
    expect(out.cut).toBe(6001 - READ_LIMITS.treeEntries);
  });

  it("picks the README and key files, within 40 files and about 300 KB", () => {
    expect(keyFileScore("README.md")).toBeGreaterThan(keyFileScore("package.json"));
    expect(keyFileScore("package.json")).toBeGreaterThan(keyFileScore("src/routes/user.ts"));
    expect(keyFileScore("src/utils/strings.ts")).toBe(0);
    const tree = [
      f("README.md", 100_000),
      f("package.json"),
      f("Dockerfile"),
      f("src/index.ts"),
      ...Array.from({ length: 30 }, (_, i) => f(`packages/p${i}/package.json`, 15_000)),
      ...Array.from({ length: 30 }, (_, i) => f(`apps/a${i}/src/routes/r.ts`, 15_000)),
      f("src/lib/helpers.ts"),
    ];
    const picked = pickKeyFiles(tree);
    expect(picked[0].path).toBe("README.md");
    expect(picked.length).toBeLessThanOrEqual(READ_LIMITS.keyFiles);
    const bytes = picked.reduce((n, e) => n + Math.min(e.size, e.path === "README.md" ? READ_LIMITS.readmeBytes : READ_LIMITS.fileBytes), 0);
    expect(bytes).toBeLessThanOrEqual(READ_LIMITS.totalBytes);
    expect(picked.filter((e) => e.path.startsWith("packages/")).length).toBeLessThanOrEqual(READ_LIMITS.perTopFolder);
    expect(picked.some((e) => e.path === "src/lib/helpers.ts")).toBe(false);
  });

  it("outlines folders with file counts for the model", () => {
    const out = treeOutline([d("src"), f("src/a.ts"), f("src/b.ts"), f("README.md")]);
    expect(out.text.split("\n")[0]).toBe("src/  (2 files)");
    expect(out.complete).toBe(true);
    expect(treeOutline([d("src"), ...Array.from({ length: 100 }, (_, i) => f(`src/f${i}.ts`))], 200).complete).toBe(false);
  });
});

describe("checking the model's graph", () => {
  const tree = { files: new Set(["src/app.ts", "README.md"]), dirs: new Set(["src", "web"]) };
  const base = {
    summary: "  A   web app. ",
    howItWorks: ["It works."],
    groups: [
      { id: "web", label: "Web", kind: "frontend" },
      { id: "srv", label: "Server", kind: "backend" },
    ],
    parts: [
      { id: "ui", label: "UI", group: "web", kind: "ui", description: "Pages.", paths: ["./web/", "web/missing.ts"] },
      { id: "api", label: "API", group: "srv", kind: "code", description: "Handlers.", paths: ["src/app.ts"] },
      { id: "fake", label: "Invented", group: "srv", kind: "code", description: "Not real.", paths: ["nope/"] },
      { id: "pg", label: "Postgres", group: "ext", kind: "external", description: "Data.", paths: ["anything"] },
    ],
    edges: [
      { from: "ui", to: "api", label: "calls" },
      { from: "ui", to: "api", label: "again" },
      { from: "api", to: "api", label: "self" },
      { from: "api", to: "fake", label: "x" },
      { from: "api", to: "pg", label: "reads" },
    ],
  };

  it("keeps only real paths and parts, joins arrows to real parts, and puts unknown groups in Other", () => {
    const r = checkGraph(base, tree);
    if (!r.ok) throw new Error(r.problems.join());
    expect(r.graph.summary).toBe("A web app.");
    expect(r.graph.parts.map((p) => [p.id, p.paths])).toEqual([
      ["ui", ["web/"]],
      ["api", ["src/app.ts"]],
      ["pg", []],
    ]);
    expect(r.graph.parts.find((p) => p.id === "pg")?.group).toBe("other");
    expect(r.graph.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["ui>api", "api>pg"]);
    expect(r.dropped).toBe(3);
  });

  it("rejects too many parts or groups, and answers that point at no real files", () => {
    const many = { ...base, parts: Array.from({ length: 31 }, (_, i) => ({ id: `p${i}`, label: "x", group: "web", kind: "code", description: "x", paths: ["src"] })) };
    const r1 = checkGraph(many, tree);
    expect(!r1.ok && r1.problems.join()).toMatch(/at most 30 parts/);
    const groups = { ...base, groups: Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, label: "g", kind: "other" })) };
    expect(checkGraph(groups, tree).ok).toBe(false);
    const fake = { ...base, parts: base.parts.map((p) => ({ ...p, kind: "code", paths: ["invented/"] })) };
    const r3 = checkGraph(fake, tree);
    expect(!r3.ok && r3.problems.join()).toMatch(/exactly as listed/);
    expect(checkGraph("<script>alert(1)</script>", tree).ok).toBe(false);
  });
});
