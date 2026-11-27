import { randomUUID } from "node:crypto";
import type { BkashGateway } from "./client";
import type {
  BkashAttempt,
  CheckoutDatabase,
  CheckoutInput,
  PaymentState,
  ReconciliationAttempt,
} from "./database";
import { BkashError, CheckoutError } from "./errors";
import {
  verifiedCompletedPayment,
  verifiedInitiatedPayment,
  verifyCallbackSignature,
  verifyCreateResponse,
  verifiedTerminalPayment,
  type CallbackStatus,
} from "./payment-verification";

export type CheckoutResult = {
  paymentAttemptId: string;
  orderNumber: string;
  amount: string;
  currency: "BDT";
  redirectUrl: string;
  expiresAt: string;
};

export type CallbackResult = "success" | "failed" | "pending" | "invalid";

export class BkashPaymentService {
  constructor(
    private readonly database: CheckoutDatabase,
    private readonly bkash: BkashGateway,
    private readonly siteUrl: URL
  ) {}

  async startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const attemptId = await this.database.createCheckout(input);
    const state = await this.database.startPaymentCreation(attemptId);
    this.assertPending(state);

    if (state.create_state === "created" && state.checkout_url) {
      return this.checkoutResult(state, state.checkout_url);
    }
    if (!state.start_required) {
      if (state.create_state === "uncertain" || state.create_state === "creating") {
        throw new CheckoutError(409, "checkout_payment_creation_pending");
      }
      throw new CheckoutError(409, "checkout_attempt_unavailable");
    }

    const callbackUrl = new URL(
      "/api/bkash/callback?version=v1.2.0-beta&product=checkout",
      this.siteUrl
    ).toString();

