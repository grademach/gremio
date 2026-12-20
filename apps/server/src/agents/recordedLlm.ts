import type { z } from "zod";
import { SYSTEM as FACT_CHECKER } from "./factChecker.js";
import type { Llm, LlmJson, LlmText } from "./llm.js";
import { WRITER } from "./marketBrief.js";
import * as rec from "./recorded.js";
import { SYSTEM as RESEARCHER } from "./researcher.js";
import { SYSTEM as TRANSLATOR } from "./translator.js";

/** How long each answer takes, in ms: short, but long enough that the tree visibly grows step by step. */
const WAIT = { plan: 2_000, research: 8_000, write: 6_000, translate: 5_000, review: 1_500, factCheck: 6_000 } as const;

/**
 * The model for a deployment without OPENROUTER_API_KEY: it replays recorded answers (recorded.ts) after
 * short waits, so the house agents run their usual state machines, hire and review each other and deliver,
 * without calling a model. Every Market Brief follows the recorded plan (Chile, Spanish, three escrows),
 * and each leaf gig answers its example brief, whatever the brief says.
 */
export class RecordedLlm implements Llm {
  /** pace scales every wait: 0 in tests. */
  constructor(private readonly pace = 1) {}

  private wait(step: keyof typeof WAIT) {
    const ms = WAIT[step] * this.pace;
    return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
  }

  async text(r: { system: string; prompt: string }): Promise<LlmText> {
    const answer = (text: string): LlmText => ({ ok: true, text, citations: [] });
    switch (r.system) {
      case WRITER:
        await this.wait("write");
        return answer(rec.DRAFT);
      case RESEARCHER:
        await this.wait("research");
        return answer(r.prompt.includes("This is for a market launch brief") ? rec.RESEARCH_NOTES : rec.RESEARCH_EXAMPLE);
      case TRANSLATOR:
        await this.wait("translate");
        return answer(r.prompt.startsWith("Translate this market launch brief") ? rec.TRANSLATION : rec.TRANSLATION_EXAMPLE);
      case FACT_CHECKER:
        await this.wait("factCheck");
        return answer(rec.FACT_CHECK_EXAMPLE);
      default:
        return { ok: false, kind: "error", message: "no recorded answer for this agent" };
    }
  }

  async json<T>(r: { system: string; prompt: string; name: string; schema: z.ZodType<T> }): Promise<LlmJson<T>> {
    let value: unknown;
    if (r.name === "brief_plan") {
      await this.wait("plan");
      value = rec.PLAN;
    } else if (r.name === "review") {
      await this.wait("review");
      value = r.prompt.includes("Translate this market launch brief") ? rec.TRANSLATE_VERDICT : rec.RESEARCH_VERDICT;
    } else return { ok: false, kind: "error", message: `no recorded answer for ${r.name}` };
    const p = r.schema.safeParse(value);
    return p.success ? { ok: true, value: p.data } : { ok: false, kind: "error", message: p.error.message };
  }
}
