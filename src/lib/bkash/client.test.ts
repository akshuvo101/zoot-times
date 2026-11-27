import { describe, expect, it, vi } from "vitest";
import type { BkashConfig } from "./config";
import { BkashClient } from "./client";
import { BkashTokenManager } from "./token-manager";

const config: BkashConfig = {
  environment: "sandbox",
  apiRoot: new URL("https://tokenized.sandbox.bka.sh/v1.2.0-beta"),
  appKey: "test-app-key",
  appSecret: "test-app-secret",
  username: "test-user",
  password: "test-password",
  siteUrl: new URL("https://shop.example"),
};

function ok(data: unknown) {
  return new Response(JSON.stringify(data), { status: 200 });
}

describe("BkashClient v1.2.0-beta", () => {
  it.each([
    ["Create Payment", "create", 400, "bkash_create_rejected"],
    ["Execute Payment", "execute", 500, "bkash_payment_outcome_uncertain"],
    ["Query Payment", "payment/status", 503, "bkash_query_unavailable"],
  ] as const)("maps %s provider errors to safe codes", async (_label, path, status, safeCode) => {
    let paymentRequest = false;
    const fetcher: typeof fetch = async (input) => {
      if (String(input).endsWith("/token/grant")) {
        return ok({ statusCode: "0000", id_token: "token", refresh_token: "refresh", expires_in: 3600 });
      }
      paymentRequest = true;
      return new Response(JSON.stringify({
        errorCode: "PRIVATE_PROVIDER_DETAIL",
        errorMessage: "PRIVATE_PROVIDER_DETAIL",
      }), { status });
    };
    const client = new BkashClient(config, new BkashTokenManager(config, fetcher), fetcher);

    const request = path === "create"
      ? client.createPayment({
          amount: "102.50",
          orderNumber: "ZT-TEST-1",
          callbackUrl: "https://shop.example/api/bkash/callback",
        })
      : path === "execute"
        ? client.executePayment("payment-1")
        : client.queryPayment("payment-1");

    await expect(request).rejects.toMatchObject({
      safeCode,
      message: safeCode,
    });
    expect(paymentRequest).toBe(true);
  });

  it("uses the documented URL-based Create Payment contract", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input).endsWith("/tokenized/checkout/token/grant")) {
        return ok({ statusCode: "0000", id_token: "token", refresh_token: "refresh", expires_in: 3600 });
      }
      return ok({ statusCode: "0000", paymentID: "payment-1" });
    });
    const tokens = new BkashTokenManager(config, fetcher);
    const client = new BkashClient(config, tokens, fetcher);

    await client.createPayment({
      amount: "102.50",
      orderNumber: "ZT-20261124-0000000001",
      callbackUrl: "https://shop.example/api/bkash/callback?version=v1.2.0-beta&product=checkout",
    });

    expect(calls[1].url).toBe("https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/create");
    expect(calls[1].init?.headers).toMatchObject({
      Authorization: "token",
      "X-App-Key": "test-app-key",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      mode: "0011",
      payerReference: "ZT-20261124-0000000001",
      callbackURL: "https://shop.example/api/bkash/callback?version=v1.2.0-beta&product=checkout",
      amount: "102.50",
      currency: "BDT",
      intent: "sale",
      merchantInvoiceNumber: "ZT-20261124-0000000001",
    });
  });

  it("executes and queries using v1.2.0-beta paymentID fields and routes", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input).endsWith("/token/grant")) {
        return ok({ statusCode: "0000", id_token: "token", refresh_token: "refresh", expires_in: 3600 });
      }
      return ok({ statusCode: "0000", paymentID: "payment-1" });
    });
    const client = new BkashClient(config, new BkashTokenManager(config, fetcher), fetcher);

    await client.executePayment("payment-1");
    await client.queryPayment("payment-1");

    expect(calls[1].url).toBe("https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/execute");
    expect(calls[2].url).toBe("https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout/payment/status");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ paymentID: "payment-1" });
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ paymentID: "payment-1" });
  });
});
