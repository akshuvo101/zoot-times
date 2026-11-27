import Header from "@/components/layout/header";
import Footer from "@/components/layout/footer";
import { CartProvider } from "@/context/cart-context";
import { getCategories, getProducts } from "@/lib/products";

export default async function StoreLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [categories, products] = await Promise.all([getCategories(), getProducts()]);
  return (
    <CartProvider catalogue={products}>
      <Header categories={categories} products={products} />
      {children}
      <Footer />
    </CartProvider>
  );
}