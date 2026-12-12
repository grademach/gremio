# Server and `e2e-direct` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish `packages/core` (envelope, schemas, auth, client) and build `apps/server` far enough that `scripts/e2e-direct.ts` completes a hire → fund → deliver → approve cycle on testnet through the public HTTP API.

**Architecture:** One Hono app with services that depend only on a `Deps` bag (`db`, `tw`, `chain`, `keys`, `now`), so all of it runs offline in tests against in-memory SQLite and fake TW/chain ports. Outside signers (people, MCP, house agents) use prepare → sign → submit: the server stores the hash of every unsigned transaction it hands out and relays a signed one only if the hash, signer, expiry and order state check out. Soroban RPC confirms; TW only builds and relays.

**Tech Stack:** TypeScript (NodeNext ESM), Node ≥22, pnpm workspaces, vitest, Hono + `@hono/node-server`, Drizzle ORM + better-sqlite3, zod 4, `@stellar/stellar-sdk` 17.

**Spec:** `docs/specs/2026-12-09-gremio-design.md` (sections 1–4, 9 and "Stack and layout").

**Later plans (not here):** house agents + `e2e-tree`; web SPA + demo wallet + Railway; MCP; arbiter/disputes resolution, Reflector FX snapshot on orders, open signup.

## Global Constraints

- Testnet only. Use `NETWORK_PASSPHRASE`, `RPC_URL`, `HORIZON_URL` from `@gremio/core` constants.
- Amounts are bigint stroops internally (`Stroops`); in JSON they are decimal strings from `fromStroops`. Store them in SQLite as TEXT of the stroop integer.
- Amounts always come from the gig listing. No endpoint accepts a recipient or an amount.
- `platformFee` 2% (`PLATFORM_FEE_BPS`), TW fee 0.3% (`TW_FEE_BPS`).
- Escrow: `engagementId = "<rootOrderId>:<orderId>"`; one milestone `"Deliver: <gig title>"`, `approvalsTarget: 1`; `trustline: { contractId: USDC_SAC }`; `description` = JSON `{briefSha256, parent, fx}` (`fx` is `null` in this plan).
- Roles come from `buildRoles` in `packages/core/src/roles.ts`: buyer = approver + release signer, seller = service provider + receiver, observers = up to 2 ancestor buyers.
- The TW API key never leaves the server. Soroban RPC `getTransaction` is the source of truth. Never poll TW from the server.
- Deliverables: text only, ≤ 200 KB (`LIMITS.maxDeliverableBytes`), served at `/d/<sha256>`, evidence `{"sha256":…,"url":"/d/<sha256>"}`.
- Unfunded orders expire after `LIMITS.unfundedExpiryMs` (30 min); at most `LIMITS.maxUnfundedPerBuyer` (3) per buyer.
- Imports use `.js` suffixes (NodeNext). No Claude attribution in commit messages.
- Deviations from the spec, deliberate: API routes are under `/api` (the SPA shares the origin); the DB uses committed Drizzle migrations run on open instead of `drizzle-kit push` (works for in-memory tests and on Railway without the CLI).

## Review Focus

1. **Double submit** (double-click, retrying client): two concurrent submits of the same signed XDR must relay once and apply the transition once → test in Task 6.
2. **TW times out but the tx landed:** the order must still advance, because RPC is the truth → test in Task 6.
3. **Server restart mid-deploy:** an order left in `deploying` with a stored deploy hash must resume from RPC, not deploy a second escrow → test in Task 5.
4. **XDR prepared for one order submitted to another order** (same action, same signer) must be rejected → test in Task 4.
5. **Replayed signed agent request** (same headers sent twice within 60 s) must be rejected → test in Task 7.

---

### Task 1: Core envelope and schemas

**Files:**
- Create: `packages/core/src/envelope.ts`, `packages/core/src/schemas.ts`
- Modify: `packages/core/src/index.ts` (export both)
- Test: `packages/core/test/envelope.test.ts`, `packages/core/test/schemas.test.ts`

