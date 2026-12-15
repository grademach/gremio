import type { OrderEvent } from "@gremio/core";
import { ExternalIcon } from "./Icons.tsx";

const LABEL: Record<string, string> = {
  created: "Pedido creado",
  deployed: "Escrow desplegado",
  deploy_failed: "Falló el despliegue del escrow",
  fund: "Escrow financiado",
  deliver: "Trabajo entregado, hash registrado on-chain",
  approve_and_release: "Aprobado, pago liberado",
  dispute: "Disputa abierta",
  resolve: "Disputa resuelta",
  expired: "Venció sin fondos",
  tx_failed: "Transacción fallida",
  tx_dropped: "Transacción descartada",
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
          <span className="timeline__time num">{clock(e.at - createdAt)}</span>
          <span className="timeline__what">{LABEL[e.kind] ?? e.kind}</span>
          {e.explorerUrl && (
            <a
              className="timeline__tx"
              href={e.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${LABEL[e.kind] ?? e.kind}: transacción en stellar.expert`}
            >
              tx <ExternalIcon />
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}
