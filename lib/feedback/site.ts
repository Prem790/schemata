import { db } from "@/lib/db/pool";
import { sign } from "@/lib/guest/sign";

type Entry = {
  rating?: number;
  message: string;
  email?: string;
  path: string;
  userId?: string;
  guestId?: string;
  agent: string | null;
};
export async function submitFeedback(entry: Entry, ip: string) {
  const client = await (await db()).connect();
  const hash = sign("feedback-ip", ip);
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [hash]);
    const { rows } = await client.query(
      "SELECT count(*)::int n FROM site_feedback WHERE ip_hash=$1 AND created_at > now()-interval '1 hour'",
      [hash],
    );
    if (rows[0].n >= 5) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      "INSERT INTO site_feedback(user_id,guest_id,email,rating,message,path,user_agent,ip_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        entry.userId,
        entry.guestId,
        entry.email,
        entry.rating,
        entry.message,
        entry.path,
        entry.agent,
        hash,
      ],
    );
    await client.query("COMMIT");
    return true;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

type Row = {
  created_at: Date;
  rating: number | null;
  message: string;
  path: string;
  email: string | null;
  user_agent: string | null;
};
export async function siteFeedback(limit: number | null = 50) {
  return (
    await (
      await db()
    ).query<Row>(
      "SELECT created_at,rating,message,path,email,user_agent FROM site_feedback ORDER BY created_at DESC LIMIT $1",
      [limit],
    )
  ).rows;
}

export async function mapAccuracy() {
  return (
    await (
      await db()
    ).query<{ engine_version: number; positive: number; total: number }>(`
SELECT engine_version, count(*) FILTER(WHERE rating=1)::int positive, count(*)::int total
FROM repo_feedback f JOIN repo_analyses a ON a.id=f.analysis_id
GROUP BY engine_version ORDER BY engine_version DESC`)
  ).rows;
}
