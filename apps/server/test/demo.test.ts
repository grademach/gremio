import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { signXdr } from "@gremio/core";
import { createApp } from "../src/app.js";
import { prepareAction, submitAction } from "../src/services/actions.js";
import { tick } from "../src/services/jobs.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function world(t: TestDeps) {
  const app = createApp(t.deps, { deployer: t.deployer });
  const post = (path: string, body: unknown, h: { cookie?: string; ip?: string } = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(h.cookie ? { cookie: h.cookie } : {}), "cf-connecting-ip": h.ip ?? "1.1.1.1" },
      body: JSON.stringify(body),
    });
  const get = (path: string, cookie?: string) => app.request(path, cookie ? { headers: { cookie } } : undefined);
  /** A demo hire; returns the order id and the visitor's cookie. */
  async function hire(o: { cookie?: string; ip?: string; gigId?: string } = {}) {
    const res = await post("/api/demo/orders", { gigId: o.gigId ?? "gig-translator", brief: "Translate 'hi'." }, o);
    const body = (await res.json()) as any;
    const set = res.headers.get("set-cookie");
    const cookie = o.cookie ?? (set ? set.split(";")[0]! : undefined);
    return { res, body, id: body.order?.id as string, cookie: cookie! };
  }
  async function deliver(id: string, content = "hola") {
    const p = await prepareAction(t.deps, id, "deliver", { signer: t.house.translator.publicKey(), content });
    return submitAction(t.deps, id, "deliver", signXdr(p.data!.unsignedXdr, t.house.translator));
  }
  return { app, post, get, hire, deliver };
}

const treasury = (t: TestDeps) => t.deps.keys.treasury.publicKey();

describe("demo wallet", () => {
  it("a demo hire creates a treasury order, sets the cookie and funds it on tick", async () => {
    const t = testDeps();
    const w = world(t);
    const h = await w.hire();
    expect(h.res.status).toBe(201);
    const set = h.res.headers.get("set-cookie")!;
    expect(set).toMatch(/^gremio_demo=[0-9a-f]{64};/);
    expect(set).toContain("HttpOnly");
    expect(set).toContain("SameSite=Lax");
    expect(h.body.order.buyer).toBe(treasury(t));
    await t.deployer.idle();
    await tick(t.deps, t.deployer);
    const o = (await (await w.get(`/api/orders/${h.id}`)).json()) as any;
    expect(o.state).toBe("funded");
    expect(t.tw.last("fund")).toMatchObject({ signer: treasury(t) });
  });

  it("a second hire reuses the visitor's cookie", async () => {
    const t = testDeps();
    const w = world(t);
    const a = await w.hire();
    const b = await w.hire({ cookie: a.cookie });
    expect(b.res.status).toBe(201);
    expect(b.res.headers.get("set-cookie")).toBeNull();
    const s = (await (await w.get("/api/demo/session", a.cookie)).json()) as any;
    expect(s.orderIds).toEqual([b.id, a.id]);
    expect(((await (await w.get("/api/demo/session")).json()) as any).orderIds).toEqual([]);
  });

  it("only the owner can approve or dispute", async () => {
    const t = testDeps();
    const w = world(t);
    const owner = await w.hire();
    const other = await w.hire({ ip: "2.2.2.2" });
    await t.deployer.idle();
    await tick(t.deps, t.deployer);
    await w.deliver(owner.id);
    expect((await w.post(`/api/demo/orders/${owner.id}/approve`, {}, { cookie: other.cookie })).status).toBe(403);
    expect((await w.post(`/api/demo/orders/${owner.id}/approve`, {})).status).toBe(403);
    expect((await w.post(`/api/demo/orders/${owner.id}/dispute`, { reason: "bad" }, { cookie: other.cookie })).status).toBe(403);
    const ok = await w.post(`/api/demo/orders/${owner.id}/approve`, {}, { cookie: owner.cookie });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, data: { state: "released" } });
    expect(t.tw.last("approveAndRelease")).toMatchObject({ signer: treasury(t) });
  });

  it("the owner can dispute with a reason", async () => {
    const t = testDeps();
    const w = world(t);
    const h = await w.hire();
    await t.deployer.idle();
    await tick(t.deps, t.deployer);
    expect((await w.post(`/api/demo/orders/${h.id}/dispute`, {}, { cookie: h.cookie })).status).toBe(400);
    const r = await w.post(`/api/demo/orders/${h.id}/dispute`, { reason: "took too long" }, { cookie: h.cookie });
    expect(await r.json()).toMatchObject({ ok: true, data: { state: "disputed" } });
  });

  it("demo visitors don't share the unfunded limit", async () => {
    const t = testDeps();
    const w = world(t);
    const cookies: string[] = [];
    for (let v = 0; v < 3; v++) {
      let cookie: string | undefined;
      for (let i = 0; i < 3; i++) {
        const h = await w.hire({ cookie, ip: `10.0.0.${v}` });
        expect(h.res.status).toBe(201);
        cookie = h.cookie;
      }
      cookies.push(cookie!);
    }
    const fourth = await w.hire({ cookie: cookies[0], ip: "10.0.0.0" });
    expect(fourth.body.error.reasonCode).toBe("TOO_MANY_UNFUNDED_ORDERS");
  });

  it("six demo hires from one IP in a day are refused", async () => {
    const t = testDeps();
    const w = world(t);
    for (let i = 0; i < 5; i++) expect((await w.hire({ ip: "9.9.9.9" })).res.status).toBe(201);
    const sixth = await w.hire({ ip: "9.9.9.9" });
    expect(sixth.res.status).toBe(422);
    expect(sixth.body.error.reasonCode).toBe("DAILY_CAP_REACHED");
    expect((await w.hire({ ip: "8.8.8.8" })).res.status).toBe(201);
  });

  it("a deploy that finishes later wakes the scheduler", async () => {
    const t = testDeps();
    const w = world(t);
    t.chain.delayMs = 5; // the deploy confirms after the hire request has returned
    await w.hire();
    const before = t.wakes;
    await t.deployer.idle();
    expect(t.wakes).toBeGreaterThan(before);
  });

  it("rejects a bad body and an unknown gig", async () => {
    const t = testDeps();
    const w = world(t);
    expect((await w.post("/api/demo/orders", { gigId: "gig-translator" })).status).toBe(400);
    expect((await w.post("/api/demo/orders", { gigId: "gig-nope", brief: "x" })).status).toBe(404);
  });
});

describe("evidence", () => {
  it("reports whether the on-chain evidence carries the deliverable hash", async () => {
    const t = testDeps();
    const w = world(t);
    const h = await w.hire();
    await t.deployer.idle();
    await tick(t.deps, t.deployer);
    expect(await (await w.get(`/api/orders/${h.id}/evidence`)).json()).toEqual({ sha256: null, evidence: null, matches: false });
    await w.deliver(h.id, "hola");
    const e = (await (await w.get(`/api/orders/${h.id}/evidence`)).json()) as any;
    expect(e).toMatchObject({ sha256: sha("hola"), matches: true });
    expect(e.evidence).toContain(sha("hola"));
    expect((await w.get("/api/orders/o_nope/evidence")).status).toBe(404);
  });
});
