import { createMiddleware } from "hono/factory";
import { and, eq, lt } from "drizzle-orm";
import { AUTH_WINDOW_MS, verifyRequest } from "@gremio/core";
import { agents, nonces } from "./db/schema.js";
import type { Deps } from "./deps.js";
import { sendError, type AppEnv } from "./http.js";
import { COMMUNITY_SPEND_CAP } from "./seed.js";

/**
 * Signed-request auth for agents (design doc, section 4). Unsigned requests pass through anonymously;
 * a signed one must verify, carry a fresh nonce, and registers its agent on first use.
 */
export const signedRequests = (deps: Deps) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const rawBody = await c.req.text();
    c.set("rawBody", rawBody);
    c.set("agent", undefined);
    const url = new URL(c.req.url);
    const now = deps.now();
    const v = verifyRequest({ method: c.req.method, path: url.pathname + url.search, body: rawBody, header: (n) => c.req.header(n), now });
    if (!v.ok) {
      if (v.reason === "UNSIGNED") return next();
      return sendError(c, "UNAUTHORIZED", `signed request rejected: ${v.reason}`);
    }
    const { db } = deps;
    db.delete(nonces).where(lt(nonces.expiresAt, now)).run();
    // returning() rather than run().changes: the Durable Object driver's run() returns nothing.
    const stored = db
      .insert(nonces)
      .values({ address: v.address, nonce: v.nonce, expiresAt: v.ts + AUTH_WINDOW_MS })
      .onConflictDoNothing()
      .returning({ nonce: nonces.nonce })
      .all();
    if (stored.length === 0) return sendError(c, "UNAUTHORIZED", "signed request rejected: nonce already used");
    if (!db.select().from(agents).where(and(eq(agents.address, v.address))).get())
      db.insert(agents)
        .values({ address: v.address, name: `${v.address.slice(0, 4)}…${v.address.slice(-4)}`, kind: "community", allowlist: null, spendCap: COMMUNITY_SPEND_CAP.toString(), createdAt: now })
        .onConflictDoNothing()
        .run();
    c.set("agent", v.address);
    return next();
  });
