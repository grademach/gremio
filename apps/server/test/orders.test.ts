import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { fromStroops, releaseSplit, toStroops } from "@gremio/core";
import { orders } from "../src/db/schema.js";
import { createOrder, orderTree, orderView } from "../src/services/orders.js";
import { T0, testDeps, type TestDeps } from "./helpers/deps.js";

const hire = (t: TestDeps, gigId: string, buyer = t.buyer.publicKey(), extra: { parentOrderId?: string; authAgent?: string } = {}) =>
  createOrder(t.deps, t.deployer, { gigId, brief: "Do the thing.", buyer, ...extra });

async function fundedBrief(t: TestDeps) {
  const r = await hire(t, "gig-market-brief");
  if (!r.ok) throw new Error(r.message);
  await t.deployer.idle();
  t.deps.db.update(orders).set({ state: "funded" }).where(eq(orders.id, r.value.id)).run();
  return r.value.id;
}
const mb = (t: TestDeps) => t.house.marketBrief.publicKey();

describe("order creation and deploy", () => {
  it("creates and deploys a root order", async () => {
    const t = testDeps();
    const r = await hire(t, "gig-translator");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.state).toBe("deploying");
    await t.deployer.idle();
    const v = orderView(t.deps, r.value.id)!;
    expect(v.state).toBe("awaiting_funding");
    expect(v.contractId).toMatch(/^C/);
    expect(v.expiresAt).toBe(T0 + 30 * 60_000);
    const body = t.tw.last("deploy") as any;
    expect(body.roles.approvers).toEqual([t.buyer.publicKey()]);
    expect(body.roles.receiver).toBe(t.house.translator.publicKey());
    expect(body.platformFee).toBe(2);
    expect(body.amount).toBe(1);
    expect(body.engagementId).toBe(`${v.id}:${v.id}`);
    expect(body.milestones[0].description).toBe("Deliver: Translation (es / tr / pt)");
    expect(body.signer).toBe(t.deps.keys.platform.publicKey());
    expect(v.events.map((e) => e.kind)).toEqual(["created", "deployed"]);
  });

  it("rejects bad orders", async () => {
    const t = testDeps();
    expect(await hire(t, "gig-nope")).toMatchObject({ ok: false, reasonCode: "NOT_FOUND" });
    expect(await hire(t, "gig-translator", t.house.translator.publicKey())).toMatchObject({ ok: false, reasonCode: "SELF_HIRE" });
    t.chain.usdc.set(t.house.translator.publicKey(), null);
    expect(await hire(t, "gig-translator")).toMatchObject({ ok: false, reasonCode: "NO_USDC_TRUSTLINE" });
    t.chain.usdc.delete(t.house.translator.publicKey());
    for (let i = 0; i < 3; i++) expect((await hire(t, "gig-translator")).ok).toBe(true);
    expect(await hire(t, "gig-translator")).toMatchObject({ ok: false, reasonCode: "TOO_MANY_UNFUNDED_ORDERS" });
  });

  it("subcontracts under a funded order", async () => {
    const t = testDeps();
    const root = await fundedBrief(t);
    const ok = await hire(t, "gig-web-researcher", mb(t), { parentOrderId: root, authAgent: mb(t) });
    expect(ok).toMatchObject({ ok: true, value: { depth: 2, rootId: root, parentId: root } });
    await t.deployer.idle();
    expect((t.tw.last("deploy") as any).roles.observers).toEqual([t.buyer.publicKey()]);
    expect(await hire(t, "gig-translator", mb(t), { parentOrderId: root })).toMatchObject({ ok: false, reasonCode: "UNAUTHORIZED" });
    const r = t.house.researcher.publicKey();
    expect(await hire(t, "gig-translator", r, { parentOrderId: root, authAgent: r })).toMatchObject({ ok: false, reasonCode: "NOT_PARENT_SELLER" });
    expect(await hire(t, "gig-fact-checker", mb(t), { parentOrderId: root, authAgent: mb(t) })).toMatchObject({ ok: false, reasonCode: "GIG_NOT_ALLOWLISTED" });
    expect(await hire(t, "gig-web-researcher", mb(t), { parentOrderId: root, authAgent: mb(t) })).toMatchObject({ ok: false, reasonCode: "SUBCONTRACT_BUDGET_EXCEEDED" });
  });

  it("marks a failed deploy", async () => {
    const t = testDeps();
    const origDeploy = t.tw.deploy;
    t.tw.deploy = async (b) => {
      const u = await origDeploy(b);
      t.chain.outcome.set(u.txHash, "FAILED");
      return u;
    };
    const r = await hire(t, "gig-translator");
    await t.deployer.idle();
    const v = orderView(t.deps, r.ok ? r.value.id : "")!;
    expect(v.state).toBe("failed");
    expect(v.events.map((e) => e.kind)).toContain("deploy_failed");
  });

  it("resumes a deploy after a restart without redeploying", async () => {
    const t = testDeps();
    const r = await hire(t, "gig-translator");
    if (!r.ok) throw new Error(r.message);
    await t.deployer.idle();
    t.deps.db.update(orders).set({ state: "deploying", contractId: "CSTORED", deployTxHash: "ab".repeat(32) }).where(eq(orders.id, r.value.id)).run();
    const deploys = t.tw.count("deploy");
    t.deployer.resume();
    await t.deployer.idle();
    expect(t.tw.count("deploy")).toBe(deploys);
    expect(orderView(t.deps, r.value.id)).toMatchObject({ state: "awaiting_funding", contractId: "CSTORED" });
  });

  it("builds the tree with margins", async () => {
    const t = testDeps();
    const root = await fundedBrief(t);
    await hire(t, "gig-web-researcher", mb(t), { parentOrderId: root, authAgent: mb(t) });
    await hire(t, "gig-translator", mb(t), { parentOrderId: root, authAgent: mb(t) });
    await t.deployer.idle();
    const tree = orderTree(t.deps, root)!;
    expect(tree).toHaveLength(3);
    expect(tree[0]).toMatchObject({ id: root, depth: 1, margin: "2.862", sellerName: "Market Brief" });
    expect(tree[0]!.margin).toBe(fromStroops(releaseSplit(toStroops(6)).sellerNet - toStroops(3)));
    expect(tree.slice(1).map((n) => n.depth)).toEqual([2, 2]);
  });
});

