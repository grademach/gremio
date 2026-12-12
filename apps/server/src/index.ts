import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { serve } from "@hono/node-server";
import { balances, TwClient, waitForTx } from "@gremio/core";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db/client.js";
import type { Deps } from "./deps.js";
import { seed } from "./seed.js";
import { Deployer } from "./services/deployer.js";
import { startJobs } from "./services/jobs.js";
import { KeyedMutex } from "./services/locks.js";

const cfg = loadConfig();
mkdirSync(dirname(cfg.dbPath), { recursive: true });
const db = openDb(cfg.dbPath);
seed(db, cfg.house, Date.now());

const deps: Deps = {
  db,
  tw: new TwClient(cfg.twApiKey),
  chain: { balances, waitForTx },
  keys: cfg.keys,
  now: Date.now,
};
const mutex = new KeyedMutex();
const deployer = new Deployer(deps, mutex);
deployer.resume();
startJobs(deps);

serve({ fetch: createApp(deps, { deployer, mutex }).fetch, port: cfg.port }, (info) => {
  console.log(`gremio server listening on http://localhost:${info.port} (testnet, db ${cfg.dbPath})`);
});
