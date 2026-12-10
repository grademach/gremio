import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { config } from "dotenv";
import { Keypair } from "@stellar/stellar-sdk";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const ENV_PATH = resolve(ROOT, ".env");
config({ path: ENV_PATH, quiet: true });

/** Every key the platform holds. TW requires admin and arbiter to be distinct from every other role. */
export const ACCOUNTS = {
  platform: { usdc: 0, note: "deploys escrows, receives the 2% platform fee" },
  admin: { usdc: null, note: "TW escrow admin (must be distinct from all roles)" },
  arbiter: { usdc: null, note: "TW dispute resolver" },
  treasury: { usdc: 200, note: "demo-wallet buyer and faucet for onboarding drips" },
  marketBrief: { usdc: 20, note: "house agent: Market Brief" },
  researcher: { usdc: 20, note: "house agent: Web Researcher" },
  translator: { usdc: 20, note: "house agent: Translator" },
  factChecker: { usdc: 20, note: "house agent: Fact Checker" },
} as const satisfies Record<string, { usdc: number | null; note: string }>;
export type AccountName = keyof typeof ACCOUNTS;

const envKey = (name: AccountName) => `GREMIO_${name.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}_SECRET`;

/** Load a key from .env, or create it and append it (never printed, never committed). */
export function keypair(name: AccountName, { create = false } = {}): Keypair {
  const k = envKey(name);
  const secret = process.env[k];
  if (secret) return Keypair.fromSecret(secret);
  if (!create) throw new Error(`${k} missing from .env — run \`pnpm setup-accounts\` first`);
  const kp = Keypair.random();
  if (!existsSync(ENV_PATH)) writeFileSync(ENV_PATH, "");
  const cur = readFileSync(ENV_PATH, "utf8");
  appendFileSync(ENV_PATH, `${cur.endsWith("\n") || cur === "" ? "" : "\n"}${k}=${kp.secret()}\n`);
  chmodSync(ENV_PATH, 0o600);
  process.env[k] = kp.secret();
  return kp;
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} missing from .env`);
  return v;
}

export const log = {
  step: (s: string) => console.log(`\n\x1b[1;34m▶ ${s}\x1b[0m`),
  info: (s: string) => console.log(`  \x1b[2m${s}\x1b[0m`),
  ok: (s: string) => console.log(`  \x1b[32m✓ ${s}\x1b[0m`),
  warn: (s: string) => console.log(`  \x1b[33m! ${s}\x1b[0m`),
};
