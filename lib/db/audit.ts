import { sign } from "@/lib/guest/sign";
import { db, dbEnabled } from "./pool";

export type AuditAction = "account_created" | "signed_in" | "sign_in_failed" | "password_reset" | "account_deleted" | "admin_opened" | "feedback_exported";

/** An email as a code we can compare but not read back, so the record of a deleted account holds no address. */
export const auditWho = (email: string) => sign("audit-email", email.trim().toLowerCase()).slice(0, 16);

/**
 * Writes down an important action: who, when, and from which network. Never a password, code or email address. Kept
 * for 90 days (lib/db/tidy.ts). Best effort: a failed write is logged and never stops the action.
 */
export async function recordAction(action: AuditAction, by: { userId?: string | null; email?: string | null; ip?: string | null; detail?: string }): Promise<void> {
  if (!dbEnabled()) return;
  try {
    await (await db()).query(
      "INSERT INTO audit_log (action, user_id, who, ip, detail) VALUES ($1, (SELECT id FROM users WHERE id = $2), $3, $4, $5)",
      [action, by.userId ?? null, by.email ? auditWho(by.email) : null, by.ip ?? null, by.detail?.slice(0, 100) ?? null],
    );
  } catch (err) {
    console.error(`[audit] ${action} not recorded:`, (err as Error).message);
  }
}

/** Once an hour is enough for a page that is reloaded often. */
export async function recordVisit(action: AuditAction, by: { userId: string; email: string; ip?: string | null }): Promise<void> {
  if (!dbEnabled()) return;
  const seen = await (await db())
    .query("SELECT 1 FROM audit_log WHERE action = $1 AND user_id = $2 AND ip IS NOT DISTINCT FROM $3 AND at > now() - interval '1 hour' LIMIT 1", [action, by.userId, by.ip ?? null])
    .catch(() => null);
  if (seen && !seen.rowCount) await recordAction(action, by);
}

export type AuditRow = { at: Date; action: AuditAction; email: string | null; who: string | null; ip: string | null; detail: string | null };

export async function recentActions(limit = 50): Promise<AuditRow[]> {
  const { rows } = await (await db()).query<AuditRow>(
    "SELECT a.at, a.action, u.email, a.who, a.ip, a.detail FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT $1",
    [limit],
  );
  return rows;
}
