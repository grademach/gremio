import { describe, expect, it } from "vitest";
import { signXdr } from "@gremio/core";
import { prepareAction, submitAction } from "../src/services/actions.js";
import { confirmLagging, expireUnfunded } from "../src/services/jobs.js";
import { createOrder, orderView } from "../src/services/orders.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

const MIN30 = 30 * 60_000;

async function order(t: TestDeps) {
  const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "x", buyer: t.buyer.publicKey() });
  if (!r.ok) throw new Error(r.message);
  await t.deployer.idle();
  return r.value.id;
}
async function laggingFund(t: TestDeps, id: string) {
  const p = await prepareAction(t.deps, id, "fund", { signer: t.buyer.publicKey() });
  t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
  const r = await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
  expect(r.transactionState).toBe("lagging");
  return p.data!.hash;
}

describe("background jobs", () => {
  it("expires unfunded orders after 30 minutes", async () => {
    const t = testDeps();
    const ids = [await order(t), await order(t), await order(t)];
    expect((await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "x", buyer: t.buyer.publicKey() })).ok).toBe(false);
    t.clock.advance(MIN30 - 1);
    expect(expireUnfunded(t.deps)).toBe(0);
    t.clock.advance(1);
    expect(expireUnfunded(t.deps)).toBe(3);
    expect(orderView(t.deps, ids[0]!)!.state).toBe("expired");
    expect(orderView(t.deps, ids[0]!)!.events.at(-1)?.kind).toBe("expired");
    expect((await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "x", buyer: t.buyer.publicKey() })).ok).toBe(true);
  });

  it("does not expire an order whose fund tx is still confirming", async () => {
    const t = testDeps();
    const id = await order(t);
    await laggingFund(t, id);
    t.clock.advance(MIN30);
    expect(expireUnfunded(t.deps)).toBe(0);
    expect(orderView(t.deps, id)!.state).toBe("awaiting_funding");
  });

  it("settles a lagging submit", async () => {
    const t = testDeps();
    const id = await order(t);
    const hash = await laggingFund(t, id);
    expect(await confirmLagging(t.deps)).toBe(0);
    t.chain.outcome.delete(hash);
    expect(await confirmLagging(t.deps)).toBe(1);
    expect(orderView(t.deps, id)!.state).toBe("funded");
  });

  it("drops a lagging submit that failed on-chain", async () => {
    const t = testDeps();
    const id = await order(t);
    const hash = await laggingFund(t, id);
    t.chain.outcome.set(hash, "FAILED");
    expect(await confirmLagging(t.deps)).toBe(1);
    expect(orderView(t.deps, id)!.state).toBe("awaiting_funding");
    expect(orderView(t.deps, id)!.events.at(-1)?.kind).toBe("tx_failed");
  });
});

describe("lagging txs that never land", () => {
  it("drops a lagging tx past its expiry so the order can expire", async () => {
    const t = testDeps();
    const id = await order(t);
    await laggingFund(t, id);
    t.clock.advance(10 * 60_000 + 1);
    expect(await confirmLagging(t.deps)).toBe(1);
    expect(orderView(t.deps, id)!.events.at(-1)?.kind).toBe("tx_dropped");
    t.clock.advance(MIN30);
    expect(expireUnfunded(t.deps)).toBe(1);
  });
});
