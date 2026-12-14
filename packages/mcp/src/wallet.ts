import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import {
  balances,
  buyUsdcWithXlm,
  ensureUsdcTrustline,
  friendbot,
  fromStroops,
  toStroops,
  type Balances,
  type Stroops,
} from "@gremio/core";

/** The MCP's own testnet key: created on first run, owner-only, never sent anywhere. */
export function loadOrCreateKey(home: string): Keypair {
  const path = join(home, "key");
  if (existsSync(path)) return Keypair.fromSecret(readFileSync(path, "utf8").trim());
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const kp = Keypair.random();
  writeFileSync(path, `${kp.secret()}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return kp;
}

/** The chain calls wallet setup makes; tests pass a fake. */
export interface ChainOps {
  balances(address: string): Promise<Balances>;
  friendbot(address: string): Promise<unknown>;
  ensureUsdcTrustline(kp: Keypair): Promise<"added" | "exists">;
  buyUsdc(kp: Keypair, amount: Stroops): Promise<unknown>;
}

export const realChainOps: ChainOps = { balances, friendbot, ensureUsdcTrustline, buyUsdc: buyUsdcWithXlm };

export const USDC_TARGET = toStroops("20");

/**
 * Make the key a working testnet buyer: friendbot XLM, a USDC trustline, then USDC bought with
 * that XLM on the testnet DEX (no treasury drip, so nothing here can drain the platform).
 * Every step is skipped when it is already done.
 */
export async function setupWallet(kp: Keypair, ops: ChainOps, target: Stroops = USDC_TARGET): Promise<{ steps: string[]; balances: Balances }> {
  const steps: string[] = [];
  const address = kp.publicKey();
  let b = await ops.balances(address);
  if (!b.exists) {
    await ops.friendbot(address);
    steps.push("funded the account with friendbot XLM");
    b = await ops.balances(address);
  }
  if (b.usdc === null) {
    await ops.ensureUsdcTrustline(kp);
    steps.push("added a USDC trustline");
    b = await ops.balances(address);
  }
  const have = b.usdc ?? 0n;
  if (have < target) {
    await ops.buyUsdc(kp, target - have);
    steps.push(`bought ${fromStroops(target - have)} test USDC with XLM on the testnet DEX`);
    b = await ops.balances(address);
  }
  return { steps, balances: b };
}
