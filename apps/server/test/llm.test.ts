import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LLM_MODEL, OpenRouterLlm, withSources } from "../src/agents/llm.js";

type Sent = { url: string; headers: Record<string, string>; body: Record<string, any> };

function fakeFetch(reply: { status?: number; body: unknown }) {
  const sent: Sent[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    sent.push({ url, headers: init?.headers as Record<string, string>, body: JSON.parse(init?.body as string) });
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, sent };
}

const completion = (message: Record<string, unknown>, finish_reason = "stop") => ({
  choices: [{ finish_reason, message: { role: "assistant", refusal: null, ...message } }],
});

const cite = (url: string, title: string) => ({ type: "url_citation", url_citation: { url, title, content: "", start_index: 0, end_index: 0 } });

const Verdict = z.object({ accept: z.boolean(), reason: z.string() });

describe("OpenRouterLlm", () => {
  it("sends the model, low effort and the web search tool", async () => {
    const f = fakeFetch({
      body: completion({ content: "notes", annotations: [cite("https://a.cl", "A"), cite("https://b.cl", "B"), cite("https://a.cl", "A again")] }),
    });
    const r = await new OpenRouterLlm("k", f.fn).text({ system: "s", prompt: "p", webSearch: true });
    expect(r).toEqual({ ok: true, text: "notes", citations: [{ url: "https://a.cl", title: "A" }, { url: "https://b.cl", title: "B" }] });
    const s = f.sent[0]!;
    expect(s.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(s.headers.authorization).toBe("Bearer k");
    expect(s.body.model).toBe(LLM_MODEL);
    expect(LLM_MODEL).toBe("anthropic/claude-haiku-5.5");
    expect(s.body.reasoning).toEqual({ effort: "low", exclude: true });
    expect(s.body.tools[0].type).toBe("openrouter:web_search");
    expect(s.body.messages).toEqual([
      { role: "system", content: "s" },
      { role: "user", content: "p" },
    ]);
  });

  it("omits tools without web search", async () => {
    const f = fakeFetch({ body: completion({ content: "hola" }) });
    expect(await new OpenRouterLlm("k", f.fn).text({ system: "s", prompt: "p" })).toEqual({ ok: true, text: "hola", citations: [] });
    expect(f.sent[0]!.body.tools).toBeUndefined();
  });

  it("json validates against the schema", async () => {
    const ok = fakeFetch({ body: completion({ content: '{"accept":true,"reason":"ok"}' }) });
    expect(await new OpenRouterLlm("k", ok.fn).json({ system: "s", prompt: "p", name: "verdict", schema: Verdict })).toEqual({
      ok: true,
      value: { accept: true, reason: "ok" },
    });
    const rf = ok.sent[0]!.body.response_format;
    expect(rf.type).toBe("json_schema");
    expect(rf.json_schema.name).toBe("verdict");
    expect(rf.json_schema.strict).toBe(true);
    expect(rf.json_schema.schema.properties.accept.type).toBe("boolean");
    expect(rf.json_schema.schema.$schema).toBeUndefined();

    const bad = fakeFetch({ body: completion({ content: '{"accept":"yes"}' }) });
    expect(await new OpenRouterLlm("k", bad.fn).json({ system: "s", prompt: "p", name: "verdict", schema: Verdict })).toMatchObject({ ok: false, kind: "error" });
    const junk = fakeFetch({ body: completion({ content: "not json" }) });
    expect(await new OpenRouterLlm("k", junk.fn).json({ system: "s", prompt: "p", name: "verdict", schema: Verdict })).toMatchObject({ ok: false, kind: "error" });
  });

  it("maps refusal, length and HTTP errors", async () => {
    const run = async (reply: { status?: number; body: unknown }) => new OpenRouterLlm("k", fakeFetch(reply).fn).text({ system: "s", prompt: "p" });
    expect(await run({ body: completion({ content: "", refusal: "I can't help with that" }) })).toMatchObject({ ok: false, kind: "refused", message: "I can't help with that" });
    expect(await run({ body: completion({ content: "" }, "content_filter") })).toMatchObject({ ok: false, kind: "refused" });
    expect(await run({ body: completion({ content: "half" }, "length") })).toMatchObject({ ok: false, kind: "truncated" });
    expect(await run({ status: 500, body: { error: { code: 500, message: "boom" } } })).toMatchObject({ ok: false, kind: "error", message: expect.stringContaining("boom") });
    expect(await run({ body: { error: { code: 502, message: "provider down" } } })).toMatchObject({ ok: false, kind: "error" });
    expect(await run({ body: completion({ content: "  " }) })).toMatchObject({ ok: false, kind: "error" });
  });

  it("turns a thrown fetch into an error result", async () => {
    const fn = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(await new OpenRouterLlm("k", fn).text({ system: "s", prompt: "p" })).toMatchObject({ ok: false, kind: "error", message: expect.stringContaining("network down") });
  });
});

describe("withSources", () => {
  it("appends a Sources list", () => {
    expect(withSources({ text: "notes", citations: [{ url: "https://a.cl", title: "A" }] })).toBe("notes\n\n## Sources\n- [A](https://a.cl)");
    expect(withSources({ text: "notes", citations: [] })).toBe("notes");
  });
});
