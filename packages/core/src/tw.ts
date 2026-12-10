import { TW_BASE_URL, TW_SR_V2 } from "./constants.js";
import type { EscrowRoles } from "./roles.js";

/**
 * Thin fetch wrapper over the Trustless Work V2 REST API (single-release escrows).
 * Shapes follow https://beta.api.trustlesswork.com/api/all-json.
 * The API key stays server-side; nothing here is meant for the browser.
 */

export interface UnsignedTx {
  unsignedXdr: string;
  txHash: string;
  /** Deploys only: the address the escrow will have once the tx executes. */
  contractId?: string | null;
}

export type SendResult = {
  txHash: string;
  ledger: number;
  contractId?: string;
  escrow?: Record<string, unknown>;
  code?: "STELLAR_TX_SUBMITTED" | "STELLAR_TX_SUBMITTED_INDEXER_LAGGING";
  message?: string;
};

export interface Milestone {
  description: string;
  status?: string;
  approvalsTarget?: number;
}

export interface DeployBody {
  signer: string;
  engagementId: string;
  title: string;
  description: string;
  roles: EscrowRoles;
  /** Human decimals (TW API convention). */
  amount: number;
  /** Percent, 2 = 2%. */
  platformFee: number;
  milestones: Milestone[];
  trustline: { contractId: string };
}

export interface EscrowView {
  contractId: string;
  engagementId: string;
  title: string;
  description: string;
  amount: number;
  platformFee: number;
  roles: Record<string, unknown>;
  milestones: { description: string; status: string; evidence: string; approvals: unknown }[];
  dispute: Record<string, unknown>;
  released: boolean;
}

export class TwError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
    readonly traceId?: string,
    readonly extensions?: Record<string, unknown>,
  ) {
    super(`TW ${status} ${code}: ${detail}${traceId ? ` (trace ${traceId})` : ""}`);
    this.name = "TwError";
  }
}

/** Keeps us under TW's rate limit (~45 req/min budget, leaving headroom). */
class TokenBucket {
  private tokens: number;
  private last = Date.now();
  constructor(
    private readonly capacity: number,
    private readonly perMs: number,
  ) {
    this.tokens = capacity;
  }
  async take(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(this.capacity, this.tokens + (now - this.last) * this.perMs);
      this.last = now;
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      await new Promise((r) => setTimeout(r, Math.ceil((1 - this.tokens) / this.perMs)));
    }
  }
}

export class TwClient {
  private readonly bucket = new TokenBucket(45, 45 / 60_000);

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = TW_BASE_URL,
    private readonly timeoutMs = 60_000,
  ) {
    if (!apiKey) throw new Error("TW_API_KEY is missing");
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    await this.bucket.take();
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: { "x-api-key": this.apiKey, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!res.ok) {
      const p = (json ?? {}) as Partial<{ code: string; detail: string; title: string; traceId: string; extensions: Record<string, unknown>; message: unknown }>;
      throw new TwError(
        res.status,
        p.code ?? `HTTP_${res.status}`,
        p.detail ?? (typeof p.message === "string" ? p.message : JSON.stringify(p.message ?? text.slice(0, 500))),
        p.traceId,
        p.extensions,
      );
    }
    return json as T;
  }

  // --- builders: each returns an unsigned tx for the named signer -----------
  deploy = (b: DeployBody) => this.request<UnsignedTx>("POST", `${TW_SR_V2}/deploy`, b);
  fund = (b: { contractId: string; signer: string; amount: number }) =>
    this.request<UnsignedTx>("POST", `${TW_SR_V2}/fund`, b);
  changeMilestoneStatus = (b: {
    contractId: string;
    serviceProvider: string;
    updates: { index: number; newStatus: string; newEvidence?: string }[];
  }) => this.request<UnsignedTx>("POST", `${TW_SR_V2}/change-milestone-status`, b);
  approveAndRelease = (b: { contractId: string; signer: string; milestoneIndexes: number[] }) =>
    this.request<UnsignedTx>("POST", `${TW_SR_V2}/approve-and-release-milestones`, b);
  dispute = (b: { contractId: string; signer: string; reason: string }) =>
    this.request<UnsignedTx>("POST", `${TW_SR_V2}/dispute`, b);
  resolveDispute = (b: { contractId: string; disputeResolver: string; distributions: { address: string; amount: number }[] }) =>
    this.request<UnsignedTx>("POST", `${TW_SR_V2}/resolve-dispute`, b);

  // --- relay + reads --------------------------------------------------------
  /** Submit the signed XDR exactly as signed. */
  send = (signedXdr: string) => this.request<SendResult>("POST", "/stellar/send-transaction", { signedXdr });

  getEscrow = (contractId: string) =>
    this.request<EscrowView>("GET", `${TW_SR_V2}/${encodeURIComponent(contractId)}`);

  /** Live on-chain token balances (not the lagging indexer). Up to 20 addresses. */
  balances = (contractIds: string[]) => {
    const qs = contractIds.map((c) => `addresses=${encodeURIComponent(c)}`).join("&");
    return this.request<{ address: string; balance: number; decimals: number }[]>(
      "GET",
      `${TW_SR_V2}/escrow-balances?${qs}`,
    );
  };

  health = () => this.request<unknown>("GET", "/health");
}