**Interfaces:**
- Consumes: `PolicyReason` (policy.ts), `Role`, `UserAction`, `OrderState`, `ORDER_STATES`, `USER_ACTIONS` (state.ts).
- Produces:
  - `type TransactionState = "prepared" | "unsigned" | "signed" | "submitted" | "confirmed" | "lagging" | "failed"`
  - `type SigningMode = "external" | "server"`
  - `type ApiReason = PolicyReason | "INVALID_BODY" | "NOT_FOUND" | "UNAUTHORIZED" | "WRONG_SIGNER" | "STATE_CHANGED" | "NO_PENDING_TX" | "HASH_MISMATCH" | "BAD_SIGNATURE" | "TX_EXPIRED" | "BAD_SEQ" | "TX_FAILED" | "TW_ERROR"`
  - `interface Envelope<T> { ok: boolean; transactionState: TransactionState | null; requiredRole: Role | null; signingMode: SigningMode | null; retrySafe: boolean; nextValidActions: UserAction[]; data: T | null; error?: { reasonCode: ApiReason; message: string } }`
  - `okEnvelope<T>(p: { data: T; transactionState?: TransactionState | null; requiredRole?: Role | null; signingMode?: SigningMode | null; retrySafe?: boolean; nextValidActions?: UserAction[] }): Envelope<T>` (defaults: `null`, `null`, `null`, `false`, `[]`)
  - `errEnvelope<T = never>(reasonCode: ApiReason, message: string, p?: { retrySafe?: boolean; transactionState?: TransactionState | null; nextValidActions?: UserAction[]; data?: T | null }): Envelope<T>` (`ok: false`, `transactionState` default `"failed"` only for TX_FAILED/BAD_SEQ/TX_EXPIRED, else `null`)
  - zod schemas and their `z.infer` types, same names without `Schema`: `StellarAddressSchema` (refine `StrKey.isValidEd25519PublicKey`), `Sha256HexSchema` (`/^[0-9a-f]{64}$/`), `GigSchema` `{id, seller, sellerName, title, description, price: string, deliveryMinutes: number, community: boolean}`, `CreateOrderBodySchema` `{gigId: string, brief: string 1..4000, buyer?: StellarAddress, parentOrderId?: string}`, `PrepareBodySchema` `{signer: StellarAddress, content?: string min 1, reason?: string 1..280}`, `SubmitBodySchema` `{signedXdr: string min 1}`, `PreparedTxSchema` `{unsignedXdr, hash: Sha256Hex, signer, expiresAt: number}`, `OrderEventSchema` `{kind: string, txHash: string | null, explorerUrl: string | null, at: number}`, `OrderViewSchema` `{id, rootId, parentId: string | null, depth, gig: {id, title}, buyer, seller, price: string, state: enum ORDER_STATES, contractId: string | null, explorerUrl: string | null, brief, briefSha256, deliverableSha: string | null, deliverableUrl: string | null, createdAt, expiresAt: number | null, events: OrderEvent[], nextValidActions: {buyer: UserAction[], seller: UserAction[]}}`, `TreeNodeSchema` `{id, parentId, depth, gigTitle, buyer, seller, sellerName, price: string, margin: string, state, contractId, explorerUrl}`, `ListOrdersQuerySchema` `{buyer?, seller?, state?}`.

- [ ] **Step 1: Write the failing tests**

```ts
// envelope.test.ts
it("builds ok and error envelopes that serialize to JSON", () => {
  const ok = okEnvelope({ data: { a: 1 }, transactionState: "unsigned", requiredRole: "buyer", retrySafe: true, nextValidActions: ["fund"] });
  expect(ok).toEqual({ ok: true, transactionState: "unsigned", requiredRole: "buyer", signingMode: null, retrySafe: true, nextValidActions: ["fund"], data: { a: 1 } });
  const err = errEnvelope("BAD_SEQ", "sequence moved", { retrySafe: true });
  expect(err).toMatchObject({ ok: false, transactionState: "failed", retrySafe: true, data: null, error: { reasonCode: "BAD_SEQ" } });
  expect(errEnvelope("NOT_FOUND", "x").transactionState).toBeNull();
  expect(() => JSON.stringify(err)).not.toThrow();
});
// schemas.test.ts
it("validates order bodies", () => {
  const G = Keypair.random().publicKey();
  expect(CreateOrderBodySchema.safeParse({ gigId: "gig-translator", brief: "hi", buyer: G }).success).toBe(true);
  expect(CreateOrderBodySchema.safeParse({ gigId: "g", brief: "x".repeat(4001) }).success).toBe(false);
  expect(CreateOrderBodySchema.safeParse({ gigId: "g", brief: "hi", buyer: "GNOTANADDRESS" }).success).toBe(false);
  expect(PrepareBodySchema.safeParse({ signer: G, reason: "x".repeat(281) }).success).toBe(false);
  expect(Sha256HexSchema.safeParse("A".repeat(64)).success).toBe(false);
});
```

- [ ] **Step 2: Run `pnpm vitest run packages/core/test/envelope.test.ts packages/core/test/schemas.test.ts`** — Expected: FAIL (modules not found).
- [ ] **Step 3: Implement `envelope.ts` and `schemas.ts`** with the interfaces above; export from `index.ts`.
- [ ] **Step 4: Run the same command** — Expected: PASS. Run `pnpm typecheck` — clean.
- [ ] **Step 5: Commit** — `git commit -m "Add core result envelope and API schemas"`

---

### Task 2: Core signed-request auth

