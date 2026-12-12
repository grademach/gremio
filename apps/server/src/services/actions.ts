import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  canAct,
  checkDeliverable,
  checkFunds,
  errEnvelope,
  nextState,
  nextValidActions,
  okEnvelope,
  parseTx,
  requiredRoles,
  toApiNumber,
  txHashHex,
  TwError,
  type Envelope,
  type OrderState,
  type OrderView,
  type PrepareBody,
  type PreparedTx,
  type Role,
  type UnsignedTx,
  type UserAction,
} from "@gremio/core";
import { deliverables, orders, pendingTxs, type OrderRow } from "../db/schema.js";
import type { Deps } from "../deps.js";
import type { KeyedMutex } from "./locks.js";
import { addEvent, getOrderRow, orderView } from "./orders.js";
import { checkSubmission, txExpiry } from "./relay.js";

export const CONFIRM_TIMEOUT_MS = 30_000;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

const getPending = (deps: Deps, orderId: string, action: UserAction) =>
  deps.db.select().from(pendingTxs).where(and(eq(pendingTxs.orderId, orderId), eq(pendingTxs.action, action))).get();
const deletePending = (deps: Deps, orderId: string, action: UserAction) =>
  deps.db.delete(pendingTxs).where(and(eq(pendingTxs.orderId, orderId), eq(pendingTxs.action, action))).run();

function roleOf(o: OrderRow, signer: string): Role | null {
  if (signer === o.buyer) return "buyer";
  if (signer === o.seller) return "seller";
  return null;
}

/** Build the unsigned tx for one action and remember its hash, so only that exact tx can be relayed. */
export async function prepareAction(deps: Deps, orderId: string, action: UserAction, body: PrepareBody): Promise<Envelope<PreparedTx>> {
  const o = getOrderRow(deps, orderId);
  if (!o) return errEnvelope("NOT_FOUND", `no order ${orderId}`);
  if (action === "resolve") return errEnvelope("INVALID_BODY", "resolve is done by the arbiter, not through this endpoint");
  const state = o.state as OrderState;
  const role = roleOf(o, body.signer);
  if (!role || !requiredRoles(action).includes(role))
    return errEnvelope("WRONG_SIGNER", `${action} must be signed by the order's ${requiredRoles(action).join(" or ")}`);
  const next = nextValidActions(state, role);
  if (!canAct(state, action, role))
    return errEnvelope("STATE_CHANGED", `order is ${state}; ${action} is not allowed`, { nextValidActions: next });

  const now = deps.now();
  const existing = getPending(deps, orderId, action);
  if (existing && existing.signer === body.signer && existing.expiresAt > now && !existing.submittedHash)
    return prepared(existing, role, next);

  const contractId = o.contractId!;
  let meta: Record<string, unknown> = {};
  let build: () => Promise<UnsignedTx>;
  switch (action) {
    case "fund": {
      const f = checkFunds((await deps.chain.balances(body.signer)).usdc, BigInt(o.price));
      if (!f.ok) return errEnvelope(f.reasonCode, f.message);
      build = () => deps.tw.fund({ contractId, signer: body.signer, amount: toApiNumber(BigInt(o.price)) });
      break;
    }
    case "deliver": {
      if (!body.content) return errEnvelope("INVALID_BODY", "deliver needs the deliverable text in `content`");
      const bytes = Buffer.byteLength(body.content, "utf8");
      const d = checkDeliverable(bytes);
      if (!d.ok) return errEnvelope(d.reasonCode, d.message);
      const sha = sha256(body.content);
      deps.db.insert(deliverables).values({ sha256: sha, content: body.content, bytes, createdAt: now }).onConflictDoNothing().run();
      meta = { deliverableSha: sha };
      const newEvidence = JSON.stringify({ sha256: sha, url: `/d/${sha}` });
      build = () =>
        deps.tw.changeMilestoneStatus({ contractId, serviceProvider: body.signer, updates: [{ index: 0, newStatus: "completed", newEvidence }] });
      break;
    }
    case "approve_and_release":
      build = () => deps.tw.approveAndRelease({ contractId, signer: body.signer, milestoneIndexes: [0] });
      break;
    case "dispute": {
      const reason = body.reason;
      if (!reason) return errEnvelope("INVALID_BODY", "dispute needs a `reason`");
      build = () => deps.tw.dispute({ contractId, signer: body.signer, reason });
      break;
    }
  }

  let u: UnsignedTx;
  try {
    u = await build();
  } catch (e) {
    if (e instanceof TwError) return errEnvelope("TW_ERROR", e.message, { retrySafe: true });
    throw e;
  }
  if (parseTx(u.unsignedXdr).source !== body.signer)
    return errEnvelope("TW_ERROR", "Trustless Work built the transaction for a different source account", { retrySafe: true });
  const row = {
    orderId,
    action,
    signer: body.signer,
    unsignedXdr: u.unsignedXdr,
    hash: txHashHex(u.unsignedXdr),
    expiresAt: txExpiry(u.unsignedXdr, now),
    meta: JSON.stringify(meta),
    submittedHash: null,
    createdAt: now,
  };
  deps.db.insert(pendingTxs).values(row).onConflictDoUpdate({ target: [pendingTxs.orderId, pendingTxs.action], set: row }).run();
  addEvent(deps, orderId, `prepared:${action}`, null);
  return prepared(row, role, next);
}

