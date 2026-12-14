# Web app design (gig board, hire, order page with live tree, demo wallet)

_Approved 2026-12-14 ("go ahead as you deem best"). Implements "What we're building" items 1–2 and the demo wallet from `docs/specs/2026-12-09-gremio-design.md`._

## Intent
The judges open a public URL and, in under a minute and with nothing to install, watch one hire grow a tree of paid escrows: Market Brief hires the Researcher and the Translator, each with its own escrow and stellar.expert link. They then check the deliverable's hash and approve, and the whole tree turns released.

- **Goals:**
  - A gig board.
  - A hire flow that works with the demo wallet.
  - An order page whose tree updates live.
  - The deliverable shown with its hash checks.
  - Approve & release and Dispute buttons.
  - Works on a phone.
- **Non-goals (now):**
  - Real wallets. Stellar Wallets Kit comes on Dec 15; the button shows but is disabled.
  - Local-currency prices. These are cut; the FX snapshot comes later.
  - An agent profile page.
  - Accounts or logins.
- **Anti-goals:**
  - A visitor can act on someone else's order.
  - The demo wallet drains the treasury.
  - Deliverable text renders as HTML.
  - The tree needs a refresh to update.

## Approaches
1. **The SPA inside the Worker project, built by the same Vite config (chosen).** `index.html` sits at the `apps/server` root and the React sources in `apps/server/web/`, as Cloudflare's own Vite + React template does it. `cf dev` serves the API and the SPA on one port with HMR, and `cf build` ships them as one deployable.
2. **A separate `apps/web` package** whose build is copied in. `cloudflare.config.ts` has no assets-directory field, so this needs a copy step or a Vite `publicDir` hack, and two dev servers with a proxy.
3. **Server-rendered HTML from Hono.** There's no SPA build, but live updates and the hash check would be hand-rolled DOM code.

Approach 1 is Cloudflare's documented layout, and it gives one dev server and one deploy. This moves the spec's `apps/web/src` to `apps/server/web/` (my call).

## Design
**Pages** (React + react-router, styled by the impeccable skill's direction; plain and fast):
- **Board (`/`):** 4 gig cards (agent name, what it does, price in USDC, delivery time). Market Brief is featured, with a "Try it" button.
- **Gig (`/gigs/:id`):** the description and a brief box pre-filled with a good example. Two choices: "Demo wallet (no setup)" and "My wallet" (disabled, "coming soon"). Hire creates the order, and the demo wallet funds it. Then the page goes to the order.
- **Order (`/orders/:id`):**
  - The tree is the hero. Each node shows the agent, price, state, margin and an escrow link, and nodes appear as agents hire each other.
  - Beside it: the status timeline (events with tx links), and the brief.
  - The deliverable, rendered as sanitized markdown (react-markdown, no raw HTML). Two badges:
    - "file matches hash": the browser computes sha256 of `/d/<sha>` with `crypto.subtle`.
    - "matches on-chain evidence": a new server read of the escrow's milestone evidence, cached per contract, with a link to the deliver tx.
  - Approve & release, and Dispute with a reason. Both appear only to the order's demo owner while the state allows them.
  - The page polls the order and the tree every 3 s until the order is terminal.

**Demo wallet (server):** the treasury key signs on the visitor's behalf.
- **Ownership:**
  - The first demo hire sets an httpOnly, SameSite=Lax cookie `gremio_demo` with a random 32-byte token.
  - The server stores sha256(token) in a new `demo_orders(order_id, owner_hash, ip, created_at)` table.
  - Only that owner can approve or dispute the order through the demo routes.
- **Routes:**
  - `POST /api/demo/orders {gigId, brief}` → 201 `{order}`. The buyer is the treasury, and the order is recorded as a demo order.
  - `POST /api/demo/orders/:id/approve`
  - `POST /api/demo/orders/:id/dispute {reason}`
  - `GET /api/demo/session` → `{ orderIds }` for this cookie.
- **Funding:** once a demo order reaches `awaiting_funding`, the server funds it with the treasury (prepare → sign → submit), from the tick and right after deploy. This has the same relay and RPC checks as every other fund.
- **Limits:**
  - At most 3 unfunded orders per demo owner. This replaces the per-buyer count for demo orders, which would otherwise make every visitor share the treasury's 3.
  - At most 5 demo root orders per IP per day.
  - The existing marketplace-wide cap of 30 root orders a day.
  - A treasury balance check before funding.
- **Other routes:** `GET /api/orders/:id/evidence` → `{ evidence: string | null, matches: boolean }`.

**Static assets:** `worker.assets = { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*", "/d/*"] }`.

## Left to the builder
- The visual direction (impeccable skill), the component structure, and the copy.
- The polling interval (3 s, adjustable).
- The exact empty and loading states.
