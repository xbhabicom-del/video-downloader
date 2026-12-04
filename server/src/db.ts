import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as schema from "./schema";
import { DATA_DIR } from "./config";

mkdirSync(DATA_DIR, { recursive: true });
const sqlite = new Database(join(DATA_DIR, "app.db"));
// One writer at a time: lookups + downloads run concurrently.
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA busy_timeout = 5000;");
export const db = drizzle(sqlite, { schema });
migrate(db, { migrationsFolder: join(import.meta.dir, "..", "..", "drizzle") });
export type DB = typeof db;
