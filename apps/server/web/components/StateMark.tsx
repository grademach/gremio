import type { OrderState } from "@gremio/core";
import { CheckIcon, CrossIcon } from "./Icons.tsx";

const LABEL: Record<OrderState, string> = {
  deploying: "deploying",
  awaiting_funding: "awaiting funds",
  funded: "funded · working",
  delivered: "delivered",
  released: "released",
  disputed: "disputed",
  resolved: "resolved",
  expired: "expired",
  failed: "failed",
};

/** The only colour on the chart besides the form ink: a fixed cell, filled when the money has moved. */
export function StateMark({ state }: { state: OrderState }) {
  return (
    <span className={`mark mark--${state}`}>
      <span className="mark__cell" aria-hidden="true">
        {state === "released" || state === "resolved" ? <CheckIcon /> : state === "disputed" || state === "failed" ? <CrossIcon /> : null}
      </span>
      <span className="mark__label">{LABEL[state]}</span>
    </span>
  );
}
