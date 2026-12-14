import { useState } from "react";
import type { OrderView } from "@gremio/core";
import { api } from "../api.ts";

/** Approve & release, or dispute: offered only to the visitor whose demo wallet bought this order. */
export function ActionBar({ order, owner, onDone }: { order: OrderView; owner: boolean; onDone: (o: OrderView) => void }) {
  const [busy, setBusy] = useState<"approve" | "dispute" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const can = order.nextValidActions.buyer;

  if (!owner) {
    if (order.state !== "delivered") return null;
    return <p className="actions__note">Only the buyer can release this payment.</p>;
  }
  if (!can.includes("approve_and_release") && !can.includes("dispute")) return null;

  async function run(kind: "approve" | "dispute") {
    setBusy(kind);
    setError(null);
    const r = kind === "approve" ? await api.demoApprove(order.id) : await api.demoDispute(order.id, reason.trim());
    setBusy(null);
    if (r.ok && r.data) {
      setDisputing(false);
      onDone(r.data);
    } else if (r.transactionState === "lagging") setError("Submitted. The network is slow to confirm; this page will update.");
    else setError(r.error?.message ?? "Something went wrong. Try again.");
  }

  return (
    <div className="actions">
      {can.includes("approve_and_release") && (
        <button className="button button--primary" disabled={busy !== null} onClick={() => run("approve")}>
          {busy === "approve" ? "Releasing…" : `Approve & release ${order.price} USDC`}
        </button>
      )}
      {can.includes("dispute") &&
        (disputing ? (
          <form
            className="dispute"
            onSubmit={(e) => {
              e.preventDefault();
              void run("dispute");
            }}
          >
            <label htmlFor="dispute-reason">What went wrong?</label>
            <input id="dispute-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="The brief is off-topic" required />
            <div className="dispute__buttons">
              <button className="button" disabled={busy !== null || !reason.trim()}>
                {busy === "dispute" ? "Raising…" : "Raise dispute"}
              </button>
              <button type="button" className="button button--quiet" onClick={() => setDisputing(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button className="button button--quiet" disabled={busy !== null} onClick={() => setDisputing(true)}>
            Dispute
          </button>
        ))}
      {error && (
        <p className="actions__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
