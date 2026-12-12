/**
 * Day-1 risk spike: one Trustless Work V2 single-release escrow, end to end on testnet:
 *   deploy (platform) → fund (buyer) → deliver with evidence (seller) → approve-and-release (buyer)
 * then checks every party's USDC balance moved by exactly the expected amount.
 *
 * Buyer = treasury, seller = translator. Needs TW_API_KEY in .env and `pnpm setup-accounts` done.
 */
import { explorerContract, fromStroops, releaseSplit, toStroops, TwError } from "@gremio/core";
import { log } from "./lib/env.js";
import { cast, deployAndFund, run, sha256, twClient, usdc, waitEscrowBalance } from "./lib/flow.js";

const AMOUNT = toStroops(process.env.SPIKE_AMOUNT ?? "1");
const tw = twClient();
const k = cast();

try {
  const before = {
    buyer: await usdc(k.buyer.publicKey()),
    seller: await usdc(k.seller.publicKey()),
    platform: await usdc(k.platform.publicKey()),
  };
  log.info(`before: buyer ${fromStroops(before.buyer)}, seller ${fromStroops(before.seller)}, platform ${fromStroops(before.platform)}`);

  const contractId = await deployAndFund(tw, k, {
    title: "Gremio spike: Translator",
    brief: "Translate 'hello, world' to Spanish.",
    amount: AMOUNT,
  });

  // deliver, signed by the seller, with the deliverable hash as evidence
  const sha = sha256("hola, mundo");
  await run(tw, "deliver (change-milestone-status)", k.seller, () =>
    tw.changeMilestoneStatus({
      contractId,
      serviceProvider: k.seller.publicKey(),
      updates: [{ index: 0, newStatus: "completed", newEvidence: JSON.stringify({ sha256: sha, url: `/d/${sha}` }) }],
    }),
  );

  // approve + release in one tx, signed by the buyer
  await run(tw, "approve-and-release", k.buyer, () =>
    tw.approveAndRelease({ contractId, signer: k.buyer.publicKey(), milestoneIndexes: [0] }),
  );
  await waitEscrowBalance(tw, contractId, (b) => b === 0n);
  log.ok("escrow balance is 0");

  log.step("balance check");
  const split = releaseSplit(AMOUNT);
  const after = {
    buyer: await usdc(k.buyer.publicKey()),
    seller: await usdc(k.seller.publicKey()),
    platform: await usdc(k.platform.publicKey()),
  };
  let ok = true;
  for (const [who, got, want] of [
    ["buyer", after.buyer - before.buyer, -AMOUNT],
    ["seller", after.seller - before.seller, split.sellerNet],
    ["platform", after.platform - before.platform, split.platformFee],
  ] as const) {
    const pass = got === want;
    ok &&= pass;
    (pass ? log.ok : log.warn)(`${who}: ${fromStroops(got)} (expected ${fromStroops(want)})`);
  }

  try {
    const view = await tw.getEscrow(contractId);
    const evOk = (view.milestones[0]?.evidence ?? "").includes(sha);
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
