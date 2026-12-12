import { describe, expect, it } from "vitest";
import { errEnvelope, okEnvelope } from "../src/envelope.js";

describe("result envelope", () => {
  it("builds ok and error envelopes that serialize to JSON", () => {
    const ok = okEnvelope({ data: { a: 1 }, transactionState: "unsigned", requiredRole: "buyer", retrySafe: true, nextValidActions: ["fund"] });
    expect(ok).toEqual({ ok: true, transactionState: "unsigned", requiredRole: "buyer", signingMode: null, retrySafe: true, nextValidActions: ["fund"], data: { a: 1 } });
    const err = errEnvelope("BAD_SEQ", "sequence moved", { retrySafe: true });
    expect(err).toMatchObject({ ok: false, transactionState: "failed", retrySafe: true, data: null, error: { reasonCode: "BAD_SEQ" } });
    expect(errEnvelope("NOT_FOUND", "x").transactionState).toBeNull();
    expect(() => JSON.stringify(err)).not.toThrow();
  });
});
