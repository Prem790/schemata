// Runs once at every start in production, before the app and the worker (docker-compose.prod.yml, "migrate"). With the
// main database user it updates the tables, then sets up the limited user that the app and the worker log in with.
import { setUpAppUser } from "@/lib/db/appUser";
import { closeDb, db } from "@/lib/db/pool";

async function main() {
  const pool = await db();
  await setUpAppUser(pool, process.env.APP_DB_PASSWORD ?? "");
  await closeDb();
  console.log("Database ready.");
}

main().catch((err) => {
  console.error(`Database setup failed: ${(err as Error).message}`);
  process.exit(1);
});
