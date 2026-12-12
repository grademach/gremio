import { describe, expect, it } from "vitest";
import { rateFromPrice } from "../src/reflector.js";
import { refundSplit, toStroops, fromStroops } from "../src/money.js";

describe("reflector conversion", () => {
  it("turns USD-per-unit prices into units-per-USD", () => {
    // BRL at 0.17578724118624 USD, 14 decimals (real testnet reading)
    expect(rateFromPrice(17578724118624n, 14)).toBeCloseTo(5.68869, 4);
    // ARS at 0.00061559812375 USD
    expect(rateFromPrice(61559812375n, 14)).toBeCloseTo(1624.4, 1);
    // EUR above 1 USD
    expect(rateFromPrice(108799958220816n, 14)).toBeCloseTo(0.91912, 4);
    expect(rateFromPrice(10n ** 7n, 7)).toBe(1);
  });
  it("rejects non-positive prices", () => {
    expect(() => rateFromPrice(0n, 14)).toThrow();
  });
});

describe("refund math", () => {
  it("full refund ends at 99.7% after the platform rebate", () => {
    const r = refundSplit(toStroops(1));
    expect(fromStroops(r.resolvedNet)).toBe("0.977");
    expect(fromStroops(r.platformRebate)).toBe("0.02");
    expect(fromStroops(r.buyerFinal)).toBe("0.997");
  });
});
