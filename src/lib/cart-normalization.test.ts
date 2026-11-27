import { describe, expect, it } from "vitest";
import { normalizeCartQuantity, normalizeStoredCart } from "./cart-normalization";
import type { Product } from "./products";

const product: Product = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "test-watch",
  name: "Test Watch",
  category: "watches",
  categoryLabel: "Watches",
  description: "Test product",
  fullDescription: "Test watch description",
  price: 1200,
  isFeatured: false,
  image: "https://images.unsplash.com/test",
  images: ["https://images.unsplash.com/test", "https://images.unsplash.com/test", "https://images.unsplash.com/test"],
  stock: 5,
};

describe("cart normalization", () => {
  it("rejects zero, negative, decimal, infinite and malformed quantities", () => {
    expect(normalizeCartQuantity(0)).toBeNull();
    expect(normalizeCartQuantity(-1)).toBeNull();
    expect(normalizeCartQuantity(1.5)).toBeNull();
    expect(normalizeCartQuantity(Infinity)).toBeNull();
    expect(normalizeCartQuantity(NaN)).toBeNull();
    expect(normalizeCartQuantity("2")).toBeNull();
  });

  it("accepts positive integer quantities", () => {
    expect(normalizeCartQuantity(1)).toBe(1);
    expect(normalizeCartQuantity(5)).toBe(5);
  });
  it("deduplicates product entries and combines valid quantities", () => {
    const result = normalizeStoredCart([
      { product, quantity: 2 },
      { product, quantity: 3 },
    ], [product]);
    expect(result).toEqual([{ product, quantity: 5 }]);
  });

  it("caps combined quantities at stock", () => {
    const result = normalizeStoredCart([
      { productId: product.id, quantity: 4 },
      { productId: product.id, quantity: 4 },
    ], [product]);
    expect(result[0].quantity).toBe(5);
  });

  it("rejects malformed entries and invalid quantities", () => {
    expect(normalizeStoredCart([
      null,
      { product, quantity: 0 },
      { product, quantity: 1.5 },
      { product, quantity: "2" },
      { productId: "missing", quantity: 2 },
    ], [product])).toEqual([]);
  });

  it("rejects a quantity below one", () => {
    expect(normalizeStoredCart([
      { product, quantity: -4 },
    ], [product])).toEqual([]);
  });

  it("rejects malformed JSON-level values", () => {
    expect(normalizeStoredCart(null, [product])).toEqual([]);
    expect(normalizeStoredCart({}, [product])).toEqual([]);
  });

  it("removes a stored product absent from the catalogue", () => {
    expect(normalizeStoredCart([
      { productId: "missing-product", quantity: 2 },
    ], [product])).toEqual([]);
  });

  it("ignores tampered price and stock and reconstructs from catalogue data", () => {
    const tamperedStored = {
      ...product,
      price: 1,
      stock: 100,
      name: "Tampered Name",
    };
    expect(normalizeStoredCart([
      { product: tamperedStored, quantity: 2 },
    ], [product])).toEqual([{
      product,
      quantity: 2,
    }]);
  });

  it("rejects malformed product fields", () => {
    expect(normalizeStoredCart([
      { product: { id: product.id, name: "Incomplete" }, quantity: 2 },
    ], [product])).toEqual([{ product, quantity: 2 }]);
    expect(normalizeStoredCart([
      { product: { id: 123, name: "Invalid" }, quantity: 2 },
    ], [product])).toEqual([]);
  });
});