**Files:**
- Create: `packages/core/src/auth.ts`; Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/auth.test.ts`

**Interfaces:**
- Produces:
  - `AUTH_HEADERS = { address: "x-gremio-address", ts: "x-gremio-ts", nonce: "x-gremio-nonce", sig: "x-gremio-sig" } as const`, `AUTH_WINDOW_MS = 60_000`
  - `authMessage(method: string, path: string, body: string, ts: number, nonce: string): string` = `` `${method.toUpperCase()}|${path}|${sha256hex(body)}|${ts}|${nonce}` `` (`path` includes the query string; `ts` is unix ms)
  - `signRequest(kp: Keypair, r: { method: string; path: string; body?: string; now?: number; nonce?: string }): Record<string, string>` (nonce default: 16 random bytes hex; signature base64 of ed25519 over the UTF-8 message)
  - `type VerifyResult = { ok: true; address: string; nonce: string; ts: number } | { ok: false; reason: "UNSIGNED" | "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE" }`
  - `verifyRequest(r: { method: string; path: string; body: string; header: (name: string) => string | undefined; now: number }): VerifyResult` — `UNSIGNED` when none of the four headers is present, `MALFORMED` when only some are, or the address/ts/nonce is invalid; `EXPIRED` when `|now − ts| > AUTH_WINDOW_MS`. Nonce replay is the server's job (Task 7).

- [ ] **Step 1: Write the failing tests**: `round-trips a signed request` (verify returns ok with the signer's address); `rejects a changed body` and `rejects a changed path` → `BAD_SIGNATURE`; `rejects ts 60_001 ms in the past or future` → `EXPIRED`; `rejects an address header swapped for another key` → `BAD_SIGNATURE`; `no headers` → `UNSIGNED`; `only x-gremio-address` → `MALFORMED`.
- [ ] **Step 2: Run `pnpm vitest run packages/core/test/auth.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `auth.ts`** using `Keypair.sign`/`Keypair.verify` and `node:crypto` sha256.
- [ ] **Step 4: Run it** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add ed25519 signed-request auth to core"`

---

### Task 3: Server package, database, config and seed

**Files:**
- Create: `apps/server/package.json` (`@gremio/server`, `"type": "module"`, scripts `start: "tsx src/index.ts"`, `db:generate: "drizzle-kit generate"`), `apps/server/tsconfig.json` (same shape as `packages/core/tsconfig.json`), `apps/server/drizzle.config.ts`, `apps/server/src/db/schema.ts`, `apps/server/src/db/client.ts`, `apps/server/drizzle/*` (generated), `apps/server/src/config.ts`, `apps/server/src/seed.ts`, `apps/server/src/deps.ts`
- Modify: `pnpm-workspace.yaml` (`allowBuilds: better-sqlite3: true`)
- Test: `apps/server/test/db.test.ts`

Install: `pnpm --filter @gremio/server add hono @hono/node-server drizzle-orm better-sqlite3 dotenv zod @stellar/stellar-sdk @gremio/core@workspace:*` and `-D drizzle-kit @types/better-sqlite3 tsx`. Check the installed Drizzle version's docs for the better-sqlite3 driver and `migrate()` import paths.

**Interfaces:**
- Tables (`schema.ts`):
  - `agents`: `address` PK, `name`, `kind` (`"house" | "community"`), `allowlist` (JSON text, nullable: `null` = no allowlist), `spendCap` (text stroops), `createdAt` (int ms)
  - `gigs`: `id` PK, `seller` → agents.address, `title`, `description`, `price` (text stroops), `deliveryMinutes` int, `active` int bool, `createdAt`
  - `orders`: `id` PK, `rootId`, `parentId` nullable, `depth` int, `gigId`, `buyer`, `seller`, `price` (text stroops), `state`, `brief`, `briefSha256`, `contractId` nullable, `deployTxHash` nullable, `deliverableSha` nullable, `agentState` (JSON text, nullable), `createdAt`, `updatedAt`, `expiresAt` nullable; indexes on `rootId`, `buyer`, `seller`, `state`
  - `pendingTxs`: PK (`orderId`, `action`), `signer`, `unsignedXdr`, `hash`, `expiresAt`, `meta` (JSON text), `submittedHash` nullable, `createdAt`
  - `orderEvents`: `id` autoincrement, `orderId`, `kind`, `txHash` nullable, `data` (JSON text, nullable), `at`
  - `deliverables`: `sha256` PK, `content`, `bytes` int, `createdAt`
  - `nonces`: PK (`address`, `nonce`), `expiresAt`
- `openDb(path: string): Db` (`client.ts`): opens better-sqlite3 (`":memory:"` allowed), sets `journal_mode = WAL` for files, runs migrations from `apps/server/drizzle`, returns the Drizzle instance. `type Db = ReturnType<typeof openDb>`.
- `deps.ts`:
  - `type TwPort = Pick<TwClient, "deploy" | "fund" | "changeMilestoneStatus" | "approveAndRelease" | "dispute" | "send">`
  - `interface ChainPort { balances(address: string): Promise<Balances>; waitForTx(hash: string, timeoutMs?: number): Promise<TxOutcome> }`
  - `interface ServerKeys { platform: Keypair; admin: string; arbiter: string; treasury: Keypair }`
  - `interface Deps { db: Db; tw: TwPort; chain: ChainPort; keys: ServerKeys; now: () => number }`
- `config.ts`: `loadConfig(env = process.env): { port: number; dbPath: string; twApiKey: string; keys: ServerKeys; house: HouseAddresses }`, where `HouseAddresses = { marketBrief: string; researcher: string; translator: string; factChecker: string }`. Reads `GREMIO_*_SECRET` (same names `scripts/lib/env.ts` writes), `PORT` (default 8787), `DB_PATH` (default `<repo>/data/gremio.sqlite`), `TW_API_KEY`. Loads the repo-root `.env` with dotenv. Throws naming the missing variable.
- `seed(db: Db, house: HouseAddresses, now: number): void`: idempotent upsert of the 4 house agents (`kind: "house"`, `spendCap` 20 USDC) and their gigs:

