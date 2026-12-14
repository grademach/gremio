import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { fromStroops, toStroops, type Stroops } from "@gremio/core";

const Amount = z.string().regex(/^\d+(\.\d{1,7})?$/, "a decimal amount of USDC, like \"10\" or \"2.5\"");

export const PolicySchema = z.object({
  /** Most one hire may cost, in USDC. */
  perHireMax: Amount,
  /** Most all hires in a rolling 24 hours may cost, in USDC. */
  dailyMax: Amount,
  /** confirm: ask the human before every hire. auto: hire within the limits without asking. */
  mode: z.enum(["confirm", "auto"]),
});
export type Policy = z.infer<typeof PolicySchema>;

export const DEFAULT_POLICY: Policy = { perHireMax: "10", dailyMax: "25", mode: "confirm" };

/** Read `home/policy.json`, writing the defaults the first time so the human can find and edit it. */
export function readPolicy(home: string): Policy {
  const path = join(home, "policy.json");
  if (!existsSync(path)) {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    writeFileSync(path, `${JSON.stringify(DEFAULT_POLICY, null, 2)}\n`);
    return { ...DEFAULT_POLICY };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${(e as Error).message}`);
  }
  const p = PolicySchema.safeParse({ ...DEFAULT_POLICY, ...(raw as object) });
  if (!p.success) throw new Error(`${path} is invalid: ${p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return p.data;
}

export function checkSpend(policy: Policy, price: Stroops, spentToday: Stroops): { ok: true } | { ok: false; message: string } {
  const per = toStroops(policy.perHireMax);
  const day = toStroops(policy.dailyMax);
  if (price > per) return { ok: false, message: `This hire costs ${fromStroops(price)} USDC, over your per-hire limit of ${policy.perHireMax} USDC.` };
  if (spentToday + price > day)
    return {
      ok: false,
      message: `This hire (${fromStroops(price)} USDC) would bring the last 24 hours to ${fromStroops(spentToday + price)} USDC, over your daily limit of ${policy.dailyMax} USDC.`,
    };
  return { ok: true };
}
