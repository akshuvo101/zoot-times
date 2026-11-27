import { timingSafeEqual } from "node:crypto";
import type { BkashCreateResponse, BkashPaymentResponse } from "./client";
import type { BkashAttempt } from "./database";
import { BkashError } from "./errors";

export type CallbackStatus = "success" | "failure" | "cancel";

export type VerifiedPayment = {
  paymentId: string;
  transactionId: string;
  amount: string;
  currency: "BDT";
  invoice: string;
};

function minorUnits(value: unknown): number | null {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^[0-9]{1,10}(?:\.[0-9]{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function paymentIdOf(response: BkashPaymentResponse) {
  const id = response.paymentID ?? response.paymentId;
  return typeof id === "string" ? id : null;
}

function invoiceOf(response: BkashPaymentResponse) {
  const invoice = response.merchantInvoiceNumber ?? response.merchantInvoice;
  return typeof invoice === "string" ? invoice : null;
}

export function verifyCreateResponse(
  response: BkashCreateResponse,
  expected: { amount: string; orderNumber: string; callbackUrl: string }
) {
  if (
    response.statusCode !== "0000" ||
    response.amount === undefined ||
    minorUnits(response.amount) !== minorUnits(expected.amount) ||
    response.currency !== "BDT" ||
    response.intent !== "sale" ||
    response.merchantInvoiceNumber !== expected.orderNumber ||
    typeof response.paymentID !== "string" ||
    response.paymentID.length < 1 ||
    response.paymentID.length > 200
  ) {
    throw new BkashError("uncertain", "bkash_create_response_mismatch");
  }

  const checkoutUrl = parseCheckoutUrl(response.bkashURL);
  const callbackSignatures = parseCallbackSignatures(response, expected.callbackUrl, response.paymentID);
  return { paymentId: response.paymentID, checkoutUrl, callbackSignatures };
}

function parseCheckoutUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 4096) {
    throw new BkashError("uncertain", "bkash_create_response_invalid");
  }
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "sandbox.payment.bkash.com" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    ) {
      throw new Error();
    }
    return url.toString();
  } catch {
    throw new BkashError("uncertain", "bkash_create_response_invalid");
  }
}

function parseCallbackSignatures(
  response: BkashCreateResponse,
  callbackUrl: string,
  paymentId: string
) {
  const expectedBase = new URL(callbackUrl);
  const callbackFields = [
    ["successCallbackURL", "success"],
    ["failureCallbackURL", "failure"],
    ["cancelledCallbackURL", "cancel"],
  ] as const;
  const signatures: Record<string, string> = {};

  for (const [field, status] of callbackFields) {
    const value = response[field];
    if (typeof value !== "string" || value.length > 4096) {
      throw new BkashError("uncertain", "bkash_create_response_invalid");
    }

    try {
      const callback = new URL(value);
      const paymentIds = callback.searchParams.getAll("paymentID");
      const statuses = callback.searchParams.getAll("status");
      const signatureValues = callback.searchParams.getAll("signature");
      const signature = signatureValues[0];
      if (
        callback.origin !== expectedBase.origin ||
        callback.pathname !== expectedBase.pathname ||
        paymentIds.length !== 1 ||
        paymentIds[0] !== paymentId ||
        statuses.length !== 1 ||
        statuses[0] !== status ||
        signatureValues.length !== 1 ||
        !signature ||
        signature.length > 255 ||
        !/^[\x21-\x7e]+$/.test(signature)
      ) {
        throw new Error();
      }
      signatures[status] = signature;
    } catch {
      throw new BkashError("uncertain", "bkash_create_response_invalid");
    }
  }

  return signatures;
}

export function verifyCallbackSignature(
  provided: string,
  expected: string | undefined
) {
  if (
    !expected ||
    provided.length === 0 ||
    provided.length > 255 ||
    expected.length !== provided.length ||
    !/^[\x21-\x7e]+$/.test(provided)
  ) {
    return false;
  }
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  return providedBytes.length === expectedBytes.length &&
    timingSafeEqual(providedBytes, expectedBytes);
}

function validPaymentIdentity(response: BkashPaymentResponse, attempt: BkashAttempt) {
  const amount = minorUnits(response.amount);
  const expectedAmount = minorUnits(attempt.expected_amount);
  const payerReference = response.payerReference;
  const mode = response.mode;
  return paymentIdOf(response) === attempt.payment_id &&
    invoiceOf(response) === attempt.order_number &&
    amount !== null &&
    amount === expectedAmount &&
    response.currency === "BDT" &&
    response.intent === "sale" &&
    (payerReference === undefined || payerReference === attempt.order_number) &&
    (mode === undefined || mode === "0011");
}

export function verifiedCompletedPayment(
  response: BkashPaymentResponse,
  attempt: BkashAttempt
): VerifiedPayment | null {
  if (
    response.transactionStatus !== "Completed" ||
    !validPaymentIdentity(response, attempt) ||
    typeof response.trxID !== "string" ||
    response.trxID.length < 1 ||
    response.trxID.length > 200
  ) {
    return null;
  }

  return {
    paymentId: attempt.payment_id ?? "",
    transactionId: response.trxID,
    amount: attempt.expected_amount,
    currency: "BDT",
    invoice: attempt.order_number,
  };
}

export function verifiedInitiatedPayment(
  response: BkashPaymentResponse,
  attempt: BkashAttempt
) {
  return response.transactionStatus === "Initiated" &&
    validPaymentIdentity(response, attempt);
}

export function verifiedTerminalPayment(
  response: BkashPaymentResponse,
  attempt: BkashAttempt
): "failed" | "cancelled" | null {
  if (!validPaymentIdentity(response, attempt)) return null;
  if (response.transactionStatus === "Failed") return "failed";
  if (
    response.transactionStatus === "Cancelled" ||
    response.transactionStatus === "Canceled"
  ) {
    return "cancelled";
  }
  return null;
}
