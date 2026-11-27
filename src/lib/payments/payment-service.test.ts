import { describe, expect, it } from "vitest";
import { BkashPaymentProvider } from "./providers/bkash";
import { isBkashReady } from "./providers/bkash/config";
import { MockPaymentProvider } from "./providers/mock/mock-provider";
import { getPaymentService } from "./runtime";
import {
  isValidPaymentTransition,
  PaymentService,
  PaymentSettlementGuard,
} from "./payment-service";

const input = {
  attemptId: "attempt-1",
  orderNumber: "ZT-TEST-1",
  amount: "120.00",
  currency: "BDT" as const,
};

describe("provider-independent payments", () => {
  it("mock succeeds and produces only clearly marked mock data", async () => {
    const provider = new MockPaymentProvider({
      NODE_ENV: "test",
      PAYMENT_PROVIDER: "mock",
    });
    const redirect = await provider.initiate({ ...input, mockOutcome: "success" });
    const result = await provider.execute(redirect.paymentId);
    expect(redirect.mockOnly).toBe(true);
    expect(redirect.paymentId).toMatch(/^mock_/);
    expect(result.status).toBe("succeeded");
    if (result.status === "succeeded") {
      expect(result.payment.provider).toBe("mock");
      expect(result.payment.transactionId).toMatch(/^MOCK-/);
    }
  });

  it("mock failure, cancellation and timeout remain non-success outcomes", async () => {
    const provider = new MockPaymentProvider({
      NODE_ENV: "test",
      PAYMENT_PROVIDER: "mock",
    });

    const failed = await provider.initiate({ ...input, mockOutcome: "failure" });
    expect(await provider.query(failed.paymentId)).toEqual({ status: "failed" });

    const cancelled = await provider.initiate({ ...input, mockOutcome: "cancel" });
    expect(await provider.query(cancelled.paymentId)).toEqual({ status: "cancelled" });
    expect(await provider.handleCallback(cancelled.paymentId, "cancel")).toEqual({
      status: "cancelled",
    });

    const timedOut = await provider.initiate({ ...input, mockOutcome: "timeout" });
    expect(await provider.query(timedOut.paymentId)).toEqual({ status: "uncertain" });
  });

  it("deduplicates duplicate in-flight initiation requests", async () => {
    const provider = new MockPaymentProvider({
      NODE_ENV: "test",
      PAYMENT_PROVIDER: "mock",
    });
    const service = new PaymentService(
      provider,
      new PaymentSettlementGuard(false)
    );
    const first = service.initiate({ ...input, mockOutcome: "success" });
    const second = service.initiate({ ...input, mockOutcome: "success" });
    await expect(first).resolves.toBe(await second);
  });

  it("rejects mock and unauthorized payment settlement", async () => {
    const mock = new MockPaymentProvider({
      NODE_ENV: "test",
      PAYMENT_PROVIDER: "mock",
    });
    const redirect = await mock.initiate({ ...input, mockOutcome: "success" });
    const result = await mock.execute(redirect.paymentId);
    const service = new PaymentService(mock, new PaymentSettlementGuard(false));
    expect(() => service.prepareSettlement(input.attemptId, result)).toThrow(
      "Unauthorized"
    );

    expect(() =>
      new PaymentSettlementGuard(true).verifyVerifiedPayment(
        mock,
        input.attemptId,
        result.status === "succeeded"
          ? result.payment
          : {
              paymentId: "",
              transactionId: "",
              amount: "0",
              currency: "BDT",
              invoice: "",
              provider: "mock",
            }
      )
    ).toThrow("Unauthorized");
  });

  it("rejects the mock provider in production and disables unconfigured bKash", () => {
    expect(() =>
      getPaymentService({
        NODE_ENV: "production",
        PAYMENT_PROVIDER: "mock",
      })
    ).toThrow("Mock payment provider");
    expect(() =>
      getPaymentService({
        NODE_ENV: "test",
        PAYMENT_PROVIDER: "bkash",
        BKASH_APP_KEY: "",
      })
    ).toThrow("disabled");
  });

  it("does not activate bKash without all merchant settings", async () => {
    expect(isBkashReady({})).toBe(false);
    expect(isBkashReady({
      BKASH_ENVIRONMENT: "sandbox",
      BKASH_BASE_URL: "https://example.invalid",
      BKASH_APP_KEY: "key",
      BKASH_APP_SECRET: "secret",
      BKASH_USERNAME: "merchant",
      BKASH_PASSWORD: "password",
    })).toBe(true);

    const bKash = new BkashPaymentProvider();
    await expect(bKash.initiate()).rejects.toThrow("pending merchant");
  });

  it("allows only valid state transitions", () => {
    expect(isValidPaymentTransition("pending", "succeeded")).toBe(true);
    expect(isValidPaymentTransition("pending", "uncertain")).toBe(true);
    expect(isValidPaymentTransition("succeeded", "failed")).toBe(false);
    expect(isValidPaymentTransition("uncertain", "succeeded")).toBe(true);
    expect(isValidPaymentTransition("cancelled", "pending")).toBe(false);
  });
});
