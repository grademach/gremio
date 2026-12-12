# Cloudflare Port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the existing Gremio server on Cloudflare: one Worker that forwards every request to a single SQLite-backed Durable Object (`Marketplace`) holding the database, the deploy queue and the background jobs, and pass `pnpm e2e-direct` against it, locally and then deployed.

**Architecture:** The services keep their `Deps` seam. The Durable Object builds `Deps` from its own SQLite storage (Drizzle `durable-sqlite`) and Worker secrets, serves the existing Hono app from `fetch()`, and drives the deploy queue and jobs from `alarm()` instead of a Node interval. A new `Deps.wake()` lets services ask for an alarm when work is pending. Node tests keep running on better-sqlite3 with the same schema and migrations.

**Tech Stack:** Cloudflare Workers + Durable Objects (SQLite storage, alarms), `cf` CLI 1.0 (`cloudflare.config.ts`), `@cloudflare/vite-plugin`, Hono, Drizzle ORM 0.45 (`better-sqlite3` for tests, `durable-sqlite` in production).

**Spec:** `docs/specs/2026-12-09-gremio-design.md`. Hosting changed on 2026-12-12 from Railway to Cloudflare (user decision); this plan also updates the spec's hosting lines.

**Spike (2026-12-12, scratchpad, passed in `cf dev`):** `@stellar/stellar-sdk` 17.5 Horizon `loadAccount`, `rpc.Server.getTransaction`, XDR parse/sign/verify, `node:crypto` (`createHash`, `randomBytes`), Drizzle `durable-sqlite` select/upsert, and `ctx.storage.setAlarm` all work with `compatibilityFlags: ["nodejs_compat"]`. In this SDK, a decorated signature's `signature` is a property, not a method.

## Global Constraints

- Use the `cf` CLI and `cloudflare.config.ts`; never add a Wrangler config file. A `wrangler` command is used only for what `cf` lacks.
- `compatibilityFlags: ["nodejs_compat"]`; the Durable Object is declared as `Marketplace: exports.durableObject({ storage: "sqlite" })` and reached from the Worker through `ctx.exports.Marketplace.getByName("main")`.
- Secrets (`TW_API_KEY`, `OPENROUTER_API_KEY`, every `GREMIO_*_SECRET`) are Worker secrets. Locally they come from `apps/server/.dev.vars`, generated from the repo-root `.env`. Neither file is committed, and their values are never printed.
- Worker code must not import `better-sqlite3`, `dotenv` or `node:fs`.
- Everything in the previous plan's Global Constraints still holds (testnet only, stroops, TW key server-side, RPC is the truth, deliverable limits).
- No Claude attribution in commit messages.
- Deploying to Cloudflare (Task 6) publishes to the user's account: ask before running it.

## Review Focus

1. **The Durable Object is evicted mid-deploy:** the next alarm must resume the order from its stored deploy hash, not deploy twice → test in Task 2 (`tick resumes a deploying order`).
2. **No alarm is ever set after an order is created** (the request ends and the in-memory queue dies with the instance): creating an order must call `wake()` → test in Task 2.
3. **The alarm keeps firing forever on an idle marketplace** (cost, noise): `tick` must report no next wake when nothing is pending → test in Task 2.
4. **The durable migration bundle drifts from `drizzle/*.sql`**, so production gets a different schema than the tests → test in Task 1.
5. **Secrets leak into git or logs** through `.dev.vars` or the secrets file → `.gitignore` check in Task 3, and the deploy uses a temp file in Task 6.

---

### Task 1: Database driver split and bundled migrations

**Files:**
- Modify: `apps/server/src/db/client.ts` (types only), `apps/server/drizzle.config.ts`, `apps/server/package.json`
- Create: `apps/server/src/db/node.ts`, `apps/server/src/db/durable.ts`, `apps/server/scripts/bundle-migrations.ts`, `apps/server/src/db/migrations.gen.ts` (generated, committed)
- Modify: every test import of `openDb` (`../src/db/client.js` → `../src/db/node.js`)
- Test: `apps/server/test/migrations.test.ts`

**Interfaces:**
- `client.ts`: `type Db = BaseSQLiteDatabase<"sync", unknown, typeof schema>` (from `drizzle-orm/sqlite-core`). Both drivers' databases must be assignable to it. If they aren't, use the narrowest union that typechecks and add a ruling.
- `node.ts`: `openDb(path: string): Db` (the current better-sqlite3 implementation, unchanged)
- `durable.ts`: `openDurableDb(storage: DurableObjectStorage): Promise<Db>` — `drizzle(storage, { schema })` from `drizzle-orm/durable-sqlite`, then `migrate(db, bundle)` from `drizzle-orm/durable-sqlite/migrator`
- `migrations.gen.ts`: `export default { journal, migrations }` where `journal` is `drizzle/meta/_journal.json` and `migrations` maps `` `m${String(idx).padStart(4, "0")}` `` to that entry's `.sql` text. Written by `bundle-migrations.ts`. `package.json` `db:generate` becomes `drizzle-kit generate && tsx scripts/bundle-migrations.ts`.

