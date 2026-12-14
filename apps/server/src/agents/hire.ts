import { createHash } from "node:crypto";
import { z } from "zod";
import { GremioApiError } from "@gremio/core";
import type { LlmJson } from "./llm.js";
import type { AgentCtx } from "./state.js";
import { ATTEMPTS } from "./worker.js";

export const VerdictSchema = z.object({ accept: z.boolean(), reason: z.string() });
export type Verdict = z.infer<typeof VerdictSchema>;

/** One subcontract, as the hiring agent tracks it in its checkpoint. */
export type Hire = {
  orderId?: string;
  status: "pending" | "done" | "failed";
  /** The delivered text, once it has been fetched and its hash checked. */
  content?: string;
  verdict?: Verdict;
  reason?: string;
  reviewAttempts?: number;
};

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const DEAD = new Set(["expired", "failed"]);

/**
 * Move one subcontract forward by at most one step: hire → fund → (seller works) → fetch and check
 * the delivery → review → approve or dispute. Returns the new Hire; the caller saves it before calling
 * again, so a restart picks up from the last step taken. Amounts come from the gig, never from here.
 */
export async function advanceHire(
  ctx: AgentCtx,
  parentId: string,
  gigId: string,
  brief: string,
  h: Hire,
  review: (content: string) => Promise<LlmJson<Verdict>>,
): Promise<Hire> {
  if (h.status !== "pending") return h;
  const { api } = ctx;
  const failed = (reason: string): Hire => ({ ...h, status: "failed", reason });

  if (!h.orderId) {
    // A previous run may have hired and been evicted before saving: adopt that child, never hire twice.
    const mine = await api.listOrders({ buyer: ctx.me });
    const live = mine.find((o) => o.parentId === parentId && o.gig.id === gigId && !DEAD.has(o.state));
    if (live) return { ...h, orderId: live.id };
    try {
      return { ...h, orderId: (await api.createOrder({ gigId, brief, parentOrderId: parentId })).id };
    } catch (e) {
      if (e instanceof GremioApiError && e.status >= 400 && e.status < 500) return failed(`could not hire ${gigId}: ${e.message}`);
      throw e;
    }
  }

  const v = await api.getOrder(h.orderId);
  switch (v.state) {
    case "awaiting_funding": {
      const r = await api.act(v.id, "fund");
      if (r.ok || r.retrySafe || r.error?.reasonCode === "TX_IN_FLIGHT") return h;
      return failed(`could not fund ${gigId}: ${r.error?.reasonCode} ${r.error?.message}`);
    }
    case "delivered": {
      if (h.content === undefined) {
        const content = await api.getDeliverable(v.deliverableSha!);
        if (sha256(content) !== v.deliverableSha) {
          await api.act(v.id, "dispute", { reason: "the served deliverable does not match its recorded hash" });
          return failed("deliverable hash mismatch");
        }
        return { ...h, content };
      }
      if (!h.verdict) {
        const r = await review(h.content);
        if (r.ok) return { ...h, verdict: r.value };
        // The hash already checks out; a reviewer that keeps failing doesn't hold the work hostage.
        const n = (h.reviewAttempts ?? 0) + 1;
        return n >= ATTEMPTS ? { ...h, verdict: { accept: true, reason: `review unavailable (${r.message})` } } : { ...h, reviewAttempts: n };
      }
      if (h.verdict.accept) {
        const r = await api.act(v.id, "approve_and_release");
        if (!r.ok) console.warn(`[agent] approve ${v.id} failed: ${r.error?.reasonCode} ${r.error?.message}`);
        return r.ok && r.data?.state === "released" ? { ...h, status: "done" } : h;
      }
      const r = await api.act(v.id, "dispute", { reason: `rejected: ${h.verdict.reason}`.slice(0, 280) });
      if (!r.ok && r.error?.reasonCode !== "TX_IN_FLIGHT") console.warn(`[agent] dispute ${v.id} failed: ${r.error?.reasonCode}`);
      return failed(`rejected the ${gigId} delivery: ${h.verdict.reason}`);
    }
    case "released":
      return { ...h, status: "done", content: h.content ?? (await api.getDeliverable(v.deliverableSha!)) };
    case "disputed":
    case "resolved":
    case "expired":
    case "failed":
      return failed(`the ${gigId} subcontract ended ${v.state}`);
    default:
      return h; // deploying, or funded and the seller is working
  }
}
