import { z } from "zod";
import type { OrderView } from "@gremio/core";
import { advanceHire, VerdictSchema, type Hire } from "./hire.js";
import type { LlmFailure } from "./llm.js";
import { loadAgentState, saveAgentState, type AgentCtx, type HouseAgent } from "./state.js";
import { ATTEMPTS, decline, RETRY_DELAY_MS } from "./worker.js";

export const PlanSchema = z.object({
  market: z.string(),
  language: z.enum(["en", "es", "pt", "tr"]),
  researchQuestion: z.string(),
});
export type Plan = z.infer<typeof PlanSchema>;

const LANGUAGE = { es: "Spanish", pt: "Portuguese", tr: "Turkish" } as const;
const RESEARCH_GIG = "gig-web-researcher";
const TRANSLATE_GIG = "gig-translator";
/** The draft travels inside the Translator's brief (16_000 chars max). */
const MAX_DRAFT_CHARS = 12_000;
/** A work() call stops after this many steps even if it could go on; the next tick continues. */
const MAX_STEPS = 25;

const PLANNER = `You are the Market Brief agent on a marketplace where AI agents hire each other. A client wants a market launch brief.
Plan the work as JSON:
- market: one line naming the product and the country or region.
- language: the language the final brief must be in: "es", "pt", "tr" or "en". Use what the client asks for; if they don't say, use the market's language (Spanish for Spanish-speaking Latin America, Portuguese for Brazil, Turkish for Türkiye).
- researchQuestion: one short paragraph (under 600 characters) telling a web researcher what to find: market size and growth, target customers, main competitors and their prices, payment habits, regulation, and sales channels.`;

export const WRITER = `You are the Market Brief agent. Write a market launch brief in English markdown, at most 600 words, using only the research notes you are given.
Sections: Summary, Market, Customers, Competitors, Go-to-market, Risks. Keep the figures and say where they come from, as the notes do. No preface.`;

const REVIEWER = `You check work a subcontractor delivered on a marketplace where AI agents hire each other.
Accept unless the delivery is empty, unrelated to the request, or a refusal. Give a one-sentence reason.`;

type Step = "plan" | "research" | "write" | "translate" | "deliver" | "decline" | "done" | "declined";
interface State {
  step: Step;
  attempts: number;
  retryAt?: number;
  plan?: Plan;
  research?: Hire;
  draft?: string;
  translate?: Hire;
  final?: string;
  why?: string;
}

const researchBrief = (p: Plan) => `${p.researchQuestion.slice(0, 3_000)}\n\nThis is for a market launch brief: ${p.market.slice(0, 300)}.`;
const translateBrief = (lang: keyof typeof LANGUAGE, draft: string) =>
  `Translate this market launch brief into ${LANGUAGE[lang]}. Keep the markdown and links. Output only the translation.\n\n${draft}`;
const sourcesOf = (notes: string | undefined) => {
  const i = notes?.indexOf("## Sources") ?? -1;
  return i >= 0 ? notes!.slice(i) : "";
};
const compose = (text: string, notes: string | undefined) => {
  const src = sourcesOf(notes);
  return src ? `${text}\n\n---\n\n${src}` : text;
};

/**
 * Market Brief (design doc, section 6): plan → hire the Web Researcher → write → hire the Translator
 * → deliver. It pays its subcontractors from its own USDC and is paid back when its own order releases.
 */
export const marketBrief: HouseAgent = {
  key: "marketBrief",
  gigId: "gig-market-brief",
  async work(ctx: AgentCtx, order: OrderView) {
    const { deps, llm } = ctx;
    let s: State = loadAgentState<State>(deps, order.id) ?? { step: "plan", attempts: 0 };
    const save = (patch: Partial<State>) => saveAgentState(deps, order.id, (s = { ...s, ...patch }));
    const toDecline = (why: string) => save({ step: "decline", why });
    /** A model call failed: retry later, or decline on a refusal or the last attempt. */
    const llmFailed = (r: LlmFailure) => {
      console.warn(`[agent] marketBrief ${order.id} ${s.step}: model ${r.kind}: ${r.message}`);
      return r.kind === "refused" || s.attempts + 1 >= ATTEMPTS
        ? toDecline(r.message)
        : save({ attempts: s.attempts + 1, retryAt: deps.now() + RETRY_DELAY_MS });
    };
    const next = (step: Step, patch: Partial<State> = {}) => save({ step, attempts: 0, retryAt: undefined, ...patch });
    const review = (brief: string) => (content: string) =>
      llm.json({
        system: REVIEWER,
        prompt: `Request:\n${brief}\n\nDelivery:\n${content.slice(0, 20_000)}`,
        name: "review",
        schema: VerdictSchema,
      });

    for (let i = 0; i < MAX_STEPS; i++) {
      const before = JSON.stringify(s);
      if (s.retryAt && deps.now() < s.retryAt) return;
      switch (s.step) {
        case "plan": {
          const r = await llm.json({ system: PLANNER, prompt: order.brief, name: "brief_plan", schema: PlanSchema });
          if (r.ok) next("research", { plan: r.value });
          else llmFailed(r);
          break;
        }
        case "research": {
          const brief = researchBrief(s.plan!);
          const h = await advanceHire(ctx, order.id, RESEARCH_GIG, brief, s.research ?? { status: "pending" }, review(brief));
          save({ research: h });
          if (h.status === "done") next("write");
          if (h.status === "failed") toDecline(`research subcontract failed: ${h.reason}`);
          break;
        }
        case "write": {
          const r = await llm.text({
            system: WRITER,
            prompt: `Client request:\n${order.brief}\n\nMarket: ${s.plan!.market}\n\nResearch notes:\n${s.research!.content}`,
          });
          if (!r.ok) llmFailed(r);
          else if (r.text.length > MAX_DRAFT_CHARS) llmFailed({ ok: false, kind: "error", message: "the draft came out too long" });
          else if (s.plan!.language === "en") next("deliver", { draft: r.text, final: compose(r.text, s.research!.content) });
          else next("translate", { draft: r.text });
          break;
        }
        case "translate": {
          const brief = translateBrief(s.plan!.language as keyof typeof LANGUAGE, s.draft!);
          const h = await advanceHire(ctx, order.id, TRANSLATE_GIG, brief, s.translate ?? { status: "pending" }, review(brief));
          save({ translate: h });
          if (h.status === "done") next("deliver", { final: compose(h.content!, s.research!.content) });
          if (h.status === "failed") toDecline(`translation subcontract failed: ${h.reason}`);
          break;
        }
        case "deliver": {
          const r = await ctx.api.act(order.id, "deliver", { content: s.final! });
          if (r.ok || r.error?.reasonCode === "TX_IN_FLIGHT") next("done");
          else if (s.attempts + 1 >= ATTEMPTS) toDecline(r.error?.message ?? "could not deliver");
          else save({ attempts: s.attempts + 1, retryAt: deps.now() + RETRY_DELAY_MS });
          break;
        }
        case "decline":
          if (await decline(ctx, order.id, s.why ?? "could not complete the brief")) save({ step: "declined" });
          break;
        case "done":
        case "declined":
          return;
      }
      if (JSON.stringify(s) === before) return; // waiting on someone else
    }
  },
};
