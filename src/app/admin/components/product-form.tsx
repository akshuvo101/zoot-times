"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { saveProductAction, uploadProductImageAction } from "../actions/data";

type Product = {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  full_description: string;
  price: number;
  compare_at_price: number | null;
  tag: "Featured" | "Best Seller" | "New" | null;
  is_featured: boolean;
  stock: number;
  image: string;
  active: boolean;
};

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageSize = 5 * 1024 * 1024;

export default function ProductForm({ categories, product }: { categories: { name: string; slug: string }[]; product?: Product }) {
  const router = useRouter();
  const [imageUrl, setImageUrl] = useState(product?.image ?? "");
  const [preview, setPreview] = useState(product?.image ?? "");
  const [uploading, setUploading] = useState(false);
  const [needsUpload, setNeedsUpload] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => {
    if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
  }, [preview]);

  async function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setError("");
    if (!imageTypes.includes(file.type) || file.size > maxImageSize) {
      setError("Choose a JPG, PNG, or WebP image smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    setPreview(URL.createObjectURL(file));
    setNeedsUpload(true);
    setUploading(true);
    try {
      const uploadData = new FormData();
      uploadData.set("file", file);
      const uploaded = await uploadProductImageAction(uploadData);
      setImageUrl(uploaded.url);
      setNeedsUpload(false);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The image could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading || needsUpload) {
      setError("Wait for the image upload to finish before saving.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const formData = new FormData(event.currentTarget);
      formData.set("image", imageUrl);
      const result = await saveProductAction(formData);
      router.push(result.warning ? "/admin?view=products&notice=image-cleanup" : "/admin?view=products&notice=saved");
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The product could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function clearImage() {
    if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    setPreview("");
    setImageUrl("");
    setNeedsUpload(false);
    setError("");
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {product && <input type="hidden" name="id" value={product.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Product name" name="name" required defaultValue={product?.name} />
        <Field label="URL slug" name="slug" required defaultValue={product?.slug} />
        <label className="block text-sm font-medium text-[#383730]">
          Category
          <select name="category" required defaultValue={product?.category || categories[0]?.slug} className="admin-input mt-1.5">
            {categories.map((category) => <option key={category.slug} value={category.slug}>{category.name}</option>)}
          </select>
        </label>
        <Field label="Price (BDT)" name="price" type="number" min="0.01" step="0.01" required defaultValue={product?.price} />
        <Field label="Compare-at price (optional)" name="compare_at_price" type="number" min="0.01" step="0.01" defaultValue={product?.compare_at_price ?? ""} />
        <Field label="Stock quantity" name="stock" type="number" min="0" step="1" required defaultValue={product?.stock ?? 0} />
        <label className="block text-sm font-medium text-[#383730]">
          Homepage section / product badge
          <select name="tag" defaultValue={product?.tag ?? ""} className="admin-input mt-1.5">
            <option value="">No section</option>
            <option>Featured</option>
            <option>Best Seller</option>
            <option value="New">New Arrival</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-[#383730]">
          Status
          <select name="active" defaultValue={product?.active === false ? "false" : "true"} className="admin-input mt-1.5">
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-[#383730] sm:col-span-2">
          <input name="is_featured" type="checkbox" defaultChecked={product?.is_featured ?? false} className="h-4 w-4 accent-[#d8b66a]" />
          Show on Homepage
        </label>
        <p className="-mt-3 text-xs leading-5 text-[#94A3B8] sm:col-span-2">Adds this product to Featured. Best Seller and New Arrival are selected above.</p>
        <label className="block text-sm font-medium text-[#383730] sm:col-span-2">
          Short description
          <textarea name="description" rows={2} defaultValue={product?.description} className="admin-input mt-1.5" />
        </label>
        <label className="block text-sm font-medium text-[#383730] sm:col-span-2">
          Product details
          <textarea name="full_description" rows={4} defaultValue={product?.full_description} className="admin-input mt-1.5" />
        </label>
      </div>

      <div>
        <span className="block text-sm font-medium text-[#383730]">Product image</span>
        <input type="hidden" name="image" value={imageUrl} />
        <div className="mt-2 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-[#273444] bg-[#1B2633] p-4">
          {preview ? (
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-[#101720]">
              <Image src={preview} alt="Product image preview" fill unoptimized sizes="96px" className="object-cover" />
            </div>
          ) : (
            <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-[#101720] text-[#94A3B8]"><ImagePlus size={27} /></div>
          )}
          <div className="min-w-0 flex-1">
            <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-[#273444] bg-[#151E29] px-4 text-sm font-medium text-[#F1F5F9] hover:bg-[#1B2633]">
              {uploading ? <><LoaderCircle size={16} className="mr-2 animate-spin" />Uploading image…</> : "Choose image"}
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading || saving} onChange={selectImage} className="sr-only" />
            </label>
            <p className="mt-2 text-xs leading-5 text-[#94A3B8]">JPG, PNG, or WebP · up to 5 MB. On phones, choose from your gallery or camera if offered.</p>
            {needsUpload && <p className="mt-1 text-xs font-medium text-amber-300">Upload did not complete. Try choosing the image again.</p>}
          </div>
          {preview && <button type="button" onClick={clearImage} disabled={uploading || saving} aria-label="Remove product image" className="flex h-11 w-11 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#101720]"><X size={18} /></button>}
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-3 border-t border-[#273444] pt-5">
        <button disabled={saving || uploading || needsUpload || categories.length === 0} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#282720] px-5 text-sm font-semibold text-white hover:bg-[#3a382e] disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? "Saving…" : product ? "Save changes" : "Add product"}
        </button>
        <button type="button" onClick={() => router.push("/admin?view=products")} className="min-h-11 rounded-lg border border-[#273444] bg-[#151E29] px-5 text-sm font-medium text-[#F1F5F9] hover:bg-[#1B2633]">Cancel</button>
      </div>
    </form>
  );
}

function Field({ label, name, type = "text", required = false, min, step, defaultValue }: { label: string; name: string; type?: string; required?: boolean; min?: string; step?: string; defaultValue?: string | number }) {
  return (
    <label className="block text-sm font-medium text-[#383730]">
      {label}
      <input name={name} type={type} required={required} min={min} step={step} defaultValue={defaultValue} className="admin-input mt-1.5" />
    </label>
  );
}