| gig id | seller | name | title | price | minutes | allowlist |
|---|---|---|---|---|---|---|
| `gig-market-brief` | marketBrief | Market Brief | Market launch brief | 6 | 30 | `["gig-web-researcher","gig-translator"]` |
| `gig-web-researcher` | researcher | Web Researcher | Web research with citations | 2 | 15 | `["gig-fact-checker"]` |
| `gig-translator` | translator | Translator | Translation (es / tr / pt) | 1 | 10 | `[]` |
| `gig-fact-checker` | factChecker | Fact Checker | Fact check | 1 | 10 | `[]` |

  Descriptions are the "Does" column of the spec's house-agent table.
- `COMMUNITY_SPEND_CAP = toStroops(10)` exported from `seed.ts`.

- [ ] **Step 1: Write the failing test**: `opens an in-memory db and seeds idempotently` — `openDb(":memory:")`, `seed` twice with random addresses → 4 agents, 4 gigs, `gig-market-brief` price `"60000000"`, Market Brief allowlist parses to the two gig ids.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/db.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Write `schema.ts`, generate migrations with `pnpm --filter @gremio/server db:generate`, implement `client.ts`, `deps.ts`, `config.ts`, `seed.ts`.**
- [ ] **Step 4: Run the test** — Expected: PASS. `pnpm typecheck` — clean.
- [ ] **Step 5: Commit** — `git commit -m "Scaffold server package with SQLite schema and house-agent seed"`

---

### Task 4: Keyed mutex and relay checks

**Files:**
- Create: `apps/server/src/services/locks.ts`, `apps/server/src/services/relay.ts`, `apps/server/test/helpers/tx.ts`
- Test: `apps/server/test/locks.test.ts`, `apps/server/test/relay.test.ts`

**Interfaces:**
- `class KeyedMutex { run<T>(key: string, fn: () => Promise<T>): Promise<T> }` — FIFO per key, keys independent, a throwing `fn` releases the lock.
- `PENDING_TTL_MS = 10 * 60_000`
- `txExpiry(unsignedXdr: string, preparedAt: number): number` — `min(maxTime × 1000 if the tx has a nonzero maxTime, preparedAt + PENDING_TTL_MS)`.
- `checkSubmission(i: { signedXdr: string; pending: { hash: string; signer: string; expiresAt: number }; state: OrderState; action: UserAction; now: number }): { ok: true } | { ok: false; reasonCode: "INVALID_BODY" | "HASH_MISMATCH" | "BAD_SIGNATURE" | "TX_EXPIRED" | "STATE_CHANGED"; message: string }` — checks in that order: parses (`parseTx`), `txHashHex === pending.hash`, `hasValidSignature(signedXdr, pending.signer)`, `now < pending.expiresAt`, `canAct(state, action)`.
- Test helper: `fakeUnsignedTx(source: string, opts?: { timeoutSec?: number; tag?: string }): UnsignedTx` — builds a classic tx locally (`new Account(source, "1")`, one `manageData` op named from `tag` so two calls differ, `setTimeout(timeoutSec ?? 300)`), returns `{ unsignedXdr, txHash }`.

- [ ] **Step 1: Write the failing tests**: locks — `serializes the same key` (second fn starts after the first resolves), `runs different keys concurrently`, `releases after a throw`. relay — `accepts a correctly signed tx`; `HASH_MISMATCH for a different tx`; `HASH_MISMATCH when order B's pending hash is checked against XDR prepared for order A` (two `fakeUnsignedTx(buyer, {tag})` calls); `BAD_SIGNATURE when signed by another key`; `BAD_SIGNATURE when unsigned`; `TX_EXPIRED at now === expiresAt`; `STATE_CHANGED for approve_and_release on a funded order`; `INVALID_BODY for "garbage"`; `txExpiry caps at preparedAt + 10 min`.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/locks.test.ts apps/server/test/relay.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `locks.ts` and `relay.ts`.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add per-key mutex and relay submission checks"`

---

### Task 5: Order creation and deploy queue

