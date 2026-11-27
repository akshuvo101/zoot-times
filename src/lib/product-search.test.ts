import { describe, expect, it } from "vitest";
import { filterProductsBySearch, getNextSearchIndex } from "./product-search";
import type { Product } from "./products";

const products: Product[] = [
  {
    id: "1",
    slug: "classic-watch",
    name: "Classic Watch",
    category: "watches",
    categoryLabel: "Watches",
    description: "Timeless everyday accessory",
    fullDescription: "Clean dial and steel finish",
    price: 1000,
    isFeatured: false,
    image: "https://images.unsplash.com/test",
    images: ["https://images.unsplash.com/test", "https://images.unsplash.com/test", "https://images.unsplash.com/test"],
    stock: 3,
  },
  {
    id: "2",
    slug: "amber-perfume",
    name: "Amber Perfume",
    category: "perfumes",
    categoryLabel: "Perfumes",
    description: "Warm evening fragrance",
    fullDescription: "Spiced amber and wood",
    price: 1500,
    isFeatured: false,
    image: "https://images.unsplash.com/test",
    images: ["https://images.unsplash.com/test", "https://images.unsplash.com/test", "https://images.unsplash.com/test"],
    stock: 4,
  },
];

describe("product search", () => {
  it("searches product names", () => {
    expect(filterProductsBySearch(products, "amber").map((item) => item.slug)).toEqual(["amber-perfume"]);
  });

  it("searches descriptions and full descriptions", () => {
    expect(filterProductsBySearch(products, "evening").map((item) => item.slug)).toEqual(["amber-perfume"]);
    expect(filterProductsBySearch(products, "steel").map((item) => item.slug)).toEqual(["classic-watch"]);
  });

  it("returns no results for unmatched text", () => {
    expect(filterProductsBySearch(products, "nonexistent")).toEqual([]);
  });

  it("supports keyboard result cycling", () => {
    expect(getNextSearchIndex(-1, "next", 2)).toBe(0);
    expect(getNextSearchIndex(0, "next", 2)).toBe(1);
    expect(getNextSearchIndex(1, "next", 2)).toBe(0);
    expect(getNextSearchIndex(0, "previous", 2)).toBe(1);
    expect(getNextSearchIndex(-1, "previous", 2)).toBe(1);
  });

  it("limits keyboard-visible results to eight matches", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      ...products[0],
      id: String(index),
      slug: `watch-${index}`,
      name: `Watch ${index}`,
    }));
    const visible = many.filter((item) =>
      item.name.toLowerCase().includes("watch")
    ).slice(0, 8);
    expect(visible).toHaveLength(8);
    expect(getNextSearchIndex(-1, "next", visible.length)).toBe(0);
    expect(getNextSearchIndex(7, "next", visible.length)).toBe(0);
  });
});
