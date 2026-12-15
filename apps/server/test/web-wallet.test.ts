import { describe, expect, it } from "vitest";
import type { ActionResult, Envelope } from "../web/api.ts";
import { canPay } from "../web/components/WalletPanel.tsx";
import { walletAct, type ActPorts } from "../web/lib/walletAct.ts";
import { walletMessage } from "../web/lib/wallet.tsx";

const prepared = (n: number): Envelope<{ unsignedXdr: string }> => ({ ok: true, transactionState: "unsigned", data: { unsignedXdr: `tx${n}` } });
const fail = (reasonCode: string): ActionResult => ({ ok: false, transactionState: null, data: null, error: { reasonCode, message: reasonCode } });
const done: ActionResult = { ok: true, transactionState: "confirmed", data: { id: "o1" } as ActionResult["data"] };

function ports(submits: ActionResult[]) {
  const log: string[] = [];
  let n = 0;
  const p: ActPorts = {
    prepare: async (_id, action, body) => {
      log.push(`prepare ${action} ${body.signer}${body.reason ? ` ${body.reason}` : ""}`);
      return prepared(++n);
    },
    sign: async (x) => {
      log.push(`sign ${x}`);
      return `${x}-signed`;
    },
    submit: async (_id, _a, signed) => {
      log.push(`submit ${signed}`);
      return submits.shift()!;
    },
  };
  return { p, log };
}

describe("walletAct", () => {
  it("prepares, signs and submits the exact tx", async () => {
    const { p, log } = ports([done]);
    expect(await walletAct(p, "o1", "fund", "GME")).toBe(done);
    expect(log).toEqual(["prepare fund GME", "sign tx1", "submit tx1-signed"]);
  });

  it("prepares once more when the tx went stale, but not twice", async () => {
    const a = ports([fail("BAD_SEQ"), done]);
    expect((await walletAct(a.p, "o1", "approve_and_release", "GME")).ok).toBe(true);
    expect(a.log.filter((l) => l.startsWith("sign"))).toEqual(["sign tx1", "sign tx2"]);
    const b = ports([fail("TX_EXPIRED"), fail("TX_EXPIRED")]);
    expect((await walletAct(b.p, "o1", "fund", "GME")).error?.reasonCode).toBe("TX_EXPIRED");
    const c = ports([fail("HASH_MISMATCH")]);
    expect((await walletAct(c.p, "o1", "fund", "GME")).error?.reasonCode).toBe("HASH_MISMATCH");
    expect(c.log).toHaveLength(3);
  });

  it("passes the dispute reason, stops on a refused prepare and lets a wallet refusal through", async () => {
    const { p, log } = ports([done]);
    await walletAct(p, "o1", "dispute", "GME", "off-topic");
    expect(log[0]).toBe("prepare dispute GME off-topic");
    const refused: ActPorts = { ...p, prepare: async () => ({ ok: false, transactionState: null, data: null, error: { reasonCode: "INSUFFICIENT_FUNDS", message: "x" } }) };
    expect((await walletAct(refused, "o1", "fund", "GME")).error?.reasonCode).toBe("INSUFFICIENT_FUNDS");
    const no: ActPorts = { ...p, sign: () => Promise.reject({ code: -4, message: "User declined access" }) };
    await expect(walletAct(no, "o1", "fund", "GME")).rejects.toMatchObject({ code: -4 });
  });
});

describe("wallet helpers", () => {
  it("canPay needs an account, a trustline and enough USDC", () => {
    const w = { address: "G", exists: true, xlm: "100", usdc: "6" };
    expect(canPay(w, "6")).toBe(true);
    expect(canPay({ ...w, usdc: "5.9999999" }, "6")).toBe(false);
    expect(canPay({ ...w, usdc: null }, "1")).toBe(false);
    expect(canPay({ ...w, exists: false }, "1")).toBe(false);
    expect(canPay(null, "1")).toBe(false);
  });

  it("walletMessage turns wallet rejections into one plain sentence, in Spanish", () => {
    expect(walletMessage({ code: -4, message: "User declined access" })).toMatch(/no firmó/);
    expect(walletMessage({ error: { message: "network passphrase mismatch" } })).toMatch(/Cámbiala a Testnet/);
    expect(walletMessage("boom")).toBe("La wallet respondió: boom");
    expect(walletMessage(undefined)).toMatch(/no respondió/);
  });
});
