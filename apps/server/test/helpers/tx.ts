import { Account, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, txHashHex, type UnsignedTx } from "@gremio/core";

let counter = 0;

/** A classic tx built locally with `source` as the signer, so the relay's hash/signature checks run for real. */
export function fakeUnsignedTx(source: string, opts: { timeoutSec?: number; tag?: string } = {}): UnsignedTx {
  const tx = new TransactionBuilder(new Account(source, "1"), { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.manageData({ name: (opts.tag ?? `t${++counter}`).slice(0, 64), value: "x" }))
    .setTimeout(opts.timeoutSec ?? 300)
    .build();
  const unsignedXdr = tx.toXDR();
  return { unsignedXdr, txHash: txHashHex(unsignedXdr) };
}
