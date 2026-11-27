"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { useCart } from "@/context/cart-context";
import type { Product } from "@/lib/products";
import { formatPrice } from "@/lib/utils";
import {
  normalizePhone,
  validateCheckoutForm,
  type CheckoutFormErrors,
  type CheckoutFormValues,
} from "@/lib/checkout-validation";
import type { CheckoutQuote, CheckoutQuoteItemInput } from "@/lib/checkout-pricing";
import {
  checkoutQuoteIsStale,
  checkoutQuoteRequiresAcknowledgement,
} from "@/lib/checkout-pricing";

type PaymentState = "success" | "failed" | "cancelled" | "pending" | null;

type ApiError = {
  code?: string;
  error?: string;
  paymentMethod?: "cod";
  orderNumber?: string;
  amount?: string | number;
};

type QuoteError = ApiError & {
  issues?: Array<{ code: string; productId?: string }>;
};

class CheckoutQuoteRequestError extends Error {}

function quoteAcknowledgementKey(quote: CheckoutQuote) {
  return JSON.stringify({
    lines: quote.lines.map((line) => [
      line.productId,
      line.quantity,
      line.unitPrice,
      line.stockAvailable,
    ]),
    subtotal: quote.subtotal,
    deliveryFee: quote.deliveryFee,
    total: quote.total,
    priceChanged: quote.priceChanged,
    stockChanged: quote.stockChanged,
  });
}

const initialValues: CheckoutFormValues = {
  fullName: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  instructions: "",
};

function PaymentStatus({ status }: { status: PaymentState }) {
  if (!status) return null;

  const content = {
    success: {
      title: "Payment callback received",
      text: "Server-side verification is required before an order can be confirmed as paid.",
      style: "border-emerald-400/30 bg-emerald-400/5",
    },
    failed: {
      title: "Payment failed",
      text: "The payment was not completed. Your cart has been kept so you can review and try again.",
      style: "border-red-400/30 bg-red-400/5",
    },
    cancelled: {
      title: "Payment cancelled",
      text: "The bKash payment was cancelled. No successful payment was recorded.",
      style: "border-amber-400/30 bg-amber-400/5",
    },
    pending: {
      title: "Payment verification pending",
      text: "The payment is awaiting server verification. Do not retry or submit another checkout yet.",
      style: "border-[#d8b66a]/30 bg-[#d8b66a]/5",
    },
  }[status];

  return (
    <div role="status" className={`mb-8 border p-5 ${content.style}`}>
      <p className="font-serif text-xl">{content.title}</p>
      <p className="mt-2 text-sm leading-6 text-[#c5beb1]">{content.text}</p>
    </div>
  );
}

