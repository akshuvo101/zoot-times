"use server";

import { z } from "zod";
import { getAdminProductPage } from "@/lib/admin/product-list";

const filtersSchema = z.object({
  page: z.number().int().min(1).max(100000),
  productSlug: z.string().max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).or(z.literal("")),
  category: z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).or(z.literal("")),
  status: z.enum(["", "active", "inactive"]),
});

export async function filterProductsAction(input: unknown) {
  const parsed = filtersSchema.safeParse(input);
  if (!parsed.success) throw new Error("The product filters are invalid. Refresh the dashboard and try again.");
  return getAdminProductPage(parsed.data);
}
