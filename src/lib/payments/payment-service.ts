import type { PaymentProvider } from "./payment-provider";
import type {
  PaymentInitiation,
  PaymentQueryResult,
  PaymentRedirect,
  PaymentStatus,
  VerifiedPayment,
} from "./types";

export type VerifiedSettlement = {
  attemptId: string;
  payment: VerifiedPayment;
};

export class PaymentSettlementGuard {
  constructor(private readonly allowRealSettlement: boolean) {}

  verifyVerifiedPayment(
    provider: PaymentProvider,
    attemptId: string,
    payment: VerifiedPayment
  ): VerifiedSettlement {
    if (
      !this.allowRealSettlement ||
      !provider.capabilities.allowsProduction ||
      provider.capabilities.name !== "bkash" ||
      payment.provider !== "bkash" ||
      payment.transactionId.startsWith("MOCK-")
    ) {
      throw new Error("Unauthorized or non-real payment settlement.");
    }
    return { attemptId, payment };
  }
}

export class PaymentService {
  private readonly active = new Map<string, Promise<PaymentRedirect>>();

  constructor(
    readonly provider: PaymentProvider,
    private readonly settlementGuard: PaymentSettlementGuard
  ) {}

  initiate(input: PaymentInitiation): Promise<PaymentRedirect> {
    const existing = this.active.get(input.attemptId);
    if (existing) return existing;

    const request = this.provider.initiate(input).finally(() => {
      this.active.delete(input.attemptId);
    });
    this.active.set(input.attemptId, request);
    return request;
  }

  execute(paymentId: string): Promise<PaymentQueryResult> {
    return this.provider.execute(paymentId);
  }

  query(paymentId: string): Promise<PaymentQueryResult> {
    return this.provider.query(paymentId);
  }

  callback(paymentId: string, status: string): Promise<PaymentQueryResult> {
    return this.provider.handleCallback(paymentId, status);
  }

  prepareSettlement(
    attemptId: string,
    result: PaymentQueryResult
  ): VerifiedSettlement | null {
    if (result.status !== "succeeded") return null;
    return this.settlementGuard.verifyVerifiedPayment(
      this.provider,
      attemptId,
      result.payment
    );
  }
}

export function isValidPaymentTransition(
  from: PaymentStatus,
  to: PaymentStatus
) {
  if (from === "pending") {
    return ["succeeded", "failed", "cancelled", "expired", "uncertain"].includes(to);
  }
  if (from === "uncertain") {
    return ["succeeded", "failed", "cancelled", "expired"].includes(to);
  }
  return false;
}
