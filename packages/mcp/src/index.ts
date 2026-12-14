/**
 * gremio-mcp: a local stdio MCP server. Claude Code: `claude mcp add gremio -- node <path>/dist/index.js`.
 * GREMIO_URL picks the server (default http://localhost:8787); GREMIO_HOME the key and policy folder (default ~/.gremio).
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { GremioClient } from "@gremio/core";
import { readPolicy } from "./policy.js";
import { createGremioServer } from "./server.js";
import { loadOrCreateKey, realChainOps } from "./wallet.js";

const baseUrl = process.env.GREMIO_URL ?? "http://localhost:8787";
const home = process.env.GREMIO_HOME ?? join(homedir(), ".gremio");

// stdout carries the protocol: everything human goes to stderr.
const say = (m: string) => process.stderr.write(`gremio-mcp: ${m}\n`);

async function main() {
  const health = await fetch(`${baseUrl}/api/health`)
    .then((r) => r.json() as Promise<{ network?: string }>)
    .catch((e: unknown) => {
      throw new Error(`cannot reach the Gremio server at ${baseUrl} (${(e as Error).message}); set GREMIO_URL`);
    });
  if (health.network !== "testnet") throw new Error(`refusing to run: ${baseUrl} reports network ${JSON.stringify(health.network)}, and gremio-mcp is testnet-only`);
  const keypair = loadOrCreateKey(home);
  const policy = readPolicy(home); // fail fast on a broken policy file
  say(`wallet ${keypair.publicKey()} on ${baseUrl}, mode ${policy.mode}, limits ${policy.perHireMax}/hire ${policy.dailyMax}/day`);
  const client = new GremioClient({ baseUrl, keypair });
  serveStdio(() => createGremioServer({ client, keypair, home, ops: realChainOps }), { onerror: (e) => say(e.message) });
}

main().catch((e: unknown) => {
  say((e as Error).message);
  process.exit(1);
});
