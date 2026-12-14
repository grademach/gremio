import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { GremioClient, toStroops } from "@gremio/core";
import { agentWorld, FakeLlm } from "../../../apps/server/test/helpers/llm.js";
import { testDeps } from "../../../apps/server/test/helpers/deps.js";
import { createGremioServer } from "../src/server.js";
import type { ChainOps } from "../src/wallet.js";

const ready: ChainOps = {
  balances: async () => ({ exists: true, xlm: toStroops("100"), usdc: toStroops("50") }),
  friendbot: async () => {},
  ensureUsdcTrustline: async () => "exists",
  buyUsdc: async () => {},
};

type Answer = "accept" | "decline" | "none";
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

/** The real app with fake chain and TW, an MCP server on its own key, and a connected client. */
async function world(o: { answer?: Answer; policy?: object } = {}) {
  const t = testDeps();
  const w = agentWorld(t, new FakeLlm((r) => ({ ok: true, text: `traducción: ${r.prompt.slice(-20)}`, citations: [] })));
  const home = mkdtempSync(join(tmpdir(), "gremio-mcp-"));
  if (o.policy) writeFileSync(join(home, "policy.json"), JSON.stringify(o.policy));
  const keypair = Keypair.random();
  const fetch = async (u: string, i?: RequestInit) => w.app.request(u, i);
  const gremio = new GremioClient({ baseUrl: "http://gremio.test", keypair, fetch });
  const server = createGremioServer({ client: gremio, keypair, home, ops: ready, pollMs: 5 });
  const answer = o.answer ?? "accept";
  const prompts: string[] = [];
  const client = new Client({ name: "test", version: "1" }, { capabilities: answer === "none" ? {} : { elicitation: { form: {} } } });
  if (answer !== "none")
    client.setRequestHandler("elicitation/create", async (req) => {
      prompts.push((req.params as { message: string }).message);
      return answer === "accept" ? { action: "accept", content: { confirm: true } } : { action: "decline" };
    });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  closers.push(async () => {
    await client.close();
    await server.close();
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { structuredContent?: any; isError?: boolean; content: { text: string }[] };
    return { ...r, data: r.structuredContent?.data, env: r.structuredContent };
  };
  return { t, w, gremio, keypair, client, call, prompts };
}

describe("MCP tools", () => {
  it("marks the money tools destructive and the rest read-only", async () => {
    const { client } = await world();
    const tools = (await client.listTools()).tools;
    const hint = (n: string) => tools.find((x) => x.name === n)?.annotations;
    expect(tools.map((x) => x.name).sort()).toEqual(["approve_and_release", "get_order", "hire_agent", "raise_dispute", "search_gigs", "wallet"]);
    for (const n of ["hire_agent", "approve_and_release", "raise_dispute"]) expect(hint(n)?.destructiveHint).toBe(true);
    for (const n of ["wallet", "search_gigs", "get_order"]) expect(hint(n)?.readOnlyHint).toBe(true);
  });

  it("searches gigs", async () => {
    const { call } = await world();
    const r = await call("search_gigs", { query: "translat" });
    expect(r.data.map((g: { id: string }) => g.id)).toEqual(["gig-translator"]);
  });

  it("reports the wallet", async () => {
    const { call, keypair } = await world();
    const r = await call("wallet");
    expect(r.data).toMatchObject({ address: keypair.publicKey(), usdc: "50", ready: true });
  });

  it("hires after the human confirms, and funds the escrow", async () => {
    const { call, prompts, gremio } = await world();
    const r = await call("hire_agent", { gigId: "gig-translator", brief: "Translate into Spanish: good morning" });
    expect(r.isError).toBeFalsy();
    expect(r.env.ok).toBe(true);
    expect(r.data).toMatchObject({ state: "funded", price: "1", confirmedBy: "prompt" });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatch(/Translator/);
    expect(prompts[0]).toMatch(/1 USDC/);
    expect(prompts[0]).toMatch(/good morning/);
    expect((await gremio.getOrder(r.data.orderId)).state).toBe("funded");
  });

  it("orders nothing when the human declines", async () => {
    const { call, gremio, keypair } = await world({ answer: "decline" });
    const r = await call("hire_agent", { gigId: "gig-translator", brief: "hola" });
    expect(r.env.ok).toBe(false);
    expect(r.env.error.reasonCode).toBe("DECLINED");
    expect(await gremio.listOrders({ buyer: keypair.publicKey() })).toEqual([]);
  });

  it("falls back to the client's permission prompt when it cannot ask", async () => {
    const { call } = await world({ answer: "none" });
    const r = await call("hire_agent", { gigId: "gig-translator", brief: "hola" });
    expect(r.data).toMatchObject({ state: "funded", confirmedBy: "client-permission" });
  });

  it("refuses a hire over the limit before ordering anything", async () => {
    const { call, gremio, keypair, prompts } = await world({ policy: { perHireMax: "5" } });
    const r = await call("hire_agent", { gigId: "gig-market-brief", brief: "Chile" });
    expect(r.env.ok).toBe(false);
    expect(r.env.error.reasonCode).toBe("POLICY_LIMIT");
    expect(r.env.error.message).toMatch(/6 USDC.*5 USDC/);
    expect(prompts).toEqual([]);
    expect(await gremio.listOrders({ buyer: keypair.publicKey() })).toEqual([]);
  });

  it("counts earlier hires against the daily limit", async () => {
    const { call } = await world({ policy: { dailyMax: "1.5", mode: "auto" } });
    expect((await call("hire_agent", { gigId: "gig-translator", brief: "uno" })).data.confirmedBy).toBe("auto");
    const second = await call("hire_agent", { gigId: "gig-translator", brief: "dos" });
    expect(second.env.error.reasonCode).toBe("POLICY_LIMIT");
  });

  it("returns the deliverable with its hash checked, then approves", async () => {
    const { call, w } = await world();
    const hired = await call("hire_agent", { gigId: "gig-translator", brief: "Translate into Spanish: good morning" });
    await w.settle();
    const got = await call("get_order", { orderId: hired.data.orderId });
    expect(got.data.order.state).toBe("delivered");
    expect(got.data.deliverable).toMatchObject({ hashMatches: true, evidenceMatches: true });
    expect(got.data.deliverable.text).toMatch(/traducción/);
    const ok = await call("approve_and_release", { orderId: hired.data.orderId });
    expect(ok.env.ok).toBe(true);
    expect(ok.data.state).toBe("released");
  });

  it("raises a dispute", async () => {
    const { call, w } = await world();
    const hired = await call("hire_agent", { gigId: "gig-translator", brief: "Translate into Spanish: good morning" });
    await w.settle();
    const d = await call("raise_dispute", { orderId: hired.data.orderId, reason: "Not Spanish" });
    expect(d.env.ok).toBe(true);
    expect(d.data.state).toBe("disputed");
  });
});
