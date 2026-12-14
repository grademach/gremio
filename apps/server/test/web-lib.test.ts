import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OrderView, TreeNode } from "@gremio/core";
import { Markdown } from "../web/components/Markdown.tsx";
import { sha256Hex } from "../web/lib/hash.ts";
import { shouldPoll } from "../web/lib/poll.ts";
import { lineage, nest } from "../web/lib/tree.ts";

const node = (id: string, parentId: string | null, state: TreeNode["state"] = "funded"): TreeNode => ({
  id,
  parentId,
  depth: parentId ? 2 : 1,
  gigTitle: id,
  buyer: "GB",
  seller: "GS",
  sellerName: id,
  price: "1",
  margin: "0.977",
  state,
  contractId: null,
  explorerUrl: null,
});

describe("tree", () => {
  it("nest builds a tree from flat nodes and numbers it like a descendant chart", () => {
    const t = nest([node("root", null), node("a", "root"), node("b", "root"), node("a1", "a")]);
    expect(t).toHaveLength(1);
    expect(t[0]!.number).toBe("1");
    expect(t[0]!.children.map((c) => [c.id, c.number])).toEqual([
      ["a", "1.1"],
      ["b", "1.2"],
    ]);
    expect(t[0]!.children[0]!.children[0]!.number).toBe("1.1.1");
  });

  it("an orphan whose parent is missing becomes a root", () => {
    expect(nest([node("x", "gone")]).map((n) => n.id)).toEqual(["x"]);
  });

  it("lineage lists the ids from the root down to a node", () => {
    const nodes = [node("root", null), node("a", "root"), node("a1", "a"), node("b", "root")];
    expect(lineage(nodes, "a1")).toEqual(["root", "a", "a1"]);
    expect(lineage(nodes, "nope")).toEqual([]);
  });
});

describe("hash", () => {
  it("sha256Hex matches node's sha256", async () => {
    const text = "Brief de lanzamiento — Chile ✓";
    expect(await sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
  });
});

describe("polling", () => {
  const order = (state: OrderView["state"]) => ({ state }) as OrderView;
  it("shouldPoll stops when everything is terminal", () => {
    expect(shouldPoll(order("funded"), [node("r", null, "funded")])).toBe(true);
    expect(shouldPoll(order("released"), [node("r", null, "released"), node("a", "r", "funded")])).toBe(true);
    expect(shouldPoll(order("disputed"), [node("r", null, "disputed")])).toBe(true);
    expect(shouldPoll(order("released"), [node("r", null, "released"), node("a", "r", "released"), node("b", "r", "expired")])).toBe(false);
  });
});

describe("deliverable markdown", () => {
  it("renders script tags as text and drops javascript: links", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, { text: "# Brief\n\n<script>alert(1)</script>\n\n[click](javascript:alert(1)) and [ok](https://stellar.org)" }),
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<h1>Brief</h1>");
    expect(html).toContain('href="https://stellar.org"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
