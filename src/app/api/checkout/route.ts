import {
  allowCheckoutRequest,
  checkoutErrorResponse,
  readCheckoutInput,
  verifySameOrigin,
} from "@/lib/bkash/http";
import { CheckoutSubmissionGuard } from "@/lib/checkout-processing";
import {
  verifyCheckoutQuote,
  verifyCheckoutQuoteAgainstCatalogue,
  CheckoutQuoteError,
} from "@/lib/checkout-pricing";
import { getProducts } from "@/lib/products";
import { checkoutDatabase } from "@/lib/bkash/database";
import { CheckoutError } from "@/lib/bkash/errors";

const submissionGuard = new CheckoutSubmissionGuard();

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    await allowCheckoutRequest(request);
    const input = await readCheckoutInput(request);
    if (input.paymentMethod !== "cod") {
      throw new CheckoutError(400, "bkash_coming_soon");
    }
    const payload = verifyCheckoutQuote(
      input.quoteToken,
      input.items,
    );
    const products = await getProducts();
    if (
      products.length === 0 ||
      products.some((product) => product.isDemo === true)
    ) {
      throw new CheckoutQuoteError("unavailable_product", []);
    }
    verifyCheckoutQuoteAgainstCatalogue(payload, products);
    const expectedItems = payload.items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
      expected_unit_price: (item.unitPriceMinor / 100).toFixed(2),
    }));
    const result = await submissionGuard.run(
      input.idempotencyKey,
      () => checkoutDatabase.createCodOrder(input, expectedItems)
    );
    return Response.json({ ...result, paymentMethod: "cod" }, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof CheckoutQuoteError) {
      if (error.code === "insufficient_stock") {
        return Response.json(
          { error: "One or more quantities exceed current stock.", code: "checkout_stock_changed" },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (error.code === "unavailable_product") {
        return Response.json(
          { error: "A product is unavailable or the catalogue could not be verified.", code: "checkout_unavailable" },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
      return Response.json(
        { error: "The checkout quote is missing or expired.", code: "checkout_quote_expired" },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    return checkoutErrorResponse(error);
  }
}
