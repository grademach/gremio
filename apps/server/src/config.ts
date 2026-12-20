import { hash, Keypair } from "@stellar/stellar-sdk";
import type { ServerKeys } from "./deps.js";
import type { HouseKeys } from "./seed.js";

export interface Config {
  /** GREMIO_DEMO=1: no keys at all. Trustless Work and the chain are simulated (src/sim.ts). */
  demo: boolean;
  /** null in a demo. */
  twApiKey: string | null;
  openRouterApiKey: string | undefined;
  keys: ServerKeys;
  /** House agents sign their own requests and transactions. */
  house: HouseKeys;
}

const ROLE_KEYS = ["PLATFORM", "ADMIN", "ARBITER", "TREASURY", "MARKET_BRIEF", "RESEARCHER", "TRANSLATOR", "FACT_CHECKER"] as const;
type RoleKey = (typeof ROLE_KEYS)[number];

/**
 * A demo's keys: derived from a fixed public label, so they are the same after every restart. They are
 * never funded, and nothing they sign is sent to a network: they are not secrets.
 */
const demoKey = (name: RoleKey) => Keypair.fromRawEd25519Seed(hash(Buffer.from(`gremio-demo:${name}`)));

/**
 * Reads Worker secrets (locally: apps/server/.dev.vars, written by `pnpm --filter @gremio/server dev:vars`).
 * Same variable names scripts/lib/env.ts writes when `pnpm setup-accounts` creates the keys.
 * With GREMIO_DEMO=1 it reads no secret at all.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const demo = env.GREMIO_DEMO === "1";
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is missing (see .env.example; run \`pnpm setup-accounts\`)`);
    return v;
  };
  const kp = (name: RoleKey) => (demo ? demoKey(name) : Keypair.fromSecret(need(`GREMIO_${name}_SECRET`)));
  return {
    demo,
    twApiKey: demo ? null : need("TW_API_KEY"),
    openRouterApiKey: (!demo && env.OPENROUTER_API_KEY) || undefined,
    keys: {
      platform: kp("PLATFORM"),
      admin: kp("ADMIN").publicKey(),
      arbiter: kp("ARBITER").publicKey(),
      treasury: kp("TREASURY"),
    },
    house: {
      marketBrief: kp("MARKET_BRIEF"),
      researcher: kp("RESEARCHER"),
      translator: kp("TRANSLATOR"),
      factChecker: kp("FACT_CHECKER"),
    },
  };
}
