import { Keypair } from "@stellar/stellar-sdk";
import type { ServerKeys } from "./deps.js";
import type { HouseKeys } from "./seed.js";

export interface Config {
  twApiKey: string;
  openRouterApiKey: string | undefined;
  keys: ServerKeys;
  /** House agents sign their own requests and transactions. */
  house: HouseKeys;
}

/**
 * Reads Worker secrets (locally: apps/server/.dev.vars, written by `pnpm --filter @gremio/server dev:vars`).
 * Same variable names scripts/lib/env.ts writes when `pnpm setup-accounts` creates the keys.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is missing (see .env.example; run \`pnpm setup-accounts\`)`);
    return v;
  };
  const kp = (name: string) => Keypair.fromSecret(need(`GREMIO_${name}_SECRET`));
  return {
    twApiKey: need("TW_API_KEY"),
    openRouterApiKey: env.OPENROUTER_API_KEY || undefined,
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
