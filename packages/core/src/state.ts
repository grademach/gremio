/**
 * Order lifecycle (design doc, section 1):
 *   happy path   deploying → awaiting_funding → funded → delivered → released
 *   disputes     funded|delivered → disputed → resolved
 *   unfunded     awaiting_funding → expired (after 30 minutes)
 *   deploy error deploying → failed (the deploy tx never landed; nothing on-chain to clean up)
 */
export const ORDER_STATES = [
  "deploying",
  "awaiting_funding",
  "funded",
  "delivered",
  "released",
  "disputed",
  "resolved",
  "expired",
  "failed",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];

export type Role = "buyer" | "seller" | "arbiter" | "platform";

/** Actions an outside party signs. Each maps to one TW endpoint. */
export const USER_ACTIONS = ["fund", "deliver", "approve_and_release", "dispute", "resolve"] as const;
export type UserAction = (typeof USER_ACTIONS)[number];

interface ActionRule {
  from: readonly OrderState[];
  to: OrderState;
  roles: readonly Role[];
}

export const ACTION_RULES: Record<UserAction, ActionRule> = {
  fund: { from: ["awaiting_funding"], to: "funded", roles: ["buyer"] },
  deliver: { from: ["funded"], to: "delivered", roles: ["seller"] },
  approve_and_release: { from: ["delivered"], to: "released", roles: ["buyer"] },
  dispute: { from: ["funded", "delivered"], to: "disputed", roles: ["buyer", "seller"] },
  resolve: { from: ["disputed"], to: "resolved", roles: ["arbiter"] },
};

/** Transitions the server makes on its own (deploy confirmation, timeouts). */
export const SYSTEM_TRANSITIONS: Record<string, { from: OrderState; to: OrderState }> = {
  deployed: { from: "deploying", to: "awaiting_funding" },
  deploy_failed: { from: "deploying", to: "failed" },
  expire: { from: "awaiting_funding", to: "expired" },
};

export const TERMINAL_STATES: readonly OrderState[] = ["released", "resolved", "expired", "failed"];
export const isTerminal = (s: OrderState) => TERMINAL_STATES.includes(s);

/** Escrow holds (or may hold) money in these states. */
export const isLive = (s: OrderState) => s === "funded" || s === "delivered" || s === "disputed";

export function canAct(state: OrderState, action: UserAction, role?: Role): boolean {
  const r = ACTION_RULES[action];
  return r.from.includes(state) && (role === undefined || r.roles.includes(role));
}

export class TransitionError extends Error {
  constructor(
    readonly state: OrderState,
    readonly action: string,
  ) {
    super(`action "${action}" is not allowed in state "${state}"`);
    this.name = "TransitionError";
  }
}

export function nextState(state: OrderState, action: UserAction): OrderState {
  if (!canAct(state, action)) throw new TransitionError(state, action);
  return ACTION_RULES[action].to;
}

export function systemTransition(state: OrderState, event: keyof typeof SYSTEM_TRANSITIONS): OrderState {
  const t = SYSTEM_TRANSITIONS[event];
  if (!t || t.from !== state) throw new TransitionError(state, event);
  return t.to;
}

/** For RFC 0004-style results: what this role may do next. */
export function nextValidActions(state: OrderState, role: Role): UserAction[] {
  return USER_ACTIONS.filter((a) => canAct(state, a, role));
}

/** Who must sign a given action (for `requiredRole`). Dispute accepts either party; buyer is listed first. */
export const requiredRoles = (action: UserAction): readonly Role[] => ACTION_RULES[action].roles;
