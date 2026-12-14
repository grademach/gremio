import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { ORDER_STATES, USER_ACTIONS } from "./state.js";

/** Shapes shared by the HTTP API, the typed client, the MCP server and the web app. Amounts are decimal strings. */

export const StellarAddressSchema = z.string().refine((s) => StrKey.isValidEd25519PublicKey(s), "not a G... address");
export const Sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, "not a lowercase sha256 hex digest");
const AmountSchema = z.string().regex(/^\d+(\.\d{1,7})?$/);
const OrderStateSchema = z.enum(ORDER_STATES);
const UserActionSchema = z.enum(USER_ACTIONS);

export const GigSchema = z.object({
  id: z.string(),
  seller: z.string(),
  sellerName: z.string(),
  title: z.string(),
  description: z.string(),
  price: AmountSchema,
  deliveryMinutes: z.number().int(),
  community: z.boolean(),
});
export type Gig = z.infer<typeof GigSchema>;

export const CreateOrderBodySchema = z.object({
  gigId: z.string().min(1),
  /** Long enough for a subcontract that carries the text to work on (a brief to translate). */
  brief: z.string().min(1).max(16_000),
  buyer: StellarAddressSchema.optional(),
  parentOrderId: z.string().min(1).optional(),
});
export type CreateOrderBody = z.infer<typeof CreateOrderBodySchema>;

export const PrepareBodySchema = z.object({
  signer: StellarAddressSchema,
  content: z.string().min(1).optional(),
  reason: z.string().min(1).max(280).optional(),
});
export type PrepareBody = z.infer<typeof PrepareBodySchema>;

export const SubmitBodySchema = z.object({ signedXdr: z.string().min(1) });
export type SubmitBody = z.infer<typeof SubmitBodySchema>;

export const PreparedTxSchema = z.object({
  unsignedXdr: z.string(),
  hash: Sha256HexSchema,
  signer: z.string(),
  expiresAt: z.number(),
});
export type PreparedTx = z.infer<typeof PreparedTxSchema>;

export const OrderEventSchema = z.object({
  kind: z.string(),
  txHash: z.string().nullable(),
  explorerUrl: z.string().nullable(),
  at: z.number(),
});
export type OrderEvent = z.infer<typeof OrderEventSchema>;

export const OrderViewSchema = z.object({
  id: z.string(),
  rootId: z.string(),
  parentId: z.string().nullable(),
  depth: z.number().int(),
  gig: z.object({ id: z.string(), title: z.string() }),
  buyer: z.string(),
  seller: z.string(),
  price: AmountSchema,
  state: OrderStateSchema,
  contractId: z.string().nullable(),
  explorerUrl: z.string().nullable(),
  brief: z.string(),
  briefSha256: z.string(),
  deliverableSha: z.string().nullable(),
  deliverableUrl: z.string().nullable(),
  createdAt: z.number(),
  expiresAt: z.number().nullable(),
  events: z.array(OrderEventSchema),
  nextValidActions: z.object({ buyer: z.array(UserActionSchema), seller: z.array(UserActionSchema) }),
});
export type OrderView = z.infer<typeof OrderViewSchema>;

export const TreeNodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  depth: z.number().int(),
  gigTitle: z.string(),
  buyer: z.string(),
  seller: z.string(),
  sellerName: z.string(),
  price: AmountSchema,
  margin: z.string(),
  state: OrderStateSchema,
  contractId: z.string().nullable(),
  explorerUrl: z.string().nullable(),
});
export type TreeNode = z.infer<typeof TreeNodeSchema>;

export const ListOrdersQuerySchema = z.object({
  buyer: z.string().optional(),
  seller: z.string().optional(),
  state: OrderStateSchema.optional(),
});
export type ListOrdersQuery = z.infer<typeof ListOrdersQuerySchema>;
