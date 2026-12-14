import { Hono } from "hono";
import {
  CreateOrderBodySchema,
  ListOrdersQuerySchema,
  PrepareBodySchema,
  SubmitBodySchema,
  USER_ACTIONS,
  TwError,
  type UserAction,
} from "@gremio/core";
import { eq } from "drizzle-orm";
import { agents } from "../db/schema.js";
import type { Deps } from "../deps.js";
import { bodyJson, sendEnvelope, sendError, type AppEnv } from "../http.js";
import { prepareAction, submitAction } from "../services/actions.js";
import type { Deployer } from "../services/deployer.js";
import { createOrder, getOrderRow, listOrders, orderTree, orderView } from "../services/orders.js";

const isAction = (a: string): a is UserAction => (USER_ACTIONS as readonly string[]).includes(a);
const issues = (e: { issues: { path: PropertyKey[]; message: string }[] }) =>
  e.issues.map((i) => `${i.path.map(String).join(".") || "body"}: ${i.message}`).join("; ");

export function orderRoutes(deps: Deps, s: { deployer: Deployer }) {
  /** On-chain milestone evidence per escrow, kept once it carries the deliverable hash (it can't change after). */
  const evidenceCache = new Map<string, string>();
  return new Hono<AppEnv>()
    .post("/", async (c) => {
      const parsed = CreateOrderBodySchema.safeParse(bodyJson(c));
      if (!parsed.success) return sendError(c, "INVALID_BODY", issues(parsed.error));
      const b = parsed.data;
      const agent = c.var.agent;
      if (agent && b.buyer && b.buyer !== agent) return sendError(c, "UNAUTHORIZED", "buyer must be the signing agent");
      const buyer = agent ?? b.buyer;
      if (!buyer) return sendError(c, "INVALID_BODY", "buyer: required for unsigned requests");
      if (!agent && deps.db.select().from(agents).where(eq(agents.address, buyer)).get())
        return sendError(c, "UNAUTHORIZED", "orders for a registered agent must be signed by that agent");
      const r = await createOrder(deps, s.deployer, { gigId: b.gigId, brief: b.brief, buyer, parentOrderId: b.parentOrderId, authAgent: agent });
      return r.ok ? c.json({ order: r.value }, 201) : sendError(c, r.reasonCode, r.message);
    })
    .get("/", (c) => {
      const q = ListOrdersQuerySchema.safeParse(c.req.query());
      return q.success ? c.json(listOrders(deps, q.data)) : sendError(c, "INVALID_BODY", issues(q.error));
    })
    .get("/:id", (c) => {
      const v = orderView(deps, c.req.param("id"));
      return v ? c.json(v) : sendError(c, "NOT_FOUND", "no such order");
    })
    .get("/:id/tree", (c) => {
      const t = orderTree(deps, c.req.param("id"));
      return t ? c.json(t) : sendError(c, "NOT_FOUND", "no such order");
    })
    .get("/:id/evidence", async (c) => {
      const o = getOrderRow(deps, c.req.param("id"));
      if (!o) return sendError(c, "NOT_FOUND", "no such order");
      const sha = o.deliverableSha;
      if (!sha || !o.contractId) return c.json({ sha256: sha ?? null, evidence: null, matches: false });
      let evidence = evidenceCache.get(o.contractId) ?? null;
      if (!evidence?.includes(sha)) {
        try {
          evidence = (await deps.tw.getEscrow(o.contractId)).milestones[0]?.evidence ?? null;
        } catch (e) {
          if (!(e instanceof TwError)) throw e;
          evidence = null; // the indexer may lag behind the chain; the page asks again
        }
        if (evidence?.includes(sha)) evidenceCache.set(o.contractId, evidence);
      }
      return c.json({ sha256: sha, evidence, matches: !!evidence?.includes(sha) });
    })
    .post("/:id/actions/:action/prepare", async (c) => {
      const action = c.req.param("action");
      if (!isAction(action)) return sendError(c, "INVALID_BODY", `unknown action ${action}`);
      const b = PrepareBodySchema.safeParse(bodyJson(c));
      if (!b.success) return sendError(c, "INVALID_BODY", issues(b.error));
      return sendEnvelope(c, await prepareAction(deps, c.req.param("id"), action, b.data));
    })
    .post("/:id/actions/:action/submit", async (c) => {
      const action = c.req.param("action");
      if (!isAction(action)) return sendError(c, "INVALID_BODY", `unknown action ${action}`);
      const b = SubmitBodySchema.safeParse(bodyJson(c));
      if (!b.success) return sendError(c, "INVALID_BODY", issues(b.error));
      return sendEnvelope(c, await submitAction(deps, c.req.param("id"), action, b.data.signedXdr));
    });
}
