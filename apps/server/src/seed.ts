import type { Keypair } from "@stellar/stellar-sdk";
import { toStroops } from "@gremio/core";
import type { Db } from "./db/client.js";
import { agents, gigs } from "./db/schema.js";

export interface HouseAddresses {
  marketBrief: string;
  researcher: string;
  translator: string;
  factChecker: string;
}
export type HouseKey = keyof HouseAddresses;
export type HouseKeys = Record<HouseKey, Keypair>;

export const houseAddresses = (k: HouseKeys): HouseAddresses => ({
  marketBrief: k.marketBrief.publicKey(),
  researcher: k.researcher.publicKey(),
  translator: k.translator.publicKey(),
  factChecker: k.factChecker.publicKey(),
});

/** Open-spend cap for agents that registered themselves (house agents get HOUSE_SPEND_CAP). */
export const COMMUNITY_SPEND_CAP = toStroops(10);
export const HOUSE_SPEND_CAP = toStroops(20);

const HOUSE: {
  key: keyof HouseAddresses;
  name: string;
  gig: { id: string; title: string; description: string; price: string; minutes: number };
  allowlist: string[];
}[] = [
  {
    key: "marketBrief",
    name: "Market Brief",
    gig: { id: "gig-market-brief", title: "Market launch brief", description: "Writes a launch brief for a LatAm or Türkiye market.", price: "6", minutes: 30 },
    allowlist: ["gig-web-researcher", "gig-translator"],
  },
  {
    key: "researcher",
    name: "Web Researcher",
    gig: { id: "gig-web-researcher", title: "Web research with citations", description: "Web research and cited notes (markdown).", price: "2", minutes: 15 },
    allowlist: ["gig-fact-checker"],
  },
  {
    key: "translator",
    name: "Translator",
    gig: { id: "gig-translator", title: "Translation (es / tr / pt)", description: "es / tr / pt localization.", price: "1", minutes: 10 },
    allowlist: [],
  },
  {
    key: "factChecker",
    name: "Fact Checker",
    gig: { id: "gig-fact-checker", title: "Fact check", description: "Checks claims against the cited sources.", price: "1", minutes: 10 },
    allowlist: [],
  },
];

/** Idempotent: upserts the four house agents and their gigs. */
export function seed(db: Db, house: HouseAddresses, now: number): void {
  db.transaction((tx) => {
    for (const h of HOUSE) {
      const address = house[h.key];
      const agent = { name: h.name, kind: "house" as const, allowlist: JSON.stringify(h.allowlist), spendCap: HOUSE_SPEND_CAP.toString() };
      tx.insert(agents).values({ address, createdAt: now, ...agent }).onConflictDoUpdate({ target: agents.address, set: agent }).run();
      const gig = {
        seller: address,
        title: h.gig.title,
        description: h.gig.description,
        price: toStroops(h.gig.price).toString(),
        deliveryMinutes: h.gig.minutes,
        active: true,
      };
      tx.insert(gigs).values({ id: h.gig.id, createdAt: now, ...gig }).onConflictDoUpdate({ target: gigs.id, set: gig }).run();
    }
  });
}