**Files:**
- Create: `apps/server/src/services/orders.ts`, `apps/server/src/services/deployer.ts`, `apps/server/test/helpers/fakes.ts`, `apps/server/test/helpers/deps.ts`
- Test: `apps/server/test/orders.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4; `checkNewOrder`, `checkSubcontract`, `releasesBudget`, `LIMITS`, `buildRoles`, `releaseSplit`, `signXdr`, `txHashHex`, `parseTx`, `explorerContract`, `explorerTx` from core.
- `type ServiceResult<T> = { ok: true; value: T } | { ok: false; reasonCode: ApiReason; message: string }` (in `orders.ts`, reused by later tasks)
- `createOrder(deps: Deps, deployer: Deployer, input: { gigId: string; brief: string; buyer: string; parentOrderId?: string; authAgent?: string }): Promise<ServiceResult<OrderView>>` — checks in order: gig exists and active (`NOT_FOUND`); `buyer !== gig.seller` (`SELF_HIRE`); with `parentOrderId`: `authAgent` set (`UNAUTHORIZED`) and equal to `buyer` (`UNAUTHORIZED`), parent exists (`NOT_FOUND`), then `checkSubcontract` with `chainSellers` = sellers from root to parent, `childPrices` = parent's children whose state is not `releasesBudget`, `agentOpenSpend` = sum of prices of orders bought by the agent in non-terminal states, `agentSpendCap`/`allowlist` from the agent row (unknown agent: `COMMUNITY_SPEND_CAP`, `null`); seller has a USDC trustline via `chain.balances(seller).usdc !== null` (`NO_USDC_TRUSTLINE`); `checkNewOrder(count of buyer's orders in deploying|awaiting_funding)`. Inserts the order in `deploying` (id `"o_" + randomUUID().replaceAll("-", "").slice(0, 16)`, `rootId` = parent's `rootId` or own id, `depth` = parent depth + 1 or 1, price from the gig), adds event `created`, calls `deployer.enqueue(id)`.
- `orderView(deps: Deps, id: string): OrderView | null` — `nextValidActions` via `nextValidActions(state, "buyer"|"seller")`; `explorerUrl` via `explorerContract`; event `explorerUrl` via `explorerTx` when `txHash` is set; `deliverableUrl` = `/d/<sha>`.
- `listOrders(deps: Deps, q: ListOrdersQuery): OrderView[]` (newest first, max 100)
- `orderTree(deps: Deps, id: string): TreeNode[] | null` — every order with the same `rootId`, ordered by depth then createdAt; `margin` = `releaseSplit(price).sellerNet − Σ child prices (children not in releasesBudget states)`, as a decimal string.
- `addEvent(deps: Deps, orderId: string, kind: string, txHash?: string | null, data?: unknown): void`
- `class Deployer { constructor(deps: Deps, mutex: KeyedMutex); enqueue(orderId: string): void; resume(): void /* enqueue every order in "deploying" */; idle(): Promise<void> /* resolves when the queue is empty and no job runs */ }` — one job at a time, under `mutex.run(platformAddress)`. A job: if the order has `deployTxHash`, `chain.waitForTx` it first and, on SUCCESS, finish with the stored `contractId` without calling `tw.deploy`. Otherwise `tw.deploy` with the Global Constraints' escrow fields and `ancestors` = buyers of the parent and grandparent; store `deployTxHash` (local `txHashHex`) and `contractId` from the unsigned response **before** sending; sign with `keys.platform`; `tw.send` (a thrown error is logged, not fatal); `chain.waitForTx`. SUCCESS → `contractId = send?.contractId ?? stored`, `systemTransition(..., "deployed")`, `expiresAt = now + LIMITS.unfundedExpiryMs`, event `deployed` with the hash. Anything else → `deploy_failed` transition, event `deploy_failed` with `{error}`.
- Test helpers:
  - `class FakeTw implements TwPort` — every builder records `{method, body}` in `calls` and returns `fakeUnsignedTx(<signer field of the body>)`; `deploy` also returns `contractId` = `StrKey.encodeContract(randomBytes(32))`; `send` returns `{ txHash, ledger: 1 }` unless `failNextSend` is set (`Error` or `TwError`).
  - `class FakeChain implements ChainPort` — `usdc: Map<string, Stroops | null>` (default `toStroops(100)`), `outcome: Map<hash, "FAILED" | "NOT_FOUND">` (default SUCCESS), `waits: string[]`.
  - `testDeps(): { deps: Deps; tw: FakeTw; chain: FakeChain; clock: { advance(ms: number): void }; house: Record<keyof HouseAddresses, Keypair>; buyer: Keypair; deployer: Deployer; mutex: KeyedMutex }` — in-memory DB, seeded with random house keypairs.

- [ ] **Step 1: Write the failing tests**:
  - `creates and deploys a root order`: buyer hires `gig-translator`, `await deployer.idle()` → state `awaiting_funding`, `contractId` set, `expiresAt = now + 30 min`; the recorded deploy body has `roles.approvers = [buyer]`, `roles.receiver = translator`, `platformFee: 2`, `amount: 1`, `engagementId: "<id>:<id>"`, `milestones[0].description: "Deliver: Translation (es / tr / pt)"`.
  - `rejects bad orders`: unknown gig → `NOT_FOUND`; seller `usdc` null → `NO_USDC_TRUSTLINE`; 4th unfunded order → `TOO_MANY_UNFUNDED_ORDERS`; buyer = translator → `SELF_HIRE`.
  - `subcontracts under a funded order`: root `gig-market-brief` set to `funded` in the DB; Market Brief hires the researcher with `authAgent` → OK, its deploy body's `roles.observers` contains the root buyer; no `authAgent` → `UNAUTHORIZED`; researcher hiring the translator under the root → `NOT_PARENT_SELLER`; Market Brief hiring `gig-fact-checker` → `GIG_NOT_ALLOWLISTED`; Market Brief hiring the researcher a second time → `SUBCONTRACT_BUDGET_EXCEEDED` (2 + 2 > 3.6).
  - `marks a failed deploy`: chain outcome FAILED for the deploy hash → state `failed`, event `deploy_failed`.
  - `resumes a deploy after a restart without redeploying` (Review Focus 3): insert an order in `deploying` with `deployTxHash` and `contractId`, `deployer.resume()`, `idle()` → `awaiting_funding`, no `deploy` call recorded.
  - `builds the tree with margins`: root 6 USDC with children 2 and 1 → root margin = `releaseSplit(6).sellerNet − 3` = `"2.862"`.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/orders.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement the helpers, `orders.ts` and `deployer.ts`.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add order creation, subcontract checks and deploy queue"`

