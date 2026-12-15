import {
  Asset,
  BASE_FEE,
  FeeBumpTransaction,
  Horizon,
  Keypair,
  Operation,
  rpc,
  Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import {
  FRIENDBOT_URL,
  HORIZON_URL,
  NETWORK_PASSPHRASE,
  RPC_URL,
  USDC_CODE,
  USDC_ISSUER,
} from "./constants.js";
import { fromStroops, toStroops, type Stroops } from "./money.js";

export const USDC = new Asset(USDC_CODE, USDC_ISSUER);

let _rpc: rpc.Server | undefined;
let _horizon: Horizon.Server | undefined;
export const rpcServer = () => (_rpc ??= new rpc.Server(RPC_URL));
export const horizon = () => (_horizon ??= new Horizon.Server(HORIZON_URL));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Accounts and balances (Horizon)
// ---------------------------------------------------------------------------

export async function loadAccount(address: string): Promise<Horizon.AccountResponse | null> {
  try {
    return await horizon().loadAccount(address);
  } catch (e: unknown) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

export interface Balances {
  exists: boolean;
  xlm: Stroops;
  /** null when the account has no USDC trustline. */
  usdc: Stroops | null;
}

export async function balances(address: string): Promise<Balances> {
  const acct = await loadAccount(address);
  return acct ? balancesOf(acct) : { exists: false, xlm: 0n, usdc: null };
}

function balancesOf(acct: Horizon.AccountResponse): Balances {
  let xlm = 0n;
  let usdc: Stroops | null = null;
  for (const b of acct.balances) {
    if (b.asset_type === "native") xlm = toStroops(b.balance);
    else if (
      (b.asset_type === "credit_alphanum4" || b.asset_type === "credit_alphanum12") &&
      b.asset_code === USDC_CODE &&
      b.asset_issuer === USDC_ISSUER
    )
      usdc = toStroops(b.balance);
  }
  return { exists: true, xlm, usdc };
}

/** Friendbot. Treats "already funded" as success. */
export async function friendbot(address: string): Promise<"funded" | "already"> {
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(address)}`);
  if (res.ok) return "funded";
  const body = await res.text();
  if (res.status === 400 && /already|op_already_exists|createAccountAlreadyExist/i.test(body)) return "already";
  throw new Error(`friendbot ${res.status}: ${body.slice(0, 300)}`);
}

// ---------------------------------------------------------------------------
// Classic transactions submitted straight to Horizon (TW's relay refuses non-TW calls)
// ---------------------------------------------------------------------------

async function submitClassic(kp: Keypair, ops: xdr.Operation[]) {
  const source = await horizon().loadAccount(kp.publicKey());
  const b = new TransactionBuilder(source, { fee: (BigInt(BASE_FEE) * 10n).toString(), networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(60).build();
  tx.sign(kp);
  try {
    return await horizon().submitTransaction(tx);
  } catch (e) {
    throw new Error(`horizon submit failed: ${horizonErrorDetail(e)}`);
  }
}

export async function ensureUsdcTrustline(kp: Keypair): Promise<"added" | "exists"> {
  const b = await balances(kp.publicKey());
  if (!b.exists) throw new Error(`account ${kp.publicKey()} does not exist`);
  if (b.usdc !== null) return "exists";
  await submitClassic(kp, [Operation.changeTrust({ asset: USDC })]);
  return "added";
}

/** A path payment to self that buys exactly `amount` USDC with XLM on the testnet DEX (10% slippage room). */
export async function usdcBuyOp(destination: string, amount: Stroops): Promise<{ op: xdr.Operation; sendMax: string }> {
  const dest = fromStroops(amount);
  const paths = await horizon().strictReceivePaths([Asset.native()], USDC, dest).call();
  const best = paths.records.sort((a, b) => Number(a.source_amount) - Number(b.source_amount))[0];
  if (!best) throw new Error("no XLM->USDC path on the testnet DEX right now");
  const sendMax = fromStroops((toStroops(best.source_amount) * 110n) / 100n);
  const op = Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(),
    sendMax,
    destination,
    destAsset: USDC,
    destAmount: dest,
    path: best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code!, p.asset_issuer!))),
  });
  return { op, sendMax };
}

/**
 * Buy exactly `amount` USDC with XLM on the testnet DEX (path payment to self).
 * This is how TW's own audit scripts fund wallets; no manual Circle faucet needed.
 */
export async function buyUsdcWithXlm(kp: Keypair, amount: Stroops): Promise<{ xlmSpentMax: string }> {
  const { op, sendMax } = await usdcBuyOp(kp.publicKey(), amount);
  await submitClassic(kp, [op]);
  return { xlmSpentMax: sendMax };
}

/** How long a browser wallet has to sign the setup transaction. */
export const SETUP_TX_TIMEOUT_S = 300;

/**
 * The one transaction a browser wallet signs to get ready for testnet hires: a USDC trustline if it has
 * none, then a DEX buy that tops USDC up to `target`. null when there is nothing to do.
 * The account must already exist (friendbot first).
 */
export async function buildSetupTx(address: string, target: Stroops): Promise<{ unsignedXdr: string; buy: Stroops } | null> {
  const acct = await horizon().loadAccount(address);
  const b = balancesOf(acct);
  const ops: xdr.Operation[] = [];
  if (b.usdc === null) ops.push(Operation.changeTrust({ asset: USDC }));
  const buy = target - (b.usdc ?? 0n);
  if (buy > 0n) ops.push((await usdcBuyOp(address, buy)).op);
  if (!ops.length) return null;
  const t = new TransactionBuilder(acct, { fee: (BigInt(BASE_FEE) * 10n).toString(), networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) t.addOperation(op);
  return { unsignedXdr: t.setTimeout(SETUP_TX_TIMEOUT_S).build().toXDR(), buy: buy > 0n ? buy : 0n };
}

/**
 * The relay only forwards setup transactions: from `address`, signed by it, and made only of a USDC
 * trustline and XLM->USDC buys paid to itself. Anything else is refused, so the endpoint can't be used
 * as a general-purpose relay.
 */
export function checkSetupTx(signedXdr: string, address: string): { ok: true } | { ok: false; message: string } {
  let tx: Transaction;
  try {
    tx = parseTx(signedXdr);
  } catch {
    return { ok: false, message: "not a testnet transaction envelope" };
  }
  if (tx.source !== address) return { ok: false, message: "the transaction is not from this address" };
  if (!tx.operations.length) return { ok: false, message: "the transaction has no operations" };
  for (const op of tx.operations) {
    if (op.source && op.source !== address) return { ok: false, message: "an operation has a different source account" };
    if (op.type === "changeTrust") {
      const a = op.line as Asset;
      if (!(a instanceof Asset) || !a.equals(USDC)) return { ok: false, message: "only a USDC trustline can be added" };
      if (op.limit !== undefined && Number(op.limit) === 0) return { ok: false, message: "removing the trustline is not a setup step" };
    } else if (op.type === "pathPaymentStrictReceive") {
      if (op.destination !== address || !op.destAsset.equals(USDC) || !op.sendAsset.isNative())
        return { ok: false, message: "only XLM->USDC buys paid to this address are allowed" };
    } else return { ok: false, message: `operation ${op.type} is not a setup step` };
  }
  if (!hasValidSignature(signedXdr, address)) return { ok: false, message: "the transaction is not signed by this address" };
  return { ok: true };
}

/** Submit a signed classic transaction to Horizon; resolves with its hash once it is in a ledger. */
export async function submitSignedClassic(signedXdr: string): Promise<string> {
  try {
    const r = await horizon().submitTransaction(parseTx(signedXdr));
    return r.hash;
  } catch (e) {
    throw new Error(`horizon submit failed: ${horizonErrorDetail(e)}`);
  }
}

export async function payUsdc(from: Keypair, to: string, amount: Stroops) {
  return submitClassic(from, [
    Operation.payment({ destination: to, asset: USDC, amount: fromStroops(amount) }),
  ]);
}

// ---------------------------------------------------------------------------
// XDR handling for TW-built Soroban transactions
// ---------------------------------------------------------------------------

/** Parse an envelope, refusing fee bumps (TW's relay rejects them, and we never build them). */
export function parseTx(xdrB64: string): Transaction {
  const tx = TransactionBuilder.fromXdr(xdrB64, NETWORK_PASSPHRASE);
  if (tx instanceof FeeBumpTransaction) throw new Error("fee-bump envelopes are not accepted");
  return tx;
}

/** Hex hash of a transaction (unsigned or signed: signatures don't change it). */
export function txHashHex(xdrB64: string): string {
  return Buffer.from(parseTx(xdrB64).hash()).toString("hex");
}

/** Sign exactly what we were given. Never rebuild or re-simulate. */
export function signXdr(xdrB64: string, kp: Keypair): string {
  const tx = parseTx(xdrB64);
  tx.sign(kp);
  return tx.toXdr();
}

/** True if the envelope carries a valid signature from `address`. */
export function hasValidSignature(xdrB64: string, address: string): boolean {
  const tx = parseTx(xdrB64);
  const kp = Keypair.fromPublicKey(address);
  const hash = tx.hash();
  return tx.signatures.some((s) => kp.verify(hash, s.signature));
}

export type TxOutcome =
  | { status: "SUCCESS"; ledger: number; hash: string }
  | { status: "FAILED"; ledger: number; hash: string; resultXdr?: string }
  | { status: "NOT_FOUND"; hash: string };

/** Soroban RPC getTransaction is the source of truth for whether a tx landed. */
export async function waitForTx(hash: string, timeoutMs = 60_000): Promise<TxOutcome> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const r = await rpcServer().getTransaction(hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) return { status: "SUCCESS", ledger: r.ledger, hash };
    if (r.status === rpc.Api.GetTransactionStatus.FAILED)
      return { status: "FAILED", ledger: r.ledger, hash, resultXdr: r.resultXdr?.toXdr("base64") };
    if (Date.now() > deadline) return { status: "NOT_FOUND", hash };
    await sleep(1500);
  }
}

// ---------------------------------------------------------------------------

function isNotFound(e: unknown): boolean {
  const any = e as { response?: { status?: number }; name?: string };
  return any?.response?.status === 404 || any?.name === "NotFoundError";
}

function horizonErrorDetail(e: unknown): string {
  const any = e as { response?: { data?: { extras?: { result_codes?: unknown } } }; message?: string };
  const codes = any?.response?.data?.extras?.result_codes;
  return codes ? JSON.stringify(codes) : (any?.message ?? String(e));
}
