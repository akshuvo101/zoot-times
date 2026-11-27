import CheckoutExperience from "@/components/checkout/checkout-experience";
import { getProducts, type Product } from "@/lib/products";

type PaymentState = "success" | "failed" | "cancelled" | "pending";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{
    payment?: string | string[];
    product?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const payment = typeof params.payment === "string" ? params.payment : "";
  const paymentState = ["success", "failed", "cancelled", "pending"].includes(payment)
    ? payment as PaymentState
    : null;
  const isDirectOrder = params.product !== undefined;
  const requestedProductId = typeof params.product === "string" ? params.product : null;
  let directOrderProduct: Product | null = null;
  if (requestedProductId) {
    const products = await getProducts();
    directOrderProduct = products.find((product) => product.id === requestedProductId) ?? null;
  }

  return (
    <CheckoutExperience
      paymentState={paymentState}
      directOrderProduct={directOrderProduct}
      isDirectOrder={isDirectOrder}
    />
  );
}
