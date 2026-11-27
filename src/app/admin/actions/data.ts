"use server";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { adminRequest, adminStorageRequest } from "@/lib/supabase/server";

const secureImage = z.string().url().max(2000).refine((value) => value.startsWith("https://")).or(z.literal(""));
const productSchema = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(120), slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), category: z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), description: z.string().max(500).default(""), full_description: z.string().max(5000).default(""), price: z.coerce.number().positive().max(10000000), compare_at_price: z.union([z.coerce.number().positive().max(10000000), z.null()]).default(null), tag: z.enum(["Featured", "Best Seller", "New"]).nullable().default(null), stock: z.coerce.number().int().min(0).max(1000000), image: secureImage, active: z.boolean().default(true), is_featured: z.boolean().default(false) });
const categorySchema = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(2).max(120), short_name: z.string().trim().min(2).max(40), slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), subtitle: z.string().max(300).default(""), image: secureImage, active: z.boolean().default(true), sort_order: z.coerce.number().int().min(0).max(10000).default(0) });
async function ensureRowsChanged(result: unknown, message: string) {
  if (!Array.isArray(result) || result.length === 0) throw new Error(message);
}
const productImageBucket = "product-images";
const maxImageBytes = 5 * 1024 * 1024;
const imageTypes = {
  "image/jpeg": { extension: "jpg", signature: (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  "image/png": { extension: "png", signature: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/webp": { extension: "webp", signature: (bytes: Buffer) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" },
} as const;

function storedImagePath(imageUrl: string) {
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!projectUrl) return null;
  try {
    const url = new URL(imageUrl);
    const base = new URL(projectUrl);
    const prefix = `/storage/v1/object/public/${productImageBucket}/`;
    if (url.origin !== base.origin || !url.pathname.startsWith(prefix)) return null;
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    return /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(path) ? path : null;
  } catch {
    return null;
  }
}

async function removeStoredImage(imageUrl: string) {
  const path = storedImagePath(imageUrl);
  if (!path) return;
  await adminStorageRequest(`object/${productImageBucket}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [path] }),
  });
}

export async function uploadProductImageAction(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size < 1 || file.size > maxImageBytes) {
    throw new Error("Choose an image smaller than 5 MB.");
  }
  const type = file.type === "image/jpeg"
    ? imageTypes["image/jpeg"]
    : file.type === "image/png"
      ? imageTypes["image/png"]
      : file.type === "image/webp"
        ? imageTypes["image/webp"]
        : undefined;
  if (!type) throw new Error("Use a JPG, PNG, or WebP image.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!type.signature(bytes)) throw new Error("The selected file does not match its image type.");

  const path = `${randomUUID()}.${type.extension}`;
  await adminStorageRequest(`object/${productImageBucket}/${path}`, {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: bytes,
  });
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!projectUrl) throw new Error("Supabase is not configured.");
  return { url: `${projectUrl.replace(/\/$/, "")}/storage/v1/object/public/${productImageBucket}/${path}` };
}

export async function saveProductAction(formData: FormData) {
  const parsed = productSchema.safeParse({ id: formData.get("id") || undefined, name: formData.get("name"), slug: formData.get("slug"), category: formData.get("category"), description: formData.get("description") || "", full_description: formData.get("full_description") || "", price: formData.get("price"), compare_at_price: formData.get("compare_at_price") || null, tag: formData.get("tag") || null, stock: formData.get("stock"), image: formData.get("image") || "", active: formData.get("active") === "true" || formData.get("active") === "on", is_featured: formData.get("is_featured") === "on" });
  if (!parsed.success) throw new Error("Please check the product fields and try again.");
  const { id, ...values } = parsed.data;
  let oldImage: string | undefined;
  let cleanupEligible = !id;
  try {
    if (id) {
      const previous = await adminRequest(`products?select=image&id=eq.${id}`) as { image: string }[];
      oldImage = previous[0]?.image;
      cleanupEligible = true;
    }
    const result = await adminRequest(id ? `products?id=eq.${id}` : "products", { method: id ? "PATCH" : "POST", body: JSON.stringify(values) });
    await ensureRowsChanged(result, "The product was not saved. Refresh the dashboard and try again.");
  } catch (saveError) {
    if (cleanupEligible && values.image && values.image !== oldImage) {
      try {
        await removeStoredImage(values.image);
      } catch (cleanupError) {
        const detail = cleanupError instanceof Error ? cleanupError.message : "Unknown storage error.";
        const message = saveError instanceof Error ? saveError.message : "The product was not saved.";
        throw new Error(`${message} The newly uploaded image could not be removed: ${detail}`);
      }
    }
    throw saveError;
  }
  let warning: string | undefined;
  if (oldImage && oldImage !== values.image) {
    try {
      await removeStoredImage(oldImage);
    } catch {
      warning = "Product saved, but its previous image could not be removed from storage.";
    }
  }
  revalidatePath("/admin"); revalidatePath("/", "layout");
  return { warning };
}
export async function saveCategoryAction(formData: FormData) {
  const parsed = categorySchema.safeParse({ id: formData.get("id") || undefined, name: formData.get("name"), short_name: formData.get("short_name"), slug: formData.get("slug"), subtitle: formData.get("subtitle") || "", image: formData.get("image") || "", active: formData.get("active") === "on", sort_order: formData.get("sort_order") || 0 });
  if (!parsed.success) throw new Error("Please check the category fields and try again.");
  const { id, ...values } = parsed.data;
  const result = await adminRequest(id ? `categories?id=eq.${id}` : "categories", { method: id ? "PATCH" : "POST", body: JSON.stringify(values) });
  await ensureRowsChanged(result, "The category was not saved. Refresh the dashboard and try again.");
  revalidatePath("/", "layout"); revalidatePath("/admin");
}
export async function deleteCategoryAction(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const result = await adminRequest(`categories?id=eq.${id}`, { method: "DELETE" });
  await ensureRowsChanged(result, "The category was not deleted. It may still be in use by products.");
  revalidatePath("/", "layout"); revalidatePath("/admin");
}
export async function deleteProductAction(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const existing = await adminRequest(`products?select=image&id=eq.${id}`) as { image: string }[];
  const result = await adminRequest(`products?id=eq.${id}`, { method: "DELETE" });
  await ensureRowsChanged(result, "The product was not deleted. Refresh the dashboard and try again.");
  let warning: string | undefined;
  if (existing[0]?.image) {
    try {
      await removeStoredImage(existing[0].image);
    } catch {
      warning = "Product deleted, but its image could not be removed from storage.";
    }
  }
  revalidatePath("/admin"); revalidatePath("/", "layout");
  return { warning };
}
export async function updateOrderAction(formData: FormData) {
  const id = z.string().uuid().parse(formData.get("id"));
  const status = z.enum(["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "refunded"]).parse(formData.get("status"));
  const result = await adminRequest(`orders?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
  await ensureRowsChanged(result, "The order status was not updated. Refresh the dashboard and try again.");
  revalidatePath("/admin");
}
