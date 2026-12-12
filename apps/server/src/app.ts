import { Hono } from "hono";
import { errEnvelope, TwError } from "@gremio/core";
import { signedRequests } from "./auth.js";
import type { Deps } from "./deps.js";
import type { AppEnv } from "./http.js";
import { deliverableRoutes } from "./routes/deliverables.js";
import { gigRoutes } from "./routes/gigs.js";
import { orderRoutes } from "./routes/orders.js";
import type { Deployer } from "./services/deployer.js";
import type { KeyedMutex } from "./services/locks.js";

export function createApp(deps: Deps, s: { deployer: Deployer; mutex: KeyedMutex }) {
  const app = new Hono<AppEnv>();
  app.use("/api/*", signedRequests(deps));
  app.get("/api/health", (c) => c.json({ ok: true, network: "testnet" }));
  app.route("/api/gigs", gigRoutes(deps));
  app.route("/api/orders", orderRoutes(deps, s));
  app.route("/d", deliverableRoutes(deps));
  app.onError((err, c) => {
    if (err instanceof TwError) return c.json(errEnvelope("TW_ERROR", err.message, { retrySafe: true }), 502);
    console.error("[server]", err);
    return c.json({ ok: false, error: { message: "internal error" } }, 500);
  });
  return app;
}
