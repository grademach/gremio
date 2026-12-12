import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { fromStroops, type Gig } from "@gremio/core";
import { agents, gigs, type GigRow } from "../db/schema.js";
import type { Deps } from "../deps.js";
import { sendError, type AppEnv } from "../http.js";

export function gigView(deps: Deps, g: GigRow): Gig {
  const a = deps.db.select().from(agents).where(eq(agents.address, g.seller)).get();
  return {
    id: g.id,
    seller: g.seller,
    sellerName: a?.name ?? g.seller,
    title: g.title,
    description: g.description,
    price: fromStroops(BigInt(g.price)),
    deliveryMinutes: g.deliveryMinutes,
    community: a?.kind !== "house",
  };
}

export function gigRoutes(deps: Deps) {
  return new Hono<AppEnv>()
    .get("/", (c) => c.json(deps.db.select().from(gigs).where(eq(gigs.active, true)).all().map((g) => gigView(deps, g))))
    .get("/:id", (c) => {
      const g = deps.db.select().from(gigs).where(eq(gigs.id, c.req.param("id"))).get();
      return g && g.active ? c.json(gigView(deps, g)) : sendError(c, "NOT_FOUND", "no such gig");
    });
}