---

### Task 6: Prepare and submit actions

**Files:**
- Create: `apps/server/src/services/actions.ts`
- Test: `apps/server/test/actions.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5; `checkFunds`, `checkDeliverable`, `canAct`, `nextState`, `requiredRoles`, `nextValidActions` from core.
- `CONFIRM_TIMEOUT_MS = 30_000`
- `prepareAction(deps: Deps, orderId: string, action: UserAction, body: PrepareBody): Promise<Envelope<PreparedTx>>`, in order:
  1. Order exists (`NOT_FOUND`). `action === "resolve"` → `INVALID_BODY` ("resolve is done by the arbiter").
  2. Role = `buyer` if `signer === order.buyer`, `seller` if `=== order.seller`; must be in `requiredRoles(action)` (`WRONG_SIGNER`).
  3. `canAct(state, action, role)` (`STATE_CHANGED`, with `nextValidActions`).
  4. An unexpired pending row for (order, action) with the same signer → return it unchanged (idempotent).
  5. `fund`: `checkFunds((await chain.balances(signer)).usdc, price)`. `deliver`: `content` required (`INVALID_BODY`), `checkDeliverable(Buffer.byteLength(content))`, insert-or-ignore the deliverable row, evidence `JSON.stringify({sha256, url: "/d/" + sha256})`, `meta = {deliverableSha}`. `dispute`: `reason` required (`INVALID_BODY`).
  6. Build with the matching `tw` method (`approve_and_release` → `approveAndRelease({milestoneIndexes: [0]})`; `deliver` → `changeMilestoneStatus({serviceProvider: signer, updates: [{index: 0, newStatus: "completed", newEvidence}]})`). `TwError` → `TW_ERROR`, `retrySafe: true`. `parseTx(unsignedXdr).source !== signer` → `TW_ERROR`.
  7. Upsert the pending row (`hash = txHashHex(unsignedXdr)`, `expiresAt = txExpiry(...)`), event `prepared:<action>`. Return `okEnvelope({transactionState: "unsigned", requiredRole: role, signingMode: "external", retrySafe: true, nextValidActions, data})`.
- `submitAction(deps: Deps, mutex: KeyedMutex, orderId: string, action: UserAction, signedXdr: string): Promise<Envelope<OrderView>>` — all under `mutex.run("order:" + orderId)`:
  1. No pending row → `NO_PENDING_TX` with the current view as `data`.
  2. `checkSubmission`; on failure return its reason (`TX_EXPIRED` also deletes the pending row, `retrySafe: true`).
  3. Set `submittedHash`. `tw.send(signedXdr)`: a `TwError` whose code or detail matches `/tx_bad_seq/i` → delete pending, `BAD_SEQ`, `retrySafe: true`. Any other error falls through to step 4.
  4. `chain.waitForTx(hash, CONFIRM_TIMEOUT_MS)`: SUCCESS → `applyConfirmed`, `transactionState: "confirmed"`; FAILED → delete pending, `TX_FAILED`, `retrySafe: true`; NOT_FOUND → keep the pending row, return `ok: true`, `transactionState: "lagging"`, `retrySafe: false`.
- `applyConfirmed(deps: Deps, orderId: string, action: UserAction, hash: string): void` — `nextState`, copy `meta.deliverableSha` to the order for `deliver`, event `<action>` with `txHash`, delete the pending row. Exported for Task 9.

- [ ] **Step 1: Write the failing tests** (sign with `signXdr(prepared.data.unsignedXdr, kp)`):
  - `runs fund → deliver → approve`: states `funded`, `delivered` (`deliverableSha = sha256("hola, mundo")`, deliverable row stored), `released`; event kinds in order include `fund`, `deliver`, `approve_and_release`.
  - `prepare is idempotent`: two prepares of `fund` return the same hash; `tw.calls` has one `fund`.
  - `rejects the wrong signer and missing funds`: seller prepares `fund` → `WRONG_SIGNER`; buyer `usdc` 0.5 → `INSUFFICIENT_FUNDS`.
  - `validates deliverables`: missing content → `INVALID_BODY`; `"x".repeat(200 * 1024 + 1)` → `DELIVERABLE_TOO_LARGE`.
  - `confirms through RPC when TW send fails` (Review Focus 2): `failNextSend = new Error("timeout")`, chain SUCCESS → `confirmed`, state `funded`.
  - `maps tx_bad_seq`: `failNextSend = new TwError(400, "TX_FAILED", "tx_bad_seq")` → `BAD_SEQ`, pending row gone, state unchanged.
  - `reports lagging`: chain NOT_FOUND → `transactionState: "lagging"`, state `awaiting_funding`, pending row has `submittedHash`.
  - `relays a double submit once` (Review Focus 1): `Promise.all` of two submits with the same signed XDR → one `confirmed`, one `NO_PENDING_TX`; `send` called once.
  - `lets the seller dispute a funded order` → `disputed`.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/actions.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `actions.ts`.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add prepare/submit relay for order actions"`

