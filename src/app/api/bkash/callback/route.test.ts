import { afterEach, describe, expect, it, vi } from "vitest";

const { handleCallback } = vi.hoisted(() => ({
  handleCallback: vi.fn(),
}));

vi.mock("@/lib/bkash/runtime", () => ({
  getBkashPaymentService: () => ({ handleCallback }),
}));

import { GET } from "./route";

const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

describe("bKash callback route", () => {
  afterEach(() => {
    vi.clearAllMocks();
    if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  });

  it("does not pass callbacks with duplicate or missing fields to payment processing", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.example";

    const response = await GET(new Request(
      "https://shop.example/api/bkash/callback?paymentID=payment-1&paymentID=payment-2&status=success&signature=test"
    ));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://shop.example/checkout?payment=pending");
    expect(handleCallback).not.toHaveBeenCalled();
  });

  it("forwards a structurally valid callback without treating its status as proof of payment", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.example";
    handleCallback.mockResolvedValue("pending");

    const response = await GET(new Request(
      "https://shop.example/api/bkash/callback?paymentID=payment-1&status=success&signature=signed&version=v1.2.0-beta&product=checkout"
    ));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://shop.example/checkout?payment=pending");
    expect(handleCallback).toHaveBeenCalledWith({
      paymentId: "payment-1",
      status: "success",
      signature: "signed",
    });
  });
});
