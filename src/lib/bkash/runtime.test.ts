import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckoutInput, PaymentState } from "./database";
import { CheckoutError } from "./errors";
import { BkashPaymentService } from "./payment-service";

const { checkoutDatabase } = vi.hoisted(() => ({
  checkoutDatabase: {
    consumeRateLimit: vi.fn(),
    createCheckout: vi.fn(),
    createCodOrder: vi.fn(),
    startPaymentCreation: vi.fn(),
    recordPaymentCreated: vi.fn(),
    markCreateUncertain: vi.fn(),
    failPaymentCreation: vi.fn(),
    lookupPayment: vi.fn(),
    claimPaymentExecution: vi.fn(),
    markExecutionUncertain: vi.fn(),
    settlePayment: vi.fn(),
    releaseVerifiedAttempt: vi.fn(),
    claimReconciliation: vi.fn(),
    deferReconciliation: vi.fn(),
  },
}));

vi.mock("./database", () => ({ checkoutDatabase }));

import { getBkashPaymentService } from "./runtime";

const attemptId = "00000000-0000-4000-8000-000000000001";
const orderId = "00000000-0000-4000-8000-000000000002";
const productId = "00000000-0000-4000-8000-000000000003";
const orderNumber = "ZT-20261126-0000000001";
const paymentId = "sandbox-payment-1";
const callbackSignatures = {
  success: "sandbox-success-signature",
  failure: "sandbox-failure-signature",
  cancel: "sandbox-cancel-signature",
};

const input: CheckoutInput = {
  items: [{ product_id: productId, quantity: 1 }],
  customerName: "Test Customer",
  customerEmail: null,
  customerPhone: "01712345678",
  shippingAddress: { address: "House 10", city: "Dhaka" },
  idempotencyKey: "00000000-0000-4000-8000-000000000004",
  quoteToken: "unused-test-token",
  paymentMethod: "bkash",
};

function paymentState(overrides: Partial<PaymentState> = {}): PaymentState {
  return {
    payment_attempt_id: attemptId,
    order_id: orderId,
    order_number: orderNumber,
    expected_amount: "125.00",
    currency: "BDT",
    status: "pending",
    expires_at: "2026-11-26T14:00:00.000Z",
    create_state: "ready",
    execute_state: "ready",
    payment_id: null,
    checkout_url: null,
    provider_expires_at: null,
    callback_signatures: {},
    start_required: true,
    ...overrides,
  };
}

function useSandboxConfiguration() {
  vi.stubEnv("PAYMENT_PROVIDER", "bkash");
  vi.stubEnv("BKASH_ENVIRONMENT", "sandbox");
  vi.stubEnv("BKASH_BASE_URL", "https://tokenized.sandbox.bka.sh/v1.2.0-beta");
  vi.stubEnv("BKASH_APP_KEY", "test-app-key");
  vi.stubEnv("BKASH_APP_SECRET", "test-app-secret");
  vi.stubEnv("BKASH_USERNAME", "test-merchant");
  vi.stubEnv("BKASH_PASSWORD", "test-password");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("bKash runtime", () => {
  it("returns a safe configuration error when provider selection or credentials are missing", () => {
    vi.stubEnv("PAYMENT_PROVIDER", "bkash");
    vi.stubEnv("BKASH_ENVIRONMENT", "sandbox");
    vi.stubEnv("BKASH_BASE_URL", "https://tokenized.sandbox.bka.sh/v1.2.0-beta");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example");

    expect(() => getBkashPaymentService()).toThrowError(
      expect.objectContaining({
        status: 503,
        safeCode: "payment_configuration_unavailable",
      })
    );
  });

  it("does not enable bKash when the payment provider is disabled", () => {
    useSandboxConfiguration();
    vi.stubEnv("PAYMENT_PROVIDER", "disabled");

    expect(() => getBkashPaymentService()).toThrowError(
      expect.objectContaining({
        status: 503,
        safeCode: "payment_configuration_unavailable",
      })
    );
  });

  it("maps invalid and non-sandbox config to the same safe error", () => {
    useSandboxConfiguration();
    vi.stubEnv("BKASH_ENVIRONMENT", "production");

    try {
      getBkashPaymentService();
      throw new Error("Expected production configuration to be rejected");
    } catch (error) {
      expect(error).toBeInstanceOf(CheckoutError);
      expect(error).toMatchObject({
        status: 503,
        safeCode: "payment_configuration_unavailable",
        message: "payment_configuration_unavailable",
      });
      expect((error as Error).message).not.toContain("test-password");
    }
  });

  it("wires the sandbox client and token manager into BkashPaymentService without network access", async () => {
    useSandboxConfiguration();
    checkoutDatabase.createCheckout.mockResolvedValue(attemptId);
    checkoutDatabase.startPaymentCreation
      .mockResolvedValueOnce(paymentState())
      .mockResolvedValueOnce(paymentState({
        create_state: "created",
        payment_id: paymentId,
        checkout_url: "https://sandbox.payment.bkash.com/?paymentId=sandbox-payment-1",
        provider_expires_at: "2026-11-27T14:00:00.000Z",
        callback_signatures: callbackSignatures,
        start_required: false,
      }));
    checkoutDatabase.recordPaymentCreated.mockResolvedValue(undefined);

    const fetcher = vi.fn(async (request: string | URL | Request, init?: RequestInit) => {
      const url = String(request);
      if (url.endsWith("/tokenized/checkout/token/grant")) {
        return Response.json({
          statusCode: "0000",
          id_token: "test-access-token",
          refresh_token: "test-refresh-token",
          expires_in: 3600,
        });
      }
      if (url.endsWith("/tokenized/checkout/create")) {
        const body = JSON.parse(String(init?.body)) as { callbackURL: string };
        return Response.json({
          statusCode: "0000",
          paymentID: paymentId,
          bkashURL: "https://sandbox.payment.bkash.com/?paymentId=sandbox-payment-1",
          amount: "125.00",
          currency: "BDT",
          intent: "sale",
          merchantInvoiceNumber: orderNumber,
          successCallbackURL: `${body.callbackURL}&paymentID=${paymentId}&status=success&signature=${callbackSignatures.success}`,
          failureCallbackURL: `${body.callbackURL}&paymentID=${paymentId}&status=failure&signature=${callbackSignatures.failure}`,
          cancelledCallbackURL: `${body.callbackURL}&paymentID=${paymentId}&status=cancel&signature=${callbackSignatures.cancel}`,
        });
      }
      throw new Error("Unexpected request URL");
    });
    vi.stubGlobal("fetch", fetcher);

    const service = getBkashPaymentService();
    expect(service).toBeInstanceOf(BkashPaymentService);
    const result = await service.startCheckout(input);

    expect(result).toMatchObject({
      paymentAttemptId: attemptId,
      orderNumber,
      amount: "125.00",
      currency: "BDT",
      redirectUrl: "https://sandbox.payment.bkash.com/?paymentId=sandbox-payment-1",
    });
    expect(checkoutDatabase.createCheckout).toHaveBeenCalledWith(input);
    expect(checkoutDatabase.recordPaymentCreated).toHaveBeenCalledWith({
      attemptId,
      paymentId,
      checkoutUrl: "https://sandbox.payment.bkash.com/?paymentId=sandbox-payment-1",
      callbackSignatures,
    });
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/token/grant",
      "https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/create",
    ]);
  });
});
