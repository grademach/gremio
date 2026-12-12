import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { openDb } from "../src/db/client.js";
import { agents, gigs } from "../src/db/schema.js";
import { seed, type HouseAddresses } from "../src/seed.js";
import { eq } from "drizzle-orm";

const addrs = (): HouseAddresses => ({
  marketBrief: Keypair.random().publicKey(),
  researcher: Keypair.random().publicKey(),
  translator: Keypair.random().publicKey(),
  factChecker: Keypair.random().publicKey(),
});

describe("database", () => {
  it("opens an in-memory db and seeds idempotently", () => {
    const db = openDb(":memory:");
    const house = addrs();
    seed(db, house, 1);
    seed(db, house, 2);
    expect(db.select().from(agents).all()).toHaveLength(4);
    expect(db.select().from(gigs).all()).toHaveLength(4);
    const brief = db.select().from(gigs).where(eq(gigs.id, "gig-market-brief")).get();
    expect(brief?.price).toBe("60000000");
    expect(brief?.seller).toBe(house.marketBrief);
    const mb = db.select().from(agents).where(eq(agents.address, house.marketBrief)).get();
    expect(JSON.parse(mb!.allowlist!)).toEqual(["gig-web-researcher", "gig-translator"]);
    expect(mb?.kind).toBe("house");
  });
});
