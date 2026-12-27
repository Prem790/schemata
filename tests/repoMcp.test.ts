import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { createRateLimit } from "@/lib/mcp/rateLimit";
import { repoServer, type RepoSource } from "@/lib/mcp/repoServer";
import { allowedFiles } from "@/lib/repo/allowedFiles";

const part = (id: string, main: string | null, paths: string[]) => ({ id, label: id.toUpperCase(), group: "g", kind: "code", description: `The ${id}`, main, paths });
const analysis = {
  sha: "a".repeat(40),
  insights: null,
  graph: {
    summary: "A shop",
    howItWorks: ["Login: checks the password"],
    groups: [],
    parts: [part("auth", "src/auth.ts", ["src/auth.ts", "src/auth/"]), part("db", "src/db.ts", ["../etc/passwd"])],
    edges: [{ from: "auth", to: "db", label: "reads users", source: "code" as const }],
  },
} satisfies RepoSource["analysis"];

async function connected(readFile: RepoSource["readFile"] = async () => "source") {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await repoServer({ owner: "o", name: "r", analysis, readFile }).connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { error: !!result.isError, text: (result.content as { text: string }[])[0].text };
  };
}

describe("repository MCP server", () => {
  it("lets a model go from the overview to a part and its file", async () => {
    const call = await connected();
    expect(JSON.parse((await call("get_repo_overview")).text).parts.map((p: { id: string }) => p.id)).toEqual(["auth", "db"]);
    const auth = JSON.parse((await call("get_part", { id: "auth" })).text);
    expect(auth.files).toEqual(["src/auth.ts"]);
    expect(auth.uses).toEqual([{ id: "db", part: "DB", label: "reads users", source: "code" }]);
    expect(JSON.parse((await call("get_part", { id: "db" })).text).usedBy[0].id).toBe("auth");
    expect(JSON.parse((await call("read_file", { path: "src/auth.ts" })).text)).toEqual({
      path: "src/auth.ts",
      url: `https://github.com/o/r/blob/${"a".repeat(40)}/src/auth.ts`,
      text: "source",
    });
  });
  it("never fetches a file outside the analysis", async () => {
    const readFile = vi.fn(async () => "secret");
    const call = await connected(readFile);
    for (const path of ["../etc/passwd", "src/auth/", ".env", "src/other.ts"]) expect((await call("read_file", { path })).error).toBe(true);
    expect(readFile).not.toHaveBeenCalled();
  });
  it("answers an unknown part or an unreadable file with an error the model reads", async () => {
    const call = await connected(async () => { throw new Error("GitHub token xyz"); });
    expect((await call("get_part", { id: "nope" })).error).toBe(true);
    expect(await call("read_file", { path: "src/db.ts" })).toEqual({ error: true, text: "This file could not be read." });
  });
});

it("allowedFiles keeps files and drops folders and paths that climb", () => {
  expect([...allowedFiles(analysis)]).toEqual(["src/auth.ts", "src/db.ts"]);
});

it("limits each address and frees it after the window", () => {
  const take = createRateLimit({ limit: 2, windowMs: 1000, maxAddresses: 1 });
  expect([take("a", 0).ok, take("a", 1).ok, take("a", 2).ok, take("b", 3).ok, take("b", 1000).ok]).toEqual([true, true, false, false, true]);
});
