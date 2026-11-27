import { randomUUID } from "node:crypto";
import type { PaymentProvider } from "../../payment-provider";
import type {
  PaymentInitiation,
  PaymentQueryResult,
  PaymentRedirect,
  PaymentStatus,
} from "../../types";

export type MockOutcome = "success" | "failure" | "cancel" | "timeout";

type MockRecord = {
  paymentId: string;
  attemptId: string;
  amount: string;
  currency: "BDT";
  invoice: string;
  outcome: MockOutcome;
  status: PaymentStatus;
};

export class MockPaymentProvider implements PaymentProvider {
  readonly capabilities = {
    name: "mock" as const,
    allowsProduction: false,
    supportsCallbacks: true,
  };

  private readonly records = new Map<string, MockRecord>();

  constructor(
    private readonly environment: Record<string, string | undefined> = process.env
  ) {}

  private assertDevelopment() {
    if (
      this.environment.NODE_ENV === "production" ||
      this.environment.PAYMENT_PROVIDER === "bkash"
    ) {
      throw new Error("Mock payment provider is prohibited in production.");
    }
  }

  async initiate(input: PaymentInitiation): Promise<PaymentRedirect> {
    this.assertDevelopment();
    const outcome = input.mockOutcome ?? this.outcomeFromAttempt(input.attemptId);
    const paymentId = `mock_${randomUUID()}`;
    this.records.set(paymentId, {
      paymentId,
      attemptId: input.attemptId,
      amount: input.amount,
      currency: input.currency,
      invoice: input.orderNumber,
      outcome,
      status: "pending",
    });
    return {
      paymentId,
      redirectUrl: null,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      mockOnly: true,
    };
  }

  async query(paymentId: string): Promise<PaymentQueryResult> {
    this.assertDevelopment();
    return this.result(this.records.get(paymentId));
  }

  async execute(paymentId: string): Promise<PaymentQueryResult> {
    this.assertDevelopment();
    return this.result(this.records.get(paymentId));
  }

  async handleCallback(paymentId: string, status: string): Promise<PaymentQueryResult> {
    this.assertDevelopment();
    const record = this.records.get(paymentId);
    if (!record) return { status: "uncertain" };
    if (status === "success") return this.result(record);
    if (status === "cancel") {
      record.status = "cancelled";
      return { status: "cancelled" };
    }
    record.status = "failed";
    return { status: "failed" };
  }

  private outcomeFromAttempt(attemptId: string): MockOutcome {
    if (attemptId.endsWith(":failure")) return "failure";
    if (attemptId.endsWith(":cancel")) return "cancel";
    if (attemptId.endsWith(":timeout")) return "timeout";
    return "success";
  }

  private result(record: MockRecord | undefined): PaymentQueryResult {
    if (!record) return { status: "uncertain" };
    if (record.outcome === "timeout") return { status: "uncertain" };
    if (record.outcome === "failure") return { status: "failed" };
    if (record.outcome === "cancel") return { status: "cancelled" };

    record.status = "succeeded";
    return {
      status: "succeeded",
      payment: {
        paymentId: record.paymentId,
        transactionId: `MOCK-${randomUUID()}`,
        amount: record.amount,
        currency: record.currency,
        invoice: record.invoice,
        provider: "mock",
      },
    };
  }

  getRecordCount() {
    return this.records.size;
  }
}
