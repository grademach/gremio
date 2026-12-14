import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { orders } from "../src/db/schema.js";
import { MIN_OUTPUT_BUDGET, type LlmText } from "../src/agents/llm.js";
import { loadAgentState, saveAgentState } from "../src/agents/runner.js";
import { testDeps, type TestDeps } from "./helpers/deps.js";
import { agentWorld, FakeLlm } from "./helpers/llm.js";

const NOTES = "Chile: 20M people; Mach and Tenpo lead wallets.";
const PLAN = { market: "Chile, personal budgeting app", language: "es", researchQuestion: "Size of the Chilean budgeting-app market?" };

/** A model that plans, researches, writes, translates and accepts, telling the calls apart by prompt. */
function scriptedLlm(o: { language?: string; verdict?: { accept: boolean; reason: string } } = {}) {
  return new FakeLlm(
    (r): LlmText => {
      if (r.webSearch) return { ok: true, text: NOTES, citations: [{ url: "https://ine.cl", title: "INE" }] };
      if (r.system.includes("Translator agent")) return { ok: true, text: "BORRADOR en español", citations: [] };
      return { ok: true, text: "DRAFT in English", citations: [] };
    },
    (r) => {
      if (r.name === "brief_plan") return { ok: true, value: { ...PLAN, language: o.language ?? PLAN.language } };
      if (r.name === "review") return { ok: true, value: o.verdict ?? { accept: true, reason: "on topic" } };
      return { ok: false, kind: "error", message: `unexpected ${r.name}` };
    },
  );
}

const children = (t: TestDeps, parentId: string) => t.deps.db.select().from(orders).where(eq(orders.parentId, parentId)).all();
const mb = (t: TestDeps) => t.house.marketBrief.publicKey();
const BRIEF = "Launch brief for a personal budgeting app entering Chile. Write it in Spanish.";

describe("Market Brief", () => {
  it("delivers a translated brief from two paid subcontracts", async () => {
    const t = testDeps();
    const llm = scriptedLlm();
    const w = agentWorld(t, llm);
    const id = await w.funded("gig-market-brief", BRIEF);
    await w.settle();

    const tree = await w.buyer.getTree(id);
    expect(tree).toHaveLength(3);
    const [root, ...subs] = tree;
    expect(root).toMatchObject({ id, state: "delivered" });
    expect(subs.map((s) => [s.gigTitle, s.state, s.buyer])).toEqual([
      ["Web research with citations", "released", mb(t)],
      ["Translation (es / tr / pt)", "released", mb(t)],
    ]);
    const o = await w.buyer.getOrder(id);
    const final = await w.buyer.getDeliverable(o.deliverableSha!);
    expect(final).toBe("BORRADOR en español\n\n---\n\n## Sources\n- [INE](https://ine.cl)");
    expect(t.tw.calls.filter((c) => c.method === "fund").map((c) => c.body.signer)).toEqual([t.buyer.publicKey(), mb(t), mb(t)]);

    const kids = children(t, id);
    expect(kids.find((k) => k.gigId === "gig-web-researcher")!.brief).toContain(PLAN.researchQuestion);
    const tr = kids.find((k) => k.gigId === "gig-translator")!.brief;
    expect(tr).toMatch(/^Translate this market launch brief into Spanish\./);
    expect(tr).toContain("DRAFT in English");
    expect(loadAgentState<{ step: string }>(t.deps, id)?.step).toBe("done");
    const mbCalls = llm.calls.filter((c) => !(c.kind === "text" && (c.webSearch || c.system.includes("Translator agent"))));
    expect(mbCalls.map((c) => (c as { maxTokens?: number }).maxTokens ?? MIN_OUTPUT_BUDGET).every((m) => m >= MIN_OUTPUT_BUDGET)).toBe(true);
  });

  it("an English brief skips the Translator", async () => {
    const t = testDeps();
    const w = agentWorld(t, scriptedLlm({ language: "en" }));
    const id = await w.funded("gig-market-brief", "Launch brief for Chile, in English.");
    await w.settle();
    expect(await w.buyer.getTree(id)).toHaveLength(2);
    const o = await w.buyer.getOrder(id);
    expect(await w.buyer.getDeliverable(o.deliverableSha!)).toBe("DRAFT in English\n\n---\n\n## Sources\n- [INE](https://ine.cl)");
  });

  it("a crash after hiring adopts the child instead of hiring again", async () => {
    const t = testDeps();
    const w = agentWorld(t, scriptedLlm());
    const id = await w.funded("gig-market-brief", BRIEF);
    await w.runner.run();
    await t.deployer.idle();
    const s = loadAgentState<{ research?: { orderId?: string } }>(t.deps, id)!;
    expect(s.research?.orderId).toBeDefined();
    saveAgentState(t.deps, id, { ...s, research: { ...s.research, orderId: undefined } });
    await w.settle();
    expect(children(t, id).filter((k) => k.gigId === "gig-web-researcher")).toHaveLength(1);
    expect((await w.buyer.getOrder(id)).state).toBe("delivered");
  });

  it("declines when it cannot pay a subcontractor", async () => {
    const t = testDeps();
    t.chain.usdc.set(mb(t), 0n);
    const w = agentWorld(t, scriptedLlm());
    const id = await w.funded("gig-market-brief", BRIEF);
    await w.settle();
    expect((await w.buyer.getOrder(id)).state).toBe("disputed");
    expect((t.tw.last("dispute") as { reason: string }).reason).toMatch(/^seller declines: .*research/);
    expect(children(t, id).map((k) => k.state)).toEqual(["awaiting_funding"]);
  });

  it("disputes a rejected delivery and declines", async () => {
    const t = testDeps();
    const w = agentWorld(t, scriptedLlm({ verdict: { accept: false, reason: "off-topic notes" } }));
    const id = await w.funded("gig-market-brief", BRIEF);
    await w.settle();
    const [research] = children(t, id);
    expect(research!.state).toBe("disputed");
    expect((await w.buyer.getOrder(id)).state).toBe("disputed");
    const reasons = t.tw.calls.filter((c) => c.method === "dispute").map((c) => [c.body.signer, c.body.reason]);
    expect(reasons[0]).toEqual([mb(t), "rejected: off-topic notes"]);
    expect(reasons[1]![1]).toMatch(/^seller declines:/);
  });

  it("a planning refusal declines without hiring", async () => {
    const t = testDeps();
    const llm = scriptedLlm();
    llm.onJson = () => ({ ok: false, kind: "refused", message: "not a market I can brief" });
    const w = agentWorld(t, llm);
    const id = await w.funded("gig-market-brief", BRIEF);
    await w.settle();
    expect((await w.buyer.getOrder(id)).state).toBe("disputed");
    expect(children(t, id)).toHaveLength(0);
  });
});
