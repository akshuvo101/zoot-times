import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/products", () => ({
  getProducts: vi.fn(),
}));

vi.mock("@/lib/bkash/http", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/bkash/http")>(),
  allowCheckoutQuoteRequest: vi.fn(),
}));

import { getProducts } from "@/lib/products";
import { CheckoutError } from "@/lib/bkash/errors";
import { allowCheckoutQuoteRequest } from "@/lib/bkash/http";
import { POST } from "./route";

const mockGetProducts = vi.mocked(getProducts);
const mockAllowCheckoutQuoteRequest = vi.mocked(allowCheckoutQuoteRequest);

afterEach(() => {
  vi.clearAllMocks();
});

beforeEach(() => {
  mockAllowCheckoutQuoteRequest.mockResolvedValue(undefined);
});

describe("checkout quote endpoint", () => {
  process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
  process.env.CHECKOUT_QUOTE_SECRET = "test-checkout-quote-secret-long-enough";

  it("rejects requests from a different origin", async () => {
    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
      },
      body: JSON.stringify({ items: [] }),
    }));

    expect(response.status).toBe(403);
    expect(mockAllowCheckoutQuoteRequest).not.toHaveBeenCalled();
  });

  it("accepts the configured production HTTPS origin with a trailing slash", async () => {
    const previousSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.example/";

    try {
      const response = await POST(new Request("https://shop.example/api/checkout/quote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://shop.example",
        },
        body: JSON.stringify({ items: [] }),
      }));

      expect(response.status).toBe(400);
      expect(mockAllowCheckoutQuoteRequest).toHaveBeenCalledOnce();
      expect(mockGetProducts).not.toHaveBeenCalled();
    } finally {
      if (previousSiteUrl === undefined) {
        delete process.env.NEXT_PUBLIC_SITE_URL;
      } else {
        process.env.NEXT_PUBLIC_SITE_URL = previousSiteUrl;
      }
    }
  });

  it("applies the distributed quote rate limit before reading the catalogue", async () => {
    mockAllowCheckoutQuoteRequest.mockRejectedValueOnce(
      new CheckoutError(429, "checkout_rate_limited")
    );

    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({ items: [] }),
    }));

    expect(response.status).toBe(429);
    expect(mockGetProducts).not.toHaveBeenCalled();
  });

  it("rejects oversized payloads before reading the catalogue", async () => {
    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        items: [{
          product_id: "00000000-0000-4000-8000-000000000001",
          quantity: 1,
          extra: "x".repeat(17_000),
        }],
      }),
    }));

    expect(response.status).toBe(413);
    expect(mockGetProducts).not.toHaveBeenCalled();
  });

  it("rejects non-JSON payloads", async () => {
    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        Origin: "http://localhost:3000",
      },
      body: "not json",
    }));

    expect(response.status).toBe(415);
    expect(mockGetProducts).not.toHaveBeenCalled();
  });

  it("returns unavailable when authoritative catalogue data is demo data", async () => {
    mockGetProducts.mockResolvedValue([{
      id: "00000000-0000-4000-8000-000000000001",
      slug: "demo",
      name: "Demo",
      category: "watches",
      categoryLabel: "Watches",
      description: "Demo",
      fullDescription: "Demo",
      price: 100,
      isDemo: true,
      isFeatured: false,
      image: "https://images.unsplash.com/test",
      images: ["https://images.unsplash.com/test", "https://images.unsplash.com/test", "https://images.unsplash.com/test"],
      stock: 1,
    }]);

    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        items: [{ product_id: "00000000-0000-4000-8000-000000000001", quantity: 1 }],
      }),
    }));
    expect(response.status).toBe(503);
  });

  it("returns unavailable when database-backed catalogue retrieval fails", async () => {
    mockGetProducts.mockRejectedValue(new Error("database unavailable"));

    const response = await POST(new Request("http://localhost:3000/api/checkout/quote", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        items: [{ product_id: "00000000-0000-4000-8000-000000000001", quantity: 1 }],
      }),
    }));
    expect(response.status).toBe(503);
  });
});
