import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { toStroops, type Balances, type Stroops } from "@gremio/core";
import { checkSpend, readPolicy } from "../src/policy.js";
import { loadOrCreateKey, setupWallet, type ChainOps } from "../src/wallet.js";

const home = () => mkdtempSync(join(tmpdir(), "gremio-mcp-"));

/** A pretend testnet account: records every setup step it is asked to do. */
function fakeChain(start: Balances) {
  let b = { ...start };
  const calls: string[] = [];
  const ops: ChainOps = {
    balances: async () => ({ ...b }),
    friendbot: async () => {
      calls.push("friendbot");
      b = { exists: true, xlm: toStroops("10000"), usdc: null };
    },
    ensureUsdcTrustline: async (_kp: Keypair) => {
      if (b.usdc !== null) return "exists";
      calls.push("trustline");
      b = { ...b, usdc: 0n };
      return "added";
    },
    buyUsdc: async (_kp: Keypair, amount: Stroops) => {
      calls.push(`buy ${amount}`);
      b = { ...b, usdc: (b.usdc ?? 0n) + amount };
    },
  };
  return { ops, calls };
}

describe("key file", () => {
  it("is created owner-only and reused", () => {
    const h = home();
    const a = loadOrCreateKey(h);
    expect(statSync(join(h, "key")).mode & 0o777).toBe(0o600);
    expect(loadOrCreateKey(h).publicKey()).toBe(a.publicKey());
  });
});

describe("wallet setup", () => {
  const kp = loadOrCreateKey(home());

  it("funds, trusts and buys USDC on a fresh account", async () => {
    const c = fakeChain({ exists: false, xlm: 0n, usdc: null });
    const r = await setupWallet(kp, c.ops);
    expect(c.calls).toEqual(["friendbot", "trustline", `buy ${toStroops("20")}`]);
    expect(r.balances.usdc).toBe(toStroops("20"));
    expect(r.steps).toHaveLength(3);
  });

  it("does nothing for an account that is already set up", async () => {
    const c = fakeChain({ exists: true, xlm: toStroops("100"), usdc: toStroops("25") });
    const r = await setupWallet(kp, c.ops);
    expect(c.calls).toEqual([]);
    expect(r.steps).toEqual([]);
  });

  it("tops up to the target", async () => {
    const c = fakeChain({ exists: true, xlm: toStroops("100"), usdc: toStroops("5") });
    await setupWallet(kp, c.ops);
    expect(c.calls).toEqual([`buy ${toStroops("15")}`]);
  });
});

describe("policy", () => {
  it("writes and returns the defaults on first read", () => {
    const h = home();
    expect(readPolicy(h)).toEqual({ perHireMax: "10", dailyMax: "25", mode: "confirm" });
    expect(statSync(join(h, "policy.json")).isFile()).toBe(true);
  });

  it("names the file when it is invalid", () => {
    const h = home();
    writeFileSync(join(h, "policy.json"), JSON.stringify({ perHireMax: "ten", mode: "yolo" }));
    expect(() => readPolicy(h)).toThrow(join(h, "policy.json"));
  });

  it("checks one hire and the rolling day", () => {
    const p = { perHireMax: "10", dailyMax: "25", mode: "confirm" as const };
    const over = checkSpend(p, toStroops("12"), 0n);
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.message).toMatch(/12.*10/);
    expect(checkSpend(p, toStroops("6"), toStroops("20")).ok).toBe(false);
    expect(checkSpend(p, toStroops("6"), toStroops("19")).ok).toBe(true);
  });
});
