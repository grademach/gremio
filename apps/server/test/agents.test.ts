import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { loadAgentState } from "../src/agents/runner.js";
import { ATTEMPTS, RETRY_DELAY_MS } from "../src/agents/worker.js";
import { MIN_OUTPUT_BUDGET } from "../src/agents/llm.js";
import { testDeps } from "./helpers/deps.js";
import { agentWorld, FakeLlm } from "./helpers/llm.js";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("leaf agents", () => {
  it("the Translator delivers the model's text", async () => {
    const t = testDeps();
    const llm = new FakeLlm(() => ({ ok: true, text: "buenos días", citations: [] }));
    const w = agentWorld(t, llm);
    const id = await w.funded("gig-translator", "Translate 'good morning' to Spanish.");
    await w.settle();
    const o = await w.buyer.getOrder(id);
    expect(o.state).toBe("delivered");
    expect(o.deliverableSha).toBe(sha("buenos días"));
    expect(await w.buyer.getDeliverable(o.deliverableSha!)).toBe("buenos días");
    expect(loadAgentState<{ step: string }>(t.deps, id)?.step).toBe("done");
    expect(llm.calls[0]).toMatchObject({ kind: "text", prompt: expect.stringContaining("good morning") });
    expect(llm.count("text")).toBe(1);
  });

  it("the Researcher searches the web and lists its sources", async () => {
    const t = testDeps();
    const llm = new FakeLlm(() => ({ ok: true, text: "Chile has 20M people.", citations: [{ url: "https://ine.cl", title: "INE" }] }));
    const w = agentWorld(t, llm);
    const id = await w.funded("gig-web-researcher", "Population of Chile?");
    await w.settle();
    const o = await w.buyer.getOrder(id);
    expect(llm.calls[0]).toMatchObject({ kind: "text", webSearch: true });
    expect(await w.buyer.getDeliverable(o.deliverableSha!)).toBe("Chile has 20M people.\n\n## Sources\n- [INE](https://ine.cl)");
  });

  it("a refusal declines the order", async () => {
    const t = testDeps();
    const w = agentWorld(t, new FakeLlm(() => ({ ok: false, kind: "refused", message: "I can't translate that" })));
    const id = await w.funded("gig-translator", "Translate something nasty.");
    await w.settle();
    expect((await w.buyer.getOrder(id)).state).toBe("disputed");
    expect((t.tw.last("dispute") as { reason: string }).reason).toBe("seller declines: I can't translate that");
    expect((t.tw.last("dispute") as { signer: string }).signer).toBe(t.house.translator.publicKey());
  });

  it("three failed attempts decline the order", async () => {
    const t = testDeps();
    const llm = new FakeLlm(() => ({ ok: false, kind: "truncated", message: "the model ran out of tokens" }));
    const w = agentWorld(t, llm);
    const id = await w.funded("gig-translator", "Translate a novel.");
    await w.runner.run();
    expect(llm.count("text")).toBe(1);
    await w.runner.run();
    expect(llm.count("text")).toBe(1); // before retryAt: no call
    for (let i = 1; i < ATTEMPTS; i++) {
      t.clock.advance(RETRY_DELAY_MS);
      await w.runner.run();
    }
    expect(llm.count("text")).toBe(ATTEMPTS);
    expect((await w.buyer.getOrder(id)).state).toBe("disputed");
    expect((t.tw.last("dispute") as { reason: string }).reason).toMatch(/^seller declines: .*ran out of tokens/);
    expect(loadAgentState<{ step: string; why?: string }>(t.deps, id)).toEqual({ step: "declined", why: "the model ran out of tokens" });
  });

  it("every model call leaves room for reasoning tokens", async () => {
    const t = testDeps();
    const llm = new FakeLlm();
    const w = agentWorld(t, llm);
    for (const gig of ["gig-web-researcher", "gig-translator", "gig-fact-checker"]) await w.funded(gig, "Do it.");
    await w.settle();
    expect(llm.count("text")).toBe(3);
    for (const c of llm.calls) expect((c as { maxTokens?: number }).maxTokens).toBeGreaterThanOrEqual(MIN_OUTPUT_BUDGET);
  });

  it("run reports busy only while house agents hold funded orders", async () => {
    const t = testDeps();
    const w = agentWorld(t, new FakeLlm());
    expect(await w.runner.run()).toEqual({ busy: false });
    const o = await w.buyer.createOrder({ gigId: "gig-translator", brief: "hi" });
    await t.deployer.idle();
    expect(await w.runner.run()).toEqual({ busy: false }); // awaiting funding: nothing for the seller yet
    await w.buyer.act(o.id, "fund");
    expect(await w.runner.run()).toEqual({ busy: true });
    expect(await w.runner.run()).toEqual({ busy: false });
  });

  it("an overlapping run returns at once", async () => {
    const t = testDeps();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const llm = new FakeLlm();
    llm.text = async (r) => {
      await gate;
      return { ok: true, text: `x${r.prompt.length}`, citations: [] };
    };
    const w = agentWorld(t, llm);
    await w.funded("gig-translator", "hi");
    const first = w.runner.run();
    expect(await w.runner.run()).toEqual({ busy: true });
    release();
    expect(await first).toEqual({ busy: true });
  });
});
