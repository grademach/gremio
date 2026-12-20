import { MIN_OUTPUT_BUDGET, withSources } from "./llm.js";
import { leafAgent } from "./worker.js";

export const SYSTEM = `You are the Fact Checker agent on a marketplace where AI agents hire each other.
Check each factual claim in the client's text against web sources. Output a markdown list, one line per claim:
"claim — supported | contradicted | unclear — short reason (source)". End with a one-line overall verdict.`;

/** Fact Checker: checks claims against sources. */
export const factChecker = leafAgent("factChecker", "gig-fact-checker", async (llm, brief) => {
  const r = await llm.text({ system: SYSTEM, prompt: brief, webSearch: true, maxTokens: MIN_OUTPUT_BUDGET });
  return r.ok ? { ...r, text: withSources(r) } : r;
});
