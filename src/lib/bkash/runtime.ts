import { BkashClient } from "./client";
import { getBkashConfig, type BkashConfig } from "./config";
import { checkoutDatabase } from "./database";
import { BkashError, CheckoutError } from "./errors";
import { BkashPaymentService } from "./payment-service";
import { getBkashTokenManager } from "./token-manager";

export function getBkashPaymentService() {
  if (process.env.PAYMENT_PROVIDER !== "bkash") {
    throw new CheckoutError(503, "payment_configuration_unavailable");
  }

  let config: BkashConfig;
  try {
    config = getBkashConfig();
  } catch (error) {
    if (error instanceof BkashError && error.kind === "configuration") {
      throw new CheckoutError(503, "payment_configuration_unavailable");
    }
    throw error;
  }

  const gateway = new BkashClient(config, getBkashTokenManager(config));
  return new BkashPaymentService(checkoutDatabase, gateway, config.siteUrl);
}
