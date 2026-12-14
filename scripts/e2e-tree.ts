/**
 * e2e-tree: a script buyer hires Market Brief through the public HTTP API, on testnet. Market Brief
 * subcontracts the Web Researcher and the Translator, so one hire grows a tree of 3 escrows.
 * hire → fund → (agents work) → hash checks on every node → approve & release → balances.
 *
 * Needs the server running (`pnpm server`) with OPENROUTER_API_KEY set. Buyer = treasury.
 */
import { explorerContract, fromStroops, GremioClient, releaseSplit, toStroops, type Stroops, type TreeNode } from "@gremio/core";
import { keypair, log, type AccountName } from "./lib/env.js";
import { sha256, twClient, usdc } from "./lib/flow.js";

const BASE = process.env.GREMIO_URL ?? "http://localhost:8787";
const BRIEF = process.env.BRIEF ?? "Launch brief for a personal budgeting app entering Chile. Write it in Spanish.";
const WORK_TIMEOUT_MS = 15 * 60_000;

const buyerKp = keypair("treasury");
const buyer = new GremioClient({ baseUrl: BASE, keypair: buyerKp });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const net = (usd: number) => releaseSplit(toStroops(usd)).sellerNet;

/** Who should gain or lose what once every escrow is released. */
const WANT: [AccountName, Stroops][] = [
  ["treasury", -toStroops(6)],
  ["marketBrief", net(6) - toStroops(3)],
  ["researcher", net(2)],
  ["translator", net(1)],
];

const show = (tree: TreeNode[]) =>
  tree.map((n) => `${"  ".repeat(n.depth - 1)}${n.sellerName} ${n.price} USDC: ${n.state}${n.explorerUrl ? ` ${n.explorerUrl}` : ""}`).join("\n  ");

let rootId: string | null = null;
try {
  const addr = Object.fromEntries(WANT.map(([n]) => [n, keypair(n).publicKey()])) as Record<AccountName, string>;
  const before = Object.fromEntries(await Promise.all(WANT.map(async ([n]) => [n, await usdc(addr[n])]))) as Record<AccountName, Stroops>;
  log.info(`before: ${WANT.map(([n]) => `${n} ${fromStroops(before[n])}`).join(", ")}`);

  log.step("hire Market Brief");
  const created = await buyer.createOrder({ gigId: "gig-market-brief", brief: BRIEF });
  rootId = created.id;
  log.info(`order ${rootId}`);
  await buyer.waitForState(rootId, ["awaiting_funding"], { timeoutMs: 120_000 });

  log.step("fund (buyer)");
  const f = await buyer.act(rootId, "fund");
  if (!f.ok || f.transactionState !== "confirmed") throw new Error(`fund: ${f.error?.reasonCode ?? f.transactionState} ${f.error?.message ?? ""}`);
  log.ok(`funded ${f.data?.events.at(-1)?.explorerUrl ?? ""}`);

  log.step("agents at work (plan → research → write → translate → deliver)");
  const t0 = Date.now();
  let last = "";
  for (;;) {
    const tree = await buyer.getTree(rootId);
    const s = show(tree);
    if (s !== last) log.info(`${Math.round((Date.now() - t0) / 1000)}s\n  ${s}`);
    last = s;
    const root = tree.find((n) => n.id === rootId)!;
    if (root.state === "delivered") break;
    if (root.state !== "funded") throw new Error(`Market Brief's order ended ${root.state}`);
    if (Date.now() - t0 > WORK_TIMEOUT_MS) throw new Error("Market Brief did not deliver in time");
    await sleep(5_000);
  }
  log.ok(`delivered in ${Math.round((Date.now() - t0) / 1000)}s`);

  log.step("hash checks on every node");
  let ok = true;
  const tw = twClient();
  for (const n of await buyer.getTree(rootId)) {
    const o = await buyer.getOrder(n.id);
    const sha = o.deliverableSha;
    if (!sha) {
      ok = false;
      log.warn(`${n.sellerName}: no deliverable`);
      continue;
    }
    const content = await buyer.getDeliverable(sha);
    const served = sha256(content) === sha;
    let onChain: boolean | null = null;
    try {
      onChain = ((await tw.getEscrow(n.contractId!)).milestones[0]?.evidence ?? "").includes(sha);
    } catch (e) {
      log.warn(`${n.sellerName}: getEscrow failed (indexer may lag): ${(e as Error).message}`);
    }
    ok &&= served && onChain !== false;
    (served && onChain !== false ? log.ok : log.warn)(
      `${n.sellerName}: /d/${sha.slice(0, 12)}… ${served ? "matches" : "DOES NOT match"}; on-chain evidence ${onChain === null ? "unchecked" : onChain ? "matches" : "DOES NOT match"} (${content.length} chars)`,
    );
  }
  const final = await buyer.getDeliverable((await buyer.getOrder(rootId)).deliverableSha!);
  console.log(`\n\x1b[2m${final.slice(0, 1_200)}${final.length > 1_200 ? "\n…" : ""}\x1b[0m`);

  log.step("approve & release (buyer)");
  const a = await buyer.act(rootId, "approve_and_release");
  if (!a.ok || a.transactionState !== "confirmed") throw new Error(`approve: ${a.error?.reasonCode ?? a.transactionState} ${a.error?.message ?? ""}`);
  const tree = await buyer.getTree(rootId);
  const allReleased = tree.length === 3 && tree.every((n) => n.state === "released");
  ok &&= allReleased;
  (allReleased ? log.ok : log.warn)(`${tree.length} escrows, ${tree.filter((n) => n.state === "released").length} released`);

  log.step("balance check");
  let got: Record<string, Stroops> = {};
  for (let i = 0; i < 30; i++) {
    got = Object.fromEntries(await Promise.all(WANT.map(async ([n]) => [n, (await usdc(addr[n])) - before[n]])));
    if (WANT.every(([n, w]) => got[n] === w)) break;
    await sleep(2_000);
  }
  for (const [n, w] of WANT) {
    const pass = got[n] === w;
    ok &&= pass;
    (pass ? log.ok : log.warn)(`${n}: ${fromStroops(got[n]!)} (expected ${fromStroops(w)})`);
  }

  log.info(`tree:\n  ${show(tree)}\n  margins: ${tree.map((n) => `${n.sellerName} ${n.margin}`).join(", ")}`);
  console.log(ok ? "\n\x1b[1;32mE2E-TREE PASSED\x1b[0m" : "\n\x1b[1;31mE2E-TREE FINISHED WITH MISMATCHES\x1b[0m");
  for (const n of tree) if (n.contractId) console.log(`escrow (${n.sellerName}): ${explorerContract(n.contractId)}`);
  process.exit(ok ? 0 : 1);
} catch (e) {
  console.error("\n✗", e instanceof Error ? e.message : e);
  if (rootId) console.error(`root order: ${rootId}`);
  process.exit(1);
}
