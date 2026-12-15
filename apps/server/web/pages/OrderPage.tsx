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
import { POLL_MS, shouldPoll } from "../lib/poll.ts";
import { useWallet } from "../lib/wallet.tsx";

/** The seller's name as box 1 shows it; the gig title until the tree arrives. */
const name = (o: OrderView, tree: readonly TreeNode[]) => tree.find((n) => n.id === o.id)?.sellerName ?? o.gig.title;

/** One plain sentence for where the order stands, as the buyer would ask it. */
function status(o: OrderView, tree: readonly TreeNode[], owner: Owner): string {
  const hired = tree.filter((n) => n.parentId === o.id).length;
  switch (o.state) {
    case "deploying":
      return "Deploying this order's escrow on Stellar.";
    case "awaiting_funding":
      return owner === "wallet"
        ? "The escrow is deployed. Fund it from your wallet and the agent starts; unfunded escrows expire after 30 minutes."
        : "The escrow is deployed and waiting for the buyer's payment.";
    case "funded":
      return hired
        ? `Paid into escrow. ${name(o, tree)} is working on it and has hired ${hired === 1 ? "one other agent" : `${hired} other agents`}.`
        : "Paid into escrow. The agent is working on it.";
    case "delivered":
      return "Delivered. Read the work and check its hash, then release the payment.";
    case "released":
      return tree.every((n) => n.state === "released") ? "Released. Every agent on this chart has been paid." : "Released. The payment has left the escrow.";
    case "disputed":
      return "Disputed. The money stays in escrow until the arbiter decides.";
    case "resolved":
      return "The arbiter resolved the dispute and paid out the escrow.";
    case "expired":
      return "Expired: the escrow was never funded.";
    case "failed":
      return "The escrow could not be deployed.";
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
        if (live && shouldPoll(o, t)) timer = setTimeout(tick, POLL_MS);
      } catch (e) {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setError("There is no order with this id.");
        else {
          setError("Lost contact with the server. Retrying…");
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
      <main className="order">
        <p className={error ? "error" : "muted"}>{error ?? "Loading the order…"}</p>
      </main>
    );

  const owner: Owner = owned.includes(order.id) ? "demo" : wallet.address === order.buyer ? "wallet" : null;
  return (
    <main className="order">
      <div className="order__top">
        <Link to="/" className="back">
          <BackIcon /> All gigs
        </Link>
        {order.parentId && (
          <Link to={`/orders/${order.rootId}`} className="back">
            Whole order
          </Link>
        )}
      </div>
      <h1 className="order__title">
        {name(order, tree)} <span className="order__price num">{order.price} USDC</span>
      </h1>
      {error && <p className="error">{error}</p>}
      <div className="order__grid">
        <section className="order__chart" aria-label="Delegation chart: every box is an order with its own escrow">
          <Chart nodes={tree} currentId={order.id} />
          <ul className="key" aria-label="Key to the marks">
            {(["awaiting_funding", "funded", "delivered", "released", "disputed"] as const).map((st) => (
              <li key={st}>
                <StateMark state={st} />
              </li>
            ))}
          </ul>
        </section>
        <aside className="order__side">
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
          <h2 className="side__h">Timeline</h2>
          <Timeline events={order.events} createdAt={order.createdAt} />
          <h2 className="side__h">Brief</h2>
          <p className="brief">{order.brief}</p>
        </aside>
      </div>
      <Deliverable order={order} />
    </main>
  );
}
