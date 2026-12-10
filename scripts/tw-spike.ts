/**
 * Day-1 risk spike: one Trustless Work V2 single-release escrow, end to end on testnet:
 *   deploy (platform) → fund (buyer) → deliver with evidence (seller) → approve-and-release (buyer)
 * then checks every party's USDC balance moved by exactly the expected amount.
 *
 * Buyer = treasury, seller = translator. Needs TW_API_KEY in .env and `pnpm setup-accounts` done.
 */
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
  releaseSplit,
  signXdr,
  toApiNumber,
  toStroops,
  TwClient,
  TwError,
  txHashHex,
  USDC_SAC,
  waitForTx,
  type UnsignedTx,
} from "@gremio/core";
import { keypair, log, requireEnv } from "./lib/env.js";

const AMOUNT = toStroops(process.env.SPIKE_AMOUNT ?? "1");
const tw = new TwClient(requireEnv("TW_API_KEY"));

const k = {
  platform: keypair("platform"),
  admin: keypair("admin"),
  arbiter: keypair("arbiter"),
  buyer: keypair("treasury"),
  seller: keypair("translator"),
};

/** build → verify → sign → relay through TW → confirm on Soroban RPC. */
async function run(label: string, signer: Keypair, build: () => Promise<UnsignedTx>) {
  log.step(label);
  const t0 = Date.now();
  const u = await build();
  // What our relay will check later: TW's txHash is the hash of the XDR it gave us,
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

async function usdc(addr: string) {
  return (await balances(addr)).usdc ?? 0n;
}

async function waitEscrowBalance(contractId: string, want: bigint, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const [b] = await tw.balances([contractId]);
    if (b && toStroops(b.balance) === want) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`escrow ${contractId} never reached balance ${fromStroops(want)}`);
}

try {
  log.step("TW health");
  log.info(JSON.stringify(await tw.health()).slice(0, 200));

  const before = {
    buyer: await usdc(k.buyer.publicKey()),
    seller: await usdc(k.seller.publicKey()),
    platform: await usdc(k.platform.publicKey()),
  };
  log.info(`before: buyer ${fromStroops(before.buyer)}, seller ${fromStroops(before.seller)}, platform ${fromStroops(before.platform)}`);

  const orderId = `spike-${Date.now()}`;
  const brief = "Translate 'hello, world' to Spanish.";
  const roles = buildRoles({
    buyer: k.buyer.publicKey(),
    seller: k.seller.publicKey(),
    platform: k.platform.publicKey(),
    admin: k.admin.publicKey(),
    arbiter: k.arbiter.publicKey(),
  });

  // 1. deploy, signed and paid for by the platform
  const dep = await run("deploy", k.platform, () =>
    tw.deploy({
      signer: k.platform.publicKey(),
      engagementId: `${orderId}:${orderId}`,
      title: "Gremio spike: Translator",
      description: JSON.stringify({ briefSha256: createHash("sha256").update(brief).digest("hex"), parent: null }),
      roles,
      amount: toApiNumber(AMOUNT),
      platformFee: bpsToPercent(PLATFORM_FEE_BPS),
      milestones: [{ description: "Deliver: Translator", status: "pending", approvalsTarget: 1 }],
      trustline: { contractId: USDC_SAC },
    }),
  );
  const contractId = dep.send?.contractId ?? dep.u.contractId;
  if (!contractId) throw new Error("no contractId from deploy");
  log.ok(`escrow ${contractId} ${explorerContract(contractId)}`);

  // 2. fund, signed by the buyer
  await run("fund", k.buyer, () =>
    tw.fund({ contractId, signer: k.buyer.publicKey(), amount: toApiNumber(AMOUNT) }),
  );
  await waitEscrowBalance(contractId, AMOUNT);
  log.ok(`escrow holds ${fromStroops(AMOUNT)} USDC (live balance)`);

  // 3. deliver, signed by the seller, with the deliverable hash as evidence
  const deliverable = "hola, mundo";
  const sha = createHash("sha256").update(deliverable).digest("hex");
  const evidence = JSON.stringify({ sha256: sha, url: `/d/${sha}` });
  await run("deliver (change-milestone-status)", k.seller, () =>
    tw.changeMilestoneStatus({
      contractId,
      serviceProvider: k.seller.publicKey(),
      updates: [{ index: 0, newStatus: "completed", newEvidence: evidence }],
    }),
  );

  // 4. approve + release in one tx, signed by the buyer
  await run("approve-and-release", k.buyer, () =>
    tw.approveAndRelease({ contractId, signer: k.buyer.publicKey(), milestoneIndexes: [0] }),
  );
  await waitEscrowBalance(contractId, 0n);
  log.ok("escrow balance is 0");

  // 5. balances moved by exactly the expected amounts
  log.step("balance check");
  const split = releaseSplit(AMOUNT);
  const after = {
    buyer: await usdc(k.buyer.publicKey()),
    seller: await usdc(k.seller.publicKey()),
    platform: await usdc(k.platform.publicKey()),
  };
  const checks: [string, bigint, bigint][] = [
    ["buyer", after.buyer - before.buyer, -AMOUNT],
    ["seller", after.seller - before.seller, split.sellerNet],
    ["platform", after.platform - before.platform, split.platformFee],
  ];
  let ok = true;
  for (const [who, got, want] of checks) {
    const pass = got === want;
    ok &&= pass;
    (pass ? log.ok : log.warn)(`${who}: ${fromStroops(got)} (expected ${fromStroops(want)})`);
  }

  // 6. on-chain evidence matches the deliverable hash
  try {
    const view = await tw.getEscrow(contractId);
    const ev = view.milestones[0]?.evidence ?? "";
    const evOk = ev.includes(sha);
    ok &&= evOk;
    (evOk ? log.ok : log.warn)(`on-chain evidence ${evOk ? "matches" : "DOES NOT match"} sha256 ${sha.slice(0, 12)}…; released=${view.released}`);
  } catch (e) {
    log.warn(`getEscrow failed: ${(e as Error).message}`);
  }

  console.log(ok ? "\n\x1b[1;32mSPIKE PASSED\x1b[0m" : "\n\x1b[1;31mSPIKE FINISHED WITH MISMATCHES\x1b[0m");
  console.log(`escrow: ${explorerContract(contractId)}`);
  process.exit(ok ? 0 : 1);
} catch (e) {
  if (e instanceof TwError) console.error(`\n✗ ${e.message}`, e.extensions ?? "");
  else console.error("\n✗", e);
  process.exit(1);
}
