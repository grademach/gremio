import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { errEnvelope, TwError } from "@gremio/core";
import { signedRequests } from "./auth.js";
import type { Deps } from "./deps.js";
import type { AppEnv } from "./http.js";
import { deliverableRoutes } from "./routes/deliverables.js";
import { demoRoutes } from "./routes/demo.js";
import { gigRoutes } from "./routes/gigs.js";
import { orderRoutes } from "./routes/orders.js";
import { walletRoutes } from "./routes/wallet.js";
import type { Deployer } from "./services/deployer.js";

/** A 200 KB deliverable plus JSON overhead. */
export const MAX_BODY_BYTES = 256 * 1024;

export function createApp(deps: Deps, s: { deployer: Deployer }) {
  const app = new Hono<AppEnv>();
  app.use(
    "/api/*",
    bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(errEnvelope("INVALID_BODY", "request body too large"), 413) }),
  );
  app.use("/api/*", signedRequests(deps));
  app.get("/api/health", (c) => c.json({ ok: true, network: "testnet", demo: !!deps.demo }));
  app.route("/api/gigs", gigRoutes(deps));
  app.route("/api/orders", orderRoutes(deps, s));
  app.route("/api/demo", demoRoutes(deps, s));
  app.route("/api/wallet", walletRoutes(deps));
  app.route("/d", deliverableRoutes(deps));
  app.onError((err, c) => {
    if (err instanceof TwError) return c.json(errEnvelope("TW_ERROR", err.message, { retrySafe: true }), 502);
    console.error("[server]", err);
    return c.json({ ok: false, error: { message: "internal error" } }, 500);
  });
  return app;
}
