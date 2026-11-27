import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { CheckoutError } from "./errors";
import { checkoutDatabase, type CheckoutInput } from "./database";
import { normalizeBangladeshPhone } from "../bangladesh-phone";

export const checkoutBodySchema = z.object({
  items: z.array(z.object({
    product_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(1000),
    clientPrice: z.number().finite().optional(),
    clientStock: z.number().finite().optional(),
  }).strict().transform(({ product_id, quantity }) => ({ product_id, quantity }))).min(1).max(50),
  customer: z.object({
    name: z.string().trim().min(1).max(160),
    email: z.string().trim().email().max(254).nullable().optional(),
    phone: z.string({
      error: "A valid Bangladesh mobile number is required",
    }).trim().transform((value, context) => {
      const normalized = normalizeBangladeshPhone(value);
      if (!normalized) {
        context.addIssue({
          code: "custom",
          message: "Invalid Bangladesh mobile number",
        });
        return z.NEVER;
      }
      return normalized;
    }),
  }).strict(),
  shippingAddress: z.record(z.string(), z.unknown()),
  idempotencyKey: z.string().uuid(),
  quoteToken: z.string().min(1).max(8192),
  paymentMethod: z.enum(["bkash", "cod"]).default("cod"),
}).strict().superRefine((body, context) => {
  const ids = body.items.map((item) => item.product_id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: "custom",
      path: ["items"],
      message: "Duplicate product IDs are not allowed.",
    });
  }
  const address = body.shippingAddress.address;
  const city = body.shippingAddress.city;
  const instructions = body.shippingAddress.instructions;
  if (typeof address !== "string" || address.trim().length < 5 || address.trim().length > 500) {
    context.addIssue({ code: "custom", path: ["shippingAddress", "address"], message: "A full delivery address is required." });
  }
  if (typeof city !== "string" || city.trim().length < 2 || city.trim().length > 100) {
    context.addIssue({ code: "custom", path: ["shippingAddress", "city"], message: "A delivery city or area is required." });
  }
  if (instructions !== undefined && instructions !== null && (typeof instructions !== "string" || instructions.trim().length > 500)) {
    context.addIssue({ code: "custom", path: ["shippingAddress", "instructions"], message: "Delivery instructions are invalid." });
  }
});

export function verifySameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!origin || !siteUrl) throw new CheckoutError(403, "checkout_origin_rejected");

  try {
    if (new URL(origin).origin !== new URL(siteUrl).origin) {
      throw new CheckoutError(403, "checkout_origin_rejected");
    }
  } catch (error) {
    if (error instanceof CheckoutError) throw error;
    throw new CheckoutError(403, "checkout_origin_rejected");
  }
}

async function allowRateLimitedRequest(
  request: Request,
  bucketName: string,
  limit: number
) {
  const secret = process.env.CHECKOUT_RATE_LIMIT_SECRET;
  if (!secret || new TextEncoder().encode(secret).byteLength < 32) {
    throw new CheckoutError(503, "checkout_rate_limit_not_configured");
  }

  const forwarded = request.headers.get("x-forwarded-for");
  const candidates = forwarded?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
  const candidate = candidates.at(-1) ?? request.headers.get("x-real-ip")?.trim() ?? "unknown";
  const address = isIP(candidate) ? candidate : "unknown";
  const bucketHash = createHmac("sha256", secret)
    .update(`${bucketName}:${address}`)
    .digest("hex");

  if (!(await checkoutDatabase.consumeRateLimit(bucketHash, limit, 600))) {
    throw new CheckoutError(429, "checkout_rate_limited");
  }
}

export async function allowCheckoutRequest(request: Request) {
  await allowRateLimitedRequest(request, "checkout", 8);
}

export async function allowCheckoutQuoteRequest(request: Request) {
  await allowRateLimitedRequest(request, "checkout_quote", 30);
}

export async function readJsonRequest(request: Request, maxBytes: number): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new CheckoutError(415, "checkout_json_required");
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
      throw new CheckoutError(400, "checkout_invalid_request");
    }
    if (contentLength > maxBytes) {
      throw new CheckoutError(413, "checkout_request_too_large");
    }
  }

  const reader = request.body?.getReader();
  if (!reader) throw new CheckoutError(400, "checkout_invalid_request");

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel();
        throw new CheckoutError(413, "checkout_request_too_large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof CheckoutError) throw error;
    throw new CheckoutError(400, "checkout_invalid_request");
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new CheckoutError(400, "checkout_invalid_request");
  }
  return json;
}

export async function readCheckoutInput(request: Request): Promise<CheckoutInput> {
  const json = await readJsonRequest(request, 16_384);

  const parsed = checkoutBodySchema.safeParse(json);
  if (!parsed.success) throw new CheckoutError(400, "checkout_invalid_request");

  return {
    items: parsed.data.items,
    customerName: parsed.data.customer.name,
    customerEmail: parsed.data.customer.email ?? null,
    customerPhone: parsed.data.customer.phone ?? null,
    shippingAddress: parsed.data.shippingAddress,
    idempotencyKey: parsed.data.idempotencyKey,
    quoteToken: parsed.data.quoteToken,
    paymentMethod: parsed.data.paymentMethod,
  };
}

export function checkoutErrorResponse(error: unknown) {
  if (error instanceof CheckoutError) {
    const messages: Record<string, string> = {
      payment_configuration_unavailable: "Online payment is not activated yet.",
      checkout_rate_limited: "Please wait before trying checkout again.",
      checkout_invalid_request: "Check your checkout details and try again.",
      checkout_json_required: "Checkout details must be sent as JSON.",
      checkout_request_too_large: "Checkout request is too large.",
      checkout_attempt_unavailable: "This checkout is no longer available.",
      checkout_payment_creation_pending: "Payment setup is still being confirmed. Please do not retry yet.",
      checkout_payment_creation_failed: "Could not start bKash payment. Please try checkout again.",
      checkout_payment_creation_uncertain: "Payment setup is being checked. Please do not submit another order.",
      checkout_unavailable: "One or more products are unavailable. Review your cart.",
      bkash_coming_soon: "bKash payment is coming soon. Please choose Cash on Delivery.",
    };
    return Response.json(
      { error: messages[error.safeCode] ?? "Checkout is temporarily unavailable.", code: error.safeCode },
      {
        status: error.status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  console.error("Checkout request failed", {
    errorType: error instanceof Error ? error.name : "UnknownError",
  });
  return Response.json(
    { error: "Checkout is temporarily unavailable.", code: "checkout_unavailable" },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}
