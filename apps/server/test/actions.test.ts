import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Keypair } from "@stellar/stellar-sdk";
import { signXdr, toStroops, TwError, type UserAction } from "@gremio/core";
import { deliverables, pendingTxs } from "../src/db/schema.js";
import { applyConfirmed, prepareAction, submitAction } from "../src/services/actions.js";
import { confirmLagging } from "../src/services/jobs.js";
import { createOrder, orderView } from "../src/services/orders.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function deployedOrder(t: TestDeps) {
  const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "hello", buyer: t.buyer.publicKey() });
  if (!r.ok) throw new Error(r.message);
  await t.deployer.idle();
  return r.value.id;
}
const prep = (t: TestDeps, id: string, action: UserAction, kp: Keypair, extra: { content?: string; reason?: string } = {}) =>
  prepareAction(t.deps, id, action, { signer: kp.publicKey(), ...extra });
async function act(t: TestDeps, id: string, action: UserAction, kp: Keypair, extra: { content?: string; reason?: string } = {}) {
  const p = await prep(t, id, action, kp, extra);
  if (!p.ok) throw new Error(JSON.stringify(p.error));
  return submitAction(t.deps, id, action, signXdr(p.data!.unsignedXdr, kp));
}
const pending = (t: TestDeps, id: string) => t.deps.db.select().from(pendingTxs).where(eq(pendingTxs.orderId, id)).all();

describe("prepare and submit", () => {
  it("runs fund → deliver → approve", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const seller = t.house.translator;
    expect(await act(t, id, "fund", t.buyer)).toMatchObject({ ok: true, transactionState: "confirmed", data: { state: "funded" } });
    const d = await act(t, id, "deliver", seller, { content: "hola, mundo" });
    expect(d).toMatchObject({ ok: true, data: { state: "delivered", deliverableSha: sha("hola, mundo") } });
    expect(t.deps.db.select().from(deliverables).where(eq(deliverables.sha256, sha("hola, mundo"))).get()?.content).toBe("hola, mundo");
    const evidence = JSON.parse((t.tw.last("changeMilestoneStatus") as any).updates[0].newEvidence);
    expect(evidence).toEqual({ sha256: sha("hola, mundo"), url: `/d/${sha("hola, mundo")}` });
    expect(await act(t, id, "approve_and_release", t.buyer)).toMatchObject({ ok: true, data: { state: "released" } });
    const kinds = orderView(t.deps, id)!.events.map((e) => e.kind).filter((k) => !k.startsWith("prepared"));
    expect(kinds).toEqual(["created", "deployed", "fund", "deliver", "approve_and_release"]);
    expect(pending(t, id)).toHaveLength(0);
  });

  it("prepare is idempotent", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const a = await prep(t, id, "fund", t.buyer);
    const b = await prep(t, id, "fund", t.buyer);
    expect(a.ok && b.ok).toBe(true);
    expect(b.data!.hash).toBe(a.data!.hash);
    expect(t.tw.count("fund")).toBe(1);
    expect(a).toMatchObject({ transactionState: "unsigned", requiredRole: "buyer", signingMode: "external", retrySafe: true });
  });

  it("rejects the wrong signer and missing funds", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    expect((await prep(t, id, "fund", t.house.translator)).error?.reasonCode).toBe("WRONG_SIGNER");
    t.chain.usdc.set(t.buyer.publicKey(), toStroops("0.5"));
    expect((await prep(t, id, "fund", t.buyer)).error?.reasonCode).toBe("INSUFFICIENT_FUNDS");
    expect((await prep(t, id, "approve_and_release", t.buyer)).error?.reasonCode).toBe("STATE_CHANGED");
    expect((await prep(t, "o_missing", "fund", t.buyer)).error?.reasonCode).toBe("NOT_FOUND");
  });

  it("validates deliverables", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    await act(t, id, "fund", t.buyer);
    expect((await prep(t, id, "deliver", t.house.translator)).error?.reasonCode).toBe("INVALID_BODY");
    expect((await prep(t, id, "deliver", t.house.translator, { content: "x".repeat(200 * 1024 + 1) })).error?.reasonCode).toBe("DELIVERABLE_TOO_LARGE");
  });

  it("confirms through RPC when TW send fails", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    t.tw.failNextSend = new Error("timeout");
    expect(await act(t, id, "fund", t.buyer)).toMatchObject({ ok: true, transactionState: "confirmed", data: { state: "funded" } });
  });

  it("maps tx_bad_seq", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    t.tw.failNextSend = new TwError(400, "TX_FAILED", "tx_bad_seq");
    expect(await act(t, id, "fund", t.buyer)).toMatchObject({ ok: false, retrySafe: true, error: { reasonCode: "BAD_SEQ" } });
    expect(pending(t, id)).toHaveLength(0);
    expect(orderView(t.deps, id)!.state).toBe("awaiting_funding");
  });

  it("reports lagging", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const p = await prep(t, id, "fund", t.buyer);
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    const r = await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    expect(r).toMatchObject({ ok: true, transactionState: "lagging", retrySafe: false });
    expect(orderView(t.deps, id)!.state).toBe("awaiting_funding");
    expect(pending(t, id)[0]?.submittedHash).toBe(p.data!.hash);
  });

  it("relays a double submit once", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const p = await prep(t, id, "fund", t.buyer);
    const signed = signXdr(p.data!.unsignedXdr, t.buyer);
    const sentBefore = t.tw.sent.length;
    const [a, b] = await Promise.all([
      submitAction(t.deps, id, "fund", signed),
      submitAction(t.deps, id, "fund", signed),
    ]);
    expect([a.transactionState, b.error?.reasonCode].sort()).toEqual(["NO_PENDING_TX", "confirmed"].sort());
    expect(t.tw.sent.length - sentBefore).toBe(1);
    expect(orderView(t.deps, id)!.state).toBe("funded");
  });

  it("lets the seller dispute a funded order", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    await act(t, id, "fund", t.buyer);
    expect((await prep(t, id, "dispute", t.house.translator)).error?.reasonCode).toBe("INVALID_BODY");
    expect(await act(t, id, "dispute", t.house.translator, { reason: "brief is impossible" })).toMatchObject({ ok: true, data: { state: "disputed" } });
  });
});

