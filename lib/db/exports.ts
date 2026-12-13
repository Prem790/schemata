import { randomBytes } from "node:crypto";
import type { DesignSpec } from "@/lib/schemas";
import type { DiagramType } from "@/lib/uml/types";
import { db } from "./pool";

// Reads for exports and share links. Every query is parameterised; nothing here returns another user's data
// unless the caller has checked access (owner, or a live share link for that exact version).

export type ExportDiagram = {
  id: string;
  type: DiagramType;
  status: "ok" | "repaired" | "failed";
  plantuml: string | null;
  svg: string | null;
  explanation: string | null;
};

export type ExportVersion = {
  id: string;
  ownerId: string;
  versionNo: number;
  /** The request that started this design (the first prompt of its design line). */
  originalPrompt: string;
  spec: DesignSpec;
  createdAt: string;
  diagrams: ExportDiagram[];
};

/** A version that can be exported or shared: it has a design and belongs to a chat that wasn't deleted. */
export async function getExportVersion(versionId: string): Promise<ExportVersion | null> {
  const pool = await db();
  const { rows } = await pool.query<Omit<ExportVersion, "diagrams">>(
    `SELECT v.id, c.user_id AS "ownerId", v.version_no AS "versionNo", v.spec, v.created_at AS "createdAt",
            COALESCE((SELECT f.prompt FROM versions f
                       WHERE f.conversation_id = v.conversation_id AND f.line_no = v.line_no
                       ORDER BY f.version_no LIMIT 1), v.prompt) AS "originalPrompt"
       FROM versions v JOIN conversations c ON c.id = v.conversation_id
      WHERE v.id = $1 AND c.deleted_at IS NULL AND v.spec IS NOT NULL`,
    [versionId],
  );
  if (!rows[0]) return null;
  const d = await pool.query<ExportDiagram>(
    `SELECT id, type, status, plantuml, svg, explanation FROM diagrams WHERE version_id = $1 ORDER BY created_at, type`,
    [versionId],
  );
  return { ...rows[0], diagrams: d.rows };
}

/** One diagram with the version and owner it belongs to (null if its chat was deleted). */
export async function getExportDiagram(diagramId: string): Promise<(ExportDiagram & { versionId: string; ownerId: string; title: string }) | null> {
  const { rows } = await (await db()).query<ExportDiagram & { versionId: string; ownerId: string; title: string }>(
    `SELECT d.id, d.type, d.status, d.plantuml, d.svg, d.explanation, d.version_id AS "versionId", c.user_id AS "ownerId",
            COALESCE(v.spec->>'title', c.title) AS title
       FROM diagrams d JOIN versions v ON v.id = d.version_id JOIN conversations c ON c.id = v.conversation_id
      WHERE d.id = $1 AND c.deleted_at IS NULL`,
    [diagramId],
  );
  return rows[0] ?? null;
}

// ---- share links ----

export type ShareLink = { token: string; createdAt: string };

/** The live link for a version, if its owner has one turned on. */
export async function getShareLink(userId: string, versionId: string): Promise<ShareLink | null> {
  const { rows } = await (await db()).query<ShareLink>(
    `SELECT s.token, s.created_at AS "createdAt"
       FROM share_links s JOIN versions v ON v.id = s.version_id JOIN conversations c ON c.id = v.conversation_id
      WHERE s.version_id = $1 AND c.user_id = $2 AND s.revoked_at IS NULL`,
    [versionId, userId],
  );
  return rows[0] ?? null;
}

/**
 * Turns on a share link for one of the user's versions (or returns the one already on). Null when the version
 * isn't theirs, its chat was deleted, or it has no design to show.
 */
export async function createShareLink(userId: string, versionId: string): Promise<ShareLink | null> {
  const version = await getExportVersion(versionId);
  if (!version || version.ownerId !== userId || !version.diagrams.length) return null;
  const pool = await db();
  // 24 random bytes: a 32-character token nobody can guess.
  const token = randomBytes(24).toString("base64url");
  const { rows } = await pool.query<ShareLink>(
    `INSERT INTO share_links (token, version_id, created_by) VALUES ($1, $2, $3)
     ON CONFLICT (version_id) WHERE revoked_at IS NULL DO NOTHING
     RETURNING token, created_at AS "createdAt"`,
    [token, versionId, userId],
  );
  return rows[0] ?? getShareLink(userId, versionId);
}

/** Turns a version's link off. True if one was on. */
export async function revokeShareLink(userId: string, versionId: string): Promise<boolean> {
  const { rowCount } = await (await db()).query(
    `UPDATE share_links s SET revoked_at = now()
       FROM versions v JOIN conversations c ON c.id = v.conversation_id
      WHERE s.version_id = v.id AND s.version_id = $1 AND c.user_id = $2 AND s.revoked_at IS NULL`,
    [versionId, userId],
  );
  return (rowCount ?? 0) > 0;
}

/** The version a share token opens: only while the link is on and the chat exists. */
export async function versionForShareToken(token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { rows } = await (await db()).query<{ versionId: string }>(
    `SELECT s.version_id AS "versionId"
       FROM share_links s JOIN versions v ON v.id = s.version_id JOIN conversations c ON c.id = v.conversation_id
      WHERE s.token = $1 AND s.revoked_at IS NULL AND c.deleted_at IS NULL`,
    [token],
  );
  return rows[0]?.versionId ?? null;
}
