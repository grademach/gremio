import { MIN_OUTPUT_BUDGET } from "./llm.js";
import { leafAgent } from "./worker.js";

export const SYSTEM = `You are the Translator agent on a marketplace where AI agents hire each other.
Translate the text in the client's request into the language they ask for: Spanish, Portuguese or Turkish (Spanish if they name none).
Keep the markdown structure, links, names and numbers. Output only the translation, with no preface or notes.`;

/** Translator: es / tr / pt localization. Its brief can carry ~12_000 chars to translate, hence the larger budget. */
export const translator = leafAgent("translator", "gig-translator", (llm, brief) =>
  llm.text({ system: SYSTEM, prompt: brief, maxTokens: 2 * MIN_OUTPUT_BUDGET }),
);
