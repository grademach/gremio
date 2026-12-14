import { describe, expect, it } from "vitest";
import { checkDeliverable, checkFunds, checkGigListing, checkNewOrder, checkSubcontract, type SubcontractInput, checkRootOrders, LIMITS } from "../src/policy.js";
import { toStroops as u } from "../src/money.js";

const base = (): SubcontractInput => ({
  parent: { state: "funded", price: u(6), depth: 1, seller: "brief", chainSellers: ["brief"], childPrices: [] },
  hiringAgent: "brief",
  gig: { id: "gig-research", seller: "researcher", price: u(2) },
  agentOpenSpend: 0n,
  agentSpendCap: u(10),
  allowlist: ["gig-research", "gig-translate"],
});
const reason = (i: SubcontractInput) => {
  const r = checkSubcontract(i);
  return r.ok ? "OK" : r.reasonCode;
};

describe("subcontracting rules", () => {
  it("allows a valid hire", () => expect(reason(base())).toBe("OK"));

  it("enforces depth <= 3", () => {
    const i = base();
    i.parent.depth = 2;
    expect(reason(i)).toBe("OK");
    i.parent.depth = 3;
    expect(reason(i)).toBe("DEPTH_EXCEEDED");
  });

  it("blocks loops and self-hire", () => {
    const i = base();
    i.parent.chainSellers = ["researcher", "brief"];
    expect(reason(i)).toBe("AGENT_CYCLE");
    const j = base();
    j.gig.seller = "brief";
    expect(reason(j)).toBe("SELF_HIRE");
  });

  it("requires a funded parent sold by the hiring agent", () => {
    const i = base();
    i.parent.state = "awaiting_funding";
    expect(reason(i)).toBe("PARENT_NOT_FUNDED");
    const j = base();
    j.hiringAgent = "mallory";
    expect(reason(j)).toBe("NOT_PARENT_SELLER");
  });

  it("caps subcontracts at 60% of the parent price", () => {
    const i = base(); // budget 3.6 on a 6 USDC order
    i.parent.childPrices = [u(1.6)];
    expect(reason(i)).toBe("OK"); // 1.6 + 2 = 3.6
    i.parent.childPrices = [u(1.6000001)];
    expect(reason(i)).toBe("SUBCONTRACT_BUDGET_EXCEEDED");
  });

  it("enforces the agent spend cap and allowlist", () => {
    const i = base();
    i.agentOpenSpend = u(9);
    expect(reason(i)).toBe("AGENT_SPEND_CAP_EXCEEDED");
    const j = base();
    j.gig.id = "gig-other";
    expect(reason(j)).toBe("GIG_NOT_ALLOWLISTED");
    j.allowlist = null;
    expect(reason(j)).toBe("OK");
  });
});

describe("abuse limits", () => {
  it("checks funds, unfunded orders, listings and deliverable size", () => {
    expect(checkFunds(null, u(1))).toMatchObject({ ok: false, reasonCode: "NO_USDC_TRUSTLINE" });
    expect(checkFunds(u(0.5), u(1))).toMatchObject({ ok: false, reasonCode: "INSUFFICIENT_FUNDS" });
    expect(checkFunds(u(1), u(1)).ok).toBe(true);
    expect(checkNewOrder(2).ok).toBe(true);
    expect(checkNewOrder(3).ok).toBe(false);
    expect(checkGigListing(2, u(0.5)).ok).toBe(true);
    expect(checkGigListing(3, u(1)).ok).toBe(false);
    expect(checkGigListing(0, u(0.4999999)).ok).toBe(false);
    expect(checkGigListing(0, u(50.0000001)).ok).toBe(false);
    expect(checkDeliverable(200 * 1024).ok).toBe(true);
    expect(checkDeliverable(200 * 1024 + 1).ok).toBe(false);
  });
});

describe("daily root-order cap", () => {
  it("allows 30 root orders a day", () => {
    expect(checkRootOrders(29).ok).toBe(true);
    expect(checkRootOrders(30)).toMatchObject({ ok: false, reasonCode: "DAILY_CAP_REACHED" });
    expect(LIMITS.maxRootOrdersPerDay).toBe(30);
  });
});
