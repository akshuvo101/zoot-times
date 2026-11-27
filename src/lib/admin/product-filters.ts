export function productFilters(productSlug: string, category: string, status: string) {
  const filters = new URLSearchParams();
  if (productSlug) filters.set("slug", `eq.${productSlug}`);
  if (category) filters.set("category", `eq.${category}`);
  if (status) filters.set("active", `eq.${status === "active"}`);
  return filters;
}

export function categoryDisplayName(slug: string, fallback = slug) {
  const names: Record<string, string> = {
    watches: "Watches",
    perfumes: "Perfumes",
    jewelry: "Modern Jewelry",
  };
  return names[slug] ?? fallback;
}
