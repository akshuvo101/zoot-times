import type { Product } from "./products";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

export type CheckoutQuoteItemInput = {
  product_id: string;
  quantity: number;
  clientPrice?: number;
  clientStock?: number;
};

export type CheckoutQuoteLine = {
  productId: string;
  name: string;
  slug: string;
  image: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  stockAvailable: number;
};

export type CheckoutQuote = {
  currency: "BDT";
  lines: CheckoutQuoteLine[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  priceChanged: boolean;
  stockChanged: boolean;
  quoteId: string;
  expiresAt: string;
  quoteToken: string;
};

export function checkoutQuoteRequiresAcknowledgement(quote: CheckoutQuote) {
  return quote.priceChanged || quote.stockChanged;
}

export function checkoutQuoteIsStale(
  quote: CheckoutQuote,
  now = Date.now()
) {
  return Date.parse(quote.expiresAt) <= now;
}

export type CheckoutQuotePayload = {
  quoteId: string;
  expiresAt: string;
  items: Array<{
    productId: string;
    quantity: number;
    unitPriceMinor: number;
    stockAvailable: number;
  }>;
  subtotalMinor: number;
  deliveryMinor: number;
  discountMinor: number;
  totalMinor: number;
};

export type CheckoutQuoteIssue =
  | { code: "unavailable_product"; productId: string }
  | { code: "insufficient_stock"; productId: string; available: number; requested: number };

export class CheckoutQuoteError extends Error {
  constructor(
    readonly code: "configuration" | "invalid_items" | "unavailable_product" | "insufficient_stock",
    readonly issues: CheckoutQuoteIssue[]
  ) {
    super(code);
  }
}

export function priceToMinorUnits(price: number) {
  if (!Number.isFinite(price) || price < 0) {
    throw new CheckoutQuoteError("invalid_items", []);
  }
  return Math.round(price * 100);
}

export function calculateCheckoutQuote(
  authoritativeProducts: Product[],
  items: CheckoutQuoteItemInput[]
): CheckoutQuote {
  if (items.length < 1 || items.length > 50) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  const quantities = new Map<string, CheckoutQuoteItemInput>();
  for (const item of items) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.product_id) ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 1000
    ) {
      throw new CheckoutQuoteError("invalid_items", []);
    }
    if (quantities.has(item.product_id)) {
      throw new CheckoutQuoteError("invalid_items", []);
    }
    quantities.set(item.product_id, item);
  }

  const lines: CheckoutQuoteLine[] = [];
  const issues: CheckoutQuoteIssue[] = [];
  let subtotal = 0;
  let priceChanged = false;
  let stockChanged = false;

  for (const [productId, item] of quantities) {
    const product = authoritativeProducts.find((candidate) =>
      candidate.id === productId &&
      candidate.isDemo !== true
    );

    if (!product || !Number.isFinite(product.price) || product.price <= 0) {
      issues.push({ code: "unavailable_product", productId });
      continue;
    }
    if (!Number.isInteger(product.stock) || product.stock < 1) {
      issues.push({ code: "unavailable_product", productId });
      continue;
    }
    if (item.quantity > product.stock) {
      issues.push({
        code: "insufficient_stock",
        productId,
        available: product.stock,
        requested: item.quantity,
      });
      continue;
    }

    const unitPrice = priceToMinorUnits(product.price);
    const lineTotal = unitPrice * item.quantity;
    subtotal += lineTotal;

    if (
      typeof item.clientPrice === "number" &&
      Number.isFinite(item.clientPrice) &&
      priceToMinorUnits(item.clientPrice) !== unitPrice
    ) {
      priceChanged = true;
    }
    if (
      typeof item.clientStock === "number" &&
      Number.isFinite(item.clientStock) &&
      Math.trunc(item.clientStock) !== product.stock
    ) {
      stockChanged = true;
    }

    lines.push({
      productId,
      name: product.name,
      slug: product.slug,
      image: product.image,
      quantity: item.quantity,
      unitPrice: unitPrice / 100,
      lineTotal: lineTotal / 100,
      stockAvailable: product.stock,
    });
  }

  if (issues.length > 0) {
    throw new CheckoutQuoteError(
      issues.some((issue) => issue.code === "insufficient_stock")
        ? "insufficient_stock"
        : "unavailable_product",
      issues
    );
  }

  const deliveryFee = 0;
  const discount = 0;
  const total = subtotal + deliveryFee - discount;

  const quoteId = randomUUID();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const payload: CheckoutQuotePayload = {
    quoteId,
    expiresAt,
    items: lines.map((line) => ({
      productId: line.productId,
      quantity: line.quantity,
      unitPriceMinor: priceToMinorUnits(line.unitPrice),
      stockAvailable: authoritativeProducts.find((product) => product.id === line.productId)?.stock ?? 0,
    })),
    subtotalMinor: subtotal,
    deliveryMinor: deliveryFee,
    discountMinor: discount,
    totalMinor: total,
  };
  const secret = process.env.CHECKOUT_QUOTE_SECRET;
  if (!secret || new TextEncoder().encode(secret).byteLength < 32) {
    throw new CheckoutQuoteError("invalid_items", []);
  }
  const payloadEncoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payloadEncoded)
    .digest("base64url");
  const quoteToken = `${payloadEncoded}.${signature}`;

  return {
    currency: "BDT",
    lines,
    subtotal: subtotal / 100,
    deliveryFee: deliveryFee / 100,
    discount: discount / 100,
    total: total / 100,
    priceChanged,
    stockChanged,
    quoteId,
    expiresAt,
    quoteToken,
  };
}

