import { DurableObject } from "cloudflare:workers";
import type { Hono } from "hono";
import { balances, buildSetupTx, friendbot, submitSignedClassic, TwClient, waitForTx } from "@gremio/core";
import { OpenRouterLlm } from "./agents/llm.js";
import { Runner } from "./agents/runner.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDurableDb } from "./db/durable.js";
import type { Deps } from "./deps.js";
import type { AppEnv } from "./http.js";
import { houseAddresses, seed } from "./seed.js";
import { Deployer } from "./services/deployer.js";
import { tick } from "./services/jobs.js";
import { KeyedMutex } from "./services/locks.js";

/** How soon the alarm runs after a service calls wake(). */
const WAKE_DELAY_MS = 1_000;

/**
 * The whole marketplace in one Durable Object: SQLite storage holds the orders, fetch() serves the
 * API, and the alarm runs the deploy queue, the jobs and the house agents (see tick). Requests and the
 * alarm share one instance, so the per-order locks in Deps.mutex still serialize them.
 */
export class Marketplace extends DurableObject<Env> {
  private deps!: Deps;
  private deployer!: Deployer;
  private app!: Hono<AppEnv>;
  /** null without OPENROUTER_API_KEY: the API works, the house agents sit idle. */
  private runner: Runner | null = null;
  /** Set by wake() while an alarm is running, so that run reschedules soon instead of in 15 s. */
  private wokeDuringTick = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const db = await openDurableDb(ctx.storage);
      const cfg = loadConfig(env as unknown as Record<string, string | undefined>);
      seed(db, houseAddresses(cfg.house), Date.now());
      this.deps = {
        db,
        tw: new TwClient(cfg.twApiKey),
        chain: { balances, waitForTx, friendbot, buildSetupTx, submitSignedClassic },
        keys: cfg.keys,
        now: Date.now,
        mutex: new KeyedMutex(),
        wake: () => this.wake(),
      };
      this.deployer = new Deployer(this.deps);
      this.app = createApp(this.deps, { deployer: this.deployer });
      if (cfg.openRouterApiKey)
        this.runner = new Runner(this.deps, {
          llm: new OpenRouterLlm(cfg.openRouterApiKey),
          keys: cfg.house,
          fetch: (u, i) => Promise.resolve(this.app.fetch(new Request(u, i))),
        });
      else console.warn("[marketplace] OPENROUTER_API_KEY is not set: house agents are off");
      // A new instance may have inherited deploys or confirmations from an evicted one.
      this.wake();
    });
  }

  override fetch(req: Request): Promise<Response> {
    return Promise.resolve(this.app.fetch(req));
  }

  override async alarm(): Promise<void> {
    this.wokeDuringTick = false;
    let { next } = await tick(this.deps, this.deployer, this.runner);
    if (this.wokeDuringTick) next = Math.min(next ?? Infinity, Date.now() + WAKE_DELAY_MS);
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  /** Work is pending: make sure the alarm runs within WAKE_DELAY_MS. */
  private wake(): void {
    this.wokeDuringTick = true;
    const soon = Date.now() + WAKE_DELAY_MS;
    void this.ctx.storage.getAlarm().then((at) => {
      if (at === null || at > soon) return this.ctx.storage.setAlarm(soon);
    });
  }
}
