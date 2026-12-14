import { and, asc, eq, gt, isNotNull, lte } from "drizzle-orm";
import { systemTransition, type OrderState, type UserAction } from "@gremio/core";
import { orders, pendingTxs } from "../db/schema.js";
import type { Deps } from "../deps.js";
import { applyConfirmed } from "./actions.js";
import type { Deployer } from "./deployer.js";
import { fundDemoOrders } from "./demo.js";
import { addEvent } from "./orders.js";
import { txMaxTimeMs } from "./relay.js";

/**
 * Unfunded orders expire after 30 minutes. An order whose fund tx was submitted and is still
 * confirming is left alone: the money may already be in the escrow.
 */
export function expireUnfunded(deps: Deps): number {
  const now = deps.now();
  const due = deps.db
    .select()
    .from(orders)
    .where(and(eq(orders.state, "awaiting_funding"), lte(orders.expiresAt, now)))
    .all();
  let n = 0;
  for (const o of due) {
    const inFlight = deps.db
      .select()
      .from(pendingTxs)
      .where(and(eq(pendingTxs.orderId, o.id), isNotNull(pendingTxs.submittedHash)))
      .get();
    if (inFlight) continue;
    deps.db.transaction((tx) => {
      tx.update(orders)
        .set({ state: systemTransition(o.state as OrderState, "expire"), updatedAt: now })
        .where(eq(orders.id, o.id))
        .run();
      tx.delete(pendingTxs).where(eq(pendingTxs.orderId, o.id)).run();
    });
    addEvent(deps, o.id, "expired");
    n++;
  }
  return n;
}

/** How long after a tx's maxTime we keep asking RPC before giving up on it. */
export const DROP_MARGIN_MS = 60_000;

/**
 * Settle submits whose confirmation outlived the request (transactionState "lagging"). Each row is
 * handled under its order's lock, re-read inside it, so a live submit and this job never both apply.
 * A tx still NOT_FOUND well after its own maxTime can never land, so it is dropped.
 */
export async function confirmLagging(deps: Deps): Promise<number> {
  const rows = deps.db.select().from(pendingTxs).where(isNotNull(pendingTxs.submittedHash)).all();
  let n = 0;
  for (const r of rows) {
    const settled = await deps.mutex.run(`order:${r.orderId}`, async () => {
      const p = deps.db
        .select()
        .from(pendingTxs)
        .where(and(eq(pendingTxs.orderId, r.orderId), eq(pendingTxs.action, r.action)))
        .get();
      if (!p?.submittedHash || p.submittedHash !== r.submittedHash) return false;
      const hash = p.submittedHash;
      const out = await deps.chain.waitForTx(hash, 1);
      if (out.status === "SUCCESS") return applyConfirmed(deps, p.orderId, p.action as UserAction, hash);
      const maxTime = txMaxTimeMs(p.unsignedXdr);
      const dead = out.status === "FAILED" || (maxTime !== null && deps.now() > maxTime + DROP_MARGIN_MS);
      if (!dead) return false;
      deps.db
        .delete(pendingTxs)
        .where(and(eq(pendingTxs.orderId, p.orderId), eq(pendingTxs.action, p.action)))
        .run();
      addEvent(deps, p.orderId, out.status === "FAILED" ? "tx_failed" : "tx_dropped", hash, { action: p.action });
      return true;
    });
    if (settled) n++;
  }
  return n;
}

/** How often the alarm comes back while anything is pending. */
export const TICK_INTERVAL_MS = 15_000;
/** While house agents have work (waiting on a subcontract, a retry), poll this often. */
export const AGENT_POLL_MS = 5_000;

async function step(name: string, fn: () => unknown): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[tick] ${name}:`, e);
  }
}

/**
 * One pass of background work, run from the Durable Object's alarm: finish deploys (including ones a
 * previous instance started), expire unfunded orders, settle lagging submits, then let the house agents work. A failing step is
 * logged and the rest still run. Returns when to run again, or null when nothing is pending.
 */
export async function tick(
  deps: Deps,
  deployer: Deployer,
  runner?: { run(): Promise<{ busy: boolean }> } | null,
): Promise<{ next: number | null }> {
  await step("deploys", () => {
    deployer.resume();
    return deployer.idle();
  });
  await step("demo funding", () => fundDemoOrders(deps));
  await step("expiry", () => expireUnfunded(deps));
  await step("lagging", () => confirmLagging(deps));
  let agentsBusy = false;
  if (runner) await step("agents", async () => void (agentsBusy = (await runner.run()).busy));

  const now = deps.now();
  const agentPoll = agentsBusy ? now + AGENT_POLL_MS : Infinity;
  const deploying = deps.db.select({ id: orders.id }).from(orders).where(eq(orders.state, "deploying")).get();
  const lagging = deps.db.select({ id: pendingTxs.orderId }).from(pendingTxs).where(isNotNull(pendingTxs.submittedHash)).get();
  const unfunded = and(eq(orders.state, "awaiting_funding"), isNotNull(orders.expiresAt));
  const awaiting = deps.db.select({ id: orders.id }).from(orders).where(unfunded).get();
  if (!deploying && !lagging && !awaiting) return { next: agentsBusy ? agentPoll : null };
  // Only future expiries set the time: one already past (its fund tx is still confirming, or the
  // expiry step failed) would otherwise re-fire the alarm at once, in a loop.
  const soonest = deps.db
    .select({ expiresAt: orders.expiresAt })
    .from(orders)
    .where(and(unfunded, gt(orders.expiresAt, now)))
    .orderBy(asc(orders.expiresAt))
    .limit(1)
    .get();
  return { next: Math.min(now + TICK_INTERVAL_MS, soonest?.expiresAt ?? Infinity, agentPoll) };
}
