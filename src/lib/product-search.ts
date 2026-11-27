import type { Product } from "./products";

export function filterProductsBySearch(products: Product[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return products;
  return products.filter((product) =>
    [product.name, product.description, product.fullDescription]
      .some((value) => value.toLowerCase().includes(normalized))
  );
}

export function getNextSearchIndex(
  current: number,
  direction: "next" | "previous",
  resultCount: number
) {
  if (resultCount < 1) return -1;
  if (current < 0) return direction === "next" ? 0 : resultCount - 1;
  if (direction === "next") return (current + 1) % resultCount;
  return (current - 1 + resultCount) % resultCount;
}

export function getVisibleSearchResults(
  products: import("./products").Product[],
  query: string,
  limit = 8
) {
  return filterProductsBySearch(products, query).slice(0, limit);
}