export default function CheckoutExperience({
  paymentState,
  directOrderProduct,
  isDirectOrder,
}: {
  paymentState: PaymentState;
  directOrderProduct: Product | null;
  isDirectOrder: boolean;
}) {
  const { lines, isReady, clearCart } = useCart();
  const orderLines = useMemo(
    () => isDirectOrder
      ? directOrderProduct ? [{ product: directOrderProduct, quantity: 1 }] : []
      : lines,
    [directOrderProduct, isDirectOrder, lines]
  );
  const checkoutItems = useMemo(
    () => orderLines.map(({ product, quantity }) => ({
      product_id: product.id,
      quantity,
      clientPrice: product.price,
      clientStock: product.stock,
    })),
    [orderLines]
  );
  const subtotal = orderLines.reduce(
    (total, line) => total + line.product.price * line.quantity,
    0
  );
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<CheckoutFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState("");
  const [processingState, setProcessingState] = useState<
    "idle" | "processing" | "failed" | "network_error"
  >("idle");
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"cod">("cod");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [confirmedOrder, setConfirmedOrder] = useState<{ orderNumber: string; amount: string } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [acknowledgedQuoteId, setAcknowledgedQuoteId] = useState<string | null>(null);
  const submissionStarted = useRef(false);
  const idempotencyKey = useRef<string | null>(null);

  function getIdempotencyKey() {
    if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID();
    return idempotencyKey.current;
  }

  const setField = (field: keyof CheckoutFormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setApiError("");
  };

  const refreshQuote = useCallback(async (items: CheckoutQuoteItemInput[]) => {
    setQuoteLoading(true);
    try {
      const quoteResponse = await fetch("/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const quoteBody = await quoteResponse.json().catch(() => ({})) as QuoteError;
      if (!quoteResponse.ok) {
        setQuote(null);
        throw new CheckoutQuoteRequestError(
          quoteBody.code === "insufficient_stock"
            ? "One or more quantities exceed current stock."
            : quoteBody.error || "The verified checkout summary could not be refreshed."
        );
      }
      const verifiedQuote = quoteBody as unknown as CheckoutQuote;
      setQuote(verifiedQuote);
      return verifiedQuote;
    } finally {
      setQuoteLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isDirectOrder && !isReady) return;
    if (checkoutItems.length === 0) return;
    const timer = window.setTimeout(() => {
      void refreshQuote(checkoutItems).catch((error: unknown) => {
        setApiError(error instanceof Error ? error.message : "The verified checkout summary could not be refreshed.");
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [checkoutItems, isDirectOrder, isReady, refreshQuote]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionStarted.current) return;

    const validationErrors = validateCheckoutForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      const firstField = Object.keys(validationErrors)[0] as keyof CheckoutFormValues;
      document.querySelector<HTMLInputElement>(`[name="${firstField}"]`)?.focus();
      return;
    }
    if (orderLines.length === 0) {
      setApiError(isDirectOrder
        ? "This product is no longer available. Please choose another product."
        : "Your shopping bag is empty. Add a product before checkout.");
      return;
    }
    submissionStarted.current = true;
    setSubmitting(true);
    setProcessingState("processing");
    setApiError("");

    try {
      const freshQuote = quote && !checkoutQuoteIsStale(quote)
        ? quote
        : await refreshQuote(checkoutItems);
      const acknowledgementKey = quoteAcknowledgementKey(freshQuote);

      if (
        checkoutQuoteRequiresAcknowledgement(freshQuote) &&
        acknowledgedQuoteId !== acknowledgementKey
      ) {
        setProcessingState("failed");
        setApiError(
          "A price or stock change was detected. Review and acknowledge the updated summary before submitting."
        );
        return;
      }

      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          items: checkoutItems,
          customer: {
            name: values.fullName.trim(),
            email: values.email.trim() || null,
            phone: normalizePhone(values.phone),
          },
          shippingAddress: {
            address: values.address.trim(),
            city: values.city.trim(),
            instructions: values.instructions.trim() || null,
          },
          idempotencyKey: getIdempotencyKey(),
          quoteToken: freshQuote.quoteToken,
          paymentMethod,
        }),
      });

      const body = await response.json().catch(() => ({})) as ApiError;
      if (!response.ok) {
        setProcessingState(
          response.status === 0 || response.status >= 500
            ? "network_error"
            : "failed"
        );
        if (body.code === "bkash_coming_soon") {
          setApiError("bKash payment is coming soon. Please choose Cash on Delivery.");
        } else if (body.code === "checkout_database_not_configured" ||
            body.code === "checkout_database_role_invalid") {
          setApiError("Cash on Delivery checkout is not configured yet. Your order has not been submitted.");
        } else if (body.code === "checkout_unavailable") {
          setApiError("One or more products are unavailable or have changed. Please review your order.");
        } else if (body.code === "checkout_quote_expired") {
          setAcknowledgedQuoteId(null);
          await refreshQuote(checkoutItems).catch(() => undefined);
          setApiError("Product prices or availability changed. Review the updated summary before placing your order.");
        } else if (body.code === "checkout_rate_limited") {
          setApiError("Too many checkout requests. Please wait a moment and try again.");
        } else {
          setApiError(body.error || "Checkout could not be completed. Please try again.");
        }
        return;
      }

      if (body.paymentMethod === "cod" && typeof body.orderNumber === "string") {
        setConfirmedOrder({ orderNumber: body.orderNumber, amount: String(body.amount ?? freshQuote.total.toFixed(2)) });
        if (!isDirectOrder) clearCart();
        idempotencyKey.current = null;
        return;
      }

      setProcessingState("failed");
      setApiError("The checkout server returned an unexpected order response.");
    } catch (error) {
      if (error instanceof CheckoutQuoteRequestError) {
        setProcessingState("failed");
        setApiError(error.message);
      } else {
        setProcessingState("network_error");
        setApiError("We could not reach the checkout server. Please try again.");
      }
    } finally {
      setSubmitting(false);
      submissionStarted.current = false;
    }
  };

  if (confirmedOrder) {
    return (
      <main className="container-main min-h-[60vh] py-16">
        <section className="mx-auto max-w-2xl border border-emerald-400/30 bg-[#1b1916] p-8 text-center sm:p-12">
          <ShieldCheck className="mx-auto h-12 w-12 text-emerald-300" />
          <p className="mt-5 section-label">ORDER RECEIVED</p>
          <h1 className="mt-3 font-serif text-4xl">Thank you for your order</h1>
          <p className="mt-4 text-sm leading-6 text-[#c5beb1]">Your Cash on Delivery order has been placed. Please pay the delivery person when your order arrives.</p>
          <div className="mt-7 border border-white/10 p-5">
            <p className="text-xs uppercase tracking-wider text-[#a49d90]">Order number</p>
            <p className="mt-2 text-xl font-semibold gold-text">{confirmedOrder.orderNumber}</p>
            <p className="mt-3 text-sm text-[#c5beb1]">Amount due on delivery: {formatPrice(Number(confirmedOrder.amount))}</p>
          </div>
          <Link href="/shop" className="gold-button mt-7">CONTINUE SHOPPING</Link>
        </section>
      </main>
    );
  }

  if (!isDirectOrder && !isReady) {
    return (
      <main className="container-main min-h-[60vh] py-16">
        <p className="text-sm text-[#a49d90]">Loading checkout…</p>
      </main>
    );
  }

  return (
    <main className="container-main py-12 sm:py-16">
      <p className="section-label">SECURE CHECKOUT</p>
      <h1 className="mt-4 font-serif text-4xl sm:text-5xl">
        Complete your <span className="italic gold-text">order</span>
      </h1>

      <PaymentStatus status={paymentState} />
      {processingState === "network_error" && (
        <div role="alert" className="mb-8 border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100">
          Network connection interrupted. You can retry safely; the checkout key will be reused.
        </div>
      )}
      {orderLines.length === 0 ? (
        <div className="mt-10 border border-white/10 p-8 text-center sm:p-12">
          <h2 className="font-serif text-2xl">
            {isDirectOrder ? "This product is unavailable" : "Your cart is empty"}
          </h2>
          <p className="mt-3 text-sm leading-6 text-[#a49d90]">
            {isDirectOrder
              ? "It may have been removed or is no longer available. Choose another product to continue."
              : "Add a product before entering checkout."}
          </p>
          <Link href="/shop" className="gold-button mt-7">
            CONTINUE SHOPPING
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_390px]">
          <div className="space-y-7">
            <section className="border border-white/10 bg-[#1b1916] p-5 sm:p-7" aria-labelledby="customer-heading">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#d8b66a]/40 gold-text">1</span>
                <h2 id="customer-heading" className="font-serif text-2xl">Customer information</h2>
              </div>
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <Field label="Full name" name="fullName" value={values.fullName} error={errors.fullName} onChange={setField} autoComplete="name" required />
                <Field label="Phone number" name="phone" value={values.phone} error={errors.phone} onChange={setField} autoComplete="tel" required placeholder="01XXXXXXXXX" />
                <div className="sm:col-span-2">
                  <Field label="Email (optional)" name="email" value={values.email} error={errors.email} onChange={setField} autoComplete="email" type="email" />
                </div>
              </div>
            </section>

            <section className="border border-white/10 bg-[#1b1916] p-5 sm:p-7" aria-labelledby="delivery-heading">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#d8b66a]/40 gold-text">2</span>
                <h2 id="delivery-heading" className="font-serif text-2xl">Delivery address</h2>
              </div>
              <div className="mt-6 grid gap-5">
                <Field label="Full address" name="address" value={values.address} error={errors.address} onChange={setField} autoComplete="street-address" required />
                <Field label="City / area" name="city" value={values.city} error={errors.city} onChange={setField} autoComplete="address-level2" required />
                <div>
                  <label htmlFor="instructions" className="mb-2 block text-xs text-[#c5beb1]">Delivery instructions (optional)</label>
                  <textarea
                    id="instructions"
                    name="instructions"
                    rows={3}
                    maxLength={500}
                    value={values.instructions}
                    onChange={(event) => setField("instructions", event.target.value)}
                    className="w-full resize-y border border-white/10 bg-[#25231f] px-4 py-3 text-sm outline-none transition focus:border-[#d8b66a]"
                    placeholder="Landmark, preferred delivery time, or other details"
                  />
                  {errors.instructions && <p className="mt-2 text-xs text-red-400">{errors.instructions}</p>}
                </div>
              </div>
            </section>

            <section className="border border-white/10 bg-[#1b1916] p-5 sm:p-7" aria-labelledby="payment-heading">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#d8b66a]/40 gold-text">3</span>
                <h2 id="payment-heading" className="font-serif text-2xl">Payment method</h2>
              </div>
              <div className="mt-6 grid gap-3">
                <label className="flex cursor-pointer items-start gap-3 border border-[#d8b66a] bg-[#d8b66a]/5 p-4">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="cod"
                    checked={paymentMethod === "cod"}
                    onChange={() => setPaymentMethod("cod")}
                    className="mt-1 accent-[#d8b66a]"
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-semibold">Cash on Delivery (COD)</span>
                    <span className="mt-1 block text-xs leading-5 text-[#a49d90]">Place your order now and pay when it arrives.</span>
                  </span>
                </label>
                <button
                  type="button"
                  aria-disabled="true"
                  onClick={() => setPaymentMessage("bKash payment is coming soon. Please choose Cash on Delivery.")}
                  className="flex min-h-16 w-full cursor-not-allowed items-start gap-3 border border-white/10 bg-white/[0.02] p-4 text-left opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d8b66a]"
                >
                  <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full border border-[#a49d90]" aria-hidden="true" />
                  <span className="flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                      <span>bKash</span>
                      <span className="border border-[#a49d90]/40 px-2 py-1 text-[9px] uppercase tracking-wider text-[#c5beb1]">Coming Soon</span>
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-[#a49d90]">Online payment is not available yet.</span>
                  </span>
                </button>
                {paymentMessage && <p role="status" aria-live="polite" className="text-xs leading-5 text-[#ead6a5]">{paymentMessage}</p>}
              </div>
            </section>
          </div>

          <aside className="h-fit border border-white/10 bg-[#1b1916] p-5 sm:p-6 lg:sticky lg:top-28">
            <h2 className="font-serif text-2xl">Order summary</h2>
            {quote && checkoutQuoteRequiresAcknowledgement(quote) && (
              <div role="alert" className="mt-5 border border-amber-400/40 bg-amber-400/5 p-4">
                <p className="text-sm font-semibold text-amber-100">
                  Order changes require confirmation
                </p>
                {quote.priceChanged && (
                  <p className="mt-2 text-xs leading-5 text-[#c5beb1]">
                    One or more prices changed. The totals below use the latest verified prices.
                  </p>
                )}
                {quote.stockChanged && (
                  <p className="mt-2 text-xs leading-5 text-[#c5beb1]">
                    Available stock changed. Updated quantities are shown below.
                  </p>
                )}
                <label className="mt-4 flex min-h-11 items-start gap-3 text-xs leading-5 text-[#ead6a5]">
                  <input
                    type="checkbox"
                    checked={acknowledgedQuoteId === quoteAcknowledgementKey(quote)}
                    onChange={(event) =>
                      setAcknowledgedQuoteId(event.target.checked ? quoteAcknowledgementKey(quote) : null)
                    }
                    className="mt-1 h-4 w-4 accent-[#d8b66a]"
                  />
                  I acknowledge the updated prices and quantities.
                </label>
              </div>
            )}
            <div className="mt-6 space-y-5">
              {(quote?.lines ?? orderLines.map(({ product, quantity }) => ({
                productId: product.id,
                name: product.name,
                slug: product.slug,
                image: product.image,
                quantity,
                unitPrice: product.price,
                lineTotal: product.price * quantity,
                stockAvailable: product.stock,
              }))).map((line) => (
                <div key={line.productId} className="flex gap-4">
                  <div className="relative h-20 w-16 shrink-0 overflow-hidden bg-[#25231f]">
                    <Image src={line.image} alt={line.name} fill unoptimized sizes="64px" className="object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="mt-1 text-sm">{line.name}</p>
                    <p className="mt-2 text-xs text-[#a49d90]">
                      Qty {line.quantity} × {formatPrice(line.unitPrice)}
                    </p>
                    <p className="mt-1 text-xs text-[#c5beb1]">Item total: {formatPrice(line.lineTotal)}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 space-y-3 border-t border-white/10 pt-5 text-sm">
              <div className="flex justify-between"><span className="text-[#a49d90]">Subtotal</span><span>{formatPrice(quote?.subtotal ?? subtotal)}</span></div>
              <div className="flex justify-between"><span className="text-[#a49d90]">Delivery charge</span><span>{formatPrice(quote?.deliveryFee ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-[#a49d90]">Discount</span><span>{formatPrice(quote?.discount ?? 0)}</span></div>
              <div className="flex justify-between border-t border-white/10 pt-4 text-base"><span>Total</span><strong className="gold-text">{formatPrice(quote?.total ?? subtotal)}</strong></div>
            </div>

            {apiError && (
              <div role="alert" className="mt-5 border border-red-400/30 bg-red-400/5 p-3 text-xs leading-5 text-red-200">
                {apiError}
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                quoteLoading ||
                Boolean(quote && checkoutQuoteRequiresAcknowledgement(quote) &&
                  acknowledgedQuoteId !== quoteAcknowledgementKey(quote))
              }
              className="gold-button mt-6 w-full disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting || quoteLoading ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" />
                  PROCESSING
                </>
              ) : (
                <>
                  <LockKeyhole size={15} />
                  PLACE COD ORDER
                </>
              )}
            </button>
            <Link href="/cart" className="mt-4 block text-center text-xs text-[#a49d90] transition hover:text-[#d8b66a]">
              RETURN TO CART
            </Link>
            <p className="mt-5 flex items-start gap-2 text-[10px] leading-5 text-[#81796d]">
              <ShieldCheck size={13} className="mt-0.5 shrink-0" />
              Prices and availability are verified by the server before order creation.
            </p>
          </aside>
        </form>
      )}
    </main>
  );
}

function Field({
  label,
  name,
  value,
  error,
  onChange,
  required,
  type = "text",
  autoComplete,
  placeholder,
}: {
  label: string;
  name: keyof CheckoutFormValues;
  value: string;
  error?: string;
  onChange: (field: keyof CheckoutFormValues, value: string) => void;
  required?: boolean;
  type?: "text" | "email";
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={name} className="mb-2 block text-xs text-[#c5beb1]">
        {label}{required && <span className="ml-1 text-[#d8b66a]" aria-hidden="true">*</span>}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(name, event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${name}-error` : undefined}
        className="h-12 w-full border border-white/10 bg-[#25231f] px-4 text-sm outline-none transition focus:border-[#d8b66a]"
      />
      {error && <p id={`${name}-error`} className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  );
}
