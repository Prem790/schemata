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
    await admin.query(
      "DROP TABLE IF EXISTS daily_maps, audit_log, site_feedback, repo_feedback, spend_alerts, repo_answers, jobs, repo_analyses, repos, llm_calls, share_links, auth_verifications, auth_accounts, auth_sessions, generation_events, feedback, diagrams, versions, conversations, users, schema_migrations CASCADE",
    );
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
    expect(v1.diagrams.every((d) => d.explanation?.startsWith("(mock)"))).toBe(true);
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

  it("saves a question as an answer that never becomes a design to update", async () => {
    const user = await store.upsertUser("asker@example.com");
    const conversationId = await store.createConversation(user.id, "q");
    const render = async () => ({ ok: true as const, svg: "<svg/>", ms: 1 });
    const v1 = await store.createVersion(conversationId, "SEBI compliance monitor", ["component"], "v3");
    let rec = recorder.createRecorder({ conversationId, versionId: v1.id, versionNo: 1 }, "mock-model");
    await orchestrator.runGeneration("SEBI compliance monitor", ["component"], { llm: new mock.MockProvider(), render, emit: (e) => rec.record(e) });
    await rec.flush();
    const v2 = await store.createVersion(conversationId, "Explain the component diagram", ["component"], "v3");
    rec = recorder.createRecorder({ conversationId, versionId: v2.id, versionNo: 2 }, "mock-model");
    await orchestrator.runGeneration("Explain the component diagram", ["component"], { llm: new mock.MockProvider(), render, emit: (e) => rec.record(e) }, await store.getDesignLines(conversationId));
    expect(await rec.flush()).toBe(true);

    const detail = await store.getConversation(user.id, conversationId);
    const q = detail!.versions[1];
    expect([q.relation, q.status, q.diagrams.length]).toEqual(["question", "completed", 0]);
    expect(q.answer).toContain("Explain the component diagram");
    // The next change still builds on v1, the last version with a design and diagrams.
    expect((await store.getDesignLines(conversationId)).map((l) => l.versionNo)).toEqual([1]);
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

  it("searches a user's chats by title or by any prompt in them, case-insensitive", async () => {
    const u = await store.upsertUser("searcher@example.com");
    const other = await store.upsertUser("nosy@example.com");
    const cab = await store.createConversation(u.id, "Cab booking");
    const pay = await store.createConversation(u.id, "Payments");
    await store.createVersion(pay, "Add UPI refunds to the flow", ["sequence"], "v3");
    await store.createConversation(u.id, "100% uptime plan");
    await store.createConversation(other.id, "Cab dispatch");
    const ids = async (q: string) => (await store.listConversations(u.id, 50, q)).map((c) => c.id);
    expect(await ids("CAB")).toEqual([cab]);
    expect(await ids("upi refund")).toEqual([pay]);
    expect(await ids("nothing like this")).toEqual([]);
    // % and _ are matched literally.
    expect(await ids("%")).toHaveLength(1);
    expect(await ids("   ")).toHaveLength(3);
  });

  it("deletes a user with everything that belongs to them, and nobody else's", async () => {
    const gone = await store.upsertUser("leaving@example.com");
    const stays = await store.upsertUser("staying@example.com");
    const chat = await store.createConversation(gone.id, "mine");
    await store.createVersion(chat, "a prompt", ["component"], "v3");
    const kept = await store.createConversation(stays.id, "theirs");
    expect(await store.deleteUser(gone.id)).toBe(true);
    const db = await pool.db();
    expect((await db.query("SELECT 1 FROM users WHERE id = $1", [gone.id])).rowCount).toBe(0);
    expect((await db.query("SELECT 1 FROM conversations WHERE user_id = $1", [gone.id])).rowCount).toBe(0);
    expect((await db.query("SELECT 1 FROM versions WHERE conversation_id = $1", [chat])).rowCount).toBe(0);
    expect((await store.listConversations(stays.id)).map((c) => c.id)).toEqual([kept]);
    expect(await store.deleteUser(gone.id)).toBe(false);
  });

  describe("usage limits", () => {
    const env = { ...process.env };
    const setLimits = (l: Record<string, string>) => Object.assign(process.env, l);
    afterAll(() => {
      for (const k of ["RATE_USER_CONCURRENT", "RATE_USER_PER_10_MIN", "RATE_USER_PER_DAY", "RATE_IP_PER_DAY", "RATE_GLOBAL_PER_DAY"]) {
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      }
    });
    const clear = async () => (await pool.db()).query("DELETE FROM generation_events");

    it("reports how many designs a user has left today", async () => {
      await clear();
      setLimits({ RATE_USER_CONCURRENT: "3", RATE_USER_PER_10_MIN: "10", RATE_USER_PER_DAY: "30" });
      const rl = await import("@/lib/db/rateLimit");
      const u = await store.upsertUser("usage@example.com");
      expect(await rl.userUsage(u.id)).toEqual({ limit: 30, used: 0, remaining: 30 });
      await rl.startGeneration(u.id, "3.3.3.3", false);
      await rl.startGeneration(u.id, "3.3.3.3", true); // the owner's API token doesn't count
      expect(await rl.userUsage(u.id)).toEqual({ limit: 30, used: 1, remaining: 29 });
    });

    it("records how a run ended, its time, model calls and cost, and keeps them after the user is deleted", async () => {
      await clear();
      const rl = await import("@/lib/db/rateLimit");
      const { recordRun } = await import("@/lib/db/usageLog");
      const u = await store.upsertUser("cost@example.com");
      const start = await rl.startGeneration(u.id, "4.4.4.4", false);
      if (!start.ok) throw new Error("limit");
      const call = { purpose: "spec" as const, diagramType: null, model: "m", tokensIn: 1000, tokensOut: 200, ms: 1500, ok: true, costUsd: 0.0012 };
      await recordRun(start.eventId, {
        status: "partial",
        totalMs: 9000,
        calls: [call, { ...call, purpose: "diagram", diagramType: "sequence", costUsd: 0.0008 }, { ...call, purpose: "repair", ok: false, tokensIn: 0, tokensOut: 0, costUsd: 0 }],
      });
      const db = await pool.db();
      const { rows } = await db.query(
        "SELECT finished_at IS NOT NULL AS finished, status, total_ms, llm_calls, tokens_in, tokens_out, cost_usd::float AS cost FROM generation_events WHERE id = $1",
        [start.eventId],
      );
      expect(rows[0]).toEqual({ finished: true, status: "partial", total_ms: 9000, llm_calls: 3, tokens_in: 2000, tokens_out: 400, cost: 0.002 });
      const calls = await db.query("SELECT purpose, diagram_type, ok, cost_usd::float AS cost FROM llm_calls WHERE event_id = $1 ORDER BY id", [start.eventId]);
      expect(calls.rows).toEqual([
        { purpose: "spec", diagram_type: null, ok: true, cost: 0.0012 },
        { purpose: "diagram", diagram_type: "sequence", ok: true, cost: 0.0008 },
        { purpose: "repair", diagram_type: null, ok: false, cost: 0 },
      ]);
      // A finished run no longer counts as "in progress".
      expect((await rl.startGeneration(u.id, "4.4.4.4", false)).ok).toBe(true);
      // Spend stays on record (without the account) when the user deletes their account.
      await store.deleteUser(u.id);
      expect((await db.query("SELECT count(*)::int AS n FROM llm_calls WHERE event_id = $1", [start.eventId])).rows[0].n).toBe(3);
    });

    it("sums designs, failures, people, time and spend for the admin page", async () => {
      await clear();
      setLimits({ RATE_USER_CONCURRENT: "5", RATE_USER_PER_10_MIN: "20", RATE_USER_PER_DAY: "30", RATE_IP_PER_DAY: "50", RATE_GLOBAL_PER_DAY: "300" });
      const rl = await import("@/lib/db/rateLimit");
      const { recordRun } = await import("@/lib/db/usageLog");
      const { adminStats } = await import("@/lib/db/admin");
      const u = await store.upsertUser("admin-stats@example.com");
      const call = { purpose: "spec" as const, diagramType: null, model: "m", tokensIn: 100, tokensOut: 10, ms: 1000, ok: true, costUsd: 0.01 };
      const run = async (status: "completed" | "failed", guest: boolean, costUsd: number | null) => {
        const r = guest ? await rl.startGuestGeneration(crypto.randomUUID(), "5.5.5.5") : await rl.startGeneration(u.id, "5.5.5.5", false);
        if (!r.ok) throw new Error(r.message);
        await recordRun(r.eventId, { status, totalMs: status === "failed" ? 2000 : 10_000, calls: [{ ...call, costUsd }] });
      };
      await run("completed", false, 0.01);
      await run("failed", false, 0.01);
      await run("completed", true, null); // a model without a price
      const s = await adminStats(30);
      expect(s.days).toHaveLength(30);
      expect(s.totals.day).toMatchObject({ designs: 3, failed: 1, users: 1, guests: 1 });
      expect(s.totals.day.costUsd).toBeCloseTo(0.02);
      expect(s.totals.day.avgSeconds).toBeCloseTo(10); // failed runs don't count towards the average
      expect(s.days[0]).toMatchObject({ designs: 3, failed: 1 });
      expect(s.topUsers[0]).toMatchObject({ email: "admin-stats@example.com", designs: 2 });
      expect(s.byPurpose[0]).toMatchObject({ purpose: "spec", calls: 3 });
      expect(s.unpricedCalls).toBe(1);
      expect(s.recentFailures[0].kind).toBe("user");
    });

    it("allows one generation at a time per user", async () => {
      await clear();
      setLimits({ RATE_USER_CONCURRENT: "1", RATE_USER_PER_10_MIN: "5", RATE_USER_PER_DAY: "30", RATE_IP_PER_DAY: "50", RATE_GLOBAL_PER_DAY: "300" });
      const rl = await import("@/lib/db/rateLimit");
      const u = await store.upsertUser("busy@example.com");
      const a = await rl.startGeneration(u.id, "1.1.1.1", false);
      const [b, c] = await Promise.all([rl.startGeneration(u.id, "1.1.1.1", false), rl.startGeneration(u.id, "1.1.1.1", false)]);
      expect(a.ok).toBe(true);
      expect([b.ok, c.ok]).toEqual([false, false]);
      expect(!b.ok && b.code).toBe("busy");
      await rl.finishGeneration((a as { eventId: string }).eventId);
      expect((await rl.startGeneration(u.id, "1.1.1.1", false)).ok).toBe(true);
    });

    it("allows a few at once per user (e.g. two tabs), then asks to wait", async () => {
      await clear();
      setLimits({ RATE_USER_CONCURRENT: "3", RATE_USER_PER_10_MIN: "10" });
      const rl = await import("@/lib/db/rateLimit");
      const u = await store.upsertUser("tabs@example.com");
      const results = await Promise.all([1, 2, 3, 4].map(() => rl.startGeneration(u.id, "6.6.6.6", false)));
      expect(results.filter((r) => r.ok)).toHaveLength(3);
      const busy = results.find((r) => !r.ok);
      expect(busy && !busy.ok && busy.message).toBe("You have 3 designs in progress. Wait for one to finish, then send the next one.");
    });

    it("stops a user after the burst and daily limits, with a friendly message and wait", async () => {
      await clear();
      setLimits({ RATE_USER_CONCURRENT: "1", RATE_USER_PER_10_MIN: "2", RATE_USER_PER_DAY: "3" });
      const rl = await import("@/lib/db/rateLimit");
      const u = await store.upsertUser("burst@example.com");
      const run = async () => {
        const r = await rl.startGeneration(u.id, "2.2.2.2", false);
        if (r.ok) await rl.finishGeneration(r.eventId);
        return r;
      };
      expect((await run()).ok).toBe(true);
      expect((await run()).ok).toBe(true);
      const burst = await run();
      expect(!burst.ok && [burst.code, burst.retryAfterSec > 500]).toEqual(["user_burst", true]);
      expect(!burst.ok && burst.message).toMatch(/2 designs in the last 10 minutes\. Try again in about 10 minutes/);
      // Age the events past the 10-minute window: now the daily limit decides.
      await (await pool.db()).query("UPDATE generation_events SET started_at = now() - interval '1 hour'");
      expect((await run()).ok).toBe(true);
      const daily = await run();
      expect(!daily.ok && daily.code).toBe("user_daily");
      expect(!daily.ok && daily.message).toMatch(/You've reached today's limit of 3 designs\. Try again in about 23 hours/);
    });

    it("limits a network and the whole app; the owner's API token skips user and network limits only", async () => {
      await clear();
      setLimits({ RATE_USER_PER_10_MIN: "0", RATE_USER_PER_DAY: "0", RATE_IP_PER_DAY: "2", RATE_GLOBAL_PER_DAY: "4" });
      const rl = await import("@/lib/db/rateLimit");
      const users = await Promise.all(["n1", "n2", "n3"].map((n) => store.upsertUser(`${n}@example.com`)));
      const run = async (userId: string, ip: string, key = false) => {
        const r = await rl.startGeneration(userId, ip, key);
        if (r.ok) await rl.finishGeneration(r.eventId);
        return r;
      };
      expect((await run(users[0].id, "3.3.3.3")).ok).toBe(true);
      expect((await run(users[1].id, "3.3.3.3")).ok).toBe(true);
      const ip = await run(users[2].id, "3.3.3.3");
      expect(!ip.ok && ip.code).toBe("ip_daily");
      expect((await run(users[2].id, "3.3.3.3", true)).ok).toBe(true); // API token: same IP, still allowed
      expect((await run(users[2].id, "4.4.4.4")).ok).toBe(true); // 4th of the app-wide 4
      const global = await run(users[2].id, "5.5.5.5", true);
      expect(!global.ok && global.code).toBe("global_daily");
    });
  });
});
