import type { PaymentProvider } from "../../payment-provider";
import type {
  PaymentQueryResult,
  PaymentRedirect,
} from "../../types";

export class BkashPaymentProvider implements PaymentProvider {
  readonly capabilities = {
    name: "bkash" as const,
    allowsProduction: true,
    supportsCallbacks: true,
  };

  async initiate(): Promise<PaymentRedirect> {
    throw new Error("bKash API integration is pending merchant API configuration.");
  }

  async query(): Promise<PaymentQueryResult> {
    throw new Error("bKash API integration is pending merchant API configuration.");
  }

  async execute(): Promise<PaymentQueryResult> {
    throw new Error("bKash API integration is pending merchant API configuration.");
  }

  async handleCallback(): Promise<PaymentQueryResult> {
    throw new Error("bKash API integration is pending merchant API configuration.");
  }
}
