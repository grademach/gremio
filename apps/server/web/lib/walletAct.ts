import type { UserAction } from "@gremio/core";
import type { ActionResult, Envelope } from "../api.ts";

export interface ActPorts {
  prepare(id: string, action: UserAction, body: { signer: string; reason?: string }): Promise<Envelope<{ unsignedXdr: string }>>;
  submit(id: string, action: UserAction, signedXdr: string): Promise<ActionResult>;
  sign(unsignedXdr: string): Promise<string>;
}

/** Reasons that mean the prepared tx went stale and a fresh one will do. */
const STALE = new Set(["BAD_SEQ", "TX_EXPIRED"]);

/**
 * One order action from the visitor's wallet: the server prepares the exact tx, the wallet signs it,
 * the server checks and relays it. A stale tx (sequence moved, or it expired while the wallet was open)
 * is prepared once more. A wallet refusal is thrown to the caller untouched.
 */
export async function walletAct(p: ActPorts, orderId: string, action: UserAction, signer: string, reason?: string): Promise<ActionResult> {
  for (let attempt = 0; ; attempt++) {
    const prep = await p.prepare(orderId, action, reason === undefined ? { signer } : { signer, reason });
    if (!prep.ok || !prep.data) return { ok: false, transactionState: prep.transactionState, data: null, error: prep.error };
    const signed = await p.sign(prep.data.unsignedXdr);
    const r = await p.submit(orderId, action, signed);
    if (r.ok || attempt > 0 || !STALE.has(r.error?.reasonCode ?? "")) return r;
  }
}
