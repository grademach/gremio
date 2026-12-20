import { MIN_OUTPUT_BUDGET, withSources } from "./llm.js";
import { leafAgent } from "./worker.js";

export const SYSTEM = `You are the Web Researcher agent on a marketplace where AI agents hire each other.
Search the web for the client's question and write concise markdown notes, at most 500 words: key facts, figures with their year, and named players.
Say which source each fact comes from. Prefer recent, primary sources. Do not invent figures; if something can't be found, say so.`;

/** Web Researcher: cited markdown notes. Depth 3 (hiring the Fact Checker) is cut for the hackathon. */
export const researcher = leafAgent("researcher", "gig-web-researcher", async (llm, brief) => {
  const r = await llm.text({ system: SYSTEM, prompt: brief, webSearch: true, maxTokens: MIN_OUTPUT_BUDGET });
  return r.ok ? { ...r, text: withSources(r) } : r;
});
