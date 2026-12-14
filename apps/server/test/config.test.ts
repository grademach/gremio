import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { houseAddresses } from "../src/seed.js";

const KEYS = ["PLATFORM", "ADMIN", "ARBITER", "TREASURY", "MARKET_BRIEF", "RESEARCHER", "TRANSLATOR", "FACT_CHECKER"];

function env(): Record<string, string> {
  const e: Record<string, string> = { TW_API_KEY: "tw-key" };
  for (const k of KEYS) e[`GREMIO_${k}_SECRET`] = Keypair.random().secret();
  return e;
}

describe("config", () => {
  it("config: loads keys from an env object and names a missing one", () => {
    const e = env();
    const c = loadConfig(e);
    expect(c.twApiKey).toBe("tw-key");
    expect(c.keys.platform.secret()).toBe(e.GREMIO_PLATFORM_SECRET);
    expect(c.house.translator.secret()).toBe(e.GREMIO_TRANSLATOR_SECRET);
    expect(houseAddresses(c.house).marketBrief).toBe(Keypair.fromSecret(e.GREMIO_MARKET_BRIEF_SECRET!).publicKey());
    expect(c.openRouterApiKey).toBeUndefined();
    expect(c).not.toHaveProperty("port");
    expect(c).not.toHaveProperty("dbPath");
    expect(loadConfig({ ...e, OPENROUTER_API_KEY: "or-key" }).openRouterApiKey).toBe("or-key");
    const { GREMIO_PLATFORM_SECRET: _, ...missing } = e;
    expect(() => loadConfig(missing)).toThrow(/GREMIO_PLATFORM_SECRET/);
  });
});
