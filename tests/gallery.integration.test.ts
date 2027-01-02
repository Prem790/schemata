import { describe, it, expect } from "vitest";
import { db } from "@/lib/db/pool";
import { countGallery, galleryLanguages, listGallery } from "@/lib/db/repos";
import { isolatedDatabase } from "./helpers/askDb";
describe.skipIf(!process.env.TEST_DATABASE_URL)("gallery selection", () => {
  isolatedDatabase();
  it("sorts by stars, matches current head, filters before pagination and hides low-star repos", async () => {
    const pool = await db();
    for (const [name, stars, lang] of [
      ["older", 500, "Go"],
      ["newer", 100, "Python"],
      ["another", 40, "Go"],
      ["hidden", 9, "Rust"],
    ]) {
      await pool.query(
        `WITH r AS (INSERT INTO repos(owner,name,stars,latest_sha) VALUES ('Example',$1,$2,'abc') RETURNING id)
INSERT INTO repo_analyses(repo_id,sha,graph,facts,created_at) SELECT id,'abc','{}',$3,now()-interval '1 day' FROM r`,
        [name, stars, { languages: [{ name: lang }] }],
      );
    }
    await pool.query(
      `INSERT INTO repo_analyses(repo_id,sha,graph,facts) SELECT id,'old','{}','{"languages":[{"name":"Other"}]}' FROM repos WHERE name='older'`,
    );
    expect((await listGallery(10)).map((r) => r.name)).toEqual([
      "older",
      "newer",
      "another",
    ]);
    expect([await countGallery(), await countGallery(10, "Go"), await countGallery(10, "Rust")]).toEqual([3, 2, 0]);
    expect(await galleryLanguages()).toEqual(["Go", "Python"]);
    expect((await listGallery(1, 1, 10, "Go")).map((r) => r.name)).toEqual([
      "another",
    ]);
  });
});
