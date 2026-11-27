export type PaymentCurrency = "BDT";
export type PaymentStatus =
  | "pending"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired"
  | "uncertain";

export type PaymentInitiation = {
  attemptId: string;
  orderNumber: string;
  amount: string;
  currency: PaymentCurrency;
  mockOutcome?: "success" | "failure" | "cancel" | "timeout";
};

export type PaymentRedirect = {
  paymentId: string;
  redirectUrl: string | null;
  expiresAt: string;
  mockOnly: boolean;
};

export type VerifiedPayment = {
  paymentId: string;
  transactionId: string;
  amount: string;
  currency: PaymentCurrency;
  invoice: string;
  provider: "bkash" | "mock";
};

export type PaymentQueryResult =
  | { status: "succeeded"; payment: VerifiedPayment }
  | { status: "failed" | "cancelled" | "expired" | "initiated" | "uncertain" };
