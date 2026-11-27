import type {
  PaymentInitiation,
  PaymentQueryResult,
  PaymentRedirect,
} from "./types";

export type ProviderCapabilities = {
  name: "mock" | "bkash";
  allowsProduction: boolean;
  supportsCallbacks: boolean;
};

export interface PaymentProvider {
  readonly capabilities: ProviderCapabilities;
  initiate(input: PaymentInitiation): Promise<PaymentRedirect>;
  query(paymentId: string): Promise<PaymentQueryResult>;
  execute(paymentId: string): Promise<PaymentQueryResult>;
  handleCallback(paymentId: string, status: string): Promise<PaymentQueryResult>;
}
