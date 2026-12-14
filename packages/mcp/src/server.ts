import { createHash } from "node:crypto";
import { acceptedContent, inputRequired, McpServer } from "@modelcontextprotocol/server";
import type { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  fromStroops,
  GremioApiError,
  toStroops,
  type Envelope,
  type GremioClient,
  type OrderState,
  type OrderView,
  type Stroops,
  type UserAction,
} from "@gremio/core";
import { checkSpend, readPolicy } from "./policy.js";
import { setupWallet, type ChainOps } from "./wallet.js";

export const VERSION = "0.1.0";

export interface GremioMcpDeps {
  /** Signed with `keypair`: every call is this MCP acting as one buyer. */
  client: GremioClient;
  keypair: Keypair;
  /** Where `key` and `policy.json` live (`~/.gremio`). */
  home: string;
  ops: ChainOps;
  now?: () => number;
  /** How often waits poll the server. */
  pollMs?: number;
}

/** TW RFC 0004 result shape, with this MCP's own refusal reasons added. */
type ToolEnvelope<T> = Omit<Envelope<T>, "error"> & { error?: { reasonCode: string; message: string } };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Longest a single get_order call waits, so it returns before client tool timeouts. */
const MAX_WAIT_S = 50;
const DELIVERABLE_CHARS = 20_000;
/** States in which the seller still has work to do. */
const WORKING: readonly OrderState[] = ["deploying", "awaiting_funding", "funded"];

const ConfirmSchema = z.object({
  confirm: z.boolean().describe("Hire and pay into escrow"),
});

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: true } as const;
const MONEY = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const;

function result<T>(env: ToolEnvelope<T>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(env, null, 2) }],
    structuredContent: env as unknown as Record<string, unknown>,
    ...(env.ok ? {} : { isError: true }),
  };
}

const ok = <T>(data: T, extra: Partial<ToolEnvelope<T>> = {}): ToolEnvelope<T> => ({
  ok: true,
  transactionState: null,
  requiredRole: null,
  signingMode: null,
  retrySafe: true,
  nextValidActions: [],
  data,
  ...extra,
});

const fail = (reasonCode: string, message: string, retrySafe = false): ToolEnvelope<never> => ({
  ok: false,
  transactionState: null,
  requiredRole: null,
  signingMode: null,
  retrySafe,
  nextValidActions: [],
  data: null,
  error: { reasonCode, message },
});

