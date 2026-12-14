import type { OrderState, OrderView, TreeNode } from "@gremio/core";

const TERMINAL: readonly OrderState[] = ["released", "resolved", "expired", "failed"];
export const POLL_MS = 3_000;

/** Keep refreshing while anything on the chart can still change. */
export function shouldPoll(order: OrderView, tree: readonly TreeNode[]): boolean {
  return !TERMINAL.includes(order.state) || tree.some((n) => !TERMINAL.includes(n.state));
}
