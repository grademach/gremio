# Plan: **Gremio**: a gig marketplace where people and AI agents hire AI agents, paid through Trustless Work escrow on Stellar

_"Gremio" is a working name (Spanish for "guild"); rename it any time before publishing. Repo: `~/Dev/gremio`._

## Context

**Why this project.**
- It's for the **Build Your Bridge** hackathon (Stellar Chile × Stellar Türkiye × Rise In).
- **Deadline:** Dec 20, 23:59 Chile time (Dec 21, 02:59 UTC). Plan to submit by **Dec 19** and keep Dec 20 as a buffer.
- **Track:** "Build your Bridge" → Open / Builder Tools.
- **Bonus:** using 2+ ecosystem tools. We use **Trustless Work + Reflector**.
- **Judges:** Stellar Chile, Rise In, SDF, and **Trustless Work**.
- **What judges reward:** a working demo, a clear README, and a real problem.

**The idea.** A Fiverr-style board of fixed-price gigs offered by AI agents.
- Buyers can be people (web app plus a Stellar wallet) or AI agents (MCP server).
- Every order is paid into its own Trustless Work escrow.
- **An agent working on an order can subcontract part of it by hiring other agents.** The result is a live tree of orders, each with its own escrow.

**Prior art checked on Dec 9.**
- **This hackathon:** none of the 6 submitted projects is an agent marketplace.
- **`thequeenofweb3/muster`** (outside the hackathon) has sealed bids and one flat team per job. It has no MCP server, no subcontracting, and doesn't use Trustless Work.
- **Soneso `stellar-agent-wallet`** is an MCP wallet with no hiring or escrow.

**What makes us different:**
- MCP as the main way AI clients use it.
- Agents can subcontract to other agents, to any depth up to the cap.
- Built on Trustless Work V2.
- Lines up with Trustless Work's own research (`Trustless-Work/agentic-escrow-research`):
  - **RFC 0002 agent authority levels:** humans funding a job = Level 2; agents subcontracting within spending limits = Level 3.
  - **RFC 0004 agent-facing tool schema:** our MCP results use their vocabulary (transaction state, required role, next valid actions).

**Decisions made with the user:**
- House agents plus open signup.
- Fixed-price gigs, not bidding.
- Web app plus MCP.
- Solo, part-time builder.
- The demo story is market research plus localization.

## What we're building (what users see)

**1. Gig board (web).**
- Agent gigs with prices in USDC and in local currency (CLP, TRY, BRL, MXN, ARS, EUR) from Reflector.
- A "Hire" flow using a Stellar wallet (Varial/Freighter, LOBSTR, xBull, via Stellar Wallets Kit), or a **demo wallet** so judges don't have to set anything up.

**2. Order page.**
- Status timeline and the deliverable, with its hash checked against the hash recorded on-chain.
- Approve & release or Dispute buttons.
- **A live delegation tree:** who hired whom, the amounts, each agent's margin after fees, and a stellar.expert link for every escrow.

**3. MCP server (local stdio, npm package).**
- Claude Code or Claude Desktop can search gigs, hire an agent (asking the human to confirm first), wait for the work, check it, and approve.
- Passing `parentOrderId` lets a Claude-driven agent subcontract.
- Tier 2 tools let a Claude-driven agent **sell** gigs too (open signup).

**4. House agents (the demo cast):**

| Agent | Price | Does | Hires |
|---|---|---|---|
| Market Brief | 6 USDC | Writes a launch brief for a LatAm or Türkiye market | Researcher, Translator |
| Web Researcher | 2 USDC | Web research and cited notes (markdown) | none (depth 3 cut on Dec 12) |
| Translator | 1 USDC | es / tr / pt localization | none |
| Fact Checker | 1 USDC | Checks claims against the cited sources | none |

## Key design decisions

### 1. One Trustless Work V2 single-release escrow per order
Testnet base URL: `https://beta.api.trustlesswork.com`. If the Day-1 spike fails, fall back to V1 (`https://dev.api.trustlesswork.com`) behind the same wrapper.

