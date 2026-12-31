import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/repos/picture/route";
import { db } from "@/lib/db/pool";
import { listGallery } from "@/lib/db/repos";
import type { RepoGraph } from "@/lib/repo/graph";
import { layoutGraph } from "@/lib/repo/layout";
import { SHEET } from "@/lib/repo/palette";
import { isolatedDatabase } from "./helpers/askDb";

const sha = "b".repeat(40);
const graph: RepoGraph = {
  summary: "Draws <maps>",
  howItWorks: [],
  groups: [{ id: "g", layer: "core", kind: "worker", label: "Core" }],
  parts: ["a", "b"].map((id) => ({ id, kind: "code", group: "g", label: `<${id}>`, description: "", paths: [`src/${id}.ts`], fileCount: 1 })),
  edges: [{ from: "a", to: "b", label: "calls", weight: 1 }],
};
const get = (q: Record<string, string>) => GET(new Request("http://localhost/api/repos/picture?" + new URLSearchParams({ owner: "Example", name: "drawn", sha, ...q })));

describe.skipIf(!process.env.TEST_DATABASE_URL)("map pictures", () => {
  isolatedDatabase();
  it("serves a saved map in both themes as a picture that can run nothing", async () => {
    await (await db()).query(
      `WITH r AS (INSERT INTO repos(owner,name,stars,latest_sha) VALUES('Example','drawn',90,$1) RETURNING id)
INSERT INTO repo_analyses(repo_id,sha,graph,layout) SELECT id,$1,$2,$3 FROM r`,
      [sha, graph, await layoutGraph(graph)],
    );
    expect(await listGallery(5)).toMatchObject([{ name: "drawn", sha, drawn: true }]);
    for (const theme of ["light", "dark"] as const) {
      const res = await get({ theme });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("image/svg+xml");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      const svg = await res.text();
      expect(svg).toContain(SHEET[theme].bg);
      expect(svg).toContain("&lt;a&gt;");
      expect(svg).not.toContain("<a>");
    }
  });
  it("answers 404 for a wrong commit, an unknown repository and one without a layout", async () => {
    for (const q of [{ sha: "c".repeat(40) }, { sha: "../x" }, { name: "nothing" }, { name: "library", sha: "a".repeat(40) }] as Record<string, string>[]) {
      expect((await get(q)).status).toBe(404);
    }
  });
});
