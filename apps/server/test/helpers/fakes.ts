import { randomBytes } from "node:crypto";
import { Account, Asset, BASE_FEE, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { fromStroops, NETWORK_PASSPHRASE, parseTx, toStroops, txHashHex, USDC, type Balances, type SendResult, type Stroops, type TwError, type TxOutcome, type UnsignedTx } from "@gremio/core";
import type { ChainPort, TwPort } from "../../src/deps.js";
import { fakeUnsignedTx } from "./tx.js";

type Body = Record<string, unknown>;

/** Records every TW call and hands back locally built txs whose source is the requested signer. */
export class FakeTw implements TwPort {
  calls: { method: string; body: Body }[] = [];
  sent: string[] = [];
  failNextSend: Error | TwError | null = null;

  private build(method: string, body: Body, signer: string, extra: Partial<UnsignedTx> = {}): Promise<UnsignedTx> {
    this.calls.push({ method, body });
    return Promise.resolve({ ...fakeUnsignedTx(signer), ...extra });
  }
  deploy: TwPort["deploy"] = (b) =>
    this.build("deploy", b as unknown as Body, b.signer, { contractId: StrKey.encodeContract(randomBytes(32)) });
  fund: TwPort["fund"] = (b) => this.build("fund", b, b.signer);
  changeMilestoneStatus: TwPort["changeMilestoneStatus"] = (b) => this.build("changeMilestoneStatus", b, b.serviceProvider);
  approveAndRelease: TwPort["approveAndRelease"] = (b) => this.build("approveAndRelease", b, b.signer);
  dispute: TwPort["dispute"] = (b) => this.build("dispute", b, b.signer);
  send: TwPort["send"] = async (signedXdr) => {
    this.sent.push(signedXdr);
    const f = this.failNextSend;
    if (f) {
      this.failNextSend = null;
      throw f;
    }
    return { txHash: txHashHex(signedXdr), ledger: 1 } satisfies SendResult;
  };
  getEscrow: TwPort["getEscrow"] = async (contractId) => {
    const sent = this.calls.filter((c) => c.method === "changeMilestoneStatus" && c.body.contractId === contractId).at(-1);
    const update = (sent?.body.updates as { newEvidence?: string }[] | undefined)?.[0];
    return {
      contractId,
      engagementId: "",
      title: "",
      description: "",
      amount: 0,
      platformFee: 2,
      roles: {},
      milestones: [{ description: "", status: update ? "completed" : "pending", evidence: update?.newEvidence ?? "", approvals: null }],
      dispute: {},
      released: false,
    };
  };
  count = (method: string) => this.calls.filter((c) => c.method === method).length;
  last = (method: string) => this.calls.filter((c) => c.method === method).at(-1)?.body;
}

/** Balances and tx outcomes on demand. Every tx succeeds unless told otherwise. */
export class FakeChain implements ChainPort {
  usdc = new Map<string, Stroops | null>();
  outcome = new Map<string, "FAILED" | "NOT_FOUND">();
  waits: string[] = [];
  /** Simulated RPC latency per waitForTx call. */
  delayMs = 0;

  /** Addresses friendbot hasn't funded yet (every other account exists). */
  missing = new Set<string>();
  friendbotCalls: string[] = [];
  submitted: string[] = [];

  async balances(address: string): Promise<Balances> {
    if (this.missing.has(address)) return { exists: false, xlm: 0n, usdc: null };
    const usdc = this.usdc.has(address) ? this.usdc.get(address)! : toStroops(100);
    return { exists: true, xlm: toStroops(10_000), usdc };
  }
  async friendbot(address: string): Promise<"funded" | "already"> {
    this.friendbotCalls.push(address);
    if (!this.missing.delete(address)) return "already";
    this.usdc.set(address, null);
    return "funded";
  }
  async buildSetupTx(address: string, target: Stroops): Promise<{ unsignedXdr: string; buy: Stroops } | null> {
    const b = await this.balances(address);
    if (!b.exists) throw new Error("account does not exist");
    const ops = [];
    if (b.usdc === null) ops.push(Operation.changeTrust({ asset: USDC }));
    const buy = target - (b.usdc ?? 0n);
    if (buy > 0n)
      ops.push(
        Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: "500", destination: address, destAsset: USDC, destAmount: fromStroops(buy), path: [] }),
      );
    if (!ops.length) return null;
    const t = new TransactionBuilder(new Account(address, "1"), { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE });
    for (const op of ops) t.addOperation(op);
    return { unsignedXdr: t.setTimeout(300).build().toXDR(), buy: buy > 0n ? buy : 0n };
  }
  async submitSignedClassic(signedXdr: string): Promise<string> {
    this.submitted.push(signedXdr);
    const tx = parseTx(signedXdr);
    for (const op of tx.operations) {
      if (op.type === "changeTrust" && !this.usdc.get(tx.source)) this.usdc.set(tx.source, 0n);
      if (op.type === "pathPaymentStrictReceive") this.usdc.set(op.destination, (this.usdc.get(op.destination) ?? 0n) + toStroops(op.destAmount));
    }
    return txHashHex(signedXdr);
  }
  async waitForTx(hash: string): Promise<TxOutcome> {
    this.waits.push(hash);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const o = this.outcome.get(hash);
    if (o === "FAILED") return { status: "FAILED", ledger: 1, hash };
    if (o === "NOT_FOUND") return { status: "NOT_FOUND", hash };
    return { status: "SUCCESS", ledger: 1, hash };
  }
}
