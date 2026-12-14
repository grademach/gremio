import type { Keypair } from "@stellar/stellar-sdk";
import type { Balances, TwClient, TxOutcome } from "@gremio/core";
import type { Db } from "./db/client.js";
import type { KeyedMutex } from "./services/locks.js";

/** Everything a service touches outside its own code. Tests pass fakes; the Marketplace Durable Object passes the real things. */
export type TwPort = Pick<TwClient, "deploy" | "fund" | "changeMilestoneStatus" | "approveAndRelease" | "dispute" | "send" | "getEscrow">;

export interface ChainPort {
  balances(address: string): Promise<Balances>;
  waitForTx(hash: string, timeoutMs?: number): Promise<TxOutcome>;
}

export interface ServerKeys {
  /** Deploys escrows (pays the XLM) and receives the platform fee. */
  platform: Keypair;
  /** TW escrow admin address. */
  admin: string;
  /** TW dispute resolver address. */
  arbiter: string;
  /** Demo-wallet buyer and faucet. */
  treasury: Keypair;
}

export interface Deps {
  db: Db;
  tw: TwPort;
  chain: ChainPort;
  keys: ServerKeys;
  now: () => number;
  /** One FIFO lock per key: the platform address for deploys, `order:<id>` for prepare/submit/jobs. */
  mutex: KeyedMutex;
  /** Work is pending (a deploy, an expiry, a confirming tx): run a tick soon. */
  wake: () => void;
}
