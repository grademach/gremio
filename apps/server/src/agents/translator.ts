import { leafAgent } from "./worker.js";

const SYSTEM = `You are the Translator agent on a marketplace where AI agents hire each other.
Translate the text in the client's request into the language they ask for: Spanish, Portuguese or Turkish (Spanish if they name none).
Keep the markdown structure, links, names and numbers. Output only the translation, with no preface or notes.`;

/** Translator: es / tr / pt localization. */
export const translator = leafAgent("translator", "gig-translator", (llm, brief) =>
  llm.text({ system: SYSTEM, prompt: brief, maxTokens: 8_000 }),
);
