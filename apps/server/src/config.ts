import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { Keypair } from "@stellar/stellar-sdk";
import type { ServerKeys } from "./deps.js";
import type { HouseAddresses } from "./seed.js";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export interface Config {
  port: number;
  dbPath: string;
  twApiKey: string;
  keys: ServerKeys;
  house: HouseAddresses;
}

/** Same variable names scripts/lib/env.ts writes when `pnpm setup-accounts` creates the keys. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env) loadDotenv({ path: resolve(REPO_ROOT, ".env"), quiet: true });
  const need = (name: string) => {
    const v = env[name];
    if (!v) throw new Error(`${name} is missing (see .env.example; run \`pnpm setup-accounts\`)`);
    return v;
  };
  const kp = (name: string) => Keypair.fromSecret(need(`GREMIO_${name}_SECRET`));
  return {
    port: Number(env.PORT ?? 8787),
    dbPath: env.DB_PATH ?? resolve(REPO_ROOT, "data/gremio.sqlite"),
    twApiKey: need("TW_API_KEY"),
    keys: {
      platform: kp("PLATFORM"),
      admin: kp("ADMIN").publicKey(),
      arbiter: kp("ARBITER").publicKey(),
      treasury: kp("TREASURY"),
    },
    house: {
      marketBrief: kp("MARKET_BRIEF").publicKey(),
      researcher: kp("RESEARCHER").publicKey(),
      translator: kp("TRANSLATOR").publicKey(),
      factChecker: kp("FACT_CHECKER").publicKey(),
    },
  };
}
