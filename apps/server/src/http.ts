import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { errEnvelope, type ApiReason, type Envelope } from "@gremio/core";

export type AppEnv = { Variables: { rawBody: string; agent: string | undefined } };

export function statusFor(reason: ApiReason): ContentfulStatusCode {
  switch (reason) {
    case "INVALID_BODY":
      return 400;
    case "UNAUTHORIZED":
      return 401;
    case "NOT_FOUND":
      return 404;
    case "STATE_CHANGED":
    case "NO_PENDING_TX":
    case "TX_IN_FLIGHT":
      return 409;
    case "TW_ERROR":
      return 502;
    case "RATE_LIMITED":
      return 429;
    default:
      return 422;
  }
}

/** Send an envelope with the status its reason maps to (200 when ok). */
export const sendEnvelope = <T>(c: Context<AppEnv>, e: Envelope<T>): Response =>
  c.json(e, e.ok || !e.error ? 200 : statusFor(e.error.reasonCode));

export const sendError = (c: Context<AppEnv>, reason: ApiReason, message: string): Response => sendEnvelope(c, errEnvelope(reason, message));

/** Parse the raw body the auth middleware kept. */
export function bodyJson(c: Context<AppEnv>): unknown {
  try {
    return c.var.rawBody ? JSON.parse(c.var.rawBody) : {};
  } catch {
    return undefined;
  }
}
