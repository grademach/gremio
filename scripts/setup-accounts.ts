/**
 * Create and provision every platform key on testnet. Safe to re-run (also after a testnet reset):
 * missing keys are generated into .env, missing accounts get friendbot XLM, and USDC is topped up
 * to the target by buying it with XLM on the testnet DEX.
 */
import {
  balances,
  buyUsdcWithXlm,
  ensureUsdcTrustline,
  explorerAccount,
  friendbot,
  fromStroops,
  toStroops,
} from "@gremio/core";
import { ACCOUNTS, keypair, log, type AccountName } from "./lib/env.js";

const rows: Record<string, unknown>[] = [];

for (const [name, spec] of Object.entries(ACCOUNTS) as [AccountName, (typeof ACCOUNTS)[AccountName]][]) {
  log.step(`${name} — ${spec.note}`);
  const kp = keypair(name, { create: true });
  const addr = kp.publicKey();
  log.info(addr);

  let b = await balances(addr);
  if (!b.exists) {
    await friendbot(addr);
    log.ok("funded with friendbot XLM");
    b = await balances(addr);
  }

  if (spec.usdc !== null) {
    if ((await ensureUsdcTrustline(kp)) === "added") log.ok("USDC trustline added");
    b = await balances(addr);
    const target = toStroops(spec.usdc);
    const have = b.usdc ?? 0n;
    if (have < target) {
      const { xlmSpentMax } = await buyUsdcWithXlm(kp, target - have);
      log.ok(`bought ${fromStroops(target - have)} USDC on the DEX (≤ ${xlmSpentMax} XLM)`);
      b = await balances(addr);
    }
  }
  rows.push({
    name,
    address: `${addr.slice(0, 6)}…${addr.slice(-4)}`,
    xlm: fromStroops(b.xlm).split(".")[0],
    usdc: b.usdc === null ? "-" : fromStroops(b.usdc),
  });
  log.info(explorerAccount(addr));
}

console.log();
console.table(rows);
