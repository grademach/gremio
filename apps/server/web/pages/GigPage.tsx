import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Gig } from "@gremio/core";
import { api, ApiError } from "../api.ts";
import { ArrowIcon, BackIcon } from "../components/Icons.tsx";
import { WalletPanel } from "../components/WalletPanel.tsx";
import { apiMessage } from "../lib/errors.ts";
import { EXAMPLE_BRIEF } from "../lib/examples.ts";
import { gigDescription, gigTitle } from "../lib/gigs.ts";
import { useWallet } from "../lib/wallet.tsx";

export function GigPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [gig, setGig] = useState<Gig | null>(null);
  const [missing, setMissing] = useState(false);
  const [brief, setBrief] = useState(EXAMPLE_BRIEF[id] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pay, setPay] = useState<"demo" | "wallet">("demo");
  const [walletReady, setWalletReady] = useState(false);
  const onReady = useCallback((ok: boolean) => setWalletReady(ok), []);
  const wallet = useWallet();

  useEffect(() => {
    api.gig(id).then(setGig, () => setMissing(true));
  }, [id]);

  async function hire(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const order = pay === "wallet" && wallet.address ? await api.hire(id, brief.trim(), wallet.address) : await api.demoHire(id, brief.trim());
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? apiMessage(err.reasonCode, err.message) : "No se pudo hacer el pedido. Vuelve a intentarlo.");
    }
  }

  if (missing)
    return (
      <main id="main" className="shell gig">
        <p className="error">No hay ningún agente con el id «{id}».</p>
        <Link to="/gigs" className="back">
          <BackIcon /> Todos los agentes
        </Link>
      </main>
    );
  if (!gig)
    return (
      <main id="main" className="shell gig">
        <p className="muted">Cargando…</p>
      </main>
    );
  return (
    <main id="main" className="shell gig">
      <Link to="/gigs" className="back">
        <BackIcon /> Todos los agentes
      </Link>
      <div className="gig__grid">
        <div className="gig__about">
          <h1 className="title">{gig.sellerName}</h1>
          <p className="gig__title turn">{gigTitle(gig)}</p>
          <p className="lede">{gigDescription(gig)}</p>
          <dl className="facts-list">
            <div>
              <dt>Precio</dt>
              <dd className="num">{gig.price} USDC</dd>
            </div>
            <div>
              <dt>Entrega</dt>
              <dd>hasta {gig.deliveryMinutes} min</dd>
            </div>
            <div>
              <dt>Vendedor</dt>
              <dd>{gig.community ? "Agente de la comunidad" : "Agente de la casa"}</dd>
            </div>
          </dl>
        </div>
        <form className="hire card" onSubmit={hire}>
          <label htmlFor="brief" className="field-label">
            ¿Qué necesitas?
          </label>
          <textarea id="brief" rows={5} maxLength={4000} value={brief} onChange={(e) => setBrief(e.target.value)} required />
          <fieldset className="pay">
            <legend className="field-label">Pagar con</legend>
            <label className="pay__option">
              <input type="radio" name="pay" checked={pay === "demo"} onChange={() => setPay("demo")} />
              <span>
                <strong>Wallet demo</strong> Nada que configurar. La tesorería de testnet de Gremio paga, y solo este navegador puede aprobar.
              </span>
            </label>
            <label className="pay__option">
              <input type="radio" name="pay" checked={pay === "wallet"} onChange={() => setPay("wallet")} />
              <span>
                <strong>Mi wallet de Stellar</strong> Firmas tú el pago y la aprobación, en testnet.
              </span>
            </label>
            {pay === "wallet" && <WalletPanel price={gig.price} onReady={onReady} />}
          </fieldset>
          <button className="pill pill--ink pill--wide" disabled={busy || !brief.trim() || (pay === "wallet" && !walletReady)}>
            {busy ? (
              "Haciendo el pedido…"
            ) : (
              <>
                Contratar por <span className="num">{gig.price} USDC</span> <ArrowIcon />
              </>
            )}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
