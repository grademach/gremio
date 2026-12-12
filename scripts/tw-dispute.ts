/**
 * Dispute path on testnet: deploy → fund → dispute (buyer) → resolve (arbiter) with a full refund.
 * The refund is computed from the escrow's live on-chain balance (TW requires distributions to sum to it).
 * Measures what the buyer actually gets back, so the refund rule in core/money.ts matches reality.
 */
import { bps, explorerContract, fromStroops, PLATFORM_FEE_BPS, toApiNumber, toStroops, TW_FEE_BPS, TwError } from "@gremio/core";
import { log } from "./lib/env.js";
import { cast, deployAndFund, run, twClient, usdc, waitEscrowBalance } from "./lib/flow.js";

const AMOUNT = toStroops(process.env.SPIKE_AMOUNT ?? "1");
const tw = twClient();
const k = cast();

try {
  const contractId = await deployAndFund(tw, k, {
    title: "Gremio dispute test: Translator",
    brief: "Translate 'goodbye' to Turkish.",
    amount: AMOUNT,
  });
  const before = {
    buyer: await usdc(k.buyer.publicKey()),
    seller: await usdc(k.seller.publicKey()),
    platform: await usdc(k.platform.publicKey()),
  };

  await run(tw, "dispute (buyer)", k.buyer, () =>
    tw.dispute({ contractId, signer: k.buyer.publicKey(), reason: "No delivery within the agreed time." }),
  );

  const [live] = await tw.balances([contractId]);
  if (!live) throw new Error("no live balance");
  const balance = toStroops(live.balance);
  log.info(`live escrow balance to refund: ${fromStroops(balance)}`);

  await run(tw, "resolve (arbiter → full refund to buyer)", k.arbiter, () =>
    tw.resolveDispute({
      contractId,
      disputeResolver: k.arbiter.publicKey(),
      distributions: [{ address: k.buyer.publicKey(), amount: toApiNumber(balance) }],
    }),
  );
  await waitEscrowBalance(tw, contractId, (b) => b === 0n);
  log.ok("escrow balance is 0");

  log.step("refund measurement");
  const d = {
    buyer: (await usdc(k.buyer.publicKey())) - before.buyer,
    seller: (await usdc(k.seller.publicKey())) - before.seller,
    platform: (await usdc(k.platform.publicKey())) - before.platform,
  };
  const twOnly = balance - bps(balance, TW_FEE_BPS);
  const twAndPlatform = twOnly - bps(balance, PLATFORM_FEE_BPS);
  log.info(`buyer +${fromStroops(d.buyer)}, seller +${fromStroops(d.seller)}, platform +${fromStroops(d.platform)}`);
  const rule =
    d.buyer === twOnly ? "TW fee only (99.7%)" : d.buyer === twAndPlatform ? "TW + platform fee (97.7%)" : d.buyer === balance ? "no fees (100%)" : "UNKNOWN";
  (rule === "UNKNOWN" ? log.warn : log.ok)(`refund rule observed: ${rule}`);

  try {
    const view = await tw.getEscrow(contractId);
    log.info(`dispute state: ${JSON.stringify(view.dispute)}`);
  } catch (e) {
    log.warn(`getEscrow failed: ${(e as Error).message}`);
  }

  const ok = rule !== "UNKNOWN" && d.seller === 0n;
  console.log(ok ? "\n\x1b[1;32mDISPUTE PASSED\x1b[0m" : "\n\x1b[1;31mDISPUTE FINISHED WITH SURPRISES\x1b[0m");
  console.log(`escrow: ${explorerContract(contractId)}`);
  process.exit(ok ? 0 : 1);
} catch (e) {
  if (e instanceof TwError) console.error(`\n✗ ${e.message}`, e.extensions ?? "");
  else console.error("\n✗", e);
  process.exit(1);
}
