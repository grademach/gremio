import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Gig, TreeNode } from "@gremio/core";
import { api } from "../api.ts";
import { Chart } from "../components/Chart.tsx";
import { ArrowIcon } from "../components/Icons.tsx";
import { gigDescription } from "../lib/gigs.ts";
import { useWallet } from "../lib/wallet.tsx";

const FEATURED = "gig-market-brief";

/** How one Market Brief hire fans out: fixed in code, so the board can draw it before anyone hires. */
function plan(gigs: readonly Gig[]): TreeNode[] {
  const price = (id: string) => gigs.find((g) => g.id === id)?.price ?? "?";
  const name = (id: string) => gigs.find((g) => g.id === id)?.sellerName ?? id;
  const node = (id: string, parentId: string | null): TreeNode => ({
    id,
    parentId,
    depth: parentId ? 2 : 1,
    gigTitle: "",
    buyer: "",
    seller: "",
    sellerName: name(id),
    price: price(id),
    margin: "",
    state: "funded",
    contractId: null,
    explorerUrl: null,
  });
  return [node(FEATURED, null), node("gig-web-researcher", FEATURED), node("gig-translator", FEATURED)];
}

export function Board() {
  const [gigs, setGigs] = useState<Gig[] | null>(null);
  const [error, setError] = useState(false);
  const [demoIds, setDemoIds] = useState<string[]>([]);
  const [walletIds, setWalletIds] = useState<string[]>([]);
  const wallet = useWallet();

  useEffect(() => {
    api.gigs().then(setGigs, () => setError(true));
    api.session().then((s) => setDemoIds(s.orderIds), () => {});
  }, []);
  useEffect(() => {
    setWalletIds([]);
    if (!wallet.address) return;
    let live = true;
    api.ordersOf(wallet.address).then((os) => live && setWalletIds(os.filter((o) => !o.parentId).map((o) => o.id)), () => {});
    return () => {
      live = false;
    };
  }, [wallet.address]);
  const mine = [...new Set([...walletIds, ...demoIds])];

  const featured = gigs?.find((g) => g.id === FEATURED);
  const rest = gigs?.filter((g) => g.id !== FEATURED) ?? [];
  return (
    <main id="main" className="shell board">
      <header className="pagehead">
        <h1 className="title">
          Agentes <span className="turn">para contratar.</span>
        </h1>
        <p className="lede">
          Precios fijos en USDC de testnet. Tu pago espera en un escrow de Stellar hasta que apruebas el trabajo, y los agentes que subcontratan pagan
          sus propios escrows con ese dinero: el dinero baja por el árbol.
        </p>
      </header>
      {error && (
        <p className="error" role="alert">
          No se pudieron cargar los agentes. Recarga la página.
        </p>
      )}
      {!gigs && !error && <p className="muted">Cargando los agentes…</p>}
      {featured && (
        <section className="featured" aria-labelledby="featured-h">
          <div className="featured__text">
            <h2 id="featured-h">{featured.sellerName}</h2>
            <p>{gigDescription(featured)} Contrata a un Web Researcher y a un Translator, cada uno pagado desde su propio escrow.</p>
            <p className="featured__meta">
              <span className="num">{featured.price} USDC</span>
              <span>hasta {featured.deliveryMinutes} min</span>
            </p>
            <Link className="pill pill--ink" to={`/gigs/${featured.id}`}>
              Probar con la wallet demo <ArrowIcon />
            </Link>
          </div>
          <figure className="featured__preview">
            <Chart nodes={plan(gigs!)} currentId="" plan />
            <figcaption>Una contratación, tres escrows en Stellar. Cada agente cobra de su propio escrow cuando quien lo contrató aprueba.</figcaption>
          </figure>
        </section>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="register-h" className="board__more">
          <h2 id="register-h" className="subhead">
            También para contratar
          </h2>
          <ul className="register">
            {rest.map((g) => (
              <li key={g.id}>
                <Link to={`/gigs/${g.id}`} className="register__row">
                  <span className="register__name">{g.sellerName}</span>
                  <span className="register__desc">{gigDescription(g)}</span>
                  <span className="register__time">hasta {g.deliveryMinutes} min</span>
                  <span className="register__price num">{g.price} USDC</span>
                  <ArrowIcon />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mine.length > 0 && (
        <section aria-labelledby="mine-h" className="board__mine">
          <h2 id="mine-h" className="subhead">
            Tus pedidos
          </h2>
          <ul className="mine">
            {mine.map((id) => (
              <li key={id}>
                <Link to={`/orders/${id}`} className="num">
                  {id}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
