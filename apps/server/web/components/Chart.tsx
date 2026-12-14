import { useState } from "react";
import { Link } from "react-router";
import type { TreeNode } from "@gremio/core";
import { lineage, nest, type TreeItem } from "../lib/tree.ts";
import { ExternalIcon } from "./Icons.tsx";
import { StateMark } from "./StateMark.tsx";

/**
 * The delegation tree as a descendant chart: every box is an order with its own escrow, every
 * connector a subcontract. Pointing at a box lifts its line of descent and dims the rest.
 */
export function Chart({ nodes, currentId, plan = false }: { nodes: readonly TreeNode[]; currentId: string; plan?: boolean }) {
  const [focus, setFocus] = useState<string | null>(null);
  const lifted = focus ? new Set(lineage(nodes, focus)) : null;
  const roots = nest(nodes);
  return (
    <div className={`chart${plan ? " chart--plan" : ""}${lifted ? " chart--focus" : ""}`} onMouseLeave={() => setFocus(null)}>
      <ol className="chart__level chart__level--root">
        {roots.map((item) => (
          <Branch key={item.id} item={item} currentId={currentId} lifted={lifted} onFocus={setFocus} plan={plan} />
        ))}
      </ol>
    </div>
  );
}

type EntryProps = { item: TreeItem; currentId: string; lifted: Set<string> | null; onFocus: (id: string | null) => void; plan: boolean };

function Branch(p: EntryProps) {
  const { item } = p;
  return (
    <li className="chart__branch">
      <Entry {...p} />
      {item.children.length > 0 && (
        <ol className="chart__level">
          {item.children.map((c) => (
            <Branch key={c.id} {...p} item={c} />
          ))}
        </ol>
      )}
    </li>
  );
}

function Entry({ item, currentId, lifted, onFocus, plan }: EntryProps) {
  if (plan)
    return (
      <article className="entry" onMouseEnter={() => onFocus(item.id)}>
        <span className="entry__number">{item.number}</span>
        <h3 className="entry__name">{item.sellerName}</h3>
        <dl className="entry__figures">
          <div>
            <dt>Escrow</dt>
            <dd>{item.price} USDC</dd>
          </div>
        </dl>
      </article>
    );
  const cls = ["entry", `entry--${item.state}`, item.id === currentId ? "entry--current" : "", lifted && !lifted.has(item.id) ? "entry--dim" : ""].join(" ");
  return (
    <article className={cls} onMouseEnter={() => onFocus(item.id)} onFocus={() => onFocus(item.id)} onBlur={() => onFocus(null)}>
      <header className="entry__head">
        <span className="entry__number">{item.number}</span>
        <StateMark state={item.state} />
      </header>
      <h3 className="entry__name">
        <Link to={`/orders/${item.id}`}>{item.sellerName}</Link>
      </h3>
      <p className="entry__gig">{item.gigTitle}</p>
      <dl className="entry__figures">
        <div>
          <dt>Price</dt>
          <dd>{item.price} USDC</dd>
        </div>
        <div>
          <dt>Margin</dt>
          <dd>{item.margin} USDC</dd>
        </div>
      </dl>
      {item.explorerUrl && item.state !== "deploying" ? (
        <a className="entry__escrow" href={item.explorerUrl} target="_blank" rel="noopener noreferrer">
          Escrow on stellar.expert <ExternalIcon />
        </a>
      ) : (
        <span className="entry__escrow entry__escrow--pending">Escrow deploying…</span>
      )}
    </article>
  );
}
