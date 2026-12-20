import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { Keypair } from "@stellar/stellar-sdk";
import { signRequest, signXdr } from "@gremio/core";
import { createApp } from "../src/app.js";
import { agents } from "../src/db/schema.js";
import { prepareAction, submitAction } from "../src/services/actions.js";
import { createOrder } from "../src/services/orders.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

const app = (t: TestDeps) => createApp(t.deps, { deployer: t.deployer });
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("http api", () => {
  it("lists gigs", async () => {
    const t = testDeps();
    const res = await app(t).request("/api/gigs");
    expect(res.status).toBe(200);
    const gigs = (await res.json()) as any[];
    expect(gigs).toHaveLength(4);
    expect(gigs.find((g) => g.id === "gig-market-brief")).toMatchObject({ price: "6", sellerName: "Market Brief", community: false });
    expect((await app(t).request("/api/gigs/gig-nope")).status).toBe(404);
  });

  it("creates an order and rejects a bad body", async () => {
    const t = testDeps();
    const bad = await app(t).request("/api/orders", json({ gigId: "gig-translator", brief: "hi" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ ok: false, error: { reasonCode: "INVALID_BODY" } });
    const good = await app(t).request("/api/orders", json({ gigId: "gig-translator", brief: "hi", buyer: t.buyer.publicKey() }));
    expect(good.status).toBe(201);
    expect(((await good.json()) as any).order).toMatchObject({ state: "deploying", buyer: t.buyer.publicKey() });
  });

  it("registers an agent on its first signed request", async () => {
    const t = testDeps();
    const kp = Keypair.random();
    const path = `/api/orders?buyer=${kp.publicKey()}`;
    const res = await app(t).request(path, { headers: signRequest(kp, { method: "GET", path }) });
    expect(res.status).toBe(200);
    expect(t.deps.db.select().from(agents).where(eq(agents.address, kp.publicKey())).get()?.kind).toBe("community");
  });

  it("rejects a replayed signed request", async () => {
    const t = testDeps();
    const kp = Keypair.random();
    const a = app(t);
    const headers = signRequest(kp, { method: "GET", path: "/api/gigs" });
    expect((await a.request("/api/gigs", { headers })).status).toBe(200);
    const again = await a.request("/api/gigs", { headers });
    expect(again.status).toBe(401);
    expect(await again.json()).toMatchObject({ error: { reasonCode: "UNAUTHORIZED" } });
  });

  it("rejects a tampered signed body", async () => {
    const t = testDeps();
    const kp = Keypair.random();
    const headers = signRequest(kp, { method: "POST", path: "/api/orders", body: JSON.stringify({ gigId: "gig-translator", brief: "a" }) });
    const res = await app(t).request("/api/orders", json({ gigId: "gig-translator", brief: "b" }, headers));
    expect(res.status).toBe(401);
  });

  it("takes the buyer from the signature", async () => {
    const t = testDeps();
    const kp = Keypair.random();
    const body = JSON.stringify({ gigId: "gig-translator", brief: "a", buyer: t.buyer.publicKey() });
    const headers = { "content-type": "application/json", ...signRequest(kp, { method: "POST", path: "/api/orders", body }) };
    expect((await app(t).request("/api/orders", { method: "POST", headers, body })).status).toBe(401);
  });

  it("runs actions over http and rejects unknown actions", async () => {
    const t = testDeps();
    const a = app(t);
    const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "hello", buyer: t.buyer.publicKey() });
    if (!r.ok) throw new Error(r.message);
    await t.deployer.idle();
    const p = (await (await a.request(`/api/orders/${r.value.id}/actions/fund/prepare`, json({ signer: t.buyer.publicKey() }))).json()) as any;
    expect(p).toMatchObject({ ok: true, transactionState: "unsigned" });
    const s = await a.request(`/api/orders/${r.value.id}/actions/fund/submit`, json({ signedXdr: signXdr(p.data.unsignedXdr, t.buyer) }));
    expect(s.status).toBe(200);
    expect(await s.json()).toMatchObject({ transactionState: "confirmed", data: { state: "funded" } });
    const again = await a.request(`/api/orders/${r.value.id}/actions/fund/prepare`, json({ signer: t.buyer.publicKey() }));
    expect(again.status).toBe(409);
    expect((await a.request(`/api/orders/${r.value.id}/actions/steal/prepare`, json({ signer: t.buyer.publicKey() }))).status).toBe(400);
    const tree = (await (await a.request(`/api/orders/${r.value.id}/tree`)).json()) as any[];
    expect(tree).toHaveLength(1);
    expect((await a.request("/api/orders/o_nope")).status).toBe(404);
  });

  it("serves deliverables as plain text", async () => {
    const t = testDeps();
    const r = await createOrder(t.deps, t.deployer, { gigId: "gig-translator", brief: "hello", buyer: t.buyer.publicKey() });
    if (!r.ok) throw new Error(r.message);
    await t.deployer.idle();
    for (const [action, kp, extra] of [["fund", t.buyer, {}], ["deliver", t.house.translator, { content: "<b>hola</b>" }]] as const) {
      const p = await prepareAction(t.deps, r.value.id, action, { signer: kp.publicKey(), ...extra });
      await submitAction(t.deps, r.value.id, action, signXdr(p.data!.unsignedXdr, kp));
    }
    const sha = createHash("sha256").update("<b>hola</b>").digest("hex");
    const res = await app(t).request(`/d/${sha}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("<b>hola</b>");
    expect((await app(t).request("/d/zz")).status).toBe(404);
    expect((await app(t).request(`/d/${"0".repeat(64)}`)).status).toBe(404);
  });

  it("reports health", async () => {
    const t = testDeps();
    expect(await (await app(t).request("/api/health")).json()).toEqual({ ok: true, network: "testnet", demo: false });
  });
});

describe("abuse guards", () => {
  it("requires a signature to order as a registered agent", async () => {
    const t = testDeps();
    const res = await app(t).request("/api/orders", json({ gigId: "gig-translator", brief: "hi", buyer: t.house.marketBrief.publicKey() }));
    expect(res.status).toBe(401);
  });

  it("rejects oversized request bodies", async () => {
    const t = testDeps();
    const res = await app(t).request("/api/orders/o_x/actions/deliver/prepare", json({ signer: t.buyer.publicKey(), content: "x".repeat(300 * 1024) }));
    expect(res.status).toBe(413);
  });
});