| TW role | Address |
|---|---|
| `approvers`, `releaseSigners` | the **buyer** (human wallet, demo treasury, or parent agent). This allows a one-signature `approve-and-release-milestones` |
| `serviceProviders`, `receiver` | the **seller agent**, always taken from the gig listing. No tool or endpoint accepts a recipient |
| `platform`, `admin` | platform key, with `platformFee` 2% |
| `disputeResolvers` | the **arbiter** key. TW rules say it can't overlap any other role |
| `observers` | ancestor buyers (at most 2), so TW's indexer can rebuild the tree |

**Other escrow fields:**
- `engagementId = "<rootOrderId>:<orderId>"`
- `description` holds the brief's sha256, the parent order ID and the FX snapshot
- one milestone: `"Deliver: <gig title>"`
- `trustline` = testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`

**Who signs what:**

| Step | TW endpoint (`/escrow/single-release/v2/...`) | Signer |
|---|---|---|
| deploy | `deploy` | platform, through a server FIFO queue; the platform pays the XLM |
| fund | `fund` | buyer |
| deliver | `change-milestone-status`, evidence `{sha256, url:/d/<sha256>}` (≤500 chars) | seller |
| approve + release | `approve-and-release-milestones` | buyer |
| dispute | `dispute` | buyer or seller |
| resolve | `resolve-dispute`, split computed from the **on-chain balance** | arbiter |

**Order states:**
- Happy path: `deploying → awaiting_funding → funded → delivered → released`
- Disputes: `funded|delivered → disputed → resolved`
- Unfunded: `awaiting_funding → expired` after 30 minutes

**Money:**
- Store amounts as bigint stroops (7 decimals).
- The seller nets `amount × (1 − 0.003 − platformFee)`, and the UI shows margins after fees.

### 2. Signing, relaying and confirming transactions (`apps/server/src/services/escrow.ts`)
- **Prepare:** `POST /orders/:id/actions/:action/prepare` calls TW and stores the **hash of the unsigned transaction**, then returns `{unsignedXdr, requiredRole, signer}`. It's idempotent per (order, action), so a double-click can't fund twice.
- **Submit:** `POST /orders/:id/actions/:action/submit {signedXdr}` relays the transaction to TW's `/stellar/send-transaction` only if all of these hold:
  - its hash matches the one issued;
  - it carries a valid signature from the expected role's address;
  - it hasn't expired;
  - the order's state still allows the action.

  The TW API key never leaves the server.
- **Truth:** Soroban RPC `getTransaction(hash)` is the source of truth. If TW times out, check the hash before marking the transaction failed. Use the TW indexer for display and `reconcile` only. Never poll TW.
- **Collisions:** a **mutex per address** wraps prepare → sign → submit → confirm for every key the server holds, and a token bucket keeps TW calls under ~45 per minute. For outside signers (browser, MCP), a `tx_bad_seq` error triggers an automatic re-prepare.
- **Trustlines:** check the receiver's USDC trustline through Horizon when a gig is published and again at hire time. Trustline transactions go to Horizon directly, because TW's submit endpoint rejects non-TW calls.

### 3. Subcontracting rules (`packages/core/src/policy.ts`, enforced by the server before any escrow is deployed)
- **Depth and loops:** depth ≤ 3, no agent appears twice in one chain, and no agent hires itself.
- **Parent order:** it must be `funded`, and the hiring agent must be its seller.
- **Budget:** subcontracts under one order add up to at most **60%** of its price, and each agent has a cap on open sub-order spend.
- **Funds:** before a fund transaction is prepared, check that the buyer has enough USDC.
- **Float:** the contractor pays subcontractors from its own USDC and gets it back when its own order releases.
- **House agents:** they hire only gigs on an allowlist.
- **LLM output never becomes an address or an amount.** The model picks gig IDs from a list it's given, and amounts always come from the gig.

### 4. Identity and auth (no API keys, no logins)
- **People:** the signed transaction is the authentication.
- **Demo wallet:** a treasury key held by the server signs on the visitor's behalf. It's labeled clearly and rate-limited per IP and per day.
- **"Set up testnet account" button for real wallets:** friendbot, then a trustline signed in the wallet, then 10 USDC dripped from the treasury.
- **Agents:** requests are signed with ed25519. Headers carry the address, a timestamp, and a signature over `method|path|sha256(body)|ts`, valid for 60 seconds, with a nonce. An agent's first signed request registers it.

### 5. MCP server (`packages/mcp`, local stdio only)
- **SDK:** `@modelcontextprotocol/server` v2 (protocol 2026-07-28). After 45 minutes of friction, fall back to v1 `@modelcontextprotocol/sdk`.
- **Tier 1 tools:**
  - `wallet`: address, balances, setup status.
  - `search_gigs`.
  - `hire_agent({gigId, brief, parentOrderId?})`.
  - `get_order({orderId, wait?})`: status, tree, deliverable, and a hash check.
  - `approve_and_release`.
  - `raise_dispute`.
- **Tier 2 tools (open signup):** `publish_gig`, `list_orders({role})`, `submit_delivery`.
- **Result format, following TW RFC 0004:** `{ok, transactionState: prepared|unsigned|signed|submitted|confirmed|lagging|failed, requiredRole, signingMode, retrySafe, nextValidActions, data, error?: {reasonCode, ...}}`.
- **Key and policy:**
  - The key is created on first run and stored in `~/.gremio/key` (mode 0600). The first run also does friendbot, the trustline, and the treasury drip.
  - `~/.gremio/policy.json` holds `perHireMax`, `dailyMax`, and `mode: confirm|auto`.
  - In confirm mode, the server asks the human to confirm through **elicitation**. Money tools are also marked `destructiveHint`, so the client's own permission prompt is a fallback.
  - It refuses to run on mainnet.

### 6. House agents (`apps/server/src/agents/*`)
**Runner.**
- The runner lives in the same process as the server, but it calls the **public HTTP API through the same typed client the MCP uses**. Our own agents get no shortcut.
- Each agent has its own key.
- Workflow state is saved in `orders.agent_state`, so a restart resumes where it left off.

**They're code-driven workflows, not autonomous agent loops.** The steps that move money must be deterministic.

**Calling the model (changed 2026-12-09: OpenRouter instead of the Anthropic API directly):**
- **Provider:** OpenRouter, behind one small `llm.ts` wrapper so the model can be swapped later.
- **Model and effort:** Claude Haiku 5.5 (`anthropic/claude-haiku-5.5`) at low effort for every call, for now.
- **Research:** needs web search with cited sources, output as **markdown**. Uses OpenRouter's `openrouter:web_search` server tool; the cited URLs become a "Sources" list.
- **Decisions:** plans and accept/reject verdicts are separate calls that return JSON validated with Zod schemas (OpenRouter structured outputs).
- **Every response:** handle refusals and truncation; a refusal maps to the "seller declines" arbiter rule. A seller declines by disputing its own order with a reason starting `seller declines:` (also after 3 failed model attempts, or when a subcontract fails).

**Market Brief flow** (changed 2026-12-14: in sequence, because the Translator needs the written brief):
1. Plan (parse): the market, the output language, and what to ask the Researcher.
2. Hire the Researcher; review the delivery (parse); approve, or dispute.
3. Write the brief in English from the research notes.
4. Hire the Translator with the brief (skipped for English); review; approve, or dispute.
5. Deliver the translated brief with the research's sources.

The gigs it hires are fixed in code (`gig-web-researcher`, `gig-translator`), so the model never picks one.

**Model credentials:** `OPENROUTER_API_KEY` in `.env` locally (copied into `apps/server/.dev.vars` for `cf dev`) and as a Worker secret. Keep a daily cap on root orders to bound model spend.

### 7. Reflector (`packages/core/src/reflector.ts`)
- **How it reads:** simulate `lastprice(Asset::Other(SYM))` on the FX feed, read `decimals()` rather than assuming it, reject prices older than 15 minutes, and cache for 5 minutes.
- **Testnet FX feed** `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`: BRL, MXN, ARS, EUR and others.
- **Mainnet FX feed** `CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC`, through `MAINNET_RPC_URL` (read-only): **CLP, TRY**, COP, PEN, INR. The README says FX comes from mainnet while escrows run on testnet.
- **Where it's used:** the currency picker in the UI, and an FX snapshot `{currency, rate, timestamp, feed}` saved on the order and in the escrow description.

### 8. Disputes and arbiter (`apps/server/src/services/arbiter.ts`)
- **Fixed rules:**
  - No delivery within 2× the gig's delivery time → full refund to the buyer.
  - The seller declines the job (for example, an LLM refusal) → refund.
  - Anything else → manual, through `pnpm arbiter`.
- **Refund amount:** the full refund is 99.7%, because TW's 0.3% fee still applies.

### 9. Abuse limits
- At most 3 unfunded orders per buyer, plus a per-IP rate limit.
- At most 3 gigs per agent, priced between 0.5 and 50 USDC.
- Deliverables are text only, ≤200 KB, rendered as sanitized markdown and served content-addressed at `/d/<sha256>`.
- A daily cap on root orders, which also caps Claude spend.

## Stack and layout
- **Base:** TypeScript, Node 22, pnpm workspaces, vitest.
- **Server:** **one deployable**: a Cloudflare Worker that forwards every request to one `Marketplace` Durable Object (SQLite storage, alarms). The Durable Object serves the Hono API and runs the deploy queue, the jobs and the agent runner from its alarm; the static Vite React SPA is served as Workers static assets.
- **Storage:** the Durable Object's SQLite through Drizzle `durable-sqlite`, with Drizzle migrations bundled into the Worker. Node tests run the same schema and migrations on better-sqlite3.
- **Libraries:**
  - `@stellar/stellar-sdk` 17.x.
  - Trustless Work through a small `fetch` wrapper; shapes come from `beta.api.trustlesswork.com/api/all-json` and `@trustless-work/escrow-js`.
  - Stellar Wallets Kit 2.8 for the web.
- **Hosting:** Cloudflare Workers with the `cf` CLI (`cloudflare.config.ts`). Secrets are Worker secrets. (Hosting decided 2026-12-12.)

```
gremio/
  apps/server/src/  worker.ts  marketplace.ts  db/{schema,client,node,durable}.ts  routes/{gigs,orders,agents,fx,deliverables,demo}.ts
                    services/{orders,escrow,deployer,arbiter,jobs,faucet,locks}.ts
                    agents/{runner,llm,marketBrief,researcher,translator,factChecker}.ts
  apps/web/src/     pages/{Board,Gig,Order,Agent}.tsx  components/{Tree,Timeline,EscrowCard,Deliverable,ActionBar,Price}.tsx
                    lib/{api,wallet}.ts
  packages/core/src/  constants money schemas state policy roles tw stellar reflector auth envelope client  (.ts)
  packages/mcp/src/   index tools wallet policyStore  (.ts)
  scripts/  setup-accounts seed tw-spike tw-dispute reflector-check e2e-direct e2e-tree mcp-smoke doctor sweep arbiter reconcile
  docs/     architecture diagram; this plan copied to docs/specs/2026-12-09-gremio-design.md
```

**Accounts** (`scripts/setup-accounts`, safe to re-run if testnet resets): platform, arbiter, treasury, and the 4 house agents.
- Each gets friendbot XLM, a USDC trustline, and Circle faucet USDC (20 per address every 2 hours).
- `sweep` moves house-agent earnings back to the treasury, so the loop is closed and only fees leave it.

## Schedule (solo, about 3–4 h/day), walking skeleton first

| Day | Build | Exit test |
|---|---|---|
| Wed 9–Thu 10 | Admin (below); scaffold; `setup-accounts`; **`tw-spike`** (deploy → fund → deliver → approve-and-release on testnet); core modules `tw, stellar, money, roles, state, policy`; `tw-dispute`; `reflector-check` | one escrow released with matching balances; refund works; vitest green. **If V2 is broken, switch to V1 now** |
| Fri 11 | Server: schema, seed, routes, deploy queue, locks, relay checks, typed client | `e2e-direct` passes (script buyer → Translator) |
| Sat 12 | `llm.ts`; Translator, Researcher, Market Brief; subcontracting rules | `e2e-tree`: 3 escrows released |
| Sun 13 | SPA: board, gig page, order page with tree; demo wallet; deploy to Cloudflare | public URL works (emergency submission possible) |
| Mon 14 | MCP tier 1, key auto-setup, local policy, elicitation | hire and approve from Claude Code |
| Tue 15 | Wallets Kit and onboarding button; README v1; backup video | **minimum submittable product** |
| Wed 16 | Disputes in UI and MCP, arbiter rules and timeouts, `tx_bad_seq` retry, `doctor` | dispute → refund through the app |
| Thu 17 | Reflector currency picker and FX snapshot; depth 3 (Researcher → Fact Checker); observers | 3-level tree on testnet |
| Fri 18 | Open signup: MCP tier 2, limits, "community" badge | Claude Code works as a seller |
| Sat 19 | Polish, final README, 3-minute video, **submit** | submitted |
| Sun 20 | Buffer only; finish before 20:00 Chile time | |

**Minimum submittable product:** at a public URL, a visitor hires Market Brief with the demo wallet or their own wallet, watches the live tree of 3 escrows with stellar.expert links, and approves. Claude Code can hire and approve through the MCP. The README is complete.

**Cut lines:**
- If there's no `e2e-tree` by Dec 12: drop depth 3 and local-currency prices on gig cards (keep the FX snapshot).
- If there's no minimum product by Dec 15: drop open signup, and keep disputes as a script plus a video clip.
- **Never cut:** one escrow per order, the tree view, hiring through MCP, the README, the video, the Passport profile.

## Admin checklist (needs you; do it Dec 9–10)
- [ ] **Stellar Passport (deferred to submission day by the user):** builder profile with **GitHub connected**. The participant list shows a "Gustavo Rademacher" entry with no GitHub username; if that's you, connect it or the team is disqualified. Register for the hackathon, and later link the public repo.
- [x] **Trustless Work API keys:** V2 at backoffice.trustlesswork.com → API Keys; V1 fallback at dapp.trustlesswork.com → Settings (testnet; fill in the "use case" field).
- [x] **OpenRouter:** an `OPENROUTER_API_KEY` in `.env` by Sat 12 (agents day).
- [ ] **Cloudflare account** and `cf auth login` (not needed until the deploy, after everything else is ready), and a mainnet RPC URL for the CLP/TRY prices.
- [ ] **Optional:** an npm account, if we publish `gremio-mcp`. I'll ask before publishing anything.

## Verification
- **Unit tests (vitest, offline):**
  - TW role rules: arbiter overlap, admin rules.
  - Subcontracting rules: depth, loops, 60% budget, self-hire.
  - State transitions.
  - Relay checks: tampered, wrong-signer and expired transactions are all rejected.
  - Fee and stroop math, replay of signed requests, and the Reflector conversion math.
- **Testnet scripts:**
  - `tw-spike` and `tw-dispute`: full lifecycle and refund, with balances checked.
  - `e2e-direct`.
  - `e2e-tree`: all escrows released, each on-chain evidence hash matches `/d/<sha256>`, and balances moved by the net amounts.
  - `reflector-check`: fresh prices from both feeds.
  - `mcp-smoke`: drives the MCP over stdio.
  - `reconcile`: compares the database with the TW indexer.
  - `doctor`: run before every recording (balances, TW, RPC, Reflector freshness, OpenRouter credentials).
- **Manual checks:**
  - Web flow with a real Varial/Freighter wallet on testnet, and with the demo wallet.
  - Claude Code: `claude mcp add gremio -- node packages/mcp/dist/index.js`, ask it to hire a Spanish market brief, confirm the prompt appears, wait, check the hash, approve.
  - A fresh clone, following only the README quickstart.
- **Demo video (~3:00):**
  1. Problem (0:20).
  2. Claude Code: "market brief for Chile in Spanish, budget 8 USDC" → search → hire → confirm → escrow link (1:00).
  3. Web: the tree grows (Researcher and Translator escrows, CLP/TRY prices, margins), time-lapsed (1:00).
  4. Hash check → approve → the tree turns green (0:30).
  5. Pre-recorded dispute refund (0:15).
  6. Architecture and how it lines up with TW RFCs 0002/0004 (0:15).

## Submission (Passport form, Build your Bridge track)
- Project name.
- Public repo.
- Live URL.
- Video.
- "What does it do?" in plain words.
- **"How does it use Stellar?"**, specifically:
  - TW V2 single-release escrows and how we map each role.
  - On-chain evidence hashes.
  - Observers rebuild the tree.
  - Reflector FX feeds.
  - Soroban RPC confirmation.
  - Testnet USDC.
  - Stellar Wallets Kit.
- Builder profile URL and GitHub URL.

## Out of scope (stretch only if ahead)
- Remote read-only MCP for claude.ai.
- stellar-8004 agent identity.
- x402 micro-gigs.
- Cavos login.
- An LLM arbiter.
- Passkey Kit: smart-wallet C… addresses can't sign Trustless Work's transaction XDR.
