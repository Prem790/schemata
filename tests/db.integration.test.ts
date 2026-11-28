// Runs against a real Postgres when TEST_DATABASE_URL is set (skipped otherwise), e.g.
//   TEST_DATABASE_URL=postgres://uml:uml@localhost:5433/uml_chat_test npm test
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database (integration)", () => {
  let store: typeof import("@/lib/db/store");
  let pool: typeof import("@/lib/db/pool");
  let orchestrator: typeof import("@/lib/generation/orchestrator");
  let recorder: typeof import("@/lib/generation/recorder");
  let mock: typeof import("@/lib/llm/mock");

  beforeAll(async () => {
    // Start from an empty schema so migrations are exercised too.
    const admin = new Pool({ connectionString: url });
    await admin.query("DROP TABLE IF EXISTS diagrams, versions, conversations, users, schema_migrations CASCADE");
    await admin.end();
    process.env.DATABASE_URL = url;
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    orchestrator = await import("@/lib/generation/orchestrator");
    recorder = await import("@/lib/generation/recorder");
    mock = await import("@/lib/llm/mock");
  });
  afterAll(async () => {
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });

  it("creates users once per email and keeps their name", async () => {
    const a = await store.upsertUser("Prem@Example.com", "Prem");
    const b = await store.upsertUser("prem@example.com");
    expect(b.id).toBe(a.id);
    expect(b.name).toBe("Prem");
    expect(b.email).toBe("prem@example.com");
  });

  it("saves a full generation as versions of one conversation and reads it back", async () => {
    const user = await store.upsertUser("saver@example.com", "Saver");
    const conversationId = await store.createConversation(user.id, "first line of prompt");

    for (const n of [1, 2]) {
      const v = await store.createVersion(conversationId, `prompt ${n} about SEBI circulars`, ["sequence", "component"], "v3");
      expect(v.versionNo).toBe(n);
      const rec = recorder.createRecorder({ conversationId, versionId: v.id, versionNo: v.versionNo }, "mock-model");
      await orchestrator.runGeneration("SEBI compliance monitor prompt", ["sequence", "component"], {
        llm: new mock.MockProvider(),
        render: async () => ({ ok: true, svg: "<svg/>", ms: 1 }),
        emit: (e) => rec.record(e),
      });
      expect(await rec.flush()).toBe(true);
    }

    const list = await store.listConversations(user.id);
    expect(list).toHaveLength(1);
    expect(list[0].versions).toBe(2);
    expect(list[0].title).toBe("SEBI Circular Compliance Monitor"); // renamed from the first spec

    const detail = await store.getConversation(user.id, conversationId);
    expect(detail?.versions.map((v) => [v.versionNo, v.status, v.diagrams.length])).toEqual([
      [1, "completed", 2],
      [2, "completed", 2],
    ]);
    const v1 = detail!.versions[0];
    expect(v1.spec?.title).toBe("SEBI Circular Compliance Monitor");
    expect(v1.diagrams.every((d) => d.svg === "<svg/>" && d.plantuml?.startsWith("@startuml"))).toBe(true);
  });

  it("keeps users' chats apart and soft-deletes", async () => {
    const owner = await store.upsertUser("owner@example.com");
    const other = await store.upsertUser("other@example.com");
    const id = await store.createConversation(owner.id, "private");
    expect(await store.ownsConversation(other.id, id)).toBe(false);
    expect(await store.getConversation(other.id, id)).toBeNull();
    expect(await store.deleteConversation(other.id, id)).toBe(false);
    expect(await store.deleteConversation(owner.id, id)).toBe(true);
    expect(await store.getConversation(owner.id, id)).toBeNull();
    expect((await store.listConversations(owner.id)).map((c) => c.id)).not.toContain(id);
  });
});