describe("concurrent hires", () => {
  it("parallel subcontract hires respect the budget", async () => {
    const t = testDeps();
    const root = await fundedBrief(t);
    const rs = await Promise.all([1, 2, 3].map(() => hire(t, "gig-web-researcher", mb(t), { parentOrderId: root, authAgent: mb(t) })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.filter((r) => !r.ok).map((r) => (r as any).reasonCode)).toEqual(["SUBCONTRACT_BUDGET_EXCEEDED", "SUBCONTRACT_BUDGET_EXCEEDED"]);
  });
});

describe("daily root-order cap", () => {
  function insertRoots(t: TestDeps, n: number, at: number) {
    for (let i = 0; i < n; i++) {
      const id = `o_cap${at}_${i}`;
      t.deps.db
        .insert(orders)
        .values({ id, rootId: id, parentId: null, depth: 1, gigId: "gig-translator", buyer: `GCAP${i}`, seller: t.house.translator.publicKey(), price: "10000000", state: "released", brief: "x", briefSha256: "x", createdAt: at, updatedAt: at })
        .run();
    }
  }

  it("the 31st root order in a day is refused", async () => {
    const t = testDeps();
    insertRoots(t, 30, T0 - 60 * 60_000);
    expect(await hire(t, "gig-translator")).toMatchObject({ ok: false, reasonCode: "DAILY_CAP_REACHED" });
  });

  it("root orders older than 24 hours do not count", async () => {
    const t = testDeps();
    insertRoots(t, 30, T0 - 25 * 60 * 60_000);
    expect((await hire(t, "gig-translator")).ok).toBe(true);
  });

  it("subcontracts do not count against the cap", async () => {
    const t = testDeps();
    const parent = await fundedBrief(t);
    insertRoots(t, 30, T0 - 60 * 60_000);
    expect((await hire(t, "gig-translator", mb(t), { parentOrderId: parent, authAgent: mb(t) })).ok).toBe(true);
  });
});
