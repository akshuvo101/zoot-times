import { z } from "zod";
import { getProducts } from "@/lib/products";
import {
  allowCheckoutQuoteRequest,
  checkoutErrorResponse,
  readJsonRequest,
  verifySameOrigin,
} from "@/lib/bkash/http";
import { CheckoutError } from "@/lib/bkash/errors";
import {
  calculateCheckoutQuote,
  CheckoutQuoteError,
  type CheckoutQuoteItemInput,
} from "@/lib/checkout-pricing";

export const runtime = "nodejs";
export const maxDuration = 30;
const maxRequestBytes = 16_384;

const quoteSchema = z.object({
  items: z.array(z.object({
    product_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(1000),
    clientPrice: z.number().finite().optional(),
    clientStock: z.number().finite().optional(),
  }).strict()).min(1).max(50),
}).strict();

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    await allowCheckoutQuoteRequest(request);
    const body = await readJsonRequest(request, maxRequestBytes);
    const parsed = quoteSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Checkout items are invalid.", code: "checkout_invalid_request" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const products = await getProducts();
    if (
      products.length === 0 ||
      products.some((product) => product.isDemo === true)
    ) {
      return Response.json(
        {
          error: "Authoritative catalogue data is unavailable.",
          code: "checkout_quote_unavailable",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    const quote = calculateCheckoutQuote(
      products,
      parsed.data.items as CheckoutQuoteItemInput[]
    );
    return Response.json(quote, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return checkoutErrorResponse(error);
    }
    if (error instanceof CheckoutQuoteError) {
      const status = error.code === "invalid_items" ? 400 : 409;
      return Response.json(
        {
          error: error.code === "insufficient_stock"
            ? "One or more quantities exceed the current stock."
            : "One or more products are unavailable.",
          code: error.code,
          issues: error.issues,
        },
        { status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      { error: "The checkout summary could not be verified.", code: "checkout_quote_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
