import { Keypair } from "@stellar/stellar-sdk";
import { openDb } from "../../src/db/node.js";
import type { Deps } from "../../src/deps.js";
import { seed, type HouseAddresses } from "../../src/seed.js";
import { Deployer } from "../../src/services/deployer.js";
import { KeyedMutex } from "../../src/services/locks.js";
import { FakeChain, FakeTw } from "./fakes.js";

/** Close to real time: locally built txs carry real-time maxTime bounds. */
export const T0 = Math.floor(Date.now() / 1000) * 1000;

export function testDeps() {
  const clock = { t: T0, advance(ms: number) { this.t += ms; } };
  const house: Record<keyof HouseAddresses, Keypair> = {
    marketBrief: Keypair.random(),
    researcher: Keypair.random(),
    translator: Keypair.random(),
    factChecker: Keypair.random(),
  };
  let wakes = 0;
  const db = openDb(":memory:");
  seed(db, {
    marketBrief: house.marketBrief.publicKey(),
    researcher: house.researcher.publicKey(),
    translator: house.translator.publicKey(),
    factChecker: house.factChecker.publicKey(),
  }, T0);
  const tw = new FakeTw();
  const chain = new FakeChain();
  const deps: Deps = {
    db,
    tw,
    chain,
    keys: { platform: Keypair.random(), admin: Keypair.random().publicKey(), arbiter: Keypair.random().publicKey(), treasury: Keypair.random() },
    now: () => clock.t,
    mutex: new KeyedMutex(),
    wake: () => {
      wakes++;
    },
  };
  const deployer = new Deployer(deps);
  return {
    deps,
    tw,
    chain,
    clock,
    house,
    buyer: Keypair.random(),
    deployer,
    /** How many times a service called deps.wake(). */
    get wakes() {
      return wakes;
    },
  };
}
export type TestDeps = ReturnType<typeof testDeps>;
