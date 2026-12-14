import type { z } from "zod";
import { GremioClient } from "@gremio/core";
import type { Llm, LlmJson, LlmText } from "../../src/agents/llm.js";
import { createApp } from "../../src/app.js";
import { Runner } from "../../src/agents/runner.js";
import type { TestDeps } from "./deps.js";

type TextReq = Parameters<Llm["text"]>[0];
type JsonReq = { system: string; prompt: string; name: string };

/** Scripted model: handlers decide each answer; every call is recorded. */
export class FakeLlm implements Llm {
  calls: ({ kind: "text" } & TextReq | { kind: "json" } & JsonReq)[] = [];
  constructor(
    public onText: (r: TextReq) => LlmText = (r) => ({ ok: true, text: `done: ${r.prompt.slice(0, 40)}`, citations: [] }),
    public onJson: (r: JsonReq) => unknown = () => ({ ok: false, kind: "error", message: "no json handler" }),
  ) {}
  async text(r: TextReq): Promise<LlmText> {
    this.calls.push({ kind: "text", ...r });
    return this.onText(r);
  }
  async json<T>(r: { system: string; prompt: string; name: string; schema: z.ZodType<T> }): Promise<LlmJson<T>> {
    this.calls.push({ kind: "json", system: r.system, prompt: r.prompt, name: r.name });
    const out = this.onJson(r) as LlmJson<unknown>;
    if (!out.ok) return out;
    const p = r.schema.safeParse(out.value);
    return p.success ? { ok: true, value: p.data } : { ok: false, kind: "error", message: p.error.message };
  }
  count = (kind: "text" | "json") => this.calls.filter((c) => c.kind === kind).length;
}

/** The app, a runner with every house agent, and a buyer client, all in-process. */
export function agentWorld(t: TestDeps, llm: Llm) {
  const app = createApp(t.deps, { deployer: t.deployer });
  const fetch = async (u: string, i?: RequestInit) => app.request(u, i);
  const runner = new Runner(t.deps, { llm, keys: t.house, fetch });
  const buyer = new GremioClient({ baseUrl: "http://gremio.test", keypair: t.buyer, fetch });
  const client = (kp: ConstructorParameters<typeof GremioClient>[0]["keypair"]) => new GremioClient({ baseUrl: "http://gremio.test", keypair: kp, fetch });
  return {
    app,
    runner,
    buyer,
    client,
    /** Hire a gig as the test buyer and fund it. */
    async funded(gigId: string, brief: string) {
      const o = await buyer.createOrder({ gigId, brief });
      await t.deployer.idle();
      const f = await buyer.act(o.id, "fund");
      if (!f.ok) throw new Error(JSON.stringify(f.error));
      return o.id;
    },
    /** Run the agents until they have nothing left to do (or `rounds` runs). Returns the rounds used. */
    async settle(rounds = 30) {
      for (let i = 1; i <= rounds; i++) {
        const { busy } = await runner.run();
        await t.deployer.idle();
        if (!busy) return i;
      }
      return rounds;
    },
  };
}
