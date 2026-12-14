import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { signXdr } from "@gremio/core";
import { orders } from "../src/db/schema.js";
import { prepareAction, submitAction } from "../src/services/actions.js";
import { Deployer } from "../src/services/deployer.js";
import { AGENT_POLL_MS, TICK_INTERVAL_MS, tick } from "../src/services/jobs.js";
import { createOrder, orderView } from "../src/services/orders.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

async function order(t: TestDeps) {
  const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "x", buyer: t.buyer.publicKey() });
  if (!r.ok) throw new Error(r.message);
  await t.deployer.idle();
  return r.value.id;
}

describe("wake", () => {
  it("creating an order wakes the scheduler", async () => {
    const t = testDeps();
    t.chain.delayMs = 5; // keep the deploy from finishing (and waking again) before we look
    expect(t.wakes).toBe(0);
    const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "x", buyer: t.buyer.publicKey() });
    expect(r.ok).toBe(true);
    expect(t.wakes).toBe(1);
    await t.deployer.idle();
    expect(t.wakes).toBe(2); // the finished deploy wakes it too
  });

  it("a lagging submit wakes the scheduler", async () => {
    const t = testDeps();
    const id = await order(t);
    const p = await prepareAction(t.deps, id, "fund", { signer: t.buyer.publicKey() });
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    const before = t.wakes;
    const r = await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    expect(r.transactionState).toBe("lagging");
    expect(t.wakes).toBe(before + 1);
  });
});

describe("tick", () => {
  it("tick resumes a deploying order", async () => {
    const t = testDeps();
    const id = await order(t);
    t.deps.db.update(orders).set({ state: "deploying", contractId: "CSTORED", deployTxHash: "ab".repeat(32) }).where(eq(orders.id, id)).run();
    const deploys = t.tw.count("deploy");
    // A fresh instance after eviction: nothing was enqueued on it.
    const r = await tick(t.deps, new Deployer(t.deps));
    expect(orderView(t.deps, id)).toMatchObject({ state: "awaiting_funding", contractId: "CSTORED" });
    expect(t.tw.count("deploy")).toBe(deploys);
    expect(r.next).not.toBeNull();
  });

  it("tick reports no next wake when idle", async () => {
    const t = testDeps();
    expect(await tick(t.deps, t.deployer)).toEqual({ next: null });
  });

  it("tick schedules by the nearest expiry", async () => {
    const t = testDeps();
    const id = await order(t);
    expect(await tick(t.deps, t.deployer)).toEqual({ next: t.clock.t + TICK_INTERVAL_MS });
    const soon = t.clock.t + 5_000;
    t.deps.db.update(orders).set({ expiresAt: soon }).where(eq(orders.id, id)).run();
    expect(await tick(t.deps, t.deployer)).toEqual({ next: soon });
  });

  it("tick keeps a lagging submit scheduled", async () => {
    const t = testDeps();
    const id = await order(t);
    const p = await prepareAction(t.deps, id, "fund", { signer: t.buyer.publicKey() });
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    t.deps.db.update(orders).set({ state: "funded" }).where(eq(orders.id, id)).run();
    expect((await tick(t.deps, t.deployer)).next).toBe(t.clock.t + TICK_INTERVAL_MS);
  });

  it("tick does not spin on an expired order with an in-flight fund", async () => {
    const t = testDeps();
    const id = await order(t);
    const p = await prepareAction(t.deps, id, "fund", { signer: t.buyer.publicKey() });
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    // Past the 30-minute expiry with the fund tx still confirming (RPC unreachable), so expiry skips it.
    t.clock.advance(30 * 60_000);
    t.deps.chain.waitForTx = async () => {
      throw new Error("rpc down");
    };
    for (let i = 0; i < 2; i++) {
      const { next } = await tick(t.deps, t.deployer);
      expect(orderView(t.deps, id)!.state).toBe("awaiting_funding");
      expect(next).toBe(t.clock.t + TICK_INTERVAL_MS);
    }
  });

  it("tick still schedules when a job throws", async () => {
    const t = testDeps();
    const id = await order(t);
    const p = await prepareAction(t.deps, id, "fund", { signer: t.buyer.publicKey() });
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    t.deps.chain.waitForTx = async () => {
      throw new Error("rpc down");
    };
    expect((await tick(t.deps, t.deployer)).next).toBe(t.clock.t + TICK_INTERVAL_MS);
  });
});

describe("tick with agents", () => {
  it("tick keeps polling while agents are busy", async () => {
    const t = testDeps();
    const busy = { run: async () => ({ busy: true }) };
    const { next } = await tick(t.deps, t.deployer, busy);
    expect(next).not.toBeNull();
    expect(next!).toBeLessThanOrEqual(t.deps.now() + AGENT_POLL_MS);
  });

  it("tick reports no next wake when agents are idle", async () => {
    const t = testDeps();
    let runs = 0;
    const idle = { run: async () => (runs++, { busy: false }) };
    expect(await tick(t.deps, t.deployer, idle)).toEqual({ next: null });
    expect(runs).toBe(1);
  });

  it("a throwing runner does not stop the tick", async () => {
    const t = testDeps();
    const broken = { run: async (): Promise<{ busy: boolean }> => { throw new Error("boom"); } };
    expect(await tick(t.deps, t.deployer, broken)).toEqual({ next: null });
  });
});
