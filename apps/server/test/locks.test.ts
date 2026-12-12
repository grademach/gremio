import { describe, expect, it } from "vitest";
import { KeyedMutex } from "../src/services/locks.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("KeyedMutex", () => {
  it("serializes the same key", async () => {
    const m = new KeyedMutex();
    const log: string[] = [];
    await Promise.all([
      m.run("a", async () => { log.push("1 start"); await tick(); log.push("1 end"); }),
      m.run("a", async () => { log.push("2 start"); log.push("2 end"); }),
    ]);
    expect(log).toEqual(["1 start", "1 end", "2 start", "2 end"]);
  });

  it("runs different keys concurrently", async () => {
    const m = new KeyedMutex();
    const log: string[] = [];
    await Promise.all([
      m.run("a", async () => { log.push("a start"); await tick(); log.push("a end"); }),
      m.run("b", async () => { log.push("b start"); log.push("b end"); }),
    ]);
    expect(log).toEqual(["a start", "b start", "b end", "a end"]);
  });

  it("releases after a throw", async () => {
    const m = new KeyedMutex();
    await expect(m.run("a", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(m.run("a", async () => 7)).resolves.toBe(7);
  });
});
