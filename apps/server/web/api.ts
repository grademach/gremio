import type { Gig, OrderView, PreparedTx, TreeNode, UserAction } from "@gremio/core";

/** The public API, as the browser sees it. Same origin: the Worker serves both. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly reasonCode: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Evidence {
  sha256: string | null;
  evidence: string | null;
  matches: boolean;
}

/** An action result (TW RFC 0004 envelope). */
export interface Envelope<T> {
  ok: boolean;
  transactionState: string | null;
  data: T | null;
  error?: { reasonCode: string; message: string };
}
export type ActionResult = Envelope<OrderView>;

/** A visitor's own testnet account, as the setup flow needs it. */
export interface WalletInfo {
  address: string;
  exists: boolean;
  xlm: string;
  /** null when the account has no USDC trustline. */
  usdc: string | null;
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    credentials: "same-origin",
    headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => null)) as { error?: { reasonCode?: string; message?: string } } | null;
  if (!res.ok) throw new ApiError(res.status, data?.error?.reasonCode, data?.error?.message ?? `request failed (${res.status})`);
  return data as T;
}

async function act<T = OrderView>(path: string, body: unknown = {}): Promise<Envelope<T>> {
  try {
    return await call<Envelope<T>>(path, { method: "POST", body });
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, transactionState: null, data: null, error: { reasonCode: e.reasonCode ?? "ERROR", message: e.message } };
    throw e;
  }
}

const enc = encodeURIComponent;

export const api = {
  gigs: () => call<Gig[]>("/api/gigs"),
  gig: (id: string) => call<Gig>(`/api/gigs/${enc(id)}`),
  order: (id: string) => call<OrderView>(`/api/orders/${enc(id)}`),
  tree: (id: string) => call<TreeNode[]>(`/api/orders/${enc(id)}/tree`),
  evidence: (id: string) => call<Evidence>(`/api/orders/${enc(id)}/evidence`),
  deliverable: async (sha: string) => {
    const res = await fetch(`/d/${enc(sha)}`);
    if (!res.ok) throw new ApiError(res.status, undefined, "deliverable not found");
    return res.text();
  },
  demoHire: async (gigId: string, brief: string) => (await call<{ order: OrderView }>("/api/demo/orders", { method: "POST", body: { gigId, brief } })).order,
  demoApprove: (id: string) => act(`/api/demo/orders/${enc(id)}/approve`),
  demoDispute: (id: string, reason: string) => act(`/api/demo/orders/${enc(id)}/dispute`, { reason }),
  session: () => call<{ orderIds: string[] }>("/api/demo/session"),

  /** Hire with the visitor's own wallet: the order is theirs to fund once its escrow is deployed. */
  hire: async (gigId: string, brief: string, buyer: string) =>
    (await call<{ order: OrderView }>("/api/orders", { method: "POST", body: { gigId, brief, buyer } })).order,
  ordersOf: (buyer: string) => call<OrderView[]>(`/api/orders?buyer=${enc(buyer)}`),
  prepare: (id: string, action: UserAction, body: { signer: string; reason?: string }) =>
    act<PreparedTx>(`/api/orders/${enc(id)}/actions/${action}/prepare`, body),
  submit: (id: string, action: UserAction, signedXdr: string) => act(`/api/orders/${enc(id)}/actions/${action}/submit`, { signedXdr }),

  wallet: (address: string) => call<WalletInfo>(`/api/wallet/${enc(address)}`),
  walletSetup: (address: string) =>
    call<{ wallet: WalletInfo; setup: { unsignedXdr: string; buy: string } | null }>(`/api/wallet/${enc(address)}/setup`, { method: "POST", body: {} }),
  walletSetupSubmit: (address: string, signedXdr: string) =>
    call<{ hash: string; wallet: WalletInfo }>(`/api/wallet/${enc(address)}/setup/submit`, { method: "POST", body: { signedXdr } }),
};
