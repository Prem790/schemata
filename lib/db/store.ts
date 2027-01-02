import type { DiagramResult } from "@/lib/generation/orchestrator";
import type { ParentContext } from "@/lib/generation/update";
import type { DesignSpec } from "@/lib/schemas";
import type { DiagramType } from "@/lib/uml/types";
import { db } from "./pool";

// All SQL lives here. Every query is parameterised; user-supplied values never go into SQL text.

export type User = { id: string; email: string; name: string | null };
export type ConversationSummary = { id: string; title: string; updatedAt: string; versions: number };
export type StoredFeedback = { feedbackRating?: 1 | -1 | null; feedbackTags?: string[] | null; feedbackComment?: string | null };
export type StoredVersion = {
  id: string;
  versionNo: number;
  prompt: string;
  changes: string[];
  plan: { type: DiagramType; mode: "new" | "update" | "reuse"; reason?: string }[];
  relation: "new" | "update" | "new_system" | "question";
  /** For a follow-up that was only a question: the text answer (no diagrams). */
  answer: string | null;
  /** For an update: the version it was built on (may be an earlier design line, not just the previous message). */
  parentVersionNo: number | null;
  diagramTypes: DiagramType[];
  status: "running" | "completed" | "partial" | "failed";
  spec: DesignSpec | null;
  specIssues: string[];
  specAutoAdded: string[];
  specFixed: boolean;
  specMs: number | null;
  model: string | null;
  timings: Record<string, number> | null;
  totalMs: number | null;
  error: string | null;
  createdAt: string;
  diagrams: (Omit<DiagramResult, "attempts"> & StoredFeedback)[];
};
export type ConversationDetail = { id: string; title: string; createdAt: string; versions: StoredVersion[] };

// ---- users ----

export async function upsertUser(email: string, name?: string | null): Promise<User> {
  const { rows } = await (await db()).query<User>(
    `INSERT INTO users (email, name) VALUES (lower($1), $2)
     ON CONFLICT (email) DO UPDATE SET name = COALESCE(EXCLUDED.name, users.name)
     RETURNING id, email, name`,
    [email.trim(), name?.trim() || null],
  );
  return rows[0];
}

// ---- conversations ----

/** With `importKey` (a guest chat being saved), the same chat makes one conversation: `existing` says it was already there. */
export async function importConversation(userId: string, title: string, importKey: string): Promise<{ id: string; existing: boolean }> {
  const pool = await db();
  for (;;) {
    const made = await pool.query<{ id: string }>(
      "INSERT INTO conversations (user_id, title, import_key) VALUES ($1, $2, $3) ON CONFLICT (user_id, import_key) WHERE deleted_at IS NULL DO NOTHING RETURNING id",
      [userId, title.slice(0, 120), importKey],
    );
    if (made.rows[0]) return { id: made.rows[0].id, existing: false };
    const found = await pool.query<{ id: string }>("SELECT id FROM conversations WHERE user_id = $1 AND import_key = $2 AND deleted_at IS NULL", [userId, importKey]);
    if (found.rows[0]) return { id: found.rows[0].id, existing: true };
  }
}

export async function createConversation(userId: string, title: string): Promise<string> {
  const { rows } = await (await db()).query<{ id: string }>(
    "INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING id",
    [userId, title.slice(0, 120)],
  );
  return rows[0].id;
}

/** True when the conversation exists, isn't deleted, and belongs to this user. */
export async function ownsConversation(userId: string, conversationId: string): Promise<boolean> {
  const { rowCount } = await (await db()).query(
    "SELECT 1 FROM conversations WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
    [conversationId, userId],
  );
  return rowCount === 1;
}

/**
 * The user's chats, most recent first. `query` keeps only chats whose title, or any prompt sent in them, contains
 * that text (case-insensitive).
 */
export async function listConversations(userId: string, limit = 50, query?: string): Promise<ConversationSummary[]> {
  const q = query?.replaceAll("\0", "").trim();
  const params: unknown[] = [userId, limit];
  let match = "";
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    match = `AND (c.title ILIKE $3 OR EXISTS (SELECT 1 FROM versions p WHERE p.conversation_id = c.id AND p.prompt ILIKE $3))`;
  }
  const { rows } = await (await db()).query<ConversationSummary>(
    `SELECT c.id, c.title, c.updated_at AS "updatedAt", count(v.id)::int AS versions
       FROM conversations c LEFT JOIN versions v ON v.conversation_id = c.id
      WHERE c.user_id = $1 AND c.deleted_at IS NULL ${match}
      GROUP BY c.id
      ORDER BY c.updated_at DESC
      LIMIT $2`,
    params,
  );
  return rows;
}

