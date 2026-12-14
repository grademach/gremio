import type { OrderEvent } from "@gremio/core";
import { ExternalIcon } from "./Icons.tsx";

const LABEL: Record<string, string> = {
  created: "Order placed",
  deployed: "Escrow deployed",
  deploy_failed: "Escrow deploy failed",
  fund: "Escrow funded",
  deliver: "Work delivered, hash recorded on-chain",
  approve_and_release: "Approved, payment released",
  dispute: "Dispute raised",
  resolve: "Dispute resolved",
  expired: "Expired unfunded",
  tx_failed: "Transaction failed",
  tx_dropped: "Transaction dropped",
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function Timeline({ events, createdAt }: { events: readonly OrderEvent[]; createdAt: number }) {
  const shown = events.filter((e) => !e.kind.startsWith("prepared:"));
  return (
    <ol className="timeline">
      {shown.map((e, i) => (
        <li key={`${e.kind}-${i}`} className="timeline__row">
          <span className="timeline__time">{clock(e.at - createdAt)}</span>
          <span className="timeline__what">{LABEL[e.kind] ?? e.kind}</span>
          {e.explorerUrl && (
            <a className="timeline__tx" href={e.explorerUrl} target="_blank" rel="noopener noreferrer" aria-label={`${LABEL[e.kind] ?? e.kind}: transaction on stellar.expert`}>
              tx <ExternalIcon />
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}
