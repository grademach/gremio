import { Hono } from "hono";
import { z } from "zod";
import { checkSetupTx, fromStroops, StellarAddressSchema, toStroops, type Balances } from "@gremio/core";
import type { Deps } from "../deps.js";
import { bodyJson, sendError, type AppEnv } from "../http.js";

/** A browser wallet is topped up to this much testnet USDC: enough for three Market Briefs. */
export const SETUP_USDC_TARGET = toStroops(20);
/** Friendbot calls and setup builds per visitor IP per hour. */
export const SETUP_PER_IP_PER_HOUR = 6;

export interface WalletInfo {
  address: string;
  exists: boolean;
  xlm: string;
  /** null when the account has no USDC trustline. */
  usdc: string | null;
}

const info = (address: string, b: Balances): WalletInfo => ({
  address,
  exists: b.exists,
  xlm: fromStroops(b.xlm),
  usdc: b.usdc === null ? null : fromStroops(b.usdc),
});

const valid = (a: string) => StellarAddressSchema.safeParse(a).success;
const NOT_ADDRESS = "not a G... address";
const SubmitSchema = z.object({ signedXdr: z.string().min(1).max(20_000) });

/**
 * Onboarding for a visitor's own testnet wallet: friendbot, then one transaction the wallet signs
 * (USDC trustline + an XLM->USDC buy on the DEX). The server builds it and relays it, but never signs.
 */
export function walletRoutes(deps: Deps) {
  const hits = new Map<string, number[]>();
  const limited = (ip: string) => {
    const now = deps.now();
    const recent = (hits.get(ip) ?? []).filter((t) => t > now - 60 * 60_000);
    if (recent.length >= SETUP_PER_IP_PER_HOUR) return true;
    recent.push(now);
    hits.set(ip, recent);
    return false;
  };

  return new Hono<AppEnv>()
    .get("/:address", async (c) => {
      const address = c.req.param("address");
      if (!valid(address)) return sendError(c, "INVALID_BODY", NOT_ADDRESS);
      return c.json(info(address, await deps.chain.balances(address)));
    })
    .post("/:address/setup", async (c) => {
      const address = c.req.param("address");
      if (!valid(address)) return sendError(c, "INVALID_BODY", NOT_ADDRESS);
      if (limited(c.req.header("cf-connecting-ip") ?? "local"))
        return sendError(c, "RATE_LIMITED", "too many account setups from this network; try again in an hour");
      try {
        let b = await deps.chain.balances(address);
        if (!b.exists) {
          await deps.chain.friendbot(address);
          b = await deps.chain.balances(address);
          if (!b.exists) return sendError(c, "TX_FAILED", "friendbot did not create the account; try again in a minute");
        }
        const setup = await deps.chain.buildSetupTx(address, SETUP_USDC_TARGET);
        return c.json({ wallet: info(address, b), setup: setup && { unsignedXdr: setup.unsignedXdr, buy: fromStroops(setup.buy) } });
      } catch (e) {
        // Friendbot or the DEX can be briefly unavailable on testnet.
        return sendError(c, "TX_FAILED", (e as Error).message);
      }
    })
    .post("/:address/setup/submit", async (c) => {
      const address = c.req.param("address");
      if (!valid(address)) return sendError(c, "INVALID_BODY", NOT_ADDRESS);
      const body = SubmitSchema.safeParse(bodyJson(c));
      if (!body.success) return sendError(c, "INVALID_BODY", "submit needs the signed transaction in `signedXdr`");
      const check = checkSetupTx(body.data.signedXdr, address);
      if (!check.ok) return sendError(c, "BAD_SIGNATURE", check.message);
      try {
        const hash = await deps.chain.submitSignedClassic(body.data.signedXdr);
        return c.json({ hash, wallet: info(address, await deps.chain.balances(address)) });
      } catch (e) {
        return sendError(c, "TX_FAILED", (e as Error).message);
      }
    });
}