- [ ] **Step 1: Write the failing test** `bundled migrations match the drizzle folder`: import the default export of `migrations.gen.ts`; its `journal.entries` deep-equal `_journal.json`'s; for each entry, `migrations["m" + idx padded]` equals `readFileSync(drizzle/<tag>.sql, "utf8")`.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/migrations.test.ts`** — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the split, the script and the generated file; move `openDb` to `node.ts` and update test imports.
- [ ] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: all PASS, clean.
- [ ] **Step 5: Commit** — `git commit -m "Split DB drivers and bundle migrations for Durable Objects"`

---

### Task 2: Pure config, `wake()` and an alarm-driven tick

**Files:**
- Modify: `apps/server/src/config.ts`, `apps/server/src/deps.ts`, `apps/server/src/services/orders.ts`, `apps/server/src/services/actions.ts`, `apps/server/src/services/jobs.ts`, `apps/server/test/helpers/deps.ts`
- Test: `apps/server/test/tick.test.ts`, `apps/server/test/config.test.ts`

**Interfaces:**
- `config.ts`: `loadConfig(env: Record<string, string | undefined>): Config` — same fields as now except `port`/`dbPath` are removed, plus `openRouterApiKey: string | undefined`. No dotenv, `node:path` or `node:url` in this file. Throws naming the missing variable.
- `deps.ts`: `Deps` gains `wake: () => void` ("work is pending; run a tick soon").
- `createOrder` calls `deps.wake()` after `deployer.enqueue(id)`; `submitAction` calls it when it returns `lagging`.
- `jobs.ts`: replace `startJobs` with `TICK_INTERVAL_MS = 15_000` and `tick(deps: Deps, deployer: Deployer): Promise<{ next: number | null }>`:
  1. `deployer.resume()`, then `await deployer.idle()`
  2. `expireUnfunded(deps)`
  3. `await confirmLagging(deps)`
  4. `next`: `null` if no order is `deploying` or `awaiting_funding` and no pending row has `submittedHash`; otherwise `min(now + TICK_INTERVAL_MS, earliest awaiting_funding expiresAt)`, never earlier than `now`.
- `testDeps()` gets `wake` as a counter: `t.wakes` (number of calls).

- [ ] **Step 1: Write the failing tests**:
  - `config: loads keys from an env object and names a missing one` (`GREMIO_PLATFORM_SECRET` missing → throws with that name; `OPENROUTER_API_KEY` is optional).
  - `creating an order wakes the scheduler` (Review Focus 2): `t.wakes` goes from 0 to 1.
  - `a lagging submit wakes the scheduler`.
  - `tick resumes a deploying order` (Review Focus 1): an order in `deploying` with a stored hash and contract id, with no `enqueue` called, ends `awaiting_funding` after `tick`, and no new deploy is recorded.
  - `tick reports no next wake when idle` (Review Focus 3): on a fresh seeded DB, `tick` → `{ next: null }`.
  - `tick schedules by the nearest expiry`: one order `awaiting_funding` with `expiresAt` 5 s ahead → `next` = that `expiresAt`; with 30 min ahead → `next = now + 15_000`.
