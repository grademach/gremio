import { useState } from "react";
import type { OrderView } from "@gremio/core";
import { api, type ActionResult } from "../api.ts";
import { walletAct } from "../lib/walletAct.ts";
import { apiMessage } from "../lib/errors.ts";
import { useWallet, walletMessage } from "../lib/wallet.tsx";

/** Who is looking: the browser that placed a demo order, the wallet that bought it, or anyone else. */
export type Owner = "demo" | "wallet" | null;
type Kind = "fund" | "approve" | "dispute";

/**
 * The buyer's buttons. A demo order is funded by the treasury on its own, so its buyer only approves or
 * disputes; a wallet buyer also funds, and signs each step in their wallet.
 */
export function ActionBar({ order, owner, onDone }: { order: OrderView; owner: Owner; onDone: (o: OrderView) => void }) {
  const wallet = useWallet();
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const can = order.nextValidActions.buyer;

  if (!owner) {
    if (order.state !== "delivered") return null;
    return <p className="actions__note">Solo quien compró puede liberar este pago.</p>;
  }
  const canFund = owner === "wallet" && can.includes("fund");
  if (!canFund && !can.includes("approve_and_release") && !can.includes("dispute")) return null;

  async function viaWallet(kind: Kind): Promise<ActionResult> {
    const action = kind === "fund" ? "fund" : kind === "approve" ? "approve_and_release" : "dispute";
    const ports = { prepare: api.prepare, submit: api.submit, sign: wallet.sign };
    return walletAct(ports, order.id, action, wallet.address!, kind === "dispute" ? reason.trim() : undefined);
  }

  async function run(kind: Kind) {
    setBusy(kind);
    setError(null);
    let r: ActionResult;
    try {
      if (owner === "wallet") r = await viaWallet(kind);
      else r = kind === "approve" ? await api.demoApprove(order.id) : await api.demoDispute(order.id, reason.trim());
    } catch (e) {
      setBusy(null);
      setError(walletMessage(e));
      return;
    }
    setBusy(null);
    if (r.ok && r.data) {
      setDisputing(false);
      onDone(r.data);
    } else if (r.ok || r.transactionState === "lagging" || r.error?.reasonCode === "TX_IN_FLIGHT")
      setError("Enviado. La red tarda en confirmar; esta página se actualizará sola.");
    else setError(apiMessage(r.error?.reasonCode, r.error?.message));
  }

  const signNote = owner === "wallet" && busy !== null && <p className="actions__note">Confirma en tu wallet.</p>;
  return (
    <div className="actions">
      {canFund && (
        <button className="pill pill--ink pill--wide" disabled={busy !== null} onClick={() => run("fund")}>
          {busy === "fund" ? "Financiando…" : `Financiar el escrow: ${order.price} USDC`}
        </button>
      )}
      {can.includes("approve_and_release") && (
        <button className="pill pill--ink pill--wide" disabled={busy !== null} onClick={() => run("approve")}>
          {busy === "approve" ? "Liberando…" : `Aprobar y liberar ${order.price} USDC`}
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
            <label htmlFor="dispute-reason" className="field-label">
              ¿Qué salió mal?
            </label>
            <input id="dispute-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="El brief no trata lo que pedí" required />
            <div className="dispute__buttons">
              <button className="pill pill--line" disabled={busy !== null || !reason.trim()}>
                {busy === "dispute" ? "Abriendo la disputa…" : "Abrir disputa"}
              </button>
              <button type="button" className="pill pill--quiet" onClick={() => setDisputing(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button className="pill pill--quiet" disabled={busy !== null} onClick={() => setDisputing(true)}>
            Disputar
          </button>
        ))}
      {signNote}
      {error && (
        <p className="actions__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
