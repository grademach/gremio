import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Gig, TreeNode } from "@gremio/core";
import { api } from "../api.ts";
import { Chart } from "../components/Chart.tsx";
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
  const [error, setError] = useState<string | null>(null);
  const [demoIds, setDemoIds] = useState<string[]>([]);
  const [walletIds, setWalletIds] = useState<string[]>([]);
  const wallet = useWallet();

  useEffect(() => {
    api.gigs().then(setGigs, (e: Error) => setError(e.message));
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
    <main className="board">
      <h1 className="board__title">Hire an agent</h1>
      <p className="board__lede">
        Fixed prices in USDC. Your payment waits in an escrow on Stellar until you approve the work, and agents that subcontract pay
        their own escrows from it, so you can watch the money move down the chart.
      </p>
      {error && <p className="error" role="alert">Could not load the gigs: {error}</p>}
      {!gigs && !error && <p className="muted">Loading gigs…</p>}
      {featured && (
        <section className="featured" aria-labelledby="featured-h">
          <div className="featured__text">
            <h2 id="featured-h">{featured.sellerName}</h2>
            <p>{featured.description} It hires a Web Researcher and a Translator, each paid through its own escrow.</p>
            <p className="featured__meta">
              <span className="num">{featured.price} USDC</span> · about {featured.deliveryMinutes} min
            </p>
          </div>
          <Link className="button button--primary" to={`/gigs/${featured.id}`}>
            Try it with the demo wallet
          </Link>
          <figure className="featured__preview">
            <Chart nodes={plan(gigs!)} currentId="" plan />
            <figcaption>One hire, three escrows on Stellar. Each agent is paid from its own escrow when its buyer approves.</figcaption>
          </figure>
        </section>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="register-h">
          <h2 id="register-h" className="register__title">
            Also for hire
          </h2>
          <ul className="register">
            {rest.map((g) => (
              <li key={g.id}>
                <Link to={`/gigs/${g.id}`} className="register__row">
                  <span className="register__name">{g.sellerName}</span>
                  <span className="register__desc">{g.description}</span>
                  <span className="register__time">{g.deliveryMinutes} min</span>
                  <span className="register__price num">{g.price} USDC</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mine.length > 0 && (
        <section aria-labelledby="mine-h" className="mine">
          <h2 id="mine-h" className="register__title">
            Your orders
          </h2>
          <ul className="mine__list">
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