- [ ] **Step 2: Run `pnpm vitest run apps/server/test/tick.test.ts apps/server/test/config.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS, clean.
- [ ] **Step 5: Commit** — `git commit -m "Make config pure and drive jobs from a tick with wake()"`

---

### Task 3: Worker and `Marketplace` Durable Object

**Files:**
- Create: `apps/server/cloudflare.config.ts`, `apps/server/vite.config.ts`, `apps/server/src/worker.ts`, `apps/server/src/marketplace.ts`, `apps/server/scripts/dev-vars.ts`
- Delete: `apps/server/src/index.ts`
- Modify: `apps/server/package.json` (scripts `dev: "cf dev -- --port 8787"`, `build: "cf build"`, `deploy: "cf deploy"`, `dev:vars: "tsx scripts/dev-vars.ts"`; devDependencies `cf`, `@cloudflare/vite-plugin` and the `vite` that `cf init` installs), `apps/server/tsconfig.json` (include `.cloudflare/types`), root `package.json` (`server` → `pnpm --filter @gremio/server dev`), `.gitignore` (`.dev.vars*`, `.cloudflare/`, `.wrangler/`)

Start with `cf init .` inside `apps/server` to install the toolchain at the versions it picks. Keep its `cloudflare.config.ts`, `vite.config.ts` and dependency choices, and delete any sample `src/index.ts` or `test/index.test.ts` it adds. Don't let it overwrite `tsconfig.json`; merge `.cloudflare/types` into the existing one.

**Interfaces:**
- `cloudflare.config.ts`: `name: "gremio"`, `compatibilityDate` = the date `cf init` writes, `compatibilityFlags: ["nodejs_compat"]`, `entrypoint` from `./src/worker.ts`, `exports: { Marketplace: exports.durableObject({ storage: "sqlite" }) }`, `env` with `bindings.secret()` for `TW_API_KEY`, `OPENROUTER_API_KEY` and the eight `GREMIO_*_SECRET` names.
- `worker.ts`: default export `fetch(req, env, ctx)` → `ctx.exports.Marketplace.getByName("main").fetch(req)`; re-export `Marketplace`.
- `marketplace.ts`: `class Marketplace extends DurableObject`
  - In the constructor, inside `ctx.blockConcurrencyWhile`: `openDurableDb(ctx.storage)`, `loadConfig(env)`, `seed`, build `Deps` (`tw: new TwClient(...)`, `chain: { balances, waitForTx }`, `now: Date.now`, `mutex: new KeyedMutex()`, `wake`), `new Deployer(deps)`, `createApp(deps, { deployer })`, then `wake()`.
  - `wake()`: if no alarm is set, or it is set later than `Date.now() + 1000`, set it to `Date.now() + 1000`.
  - `fetch(req)` → `app.fetch(req)`.
  - `alarm()`: `const { next } = await tick(deps, deployer)`; if `next !== null`, `setAlarm(next)`.
- `dev-vars.ts`: reads the repo-root `.env` with dotenv and writes `apps/server/.dev.vars` with only the ten keys above (mode 0600). It prints the key names it wrote, never the values.

- [ ] **Step 1: Run `pnpm --filter @gremio/server dev:vars`** — Expected: lists the 10 key names; `git check-ignore apps/server/.dev.vars` prints the path (Review Focus 5).
- [ ] **Step 2: Start `pnpm server` in the background** — Expected: a ready line on port 8787; `curl -s localhost:8787/api/gigs` returns 4 gigs; `curl -s localhost:8787/api/health` → `{"ok":true,"network":"testnet"}`.
- [ ] **Step 3: Run `pnpm --filter @gremio/server build`** — Expected: build succeeds.
- [ ] **Step 4: Run `pnpm test` and `pnpm typecheck`** — Expected: PASS, clean.
- [ ] **Step 5: Commit** — `git commit -m "Run the server as a Worker with a Marketplace Durable Object"`

---

### Task 4: `e2e-direct` against the local Worker

**Files:**
- Modify: `scripts/e2e-direct.ts` only if something fails (its default `GREMIO_URL` is already `http://localhost:8787`)

- [ ] **Step 1: With `pnpm server` running, run `pnpm e2e-direct`** — Expected: `E2E-DIRECT PASSED`; buyer −1, seller +0.977.
- [ ] **Step 2: Stop and restart `pnpm server`, then `curl` that order** — Expected: state `released`, events intact (DO storage persists locally).
- [ ] **Step 3: Commit any fix** — `git commit -m "Pass e2e-direct against the local Worker"` (skip if nothing changed).

---

### Task 5: Spec and repo notes

**Files:**
- Modify: `docs/specs/2026-12-09-gremio-design.md`: "Stack and layout" (**Server:** one Worker plus a `Marketplace` Durable Object with SQLite storage and alarms, the SPA as Workers static assets; **Storage:** Durable Object SQLite via Drizzle `durable-sqlite`; **Hosting:** Cloudflare Workers, not Railway), the Admin checklist (Railway → Cloudflare account + `cf auth login`), and the Railway mention under "Model credentials" (→ Worker secret).
- Modify: `.env.example`: add a comment that `pnpm --filter @gremio/server dev:vars` copies these into `apps/server/.dev.vars`.

- [ ] **Step 1: Edit**, then `rg -n -i railway docs/specs .env.example` — Expected: no matches.
- [ ] **Step 2: Commit** — `git commit -m "Update the spec for Cloudflare hosting"`

---

### Task 6: Deploy to Cloudflare (ask first)

**Files:** none committed.

- [ ] **Step 1: Ask the user to run `! cf auth login` (or set `CLOUDFLARE_API_TOKEN`), and get their go-ahead to deploy.** Expected: `cf auth whoami` shows their account.
- [ ] **Step 2: Write the secrets to a 0600 temp file in the scratchpad** (in a `.env` format that `cf deploy --secrets-file` accepts; check `cf deploy --help`), run `pnpm --filter @gremio/server deploy -- --secrets-file <tmp>`, then delete the temp file. Expected: a `*.workers.dev` URL.
- [ ] **Step 3: Run `GREMIO_URL=<url> pnpm e2e-direct`** — Expected: `E2E-DIRECT PASSED` against the deployed Worker.
