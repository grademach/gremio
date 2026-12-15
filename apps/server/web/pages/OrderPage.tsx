import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { OrderView, TreeNode } from "@gremio/core";
import { api, ApiError } from "../api.ts";
import { ActionBar, type Owner } from "../components/ActionBar.tsx";
import { Chart } from "../components/Chart.tsx";
import { StateMark } from "../components/StateMark.tsx";
import { Deliverable } from "../components/Deliverable.tsx";
import { BackIcon } from "../components/Icons.tsx";
import { Timeline } from "../components/Timeline.tsx";
import { gigTitle } from "../lib/gigs.ts";
import { POLL_MS, shouldPoll } from "../lib/poll.ts";
import { useWallet } from "../lib/wallet.tsx";

/** The seller's name as box 1 shows it; the gig title until the tree arrives. */
const name = (o: OrderView, tree: readonly TreeNode[]) => tree.find((n) => n.id === o.id)?.sellerName ?? gigTitle(o.gig);

/** One plain sentence for where the order stands, as the buyer would ask it. */
function status(o: OrderView, tree: readonly TreeNode[], owner: Owner): string {
  const hired = tree.filter((n) => n.parentId === o.id).length;
  switch (o.state) {
    case "deploying":
      return "Desplegando el escrow de este pedido en Stellar.";
    case "awaiting_funding":
      return owner === "wallet"
        ? "El escrow está desplegado. Fináncialo desde tu wallet y el agente empieza; un escrow sin fondos vence a los 30 minutos."
        : "El escrow está desplegado y espera el pago de quien compra.";
    case "funded":
      return hired
        ? `Pagado en el escrow. ${name(o, tree)} está trabajando y ya contrató a ${hired === 1 ? "otro agente" : `otros ${hired} agentes`}.`
        : "Pagado en el escrow. El agente está trabajando.";
    case "delivered":
      return "Entregado. Lee el trabajo y comprueba su hash; después libera el pago.";
    case "released":
      return tree.every((n) => n.state === "released") ? "Liberado. Todos los agentes de este árbol ya cobraron." : "Liberado. El pago salió del escrow.";
    case "disputed":
      return "En disputa. El dinero se queda en el escrow hasta que decida el árbitro.";
    case "resolved":
      return "El árbitro resolvió la disputa y repartió el escrow.";
    case "expired":
      return "Venció: nadie financió el escrow.";
    case "failed":
      return "No se pudo desplegar el escrow.";
  }
}

export function OrderPage() {
  const { id = "" } = useParams();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [owned, setOwned] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const wallet = useWallet();

  const load = useCallback(async () => {
    const [o, t] = await Promise.all([api.order(id), api.tree(id)]);
    setOrder(o);
    setTree(t);
    return { o, t };
  }, [id]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setOrder(null);
    setError(null);
    api.session().then((s) => live && setOwned(s.orderIds), () => {});
    const tick = async () => {
      try {
        const { o, t } = await load();
        if (!live) return;
        setError(null);
        if (shouldPoll(o, t)) timer = setTimeout(tick, POLL_MS);
      } catch (e) {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setError("No hay ningún pedido con este id.");
        else {
          setError("Se perdió la conexión con el servidor. Reintentando…");
          timer = setTimeout(tick, POLL_MS * 2);
        }
      }
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [load]);

  if (!order)
    return (
      <main id="main" className="shell order">
        <p className={error ? "error" : "muted"}>{error ?? "Cargando el pedido…"}</p>
        {error && (
          <Link to="/gigs" className="back">
            <BackIcon /> Todos los agentes
          </Link>
        )}
      </main>
    );

  const owner: Owner = owned.includes(order.id) ? "demo" : wallet.address === order.buyer ? "wallet" : null;
  return (
    <main id="main" className="shell order">
      <div className="order__top">
        <Link to="/gigs" className="back">
          <BackIcon /> Todos los agentes
        </Link>
        {order.parentId && (
          <Link to={`/orders/${order.rootId}`} className="back">
            Ver el pedido completo
          </Link>
        )}
      </div>
      <h1 className="title order__title">
        {name(order, tree)} <span className="order__price num">{order.price} USDC</span>
      </h1>
      {error && <p className="error">{error}</p>}
      <div className="order__grid">
        <section className="order__chart" aria-label="Árbol de contrataciones: cada caja es un pedido con su propio escrow">
          <Chart nodes={tree} currentId={order.id} />
          <ul className="key" aria-label="Qué significa cada marca">
            {(["awaiting_funding", "funded", "delivered", "released", "disputed"] as const).map((st) => (
              <li key={st}>
                <StateMark state={st} />
              </li>
            ))}
          </ul>
        </section>
        <aside className="order__side">
          <div className="card order__now">
            <p className="order__status" aria-live="polite">
              {status(order, tree, owner)}
            </p>
            <ActionBar
              order={order}
              owner={owner}
              onDone={() => {
                void load();
              }}
            />
          </div>
          <h2 className="subhead">Cronología</h2>
          <Timeline events={order.events} createdAt={order.createdAt} />
          <h2 className="subhead">El encargo</h2>
          <p className="brief">{order.brief}</p>
        </aside>
      </div>
      <Deliverable order={order} />
    </main>
  );
}
