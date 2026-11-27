import { adminCount, adminRequest } from "@/lib/supabase/server";
import { productFilters } from "@/lib/admin/product-filters";

export const ADMIN_PRODUCT_PAGE_SIZE = 12;

export type AdminProduct = {
  id: string;
  name: string;
  slug: string;
  category: string;
  price: number;
  compare_at_price: number | null;
  tag: "Featured" | "Best Seller" | "New" | null;
  stock: number;
  active: boolean;
  is_featured: boolean;
  description: string;
  full_description: string;
  image: string;
  created_at: string;
  updated_at: string;
};

export type AdminProductFilters = {
  page: number;
  productSlug: string;
  category: string;
  status: "" | "active" | "inactive";
};

export type AdminProductPage = {
  products: AdminProduct[];
  totalCount: number;
  currentPage: number;
  totalPages: number;
};

export async function getAdminProductPage(filters: AdminProductFilters): Promise<AdminProductPage> {
  const queryFilters = productFilters(filters.productSlug, filters.category, filters.status);
  const countQuery = new URLSearchParams({ select: "id" });
  queryFilters.forEach((value, key) => countQuery.set(key, value));

  const totalCount = await adminCount(`products?${countQuery.toString()}`);
  const totalPages = Math.max(1, Math.ceil(totalCount / ADMIN_PRODUCT_PAGE_SIZE));
  const currentPage = Math.min(filters.page, totalPages);
  const query = new URLSearchParams({
    select: "id,name,slug,category,price,compare_at_price,tag,stock,active,is_featured,description,full_description,image,created_at,updated_at",
    order: "created_at.desc",
    limit: String(ADMIN_PRODUCT_PAGE_SIZE),
    offset: String((currentPage - 1) * ADMIN_PRODUCT_PAGE_SIZE),
  });
  queryFilters.forEach((value, key) => query.set(key, value));

  const products = await adminRequest(`products?${query.toString()}`) as AdminProduct[];
  return { products, totalCount, currentPage, totalPages };
}
