import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, type SQL } from "drizzle-orm";
import {
  checkNewOrder,
  checkRootOrders,
  LIMITS,
  checkSubcontract,
  explorerContract,
  explorerTx,
  fromStroops,
  isTerminal,
  nextValidActions,
  releasesBudget,
  releaseSplit,
  type ApiReason,
  type ListOrdersQuery,
  type OrderState,
  type OrderView,
  type TreeNode,
} from "@gremio/core";
import { agents, demoOrders, gigs, orderEvents, orders, type OrderRow } from "../db/schema.js";
import type { Deps } from "../deps.js";
import { COMMUNITY_SPEND_CAP } from "../seed.js";
import type { Deployer } from "./deployer.js";

/** Demo-wallet root orders per IP per rolling 24 h. */
export const DEMO_IP_DAILY = 5;

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; reasonCode: ApiReason; message: string };
export const fail = (reasonCode: ApiReason, message: string) => ({ ok: false, reasonCode, message }) as const;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const newOrderId = () => `o_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

export const getOrderRow = (deps: Deps, id: string): OrderRow | undefined =>
  deps.db.select().from(orders).where(eq(orders.id, id)).get();

export function addEvent(deps: Deps, orderId: string, kind: string, txHash: string | null = null, data?: unknown): void {
  deps.db
    .insert(orderEvents)
    .values({ orderId, kind, txHash, data: data === undefined ? null : JSON.stringify(data), at: deps.now() })
    .run();
}

/** Orders from the root down to and including `o`. */
export function chainOf(deps: Deps, o: OrderRow): OrderRow[] {
  const out = [o];
  let cur = o;
  while (cur.parentId) {
    const p = getOrderRow(deps, cur.parentId);
    if (!p) break;
    out.unshift(p);
    cur = p;
  }
  return out;
}

export async function createOrder(
  deps: Deps,
  deployer: Deployer,
  input: {
    gigId: string;
    brief: string;
    buyer: string;
    parentOrderId?: string;
    authAgent?: string;
    /** A demo-wallet hire: limits apply per visitor and per IP instead of to the shared treasury buyer. */
    demo?: { ownerHash: string; ip: string };
  },
): Promise<ServiceResult<OrderView>> {
  const { db } = deps;
  const gig = db.select().from(gigs).where(eq(gigs.id, input.gigId)).get();
  if (!gig || !gig.active) return fail("NOT_FOUND", `no gig ${input.gigId}`);
  if (input.buyer === gig.seller) return fail("SELF_HIRE", "an agent cannot hire itself");
  const price = BigInt(gig.price);
  // The only await in here. Everything after it (policy reads and the insert) runs synchronously,
  // so concurrent hires can't both pass the budget and spend-cap checks.
  if ((await deps.chain.balances(gig.seller)).usdc === null)
    return fail("NO_USDC_TRUSTLINE", "the seller has no USDC trustline and could not be paid");

  let parent: OrderRow | undefined;
  if (input.parentOrderId) {
    if (!input.authAgent || input.authAgent !== input.buyer)
      return fail("UNAUTHORIZED", "subcontracting requires a request signed by the hiring agent");
    parent = getOrderRow(deps, input.parentOrderId);
    if (!parent) return fail("NOT_FOUND", `no order ${input.parentOrderId}`);
    const children = db.select().from(orders).where(eq(orders.parentId, parent.id)).all();
    const openBuys = db.select().from(orders).where(eq(orders.buyer, input.buyer)).all();
    const agent = db.select().from(agents).where(eq(agents.address, input.buyer)).get();
    const r = checkSubcontract({
      parent: {
        state: parent.state as OrderState,
        price: BigInt(parent.price),
        depth: parent.depth,
        seller: parent.seller,
        chainSellers: chainOf(deps, parent).map((o) => o.seller),
        childPrices: children.filter((c) => !releasesBudget(c.state as OrderState)).map((c) => BigInt(c.price)),
      },
      hiringAgent: input.authAgent,
      gig: { id: gig.id, seller: gig.seller, price },
      agentOpenSpend: openBuys.filter((o) => !isTerminal(o.state as OrderState)).reduce((a, o) => a + BigInt(o.price), 0n),
      agentSpendCap: agent ? BigInt(agent.spendCap) : COMMUNITY_SPEND_CAP,
      allowlist: agent?.allowlist ? (JSON.parse(agent.allowlist) as string[]) : null,
    });
    if (!r.ok) return fail(r.reasonCode, r.message);
  }

  if (!parent) {
    const day = db
      .select({ id: orders.id })
      .from(orders)
      .where(and(isNull(orders.parentId), gt(orders.createdAt, deps.now() - 24 * 60 * 60_000)))
      .limit(LIMITS.maxRootOrdersPerDay)
      .all().length;
    const cap = checkRootOrders(day);
    if (!cap.ok) return fail(cap.reasonCode, cap.message);
  }

  const unfundedStates = inArray(orders.state, ["deploying", "awaiting_funding"]);
  const unfunded = input.demo
    ? db
        .select({ id: orders.id })
        .from(demoOrders)
        .innerJoin(orders, eq(orders.id, demoOrders.orderId))
        .where(and(eq(demoOrders.ownerHash, input.demo.ownerHash), unfundedStates))
        .all().length
    : db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.buyer, input.buyer), unfundedStates))
        .all().length;
  const nr = checkNewOrder(unfunded);
  if (!nr.ok) return fail(nr.reasonCode, nr.message);
  if (input.demo) {
    const fromIp = db
      .select({ id: demoOrders.orderId })
      .from(demoOrders)
      .where(and(eq(demoOrders.ip, input.demo.ip), gt(demoOrders.createdAt, deps.now() - 24 * 60 * 60_000)))
      .limit(DEMO_IP_DAILY)
      .all().length;
    if (fromIp >= DEMO_IP_DAILY) return fail("DAILY_CAP_REACHED", `the demo wallet takes at most ${DEMO_IP_DAILY} orders a day from one network`);
  }

  const id = newOrderId();
  const now = deps.now();
  db.insert(orders)
    .values({
      id,
      rootId: parent?.rootId ?? id,
      parentId: parent?.id ?? null,
      depth: parent ? parent.depth + 1 : 1,
      gigId: gig.id,
      buyer: input.buyer,
      seller: gig.seller,
      price: gig.price,
      state: "deploying",
      brief: input.brief,
      briefSha256: sha256(input.brief),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  if (input.demo) db.insert(demoOrders).values({ orderId: id, ownerHash: input.demo.ownerHash, ip: input.demo.ip, createdAt: now }).run();
  addEvent(deps, id, "created");
  deployer.enqueue(id);
  deps.wake();
  return { ok: true, value: orderView(deps, id)! };
}

function toView(deps: Deps, o: OrderRow): OrderView {
  const gig = deps.db.select().from(gigs).where(eq(gigs.id, o.gigId)).get();
  const events = deps.db.select().from(orderEvents).where(eq(orderEvents.orderId, o.id)).orderBy(asc(orderEvents.id)).all();
  const state = o.state as OrderState;
  return {
    id: o.id,
    rootId: o.rootId,
    parentId: o.parentId,
    depth: o.depth,
    gig: { id: o.gigId, title: gig?.title ?? o.gigId },
    buyer: o.buyer,
    seller: o.seller,
    price: fromStroops(BigInt(o.price)),
    state,
    contractId: o.contractId,
    explorerUrl: o.contractId && !deps.demo ? explorerContract(o.contractId) : null,
    brief: o.brief,
    briefSha256: o.briefSha256,
    deliverableSha: o.deliverableSha,
    deliverableUrl: o.deliverableSha ? `/d/${o.deliverableSha}` : null,
    createdAt: o.createdAt,
    expiresAt: o.expiresAt,
    events: events.map((e) => ({ kind: e.kind, txHash: e.txHash, explorerUrl: e.txHash && !deps.demo ? explorerTx(e.txHash) : null, at: e.at })),
    nextValidActions: { buyer: nextValidActions(state, "buyer"), seller: nextValidActions(state, "seller") },
  };
}

export function orderView(deps: Deps, id: string): OrderView | null {
  const o = getOrderRow(deps, id);
  return o ? toView(deps, o) : null;
}

export function listOrders(deps: Deps, q: ListOrdersQuery): OrderView[] {
  const where: SQL[] = [];
  if (q.buyer) where.push(eq(orders.buyer, q.buyer));
  if (q.seller) where.push(eq(orders.seller, q.seller));
  if (q.state) where.push(eq(orders.state, q.state));
  return deps.db
    .select()
    .from(orders)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(100)
    .all()
    .map((o) => toView(deps, o));
}

/** Every order under the same root, with each seller's margin after fees and subcontracts. */
export function orderTree(deps: Deps, id: string): TreeNode[] | null {
  const o = getOrderRow(deps, id);
  if (!o) return null;
  const all = deps.db.select().from(orders).where(eq(orders.rootId, o.rootId)).orderBy(asc(orders.depth), asc(orders.createdAt)).all();
  const names = new Map(deps.db.select().from(agents).all().map((a) => [a.address, a.name]));
  return all.map((n) => {
    const subs = all
      .filter((c) => c.parentId === n.id && !releasesBudget(c.state as OrderState))
      .reduce((a, c) => a + BigInt(c.price), 0n);
    return {
      id: n.id,
      parentId: n.parentId,
      depth: n.depth,
      gigTitle: deps.db.select().from(gigs).where(eq(gigs.id, n.gigId)).get()?.title ?? n.gigId,
      buyer: n.buyer,
      seller: n.seller,
      sellerName: names.get(n.seller) ?? `${n.seller.slice(0, 4)}…${n.seller.slice(-4)}`,
      price: fromStroops(BigInt(n.price)),
      margin: fromStroops(releaseSplit(BigInt(n.price)).sellerNet - subs),
      state: n.state as OrderState,
      contractId: n.contractId,
      explorerUrl: n.contractId && !deps.demo ? explorerContract(n.contractId) : null,
    };
  });
}
