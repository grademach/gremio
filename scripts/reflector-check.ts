/** Fresh FX prices from both Reflector feeds. Mainnet (CLP, TRY) is skipped without MAINNET_RPC_URL. */
import "./lib/env.js";
import { CURRENCY_FEED, FEEDS, fxSnapshot, toStroops, fromStroops } from "@gremio/core";
import { log } from "./lib/env.js";

let failed = 0;
const sample = toStroops(6); // Market Brief price
for (const [cur, feedName] of Object.entries(CURRENCY_FEED)) {
  if (!FEEDS[feedName]) {
    log.warn(`${cur}: skipped (needs MAINNET_RPC_URL)`);
    continue;
  }
  try {
    const s = await fxSnapshot(cur);
    const age = Math.floor(Date.now() / 1000) - s.timestamp;
    const local = (Number(fromStroops(sample)) * s.rate).toLocaleString("en-US", { maximumFractionDigits: 2 });
    log.ok(`${cur}: 1 USD = ${s.rate.toFixed(4)} ${cur} (${age}s old, ${s.feed.split(":")[0]}) → 6 USDC ≈ ${local} ${cur}`);
  } catch (e) {
    failed++;
    log.warn(`${cur}: ${(e as Error).message}`);
  }
}
process.exit(failed ? 1 : 0);