describe("pending tx lifecycle (review fixes)", () => {
  it("re-prepares deliver when the content changes", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    await act(t, id, "fund", t.buyer);
    const a = await prep(t, id, "deliver", t.house.translator, { content: "junk" });
    const b = await prep(t, id, "deliver", t.house.translator, { content: "hola" });
    expect(b.data!.hash).not.toBe(a.data!.hash);
    expect(JSON.parse((t.tw.last("changeMilestoneStatus") as any).updates[0].newEvidence).sha256).toBe(sha("hola"));
    const c = await prep(t, id, "deliver", t.house.translator, { content: "hola" });
    expect(c.data!.hash).toBe(b.data!.hash);
  });

  it("re-prepares dispute when the reason changes", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    await act(t, id, "fund", t.buyer);
    const a = await prep(t, id, "dispute", t.buyer, { reason: "attacker text" });
    const b = await prep(t, id, "dispute", t.buyer, { reason: "no delivery" });
    expect(b.data!.hash).not.toBe(a.data!.hash);
    expect((t.tw.last("dispute") as any).reason).toBe("no delivery");
  });

  it("refuses to re-prepare while a submit is confirming", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const p = await prep(t, id, "fund", t.buyer);
    t.chain.outcome.set(p.data!.hash, "NOT_FOUND");
    await submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    const again = await prep(t, id, "fund", t.buyer);
    expect(again).toMatchObject({ ok: false, transactionState: "lagging", error: { reasonCode: "TX_IN_FLIGHT" } });
    expect(pending(t, id)[0]?.submittedHash).toBe(p.data!.hash);
    expect(t.tw.count("fund")).toBe(1);
  });

  it("applies a confirmation once when the job races a submit", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const p = await prep(t, id, "fund", t.buyer);
    t.chain.delayMs = 20;
    const submitting = submitAction(t.deps, id, "fund", signXdr(p.data!.unsignedXdr, t.buyer));
    await new Promise((r) => setTimeout(r, 5)); // submit is now waiting on RPC with submittedHash set
    const settled = await confirmLagging(t.deps);
    expect(await submitting).toMatchObject({ ok: true, transactionState: "confirmed" });
    expect(settled).toBe(0);
    expect(orderView(t.deps, id)!.events.filter((e) => e.kind === "fund")).toHaveLength(1);
  });

  it("applyConfirmed is a no-op once applied", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const p = await prep(t, id, "fund", t.buyer);
    applyConfirmed(t.deps, id, "fund", p.data!.hash);
    expect(() => applyConfirmed(t.deps, id, "fund", p.data!.hash)).not.toThrow();
    expect(orderView(t.deps, id)!.state).toBe("funded");
  });

  it("stores the deliverable only once the delivery confirms", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    await act(t, id, "fund", t.buyer);
    const p = await prep(t, id, "deliver", t.house.translator, { content: "hola" });
    const stored = () => t.deps.db.select().from(deliverables).where(eq(deliverables.sha256, sha("hola"))).get();
    expect(stored()).toBeUndefined();
    await submitAction(t.deps, id, "deliver", signXdr(p.data!.unsignedXdr, t.house.translator));
    expect(stored()?.content).toBe("hola");
  });
});

describe("scheduler", () => {
  it("a confirmed action wakes the scheduler", async () => {
    const t = testDeps();
    const id = await deployedOrder(t);
    const before = t.wakes;
    await act(t, id, "fund", t.buyer);
    expect(t.wakes).toBeGreaterThan(before);
  });
});
