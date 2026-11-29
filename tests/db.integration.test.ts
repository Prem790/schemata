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
    // The next follow-up starts from the latest version with a spec, including its diagrams.
    const parent = await store.getParentContext(conversationId);
    expect(parent?.versionNo).toBe(2);
    expect(parent?.spec.title).toBe("SEBI Circular Compliance Monitor");
    expect(parent?.diagrams.map((d) => d.type).sort()).toEqual(["component", "sequence"]);
    expect(await store.getParentContext(await store.createConversation(user.id, "empty"))).toBeNull();

    const v1 = detail!.versions[0];
    expect(v1.spec?.title).toBe("SEBI Circular Compliance Monitor");
    expect(v1.diagrams.every((d) => d.svg === "<svg/>" && d.plantuml?.startsWith("@startuml"))).toBe(true);
  });

  it("starts a fresh request history when a follow-up is a new system", async () => {
    const user = await store.upsertUser("fresh@example.com");
    const conversationId = await store.createConversation(user.id, "ev");
    const v1 = await store.createVersion(conversationId, "EV charging platform", ["component"], "v3");
    await store.saveSpec(v1.id, { spec: (await import("@/lib/llm/mock")).MOCK_SPEC, ms: 1, issues: [], fixed: false, autoAdded: [] });
    const v2 = await store.createVersion(conversationId, "Build a hotel booking system", ["component"], "v3", "EV charging platform\n\nRequested change: Build a hotel booking system");
    await store.saveSpec(v2.id, { spec: (await import("@/lib/llm/mock")).MOCK_SPEC, ms: 1, issues: [], fixed: false, autoAdded: [], relation: "new_system", lineNo: 2 });
    expect((await store.getParentContext(conversationId))?.effectivePrompt).toBe("Build a hotel booking system");
    expect((await store.getConversation(user.id, conversationId))?.versions.map((v) => v.relation)).toEqual(["new", "new_system"]);

    // Going back to the first design: v3 updates line 1 (built on v1), and both lines stay available.
    const v3 = await store.createVersion(conversationId, "add idle fees", ["component"], "v3");
    await store.saveSpec(v3.id, {
      spec: (await import("@/lib/llm/mock")).MOCK_SPEC, ms: 1, issues: [], fixed: false, autoAdded: [],
      relation: "update", lineNo: 1, parentVersionId: v1.id, effectivePrompt: "EV charging platform\n\nRequested change: add idle fees",
    });
    const lines = await store.getDesignLines(conversationId);
    expect(lines.map((l) => [l.lineNo, l.versionNo])).toEqual([[1, 3], [2, 2]]);
    expect(lines[0].effectivePrompt).toContain("add idle fees");
    const versions = (await store.getConversation(user.id, conversationId))!.versions;
    expect(versions.map((v) => v.parentVersionNo)).toEqual([null, 1, 1]);
  });

  it("stores feedback per user, only on their own diagrams, and feeds it to the export and hints", async () => {
    const owner = await store.upsertUser("rater@example.com");
    const other = await store.upsertUser("stranger@example.com");
    const conversationId = await store.createConversation(owner.id, "fb");
    const v1 = await store.createVersion(conversationId, "SEBI compliance", ["sequence", "component"], "v3");
    const rec = recorder.createRecorder({ conversationId, versionId: v1.id, versionNo: 1 }, "mock-model");
    const run = await orchestrator.runGeneration("SEBI compliance", ["sequence", "component"], {
      llm: new mock.MockProvider(),
      render: async () => ({ ok: true, svg: "<svg/>", ms: 1 }),
      emit: (e) => rec.record(e),
    });
    await rec.flush();
    const seq = run.diagrams.find((d) => d.type === "sequence")!;

    expect(await store.setFeedback(other.id, seq.id, { rating: 1, tags: [], comment: null })).toBe(false); // not their chat
    expect(await store.setFeedback(owner.id, seq.id, { rating: 1, tags: [], comment: null })).toBe(true);
    expect(await store.setFeedback(owner.id, seq.id, { rating: -1, tags: ["wrong-arrows"], comment: "replies should be dashed" })).toBe(true); // replaces

    const detail = await store.getConversation(owner.id, conversationId);
    const saved = detail!.versions[0].diagrams.find((d) => d.id === seq.id)!;
    expect([saved.feedbackRating, saved.feedbackTags, saved.feedbackComment]).toEqual([-1, ["wrong-arrows"], "replies should be dashed"]);

    const rows = (await store.getTrainingRows()).filter((r) => r.conversationId === conversationId);
    const seqRow = rows.find((r) => r.diagramId === seq.id)!;
    expect([seqRow.ratings, seqRow.tags, seqRow.comments]).toEqual([[-1], ["wrong-arrows"], ["replies should be dashed"]]);
    expect(seqRow.attempts[0].request?.user).toContain("Design spec");

    const hints = await store.getFeedbackHints(owner.id, "sequence");
    expect(hints.join(" | ")).toContain("arrows pointing the wrong way");
    expect(hints.join(" | ")).toContain("replies should be dashed");
    expect((await store.getFeedbackHints(other.id, "sequence")).join(" ")).not.toContain("replies should be dashed"); // comments stay private

    expect(await store.deleteFeedback(owner.id, seq.id)).toBe(true);
    expect((await store.getTrainingRows()).find((r) => r.diagramId === seq.id)?.ratings).toEqual([]);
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
