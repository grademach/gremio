import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { signXdr } from "@gremio/core";
import { checkSubmission, PENDING_TTL_MS, txExpiry } from "../src/services/relay.js";
import { fakeUnsignedTx } from "./helpers/tx.js";

const buyer = Keypair.random();
const NOW = 1_800_000_000_000;

function setup() {
  const u = fakeUnsignedTx(buyer.publicKey());
  const pending = { hash: u.txHash, signer: buyer.publicKey(), expiresAt: NOW + 60_000 };
  return { u, pending, signed: signXdr(u.unsignedXdr, buyer) };
}
const check = (o: Partial<Parameters<typeof checkSubmission>[0]> & { signedXdr: string; pending: { hash: string; signer: string; expiresAt: number } }) =>
  checkSubmission({ state: "awaiting_funding", action: "fund", now: NOW, ...o });
const reason = (r: ReturnType<typeof checkSubmission>) => (r.ok ? "OK" : r.reasonCode);

describe("relay checks", () => {
  it("accepts a correctly signed tx", () => {
    const { pending, signed } = setup();
    expect(reason(check({ signedXdr: signed, pending }))).toBe("OK");
  });

  it("rejects a different tx", () => {
    const { pending } = setup();
    const other = signXdr(fakeUnsignedTx(buyer.publicKey()).unsignedXdr, buyer);
    expect(reason(check({ signedXdr: other, pending }))).toBe("HASH_MISMATCH");
  });

  it("rejects XDR prepared for order A submitted against order B's pending tx", () => {
    const a = fakeUnsignedTx(buyer.publicKey(), { tag: "order-a" });
    const b = fakeUnsignedTx(buyer.publicKey(), { tag: "order-b" });
    const pendingB = { hash: b.txHash, signer: buyer.publicKey(), expiresAt: NOW + 60_000 };
    expect(reason(check({ signedXdr: signXdr(a.unsignedXdr, buyer), pending: pendingB }))).toBe("HASH_MISMATCH");
  });

  it("rejects a tx signed by another key", () => {
    const { u, pending } = setup();
    expect(reason(check({ signedXdr: signXdr(u.unsignedXdr, Keypair.random()), pending }))).toBe("BAD_SIGNATURE");
  });

  it("rejects an unsigned tx", () => {
    const { u, pending } = setup();
    expect(reason(check({ signedXdr: u.unsignedXdr, pending }))).toBe("BAD_SIGNATURE");
  });

  it("rejects at the expiry instant", () => {
    const { pending, signed } = setup();
    expect(reason(check({ signedXdr: signed, pending, now: pending.expiresAt }))).toBe("TX_EXPIRED");
  });

  it("rejects when the order state no longer allows the action", () => {
    const { pending, signed } = setup();
    expect(reason(check({ signedXdr: signed, pending, state: "funded", action: "approve_and_release" }))).toBe("STATE_CHANGED");
  });

  it("rejects garbage", () => {
    const { pending } = setup();
    expect(reason(check({ signedXdr: "garbage", pending }))).toBe("INVALID_BODY");
  });

  it("caps expiry at preparedAt + 10 min", () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const long = fakeUnsignedTx(buyer.publicKey(), { timeoutSec: 3600 });
    expect(txExpiry(long.unsignedXdr, now)).toBe(now + PENDING_TTL_MS);
    const short = fakeUnsignedTx(buyer.publicKey(), { timeoutSec: 60 });
    expect(txExpiry(short.unsignedXdr, now)).toBeLessThanOrEqual(now + 61_000);
  });
});
