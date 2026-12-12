import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { GremioClient, TwError } from "@gremio/core";
import { createApp } from "../src/app.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

function clients(t: TestDeps) {
  const app = createApp(t.deps, { deployer: t.deployer, mutex: t.mutex });
  const fetch = async (u: string, i?: RequestInit) => app.request(u, i);
  return {
    buyer: new GremioClient({ baseUrl: "http://gremio.test", keypair: t.buyer, fetch }),
    seller: new GremioClient({ baseUrl: "http://gremio.test", keypair: t.house.translator, fetch }),
  };
}

describe("typed client against the app", () => {
  it("hires, funds, delivers and approves through the client", async () => {
    const t = testDeps();
    const { buyer, seller } = clients(t);
    expect((await buyer.listGigs()).map((g) => g.id)).toContain("gig-translator");
    const o = await buyer.createOrder({ gigId: "gig-translator", brief: "Translate 'good morning' to Spanish." });
    expect(o.buyer).toBe(t.buyer.publicKey());
    await t.deployer.idle();
    expect(await buyer.act(o.id, "fund")).toMatchObject({ ok: true, transactionState: "confirmed" });
    expect(await seller.act(o.id, "deliver", { content: "buenos días" })).toMatchObject({ ok: true, data: { state: "delivered" } });
    const sha = createHash("sha256").update("buenos días").digest("hex");
    expect((await buyer.getOrder(o.id)).deliverableSha).toBe(sha);
    expect(await buyer.getDeliverable(sha)).toBe("buenos días");
    expect(await buyer.act(o.id, "approve_and_release")).toMatchObject({ ok: true, data: { state: "released" } });
    expect((await buyer.waitForState(o.id, ["released"], { timeoutMs: 1000, pollMs: 10 })).state).toBe("released");
    const tree = await buyer.getTree(o.id);
    expect(tree).toHaveLength(1);
    expect(tree[0]!.margin).toBe("0.977");
    expect((await buyer.listOrders({ buyer: t.buyer.publicKey() })).map((x) => x.id)).toEqual([o.id]);
  });

  it("act retries once on BAD_SEQ", async () => {
    const t = testDeps();
    const { buyer } = clients(t);
    const o = await buyer.createOrder({ gigId: "gig-translator", brief: "x" });
    await t.deployer.idle();
    t.tw.failNextSend = new TwError(400, "TX_FAILED", "tx_bad_seq");
    expect(await buyer.act(o.id, "fund")).toMatchObject({ ok: true, transactionState: "confirmed" });
    expect(t.tw.count("fund")).toBe(2);
  });

  it("throws GremioApiError on failed reads and returns envelopes for actions", async () => {
    const t = testDeps();
    const { buyer } = clients(t);
    await expect(buyer.getOrder("o_nope")).rejects.toMatchObject({ name: "GremioApiError", status: 404 });
    const o = await buyer.createOrder({ gigId: "gig-translator", brief: "x" });
    await t.deployer.idle();
    expect(await buyer.prepare(o.id, "approve_and_release", { signer: t.buyer.publicKey() })).toMatchObject({ ok: false, error: { reasonCode: "STATE_CHANGED" } });
  });
});
