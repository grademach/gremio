import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { signXdr, toStroops } from "@gremio/core";
import { createApp } from "../src/app.js";
import { SETUP_PER_IP_PER_HOUR } from "../src/routes/wallet.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";
import { fakeUnsignedTx } from "./helpers/tx.js";

function world(t: TestDeps) {
  const app = createApp(t.deps, { deployer: t.deployer });
  const post = async (path: string, body: unknown = {}, ip = "1.1.1.1") => {
    const res = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const get = async (path: string) => {
    const res = await app.request(path);
    return { status: res.status, body: (await res.json()) as any };
  };
  return { post, get };
}

describe("wallet onboarding", () => {
  it("a brand-new wallet gets friendbot, then one tx with a trustline and a 20 USDC buy, then balances", async () => {
    const t = testDeps();
    const w = world(t);
    const kp = Keypair.random();
    const me = kp.publicKey();
    t.chain.missing.add(me);

    expect((await w.get(`/api/wallet/${me}`)).body).toEqual({ address: me, exists: false, xlm: "0", usdc: null });

    const s = await w.post(`/api/wallet/${me}/setup`);
    expect(s.status).toBe(200);
    expect(t.chain.friendbotCalls).toEqual([me]);
    expect(s.body.wallet).toMatchObject({ exists: true, usdc: null });
    expect(s.body.setup.buy).toBe("20");

    const done = await w.post(`/api/wallet/${me}/setup/submit`, { signedXdr: signXdr(s.body.setup.unsignedXdr, kp) });
    expect(done.status).toBe(200);
    expect(done.body.wallet.usdc).toBe("20");
    expect(t.chain.submitted).toHaveLength(1);
  });

  it("an existing wallet with some USDC only tops up, and a full one has nothing to sign", async () => {
    const t = testDeps();
    const w = world(t);
    const me = Keypair.random().publicKey();
    t.chain.usdc.set(me, toStroops(15));
    const s = await w.post(`/api/wallet/${me}/setup`);
    expect(t.chain.friendbotCalls).toEqual([]);
    expect(s.body.setup.buy).toBe("5");
    t.chain.usdc.set(me, toStroops(25));
    expect((await w.post(`/api/wallet/${me}/setup`)).body.setup).toBeNull();
  });

  it("the relay refuses anything but this wallet's own signed setup tx", async () => {
    const t = testDeps();
    const w = world(t);
    const kp = Keypair.random();
    const me = kp.publicKey();
    t.chain.usdc.set(me, null);
    const s = await w.post(`/api/wallet/${me}/setup`);
    // unsigned
    expect((await w.post(`/api/wallet/${me}/setup/submit`, { signedXdr: s.body.setup.unsignedXdr })).status).toBe(422);
    // signed by someone else
    expect((await w.post(`/api/wallet/${me}/setup/submit`, { signedXdr: signXdr(s.body.setup.unsignedXdr, Keypair.random()) })).status).toBe(422);
    // a different kind of tx, properly signed
    const other = signXdr(fakeUnsignedTx(me).unsignedXdr, kp);
    const r = await w.post(`/api/wallet/${me}/setup/submit`, { signedXdr: other });
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/not a setup step/);
    expect(t.chain.submitted).toEqual([]);
  });

  it("rejects bad addresses and rate-limits setups per IP", async () => {
    const t = testDeps();
    const w = world(t);
    expect((await w.get(`/api/wallet/nope`)).status).toBe(400);
    expect((await w.post(`/api/wallet/nope/setup`)).status).toBe(400);
    for (let i = 0; i < SETUP_PER_IP_PER_HOUR; i++) expect((await w.post(`/api/wallet/${Keypair.random().publicKey()}/setup`, {}, "9.9.9.9")).status).toBe(200);
    const r = await w.post(`/api/wallet/${Keypair.random().publicKey()}/setup`, {}, "9.9.9.9");
    expect(r.status).toBe(429);
    expect((await w.post(`/api/wallet/${Keypair.random().publicKey()}/setup`, {}, "8.8.8.8")).status).toBe(200);
  });

  it("a friendbot or DEX failure comes back as a readable error, not a 500", async () => {
    const t = testDeps();
    const w = world(t);
    t.chain.buildSetupTx = async () => {
      throw new Error("no XLM->USDC path on the testnet DEX right now");
    };
    const r = await w.post(`/api/wallet/${Keypair.random().publicKey()}/setup`);
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/no XLM->USDC path/);
  });
});
