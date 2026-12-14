import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = new URL("../web/", import.meta.url).pathname;
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });

describe("web bundle", () => {
  it("imports @gremio/core for types only, so node:crypto and the Stellar SDK stay out of the browser", () => {
    for (const f of files(WEB)) {
      const src = readFileSync(f, "utf8");
      const valueImports = [...src.matchAll(/^import\s+(?!type\b)[^;]*from\s+"@gremio\/core"/gm)];
      expect(valueImports, f).toEqual([]);
    }
  });
});