    try {
      const response = await this.bkash.createPayment({
        amount: state.expected_amount,
        orderNumber: state.order_number,
        callbackUrl,
      });
      const validated = verifyCreateResponse(response, {
        amount: state.expected_amount,
        orderNumber: state.order_number,
        callbackUrl,
      });

      await this.database.recordPaymentCreated({
        attemptId,
        paymentId: validated.paymentId,
        checkoutUrl: validated.checkoutUrl,
        callbackSignatures: validated.callbackSignatures,
      });
      const savedState = await this.database.startPaymentCreation(attemptId);
      return this.checkoutResult(savedState, validated.checkoutUrl);
    } catch (error) {
      if (error instanceof CheckoutError) {
        await this.database.markCreateUncertain(attemptId);
        throw error;
      }

      if (isDefiniteCreateRejection(error)) {
        await this.database.failPaymentCreation(attemptId);
        throw new CheckoutError(502, "checkout_payment_creation_failed");
      }

      await this.database.markCreateUncertain(attemptId);
      throw new CheckoutError(503, "checkout_payment_creation_uncertain");
    }
  }

  async handleCallback(input: {
    paymentId: string;
    status: CallbackStatus;
    signature: string;
  }): Promise<CallbackResult> {
    const attempt = await this.database.lookupPayment(input.paymentId);
    if (!attempt || attempt.payment_id !== input.paymentId) return "invalid";
    if (!verifyCallbackSignature(input.signature, attempt.callback_signatures[input.status])) {
      return "invalid";
    }

    if (attempt.attempt_status === "succeeded") return "success";
    if (attempt.attempt_status !== "pending") return "failed";

    const query = await this.queryPayment(input.paymentId);
    if (!query) return "pending";

    const querySuccess = verifiedCompletedPayment(query, attempt);
    if (querySuccess) {
      await this.database.settlePayment({
        attemptId: attempt.payment_attempt_id,
        ...querySuccess,
      });
      return "success";
    }
    const terminalStatus = verifiedTerminalPayment(query, attempt);
    if (terminalStatus) {
      const callbackTerminalStatus = input.status === "cancel"
        ? "cancelled"
        : terminalStatus;
      const released = await this.database.releaseVerifiedAttempt(
        attempt.payment_attempt_id,
        input.paymentId,
        callbackTerminalStatus
      );
      if (released) return "failed";
      const current = await this.database.lookupPayment(input.paymentId);
      return current?.attempt_status === "succeeded"
        ? "success"
        : current?.attempt_status === "failed" || current?.attempt_status === "cancelled"
          ? "failed"
          : "pending";
    }
    if (!verifiedInitiatedPayment(query, attempt)) return "pending";

    if (input.status !== "success") {
      if (attempt.execute_state === "ready") {
        const released = await this.database.releaseVerifiedAttempt(
          attempt.payment_attempt_id,
          input.paymentId,
          input.status === "cancel" ? "cancelled" : "failed"
        );
        if (released) return "failed";
        const current = await this.database.lookupPayment(input.paymentId);
        return current?.attempt_status === "succeeded" ? "success" : "pending";
      }
      return "pending";
    }

    if (attempt.execute_state === "ready") {
      try {
        await this.bkash.ensureToken();
      } catch {
        return "pending";
      }

      const claimed = await this.database.claimPaymentExecution(
        attempt.payment_attempt_id,
        input.paymentId
      );
      if (claimed) {
        let execution: Awaited<ReturnType<BkashGateway["executePayment"]>> | null = null;
        try {
          execution = await this.bkash.executePayment(input.paymentId);
        } catch {
          await this.database.markExecutionUncertain(
            attempt.payment_attempt_id,
            input.paymentId
          );
        }
        if (execution) {
          const executedPayment = verifiedCompletedPayment(execution, attempt);
          if (executedPayment) {
            await this.database.settlePayment({
              attemptId: attempt.payment_attempt_id,
              ...executedPayment,
            });
            return "success";
          }
          await this.database.markExecutionUncertain(
            attempt.payment_attempt_id,
            input.paymentId
          );
        }
      }
    }

    const reconciled = await this.queryPayment(input.paymentId);
    if (!reconciled) return "pending";
    const reconciledPayment = verifiedCompletedPayment(reconciled, attempt);
    if (!reconciledPayment) return "pending";

    await this.database.settlePayment({
      attemptId: attempt.payment_attempt_id,
      ...reconciledPayment,
    });
    return "success";
  }

  async reconcile(batchSize = 25) {
    const attempts = await this.database.claimReconciliation(batchSize);
    let settled = 0;
    let released = 0;
    let deferred = 0;

    for (const attempt of attempts) {
      try {
        const query = await this.bkash.queryPayment(attempt.payment_id);
        const projectedAttempt = reconciliationAsAttempt(attempt);
        const completed = verifiedCompletedPayment(query, projectedAttempt);
        if (completed) {
          await this.database.settlePayment({
            attemptId: attempt.payment_attempt_id,
            ...completed,
          });
          settled += 1;
          continue;
        }

        const terminalStatus = verifiedTerminalPayment(query, projectedAttempt);
        if (terminalStatus) {
          const wasReleased = await this.database.releaseVerifiedAttempt(
            attempt.payment_attempt_id,
            attempt.payment_id,
            terminalStatus
          );
          if (wasReleased) released += 1;
          else deferred += 1;
          continue;
        }

        if (verifiedInitiatedPayment(query, projectedAttempt)) {
          const wasReleased = await this.database.releaseVerifiedAttempt(
            attempt.payment_attempt_id,
            attempt.payment_id,
            "expired"
          );
          if (wasReleased) released += 1;
          else deferred += 1;
          continue;
        }
      } catch {
        await this.database.deferReconciliation(
          attempt.payment_attempt_id,
          attempt.payment_id
        );
        deferred += 1;
        continue;
      }

      await this.database.deferReconciliation(
        attempt.payment_attempt_id,
        attempt.payment_id
      );
      deferred += 1;
    }

    return { checked: attempts.length, settled, released, deferred };
  }

  private async queryPayment(paymentId: string) {
    try {
      return await this.bkash.queryPayment(paymentId);
    } catch {
      return null;
    }
  }

  private assertPending(state: PaymentState) {
    if (state.status !== "pending") {
      throw new CheckoutError(409, "checkout_attempt_unavailable");
    }
  }

  private checkoutResult(state: PaymentState, redirectUrl: string): CheckoutResult {
    return {
      paymentAttemptId: state.payment_attempt_id,
      orderNumber: state.order_number,
      amount: state.expected_amount,
      currency: "BDT",
      redirectUrl,
      expiresAt: state.provider_expires_at ?? state.expires_at,
    };
  }
}

export function createIdempotencyKey() {
  return randomUUID();
}

function isDefiniteCreateRejection(error: unknown) {
  return error instanceof BkashError &&
    (error.kind === "rejected" || error.kind === "authentication");
}

function reconciliationAsAttempt(attempt: ReconciliationAttempt): BkashAttempt {
  return {
    payment_attempt_id: attempt.payment_attempt_id,
    order_id: attempt.order_id,
    order_number: attempt.order_number,
    expected_amount: attempt.expected_amount,
    currency: attempt.currency,
    attempt_status: "pending",
    payment_id: attempt.payment_id,
    transaction_id: null,
    create_state: "created",
    execute_state: attempt.execute_state,
    provider_expires_at: attempt.provider_expires_at,
    callback_signatures: {},
  };
}
