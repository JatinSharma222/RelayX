/**
 * Applies pending migrations from `drizzle/`, then exits. Used by the
 * production containers, which don't ship drizzle-kit; it shares drizzle-kit's
 * bookkeeping table, so both can be used on the same database.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not configured");

const here = path.dirname(fileURLToPath(import.meta.url));
const client = postgres(url, { max: 1, onnotice: () => {} });

try {
  await migrate(drizzle(client), { migrationsFolder: path.resolve(here, "../drizzle") });
  console.log("Database is up to date.");
} finally {
  await client.end();
}
