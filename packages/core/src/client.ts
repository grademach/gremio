import type { Keypair } from "@stellar/stellar-sdk";
import { signRequest } from "./auth.js";
import type { Envelope } from "./envelope.js";
import type { CreateOrderBody, Gig, ListOrdersQuery, OrderView, PrepareBody, PreparedTx, TreeNode } from "./schemas.js";
import type { OrderState, UserAction } from "./state.js";
import { signXdr } from "./stellar.js";

/**
 * Typed client for the public Gremio API. The MCP server and the house agents both use it,
 * so our own agents get no shortcut. With a keypair, every request is signed.
 */
export class GremioApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const msg = (body as { error?: { message?: string } } | null)?.error?.message;
    super(`Gremio API ${status}${msg ? `: ${msg}` : ""}`);
    this.name = "GremioApiError";
  }
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const RETRYABLE = new Set(["BAD_SEQ", "TX_EXPIRED"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GremioClient {
  readonly address: string | undefined;
  private readonly baseUrl: string;
  private readonly keypair: Keypair | undefined;
  private readonly fetchFn: FetchFn;

  constructor(opts: { baseUrl: string; keypair?: Keypair; fetch?: FetchFn }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.keypair = opts.keypair;
    this.address = opts.keypair?.publicKey();
    this.fetchFn = opts.fetch ?? ((u, i) => fetch(u, i));
  }

  private async raw(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const text = body === undefined ? "" : JSON.stringify(body);
    const headers: Record<string, string> = body === undefined ? {} : { "content-type": "application/json" };
    if (this.keypair) {
      const u = new URL(url);
      Object.assign(headers, signRequest(this.keypair, { method, path: u.pathname + u.search, body: text }));
    }
    return this.fetchFn(url, { method, headers, body: body === undefined ? undefined : text });
  }

  private async json<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await this.raw(method, path, body);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new GremioApiError(res.status, data);
    return data as T;
  }

  /** Action endpoints answer with an envelope for every status. */
  private async envelope<T>(path: string, body: unknown): Promise<Envelope<T>> {
    const res = await this.raw("POST", path, body);
    const data = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!data || typeof data.ok !== "boolean") throw new GremioApiError(res.status, data);
    return data;
  }

  listGigs = () => this.json<Gig[]>("GET", "/api/gigs");
  getGig = (id: string) => this.json<Gig>("GET", `/api/gigs/${encodeURIComponent(id)}`);
  createOrder = async (b: CreateOrderBody) => (await this.json<{ order: OrderView }>("POST", "/api/orders", b)).order;
  getOrder = (id: string) => this.json<OrderView>("GET", `/api/orders/${encodeURIComponent(id)}`);
  getTree = (id: string) => this.json<TreeNode[]>("GET", `/api/orders/${encodeURIComponent(id)}/tree`);
  /** The deliverable hash next to the milestone evidence read from the escrow on-chain. */
  getEvidence = (id: string) =>
    this.json<{ sha256: string | null; evidence: string | null; matches: boolean }>("GET", `/api/orders/${encodeURIComponent(id)}/evidence`);

  listOrders = (q: ListOrdersQuery) => {
    const qs = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === "string"));
    return this.json<OrderView[]>("GET", `/api/orders${qs.size ? `?${qs}` : ""}`);
  };

  getDeliverable = async (sha: string) => {
    const res = await this.raw("GET", `/d/${encodeURIComponent(sha)}`);
    if (!res.ok) throw new GremioApiError(res.status, null);
    return res.text();
  };

  prepare = (id: string, action: UserAction, b: PrepareBody) =>
    this.envelope<PreparedTx>(`/api/orders/${encodeURIComponent(id)}/actions/${action}/prepare`, b);
  submit = (id: string, action: UserAction, signedXdr: string) =>
    this.envelope<OrderView>(`/api/orders/${encodeURIComponent(id)}/actions/${action}/submit`, { signedXdr });

  /** prepare → sign → submit, re-preparing once if the sequence moved or the tx expired. */
  async act(id: string, action: UserAction, extra: { content?: string; reason?: string } = {}): Promise<Envelope<OrderView>> {
    const kp = this.keypair;
    if (!kp) throw new Error("act() needs a keypair");
    for (let attempt = 0; ; attempt++) {
      const p = await this.prepare(id, action, { signer: kp.publicKey(), ...extra });
      if (!p.ok || !p.data) return p as unknown as Envelope<OrderView>;
      const r = await this.submit(id, action, signXdr(p.data.unsignedXdr, kp));
      if (r.ok || attempt > 0 || !RETRYABLE.has(r.error?.reasonCode ?? "")) return r;
    }
  }

  async waitForState(id: string, states: OrderState[], o: { timeoutMs?: number; pollMs?: number } = {}): Promise<OrderView> {
    const deadline = Date.now() + (o.timeoutMs ?? 120_000);
    for (;;) {
      const v = await this.getOrder(id);
      if (states.includes(v.state)) return v;
      if ((v.state === "failed" || v.state === "expired") && !states.includes(v.state))
        throw new Error(`order ${id} ended ${v.state} while waiting for ${states.join("|")}`);
      if (Date.now() > deadline) throw new Error(`order ${id} still ${v.state} after waiting for ${states.join("|")}`);
      await sleep(o.pollMs ?? 2_000);
    }
  }
}
