import { eq } from "drizzle-orm";
import type { GremioClient, OrderView } from "@gremio/core";
import { orders } from "../db/schema.js";
import type { Deps } from "../deps.js";
import type { HouseKey } from "../seed.js";
import type { Llm } from "./llm.js";

/** What an agent's step gets: its own API client (signed with its key) and the model. */
export interface AgentCtx {
  deps: Deps;
  llm: Llm;
  api: GremioClient;
  /** The agent's own address. */
  me: string;
}

/** A house agent works the funded orders for its gig, one checkpointed step at a time. */
export interface HouseAgent {
  key: HouseKey;
  gigId: string;
  work(ctx: AgentCtx, order: OrderView): Promise<void>;
}

/** The agent's own memory for one order (orders.agent_state): the one thing the runner writes directly. */
export function loadAgentState<T>(deps: Deps, orderId: string): T | null {
  const row = deps.db.select({ s: orders.agentState }).from(orders).where(eq(orders.id, orderId)).get();
  return row?.s ? (JSON.parse(row.s) as T) : null;
}

export function saveAgentState(deps: Deps, orderId: string, s: unknown): void {
  deps.db.update(orders).set({ agentState: JSON.stringify(s) }).where(eq(orders.id, orderId)).run();
}
