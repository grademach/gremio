import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

/** Every secret the Marketplace reads (see src/config.ts). Locally: .dev.vars, from `pnpm dev:vars`. */
const SECRETS = [
  "TW_API_KEY",
  "OPENROUTER_API_KEY",
  "GREMIO_PLATFORM_SECRET",
  "GREMIO_ADMIN_SECRET",
  "GREMIO_ARBITER_SECRET",
  "GREMIO_TREASURY_SECRET",
  "GREMIO_MARKET_BRIEF_SECRET",
  "GREMIO_RESEARCHER_SECRET",
  "GREMIO_TRANSLATOR_SECRET",
  "GREMIO_FACT_CHECKER_SECRET",
] as const;

/**
 * `cf deploy --mode demo` is a separate Worker, gremio-demo, that reads no secret: Trustless Work and
 * Stellar are simulated and the house agents replay recorded answers (src/sim.ts, src/agents/recordedLlm.ts).
 */
const DEMO_DOMAIN = "gremio-demo.grademach.com";

export default defineConfig(({ mode }) => {
  const demo = mode === "demo";
  return {
    worker: {
      name: demo ? "gremio-demo" : "gremio",
      compatibilityDate: "2026-11-27",
      compatibilityFlags: ["nodejs_compat"],
      entrypoint,
      exports: {
        Marketplace: exports.durableObject({ storage: "sqlite" }),
      },
      // The SPA (Vite's client build) is served as static assets; the Worker answers the API and deliverables.
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api/*", "/d/*"],
      },
      env: demo ? { GREMIO_DEMO: bindings.text("1") } : Object.fromEntries(SECRETS.map((name) => [name, bindings.secret()])),
      ...(demo ? { domains: [DEMO_DOMAIN] } : {}),
    },
  };
});
