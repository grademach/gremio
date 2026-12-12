import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { deliverables } from "../db/schema.js";
import type { Deps } from "../deps.js";
import type { AppEnv } from "../http.js";

/** Content-addressed deliverables. Plain text + nosniff: the browser never renders them as HTML. */
export function deliverableRoutes(deps: Deps) {
  return new Hono<AppEnv>().get("/:sha", (c) => {
    const sha = c.req.param("sha");
    const d = /^[0-9a-f]{64}$/.test(sha) ? deps.db.select().from(deliverables).where(eq(deliverables.sha256, sha)).get() : undefined;
    if (!d) return c.text("not found", 404);
    return c.body(d.content, 200, {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=31536000, immutable",
    });
  });
}
