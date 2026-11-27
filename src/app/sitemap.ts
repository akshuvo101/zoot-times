import type { MetadataRoute } from "next";
import { getCategories, getProducts } from "@/lib/products";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, categories] = await Promise.all([getProducts(), getCategories()]);
  const base = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const fixed = ["", "/shop", "/about", "/contact"].map((path) => ({ url: `${base}${path}`, lastModified: new Date() }));
  const categoryUrls = categories.map((c) => ({ url: `${base}/shop/${c.slug}`, lastModified: new Date() }));
  const productUrls = products.map((p) => ({ url: `${base}/product/${p.slug}`, lastModified: new Date() }));
  return [...fixed, ...categoryUrls, ...productUrls];
}
