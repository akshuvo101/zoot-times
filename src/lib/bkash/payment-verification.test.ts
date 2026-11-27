import { describe, expect, it } from "vitest";
import type { BkashAttempt } from "./database";
import {
  verifiedCompletedPayment,
  verifiedInitiatedPayment,
  verifyCallbackSignature,
  verifyCreateResponse,
} from "./payment-verification";
import { BkashError } from "./errors";

const attempt: BkashAttempt = {
  payment_attempt_id: "00000000-0000-4000-8000-000000000001",
  order_id: "00000000-0000-4000-8000-000000000002",
  order_number: "ZT-20261124-0000000001",
  expected_amount: "102.50",
  currency: "BDT",
  attempt_status: "pending",
  payment_id: "payment-1",
  transaction_id: null,
  create_state: "created",
  execute_state: "ready",
  provider_expires_at: null,
  callback_signatures: {
    success: "success-signature",
    failure: "failure-signature",
    cancel: "cancel-signature",
  },
};

const completed = {
  paymentID: "payment-1",
  trxID: "trx-1",
  transactionStatus: "Completed",
  amount: "102.50",
  currency: "BDT",
  intent: "sale",
  merchantInvoiceNumber: attempt.order_number,
  payerReference: attempt.order_number,
};

describe("bKash response verification", () => {
  it("accepts a completed payment only when all trusted order fields match", () => {
    expect(verifiedCompletedPayment(completed, attempt)).toEqual({
      paymentId: "payment-1",
      transactionId: "trx-1",
      amount: "102.50",
      currency: "BDT",
      invoice: attempt.order_number,
    });
  });

  it.each([
    ["amount", { ...completed, amount: "102.49" }],
    ["currency", { ...completed, currency: "USD" }],
    ["payment id", { ...completed, paymentID: "other-payment" }],
    ["invoice", { ...completed, merchantInvoiceNumber: "other-order" }],
  ])("rejects a completed response with the wrong %s", (_field, response) => {
    expect(verifiedCompletedPayment(response, attempt)).toBeNull();
  });

  it("checks initiated query results before considering a release", () => {
    expect(verifiedInitiatedPayment({
      ...completed,
      transactionStatus: "Initiated",
      trxID: undefined,
    }, attempt)).toBe(true);
    expect(verifiedInitiatedPayment({
      ...completed,
      transactionStatus: "Initiated",
      amount: "102.49",
    }, attempt)).toBe(false);
  });

  it("matches the callback signature and validates Create Payment metadata", () => {
    expect(verifyCallbackSignature("success-signature", "success-signature")).toBe(true);
    expect(verifyCallbackSignature("wrong-signature", "success-signature")).toBe(false);
    expect(verifyCallbackSignature("é", "é")).toBe(false);

    const callback = "https://shop.example/api/bkash/callback?version=v1.2.0-beta&product=checkout";
    expect(verifyCreateResponse({
      statusCode: "0000",
      paymentID: "payment-1",
      bkashURL: "https://sandbox.payment.bkash.com/?paymentId=payment-1&hash=abc",
      amount: "102.50",
      currency: "BDT",
      intent: "sale",
      merchantInvoiceNumber: attempt.order_number,
      successCallbackURL: `${callback}&paymentID=payment-1&status=success&signature=success-signature`,
      failureCallbackURL: `${callback}&paymentID=payment-1&status=failure&signature=failure-signature`,
      cancelledCallbackURL: `${callback}&paymentID=payment-1&status=cancel&signature=cancel-signature`,
    }, {
      amount: "102.50",
      orderNumber: attempt.order_number,
      callbackUrl: callback,
    })).toMatchObject({
      paymentId: "payment-1",
      callbackSignatures: attempt.callback_signatures,
    });

    expect(() => verifyCreateResponse({
      ...completed,
      statusCode: "0000",
      paymentID: "payment-1",
      bkashURL: "https://attacker.example/pay",
    }, {
      amount: "102.50",
      orderNumber: attempt.order_number,
      callbackUrl: callback,
    })).toThrowError(BkashError);
  });
});
