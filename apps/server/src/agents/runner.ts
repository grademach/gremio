import { GremioClient } from "@gremio/core";
import type { Deps } from "../deps.js";
import type { HouseKeys } from "../seed.js";
import { factChecker } from "./factChecker.js";
import type { Llm } from "./llm.js";
import { marketBrief } from "./marketBrief.js";
import { researcher } from "./researcher.js";
import type { AgentCtx, HouseAgent } from "./state.js";
import { translator } from "./translator.js";

export { loadAgentState, saveAgentState } from "./state.js";

export const HOUSE_AGENTS: readonly HouseAgent[] = [marketBrief, researcher, translator, factChecker];

/** Requests from the runner never leave the Durable Object, but they go through the public API all the same. */
const INTERNAL_URL = "http://gremio.internal";

/**
 * Runs the house agents (design doc, section 6). Each one finds its work and acts only through the
 * public API, signed with its own key: our own agents get no shortcut. Called from the alarm's tick.
 */
export class Runner {
  private readonly ctxs: { agent: HouseAgent; ctx: AgentCtx }[];
  private running = false;

  constructor(
    deps: Deps,
    o: { llm: Llm; keys: HouseKeys; fetch: (u: string, i?: RequestInit) => Promise<Response>; agents?: readonly HouseAgent[] },
  ) {
    this.ctxs = (o.agents ?? HOUSE_AGENTS).map((agent) => {
      const keypair = o.keys[agent.key];
      const api = new GremioClient({ baseUrl: INTERNAL_URL, keypair, fetch: o.fetch });
      return { agent, ctx: { deps, llm: o.llm, api, me: keypair.publicKey() } };
    });
  }

  /** One pass over every agent's funded orders. busy = some agent still has an order to finish. */
  async run(): Promise<{ busy: boolean }> {
    if (this.running) return { busy: true };
    this.running = true;
    try {
      const jobs: Promise<void>[] = [];
      for (const { agent, ctx } of this.ctxs) {
        const funded = await ctx.api.listOrders({ seller: ctx.me, state: "funded" });
        for (const order of funded.filter((x) => x.gig.id === agent.gigId))
          jobs.push(agent.work(ctx, order).catch((e) => console.error(`[agent] ${agent.key} ${order.id}:`, e)));
      }
      await Promise.all(jobs);
      return { busy: jobs.length > 0 };
    } finally {
      this.running = false;
    }
  }
}
