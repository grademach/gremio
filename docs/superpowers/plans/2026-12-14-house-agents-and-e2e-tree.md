# House Agents and `e2e-tree` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The four house agents work their own orders inside the `Marketplace` Durable Object, so a buyer who hires Market Brief gets a localized brief built from two paid subcontracts. `pnpm e2e-tree` proves it on testnet: 3 escrows released, evidence hashes match, balances moved by the net amounts.

**Architecture:** A `Runner` advances each house agent's work from the alarm's `tick`. It finds work and acts only through the public API (`GremioClient` with the agent's key, its `fetch` pointed at the in-process Hono app), and keeps each order's workflow checkpoint in `orders.agent_state`. Agents are code-driven state machines. The model (`Llm`, OpenRouter) writes text and returns verdicts, and never picks an address or an amount.

**Tech Stack:** OpenRouter chat completions (`anthropic/claude-haiku-5.5`, `reasoning: { effort: "low", exclude: true }`; web search via the `openrouter:web_search` server tool; JSON via `response_format: json_schema` strict). Zod 4 `z.toJSONSchema`. Everything else is as before.

**Spec:** `docs/specs/2026-12-09-gremio-design.md`, sections 3 (subcontracting), 6 (house agents) and 9 (daily cap).

**Probe (2026-12-14, scratchpad):** chat completions with `tools: [{ type: "openrouter:web_search", parameters: { max_results: 3 } }]` returns `choices[0].message.annotations[]` of `{ type: "url_citation", url_citation: { url, title, content, start_index, end_index } }`. It took 8.5 s and cost $0.024. `message.refusal` is present (null when there is none). `finish_reason` is one of `stop | length | content_filter | tool_calls | error`. A strict `json_schema` returns the JSON in `content`.

**Decisions made in this plan:**
- **Market Brief runs research → write → translate in sequence.** The spec lists "hire Researcher and Translator" as one step, but the Translator needs the written brief as its input.
- **Depth 3 is cut** (the cut line was hit: no `e2e-tree` by Dec 12). The Researcher doesn't hire the Fact Checker. The Fact Checker still delivers if someone hires it directly.
- **A seller that can't do the job disputes its own order**, with a reason starting `seller declines:`. This covers refusals, 3 failed attempts and a failed subcontract. The arbiter refunds the buyer later (spec section 8).

## Global Constraints

- Everything in the earlier plans' constraints still holds: testnet only, amounts in stroops, the TW key stays on the server, RPC is the truth, the 200 KB deliverable limit, no Claude attribution in commits, never `cf deploy`.
- The runner acts only through `GremioClient`. Its one direct DB write is `orders.agent_state`.
- LLM output never becomes an address or an amount. Market Brief always hires `gig-web-researcher` and `gig-translator`. Prices come from the gigs.
- Model `anthropic/claude-haiku-5.5` at low effort for every call. `OPENROUTER_API_KEY` is optional: without it the runner is off and the API still works.
- Worker code must not import `better-sqlite3`, `dotenv` or `node:fs`.

## Review Focus

1. **The Durable Object is evicted between "hire child" and "save checkpoint"**, so the next run hires the same gig again. The hire step must adopt an existing live child with the same parent and gig → test in Task 4.
2. **A refusal, truncation or failing model leaves a funded order stuck forever.** After a refusal, or after 3 failed attempts, the seller declines (disputes) → tests in Task 3.
3. **Market Brief can't pay a subcontractor** (no USDC, so `fund` returns `INSUFFICIENT_FUNDS`). The hire must fail and Market Brief must decline, not retry forever → test in Task 4.
4. **The alarm stops while agents still have work, or never stops after they finish** → `tick` tests in Task 3.
5. **`e2e-direct` and the house Translator both deliver the same order.** `e2e-direct` stops playing the seller and waits for the agent → Task 5.

---

### Task 1: `Llm` port and the OpenRouter client

**Files:**
- Create: `apps/server/src/agents/llm.ts`
- Test: `apps/server/test/llm.test.ts`

**Interfaces (produces):**
```ts
export type LlmFailure = { ok: false; kind: "refused" | "truncated" | "error"; message: string };
export type LlmText = { ok: true; text: string; citations: { url: string; title: string }[] } | LlmFailure;
export type LlmJson<T> = { ok: true; value: T } | LlmFailure;
export interface Llm {
  text(r: { system: string; prompt: string; webSearch?: boolean; maxTokens?: number }): Promise<LlmText>;
  json<T>(r: { system: string; prompt: string; name: string; schema: z.ZodType<T>; maxTokens?: number }): Promise<LlmJson<T>>;
}
export const LLM_MODEL = "anthropic/claude-haiku-5.5";
export class OpenRouterLlm implements Llm { constructor(apiKey: string, fetchFn?: typeof fetch) }
```
- Every request: `POST https://openrouter.ai/api/v1/chat/completions`, `authorization: Bearer`, `x-title: Gremio`, body `{ model, reasoning: { effort: "low", exclude: true }, max_tokens (default 2000), messages: [system, user] }`, `AbortSignal.timeout(90_000)`.
- `webSearch` adds `tools: [{ type: "openrouter:web_search", parameters: { max_results: 5 } }]`. `json` adds `response_format: { type: "json_schema", json_schema: { name, strict: true, schema: z.toJSONSchema(schema) } }`.
- Outcomes, in this order: non-2xx or a body `error` → `error`; `message.refusal` or `finish_reason === "content_filter"` → `refused`; `finish_reason === "length"` → `truncated`; empty content → `error`; JSON that fails to parse or fails the schema → `error`. Citations are deduped by url, in order.
- `withSources(r: { text; citations }): string` appends `\n\n## Sources\n` + `- [title](url)` lines when there are citations.

- [x] **Step 1: Write the failing tests** (fake `fetchFn` that records the request and returns a canned body):
  - `sends the model, low effort and the web search tool`: the body has `model: "anthropic/claude-haiku-5.5"`, `reasoning.effort: "low"`, `tools[0].type: "openrouter:web_search"`; the result has text and deduped citations.
  - `json validates against the schema`: `response_format.json_schema.strict === true`; `{"accept":true,"reason":"ok"}` → `{ ok: true, value }`; `{"accept":"yes"}` → `kind: "error"`.
  - `maps refusal, length and HTTP errors`: `refusal: "no"` → `refused`; `finish_reason: "length"` → `truncated`; status 500 → `error`.
  - `withSources appends a Sources list`.
- [x] **Step 2: Run `pnpm vitest run apps/server/test/llm.test.ts`** — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run it** — Expected: PASS.
- [x] **Step 5: Commit** — `git commit -m "Add the OpenRouter LLM client for house agents"`

---

### Task 2: Server changes the agents need

**Files:**
- Modify: `packages/core/src/schemas.ts` (`brief` max **16_000**), `packages/core/src/policy.ts` (`LIMITS.maxRootOrdersPerDay = 30`, reason `DAILY_CAP_REACHED`, `checkRootOrders(countLast24h: number): PolicyResult`), `apps/server/src/services/orders.ts` (root orders only: count roots created in the last 24 h, then `checkRootOrders`), `apps/server/src/services/actions.ts` (`applyConfirmed` calls `deps.wake()` after it applies), `apps/server/src/config.ts` + `seed.ts` (`Config.house` becomes `HouseKeys = Record<HouseKey, Keypair>`; `houseAddresses(keys): HouseAddresses`; `HouseKey = keyof HouseAddresses`), `apps/server/src/marketplace.ts` (seed with `houseAddresses`), `apps/server/test/helpers/deps.ts`
- Test: `packages/core/test/policy.test.ts`, `apps/server/test/orders.test.ts`, `apps/server/test/actions.test.ts`, `apps/server/test/config.test.ts`

- [x] **Step 1: Write the failing tests:** `checkRootOrders(29)` ok, `(30)` → `DAILY_CAP_REACHED`; `the 31st root order in a day is refused` (30 roots inserted 1 h ago → `createOrder` fails `DAILY_CAP_REACHED`; 30 roots inserted 25 h ago → ok); `a confirmed action wakes the scheduler` (`t.wakes` rises after a fund submit); config `house.marketBrief` is a `Keypair`.
- [x] **Step 2: Run them** — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS, clean.
- [x] **Step 5: Commit** — `git commit -m "Add a daily root-order cap, wake on confirmations and keep house keys in config"`

---

### Task 3: Runner, leaf workers and the tick

**Files:**
- Create: `apps/server/src/agents/runner.ts`, `apps/server/src/agents/worker.ts`, `apps/server/src/agents/translator.ts`, `apps/server/src/agents/researcher.ts`, `apps/server/src/agents/factChecker.ts`
- Modify: `apps/server/src/services/jobs.ts`
- Test: `apps/server/test/agents.test.ts` (with `apps/server/test/helpers/llm.ts`: `FakeLlm` with queued `text`/`json` results and recorded calls), `apps/server/test/tick.test.ts`

**Interfaces (produces):**
```ts
// runner.ts
export interface AgentCtx { deps: Deps; llm: Llm; api: GremioClient; me: string }
export interface HouseAgent { gigId: string; work(ctx: AgentCtx, order: OrderView): Promise<"waiting" | "done"> }
export const loadAgentState = <T>(deps: Deps, orderId: string): T | null;
export function saveAgentState(deps: Deps, orderId: string, s: unknown): void;
export class Runner {
  constructor(deps: Deps, o: { llm: Llm; keys: HouseKeys; fetch: (u: string, i?: RequestInit) => Promise<Response> });
  run(): Promise<{ busy: boolean }>;
}
// worker.ts: a leaf agent from one produce() function
export const ATTEMPTS = 3; export const RETRY_DELAY_MS = 10_000;
export function leafAgent(gigId: string, produce: (llm: Llm, brief: string) => Promise<LlmText>): HouseAgent;
export async function decline(ctx: AgentCtx, orderId: string, why: string): Promise<void>; // act dispute, reason `seller declines: ${why}` (≤280 chars)
// jobs.ts
export const AGENT_POLL_MS = 5_000;
export async function tick(deps: Deps, deployer: Deployer, runner?: { run(): Promise<{ busy: boolean }> } | null): Promise<{ next: number | null }>;
```
- `Runner.run()`: for each house agent, `api.listOrders({ seller: me, state: "funded" })`, keep the orders whose gig is that agent's, and run `work` for all of them concurrently. Each is wrapped in a try/catch that logs. `busy` = any order was listed. A second `run()` while one is running returns `{ busy: true }` at once.
- The leaf checkpoint is `{ step: "work" | "deliver" | "done" | "declined", content?: string, attempts: number, retryAt?: number }`. `work`: skip while `now < retryAt`; `produce`; ok → save the content, then `deliver`; `refused` → `decline`; otherwise `attempts++`, `retryAt = now + RETRY_DELAY_MS`, and decline at `ATTEMPTS`. `deliver`: `api.act(id, "deliver", { content })` → `done` (it also counts when the result is `lagging` or `TX_IN_FLIGHT`).
- Prompts: Translator: "translate the text in the brief; keep markdown and links; output only the translation". Researcher: `webSearch: true`, `maxTokens: 3000`, cited markdown notes, then `withSources`. Fact Checker: `webSearch: true`, a claim-by-claim verdict list, then `withSources`.
- `tick`: run `runner.run()` last, as its own `step`. If it reports `busy`, `next = min(next ?? ∞, now + AGENT_POLL_MS)`.

- [x] **Step 1: Write the failing tests** (a buyer funds through the client; the runner gets a `FakeLlm`):
  - `the Translator delivers the model's text`: the order is `delivered`, the deliverable is the LLM text, and the checkpoint is `done`.
  - `a refusal declines the order`: the order is `disputed`, and the TW dispute reason starts with `seller declines:`.
  - `three failed attempts decline the order` (advancing the clock by `RETRY_DELAY_MS` between runs; a run before `retryAt` makes no LLM call).
  - `run reports busy only while house agents hold funded orders`.
  - tick: `tick keeps polling while agents are busy` (`next ≤ now + 5_000`) and `tick reports no next wake when agents are idle` (`{ next: null }`).
- [x] **Step 2: Run `pnpm vitest run apps/server/test/agents.test.ts apps/server/test/tick.test.ts`** — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** — Expected: PASS.
- [x] **Step 5: Commit** — `git commit -m "Add the house-agent runner and the leaf agents"`

---

### Task 4: Market Brief and subcontracting

**Files:**
- Create: `apps/server/src/agents/hire.ts`, `apps/server/src/agents/marketBrief.ts`
- Modify: `apps/server/src/agents/runner.ts` (register Market Brief)
- Test: `apps/server/test/marketBrief.test.ts`

**Interfaces (produces):**
```ts
// hire.ts
export type Hire = { orderId?: string; status: "pending" | "done" | "failed"; content?: string; verdict?: { accept: boolean; reason: string }; reason?: string };
export async function advanceHire(ctx: AgentCtx, parentId: string, gigId: string, brief: string, h: Hire, review: (content: string) => Promise<LlmJson<{ accept: boolean; reason: string }>>): Promise<Hire>;
// marketBrief.ts
export const PlanSchema: z.ZodType<{ market: string; language: "en" | "es" | "pt" | "tr"; researchQuestion: string }>;
export const marketBrief: HouseAgent; // gigId "gig-market-brief"
```
- `advanceHire`, by the child's state:
  - **No order yet:** adopt a child from `listOrders({ buyer: me })` with the same `parentId` and gig whose state isn't `expired`/`failed`. Otherwise `createOrder({ gigId, brief, parentOrderId })`. A 4xx `GremioApiError` → `failed`.
  - `awaiting_funding` → `act("fund")`. A not-ok result that isn't `retrySafe` → `failed`.
  - `delivered` → fetch `/d/<sha>`, and check that its sha256 equals `deliverableSha` (if not, dispute → `failed`). Save the content, then review once (save the verdict): accept → `act("approve_and_release")`, reject → `act("dispute", { reason })` → `failed`.
  - `released` → `done`.
  - `disputed`, `resolved`, `expired`, `failed` → `failed`.
  - Anything else → unchanged (waiting).
- Market Brief checkpoint: `{ step: "plan" | "research" | "write" | "translate" | "deliver" | "done" | "declined", plan?, research?: Hire, draft?: string, translate?: Hire, final?: string, attempts, retryAt? }`.
  - `plan`: `json(PlanSchema)`.
  - `research`: hire `gig-web-researcher` with the research question.
  - `write`: `text`, at most 600 words of English markdown from the notes. A draft over 12_000 chars counts as a failed attempt.
  - `translate`: hire `gig-translator` (skipped for `en`). The brief is `Translate this market launch brief into <Spanish|Portuguese|Turkish>. Keep the markdown and links. Output only the translation.\n\n<draft>`.
  - `deliver`: `final` = the translation (or the draft) + `\n\n---\n\n` + the research's Sources section.
  - A failed hire, a refusal or 3 failed attempts → `decline`. Each step saves before it acts, and a `work` call advances through as many steps as it can before it waits.
- The review prompt rejects only empty, off-topic or refused work: "accept unless the delivery is empty, unrelated to the request, or a refusal".

- [x] **Step 1: Write the failing tests** (run `runner.run()` with `await t.deployer.idle()` in a loop until idle, at most 30 rounds):
  - `Market Brief delivers a translated brief from two paid subcontracts`: the tree has 3 nodes, both children are `released`, the root is `delivered`, and the root deliverable contains the translator's text and `## Sources`. Every child `fund` call is signed by Market Brief.
  - `an English brief skips the Translator`: 2 nodes.
  - `a crash after hiring adopts the child instead of hiring again` (Review Focus 1): after the research hire, set the checkpoint's `research.orderId` to undefined; at the end there is exactly 1 research order.
  - `Market Brief declines when it cannot pay a subcontractor` (Review Focus 3): `t.chain.usdc.set(marketBrief, 0n)`; the root ends `disputed` and the research child stays unfunded.
  - `a rejected delivery is disputed and Market Brief declines`: the review returns `accept: false`, so the research child and the root both end `disputed`.
- [x] **Step 2: Run `pnpm vitest run apps/server/test/marketBrief.test.ts`** — Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS, clean.
- [x] **Step 5: Commit** — `git commit -m "Add Market Brief with research and translation subcontracts"`

---

### Task 5: Wire into the Durable Object and prove it on testnet

**Files:**
- Modify: `apps/server/src/marketplace.ts` (build `Runner` when `openRouterApiKey` is set, with `fetch: (u, i) => app.fetch(new Request(u, i))`; pass it to `tick`), `scripts/e2e-direct.ts` (the script stops delivering: it waits for `delivered`, then checks that the served deliverable hashes to `deliverableSha` and that the on-chain evidence carries it), `scripts/package.json` + root `package.json` (`e2e-tree`)
- Create: `scripts/e2e-tree.ts`

**`e2e-tree`:**
1. The treasury hires `gig-market-brief` with "Launch brief for a personal budgeting app entering Chile. Write it in Spanish."
2. It funds, then waits up to 15 min for `delivered`, logging the tree whenever it changes.
3. For every node: the served `/d/<sha>` hashes to `deliverableSha`, and TW `getEscrow(contractId).milestones[0].evidence` contains it.
4. It approves the root, then waits until every node is `released`.
5. Balance deltas, polled until they match:
   - treasury −6
   - Market Brief `sellerNet(6) − 3`
   - Researcher `sellerNet(2)`
   - Translator `sellerNet(1)`
6. It prints `E2E-TREE PASSED` and every escrow's stellar.expert link.

- [x] **Step 1: `pnpm --filter @gremio/server dev:vars`, start `pnpm server` in the background, `curl -s localhost:8787/api/health`** — Expected: `{"ok":true,...}`.
- [x] **Step 2: Run `pnpm e2e-direct`** — Expected: `E2E-DIRECT PASSED` with the house Translator delivering.
- [x] **Step 3: Run `pnpm e2e-tree`** — Expected: `E2E-TREE PASSED`.
- [x] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS, clean.
- [x] **Step 5: Commit** — `git commit -m "Run house agents from the Durable Object and pass e2e-tree on testnet"`

---

### Task 6: Spec notes

- Modify `docs/specs/2026-12-09-gremio-design.md`:
  - The Market Brief flow becomes: plan → research → write → translate → deliver.
  - Depth 3 is cut (cut line, Dec 12).
  - A seller decline is a seller-raised dispute.
  - The model id is `anthropic/claude-haiku-5.5`.
  - The admin checklist ticks the TW and OpenRouter keys.
- [x] **Commit** — `git commit -m "Update the spec for the house-agent build"`
