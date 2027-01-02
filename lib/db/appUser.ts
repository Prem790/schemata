// The app's own database user in production. The main user (`uml`) can do anything, even run programs on the database
// server, so a break-in through the app must not get it. This one can read and write rows, and nothing else.
import type { Pool } from "pg";

export const APP_USER = "schemata_app";

/** Creates the user or brings it back to exactly these rights. Safe to run at every start. Needs the main user. */
export async function setUpAppUser(pool: Pool, password: string, name = APP_USER): Promise<void> {
  if (password.length < 24) throw new Error("APP_DB_PASSWORD is missing or too short. Make one with: openssl rand -hex 24");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The server logs failed statements; this one holds the password, so it must not.
    await client.query("SET LOCAL log_min_error_statement = panic; SET LOCAL log_statement = 'none'");
    const { rows: [q] } = await client.query<{ name: string; password: string; db: string; exists: boolean }>(
      `SELECT quote_ident($1) AS name, quote_literal($2) AS password, quote_ident(current_database()) AS db,
              EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists`,
      [name, password],
    );
    await client.query(
      `${q.exists ? "ALTER" : "CREATE"} ROLE ${q.name} LOGIN PASSWORD ${q.password}
         NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
    );
    await client.query(`
      REVOKE ALL ON DATABASE ${q.db} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${q.db} TO ${q.name};
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      REVOKE ALL ON SCHEMA public FROM ${q.name};
      GRANT USAGE ON SCHEMA public TO ${q.name};
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${q.name};
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${q.name};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${q.name};
      REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM ${q.name};
    `);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
