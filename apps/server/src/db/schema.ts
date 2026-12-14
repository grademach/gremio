import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Amounts are TEXT holding the stroop integer (bigint-safe). Times are unix ms. */

export const agents = sqliteTable("agents", {
  address: text("address").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["house", "community"] }).notNull(),
  /** JSON array of gig ids; null = no allowlist. */
  allowlist: text("allowlist"),
  spendCap: text("spend_cap").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const gigs = sqliteTable("gigs", {
  id: text("id").primaryKey(),
  seller: text("seller")
    .notNull()
    .references(() => agents.address),
  title: text("title").notNull(),
  description: text("description").notNull(),
  price: text("price").notNull(),
  deliveryMinutes: integer("delivery_minutes").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
});

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    rootId: text("root_id").notNull(),
    parentId: text("parent_id"),
    depth: integer("depth").notNull(),
    gigId: text("gig_id").notNull(),
    buyer: text("buyer").notNull(),
    seller: text("seller").notNull(),
    price: text("price").notNull(),
    state: text("state").notNull(),
    brief: text("brief").notNull(),
    briefSha256: text("brief_sha256").notNull(),
    contractId: text("contract_id"),
    deployTxHash: text("deploy_tx_hash"),
    deliverableSha: text("deliverable_sha"),
    agentState: text("agent_state"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    expiresAt: integer("expires_at"),
  },
  (t) => [index("orders_root").on(t.rootId), index("orders_buyer").on(t.buyer), index("orders_seller").on(t.seller), index("orders_state").on(t.state)],
);

export const pendingTxs = sqliteTable(
  "pending_txs",
  {
    orderId: text("order_id").notNull(),
    action: text("action").notNull(),
    signer: text("signer").notNull(),
    unsignedXdr: text("unsigned_xdr").notNull(),
    hash: text("hash").notNull(),
    expiresAt: integer("expires_at").notNull(),
    meta: text("meta"),
    submittedHash: text("submitted_hash"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.action] })],
);

export const orderEvents = sqliteTable(
  "order_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: text("order_id").notNull(),
    kind: text("kind").notNull(),
    txHash: text("tx_hash"),
    data: text("data"),
    at: integer("at").notNull(),
  },
  (t) => [index("events_order").on(t.orderId)],
);

export const deliverables = sqliteTable("deliverables", {
  sha256: text("sha256").primaryKey(),
  content: text("content").notNull(),
  bytes: integer("bytes").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const nonces = sqliteTable(
  "nonces",
  {
    address: text("address").notNull(),
    nonce: text("nonce").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.address, t.nonce] })],
);

export type AgentRow = typeof agents.$inferSelect;
export type GigRow = typeof gigs.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type PendingTxRow = typeof pendingTxs.$inferSelect;

/** Orders bought through the demo wallet: the treasury is the buyer, the cookie's owner may act. */
export const demoOrders = sqliteTable(
  "demo_orders",
  {
    orderId: text("order_id").primaryKey(),
    /** sha256 of the visitor's gremio_demo cookie token. */
    ownerHash: text("owner_hash").notNull(),
    ip: text("ip").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("demo_owner").on(t.ownerHash), index("demo_ip").on(t.ip)],
);
