import { getBkashPaymentService } from "@/lib/bkash/runtime";
import type { CallbackStatus } from "@/lib/bkash/payment-verification";
import { BkashError } from "@/lib/bkash/errors";

export const runtime = "nodejs";
export const maxDuration = 90;

const statuses = new Set<CallbackStatus>(["success", "failure", "cancel"]);

function redirectToCheckout(status: "success" | "failed" | "pending") {
  const siteUrlValue = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrlValue) {
    return new Response("Payment is being confirmed.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  }
  try {
    const destination = new URL("/checkout", siteUrlValue);
    if (process.env.NODE_ENV === "production" && destination.protocol !== "https:") {
      throw new Error();
    }
    destination.searchParams.set("payment", status);
    return new Response(null, {
      status: 303,
      headers: {
        Location: destination.toString(),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return new Response("Payment is being confirmed.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const paymentIds = url.searchParams.getAll("paymentID");
  const callbackStatuses = url.searchParams.getAll("status");
  const signatures = url.searchParams.getAll("signature");
  const versions = url.searchParams.getAll("version");
  const products = url.searchParams.getAll("product");
  const status = callbackStatuses[0] as CallbackStatus | undefined;

  if (
    paymentIds.length !== 1 ||
    !paymentIds[0] ||
    paymentIds[0].length > 200 ||
    callbackStatuses.length !== 1 ||
    !status ||
    !statuses.has(status) ||
    signatures.length !== 1 ||
    !signatures[0] ||
    signatures[0].length > 255 ||
    (versions.length > 0 && (versions.length !== 1 || versions[0] !== "v1.2.0-beta")) ||
    (products.length > 0 && (products.length !== 1 || products[0] !== "checkout"))
  ) {
    return redirectToCheckout("pending");
  }

  try {
    const result = await getBkashPaymentService().handleCallback({
      paymentId: paymentIds[0],
      status,
      signature: signatures[0],
    });
    return redirectToCheckout(
      result === "success" ? "success" : result === "failed" ? "failed" : "pending"
    );
  } catch (error) {
    console.error("bKash callback processing failed", {
      errorCode: error instanceof BkashError ? error.safeCode : "callback_processing_failed",
    });
    return redirectToCheckout("pending");
  }
}