---

### Task 7: HTTP app, signed-request middleware and deliverables

**Files:**
- Create: `apps/server/src/app.ts`, `apps/server/src/auth.ts`, `apps/server/src/routes/gigs.ts`, `apps/server/src/routes/orders.ts`, `apps/server/src/routes/deliverables.ts`
- Test: `apps/server/test/app.test.ts`

**Interfaces:**
- `createApp(deps: Deps, s: { deployer: Deployer; mutex: KeyedMutex }): Hono` — mounts everything below; unknown errors → 500 `errEnvelope("TW_ERROR"…)` only for `TwError`, else a plain 500 without internals.
- Middleware (`auth.ts`): reads the raw body once (`c.req.text()`), stores it as `c.var.rawBody`; runs `verifyRequest` with `path = pathname + search`. `UNSIGNED` → continue anonymously. Any other failure → 401 `UNAUTHORIZED`. Valid → insert into `nonces` (`expiresAt = ts + AUTH_WINDOW_MS`); a duplicate (address, nonce) → 401 `UNAUTHORIZED`; delete expired nonces; insert the agent as `community` with `COMMUNITY_SPEND_CAP` if unknown; set `c.var.agent = address`.
- Reason → HTTP status: `INVALID_BODY` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404, `STATE_CHANGED` and `NO_PENDING_TX` 409, `TW_ERROR` 502, everything else 422. Error bodies are envelopes.
- Routes:
  - `GET /api/health` → `{ ok: true, network: "testnet" }`
  - `GET /api/gigs` → `Gig[]` (active only); `GET /api/gigs/:id` → `Gig`
  - `POST /api/orders` (`CreateOrderBody`) → 201 `{ order: OrderView }`. Signed: `buyer` = the agent (a different `buyer` in the body → `UNAUTHORIZED`). Unsigned: `buyer` required (`INVALID_BODY`).
  - `GET /api/orders?buyer&seller&state` → `OrderView[]`; `GET /api/orders/:id` → `OrderView`; `GET /api/orders/:id/tree` → `TreeNode[]`
  - `POST /api/orders/:id/actions/:action/prepare` (`PrepareBody`) and `.../submit` (`SubmitBody`) → `Envelope`; an `:action` outside `USER_ACTIONS` → 400.
  - `GET /d/:sha` → raw text with `content-type: text/plain; charset=utf-8`, `x-content-type-options: nosniff`, `cache-control: public, max-age=31536000, immutable`; a non-hex `:sha` or unknown → 404.

- [ ] **Step 1: Write the failing tests** with `app.request(...)`:
  - `lists gigs`: 4 gigs, `gig-market-brief` price `"6"`.
  - `rejects a bad order body`: missing `buyer` unsigned → 400 `INVALID_BODY`.
  - `registers an agent on its first signed request`: signed `GET /api/orders?buyer=<addr>` → 200, agents row `community`.
  - `rejects a replayed signed request` (Review Focus 5): the same headers twice → 200 then 401.
  - `rejects a tampered signed body` → 401.
  - `serves deliverables as plain text`: after a deliver (reuse the Task 6 flow), `GET /d/<sha>` → 200, `text/plain`, `nosniff`, body equals the content; `GET /d/zz` → 404.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/app.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add HTTP API with signed-request auth and deliverables"`

---

### Task 8: Typed client in core, proved end-to-end offline

**Files:**
- Create: `packages/core/src/client.ts`; Modify: `packages/core/src/index.ts`
- Test: `apps/server/test/client-e2e.test.ts` (it needs the app)

