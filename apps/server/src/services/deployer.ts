import { eq } from "drizzle-orm";
import {
  bpsToPercent,
  buildRoles,
  LIMITS,
  parseTx,
  PLATFORM_FEE_BPS,
  signXdr,
  systemTransition,
  toApiNumber,
  txHashHex,
  USDC_SAC,
  type OrderState,
} from "@gremio/core";
import { gigs, orders, type OrderRow } from "../db/schema.js";
import type { Deps } from "../deps.js";
import type { KeyedMutex } from "./locks.js";
import { addEvent, chainOf, getOrderRow } from "./orders.js";

export const DEPLOY_CONFIRM_TIMEOUT_MS = 60_000;

/**
 * FIFO deploy queue. The platform key signs and pays for every escrow deploy, one at a time
 * under the platform address's lock, so its sequence number never collides.
 */
export class Deployer {
  private readonly queue: string[] = [];
  private running = false;
  private waiters: (() => void)[] = [];

  constructor(
    private readonly deps: Deps,
    private readonly mutex: KeyedMutex,
  ) {}

  enqueue(orderId: string): void {
    if (!this.queue.includes(orderId)) this.queue.push(orderId);
    void this.pump();
  }

  /** After a restart: pick up every order still deploying. */
  resume(): void {
    for (const o of this.deps.db.select().from(orders).where(eq(orders.state, "deploying")).all()) this.enqueue(o.id);
  }

  idle(): Promise<void> {
    if (!this.running && this.queue.length === 0) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const id = this.queue.shift()!;
        await this.mutex.run(this.deps.keys.platform.publicKey(), () => this.deploy(id));
      }
    } finally {
      this.running = false;
      const w = this.waiters;
      this.waiters = [];
      for (const r of w) r();
    }
  }

  private async deploy(id: string): Promise<void> {
    const o = getOrderRow(this.deps, id);
    if (!o || o.state !== "deploying") return;
    try {
      if (o.deployTxHash) {
        // A deploy was sent before a restart: RPC decides what happened, never a second deploy.
        const out = await this.deps.chain.waitForTx(o.deployTxHash, DEPLOY_CONFIRM_TIMEOUT_MS);
        if (out.status === "SUCCESS" && o.contractId) return this.finish(o, o.contractId, o.deployTxHash);
        return this.fail(o, `deploy tx ${o.deployTxHash} ${out.status === "SUCCESS" ? "has no contract id" : out.status}`);
      }
      await this.build(o);
    } catch (e) {
      this.fail(o, (e as Error).message);
    }
  }

  private async build(o: OrderRow): Promise<void> {
    const { deps } = this;
    const platform = deps.keys.platform;
    const gig = deps.db.select().from(gigs).where(eq(gigs.id, o.gigId)).get();
    if (!gig) throw new Error(`gig ${o.gigId} vanished`);
    const ancestors = chainOf(deps, o)
      .slice(0, -1)
      .reverse()
      .slice(0, 2)
      .map((a) => a.buyer);
    const roles = buildRoles({
      buyer: o.buyer,
      seller: o.seller,
      platform: platform.publicKey(),
      admin: deps.keys.admin,
      arbiter: deps.keys.arbiter,
      ancestors,
    });
    const u = await deps.tw.deploy({
      signer: platform.publicKey(),
      engagementId: `${o.rootId}:${o.id}`,
      title: gig.title,
      description: JSON.stringify({ briefSha256: o.briefSha256, parent: o.parentId, fx: null }),
      roles,
      amount: toApiNumber(BigInt(o.price)),
      platformFee: bpsToPercent(PLATFORM_FEE_BPS),
      milestones: [{ description: `Deliver: ${gig.title}`, status: "pending", approvalsTarget: 1 }],
      trustline: { contractId: USDC_SAC },
    });
    if (parseTx(u.unsignedXdr).source !== platform.publicKey()) throw new Error("TW built the deploy for another source");
    const hash = txHashHex(u.unsignedXdr);
    // Record before sending, so a restart checks RPC instead of deploying twice.
    deps.db
      .update(orders)
      .set({ deployTxHash: hash, contractId: u.contractId ?? null, updatedAt: deps.now() })
      .where(eq(orders.id, o.id))
      .run();
    let sentContract: string | undefined;
    try {
      sentContract = (await deps.tw.send(signXdr(u.unsignedXdr, platform))).contractId;
    } catch (e) {
      console.warn(`[deployer] send failed for ${o.id}, checking RPC: ${(e as Error).message}`);
    }
    const out = await deps.chain.waitForTx(hash, DEPLOY_CONFIRM_TIMEOUT_MS);
    if (out.status !== "SUCCESS") return this.fail(o, `deploy tx ${out.status}`, hash);
    const contractId = sentContract ?? u.contractId;
    if (!contractId) return this.fail(o, "deploy succeeded but no contract id was returned", hash);
    this.finish(o, contractId, hash);
  }

  private finish(o: OrderRow, contractId: string, hash: string): void {
    const now = this.deps.now();
    this.deps.db
      .update(orders)
      .set({
        state: systemTransition(o.state as OrderState, "deployed"),
        contractId,
        expiresAt: now + LIMITS.unfundedExpiryMs,
        updatedAt: now,
      })
      .where(eq(orders.id, o.id))
      .run();
    addEvent(this.deps, o.id, "deployed", hash);
  }

  private fail(o: OrderRow, error: string, hash: string | null = null): void {
    this.deps.db
      .update(orders)
      .set({ state: systemTransition(o.state as OrderState, "deploy_failed"), updatedAt: this.deps.now() })
      .where(eq(orders.id, o.id))
      .run();
    addEvent(this.deps, o.id, "deploy_failed", hash, { error });
    console.warn(`[deployer] ${o.id} failed: ${error}`);
  }
}
