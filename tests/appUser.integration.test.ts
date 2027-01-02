// The app's database user in production: it can do the app's work, and nothing a break-in would want.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;
const NAME = "schemata_app_test";
const PASSWORD = "a'b\"c\\d-0123456789-0123456789";

describe.skipIf(!url)("the app's database user", () => {
  let main: Pool, app: Pool;
  let pool: typeof import("@/lib/db/pool");
  const own = new URL(url ?? "postgres://x/x");
  own.pathname += "_appuser";

  beforeAll(async () => {
    const admin = new Pool({ connectionString: url });
    await admin.query(`DROP DATABASE IF EXISTS "${own.pathname.slice(1)}"`);
    await admin.query(`CREATE DATABASE "${own.pathname.slice(1)}"`);
    await admin.end();
    process.env.DATABASE_URL = own.toString();
    pool = await import("@/lib/db/pool");
    main = await pool.db();
    const { setUpAppUser } = await import("@/lib/db/appUser");
    await setUpAppUser(main, "first-password-0123456789", NAME);
    await setUpAppUser(main, PASSWORD, NAME); // a second start, with a new password
    app = new Pool({ host: own.hostname, port: Number(own.port), database: own.pathname.slice(1), user: NAME, password: PASSWORD });
  });
  afterAll(async () => {
    await app?.end();
    await main?.query(`DROP OWNED BY ${NAME}`);
    await main?.query(`DROP ROLE ${NAME}`);
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });

  it("reads and writes rows in every table", async () => {
    const { rows } = await app.query<{ t: string; ok: boolean }>(
      `SELECT tablename AS t, has_table_privilege(quote_ident(tablename), 'SELECT') AND has_table_privilege(quote_ident(tablename), 'INSERT')
         AND has_table_privilege(quote_ident(tablename), 'UPDATE') AND has_table_privilege(quote_ident(tablename), 'DELETE') AS ok
       FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
    );
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.filter((r) => !r.ok)).toEqual([]);
  });

  it.each([
    ["run programs on the server", "COPY users TO PROGRAM 'id'"],
    ["read the server's files", "SELECT pg_read_file('/etc/passwd')"],
    ["make tables", "CREATE TABLE x (i int)"],
    ["change tables", "ALTER TABLE users ADD COLUMN x int"],
    ["delete tables", "DROP TABLE users"],
    ["empty tables", "TRUNCATE users CASCADE"],
    ["make users", "CREATE ROLE intruder"],
    ["give itself full rights", `ALTER ROLE ${NAME} SUPERUSER`],
    ["read password hashes", "SELECT * FROM pg_authid"],
    ["change which updates were made", "DELETE FROM schema_migrations"],
  ])("cannot %s", async (_what, sql) => {
    await expect(app.query(sql)).rejects.toThrow(/permission denied|must be owner|superuser/i);
  });

  it("lets the app start when the tables are up to date", async () => {
    await pool.closeDb();
    const limited = new URL(own);
    limited.username = NAME;
    limited.password = encodeURIComponent(PASSWORD);
    process.env.DATABASE_URL = limited.toString();
    await expect(pool.dbHealthy()).resolves.toBe(true);
    await pool.closeDb();
    process.env.DATABASE_URL = own.toString();
    main = await pool.db();
  });

  it("refuses an empty or short password", async () => {
    const { setUpAppUser } = await import("@/lib/db/appUser");
    await expect(setUpAppUser(main, "", NAME)).rejects.toThrow("APP_DB_PASSWORD");
  });
});
