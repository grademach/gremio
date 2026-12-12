import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "./schema.js";

/** The database every service uses: better-sqlite3 in Node tests, Durable Object SQLite in the Worker. */
export type Db = BaseSQLiteDatabase<"sync", unknown, typeof schema>;
