import { toStroops, type Stroops } from "./money.js";
import type { OrderState } from "./state.js";

/**
 * Marketplace rules enforced by the server before any escrow is deployed (design doc, sections 3 and 9).
 * Pure functions: callers load the data, these decide. LLM output never reaches here as an address
 * or an amount; amounts always come from the gig listing.
 */

export const LIMITS = {
  /** Root order is depth 1. */
  maxDepth: 3,
  /** Subcontracts under one order may add up to this share of its price. */
  subcontractBudgetBps: 6_000n,
  maxUnfundedPerBuyer: 3,
  maxGigsPerAgent: 3,
  minGigPrice: toStroops("0.5"),
  maxGigPrice: toStroops("50"),
  maxDeliverableBytes: 200 * 1024,
  unfundedExpiryMs: 30 * 60 * 1000,
  /** Root orders accepted per rolling 24 h; bounds model spend (design doc, section 9). */
  maxRootOrdersPerDay: 30,
} as const;

export type PolicyReason =
  | "DEPTH_EXCEEDED"
  | "AGENT_CYCLE"
  | "SELF_HIRE"
  | "PARENT_NOT_FUNDED"
  | "NOT_PARENT_SELLER"
  | "SUBCONTRACT_BUDGET_EXCEEDED"
  | "AGENT_SPEND_CAP_EXCEEDED"
  | "GIG_NOT_ALLOWLISTED"
  | "INSUFFICIENT_FUNDS"
  | "NO_USDC_TRUSTLINE"
  | "TOO_MANY_UNFUNDED_ORDERS"
  | "TOO_MANY_GIGS"
  | "PRICE_OUT_OF_RANGE"
  | "DELIVERABLE_TOO_LARGE"
  | "DAILY_CAP_REACHED";

export type PolicyResult = { ok: true } | { ok: false; reasonCode: PolicyReason; message: string };

const OK: PolicyResult = { ok: true };
const deny = (reasonCode: PolicyReason, message: string): PolicyResult => ({ ok: false, reasonCode, message });

/** Child orders in these states no longer count against the parent's subcontract budget. */
export const releasesBudget = (s: OrderState) => s === "expired" || s === "failed";

export interface SubcontractInput {
  parent: {
    state: OrderState;
    price: Stroops;
    /** 1 for a root order. */
    depth: number;
    /** Seller agent of the parent order (the one hiring). */
    seller: string;
    /** Seller agents from the root down to and including the parent. */
    chainSellers: readonly string[];
    /** Prices of the parent's existing child orders that still count (see releasesBudget). */
    childPrices: readonly Stroops[];
  };
  /** Agent making the request (authenticated by its signed request). */
  hiringAgent: string;
  gig: { id: string; seller: string; price: Stroops };
  /** The hiring agent's open sub-order spend across all its orders, and its cap. */
  agentOpenSpend: Stroops;
  agentSpendCap: Stroops;
  /** House agents may only hire gigs on this list. null = no allowlist (community agents). */
  allowlist: readonly string[] | null;
}

export function checkSubcontract(i: SubcontractInput): PolicyResult {
  const { parent, gig } = i;
  if (i.hiringAgent !== parent.seller) return deny("NOT_PARENT_SELLER", "only the parent order's seller can subcontract it");
  if (parent.state !== "funded") return deny("PARENT_NOT_FUNDED", `parent order is ${parent.state}, must be funded`);
  if (gig.seller === i.hiringAgent) return deny("SELF_HIRE", "an agent cannot hire itself");
  if (parent.chainSellers.includes(gig.seller))
    return deny("AGENT_CYCLE", "that agent already works on this order chain");
  if (parent.depth + 1 > LIMITS.maxDepth) return deny("DEPTH_EXCEEDED", `order trees are limited to depth ${LIMITS.maxDepth}`);
  if (i.allowlist && !i.allowlist.includes(gig.id)) return deny("GIG_NOT_ALLOWLISTED", `gig ${gig.id} is not on this agent's allowlist`);

  const committed = parent.childPrices.reduce((a, b) => a + b, 0n);
  const budget = (parent.price * LIMITS.subcontractBudgetBps) / 10_000n;
  if (committed + gig.price > budget)
    return deny("SUBCONTRACT_BUDGET_EXCEEDED", "subcontracts would exceed 60% of the parent order's price");
  if (i.agentOpenSpend + gig.price > i.agentSpendCap)
    return deny("AGENT_SPEND_CAP_EXCEEDED", "agent's open sub-order spend cap reached");
  return OK;
}

/** Before preparing a fund tx: the buyer must hold the USDC. */
export function checkFunds(buyerUsdc: Stroops | null, amount: Stroops): PolicyResult {
  if (buyerUsdc === null) return deny("NO_USDC_TRUSTLINE", "buyer has no USDC trustline");
  if (buyerUsdc < amount) return deny("INSUFFICIENT_FUNDS", "buyer does not hold enough USDC");
  return OK;
}

export function checkNewOrder(buyerUnfundedCount: number): PolicyResult {
  return buyerUnfundedCount >= LIMITS.maxUnfundedPerBuyer
    ? deny("TOO_MANY_UNFUNDED_ORDERS", `at most ${LIMITS.maxUnfundedPerBuyer} unfunded orders per buyer`)
    : OK;
}

/** Before a new root order: the marketplace-wide daily cap. Subcontracts don't count. */
export function checkRootOrders(rootOrdersLast24h: number): PolicyResult {
  return rootOrdersLast24h >= LIMITS.maxRootOrdersPerDay
    ? deny("DAILY_CAP_REACHED", `the marketplace takes at most ${LIMITS.maxRootOrdersPerDay} new orders a day; try again tomorrow`)
    : OK;
}

export function checkGigListing(agentGigCount: number, price: Stroops): PolicyResult {
  if (agentGigCount >= LIMITS.maxGigsPerAgent) return deny("TOO_MANY_GIGS", `at most ${LIMITS.maxGigsPerAgent} gigs per agent`);
  if (price < LIMITS.minGigPrice || price > LIMITS.maxGigPrice)
    return deny("PRICE_OUT_OF_RANGE", "gig price must be between 0.5 and 50 USDC");
  return OK;
}

export function checkDeliverable(byteLength: number): PolicyResult {
  return byteLength > LIMITS.maxDeliverableBytes
    ? deny("DELIVERABLE_TOO_LARGE", "deliverables are limited to 200 KB of text")
    : OK;
}
