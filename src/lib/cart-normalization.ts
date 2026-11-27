import type { Product } from "./products";

export type StoredCartLine = {
  product?: unknown;
  productId?: unknown;
  quantity?: unknown;
};

export type NormalizedCartLine = {
  product: Product;
  quantity: number;
};

export function normalizeCartQuantity(value: unknown): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) return null;
  return value;
}

export function normalizeStoredCart(
  parsed: unknown,
  fallbackProducts: Product[]
): NormalizedCartLine[] {
  if (!Array.isArray(parsed)) return [];

  const normalized = new Map<string, NormalizedCartLine>();

  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const line = entry as StoredCartLine;
    const quantity = normalizeCartQuantity(line.quantity);
    if (quantity === null) continue;

    let storedId: string | null = null;
    if (typeof line.productId === "string") {
      storedId = line.productId;
    } else if (line.product && typeof line.product === "object") {
      const candidate = line.product as { id?: unknown };
      if (typeof candidate.id === "string") storedId = candidate.id;
    }
    if (!storedId) continue;

    const product = fallbackProducts.find((item) =>
      item.id === storedId &&
      item.isDemo !== true &&
      typeof item.name === "string" &&
      typeof item.slug === "string" &&
      Number.isFinite(item.price) &&
      item.price > 0 &&
      Number.isInteger(item.stock) &&
      item.stock >= 0
    );
    if (!product || product.stock < 1) continue;

    const normalizedQuantity = Math.min(quantity, product.stock);
    const existing = normalized.get(product.id);
    normalized.set(product.id, {
      product,
      quantity: existing
        ? Math.min(existing.quantity + normalizedQuantity, product.stock)
        : normalizedQuantity,
    });
  }

  return Array.from(normalized.values());
}