export function verifyCheckoutQuote(
  token: string,
  items: Array<{ product_id: string; quantity: number }>,
  now = Date.now()
): CheckoutQuotePayload {
  const secret = process.env.CHECKOUT_QUOTE_SECRET;
  if (!secret || new TextEncoder().encode(secret).byteLength < 32) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  const parts = token.split(".");
  if (parts.length !== 2) throw new CheckoutQuoteError("invalid_items", []);
  const [payloadEncoded, suppliedSignature] = parts;

  let payload: CheckoutQuotePayload;
  try {
    payload = JSON.parse(
      Buffer.from(payloadEncoded, "base64url").toString("utf8")
    ) as CheckoutQuotePayload;
  } catch {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(payloadEncoded)
    .digest("base64url");
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  if (
    !payload.quoteId ||
    !payload.expiresAt ||
    !Number.isFinite(Date.parse(payload.expiresAt)) ||
    Date.parse(payload.expiresAt) <= now
  ) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  const submitted = new Map(items.map((item) => [item.product_id, item.quantity]));
  if (
    submitted.size !== payload.items.length ||
    payload.items.some((line) =>
      submitted.get(line.productId) !== line.quantity
    )
  ) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  return payload;
}

export function verifyCheckoutQuoteAgainstCatalogue(
  payload: CheckoutQuotePayload,
  authoritativeProducts: Product[]
) {
  if (
    payload.items.length < 1 ||
    payload.items.length > 50
  ) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  let subtotalMinor = 0;
  for (const line of payload.items) {
    const product = authoritativeProducts.find((candidate) =>
      candidate.id === line.productId &&
      candidate.isDemo !== true
    );
    if (
      !product ||
      !Number.isFinite(product.price) ||
      product.price <= 0 ||
      !Number.isInteger(product.stock) ||
      product.stock < 1
    ) {
      throw new CheckoutQuoteError("unavailable_product", [{
        code: "unavailable_product",
        productId: line.productId,
      }]);
    }
    if (line.quantity > product.stock) {
      throw new CheckoutQuoteError("insufficient_stock", [{
        code: "insufficient_stock",
        productId: line.productId,
        available: product.stock,
        requested: line.quantity,
      }]);
    }
    const expectedMinor = priceToMinorUnits(product.price);
    if (
      line.unitPriceMinor !== expectedMinor ||
      line.stockAvailable > product.stock
    ) {
      throw new CheckoutQuoteError("invalid_items", []);
    }
    subtotalMinor += expectedMinor * line.quantity;
  }

  if (
    subtotalMinor !== payload.subtotalMinor ||
    payload.deliveryMinor !== 0 ||
    payload.discountMinor !== 0 ||
    subtotalMinor + payload.deliveryMinor - payload.discountMinor !== payload.totalMinor
  ) {
    throw new CheckoutQuoteError("invalid_items", []);
  }

  return payload;
}
