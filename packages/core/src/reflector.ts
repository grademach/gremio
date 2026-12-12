import { Account, Contract, Keypair, Networks, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { MAINNET_RPC_URL, NETWORK_PASSPHRASE, REFLECTOR_FX_MAINNET, REFLECTOR_FX_TESTNET, RPC_URL } from "./constants.js";

/**
 * Reflector FX feeds (contract v7), read with a simulate call: no signature, no fees.
 * Testnet feed for BRL/MXN/ARS/EUR; mainnet feed (read-only, via MAINNET_RPC_URL) for CLP/TRY.
 */

export interface Feed {
  name: "testnet" | "mainnet";
  contractId: string;
  rpcUrl: string;
  passphrase: string;
}

export const FEEDS: Record<Feed["name"], Feed | null> = {
  testnet: { name: "testnet", contractId: REFLECTOR_FX_TESTNET, rpcUrl: RPC_URL, passphrase: NETWORK_PASSPHRASE },
  mainnet: MAINNET_RPC_URL
    ? { name: "mainnet", contractId: REFLECTOR_FX_MAINNET, rpcUrl: MAINNET_RPC_URL, passphrase: Networks.PUBLIC }
    : null,
};

/** Which feed carries which currency (CLP and TRY are only on mainnet). */
export const CURRENCY_FEED: Record<string, Feed["name"]> = {
  BRL: "testnet",
  MXN: "testnet",
  ARS: "testnet",
  EUR: "testnet",
  CLP: "mainnet",
  TRY: "mainnet",
};

export const MAX_PRICE_AGE_S = 15 * 60;
const CACHE_MS = 5 * 60 * 1000;

const servers = new Map<string, rpc.Server>();
const server = (url: string) => {
  let s = servers.get(url);
  if (!s) servers.set(url, (s = new rpc.Server(url)));
  return s;
};

/** Simulate a read-only call. Any random unfunded account works as the source. */
export async function readContract(feed: Feed, fn: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const source = new Account(Keypair.random().publicKey(), "0");
  const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase: feed.passphrase })
    .addOperation(new Contract(feed.contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server(feed.rpcUrl).simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`reflector ${feed.name}.${fn}: ${sim.error}`);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error(`reflector ${feed.name}.${fn}: no result`);
  return scValToNative(sim.result.retval);
}

export const otherAsset = (symbol: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);

export interface FxSnapshot {
  currency: string;
  /** Units of `currency` per 1 USD (what the UI multiplies USDC by). */
  rate: number;
  /** Raw feed price: USD per 1 unit of `currency`, scaled by 10^decimals. */
  rawPrice: string;
  decimals: number;
  /** Feed timestamp, unix seconds. */
  timestamp: number;
  feed: string;
}

/** Pure conversion math, unit-tested: price is USD per unit of currency, scaled by 10^decimals. */
export function rateFromPrice(rawPrice: bigint, decimals: number): number {
  if (rawPrice <= 0n) throw new Error("non-positive price");
  // rate = 10^decimals / rawPrice. Do it in bigint with 12 extra digits, then to float for display.
  const extra = 12n;
  const scaled = (10n ** (BigInt(decimals) + extra)) / rawPrice;
  return Number(scaled) / 10 ** Number(extra);
}

const decimalsCache = new Map<string, number>();
const priceCache = new Map<string, { at: number; snap: FxSnapshot }>();

export async function fxSnapshot(currency: string, now = Date.now()): Promise<FxSnapshot> {
  const cur = currency.toUpperCase();
  const feedName = CURRENCY_FEED[cur];
  if (!feedName) throw new Error(`unsupported currency ${cur}`);
  const feed = FEEDS[feedName];
  if (!feed) throw new Error(`${cur} needs the mainnet feed; set MAINNET_RPC_URL`);

  const hit = priceCache.get(cur);
  if (hit && now - hit.at < CACHE_MS) return hit.snap;

  let decimals = decimalsCache.get(feed.contractId);
  if (decimals === undefined) {
    decimals = Number(await readContract(feed, "decimals"));
    decimalsCache.set(feed.contractId, decimals);
  }
  const pd = (await readContract(feed, "lastprice", otherAsset(cur))) as { price: bigint; timestamp: bigint } | undefined;
  if (!pd) throw new Error(`no ${cur} price on the ${feed.name} feed`);
  const timestamp = Number(pd.timestamp);
  const age = Math.floor(now / 1000) - timestamp;
  if (age > MAX_PRICE_AGE_S) throw new Error(`${cur} price is stale (${age}s old)`);

  const snap: FxSnapshot = {
    currency: cur,
    rate: rateFromPrice(pd.price, decimals),
    rawPrice: pd.price.toString(),
    decimals,
    timestamp,
    feed: `${feed.name}:${feed.contractId}`,
  };
  priceCache.set(cur, { at: now, snap });
  return snap;
}
