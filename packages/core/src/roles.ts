import { StrKey } from "@stellar/stellar-sdk";

/** The TW V2 roles object, as the deploy endpoint takes it. */
export interface EscrowRoles {
  approvers: string[];
  serviceProviders: string[];
  platform: string;
  releaseSigners: string[];
  disputeResolvers: string[];
  receiver: string;
  admin: string;
  observers: string[];
}

export interface OrderParties {
  /** Human wallet, demo treasury, or parent agent. Approves and releases. */
  buyer: string;
  /** Seller agent, always taken from the gig listing. */
  seller: string;
  /** Receives the platform fee. */
  platform: string;
  /** TW admin. TW requires it to be distinct from every other role. */
  admin: string;
  /** Dispute resolver. TW requires it to be distinct from every other role. */
  arbiter: string;
  /** Ancestor buyers (max 2) so TW's indexer can rebuild the order tree. */
  ancestors?: string[];
}

/** Map an order's parties onto TW roles (see design doc, section 1). */
export function buildRoles(p: OrderParties): EscrowRoles {
  const observers = [...new Set((p.ancestors ?? []).filter((a) => a !== p.buyer))].slice(0, 2);
  const roles: EscrowRoles = {
    approvers: [p.buyer],
    serviceProviders: [p.seller],
    platform: p.platform,
    releaseSigners: [p.buyer],
    disputeResolvers: [p.arbiter],
    receiver: p.seller,
    admin: p.admin,
    observers,
  };
  assertValidRoles(roles);
  return roles;
}

export class RoleError extends Error {}

/** Mirrors the on-chain rules so we fail before paying for a deploy. */
export function assertValidRoles(r: EscrowRoles): void {
  const all = [
    ...r.approvers,
    ...r.serviceProviders,
    r.platform,
    ...r.releaseSigners,
    ...r.disputeResolvers,
    r.receiver,
    r.admin,
    ...r.observers,
  ];
  for (const a of all) if (!StrKey.isValidEd25519PublicKey(a)) throw new RoleError(`not a G... address: ${a}`);

  for (const [name, list] of [
    ["approvers", r.approvers],
    ["serviceProviders", r.serviceProviders],
    ["releaseSigners", r.releaseSigners],
    ["disputeResolvers", r.disputeResolvers],
  ] as const) {
    if (list.length < 1 || list.length > 5) throw new RoleError(`${name}: needs 1..5 entries`);
    if (new Set(list).size !== list.length) throw new RoleError(`${name}: duplicates`);
  }

  const others = (exclude: "admin" | "disputeResolvers") =>
    new Set([
      ...r.approvers,
      ...r.serviceProviders,
      r.platform,
      ...r.releaseSigners,
      r.receiver,
      ...(exclude === "admin" ? r.disputeResolvers : [r.admin]),
    ]);
  if (others("admin").has(r.admin)) throw new RoleError("admin must be distinct from every other role");
  const nonResolver = others("disputeResolvers");
  for (const d of r.disputeResolvers)
    if (nonResolver.has(d)) throw new RoleError("disputeResolvers cannot overlap any other role");

  // Our own invariant: nobody pays themselves.
  if (r.approvers.includes(r.receiver)) throw new RoleError("buyer and seller must differ");
}
