import { BkashError } from "./errors";
import { bkashEndpoint, type BkashConfig } from "./config";
import { BkashTokenManager } from "./token-manager";

export type BkashCreateResponse = {
  statusCode?: unknown;
  paymentID?: unknown;
  bkashURL?: unknown;
  amount?: unknown;
  currency?: unknown;
  intent?: unknown;
  merchantInvoiceNumber?: unknown;
  successCallbackURL?: unknown;
  failureCallbackURL?: unknown;
  cancelledCallbackURL?: unknown;
};

export type BkashPaymentResponse = {
  statusCode?: unknown;
  paymentID?: unknown;
  paymentId?: unknown;
  trxID?: unknown;
  transactionStatus?: unknown;
  mode?: unknown;
  amount?: unknown;
  currency?: unknown;
  intent?: unknown;
  merchantInvoiceNumber?: unknown;
  merchantInvoice?: unknown;
  payerReference?: unknown;
  verificationStatus?: unknown;
  userVerificationStatus?: unknown;
};

type Fetcher = typeof fetch;
type RequestRisk = "create" | "execute" | "query";

export interface BkashGateway {
  createPayment(input: {
    amount: string;
    orderNumber: string;
    callbackUrl: string;
  }): Promise<BkashCreateResponse>;
  executePayment(paymentId: string): Promise<BkashPaymentResponse>;
  queryPayment(paymentId: string): Promise<BkashPaymentResponse>;
  ensureToken(): Promise<void>;
}

const API_TIMEOUT_MS = 25_000;
const MAX_RESPONSE_BYTES = 64_000;

export class BkashClient implements BkashGateway {
  constructor(
    private readonly config: BkashConfig,
    private readonly tokenManager: BkashTokenManager,
    private readonly fetcher: Fetcher = fetch
  ) {}

  async createPayment(input: {
    amount: string;
    orderNumber: string;
    callbackUrl: string;
  }): Promise<BkashCreateResponse> {
    const data = await this.authorizedRequest(
      "create",
      "create",
      {
        mode: "0011",
        payerReference: input.orderNumber,
        callbackURL: input.callbackUrl,
        amount: input.amount,
        currency: "BDT",
        intent: "sale",
        merchantInvoiceNumber: input.orderNumber,
      }
    );

    if (data.statusCode !== "0000") {
      if (typeof data.statusCode === "string" && data.statusCode.length > 0) {
        throw new BkashError("rejected", "bkash_create_rejected");
      }
      if (typeof data.errorCode === "string" || typeof data.errorMessage === "string") {
        throw new BkashError("rejected", "bkash_create_rejected");
      }
      throw new BkashError("uncertain", "bkash_create_uncertain");
    }

    return data;
  }

  async executePayment(paymentId: string): Promise<BkashPaymentResponse> {
    return this.authorizedRequest("execute", "execute", { paymentID: paymentId });
  }

  async queryPayment(paymentId: string): Promise<BkashPaymentResponse> {
    return this.authorizedRequest("payment/status", "query", { paymentID: paymentId });
  }

  async ensureToken() {
    try {
      await this.tokenManager.getToken();
    } catch {
      throw new BkashError("authentication", "bkash_auth_unavailable");
    }
  }

  private async authorizedRequest(
    path: string,
    risk: RequestRisk,
    body: Record<string, string>
  ) {
    let token: string;
    try {
      token = await this.tokenManager.getToken();
    } catch {
      throw new BkashError("authentication", "bkash_auth_unavailable");
    }
    try {
      return await this.paymentRequest(path, risk, body, token);
    } catch (error) {
      if (!(error instanceof BkashError) || error.safeCode !== "bkash_token_rejected") {
        throw error;
      }
      let refreshedToken: string;
      try {
        refreshedToken = await this.tokenManager.refreshAfterAuthenticationFailure(token);
      } catch {
        throw new BkashError("authentication", "bkash_auth_unavailable");
      }
      return this.paymentRequest(path, risk, body, refreshedToken);
    }
  }

  private async paymentRequest(
    path: string,
    risk: RequestRisk,
    body: Record<string, string>,
    token: string
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetcher(bkashEndpoint(this.config, path), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: token,
          "X-App-Key": this.config.appKey,
        },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new BkashError(
        risk === "query" ? "unavailable" : "uncertain",
        risk === "query" ? "bkash_query_unavailable" : "bkash_payment_outcome_uncertain"
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new BkashError("authentication", "bkash_token_rejected");
    }

    let data: Record<string, unknown>;
    try {
      const text = await response.text();
      if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) throw new Error();
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error();
      }
      data = parsed as Record<string, unknown>;
    } catch {
      throw new BkashError(
        risk === "query" ? "invalid_response" : "uncertain",
        "bkash_payment_outcome_uncertain"
      );
    }

    if (!response.ok) {
      if (risk === "create" && response.status >= 400 && response.status < 500) {
        throw new BkashError("rejected", "bkash_create_rejected");
      }
      throw new BkashError(
        risk === "query" ? "unavailable" : "uncertain",
        risk === "query" ? "bkash_query_unavailable" : "bkash_payment_outcome_uncertain"
      );
    }

    if (data.statusCode !== undefined && data.statusCode !== "0000") {
      throw new BkashError(
        risk === "query" ? "unavailable" : risk === "create" ? "rejected" : "uncertain",
        risk === "query" ? "bkash_query_unavailable" : risk === "create" ? "bkash_create_rejected" : "bkash_execute_uncertain"
      );
    }
    if (typeof data.errorCode === "string" || typeof data.errorMessage === "string") {
      throw new BkashError(
        risk === "create" ? "rejected" : risk === "query" ? "unavailable" : "uncertain",
        risk === "create" ? "bkash_create_rejected" : risk === "query" ? "bkash_query_unavailable" : "bkash_execute_uncertain"
      );
    }
    return data;
  }
}