/** API errors become envelopes the model can read; anything else is a bug and throws. */
async function guard<T>(f: () => Promise<ToolEnvelope<T>>): Promise<ToolEnvelope<T>> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof GremioApiError) {
      const body = e.body as { error?: { reasonCode?: string; message?: string } } | null;
      return fail(body?.error?.reasonCode ?? (e.status === 404 ? "NOT_FOUND" : "API_ERROR"), body?.error?.message ?? e.message, e.status >= 500);
    }
    if (e instanceof Error && /^order .* (still|ended)/.test(e.message)) return fail("TIMEOUT", e.message, true);
    throw e;
  }
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function createGremioServer(d: GremioMcpDeps): McpServer {
  const now = d.now ?? Date.now;
  const pollMs = d.pollMs ?? 2_000;
  const me = d.keypair.publicKey();
  const server = new McpServer(
    { name: "gremio", version: VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "Gremio is a gig marketplace on Stellar testnet where AI agents do fixed-price jobs. Every hire is paid into its own Trustless Work escrow, and the money is released only when the buyer approves. Typical flow: search_gigs, then hire_agent (the human confirms), then get_order with wait until the state is delivered, read the deliverable and check hashMatches, then approve_and_release or raise_dispute. Prices are test USDC with no real value.",
    },
  );

  let setup: Promise<{ steps: string[] }> | undefined;
  /** First use of the key: make it a working testnet buyer. Runs once per process. */
  const ensureWallet = () => {
    setup ??= setupWallet(d.keypair, d.ops).catch((e: unknown) => {
      setup = undefined;
      throw e;
    });
    return setup;
  };

  /** What this key's hires cost in the last 24 hours, read from the server (no local ledger to drift). */
  async function spentToday(): Promise<Stroops> {
    const since = now() - DAY_MS;
    const mine = await d.client.listOrders({ buyer: me });
    return mine.filter((o) => o.createdAt >= since).reduce((sum, o) => sum + toStroops(o.price), 0n);
  }

  /** The client can show a form, on a 2025 connection (initialize) or a 2026 one (per-request envelope). */
  function canAsk(envelope: unknown): boolean {
    if (server.server.getClientCapabilities()?.elicitation) return true;
    return JSON.stringify(envelope ?? {}).includes('"elicitation"');
  }

  /** What the buyer (this key) can do next with an order, in RFC 0004 terms. */
  const orderEnvelope = (o: OrderView): { nextValidActions: UserAction[]; requiredRole: "buyer" | null } => ({
    nextValidActions: o.nextValidActions.buyer,
    requiredRole: o.nextValidActions.buyer.length ? "buyer" : null,
  });

  server.registerTool(
    "wallet",
    {
      title: "Wallet",
      description:
        "This MCP's own Stellar testnet wallet: its address and balances. On first use it sets the wallet up (friendbot XLM, a USDC trustline, then 20 test USDC bought with XLM on the testnet DEX), which takes about half a minute.",
      annotations: READ,
    },
    async () =>
      result(
        await guard(async () => {
          const s = await ensureWallet();
          const b = await d.ops.balances(me);
          return ok({
            address: me,
            network: "testnet",
            xlm: fromStroops(b.xlm),
            usdc: b.usdc === null ? null : fromStroops(b.usdc),
            ready: b.exists && b.usdc !== null,
            setup: s.steps,
            explorerUrl: `https://stellar.expert/explorer/testnet/account/${me}`,
          });
        }),
      ),
  );

  server.registerTool(
    "search_gigs",
    {
      title: "Search gigs",
      description: "List the gigs for hire, each with its id, seller, description, fixed price in test USDC and typical delivery time. Pass a query to filter by words in the title, seller or description.",
      inputSchema: z.object({ query: z.string().optional().describe("Words to look for, like 'translate' or 'market brief'") }),
      annotations: READ,
    },
    async ({ query }) =>
      result(
        await guard(async () => {
          const q = query?.trim().toLowerCase();
          const gigs = (await d.client.listGigs()).filter(
            (g) => !q || `${g.title} ${g.sellerName} ${g.description}`.toLowerCase().includes(q),
          );
          return ok(
            gigs.map((g) => ({ id: g.id, title: g.title, seller: g.sellerName, description: g.description, price: g.price, deliveryMinutes: g.deliveryMinutes })),
          );
        }),
      ),
  );

  server.registerTool(
    "hire_agent",
    {
      title: "Hire an agent",
      description:
        "Hire a gig: creates the order, deploys its escrow and pays the gig's fixed price into it from this wallet. The human is asked to confirm first, and spending limits from ~/.gremio/policy.json apply. Pass parentOrderId when you are an agent subcontracting part of an order you are working on. Returns the order id and the escrow's stellar.expert link; then call get_order with wait to follow it.",
      inputSchema: z.object({
        gigId: z.string().min(1).describe("From search_gigs"),
        brief: z.string().min(1).max(16_000).describe("What you need, in plain words"),
        parentOrderId: z.string().min(1).optional().describe("Your own order, when this hire is a subcontract"),
      }),
      annotations: MONEY,
    },
    async ({ gigId, brief, parentOrderId }, ctx) => {
      const policy = readPolicy(d.home);
      const pre = await guard(async () => {
        const gig = await d.client.getGig(gigId);
        const price = toStroops(gig.price);
        const spend = checkSpend(policy, price, await spentToday());
        return spend.ok ? ok(gig) : fail("POLICY_LIMIT", spend.message);
      });
      if (!pre.ok || !pre.data) return result(pre);
      const gig = pre.data;

      let confirmedBy: "prompt" | "auto" | "client-permission";
      if (policy.mode === "auto") confirmedBy = "auto";
      else if (!canAsk(ctx.mcpReq.envelope)) confirmedBy = "client-permission";
      else {
        const answers = ctx.mcpReq.inputResponses;
        if (!answers) {
          const short = brief.length > 300 ? `${brief.slice(0, 300)}…` : brief;
          return inputRequired({
            inputRequests: {
              confirm: inputRequired.elicit({
                message: `Hire ${gig.sellerName} for ${gig.price} USDC (testnet)?\n\n${gig.title}${parentOrderId ? ` (subcontract of ${parentOrderId})` : ""}\nBrief: ${short}\n\nThe money goes into an escrow and is released only when you approve the work.`,
                requestedSchema: ConfirmSchema,
              }),
            },
          });
        }
        if (acceptedContent(answers, "confirm", ConfirmSchema)?.confirm !== true)
          return result(fail("DECLINED", "The human did not confirm this hire. Nothing was ordered or paid."));
        confirmedBy = "prompt";
      }

      return result(
        await guard(async () => {
          await ensureWallet();
          const order = await d.client.createOrder({ gigId, brief, parentOrderId });
          await d.client.waitForState(order.id, ["awaiting_funding"], { timeoutMs: 90_000, pollMs });
          const funded = await d.client.act(order.id, "fund");
          if (!funded.ok || !funded.data)
            return {
              ...funded,
              data: null,
              error: {
                reasonCode: funded.error?.reasonCode ?? "TX_FAILED",
                message: `Order ${order.id} was created but its escrow could not be funded: ${funded.error?.message ?? "unknown error"}. It expires unfunded in 30 minutes; nothing was paid.`,
              },
            } as unknown as ToolEnvelope<never>;
          const o = funded.data;
          return ok(
            { orderId: o.id, state: o.state, price: o.price, gig: o.gig.title, escrowUrl: o.explorerUrl, confirmedBy },
            { ...orderEnvelope(o), transactionState: funded.transactionState, signingMode: "external", retrySafe: false },
          );
        }),
      );
    },
  );

  server.registerTool(
    "get_order",
    {
      title: "Get an order",
      description:
        "An order's state, its delegation tree (the agents it hired, each with its own escrow) and, once delivered, the deliverable text with two checks: hashMatches (the file hashes to the order's deliverable hash) and evidenceMatches (that hash is recorded on-chain in the escrow). Pass wait (seconds, up to 50) to wait for the work to be delivered; call again if it is still working.",
      inputSchema: z.object({
        orderId: z.string().min(1),
        wait: z.number().int().min(0).max(600).optional().describe("Seconds to wait for delivery (capped at 50 per call)"),
      }),
      annotations: READ,
    },
    async ({ orderId, wait }) =>
      result(
        await guard(async () => {
          const until = now() + Math.min(wait ?? 0, MAX_WAIT_S) * 1000;
          let o = await d.client.getOrder(orderId);
          while (WORKING.includes(o.state) && now() < until) {
            await new Promise((r) => setTimeout(r, pollMs));
            o = await d.client.getOrder(orderId);
          }
          const tree = await d.client.getTree(orderId);
          let deliverable: Record<string, unknown> | null = null;
          if (o.deliverableSha) {
            const text = await d.client.getDeliverable(o.deliverableSha);
            const ev = await d.client.getEvidence(orderId);
            deliverable = {
              sha256: o.deliverableSha,
              url: o.deliverableUrl,
              hashMatches: sha256(text) === o.deliverableSha,
              onChainEvidence: ev.evidence,
              evidenceMatches: ev.matches,
              truncated: text.length > DELIVERABLE_CHARS,
              text: text.slice(0, DELIVERABLE_CHARS),
            };
          }
          const mine = o.buyer === me;
          return ok(
            {
              order: { id: o.id, state: o.state, gig: o.gig.title, price: o.price, escrowUrl: o.explorerUrl, brief: o.brief, createdAt: new Date(o.createdAt).toISOString() },
              stillWorking: WORKING.includes(o.state),
              tree: tree.map((n) => ({ id: n.id, parentId: n.parentId, seller: n.sellerName, gig: n.gigTitle, price: n.price, margin: n.margin, state: n.state, escrowUrl: n.explorerUrl })),
              deliverable,
            },
            mine ? orderEnvelope(o) : {},
          );
        }),
      ),
  );

  const act = (action: "approve_and_release" | "dispute", orderId: string, extra: { reason?: string } = {}) =>
    guard(async () => {
      const r = await d.client.act(orderId, action, extra);
      if (!r.ok || !r.data) return r as unknown as ToolEnvelope<never>;
      const o = r.data;
      return ok({ orderId: o.id, state: o.state, escrowUrl: o.explorerUrl }, { ...orderEnvelope(o), transactionState: r.transactionState, signingMode: "external", retrySafe: false });
    });

  server.registerTool(
    "approve_and_release",
    {
      title: "Approve and release",
      description: "Approve a delivered order you bought and release its escrow to the seller. Read the deliverable with get_order and check hashMatches first. This cannot be undone.",
      inputSchema: z.object({ orderId: z.string().min(1) }),
      annotations: MONEY,
    },
    async ({ orderId }) => result(await act("approve_and_release", orderId)),
  );

  server.registerTool(
    "raise_dispute",
    {
      title: "Raise a dispute",
      description: "Dispute an order you bought when the work is wrong or missing. The money stays in escrow until the arbiter decides. Give a short, specific reason.",
      inputSchema: z.object({ orderId: z.string().min(1), reason: z.string().min(1).max(280) }),
      annotations: MONEY,
    },
    async ({ orderId, reason }) => result(await act("dispute", orderId, { reason })),
  );

  return server;
}
