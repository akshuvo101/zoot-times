"use client";

import Image from "next/image";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import type { AdminProduct } from "@/lib/admin/product-list";
import { categoryDisplayName } from "@/lib/admin/product-filters";
import { deleteProductAction } from "../actions/data";
import { ConfirmActionButton } from "./admin-controls";

export default function ProductCard({ product, editHref, onDeleted }: { product: AdminProduct; editHref: string; onDeleted: () => void }) {
  return (
    <article className="admin-record-card flex min-w-0 gap-3 rounded-xl border border-[#273444] p-3 sm:gap-4">
      <Thumbnail src={product.image} alt={product.name} large />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-medium text-[#F1F5F9]">{product.name}</h3>
            <p className="mt-0.5 truncate text-xs text-[#94A3B8]">{categoryDisplayName(product.category)}</p>
          </div>
          <StatusBadge active={product.active} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
          <span className="font-semibold text-[#F1F5F9]">{money(product.price)}</span>
          {product.compare_at_price && <span className="line-through">{money(product.compare_at_price)}</span>}
          <span>{product.stock > 0 ? `${product.stock} in stock` : "Out of stock"}</span>
        </div>
        <div className="mt-2"><HomepageBadge featured={product.is_featured} tag={product.tag} /></div>
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-3">
          <Link href={editHref} className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-[#ead6a5] hover:bg-[#1B2633]">Edit</Link>
          <ConfirmActionButton
            id={product.id}
            action={deleteProductAction}
            label="Delete"
            confirmMessage={`Delete "${product.name}"? This cannot be undone.`}
            onComplete={onDeleted}
          />
        </div>
      </div>
    </article>
  );
}

export function Thumbnail({ src, alt, large = false }: { src: string; alt: string; large?: boolean }) {
  return (
    <div className={`${large ? "h-20 w-20" : "h-11 w-11"} relative shrink-0 overflow-hidden rounded-lg bg-[#101720]`}>
      {src ? <Image src={src} alt={alt} fill unoptimized sizes={large ? "80px" : "44px"} className="object-cover" /> : <div className="flex h-full items-center justify-center text-[#94A3B8]"><ShoppingBag size={large ? 24 : 17} /></div>}
    </div>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-medium ${active ? "bg-emerald-950/60 text-emerald-300" : "bg-[#1B2633] text-[#94A3B8]"}`}>{active ? "Active" : "Inactive"}</span>;
}

function HomepageBadge({ featured, tag }: { featured: boolean; tag: AdminProduct["tag"] }) {
  const section = tag === "New" ? "New Arrival" : tag;
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${featured ? "bg-[#d8b66a]/15 text-[#ead6a5]" : "bg-[#1B2633] text-[#94A3B8]"}`}>{featured ? "Featured" : "Not Featured"}</span>
      {section && section !== "Featured" && <span className="inline-flex rounded-full bg-[#1B2633] px-2.5 py-1 text-[11px] font-medium text-[#94A3B8]">{section}</span>}
    </div>
  );
}

const money = (value: number) => `৳${Number(value || 0).toLocaleString("en-BD")}`;
