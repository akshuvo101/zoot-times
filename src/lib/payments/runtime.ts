import { MockPaymentProvider } from "./providers/mock/mock-provider";
import { BkashPaymentProvider } from "./providers/bkash";
import { isBkashReady } from "./providers/bkash/config";
import { PaymentService, PaymentSettlementGuard } from "./payment-service";

export function getPaymentService(env: Record<string, string | undefined> = process.env) {
  if (env.PAYMENT_PROVIDER === "mock") {
    if (env.NODE_ENV === "production") {
      throw new Error("Mock payment provider is prohibited in production.");
    }
    return new PaymentService(
      new MockPaymentProvider(env),
      new PaymentSettlementGuard(false)
    );
  }

  if (env.PAYMENT_PROVIDER === "bkash" && isBkashReady(env)) {
    return new PaymentService(
      new BkashPaymentProvider(),
      new PaymentSettlementGuard(true)
    );
  }

  throw new Error("Payment provider is disabled or merchant configuration is unavailable.");
}
