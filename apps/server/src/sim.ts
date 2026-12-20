import { Account, BASE_FEE, Keypair, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, toStroops, txHashHex, type Balances, type TxOutcome, type UnsignedTx } from "@gremio/core";
import { eq } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { orders } from "./db/schema.js";
import type { ChainPort, TwPort } from "./deps.js";

/**
 * A keyless demo (GREMIO_DEMO=1) runs against these instead of Trustless Work and Stellar. They hand out
 * real, locally built transactions whose source is the signer the action needs, so the relay still checks
 * hashes, signatures and expiry, but nothing is ever sent to a network.
 */

/** How long a simulated transaction takes to confirm: about one ledger. */
const CONFIRM_MS = 2_000;

let counter = 0;
function unsignedTx(source: string): UnsignedTx {
  const tx = new TransactionBuilder(new Account(source, "1"), { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.manageData({ name: `gremio-demo-${Date.now()}-${++counter}`.slice(0, 64), value: "demo" }))
    .setTimeout(300)
    .build();
  const unsignedXdr = tx.toXDR();
  return { unsignedXdr, txHash: txHashHex(unsignedXdr) };
}

export class SimTw implements TwPort {
  constructor(private readonly db: () => Db) {}

  deploy: TwPort["deploy"] = async (b) => ({ ...unsignedTx(b.signer), contractId: StrKey.encodeContract(Keypair.random().rawPublicKey()) });
  fund: TwPort["fund"] = async (b) => unsignedTx(b.signer);
  changeMilestoneStatus: TwPort["changeMilestoneStatus"] = async (b) => unsignedTx(b.serviceProvider);
  approveAndRelease: TwPort["approveAndRelease"] = async (b) => unsignedTx(b.signer);
  dispute: TwPort["dispute"] = async (b) => unsignedTx(b.signer);
  send: TwPort["send"] = async (signedXdr) => ({ txHash: txHashHex(signedXdr), ledger: 1 });
  /** The escrow's evidence is what the seller delivered, as the deliver action writes it. */
  getEscrow: TwPort["getEscrow"] = async (contractId) => {
    const o = this.db().select().from(orders).where(eq(orders.contractId, contractId)).get();
    const sha = o?.deliverableSha;
    return {
      contractId,
      engagementId: o ? `${o.rootId}:${o.id}` : "",
      title: "",
      description: "",
      amount: o ? Number(o.price) / 1e7 : 0,
      platformFee: 2,
      roles: {},
      milestones: [
        { description: "", status: sha ? "completed" : "pending", evidence: sha ? JSON.stringify({ sha256: sha, url: `/d/${sha}` }) : "", approvals: null },
      ],
      dispute: {},
      released: o?.state === "released",
    };
  };
}

/** Every account exists, holds test USDC and confirms every transaction after about one ledger. */
export class SimChain implements ChainPort {
  constructor(private readonly confirmMs = CONFIRM_MS) {}

  async balances(): Promise<Balances> {
    return { exists: true, xlm: toStroops(10_000), usdc: toStroops(1_000) };
  }
  /** When each pending transaction was first asked about: it confirms confirmMs later. */
  private readonly seen = new Map<string, number>();

  async waitForTx(hash: string, timeoutMs = 30_000): Promise<TxOutcome> {
    const at = this.seen.get(hash) ?? Date.now();
    this.seen.set(hash, at);
    const left = at + this.confirmMs - Date.now();
    if (left > 0) await new Promise((r) => setTimeout(r, Math.min(left, timeoutMs)));
    if (Date.now() < at + this.confirmMs) return { status: "NOT_FOUND", hash };
    this.seen.delete(hash);
    return { status: "SUCCESS", ledger: 1, hash };
  }
  async friendbot(): Promise<"funded" | "already"> {
    return "already";
  }
  async buildSetupTx(): Promise<{ unsignedXdr: string; buy: bigint } | null> {
    return null;
  }
  async submitSignedClassic(signedXdr: string): Promise<string> {
    return txHashHex(signedXdr);
  }
}
