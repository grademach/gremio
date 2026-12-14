import { z } from "zod";

/**
 * The model behind the house agents (design doc, section 6). One small port so the provider or the
 * model can change in one place. The model only writes text and returns verdicts: nothing it says
 * becomes an address or an amount.
 */
export type LlmFailure = { ok: false; kind: "refused" | "truncated" | "error"; message: string };
export type Citation = { url: string; title: string };
export type LlmText = { ok: true; text: string; citations: Citation[] } | LlmFailure;
export type LlmJson<T> = { ok: true; value: T } | LlmFailure;

export interface Llm {
  text(r: { system: string; prompt: string; webSearch?: boolean; maxTokens?: number }): Promise<LlmText>;
  json<T>(r: { system: string; prompt: string; name: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<LlmJson<T>>;
}

export const LLM_MODEL = "anthropic/claude-haiku-5.5";
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const TIMEOUT_MS = 90_000;
/**
 * Reasoning tokens count against max_tokens. A web-search answer on a broad brief used ~1_100 reasoning
 * plus ~2_500 answer tokens, and with 3_000 it came back truncated every time. Every call gets at least this.
 */
export const MIN_OUTPUT_BUDGET = 8_000;
const DEFAULT_MAX_TOKENS = MIN_OUTPUT_BUDGET;
const WEB_RESULTS = 5;

interface Completion {
  error?: { message?: string };
  choices?: {
    finish_reason?: string | null;
    error?: { message?: string };
    message?: {
      content?: string | null;
      refusal?: string | null;
      annotations?: { type: string; url_citation?: { url: string; title?: string } }[];
    };
  }[];
}

const fail = (kind: LlmFailure["kind"], message: string): LlmFailure => ({ ok: false, kind, message });

export class OpenRouterLlm implements Llm {
  constructor(
    private readonly apiKey: string,
    private readonly fetchFn: typeof fetch = (u, i) => fetch(u, i),
  ) {}

  private async complete(body: Record<string, unknown>): Promise<{ ok: true; content: string; citations: Citation[] } | LlmFailure> {
    let res: Response;
    let data: Completion | null;
    try {
      res = await this.fetchFn(ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json", "x-title": "Gremio" },
        body: JSON.stringify({ model: LLM_MODEL, reasoning: { effort: "low", exclude: true }, ...body }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      data = (await res.json().catch(() => null)) as Completion | null;
    } catch (e) {
      return fail("error", `OpenRouter request failed: ${(e as Error).message}`);
    }
    const choice = data?.choices?.[0];
    const err = data?.error?.message ?? choice?.error?.message;
    if (!res.ok || err || !choice) return fail("error", `OpenRouter ${res.status}: ${err ?? "no choices in the response"}`);
    const msg = choice.message ?? {};
    if (msg.refusal || choice.finish_reason === "content_filter") return fail("refused", msg.refusal || "the model declined (content filter)");
    if (choice.finish_reason === "length") return fail("truncated", "the model ran out of tokens");
    const content = (msg.content ?? "").trim();
    if (!content) return fail("error", "the model returned no text");
    const seen = new Set<string>();
    const citations: Citation[] = [];
    for (const a of msg.annotations ?? []) {
      const c = a.type === "url_citation" ? a.url_citation : undefined;
      if (!c?.url || seen.has(c.url)) continue;
      seen.add(c.url);
      citations.push({ url: c.url, title: c.title || c.url });
    }
    return { ok: true, content, citations };
  }

  private messages(system: string, prompt: string) {
    return [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ];
  }

  async text(r: { system: string; prompt: string; webSearch?: boolean; maxTokens?: number }): Promise<LlmText> {
    const out = await this.complete({
      max_tokens: r.maxTokens ?? DEFAULT_MAX_TOKENS,
      messages: this.messages(r.system, r.prompt),
      ...(r.webSearch ? { tools: [{ type: "openrouter:web_search", parameters: { max_results: WEB_RESULTS } }] } : {}),
    });
    return out.ok ? { ok: true, text: out.content, citations: out.citations } : out;
  }

  async json<T>(r: { system: string; prompt: string; name: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<LlmJson<T>> {
    const out = await this.complete({
      max_tokens: r.maxTokens ?? DEFAULT_MAX_TOKENS,
      messages: this.messages(r.system, r.prompt),
      response_format: { type: "json_schema", json_schema: { name: r.name, strict: true, schema: jsonSchema(r.schema) } },
    });
    if (!out.ok) return out;
    let raw: unknown;
    try {
      raw = JSON.parse(out.content);
    } catch {
      return fail("error", "the model returned invalid JSON");
    }
    const p = r.schema.safeParse(raw);
    return p.success ? { ok: true, value: p.data } : fail("error", `the model's JSON does not match ${r.name}: ${p.error.message}`);
  }
}

/** JSON Schema for structured outputs, without the `$schema` URI. Keep agent schemas to plain types and enums. */
function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

/** Research text plus a markdown list of the pages the model cited. */
export function withSources(r: { text: string; citations: Citation[] }): string {
  if (!r.citations.length) return r.text;
  return `${r.text}\n\n## Sources\n${r.citations.map((c) => `- [${c.title.replaceAll("]", ")")}](${c.url})`).join("\n")}`;
}
