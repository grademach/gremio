import { createHash } from "node:crypto";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { errEnvelope, signXdr, type Envelope, type OrderView } from "@gremio/core";
import { demoOrders, orders, pendingTxs } from "../db/schema.js";
import type { Deps } from "../deps.js";
import { prepareAction, submitAction } from "./actions.js";

/**
 * The demo wallet (design doc, section 4): the treasury buys on a visitor's behalf, so judges can try
 * the marketplace with nothing to install. A random cookie token identifies the visitor; only its
 * sha256 is stored, and only that visitor may approve or dispute their orders.
 */
export const DEMO_COOKIE = "gremio_demo";

export const ownerHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export function isDemoOwner(deps: Deps, orderId: string, owner: string): boolean {
  const row = deps.db.select().from(demoOrders).where(eq(demoOrders.orderId, orderId)).get();
  return !!row && row.ownerHash === owner;
}

export function demoOrderIds(deps: Deps, owner: string): string[] {
  return deps.db
    .select({ id: demoOrders.orderId })
    .from(demoOrders)
    .where(eq(demoOrders.ownerHash, owner))
    .orderBy(desc(demoOrders.createdAt), desc(sql`rowid`)) // rowid: insertion order breaks same-ms ties
    .limit(50)
    .all()
    .map((r) => r.id);
}

/** prepare → sign with the treasury → submit, one treasury tx at a time so its sequence never collides. */
function treasuryAct(deps: Deps, orderId: string, action: "fund" | "approve_and_release" | "dispute", reason?: string): Promise<Envelope<OrderView>> {
  const kp = deps.keys.treasury;
  return deps.mutex.run(kp.publicKey(), async () => {
    const p = await prepareAction(deps, orderId, action, { signer: kp.publicKey(), ...(reason ? { reason } : {}) });
    if (!p.ok || !p.data) return p as unknown as Envelope<OrderView>;
    return submitAction(deps, orderId, action, signXdr(p.data.unsignedXdr, kp));
  });
}

/** Fund every demo order whose escrow is deployed. Run from the tick. */
export async function fundDemoOrders(deps: Deps): Promise<number> {
  const due = deps.db
    .select({ id: orders.id })
    .from(demoOrders)
    .innerJoin(orders, eq(orders.id, demoOrders.orderId))
    .where(eq(orders.state, "awaiting_funding"))
    .all();
  let n = 0;
  for (const { id } of due) {
    const inFlight = deps.db
      .select()
      .from(pendingTxs)
      .where(and(eq(pendingTxs.orderId, id), eq(pendingTxs.action, "fund"), isNotNull(pendingTxs.submittedHash)))
      .get();
    if (inFlight) continue;
    const r = await treasuryAct(deps, id, "fund");
    if (r.ok) n++;
    else console.warn(`[demo] fund ${id} failed: ${r.error?.reasonCode} ${r.error?.message}`);
  }
  return n;
}

export function demoAct(deps: Deps, orderId: string, action: "approve_and_release" | "dispute", reason?: string): Promise<Envelope<OrderView>> {
  if (action === "dispute" && !reason) return Promise.resolve(errEnvelope("INVALID_BODY", "dispute needs a `reason`"));
  return treasuryAct(deps, orderId, action, reason);
}
