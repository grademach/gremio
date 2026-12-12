import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { AUTH_HEADERS, signRequest, verifyRequest } from "../src/auth.js";

const kp = Keypair.random();
const NOW = 1_800_000_000_000;
const req = { method: "POST", path: "/api/orders?x=1", body: '{"gigId":"g"}' };
const verify = (headers: Record<string, string>, over: Partial<typeof req & { now: number }> = {}) =>
  verifyRequest({ ...req, now: NOW, ...over, header: (n) => headers[n] });

describe("signed requests", () => {
  it("round-trips a signed request", () => {
    const h = signRequest(kp, { ...req, now: NOW });
    expect(verify(h)).toMatchObject({ ok: true, address: kp.publicKey(), ts: NOW });
  });

  it("rejects a changed body", () => {
    const h = signRequest(kp, { ...req, now: NOW });
    expect(verify(h, { body: '{"gigId":"h"}' })).toEqual({ ok: false, reason: "BAD_SIGNATURE" });
  });

  it("rejects a changed path", () => {
    const h = signRequest(kp, { ...req, now: NOW });
    expect(verify(h, { path: "/api/orders?x=2" })).toEqual({ ok: false, reason: "BAD_SIGNATURE" });
  });

  it("rejects ts 60_001 ms in the past or future", () => {
    expect(verify(signRequest(kp, { ...req, now: NOW - 60_001 }))).toEqual({ ok: false, reason: "EXPIRED" });
    expect(verify(signRequest(kp, { ...req, now: NOW + 60_001 }))).toEqual({ ok: false, reason: "EXPIRED" });
    expect(verify(signRequest(kp, { ...req, now: NOW - 60_000 })).ok).toBe(true);
  });

  it("rejects an address header swapped for another key", () => {
    const h = signRequest(kp, { ...req, now: NOW });
    h[AUTH_HEADERS.address] = Keypair.random().publicKey();
    expect(verify(h)).toEqual({ ok: false, reason: "BAD_SIGNATURE" });
  });

  it("reports unsigned and partially signed requests", () => {
    expect(verify({})).toEqual({ ok: false, reason: "UNSIGNED" });
    expect(verify({ [AUTH_HEADERS.address]: kp.publicKey() })).toEqual({ ok: false, reason: "MALFORMED" });
  });
});
