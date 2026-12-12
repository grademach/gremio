import { PLATFORM_FEE_BPS, TW_FEE_BPS, USDC_DECIMALS } from "./constants.js";

/** Amounts are bigint stroops (7 decimals). Never use floats for money. */
export type Stroops = bigint;

const SCALE = 10n ** BigInt(USDC_DECIMALS);
const DECIMAL_RE = /^(\d+)(?:\.(\d{1,7}))?$/;

/** "1.5" -> 15000000n. Rejects negatives, exponents and more than 7 decimals. */
export function toStroops(amount: string | number): Stroops {
  const s = typeof amount === "number" ? numberToPlain(amount) : amount.trim();
  const m = DECIMAL_RE.exec(s);
  if (!m) throw new Error(`invalid amount: ${JSON.stringify(amount)}`);
  const whole = BigInt(m[1]!);
  const frac = BigInt((m[2] ?? "").padEnd(USDC_DECIMALS, "0"));
  return whole * SCALE + frac;
}

/** 15000000n -> "1.5" (trailing zeros trimmed, always at least one integer digit). */
export function fromStroops(v: Stroops): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / SCALE;
  const frac = (a % SCALE).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** The TW API takes human-readable decimals as JSON numbers. 7 decimals are exact enough for that. */
export function toApiNumber(v: Stroops): number {
  return Number(fromStroops(v));
}

function numberToPlain(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid amount: ${n}`);
  // toFixed(7) then trim: avoids "1e-7" style output.
  return n.toFixed(USDC_DECIMALS).replace(/\.?0+$/, "") || "0";
}

export function bps(amount: Stroops, basisPoints: bigint): Stroops {
  // Floor, like the contract's integer math.
  return (amount * basisPoints) / 10_000n;
}

export interface ReleaseSplit {
  gross: Stroops;
  twFee: Stroops;
  platformFee: Stroops;
  sellerNet: Stroops;
}

/** What each party gets when an escrow of `gross` is released. */
export function releaseSplit(gross: Stroops, platformFeeBps: bigint = PLATFORM_FEE_BPS): ReleaseSplit {
  const twFee = bps(gross, TW_FEE_BPS);
  const platformFee = bps(gross, platformFeeBps);
  return { gross, twFee, platformFee, sellerNet: gross - twFee - platformFee };
}

/** platformFee as the TW API wants it: a percent number (2 = 2%). */
export function bpsToPercent(b: bigint): number {
  return Number(b) / 100;
}

/**
 * Dispute resolution, as measured on testnet by scripts/tw-dispute (2026-12-09): TW deducts BOTH its
 * 0.3% and the platform fee from resolve-dispute distributions, so refunding the whole escrow balance
 * nets the buyer 97.7%. The arbiter then rebates the platform-fee share from the platform account,
 * so a full refund ends at 99.7% (only TW's fee is lost).
 */
export function refundSplit(balance: Stroops, platformFeeBps: bigint = PLATFORM_FEE_BPS) {
  const s = releaseSplit(balance, platformFeeBps);
  return { resolvedNet: s.sellerNet, platformRebate: s.platformFee, buyerFinal: s.sellerNet + s.platformFee };
}
