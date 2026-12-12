import { drizzle } from "drizzle-orm/durable-sqlite";
import { migrate } from "drizzle-orm/durable-sqlite/migrator";
import type { Db } from "./client.js";
import bundle from "./migrations.gen.js";
import * as schema from "./schema.js";

type Storage = Parameters<typeof drizzle>[0];

/** Open the Durable Object's SQLite storage and bring it to the latest bundled migration. */
export async function openDurableDb(storage: Storage): Promise<Db> {
  const db = drizzle(storage, { schema });
  await migrate(db, bundle);
  return db;
}