function prepared(p: { unsignedXdr: string; hash: string; signer: string; expiresAt: number }, role: Role, next: UserAction[]) {
  return okEnvelope<PreparedTx>({
    transactionState: "unsigned",
    requiredRole: role,
    signingMode: "external",
    retrySafe: true,
    nextValidActions: next,
    data: { unsignedXdr: p.unsignedXdr, hash: p.hash, signer: p.signer, expiresAt: p.expiresAt },
  });
}

/** Move the order forward once RPC has confirmed the action's tx. */
export function applyConfirmed(deps: Deps, orderId: string, action: UserAction, hash: string): void {
  const o = getOrderRow(deps, orderId);
  const p = getPending(deps, orderId, action);
  if (!o) return;
  const meta = p?.meta ? (JSON.parse(p.meta) as { deliverableSha?: string }) : {};
  deps.db.transaction((tx) => {
    tx.update(orders)
      .set({
        state: nextState(o.state as OrderState, action),
        ...(action === "deliver" && meta.deliverableSha ? { deliverableSha: meta.deliverableSha } : {}),
        updatedAt: deps.now(),
      })
      .where(eq(orders.id, orderId))
      .run();
    tx.delete(pendingTxs).where(and(eq(pendingTxs.orderId, orderId), eq(pendingTxs.action, action))).run();
  });
  addEvent(deps, orderId, action, hash);
}

const BAD_SEQ_RE = /tx_bad_seq/i;

/** Relay a signed tx after the relay checks, then let Soroban RPC decide whether it landed. */
export function submitAction(deps: Deps, mutex: KeyedMutex, orderId: string, action: UserAction, signedXdr: string): Promise<Envelope<OrderView>> {
  return mutex.run(`order:${orderId}`, async () => {
    const o = getOrderRow(deps, orderId);
    if (!o) return errEnvelope("NOT_FOUND", `no order ${orderId}`);
    const p = getPending(deps, orderId, action);
    if (!p || p.submittedHash)
      return errEnvelope<OrderView>("NO_PENDING_TX", p ? "this transaction was already submitted" : `no prepared ${action} transaction for this order`, {
        data: orderView(deps, orderId),
      });
    const check = checkSubmission({ signedXdr, pending: p, state: o.state as OrderState, action, now: deps.now() });
    if (!check.ok) {
      if (check.reasonCode === "TX_EXPIRED") deletePending(deps, orderId, action);
      return errEnvelope(check.reasonCode, check.message, { retrySafe: check.reasonCode === "TX_EXPIRED" });
    }

    deps.db.update(pendingTxs).set({ submittedHash: p.hash }).where(and(eq(pendingTxs.orderId, orderId), eq(pendingTxs.action, action))).run();
    try {
      await deps.tw.send(signedXdr);
    } catch (e) {
      if (e instanceof TwError && (BAD_SEQ_RE.test(e.code) || BAD_SEQ_RE.test(e.detail))) {
        deletePending(deps, orderId, action);
        return errEnvelope("BAD_SEQ", "the signer's sequence number moved; prepare the transaction again", { retrySafe: true });
      }
      // TW may fail or time out after the tx actually landed: RPC is the truth.
      console.warn(`[relay] send failed for ${orderId}/${action}, checking RPC: ${(e as Error).message}`);
    }

    const out = await deps.chain.waitForTx(p.hash, CONFIRM_TIMEOUT_MS);
    if (out.status === "SUCCESS") {
      applyConfirmed(deps, orderId, action, p.hash);
      const v = orderView(deps, orderId)!;
      return okEnvelope({ transactionState: "confirmed", retrySafe: false, data: v, nextValidActions: [] });
    }
    if (out.status === "FAILED") {
      deletePending(deps, orderId, action);
      addEvent(deps, orderId, "tx_failed", p.hash, { action });
      return errEnvelope("TX_FAILED", `the ${action} transaction failed on-chain`, { retrySafe: true });
    }
    return okEnvelope({ transactionState: "lagging", retrySafe: false, data: orderView(deps, orderId)! });
  });
}
