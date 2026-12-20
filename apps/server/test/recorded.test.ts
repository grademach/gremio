import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { loadConfig } from "../src/config.js";
import { RecordedLlm } from "../src/agents/recordedLlm.js";
import * as rec from "../src/agents/recorded.js";
import { SimChain, SimTw } from "../src/sim.js";
import { testDeps } from "./helpers/deps.js";
import { agentWorld } from "./helpers/llm.js";

/** A keyless demo: simulated TW and chain, recorded model. */
function demoWorld() {
  const t = testDeps();
  t.deps.tw = new SimTw(() => t.deps.db);
  t.deps.chain = new SimChain(0);
  t.deps.demo = true;
  t.clock.t = Date.now();
  return { t, w: agentWorld(t, new RecordedLlm(0)) };
}

const finalBrief = () => `${rec.TRANSLATION}\n\n---\n\n${rec.RESEARCH_NOTES.slice(rec.RESEARCH_NOTES.indexOf("## Sources"))}`;

describe("keyless demo", () => {
  it("replays the recorded Market Brief: three escrows, the real run's deliverable, no explorer links", async () => {
    const { w } = demoWorld();
    const id = await w.funded("gig-market-brief", "Lo que sea: el demo sigue el plan grabado.");
    await w.settle();

    const tree = await w.buyer.getTree(id);
    expect(tree.map((n) => [n.gigTitle, n.state])).toEqual([
      ["Market launch brief", "delivered"],
      ["Web research with citations", "released"],
      ["Translation (es / tr / pt)", "released"],
    ]);
    expect(tree.every((n) => n.explorerUrl === null)).toBe(true);

    const o = await w.buyer.getOrder(id);
    expect(await w.buyer.getDeliverable(o.deliverableSha!)).toBe(finalBrief());
    expect(o.events.every((e) => e.explorerUrl === null)).toBe(true);
    expect((await w.buyer.getEvidence(id)).matches).toBe(true);

    expect((await w.buyer.act(id, "approve_and_release")).ok).toBe(true);
    expect((await w.buyer.getOrder(id)).state).toBe("released");
  });

  it("each leaf gig answers its example brief", async () => {
    const { w } = demoWorld();
    const cases = [
      ["gig-web-researcher", rec.RESEARCH_EXAMPLE],
      ["gig-translator", rec.TRANSLATION_EXAMPLE],
      ["gig-fact-checker", rec.FACT_CHECK_EXAMPLE],
    ] as const;
    const ids = await Promise.all(cases.map(([gig]) => w.funded(gig, "ejemplo")));
    await w.settle();
    for (const [i, id] of ids.entries()) {
      const o = await w.buyer.getOrder(id);
      expect(o.state).toBe("delivered");
      expect(await w.buyer.getDeliverable(o.deliverableSha!)).toBe(cases[i]![1]);
    }
  });

  it("GREMIO_DEMO=1 reads no secret and ignores a model key", () => {
    const a = loadConfig({ GREMIO_DEMO: "1", OPENROUTER_API_KEY: "or-key" });
    expect(a).toMatchObject({ demo: true, twApiKey: null, openRouterApiKey: undefined });
    // Same keys after a restart, and every role has its own.
    expect(loadConfig({ GREMIO_DEMO: "1" }).keys.platform.publicKey()).toBe(a.keys.platform.publicKey());
    const all = [a.keys.platform.publicKey(), a.keys.admin, a.keys.arbiter, a.keys.treasury.publicKey(), ...Object.values(a.house).map((k: Keypair) => k.publicKey())];
    expect(new Set(all).size).toBe(8);
  });

  it("a simulated transaction confirms only after its ledger time", async () => {
    const chain = new SimChain(50);
    expect((await chain.waitForTx("h", 1)).status).toBe("NOT_FOUND");
    expect((await chain.waitForTx("h", 1_000)).status).toBe("SUCCESS");
  });
});
