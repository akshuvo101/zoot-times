"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, LoaderCircle, Search } from "lucide-react";
import type { AdminProductPage } from "@/lib/admin/product-list";
import { categoryDisplayName } from "@/lib/admin/product-filters";
import { filterProductsAction } from "../actions/product-list";
import ProductCard from "./product-card";
import { EmptyState } from "./admin-controls";

type CategoryOption = { name: string; slug: string };
type ProductOption = { name: string; slug: string };
type Filters = { productSlug: string; category: string; status: "" | "active" | "inactive" };

type Props = {
  categories: CategoryOption[];
  productOptions: ProductOption[];
  initialPage: AdminProductPage;
  initialFilters: Filters;
  form: string;
  editId: string;
};

export default function ProductManager({ categories, productOptions, initialPage, initialFilters, form, editId }: Props) {
  const [products, setProducts] = useState(initialPage.products);
  const [availableProducts, setAvailableProducts] = useState(productOptions);
  const [totalCount, setTotalCount] = useState(initialPage.totalCount);
  const [currentPage, setCurrentPage] = useState(initialPage.currentPage);
  const [totalPages, setTotalPages] = useState(initialPage.totalPages);
  const [productSlug, setProductSlug] = useState(initialFilters.productSlug);
  const [category, setCategory] = useState(initialFilters.category);
  const [status, setStatus] = useState(initialFilters.status);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const searchPopover = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !searchPopover.current?.contains(event.target)) setOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [open]);

  const selectedProduct = availableProducts.find((product) => product.slug === productSlug);
  const hasFilters = Boolean(productSlug || category || status);

  async function loadProducts(filters: Filters, page: number) {
    setPending(true);
    setError("");
    try {
      const result = await filterProductsAction({ ...filters, page });
      setProducts(result.products);
      setTotalCount(result.totalCount);
      setCurrentPage(result.currentPage);
      setTotalPages(result.totalPages);
      updateAddress(filters, result.currentPage);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Products could not be loaded.");
    } finally {
      setPending(false);
    }
  }

  function applyFilters(filters: Filters = { productSlug, category, status }) {
    setOpen(false);
    void loadProducts(filters, 1);
  }

  function clearFilters() {
    const cleared = { productSlug: "", category: "", status: "" as const };
    setProductSlug("");
    setCategory("");
    setStatus("");
    applyFilters(cleared);
  }

  async function handleDeleteComplete(slug: string) {
    setAvailableProducts((available) => available.filter((product) => product.slug !== slug));
    const nextProductSlug = productSlug === slug ? "" : productSlug;
    if (nextProductSlug !== productSlug) setProductSlug(nextProductSlug);
    await loadProducts({ productSlug: nextProductSlug, category, status }, currentPage);
  }

  function updateAddress(filters: Filters, page: number) {
    const params = new URLSearchParams({ view: "products" });
    if (form === "add") params.set("form", "add");
    if (editId) params.set("edit", editId);
    if (page > 1) params.set("page", String(page));
    if (filters.productSlug) params.set("product", filters.productSlug);
    if (filters.category) params.set("category", filters.category);
    if (filters.status) params.set("status", filters.status);
    window.history.replaceState(window.history.state, "", `/admin?${params.toString()}`);
  }

  function editHref(id: string) {
    const params = new URLSearchParams({ view: "products", edit: id });
    if (currentPage > 1) params.set("page", String(currentPage));
    if (productSlug) params.set("product", productSlug);
    if (category) params.set("category", category);
    if (status) params.set("status", status);
    return `/admin?${params.toString()}`;
  }

  return (
    <>
      <div className="admin-panel rounded-xl border border-[#273444] bg-[#151E29] p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(200px,1fr)_200px_170px_auto]">
          <div ref={searchPopover} className="relative">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls="product-filter-options"
              disabled={pending}
              onClick={() => setOpen((isOpen) => !isOpen)}
              className="admin-input relative flex w-full items-center !flex-row justify-start gap-3 pr-11 text-left disabled:opacity-60"
            >
              <span className="inline-flex min-w-0 flex-1 items-center gap-2">
                <Search
                  size={17}
                  className="shrink-0 text-[#94A3B8]"
                />
                <span className="truncate">
                  {selectedProduct?.name ?? "Search products"}
                </span>
              </span>

              <ChevronDown
                size={17}
                className={`absolute right-4 top-1/2 -translate-y-1/2 text-[#94A3B8] transition-transform ${open ? "rotate-180" : ""
                  }`}
              />
            </button>
            {open && (
              <div
                id="product-filter-options"
                role="listbox"
                aria-label="Choose a product"
                className="absolute left-0 right-0 top-full z-40 mt-2 max-h-72 overflow-y-auto rounded-lg border border-[#273444] bg-[#151E29] p-1.5 shadow-xl"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={!productSlug}
                  onClick={() => {
                    setProductSlug("");
                    applyFilters({ productSlug: "", category, status });
                  }}
                  className="flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm text-[#F1F5F9] hover:bg-[#1B2633]"
                >
                  All Products
                  {!productSlug && <Check size={16} className="text-[#d8b66a]" />}
                </button>
                {availableProducts.map((product) => (
                  <button
                    key={product.slug}
                    type="button"
                    role="option"
                    aria-selected={product.slug === productSlug}
                    onClick={() => {
                      setProductSlug(product.slug);
                      applyFilters({ productSlug: product.slug, category, status });
                    }}
                    className="flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm text-[#F1F5F9] hover:bg-[#1B2633]"
                  >
                    <span className="truncate">{product.name}</span>
                    {product.slug === productSlug && <Check size={16} className="ml-2 shrink-0 text-[#d8b66a]" />}
                  </button>
                ))}
                {availableProducts.length === 0 && <p className="px-3 py-4 text-sm text-[#94A3B8]">No products available.</p>}
              </div>
            )}
          </div>

          <label>
            <span className="sr-only">Filter by category</span>
            <select value={category} disabled={pending} onChange={(event) => setCategory(event.target.value)} className="admin-input disabled:opacity-60">
              <option value="">All categories</option>
              {categories.map((item) => <option key={item.slug} value={item.slug}>{categoryDisplayName(item.slug, item.name)}</option>)}
            </select>
          </label>

          <label>
            <span className="sr-only">Filter by product status</span>
            <select value={status} disabled={pending} onChange={(event) => setStatus(event.target.value as Filters["status"])} className="admin-input disabled:opacity-60">
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => applyFilters()}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#d8b66a] px-4 text-sm font-medium text-[#101720] hover:bg-[#ead6a5] disabled:opacity-60"
            >
              {pending && <LoaderCircle size={16} className="animate-spin" />}
              {pending ? "Updating…" : "Filter"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={clearFilters}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#273444] px-3 text-sm text-[#94A3B8] hover:bg-[#1B2633] disabled:opacity-60"
            >
              Clear
            </button>
          </div>
        </div>
        {pending && <p role="status" className="mt-3 text-xs text-[#94A3B8]">Updating products…</p>}
        {error && <p role="alert" className="mt-3 rounded-lg border border-red-400/30 bg-red-950/30 px-3 py-2 text-sm text-red-200">{error}</p>}
      </div>

      <section className="admin-panel rounded-xl border border-[#273444] bg-[#151E29] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 border-b border-[#273444] pb-4">
          <p aria-live="polite" className="text-sm font-medium text-[#F1F5F9]">{totalCount} {totalCount === 1 ? "product" : "products"}</p>
          <p className="text-xs text-[#94A3B8]">Page {currentPage} of {totalPages}</p>
        </div>
        {products.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                editHref={editHref(product.id)}
                onDeleted={() => handleDeleteComplete(product.slug)}
              />
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <EmptyState
              title={hasFilters ? "No matching products" : "No products yet"}
              detail={hasFilters ? "Try changing the search or filters." : "Add your first product to publish it in the storefront."}
            />
          </div>
        )}
        {totalPages > 1 && (
          <div className="mt-5 flex items-center justify-between border-t border-[#273444] pt-4">
            <button
              type="button"
              disabled={pending || currentPage <= 1}
              onClick={() => void loadProducts({ productSlug, category, status }, currentPage - 1)}
              className="inline-flex min-h-11 items-center rounded-lg border border-[#273444] px-4 text-sm font-medium text-[#F1F5F9] hover:bg-[#1B2633] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={pending || currentPage >= totalPages}
              onClick={() => void loadProducts({ productSlug, category, status }, currentPage + 1)}
              className="inline-flex min-h-11 items-center rounded-lg border border-[#273444] px-4 text-sm font-medium text-[#F1F5F9] hover:bg-[#1B2633] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </section>
    </>
  );
}
