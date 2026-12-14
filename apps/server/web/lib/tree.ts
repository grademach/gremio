import type { TreeNode } from "@gremio/core";

/** A node on the descendant chart, numbered the way genealogists number lines: 1, 1.1, 1.2, 1.1.1. */
export type TreeItem = TreeNode & { number: string; children: TreeItem[] };

export function nest(nodes: readonly TreeNode[]): TreeItem[] {
  const ids = new Set(nodes.map((n) => n.id));
  const build = (n: TreeNode, number: string): TreeItem => ({
    ...n,
    number,
    children: nodes.filter((c) => c.parentId === n.id).map((c, i) => build(c, `${number}.${i + 1}`)),
  });
  return nodes.filter((n) => !n.parentId || !ids.has(n.parentId)).map((n, i) => build(n, String(i + 1)));
}

/** Ids from the root down to `id`, inclusive; empty if `id` is not in the tree. */
export function lineage(nodes: readonly TreeNode[], id: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  for (let n = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) out.unshift(n.id);
  return out;
}

/** Every node, depth first, in chart order. */
export function flatten(items: readonly TreeItem[]): TreeItem[] {
  return items.flatMap((i) => [i, ...flatten(i.children)]);
}
