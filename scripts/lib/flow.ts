import { createHash } from "node:crypto";
import type { Keypair } from "@stellar/stellar-sdk";
import {
  balances,
  bpsToPercent,
  buildRoles,
  explorerContract,
  explorerTx,
  fromStroops,
  parseTx,
  PLATFORM_FEE_BPS,
  signXdr,
  toApiNumber,
  toStroops,
  TwClient,
  txHashHex,
  USDC_SAC,
  waitForTx,
  type Stroops,
  type UnsignedTx,
} from "@gremio/core";
import { keypair, log, requireEnv } from "./env.js";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function twClient() {
  return new TwClient(requireEnv("TW_API_KEY"));
}

/** The fixed cast for testnet scripts: treasury buys from the translator. */
export function cast() {
  return {
    platform: keypair("platform"),
    admin: keypair("admin"),
    arbiter: keypair("arbiter"),
    buyer: keypair("treasury"),
    seller: keypair("translator"),
  };
}
export type Cast = ReturnType<typeof cast>;

/** build → verify → sign → relay through TW → confirm on Soroban RPC. */
export async function run(tw: TwClient, label: string, signer: Keypair, build: () => Promise<UnsignedTx>) {
  log.step(label);
  const t0 = Date.now();
  const u = await build();
  // What the server relay will check: TW's txHash is the hash of the XDR it gave us,
  // and the tx source is the expected signer.
  const localHash = txHashHex(u.unsignedXdr);
  if (u.txHash !== localHash) log.warn(`TW txHash ${u.txHash} != local ${localHash}`);
  const src = parseTx(u.unsignedXdr).source;
  if (src !== signer.publicKey()) throw new Error(`tx source ${src} is not the expected signer ${signer.publicKey()}`);
  log.info(`built in ${Date.now() - t0}ms, hash ${localHash.slice(0, 12)}…`);

  const signed = signXdr(u.unsignedXdr, signer);
  let send;
  try {
    send = await tw.send(signed);
  } catch (e) {
    // TW may time out after the tx actually landed: RPC is the truth.
    log.warn(`send-transaction failed (${(e as Error).message}); checking RPC before giving up`);
  }
  if (send?.code) log.info(`TW: ${send.code}`);
  const out = await waitForTx(localHash);
  if (out.status !== "SUCCESS") throw new Error(`${label}: tx ${out.status} ${JSON.stringify(out)}`);
  log.ok(`${label} confirmed in ledger ${out.ledger} (${Date.now() - t0}ms) ${explorerTx(localHash)}`);
  return { u, send };
}

export async function usdc(addr: string): Promise<Stroops> {
  return (await balances(addr)).usdc ?? 0n;
}

/** Poll TW's live escrow-balances read until it equals `want`. Returns the final balance. */
export async function waitEscrowBalance(tw: TwClient, contractId: string, want: (b: Stroops) => boolean, tries = 20) {
  let last: Stroops | undefined;
  for (let i = 0; i < tries; i++) {
    const [b] = await tw.balances([contractId]);
    if (b) {
      last = toStroops(b.balance);
      if (want(last)) return last;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`escrow ${contractId} balance never matched (last ${last === undefined ? "?" : fromStroops(last)})`);
}

/** Deploy (platform) + fund (buyer) one single-release escrow. */
export async function deployAndFund(tw: TwClient, k: Cast, opts: { title: string; brief: string; amount: Stroops }) {
  const orderId = `script-${Date.now()}`;
  const roles = buildRoles({
    buyer: k.buyer.publicKey(),
    seller: k.seller.publicKey(),
    platform: k.platform.publicKey(),
    admin: k.admin.publicKey(),
    arbiter: k.arbiter.publicKey(),
  });
  const dep = await run(tw, "deploy", k.platform, () =>
    tw.deploy({
      signer: k.platform.publicKey(),
      engagementId: `${orderId}:${orderId}`,
      title: opts.title,
      description: JSON.stringify({ briefSha256: sha256(opts.brief), parent: null }),
      roles,
      amount: toApiNumber(opts.amount),
      platformFee: bpsToPercent(PLATFORM_FEE_BPS),
      milestones: [{ description: `Deliver: ${opts.title}`, status: "pending", approvalsTarget: 1 }],
      trustline: { contractId: USDC_SAC },
    }),
  );
  const contractId = dep.send?.contractId ?? dep.u.contractId;
  if (!contractId) throw new Error("no contractId from deploy");
  log.ok(`escrow ${contractId} ${explorerContract(contractId)}`);

  await run(tw, "fund", k.buyer, () =>
    tw.fund({ contractId, signer: k.buyer.publicKey(), amount: toApiNumber(opts.amount) }),
  );
  await waitEscrowBalance(tw, contractId, (b) => b === opts.amount);
  log.ok(`escrow holds ${fromStroops(opts.amount)} USDC (live balance)`);
  return contractId;
}
