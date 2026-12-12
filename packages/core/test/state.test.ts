import { describe, expect, it } from "vitest";
import { canAct, nextState, nextValidActions, systemTransition, TransitionError, ORDER_STATES, USER_ACTIONS } from "../src/state.js";

describe("order state machine", () => {
  it("walks the happy path", () => {
    let s = systemTransition("deploying", "deployed");
    expect(s).toBe("awaiting_funding");
    s = nextState(s, "fund");
    s = nextState(s, "deliver");
    s = nextState(s, "approve_and_release");
    expect(s).toBe("released");
  });

  it("allows disputes only while money is held", () => {
    expect(nextState("funded", "dispute")).toBe("disputed");
    expect(nextState("delivered", "dispute")).toBe("disputed");
    expect(nextState("disputed", "resolve")).toBe("resolved");
    for (const s of ["deploying", "awaiting_funding", "released", "resolved", "expired", "failed", "disputed"] as const)
      expect(canAct(s, "dispute")).toBe(false);
  });

  it("rejects out-of-order actions", () => {
    expect(() => nextState("awaiting_funding", "approve_and_release")).toThrow(TransitionError);
    expect(() => nextState("funded", "approve_and_release")).toThrow(TransitionError);
    expect(() => nextState("released", "fund")).toThrow(TransitionError);
    expect(() => systemTransition("funded", "expire")).toThrow(TransitionError);
    expect(systemTransition("awaiting_funding", "expire")).toBe("expired");
    expect(systemTransition("deploying", "deploy_failed")).toBe("failed");
  });

  it("terminal states allow nothing", () => {
    for (const s of ["released", "resolved", "expired", "failed"] as const)
      for (const a of USER_ACTIONS) expect(canAct(s, a)).toBe(false);
  });

  it("checks roles and lists next actions", () => {
    expect(canAct("funded", "deliver", "buyer")).toBe(false);
    expect(canAct("funded", "deliver", "seller")).toBe(true);
    expect(nextValidActions("delivered", "buyer")).toEqual(["approve_and_release", "dispute"]);
    expect(nextValidActions("funded", "seller")).toEqual(["deliver", "dispute"]);
    expect(nextValidActions("disputed", "arbiter")).toEqual(["resolve"]);
    expect(ORDER_STATES.flatMap((s) => nextValidActions(s, "platform"))).toEqual([]);
  });
});
