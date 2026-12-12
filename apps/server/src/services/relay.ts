import { canAct, hasValidSignature, parseTx, txHashHex, type OrderState, type UserAction } from "@gremio/core";

/** How long a prepared transaction stays valid on our side, whatever its own time bounds say. */
export const PENDING_TTL_MS = 10 * 60_000;

/** When a prepared tx stops being submittable: its own maxTime, capped at preparedAt + PENDING_TTL_MS. */
export function txExpiry(unsignedXdr: string, preparedAt: number): number {
  const cap = preparedAt + PENDING_TTL_MS;
  const maxTime = Number(parseTx(unsignedXdr).timeBounds?.maxTime ?? 0);
  return maxTime > 0 ? Math.min(maxTime * 1000, cap) : cap;
}

export type SubmissionCheck =
  | { ok: true }
  | { ok: false; reasonCode: "INVALID_BODY" | "HASH_MISMATCH" | "BAD_SIGNATURE" | "TX_EXPIRED" | "STATE_CHANGED"; message: string };

/**
 * Relay a signed tx only if it is exactly the one we issued, signed by the expected role's address,
 * not expired, and the order still allows the action (design doc, section 2).
 */
export function checkSubmission(i: {
  signedXdr: string;
  pending: { hash: string; signer: string; expiresAt: number };
  state: OrderState;
  action: UserAction;
  now: number;
}): SubmissionCheck {
  let hash: string;
  try {
    hash = txHashHex(i.signedXdr);
  } catch {
    return { ok: false, reasonCode: "INVALID_BODY", message: "signedXdr is not a transaction envelope" };
  }
  if (hash !== i.pending.hash)
    return { ok: false, reasonCode: "HASH_MISMATCH", message: "this is not the transaction that was prepared for this order" };
  if (!hasValidSignature(i.signedXdr, i.pending.signer))
    return { ok: false, reasonCode: "BAD_SIGNATURE", message: `transaction is not signed by ${i.pending.signer}` };
  if (i.now >= i.pending.expiresAt)
    return { ok: false, reasonCode: "TX_EXPIRED", message: "prepared transaction expired; prepare it again" };
  if (!canAct(i.state, i.action))
    return { ok: false, reasonCode: "STATE_CHANGED", message: `order is ${i.state}; ${i.action} is no longer allowed` };
  return { ok: true };
}

/** The tx's own maxTime in ms, or null when it has no upper time bound. After it, the tx can never land. */
export function txMaxTimeMs(xdrB64: string): number | null {
  const maxTime = Number(parseTx(xdrB64).timeBounds?.maxTime ?? 0);
  return maxTime > 0 ? maxTime * 1000 : null;
}
