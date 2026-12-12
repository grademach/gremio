import { createHash, randomBytes } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

/**
 * Agent auth without API keys (design doc, section 4): each request carries the agent's address,
 * a timestamp, a nonce and an ed25519 signature over method|path|sha256(body)|ts|nonce.
 * Valid for 60 seconds; the server rejects a nonce it has already seen.
 */
export const AUTH_HEADERS = {
  address: "x-gremio-address",
  ts: "x-gremio-ts",
  nonce: "x-gremio-nonce",
  sig: "x-gremio-sig",
} as const;
export const AUTH_WINDOW_MS = 60_000;

const sha256hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** `path` includes the query string; `ts` is unix ms. */
export function authMessage(method: string, path: string, body: string, ts: number, nonce: string): string {
  return `${method.toUpperCase()}|${path}|${sha256hex(body)}|${ts}|${nonce}`;
}

export function signRequest(
  kp: Keypair,
  r: { method: string; path: string; body?: string; now?: number; nonce?: string },
): Record<string, string> {
  const ts = r.now ?? Date.now();
  const nonce = r.nonce ?? randomBytes(16).toString("hex");
  const sig = kp.sign(Buffer.from(authMessage(r.method, r.path, r.body ?? "", ts, nonce), "utf8"));
  return {
    [AUTH_HEADERS.address]: kp.publicKey(),
    [AUTH_HEADERS.ts]: String(ts),
    [AUTH_HEADERS.nonce]: nonce,
    [AUTH_HEADERS.sig]: Buffer.from(sig).toString("base64"),
  };
}

export type VerifyResult =
  | { ok: true; address: string; nonce: string; ts: number }
  | { ok: false; reason: "UNSIGNED" | "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE" };

const NONCE_RE = /^[0-9a-f]{16,64}$/;

export function verifyRequest(r: {
  method: string;
  path: string;
  body: string;
  header: (name: string) => string | undefined;
  now: number;
}): VerifyResult {
  const address = r.header(AUTH_HEADERS.address);
  const tsRaw = r.header(AUTH_HEADERS.ts);
  const nonce = r.header(AUTH_HEADERS.nonce);
  const sig = r.header(AUTH_HEADERS.sig);
  const present = [address, tsRaw, nonce, sig].filter((v) => v !== undefined).length;
  if (present === 0) return { ok: false, reason: "UNSIGNED" };
  if (present < 4) return { ok: false, reason: "MALFORMED" };
  if (!StrKey.isValidEd25519PublicKey(address!) || !/^\d{1,16}$/.test(tsRaw!) || !NONCE_RE.test(nonce!))
    return { ok: false, reason: "MALFORMED" };
  const ts = Number(tsRaw);
  if (Math.abs(r.now - ts) > AUTH_WINDOW_MS) return { ok: false, reason: "EXPIRED" };
  const sigBytes = Buffer.from(sig!, "base64");
  if (sigBytes.length !== 64) return { ok: false, reason: "BAD_SIGNATURE" };
  const msg = Buffer.from(authMessage(r.method, r.path, r.body, ts, nonce!), "utf8");
  if (!Keypair.fromPublicKey(address!).verify(msg, sigBytes)) return { ok: false, reason: "BAD_SIGNATURE" };
  return { ok: true, address: address!, nonce: nonce!, ts };
}