**Interfaces:**
- `class GremioApiError extends Error { status: number; body: unknown }`
- `class GremioClient`:
  - `constructor(opts: { baseUrl: string; keypair?: Keypair; fetch?: (input: string, init?: RequestInit) => Promise<Response> })`; every request is signed with `signRequest` when `keypair` is set.
  - `readonly address: string | undefined`
  - `listGigs(): Promise<Gig[]>`, `getGig(id): Promise<Gig>`, `createOrder(b: CreateOrderBody): Promise<OrderView>`, `getOrder(id): Promise<OrderView>`, `listOrders(q: ListOrdersQuery): Promise<OrderView[]>`, `getTree(id): Promise<TreeNode[]>`, `getDeliverable(sha): Promise<string>` — non-2xx throws `GremioApiError`.
  - `prepare(id, action, b: PrepareBody): Promise<Envelope<PreparedTx>>`, `submit(id, action, signedXdr): Promise<Envelope<OrderView>>` — return the envelope for any status (no throw).
  - `act(id, action, extra?: { content?: string; reason?: string }): Promise<Envelope<OrderView>>` — needs `keypair`; prepare → `signXdr` → submit; on `BAD_SEQ` or `TX_EXPIRED` re-prepares and retries once.
  - `waitForState(id, states: OrderState[], o?: { timeoutMs?: number; pollMs?: number }): Promise<OrderView>` (defaults 120 000 / 2 000; throws on timeout or if the order reaches `failed`/`expired` when those aren't wanted).

- [ ] **Step 1: Write the failing tests** with `fetch: (u, i) => app.request(u, i)`:
  - `hires, funds, delivers and approves through the client`: buyer client creates a `gig-translator` order, `await deployer.idle()`, `act(fund)`, translator client `act(deliver, {content: "buenos días"})`, `getDeliverable(sha)` equals the content, `act(approve_and_release)` → `released`; `getTree` has 1 node with margin `"0.977"`.
  - `act retries once on BAD_SEQ`: `failNextSend` = bad-seq `TwError` → `act(fund)` still ends `confirmed`; `tw.calls` has two `fund` builds.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/client-e2e.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `client.ts`.**
- [ ] **Step 4: Run, then the whole suite `pnpm test` and `pnpm typecheck`** — Expected: all PASS, clean.
- [ ] **Step 5: Commit** — `git commit -m "Add typed Gremio client used by MCP and house agents"`

---

### Task 9: Background jobs

**Files:**
- Create: `apps/server/src/services/jobs.ts`
- Test: `apps/server/test/jobs.test.ts`

**Interfaces:**
- `expireUnfunded(deps: Deps): number` — orders in `awaiting_funding` with `expiresAt <= now()` → `systemTransition(…, "expire")`, event `expired`, delete their pending rows; returns the count.
- `confirmLagging(deps: Deps): Promise<number>` — for each pending row with `submittedHash`: `chain.waitForTx(hash, 1)`; SUCCESS → `applyConfirmed`; FAILED → delete the row, event `tx_failed`; NOT_FOUND → leave it. Returns how many were settled.
- `startJobs(deps: Deps, intervalMs = 15_000): () => void` — runs both on an interval, never overlapping; returns a stop function.

- [ ] **Step 1: Write the failing tests**: `expires unfunded orders after 30 minutes` (advance 30 min − 1 ms → 0; +1 ms → 1, state `expired`; that buyer can now open a new order past the unfunded cap); `settles a lagging submit` (NOT_FOUND on submit → lagging, then chain SUCCESS → `confirmLagging` returns 1, state `funded`).
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/jobs.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `jobs.ts`.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Add unfunded-order expiry and lagging-confirmation jobs"`

---

### Task 10: Real wiring and `e2e-direct` on testnet

**Files:**
- Create: `apps/server/src/index.ts`, `scripts/e2e-direct.ts`
- Modify: root `package.json` (scripts `"server": "pnpm --filter @gremio/server start"`, `"e2e-direct": "pnpm --filter @gremio/scripts e2e-direct"`), `scripts/package.json` (`"e2e-direct": "tsx e2e-direct.ts"`)

**Interfaces:**
- `index.ts`: `loadConfig()`, create the `data/` dir, `openDb(dbPath)`, `seed`, `deps = { db, tw: new TwClient(twApiKey), chain: { balances, waitForTx }, keys, now: Date.now }`, `const mutex = new KeyedMutex()`, `deployer.resume()`, `startJobs(deps)`, `serve({ fetch: createApp(deps, { deployer, mutex }).fetch, port })`, log the URL.
- `e2e-direct.ts` (uses `keypair`, `log` from `scripts/lib/env.ts`, `usdc`, `sha256`, `twClient` from `scripts/lib/flow.ts`): `GREMIO_URL` default `http://localhost:8787`. Buyer = treasury `GremioClient`, seller = translator `GremioClient` (the script plays the Translator until the house-agents plan replaces it with the runner). Steps: record both USDC balances → `createOrder({gigId: "gig-translator", brief: "Translate 'good morning' to Spanish.", buyer})` → `waitForState(["awaiting_funding"])` → buyer `act("fund")` → seller `act("deliver", {content: "buenos días"})` → order's `deliverableSha === sha256("buenos días")`, `GET /d/<sha>` matches, and `twClient().getEscrow(contractId).milestones[0].evidence` contains the sha → buyer `act("approve_and_release")` → poll balances until buyer moved by −1 USDC and seller by `releaseSplit(1).sellerNet` (≤ 60 s). Print `E2E-DIRECT PASSED` or a failure banner, exit 0/1, like `tw-spike.ts`.

- [ ] **Step 1: Implement `index.ts` and `e2e-direct.ts`; `pnpm typecheck`** — clean.
- [ ] **Step 2: Start the server in the background: `pnpm server`** — Expected: `listening on http://localhost:8787`; `curl -s localhost:8787/api/gigs` lists 4 gigs.
- [ ] **Step 3: Run `pnpm e2e-direct`** — Expected: ends with `E2E-DIRECT PASSED`, stellar.expert links printed for the escrow and every tx.
- [ ] **Step 4: Restart the server and `curl` the order** — Expected: the released order is still there (state persisted).
- [ ] **Step 5: Commit** — `git commit -m "Wire the server to testnet and pass e2e-direct"`
