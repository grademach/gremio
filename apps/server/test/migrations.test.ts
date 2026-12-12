import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import bundle from "../src/db/migrations.gen.js";

const DRIZZLE = fileURLToPath(new URL("../drizzle/", import.meta.url));

describe("durable migration bundle", () => {
  it("bundled migrations match the drizzle folder", () => {
    const journal = JSON.parse(readFileSync(`${DRIZZLE}meta/_journal.json`, "utf8"));
    expect(bundle.journal.entries).toEqual(journal.entries);
    expect(Object.keys(bundle.migrations)).toHaveLength(journal.entries.length);
    for (const e of journal.entries as { idx: number; tag: string }[]) {
      const key = `m${String(e.idx).padStart(4, "0")}`;
      expect(bundle.migrations[key]).toBe(readFileSync(`${DRIZZLE}${e.tag}.sql`, "utf8"));
    }
  });
});
