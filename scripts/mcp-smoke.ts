/**
 * mcp-smoke: drives the built gremio-mcp over stdio on testnet, the way Claude Code would.
 * wallet (setup) → search → hire the Translator (confirm prompt accepted) → wait → hash checks → approve.
 *
 * Needs `pnpm mcp:build` and the server running (`pnpm server`). The MCP keeps its key in
 * MCP_SMOKE_HOME (default: a fixed folder under the OS temp dir), so re-runs reuse one funded wallet.
 */
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { log } from "./lib/env.js";

const BASE = process.env.GREMIO_URL ?? "http://localhost:8787";
const HOME = process.env.MCP_SMOKE_HOME ?? join(tmpdir(), "gremio-mcp-smoke");
const BIN = resolve(import.meta.dirname, "../packages/mcp/dist/index.js");

type Result = { ok: boolean; data: any; error?: { reasonCode: string; message: string } };

const prompts: string[] = [];
const client = new Client({ name: "mcp-smoke", version: "1" }, { capabilities: { elicitation: { form: {} } } });
client.setRequestHandler("elicitation/create", async (req) => {
  prompts.push((req.params as { message: string }).message);
  return { action: "accept", content: { confirm: true } };
});

async function call(name: string, args: Record<string, unknown> = {}): Promise<Result> {
  const r = (await client.callTool({ name, arguments: args }, { timeout: 180_000 })) as { structuredContent?: Result; content: { text: string }[] };
  const env = r.structuredContent;
  if (!env) throw new Error(`${name}: no structured result: ${r.content[0]?.text}`);
  if (!env.ok) throw new Error(`${name}: ${env.error?.reasonCode} ${env.error?.message}`);
  return env;
}

let exit = 0;
try {
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [BIN], env: { ...process.env, GREMIO_URL: BASE, GREMIO_HOME: HOME } as Record<string, string>, stderr: "inherit" }),
  );
  log.ok(`connected to gremio-mcp (key in ${HOME})`);

  log.step("wallet");
  const w = (await call("wallet")).data;
  for (const s of w.setup) log.ok(s);
  log.info(`${w.address}: ${w.usdc} USDC, ${w.xlm} XLM`);
  if (!w.ready) throw new Error("wallet is not ready");

  log.step("search_gigs");
  const gigs = (await call("search_gigs", { query: "translat" })).data;
  log.ok(gigs.map((g: { id: string; price: string }) => `${g.id} ${g.price} USDC`).join(", "));

  log.step("hire_agent");
  const hired = (await call("hire_agent", { gigId: "gig-translator", brief: "Translate into Spanish: The escrow pays the seller when you approve the work." })).data;
  if (prompts.length !== 1) throw new Error(`expected one confirmation prompt, saw ${prompts.length}`);
  log.ok(`confirmation prompt: ${prompts[0]!.split("\n")[0]}`);
  log.ok(`order ${hired.orderId} ${hired.state} (confirmed by ${hired.confirmedBy}) ${hired.escrowUrl}`);

  log.step("get_order (wait)");
  let got = (await call("get_order", { orderId: hired.orderId, wait: 50 })).data;
  for (let i = 0; got.stillWorking && i < 6; i++) {
    log.info(`still ${got.order.state}…`);
    got = (await call("get_order", { orderId: hired.orderId, wait: 50 })).data;
  }
  if (got.order.state !== "delivered") throw new Error(`order is ${got.order.state}, not delivered`);
  log.ok(`delivered: ${JSON.stringify(got.deliverable.text.slice(0, 120))}`);
  if (!got.deliverable.hashMatches) throw new Error("the served file does not match its hash");
  log.ok("the file matches its hash");
  for (let i = 0; !got.deliverable.evidenceMatches && i < 6; i++) {
    await new Promise((r) => setTimeout(r, 5_000));
    got = (await call("get_order", { orderId: hired.orderId })).data;
  }
  if (!got.deliverable.evidenceMatches) throw new Error(`on-chain evidence ${JSON.stringify(got.deliverable.onChainEvidence)} does not carry the hash`);
  log.ok("the hash is recorded on-chain");

  log.step("approve_and_release");
  const done = (await call("approve_and_release", { orderId: hired.orderId })).data;
  if (done.state !== "released") throw new Error(`order is ${done.state} after approval`);
  log.ok(`released ${done.escrowUrl}`);
  console.log("\n\x1b[1;32mmcp-smoke PASSED\x1b[0m");
} catch (e) {
  console.error(`\n\x1b[1;31mmcp-smoke FAILED: ${(e as Error).message}\x1b[0m`);
  exit = 1;
} finally {
  await client.close();
}
process.exit(exit);
