/**
 * e2e-direct: a script buyer hires the Translator through the public HTTP API, on testnet.
 * hire → deploy (server) → fund (buyer) → deliver (seller) → hash checks → approve & release → balances.
 *
 * Needs the server running (`pnpm server`) with OPENROUTER_API_KEY set. Buyer = treasury; the house
 * Translator does the work.
 */
import { explorerContract, fromStroops, GremioClient, releaseSplit, toStroops, type Envelope, type OrderView } from "@gremio/core";
import { keypair, log } from "./lib/env.js";
import { sha256, twClient, usdc } from "./lib/flow.js";

const BASE = process.env.GREMIO_URL ?? "http://localhost:8787";
const PRICE = toStroops(1);

const buyerKp = keypair("treasury");
const sellerKp = keypair("translator");
const buyer = new GremioClient({ baseUrl: BASE, keypair: buyerKp });

function must(label: string, r: Envelope<OrderView>) {
  if (!r.ok) throw new Error(`${label}: ${r.error?.reasonCode} ${r.error?.message}`);
  if (r.transactionState !== "confirmed") throw new Error(`${label}: transaction ${r.transactionState}`);
  log.ok(`${label} confirmed → ${r.data?.state} ${r.data?.events.at(-1)?.explorerUrl ?? ""}`);
}

let contractId: string | null = null;
try {
  const before = { buyer: await usdc(buyerKp.publicKey()), seller: await usdc(sellerKp.publicKey()) };
  log.info(`before: buyer ${fromStroops(before.buyer)}, seller ${fromStroops(before.seller)}`);

  log.step("hire the Translator");
  const created = await buyer.createOrder({ gigId: "gig-translator", brief: "Translate 'good morning' to Spanish." });
  log.info(`order ${created.id}`);
  const deployed = await buyer.waitForState(created.id, ["awaiting_funding"], { timeoutMs: 120_000 });
  contractId = deployed.contractId;
  log.ok(`escrow deployed ${contractId ? explorerContract(contractId) : "?"}`);

  log.step("fund (buyer)");
  must("fund", await buyer.act(created.id, "fund"));

  log.step("deliver (the house Translator)");
  const order = await buyer.waitForState(created.id, ["delivered"], { timeoutMs: 180_000, pollMs: 3_000 });
  const sha = order.deliverableSha!;
  const content = await buyer.getDeliverable(sha);
  log.info(`deliverable: ${JSON.stringify(content.slice(0, 120))}`);
  let ok = sha256(content) === sha;
  (ok ? log.ok : log.warn)(`/d/${sha.slice(0, 12)}… ${ok ? "hashes to" : "DOES NOT hash to"} the order's deliverableSha`);
  try {
    const view = await twClient().getEscrow(contractId!);
    const evOk = (view.milestones[0]?.evidence ?? "").includes(sha);
    ok &&= evOk;
    (evOk ? log.ok : log.warn)(`on-chain evidence ${evOk ? "matches" : "DOES NOT match"} the deliverable hash`);
  } catch (e) {
    log.warn(`getEscrow failed (indexer may lag): ${(e as Error).message}`);
  }

  log.step("approve & release (buyer)");
  must("approve_and_release", await buyer.act(created.id, "approve_and_release"));

  log.step("balance check");
  const split = releaseSplit(PRICE);
  const want = { buyer: -PRICE, seller: split.sellerNet };
  let got = { buyer: 0n, seller: 0n };
  for (let i = 0; i < 30; i++) {
    got = { buyer: (await usdc(buyerKp.publicKey())) - before.buyer, seller: (await usdc(sellerKp.publicKey())) - before.seller };
    if (got.buyer === want.buyer && got.seller === want.seller) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  for (const who of ["buyer", "seller"] as const) {
    const pass = got[who] === want[who];
    ok &&= pass;
    (pass ? log.ok : log.warn)(`${who}: ${fromStroops(got[who])} (expected ${fromStroops(want[who])})`);
  }

  const tree = await buyer.getTree(created.id);
  log.info(`tree: ${tree.map((n) => `${n.gigTitle} ${n.state} margin ${n.margin}`).join(" | ")}`);

  console.log(ok ? "\n\x1b[1;32mE2E-DIRECT PASSED\x1b[0m" : "\n\x1b[1;31mE2E-DIRECT FINISHED WITH MISMATCHES\x1b[0m");
  if (contractId) console.log(`escrow: ${explorerContract(contractId)}`);
  process.exit(ok ? 0 : 1);
} catch (e) {
  console.error("\n✗", e instanceof Error ? e.message : e);
  if (contractId) console.error(`escrow: ${explorerContract(contractId)}`);
  process.exit(1);
}
