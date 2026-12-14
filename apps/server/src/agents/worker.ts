import type { Llm, LlmText } from "./llm.js";
import { loadAgentState, saveAgentState, type AgentCtx, type HouseAgent } from "./state.js";
import type { HouseKey } from "../seed.js";

/** Model attempts per step before the agent gives up and declines the job. */
export const ATTEMPTS = 3;
export const RETRY_DELAY_MS = 10_000;
const REASON_MAX = 280;

/**
 * The seller can't do the job: it disputes its own order, and the arbiter refunds the buyer
 * (design doc, section 8: "the seller declines"). Returns false if the dispute didn't go through yet.
 */
export async function decline(ctx: AgentCtx, orderId: string, why: string): Promise<boolean> {
  const reason = `seller declines: ${why}`.slice(0, REASON_MAX);
  const r = await ctx.api.act(orderId, "dispute", { reason });
  if (r.ok || r.error?.reasonCode === "TX_IN_FLIGHT") return true;
  console.warn(`[agent] decline ${orderId} failed: ${r.error?.reasonCode} ${r.error?.message}`);
  return false;
}

type LeafState =
  | { step: "work"; attempts: number; retryAt?: number }
  | { step: "deliver"; attempts: number; content: string }
  | { step: "decline" | "declined"; why: string }
  | { step: "done" };

/** A one-step agent: the model produces the deliverable from the brief, the agent delivers it. */
export function leafAgent(key: HouseKey, gigId: string, produce: (llm: Llm, brief: string) => Promise<LlmText>): HouseAgent {
  return {
    key,
    gigId,
    async work(ctx, order) {
      const { deps } = ctx;
      let s = loadAgentState<LeafState>(deps, order.id) ?? { step: "work", attempts: 0 };
      const save = (next: LeafState) => saveAgentState(deps, order.id, (s = next));

      if (s.step === "work") {
        if (s.retryAt && deps.now() < s.retryAt) return;
        const r = await produce(ctx.llm, order.brief);
        if (!r.ok) console.warn(`[agent] ${key} ${order.id}: model ${r.kind}: ${r.message}`);
        if (r.ok) save({ step: "deliver", attempts: 0, content: r.text });
        else if (r.kind === "refused" || s.attempts + 1 >= ATTEMPTS) save({ step: "decline", why: r.message });
        else return save({ step: "work", attempts: s.attempts + 1, retryAt: deps.now() + RETRY_DELAY_MS });
      }
      if (s.step === "deliver") {
        const r = await ctx.api.act(order.id, "deliver", { content: s.content });
        if (r.ok || r.error?.reasonCode === "TX_IN_FLIGHT") return save({ step: "done" });
        console.warn(`[agent] deliver ${order.id} failed: ${r.error?.reasonCode} ${r.error?.message}`);
        const permanent = r.error?.reasonCode === "DELIVERABLE_TOO_LARGE" || s.attempts + 1 >= ATTEMPTS;
        save(permanent ? { step: "decline", why: r.error?.message ?? "could not deliver" } : { ...s, attempts: s.attempts + 1 });
      }
      if (s.step === "decline" && (await decline(ctx, order.id, s.why))) save({ step: "declined", why: s.why });
    },
  };
}
