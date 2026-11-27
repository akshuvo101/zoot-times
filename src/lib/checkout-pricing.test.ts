import { describe, expect, it } from "vitest";
import {
  calculateCheckoutQuote,
  CheckoutQuoteError,
  checkoutQuoteIsStale,
  checkoutQuoteRequiresAcknowledgement,
  verifyCheckoutQuote,
} from "./checkout-pricing";
import type { Product } from "./products";

process.env.CHECKOUT_QUOTE_SECRET = "test-checkout-quote-secret-long-enough";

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

describe("server checkout pricing", () => {
  it("calculates subtotal and total from authoritative prices", () => {
    const quote = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 2,
      clientPrice: 1250,
    }]);
    expect(quote.subtotal).toBe(2500);
    expect(quote.deliveryFee).toBe(0);
    expect(quote.discount).toBe(0);
    expect(quote.total).toBe(2500);
  });

  it("detects changed product prices", () => {
    const quote = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 1,
      clientPrice: 999,
    }]);
    expect(quote.priceChanged).toBe(true);
  });

  it("detects changed stock observations", () => {
    const quote = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 1,
      clientStock: 100,
    }]);
    expect(quote.stockChanged).toBe(true);
  });

  it("rejects unavailable products", () => {
    expect(() => calculateCheckoutQuote([], [{
      product_id: product.id,
      quantity: 1,
    }])).toThrow(CheckoutQuoteError);
  });

  it("rejects quantity above current stock", () => {
    expect(() => calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 6,
    }])).toThrow(CheckoutQuoteError);
  });

  it("rejects zero stock", () => {
    expect(() => calculateCheckoutQuote([{ ...product, stock: 0 }], [{
      product_id: product.id,
      quantity: 1,
    }])).toThrow(CheckoutQuoteError);
  });

  it("rejects invalid and duplicate items", () => {
    expect(() => calculateCheckoutQuote([product], [
      { product_id: product.id, quantity: 1.5 },
    ])).toThrow(CheckoutQuoteError);
    expect(() => calculateCheckoutQuote([product], [
      { product_id: product.id, quantity: 1 },
      { product_id: product.id, quantity: 2 },
    ])).toThrow(CheckoutQuoteError);
  });

  it("rejects stale, tampered and mismatched quotes", () => {
    process.env.CHECKOUT_QUOTE_SECRET = "test-checkout-quote-secret-long-enough";
    const quote = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 2,
    }]);

    expect(() => verifyCheckoutQuote(
      quote.quoteToken,
      [{ product_id: product.id, quantity: 2 }],
      Date.parse(quote.expiresAt) + 1
    )).toThrow(CheckoutQuoteError);

    expect(() => verifyCheckoutQuote(
      `${quote.quoteToken}-tampered`,
      [{ product_id: product.id, quantity: 2 }]
    )).toThrow(CheckoutQuoteError);

    expect(() => verifyCheckoutQuote(
      quote.quoteToken,
      [{ product_id: product.id, quantity: 1 }]
    )).toThrow(CheckoutQuoteError);
  });

  it("requires acknowledgement only for material quote changes", () => {
    process.env.CHECKOUT_QUOTE_SECRET = "test-checkout-quote-secret-long-enough";
    const unchanged = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 1,
      clientPrice: product.price,
      clientStock: product.stock,
    }]);
    expect(checkoutQuoteRequiresAcknowledgement(unchanged)).toBe(false);

    const changed = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 1,
      clientPrice: 999,
    }]);
    expect(checkoutQuoteRequiresAcknowledgement(changed)).toBe(true);
  });

  it("identifies expired quotes", () => {
    process.env.CHECKOUT_QUOTE_SECRET = "test-checkout-quote-secret-long-enough";
    const quote = calculateCheckoutQuote([product], [{
      product_id: product.id,
      quantity: 1,
    }]);
    expect(checkoutQuoteIsStale(quote, Date.parse(quote.expiresAt) + 1)).toBe(true);
  });
});
