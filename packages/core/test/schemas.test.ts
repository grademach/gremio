import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { CreateOrderBodySchema, PrepareBodySchema, Sha256HexSchema } from "../src/schemas.js";

describe("api schemas", () => {
  it("validates order bodies", () => {
    const G = Keypair.random().publicKey();
    expect(CreateOrderBodySchema.safeParse({ gigId: "gig-translator", brief: "hi", buyer: G }).success).toBe(true);
    expect(CreateOrderBodySchema.safeParse({ gigId: "g", brief: "x".repeat(16_000) }).success).toBe(true);
    expect(CreateOrderBodySchema.safeParse({ gigId: "g", brief: "x".repeat(16_001) }).success).toBe(false);
    expect(CreateOrderBodySchema.safeParse({ gigId: "g", brief: "hi", buyer: "GNOTANADDRESS" }).success).toBe(false);
    expect(PrepareBodySchema.safeParse({ signer: G, reason: "x".repeat(281) }).success).toBe(false);
    expect(Sha256HexSchema.safeParse("A".repeat(64)).success).toBe(false);
    expect(Sha256HexSchema.safeParse("a".repeat(64)).success).toBe(true);
  });
});