/** Deletes the user and everything that belongs to them (chats, versions, diagrams, share links, sign-ins). */
export async function deleteUser(userId: string): Promise<boolean> {
  const client = await (await db()).connect();
  try {
    await client.query("BEGIN");
    const { rows: [user] } = await client.query<{ email: string }>("SELECT email FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (user) {
      // These name the person without being linked to the account, so they don't go with it by themselves.
      await client.query("DELETE FROM auth_verifications WHERE identifier = ANY(SELECT p || '-otp-' || lower($1) FROM unnest(ARRAY['email-verification', 'forget-password', 'sign-in', 'change-email']) p)", [user.email]);
      await client.query("DELETE FROM site_feedback WHERE lower(email) = lower($1)", [user.email]);
      await client.query("UPDATE jobs SET payload = payload || '{\"distinctId\":\"deleted\"}' WHERE payload->>'distinctId' = $1", [userId]);
    }
    const { rowCount } = await client.query("DELETE FROM users WHERE id = $1", [userId]);
    await client.query("COMMIT");
    return (rowCount ?? 0) > 0;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteConversation(userId: string, conversationId: string): Promise<boolean> {
  const { rowCount } = await (await db()).query(
    "UPDATE conversations SET deleted_at = now() WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL",
    [conversationId, userId],
  );
  return rowCount === 1;
}

export async function getConversation(userId: string, conversationId: string): Promise<ConversationDetail | null> {
  const pool = await db();
  const conv = await pool.query<{ id: string; title: string; createdAt: string }>(
    `SELECT id, title, created_at AS "createdAt" FROM conversations WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [conversationId, userId],
  );
  if (!conv.rows[0]) return null;

  const versions = await pool.query(
    `SELECT id, version_no AS "versionNo", prompt, diagram_types AS "diagramTypes", status, spec,
            spec_issues AS "specIssues", spec_auto_added AS "specAutoAdded", spec_fixed AS "specFixed",
            spec_ms AS "specMs", model, timings, total_ms AS "totalMs", error, v.created_at AS "createdAt", v.changes, v.plan, v.relation, v.answer,
            (SELECT p.version_no FROM versions p WHERE p.id = v.parent_version_id) AS "parentVersionNo"
       FROM versions v WHERE v.conversation_id = $1 ORDER BY v.version_no`,
    [conversationId],
  );
  const diagrams = await pool.query(
    `SELECT d.id, d.version_id AS "versionId", d.type, d.status, d.plantuml, d.svg, d.error, d.required, d.missing,
            d.issues, d.repairs, d.latency_ms AS "latencyMs", d.tokens_in AS "tokensIn", d.tokens_out AS "tokensOut",
            d.mode, d.source_diagram_id AS "sourceDiagramId", d.explanation,
            f.rating AS "feedbackRating", f.tags AS "feedbackTags", f.comment AS "feedbackComment"
       FROM diagrams d JOIN versions v ON v.id = d.version_id
       LEFT JOIN feedback f ON f.diagram_id = d.id AND f.user_id = $2
      WHERE v.conversation_id = $1`,
    [conversationId, userId],
  );

  const byVersion = new Map<string, StoredVersion["diagrams"]>();
  for (const { versionId, ...d } of diagrams.rows) {
    byVersion.set(versionId, [...(byVersion.get(versionId) ?? []), d]);
  }
  return {
    ...conv.rows[0],
    versions: versions.rows.map((v) => ({ ...v, diagrams: byVersion.get(v.id) ?? [] })),
  };
}

// ---- versions and diagrams (written while a generation runs) ----

export async function createVersion(
  conversationId: string,
  prompt: string,
  diagramTypes: DiagramType[],
  promptVersion: string,
  effectivePrompt: string = prompt,
): Promise<{ id: string; versionNo: number }> {
  const pool = await db();
  // Retry once if two requests in the same conversation pick the same number.
  for (let attempt = 0; ; attempt++) {
    try {
      const { rows } = await pool.query<{ id: string; versionNo: number }>(
        `INSERT INTO versions (conversation_id, version_no, parent_version_id, prompt, diagram_types, prompt_version, effective_prompt)
         SELECT $1, COALESCE(max(version_no), 0) + 1,
                (SELECT id FROM versions WHERE conversation_id = $1 ORDER BY version_no DESC LIMIT 1),
                $2, $3, $4, $5
           FROM versions WHERE conversation_id = $1
         RETURNING id, version_no AS "versionNo"`,
        [conversationId, prompt, diagramTypes, promptVersion, effectivePrompt],
      );
      await pool.query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conversationId]);
      return rows[0];
    } catch (err) {
      if (attempt === 0 && (err as { code?: string }).code === "23505") continue;
      throw err;
    }
  }
}

export async function saveSpec(
  versionId: string,
  data: {
    spec: DesignSpec;
    ms: number;
    issues: string[];
    fixed: boolean;
    autoAdded: string[];
    changes?: string[];
    plan?: unknown[];
    relation?: "new" | "update" | "new_system";
    /** Which design line this version belongs to, the version it was built on, and its full request history. */
    lineNo?: number;
    parentVersionId?: string | null;
    effectivePrompt?: string;
  },
): Promise<void> {
  await (await db()).query(
    `UPDATE versions SET spec = $2, spec_ms = $3, spec_issues = $4, spec_fixed = $5, spec_auto_added = $6, changes = $7,
            plan = $8, relation = $9, line_no = COALESCE($10, line_no, 1),
            parent_version_id = CASE WHEN $9 = 'update' AND $11::uuid IS NOT NULL THEN $11::uuid ELSE parent_version_id END,
            effective_prompt = CASE WHEN $9 = 'new_system' THEN prompt ELSE COALESCE($12, effective_prompt) END
      WHERE id = $1`,
    [
      versionId, JSON.stringify(data.spec), data.ms, JSON.stringify(data.issues), data.fixed, JSON.stringify(data.autoAdded),
      JSON.stringify(data.changes ?? []), JSON.stringify(data.plan ?? []), data.relation ?? "new",
      data.lineNo ?? null, data.parentVersionId ?? null, data.effectivePrompt ?? null,
    ],
  );
}

/** The first version names the conversation after the designed system (e.g. "SEBI Compliance Monitor"). */
export async function titleFromSpec(conversationId: string, versionNo: number, title: string): Promise<void> {
  if (versionNo !== 1 || !title.trim()) return;
  await (await db()).query("UPDATE conversations SET title = $2 WHERE id = $1", [conversationId, title.trim().slice(0, 120)]);
}

export async function saveDiagram(versionId: string, d: DiagramResult): Promise<void> {
  await (await db()).query(
    `INSERT INTO diagrams (id, version_id, type, status, plantuml, svg, error, required, missing, issues, repairs,
                           attempts, latency_ms, tokens_in, tokens_out, mode, source_diagram_id, explanation)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     ON CONFLICT (id) DO NOTHING`,
    [
      d.id, versionId, d.type, d.status, d.plantuml, d.svg, d.error,
      JSON.stringify(d.required), JSON.stringify(d.missing), JSON.stringify(d.issues), d.repairs,
      JSON.stringify(d.attempts), d.latencyMs, d.tokensIn, d.tokensOut, d.mode, d.sourceDiagramId, d.explanation ?? null,
    ],
  );
}

/** Marks a version as a question that was answered in text (it has no design of its own, so it never becomes a design line). */
export async function saveAnswer(versionId: string, answer: string): Promise<void> {
  await (await db()).query("UPDATE versions SET relation = 'question', answer = $2 WHERE id = $1", [versionId, answer]);
}

export async function finishVersion(
  versionId: string,
  data: { status: "completed" | "partial" | "failed"; model: string | null; timings: Record<string, number> | null; totalMs: number | null; error?: string | null },
): Promise<void> {
  await (await db()).query(
    `UPDATE versions SET status = $2, model = COALESCE($3, model), timings = $4, total_ms = $5, error = COALESCE($6, error)
      WHERE id = $1`,
    [versionId, data.status, data.model, data.timings ? JSON.stringify(data.timings) : null, data.totalMs, data.error ?? null],
  );
}

export async function failVersion(versionId: string, error: string): Promise<void> {
  await (await db()).query(`UPDATE versions SET error = $2, status = 'failed' WHERE id = $1`, [versionId, error]);
}

/**
 * Every design line in a chat, each represented by its latest version that has a spec (with its diagrams).
 * Ordered by line number. Empty for a new conversation (or one whose attempts all failed before a spec existed).
 */
export async function getDesignLines(conversationId: string): Promise<ParentContext[]> {
  const pool = await db();
  const v = await pool.query<{ id: string; versionNo: number; lineNo: number; prompt: string; effectivePrompt: string | null; spec: DesignSpec }>(
    `SELECT DISTINCT ON (line_no) id, version_no AS "versionNo", line_no AS "lineNo", prompt,
            effective_prompt AS "effectivePrompt", spec
       FROM versions
      WHERE conversation_id = $1 AND spec IS NOT NULL AND line_no IS NOT NULL
      ORDER BY line_no, version_no DESC`,
    [conversationId],
  );
  if (!v.rows.length) return [];
  const d = await pool.query<ParentContext["diagrams"][number] & { versionId: string }>(
    `SELECT id, version_id AS "versionId", type, status, plantuml, svg, required, missing, issues,
            mode, source_diagram_id AS "sourceDiagramId", explanation
       FROM diagrams WHERE version_id = ANY($1::uuid[])`,
    [v.rows.map((r) => r.id)],
  );
  return v.rows.map((r) => ({
    versionId: r.id,
    versionNo: r.versionNo,
    lineNo: r.lineNo,
    effectivePrompt: r.effectivePrompt ?? r.prompt,
    spec: r.spec,
    diagrams: d.rows.filter((x) => x.versionId === r.id).map(({ versionId: _v, ...x }) => x),
  }));
}

/** The line most recently worked on: the starting point when a chat has only one design. */
export async function getParentContext(conversationId: string): Promise<ParentContext | null> {
  const lines = await getDesignLines(conversationId);
  return lines.sort((a, b) => b.versionNo - a.versionNo)[0] ?? null;
}

/** Prompt history to store with a new version: the parent's history plus this change, or just the prompt. */
export async function lastEffectivePrompt(conversationId: string): Promise<string | null> {
  const { rows } = await (await db()).query<{ p: string }>(
    `SELECT COALESCE(effective_prompt, prompt) AS p FROM versions WHERE conversation_id = $1 ORDER BY version_no DESC LIMIT 1`,
    [conversationId],
  );
  return rows[0]?.p ?? null;
}

// ---- Feedback (case 3) ----

export const FEEDBACK_TAGS = ["wrong-arrows", "missing-element", "wrong-diagram-type", "messy-layout", "did-not-render", "other"] as const;
export type FeedbackTag = (typeof FEEDBACK_TAGS)[number];
export type Feedback = { rating: 1 | -1; tags: FeedbackTag[]; comment: string | null };

/** Saves (or replaces) a user's rating of a diagram. Returns false if the diagram isn't in one of their chats. */
export async function setFeedback(userId: string, diagramId: string, f: Feedback): Promise<boolean> {
  const { rowCount } = await (await db()).query(
    `INSERT INTO feedback (user_id, diagram_id, rating, tags, comment)
     SELECT $1, d.id, $3, $4, $5
       FROM diagrams d
       JOIN versions v ON v.id = d.version_id
       JOIN conversations c ON c.id = v.conversation_id
      WHERE d.id = $2 AND c.user_id = $1 AND c.deleted_at IS NULL
     ON CONFLICT (user_id, diagram_id)
     DO UPDATE SET rating = EXCLUDED.rating, tags = EXCLUDED.tags, comment = EXCLUDED.comment, updated_at = now()`,
    [userId, diagramId, f.rating, f.tags, f.comment?.trim().slice(0, 500) || null],
  );
  return rowCount === 1;
}

export async function deleteFeedback(userId: string, diagramId: string): Promise<boolean> {
  const { rowCount } = await (await db()).query("DELETE FROM feedback WHERE user_id = $1 AND diagram_id = $2", [userId, diagramId]);
  return rowCount === 1;
}

/**
 * What users have flagged on earlier diagrams of a type, to show the model before it draws (learning in context,
 * no training needed). Tags are counted across all users (a fixed vocabulary, nothing personal); free-text comments
 * only come from this user's own feedback.
 */
export async function getFeedbackHints(userId: string | null, type: DiagramType): Promise<string[]> {
  const pool = await db();
  const tags = await pool.query<{ tag: string; n: number }>(
    `SELECT t AS tag, count(*)::int AS n
       FROM feedback f JOIN diagrams d ON d.id = f.diagram_id, unnest(f.tags) AS t
      WHERE d.type = $1 AND f.rating = -1 AND t <> 'other'
      GROUP BY t ORDER BY n DESC LIMIT 3`,
    [type],
  );
  const comments = userId
    ? await pool.query<{ comment: string }>(
        `SELECT f.comment FROM feedback f JOIN diagrams d ON d.id = f.diagram_id
          WHERE f.user_id = $1 AND d.type = $2 AND f.rating = -1 AND f.comment IS NOT NULL
          ORDER BY f.updated_at DESC LIMIT 2`,
        [userId, type],
      )
    : { rows: [] };
  const label: Record<string, string> = {
    "wrong-arrows": "arrows pointing the wrong way or wrong arrow types",
    "missing-element": "elements from the design left out",
    "wrong-diagram-type": "not following the UML notation of this diagram type",
    "messy-layout": "cluttered, hard-to-read layout",
    "did-not-render": "invalid PlantUML syntax",
  };
  return [
    ...tags.rows.map((r) => `${label[r.tag] ?? r.tag} (flagged ${r.n}×)`),
    ...comments.rows.map((r) => `"${r.comment.slice(0, 200)}"`),
  ];
}

/** One row per saved diagram, with what the RL export needs: its attempts (exact prompts), metrics and feedback. */
export type TrainingRow = {
  diagramId: string;
  type: DiagramType;
  status: "ok" | "repaired" | "failed";
  mode: "new" | "updated" | "reused";
  repairs: number;
  missing: string[];
  issues: string[];
  /** Open problems in the design this diagram was drawn from (code checks + architect review). */
  designIssues: number;
  latencyMs: number | null;
  attempts: import("@/lib/generation/orchestrator").Attempt[];
  versionId: string;
  versionNo: number;
  lineNo: number | null;
  conversationId: string;
  prompt: string;
  model: string | null;
  promptVersion: string | null;
  createdAt: string;
  ratings: number[];
  tags: string[];
  comments: string[];
};

export async function getTrainingRows(since?: string): Promise<TrainingRow[]> {
  const { rows } = await (await db()).query<TrainingRow>(
    `SELECT d.id AS "diagramId", d.type, d.status, d.mode, d.repairs, d.missing, d.issues, d.latency_ms AS "latencyMs",
            jsonb_array_length(COALESCE(v.spec_issues, '[]'::jsonb)) AS "designIssues",
            d.attempts, v.id AS "versionId", v.version_no AS "versionNo", v.line_no AS "lineNo",
            v.conversation_id AS "conversationId", v.prompt, v.model, v.prompt_version AS "promptVersion",
            d.created_at AS "createdAt",
            -- Ratings of this diagram plus of later versions that reused it unchanged.
            (SELECT COALESCE(array_agg(f.rating), '{}') FROM feedback f JOIN diagrams r ON r.id = f.diagram_id
              WHERE r.id = d.id OR (r.mode = 'reused' AND r.source_diagram_id = d.id)) AS ratings,
            (SELECT COALESCE(array_agg(DISTINCT t), '{}') FROM feedback f JOIN diagrams r ON r.id = f.diagram_id, unnest(f.tags) AS t
              WHERE r.id = d.id OR (r.mode = 'reused' AND r.source_diagram_id = d.id)) AS tags,
            (SELECT COALESCE(array_agg(f.comment), '{}') FROM feedback f JOIN diagrams r ON r.id = f.diagram_id
              WHERE (r.id = d.id OR (r.mode = 'reused' AND r.source_diagram_id = d.id)) AND f.comment IS NOT NULL) AS comments
       FROM diagrams d
       JOIN versions v ON v.id = d.version_id
      WHERE d.mode <> 'reused' AND ($1::timestamptz IS NULL OR d.created_at >= $1::timestamptz)
      ORDER BY d.created_at`,
    [since ?? null],
  );
  return rows;
}
