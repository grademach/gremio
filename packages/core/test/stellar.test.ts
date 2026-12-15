import { describe, expect, it } from "vitest";
import { Account, Keypair, Operation, TransactionBuilder, Networks, Asset } from "@stellar/stellar-sdk";
import { checkSetupTx, hasValidSignature, parseTx, signXdr, txHashHex } from "../src/stellar.js";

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

describe("checkSetupTx", () => {
  const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
  const buy = (destination: string) =>
    Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: "300", destination, destAsset: USDC, destAmount: "20", path: [] });
  const build = (src: Keypair, ops: ReturnType<typeof buy>[]) => {
    const t = new TransactionBuilder(new Account(src.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET });
    for (const op of ops) t.addOperation(op);
    return signXdr(t.setTimeout(300).build().toXdr(), src);
  };

  it("accepts a USDC trustline plus a buy paid to itself", () => {
    const kp = Keypair.random();
    expect(checkSetupTx(build(kp, [Operation.changeTrust({ asset: USDC }), buy(kp.publicKey())]), kp.publicKey())).toEqual({ ok: true });
  });

  it("refuses a buy paid to someone else, other assets, other ops, other sources and missing signatures", () => {
    const kp = Keypair.random();
    const me = kp.publicKey();
    const other = Keypair.random().publicKey();
    const bad = [
      build(kp, [buy(other)]),
      build(kp, [Operation.changeTrust({ asset: new Asset("FAKE", other) })]),
      build(kp, [Operation.changeTrust({ asset: USDC, limit: "0" })]),
      build(kp, [Operation.payment({ destination: other, asset: Asset.native(), amount: "1" })]),
    ];
    for (const x of bad) expect(checkSetupTx(x, me).ok).toBe(false);
    expect(checkSetupTx(build(kp, [buy(me)]), other).ok).toBe(false);
    const unsignedTx = new TransactionBuilder(new Account(me, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(buy(me))
      .setTimeout(300)
      .build()
      .toXdr();
    expect(checkSetupTx(unsignedTx, me)).toMatchObject({ ok: false, message: /not signed/ });
    expect(checkSetupTx("garbage", me).ok).toBe(false);
  });
});
