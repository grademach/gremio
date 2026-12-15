import type { OrderState } from "@gremio/core";
import { CheckIcon, CrossIcon } from "./Icons.tsx";

const LABEL: Record<OrderState, string> = {
  deploying: "desplegando",
  awaiting_funding: "esperando fondos",
  funded: "financiado · trabajando",
  delivered: "entregado",
  released: "liberado",
  disputed: "en disputa",
  resolved: "resuelto",
  expired: "vencido",
  failed: "falló",
};

/** State is one dot and a word: a ring while waiting, filled once money is in, a tick when it is paid out. */
export function StateMark({ state }: { state: OrderState }) {
  return (
    <span className={`mark mark--${state}`}>
      <span className="mark__dot" aria-hidden="true">
        {state === "released" || state === "resolved" ? <CheckIcon /> : state === "disputed" || state === "failed" ? <CrossIcon /> : null}
      </span>
      <span className="mark__label">{LABEL[state]}</span>
    </span>
  );
}
