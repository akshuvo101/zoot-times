import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/products";
import { calculateCheckoutQuote } from "@/lib/checkout-pricing";

const { createCodOrder, getProducts } = vi.hoisted(() => ({
  createCodOrder: vi.fn(),
  getProducts: vi.fn(),
}));

vi.mock("@/lib/bkash/database", () => ({
  checkoutDatabase: {
    createCodOrder,
  },
}));

vi.mock("@/lib/products", () => ({
  getProducts,
}));

vi.mock("@/lib/bkash/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bkash/http")>("@/lib/bkash/http");
  return {
    ...actual,
    verifySameOrigin: vi.fn(),
    allowCheckoutRequest: vi.fn(),
  };
});

import { POST } from "./route";

const product: Product = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "test-watch",
  name: "Test Watch",
  category: "watches",
  categoryLabel: "Watches",
  description: "Test",
  fullDescription: "Test",
  price: 1250,
  isFeatured: false,
  image: "https://images.unsplash.com/test",
  images: [
    "https://images.unsplash.com/test",
    "https://images.unsplash.com/test",
    "https://images.unsplash.com/test",
  ],
  stock: 5,
};

function request(paymentMethod: "cod" | "bkash", clientPrice = product.price) {
  const items = [{
    product_id: product.id,
    quantity: 1,
    clientPrice,
    clientStock: product.stock,
  }];
  const quote = calculateCheckoutQuote([product], items);

  return new Request("https://store.example/api/checkout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://store.example",
    },
    body: JSON.stringify({
      items,
      customer: {
        name: "Test Customer",
        phone: "01712345678",
      },
      shippingAddress: {
        address: "House 10, Road 5",
        city: "Dhaka",
      },
      idempotencyKey: "00000000-0000-4000-8000-000000000002",
      quoteToken: quote.quoteToken,
      paymentMethod,
    }),
  });
}

describe("checkout order endpoint", () => {
  beforeEach(() => {
    vi.stubEnv("CHECKOUT_QUOTE_SECRET", "test-checkout-quote-secret-long-enough");
    getProducts.mockResolvedValue([product]);
    createCodOrder.mockResolvedValue({
      orderId: "00000000-0000-4000-8000-000000000003",
      orderNumber: "ZT-TEST-0001",
      amount: "1250.00",
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("creates COD orders using the verified database price", async () => {
    const response = await POST(request("cod", 1));

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      orderNumber: "ZT-TEST-0001",
      paymentMethod: "cod",
    });
    expect(createCodOrder).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: "cod" }),
      [{
        product_id: product.id,
        quantity: 1,
        expected_unit_price: "1250.00",
      }]
    );
  });

  it("rejects bKash without creating or starting a payment", async () => {
    const response = await POST(request("bkash"));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "bkash_coming_soon",
      error: "bKash payment is coming soon. Please choose Cash on Delivery.",
    });
    expect(getProducts).not.toHaveBeenCalled();
    expect(createCodOrder).not.toHaveBeenCalled();
  });
});
