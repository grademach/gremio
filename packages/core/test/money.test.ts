import { describe, expect, it } from "vitest";
import { Asset, Networks } from "@stellar/stellar-sdk";
import { fromStroops, releaseSplit, toStroops, toApiNumber } from "../src/money.js";
import { USDC_ISSUER, USDC_SAC } from "../src/constants.js";

describe("money", () => {
  it("parses and formats stroops", () => {
    expect(toStroops("1")).toBe(10_000_000n);
    expect(toStroops("1.5")).toBe(15_000_000n);
    expect(toStroops("0.0000001")).toBe(1n);
    expect(toStroops(6)).toBe(60_000_000n);
    expect(toStroops(0.1)).toBe(1_000_000n);
    expect(fromStroops(15_000_000n)).toBe("1.5");
    expect(fromStroops(1n)).toBe("0.0000001");
    expect(fromStroops(0n)).toBe("0");
    expect(toApiNumber(9_770_000n)).toBe(0.977);
  });

  it("rejects bad amounts", () => {
    for (const bad of ["-1", "1.00000001", "1e3", "", "abc", " 1 2"]) {
      expect(() => toStroops(bad)).toThrow();
    }
    expect(() => toStroops(-1)).toThrow();
    expect(() => toStroops(Number.NaN)).toThrow();
  });

  it("splits a release: seller nets amount x (1 - 0.003 - 0.02)", () => {
    const s = releaseSplit(toStroops("1"));
    expect(fromStroops(s.twFee)).toBe("0.003");
    expect(fromStroops(s.platformFee)).toBe("0.02");
    expect(fromStroops(s.sellerNet)).toBe("0.977");
    expect(s.twFee + s.platformFee + s.sellerNet).toBe(s.gross);
  });

  it("USDC SAC constant matches the asset", () => {
    expect(new Asset("USDC", USDC_ISSUER).contractId(Networks.TESTNET)).toBe(USDC_SAC);
  });
});
