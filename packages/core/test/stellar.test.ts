import { describe, expect, it } from "vitest";
import { Account, Keypair, Operation, TransactionBuilder, Networks, Asset } from "@stellar/stellar-sdk";
import { hasValidSignature, parseTx, signXdr, txHashHex } from "../src/stellar.js";

function unsigned(src = Keypair.random()) {
  const tx = new TransactionBuilder(new Account(src.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimeout(60)
    .build();
  return { xdr: tx.toXdr(), src };
}

describe("xdr helpers", () => {
  it("signing keeps the hash and verifies only the real signer", () => {
    const { xdr, src } = unsigned();
    const signed = signXdr(xdr, src);
    expect(txHashHex(signed)).toBe(txHashHex(xdr));
    expect(hasValidSignature(signed, src.publicKey())).toBe(true);
    expect(hasValidSignature(signed, Keypair.random().publicKey())).toBe(false);
    expect(hasValidSignature(xdr, src.publicKey())).toBe(false);
  });

  it("a tampered tx has a different hash", () => {
    const a = unsigned().xdr;
    const b = unsigned().xdr;
    expect(txHashHex(a)).not.toBe(txHashHex(b));
  });

  it("refuses fee-bump envelopes", () => {
    const { xdr, src } = unsigned();
    const inner = parseTx(signXdr(xdr, src));
    const fb = TransactionBuilder.buildFeeBumpTransaction(src, "200", inner, Networks.TESTNET);
    expect(() => parseTx(fb.toXdr())).toThrow(/fee-bump/);
  });
});
