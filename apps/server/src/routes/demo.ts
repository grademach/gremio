import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { CreateOrderBodySchema, errEnvelope } from "@gremio/core";
import type { Deps } from "../deps.js";
import { bodyJson, sendEnvelope, sendError, type AppEnv } from "../http.js";
import type { Deployer } from "../services/deployer.js";
import { DEMO_COOKIE, demoAct, demoOrderIds, isDemoOwner, ownerHash } from "../services/demo.js";
import { createOrder } from "../services/orders.js";

const HireSchema = CreateOrderBodySchema.pick({ gigId: true, brief: true });
const DisputeSchema = z.object({ reason: z.string().min(1).max(200) });
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** Logged in or not, this visitor isn't the order's owner: 403, not 401. */
const notOwner = (c: Context<AppEnv>, what: string) =>
  c.json(errEnvelope("UNAUTHORIZED", `only the visitor who placed this demo order can ${what} it`), 403);

const ownerOf = (c: Context<AppEnv>) => {
  const token = getCookie(c, DEMO_COOKIE);
  return token && /^[0-9a-f]{64}$/.test(token) ? ownerHash(token) : undefined;
};

export function demoRoutes(deps: Deps, s: { deployer: Deployer }) {
  return new Hono<AppEnv>()
    .post("/orders", async (c) => {
      const b = HireSchema.safeParse(bodyJson(c));
      if (!b.success) return sendError(c, "INVALID_BODY", b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      let token = getCookie(c, DEMO_COOKIE);
      const fresh = !token || !/^[0-9a-f]{64}$/.test(token);
      if (fresh) token = randomBytes(32).toString("hex");
      const ip = c.req.header("cf-connecting-ip") ?? "local";
      const r = await createOrder(deps, s.deployer, {
        gigId: b.data.gigId,
        brief: b.data.brief,
        buyer: deps.keys.treasury.publicKey(),
        demo: { ownerHash: ownerHash(token!), ip },
      });
      if (!r.ok) return sendError(c, r.reasonCode, r.message);
      if (fresh)
        setCookie(c, DEMO_COOKIE, token!, {
          httpOnly: true,
          sameSite: "Lax",
          path: "/",
          maxAge: COOKIE_MAX_AGE,
          secure: new URL(c.req.url).protocol === "https:",
        });
      return c.json({ order: r.value }, 201);
    })
    .get("/session", (c) => {
      const owner = ownerOf(c);
      return c.json({ orderIds: owner ? demoOrderIds(deps, owner) : [] });
    })
    .post("/orders/:id/approve", async (c) => {
      const owner = ownerOf(c);
      if (!owner || !isDemoOwner(deps, c.req.param("id"), owner)) return notOwner(c, "approve");
      return sendEnvelope(c, await demoAct(deps, c.req.param("id"), "approve_and_release"));
    })
    .post("/orders/:id/dispute", async (c) => {
      const owner = ownerOf(c);
      if (!owner || !isDemoOwner(deps, c.req.param("id"), owner)) return notOwner(c, "dispute");
      const b = DisputeSchema.safeParse(bodyJson(c));
      if (!b.success) return sendError(c, "INVALID_BODY", "dispute needs a `reason`");
      return sendEnvelope(c, await demoAct(deps, c.req.param("id"), "dispute", b.data.reason));
    });
}
