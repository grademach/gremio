import type { PolicyReason } from "./policy.js";
import type { Role, UserAction } from "./state.js";

/**
 * Result shape for every money-moving call, following Trustless Work RFC 0004
 * (agent-facing tool schema): transaction state, who must sign, and what can happen next.
 */
export type TransactionState = "prepared" | "unsigned" | "signed" | "submitted" | "confirmed" | "lagging" | "failed";
export type SigningMode = "external" | "server";

export type ApiReason =
  | PolicyReason
  | "INVALID_BODY"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "WRONG_SIGNER"
  | "STATE_CHANGED"
  | "NO_PENDING_TX"
  | "HASH_MISMATCH"
  | "BAD_SIGNATURE"
  | "TX_EXPIRED"
  | "BAD_SEQ"
  | "TX_FAILED"
  | "TW_ERROR"
  /** A tx for this action was submitted and is still confirming. */
  | "TX_IN_FLIGHT"
  /** Too many requests from this visitor; try later. */
  | "RATE_LIMITED";

export interface Envelope<T> {
  ok: boolean;
  transactionState: TransactionState | null;
  requiredRole: Role | null;
  signingMode: SigningMode | null;
  retrySafe: boolean;
  nextValidActions: UserAction[];
  data: T | null;
  error?: { reasonCode: ApiReason; message: string };
}

export function okEnvelope<T>(p: {
  data: T;
  transactionState?: TransactionState | null;
  requiredRole?: Role | null;
  signingMode?: SigningMode | null;
  retrySafe?: boolean;
  nextValidActions?: UserAction[];
}): Envelope<T> {
  return {
    ok: true,
    transactionState: p.transactionState ?? null,
    requiredRole: p.requiredRole ?? null,
    signingMode: p.signingMode ?? null,
    retrySafe: p.retrySafe ?? false,
    nextValidActions: p.nextValidActions ?? [],
    data: p.data,
  };
}

/** Reasons that mean a transaction was attempted and did not land. */
const TX_FAILURES: readonly ApiReason[] = ["TX_FAILED", "BAD_SEQ", "TX_EXPIRED"];

export function errEnvelope<T = never>(
  reasonCode: ApiReason,
  message: string,
  p: { retrySafe?: boolean; transactionState?: TransactionState | null; nextValidActions?: UserAction[]; data?: T | null } = {},
): Envelope<T> {
  return {
    ok: false,
    transactionState: p.transactionState !== undefined ? p.transactionState : TX_FAILURES.includes(reasonCode) ? "failed" : null,
    requiredRole: null,
    signingMode: null,
    retrySafe: p.retrySafe ?? false,
    nextValidActions: p.nextValidActions ?? [],
    data: p.data ?? null,
    error: { reasonCode, message },
  };
}
