import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { buildRoles, RoleError } from "../src/roles.js";

const k = () => Keypair.random().publicKey();
const base = () => ({ buyer: k(), seller: k(), platform: k(), admin: k(), arbiter: k() });

describe("buildRoles", () => {
  it("maps buyer/seller/platform/admin/arbiter onto TW roles", () => {
    const p = base();
    const r = buildRoles(p);
    expect(r.approvers).toEqual([p.buyer]);
    expect(r.releaseSigners).toEqual([p.buyer]);
    expect(r.serviceProviders).toEqual([p.seller]);
    expect(r.receiver).toBe(p.seller);
    expect(r.disputeResolvers).toEqual([p.arbiter]);
    expect(r.observers).toEqual([]);
  });

  it("rejects arbiter overlapping another role", () => {
    const p = base();
    expect(() => buildRoles({ ...p, arbiter: p.buyer })).toThrow(RoleError);
    expect(() => buildRoles({ ...p, arbiter: p.platform })).toThrow(/disputeResolvers/);
  });

  it("rejects admin overlapping another role", () => {
    const p = base();
    expect(() => buildRoles({ ...p, admin: p.platform })).toThrow(/admin/);
    expect(() => buildRoles({ ...p, admin: p.arbiter })).toThrow(/admin/);
  });

  it("rejects self-hire and bad addresses", () => {
    const p = base();
    expect(() => buildRoles({ ...p, seller: p.buyer })).toThrow(RoleError);
    expect(() => buildRoles({ ...p, seller: "CABC" })).toThrow(/G\.\.\./);
  });

  it("keeps at most 2 distinct ancestor observers, excluding the buyer", () => {
    const p = base();
    const a1 = k(), a2 = k(), a3 = k();
    expect(buildRoles({ ...p, ancestors: [a1, a1, p.buyer, a2, a3] }).observers).toEqual([a1, a2]);
  });
});
