import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BkashGateway, BkashCreateResponse, BkashPaymentResponse } from "./client";
import type {
  BkashAttempt,
  CheckoutDatabase,
  CheckoutInput,
  PaymentState,
  ReconciliationAttempt,
} from "./database";
import { BkashError, CheckoutError } from "./errors";
import { BkashPaymentService } from "./payment-service";

const attemptId = "00000000-0000-4000-8000-000000000001";
const orderId = "00000000-0000-4000-8000-000000000002";
const orderNumber = "ZT-20261124-0000000001";
const paymentId = "payment-1";
const checkoutUrl = "https://sandbox.payment.bkash.com/?paymentId=payment-1&hash=abc";

const input: CheckoutInput = {
  items: [{ product_id: orderId, quantity: 1 }],
  customerName: "Test Customer",
  customerEmail: null,
  customerPhone: null,
  shippingAddress: { city: "Dhaka" },
  idempotencyKey: "00000000-0000-4000-8000-000000000003",
  quoteToken: "test.quote.token",
};

const successSignature = "success-signature";
const failureSignature = "failure-signature";
const cancelSignature = "cancel-signature";

function state(overrides: Partial<PaymentState> = {}): PaymentState {
  return {
    payment_attempt_id: attemptId,
    order_id: orderId,
    order_number: orderNumber,
    expected_amount: "102.50",
    currency: "BDT",
    status: "pending",
    expires_at: "2026-11-24T08:30:00.000Z",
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

function attempt(overrides: Partial<BkashAttempt> = {}): BkashAttempt {
  return {
    payment_attempt_id: attemptId,
    order_id: orderId,
    order_number: orderNumber,
    expected_amount: "102.50",
    currency: "BDT",
    attempt_status: "pending",
    payment_id: paymentId,
    transaction_id: null,
    create_state: "created",
    execute_state: "ready",
    provider_expires_at: "2026-11-25T09:00:00.000Z",
    callback_signatures: {
      success: successSignature,
      failure: failureSignature,
      cancel: cancelSignature,
    },
    ...overrides,
  };
}

function createResponse(): BkashCreateResponse {
  const callback = "https://shop.example/api/bkash/callback?version=v1.2.0-beta&product=checkout";
  return {
    statusCode: "0000",
    paymentID: paymentId,
    bkashURL: checkoutUrl,
    amount: "102.50",
    currency: "BDT",
    intent: "sale",
    merchantInvoiceNumber: orderNumber,
    successCallbackURL: `${callback}&paymentID=${paymentId}&status=success&signature=${successSignature}`,
    failureCallbackURL: `${callback}&paymentID=${paymentId}&status=failure&signature=${failureSignature}`,
    cancelledCallbackURL: `${callback}&paymentID=${paymentId}&status=cancel&signature=${cancelSignature}`,
  };
}

const initiated: BkashPaymentResponse = {
  paymentID: paymentId,
  transactionStatus: "Initiated",
  amount: "102.50",
  currency: "BDT",
  intent: "sale",
  merchantInvoice: orderNumber,
  payerReference: orderNumber,
  mode: "0011",
};

const completed: BkashPaymentResponse = {
  paymentID: paymentId,
  trxID: "trx-1",
  transactionStatus: "Completed",
  amount: "102.50",
  currency: "BDT",
  intent: "sale",
  merchantInvoiceNumber: orderNumber,
  payerReference: orderNumber,
};

function harness(options: {
  initialAttempt?: BkashAttempt;
  startState?: PaymentState;
  createError?: Error;
  queryResponses?: BkashPaymentResponse[];
  executeResponse?: BkashPaymentResponse;
  executeError?: Error;
  reconciliation?: ReconciliationAttempt[];
} = {}) {
  let currentState = options.startState ?? state();
  let currentAttempt = options.initialAttempt ?? attempt();

  const database: CheckoutDatabase = {
    consumeRateLimit: vi.fn(async () => true),
    createCheckout: vi.fn(async () => attemptId),
    createCodOrder: vi.fn(async () => ({ orderId: "00000000-0000-4000-8000-000000000001", orderNumber: "ZT-TEST", amount: "10.00" })),
    startPaymentCreation: vi.fn(async () => ({ ...currentState })),
    recordPaymentCreated: vi.fn(async () => {
      currentState = state({
        create_state: "created",
        execute_state: "ready",
        payment_id: paymentId,
        checkout_url: checkoutUrl,
        provider_expires_at: "2026-11-25T09:00:00.000Z",
        callback_signatures: {
          success: successSignature,
          failure: failureSignature,
          cancel: cancelSignature,
        },
        start_required: false,
      });
    }),
    markCreateUncertain: vi.fn(async () => {
      currentState = state({ create_state: "uncertain", start_required: false });
    }),
    failPaymentCreation: vi.fn(async () => undefined),
    lookupPayment: vi.fn(async () => ({ ...currentAttempt })),
    claimPaymentExecution: vi.fn(async () => true),
    markExecutionUncertain: vi.fn(async () => {
      currentAttempt = { ...currentAttempt, execute_state: "uncertain" };
    }),
    settlePayment: vi.fn(async () => {
      currentAttempt = { ...currentAttempt, attempt_status: "succeeded", execute_state: "completed" };
    }),
    releaseVerifiedAttempt: vi.fn(async (_id, _paymentId, status) => {
      currentAttempt = { ...currentAttempt, attempt_status: status };
      return true;
    }),
    claimReconciliation: vi.fn(async () => options.reconciliation ?? []),
    deferReconciliation: vi.fn(async () => undefined),
  };

  const queries = [...(options.queryResponses ?? [])];
  const gateway: BkashGateway = {
    createPayment: vi.fn(async () => {
      if (options.createError) throw options.createError;
      return createResponse();
    }),
    ensureToken: vi.fn(async () => undefined),
    executePayment: vi.fn(async () => {
      if (options.executeError) throw options.executeError;
      return options.executeResponse ?? completed;
    }),
    queryPayment: vi.fn(async () => queries.shift() ?? initiated),
  };

  return {
    service: new BkashPaymentService(database, gateway, new URL("https://shop.example")),
    database,
    gateway,
  };
}

describe("BkashPaymentService", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("creates one URL-based payment using the database amount and returns the saved URL", async () => {
    const { service, database, gateway } = harness();
    const result = await service.startCheckout(input);

    expect(result).toMatchObject({
      paymentAttemptId: attemptId,
      orderNumber,
      amount: "102.50",
      currency: "BDT",
      redirectUrl: checkoutUrl,
    });
    expect(gateway.createPayment).toHaveBeenCalledWith({
      amount: "102.50",
      orderNumber,
      callbackUrl: "https://shop.example/api/bkash/callback?version=v1.2.0-beta&product=checkout",
    });
    expect(database.recordPaymentCreated).toHaveBeenCalledOnce();
  });

  it("does not retry or release stock when Create Payment has an uncertain outcome", async () => {
    const { service, database, gateway } = harness({
      createError: new BkashError("uncertain", "bkash_payment_outcome_uncertain"),
    });

    await expect(service.startCheckout(input)).rejects.toMatchObject<Partial<CheckoutError>>({
      status: 503,
      safeCode: "checkout_payment_creation_uncertain",
    });
    expect(database.markCreateUncertain).toHaveBeenCalledWith(attemptId);
    expect(database.failPaymentCreation).not.toHaveBeenCalled();
    expect(gateway.createPayment).toHaveBeenCalledOnce();
  });

  it("releases the reservation after a definite Create Payment rejection", async () => {
    const { service, database } = harness({
      createError: new BkashError("rejected", "bkash_create_rejected"),
    });

    await expect(service.startCheckout(input)).rejects.toMatchObject({ status: 502 });
    expect(database.failPaymentCreation).toHaveBeenCalledWith(attemptId);
    expect(database.markCreateUncertain).not.toHaveBeenCalled();
  });

  it("executes a successful callback only after Query Payment and settles verified fields", async () => {
    const { service, database, gateway } = harness({ queryResponses: [initiated] });

    await expect(service.handleCallback({
      paymentId,
      status: "success",
      signature: successSignature,
    })).resolves.toBe("success");
    expect(gateway.queryPayment).toHaveBeenCalledOnce();
    expect(gateway.executePayment).toHaveBeenCalledWith(paymentId);
    expect(database.settlePayment).toHaveBeenCalledWith({
      attemptId,
      paymentId,
      transactionId: "trx-1",
      amount: "102.50",
      currency: "BDT",
      invoice: orderNumber,
    });
  });

  it("does not execute or release after an uncertain Execute Payment", async () => {
    const { service, database } = harness({
      queryResponses: [initiated, initiated],
      executeError: new BkashError("uncertain", "bkash_payment_outcome_uncertain"),
    });

    await expect(service.handleCallback({
      paymentId,
      status: "success",
      signature: successSignature,
    })).resolves.toBe("pending");
    expect(database.markExecutionUncertain).toHaveBeenCalledWith(attemptId, paymentId);
    expect(database.releaseVerifiedAttempt).not.toHaveBeenCalled();
    expect(database.settlePayment).not.toHaveBeenCalled();
  });

  it.each([
    ["amount", { amount: "102.49" }],
    ["currency", { currency: "USD" }],
  ])("keeps a callback pending when Query Payment reports a mismatched %s", async (_field, mismatch) => {
    const { service, database, gateway } = harness({
      queryResponses: [{ ...completed, ...mismatch }],
    });

    await expect(service.handleCallback({
      paymentId,
      status: "success",
      signature: successSignature,
    })).resolves.toBe("pending");
    expect(gateway.executePayment).not.toHaveBeenCalled();
    expect(database.settlePayment).not.toHaveBeenCalled();
  });

  it("does not settle an Execute Payment response with a mismatched amount or currency", async () => {
    const { service, database } = harness({
      queryResponses: [initiated, initiated],
      executeResponse: { ...completed, amount: "102.49", currency: "USD" },
    });

    await expect(service.handleCallback({
      paymentId,
      status: "success",
      signature: successSignature,
    })).resolves.toBe("pending");
    expect(database.markExecutionUncertain).toHaveBeenCalledWith(attemptId, paymentId);
    expect(database.settlePayment).not.toHaveBeenCalled();
    expect(database.releaseVerifiedAttempt).not.toHaveBeenCalled();
  });

  it("queries before releasing a signed cancellation callback", async () => {
    const { service, database, gateway } = harness({ queryResponses: [initiated] });

    await expect(service.handleCallback({
      paymentId,
      status: "cancel",
      signature: cancelSignature,
    })).resolves.toBe("failed");
    expect(gateway.executePayment).not.toHaveBeenCalled();
    expect(database.releaseVerifiedAttempt).toHaveBeenCalledWith(attemptId, paymentId, "cancelled");
  });

  it("ignores forged callbacks and makes duplicate successful callbacks idempotent", async () => {
    const forged = harness();
    await expect(forged.service.handleCallback({
      paymentId,
      status: "success",
      signature: "forged",
    })).resolves.toBe("invalid");
    expect(forged.gateway.queryPayment).not.toHaveBeenCalled();

    const duplicate = harness({ initialAttempt: attempt({ attempt_status: "succeeded" }) });
    await expect(duplicate.service.handleCallback({
      paymentId,
      status: "success",
      signature: successSignature,
    })).resolves.toBe("success");
    expect(duplicate.gateway.queryPayment).not.toHaveBeenCalled();
    expect(duplicate.database.settlePayment).not.toHaveBeenCalled();
  });

  it("treats a sequential duplicate successful callback as idempotent", async () => {
    const { service, database, gateway } = harness({ queryResponses: [initiated] });
    const callback = {
      paymentId,
      status: "success" as const,
      signature: successSignature,
    };

    await expect(service.handleCallback(callback)).resolves.toBe("success");
    await expect(service.handleCallback(callback)).resolves.toBe("success");
    expect(gateway.queryPayment).toHaveBeenCalledOnce();
    expect(gateway.executePayment).toHaveBeenCalledOnce();
    expect(database.settlePayment).toHaveBeenCalledOnce();
  });

  it("reconciles an expired provider session before releasing its reservation", async () => {
    const reconciliation: ReconciliationAttempt = {
      payment_attempt_id: attemptId,
      order_id: orderId,
      payment_id: paymentId,
      expected_amount: "102.50",
      currency: "BDT",
      order_number: orderNumber,
      provider_expires_at: "2026-11-23T00:00:00.000Z",
      execute_state: "uncertain",
    };
    const { service, database, gateway } = harness({
      reconciliation: [reconciliation],
      queryResponses: [{
        ...initiated,
        transactionStatus: "Initiated",
        userVerificationStatus: "Incomplete",
      }],
    });

    await expect(service.reconcile()).resolves.toMatchObject({
      checked: 1,
      released: 1,
      settled: 0,
    });
    expect(gateway.queryPayment).toHaveBeenCalledWith(paymentId);
    expect(database.releaseVerifiedAttempt).toHaveBeenCalledWith(attemptId, paymentId, "expired");
  });
});
