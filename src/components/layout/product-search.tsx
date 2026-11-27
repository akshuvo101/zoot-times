
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  Search,
  X,
  ArrowUpRight,
  Watch,
  Gem,
  Droplets,
  LayoutGrid,
  Sparkles,
} from "lucide-react";
import type { Category, Product } from "@/lib/products";
import {
  getNextSearchIndex,
  getVisibleSearchResults,
} from "@/lib/product-search";

function getCategoryIcon(slug: string) {
  if (slug.includes("watch")) return Watch;
  if (slug.includes("perfume")) return Droplets;
  if (slug.includes("jewel")) return Gem;
  return Sparkles;
}

export default function ProductSearch({
  categories,
  products,
}: {
  categories: Category[];
  products: Product[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const router = useRouter();
  const dialogRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const visibleResults = getVisibleSearchResults(products, query);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const trigger = triggerRef.current;
    const dialog = dialogRef.current;

    inputRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }

      if (event.key === "Tab" && dialog) {
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => !element.hasAttribute("hidden"));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!dialog.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }

    }

    function handleFocusIn(event: FocusEvent) {
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) {
        inputRef.current?.focus();
      }
    }

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      trigger?.focus();
    };
  }, [open]);

  function closeMenu() {
    setOpen(false);
  }

  function submitSearch() {
    const term = query.trim();
    if (!term) return;
    closeMenu();
    router.push(`/shop?q=${encodeURIComponent(term)}`);
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        getNextSearchIndex(current, "next", visibleResults.length)
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        getNextSearchIndex(current, "previous", visibleResults.length)
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeIndex >= 0 && visibleResults[activeIndex]) {
        closeMenu();
        router.push(`/product/${visibleResults[activeIndex].slug}`);
      } else {
        submitSearch();
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    }
  }

  return (
    <>
      {/* Discovery Trigger */}
      <button
        type="button"
        ref={triggerRef}
        aria-label="Explore collections"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="group relative inline-flex h-10 w-10 items-center justify-center text-[#d8b66a] transition duration-300 hover:text-white"
      >
        <Search
          size={21}
          strokeWidth={1.6}
          className="transition-transform duration-300 group-hover:scale-110"
        />
        <span className="absolute bottom-0 left-1/2 h-px w-0 -translate-x-1/2 bg-[#d8b66a] transition-all duration-300 group-hover:w-5" />
      </button>

      {/* Portal: Render outside Header stacking context */}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[99999] grid place-items-center overflow-y-auto bg-black/80 p-3 backdrop-blur-md sm:p-5"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeMenu();
              }
            }}
          >
            <section
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="product-search-title"
              className="relative my-auto max-h-[calc(100dvh-24px)] w-full max-w-3xl overflow-y-auto overscroll-contain border border-[#d8b66a]/25 bg-[#15130f] shadow-[0_25px_100px_rgba(0,0,0,0.75)] sm:max-h-[calc(100dvh-40px)]"
            >
              {/* Decorative top line */}
              <div className="sticky top-0 z-10 h-[2px] w-full bg-gradient-to-r from-transparent via-[#d8b66a] to-transparent" />

              <div className="p-5 sm:p-8 md:p-10">
                {/* Header */}
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <Sparkles size={13} className="text-[#d8b66a]" />
                      <p className="text-[9px] font-medium tracking-[3px] text-[#d8b66a]">
                        THE ZOOT TIMES EXPERIENCE
                      </p>
                    </div>

                    <h2 id="product-search-title" className="mt-3 font-serif text-3xl text-[#eee5d5] sm:text-4xl">
                      Discover Your{" "}
                      <span className="italic text-[#d8b66a]">Style</span>
                    </h2>

                    <p className="mt-2 max-w-md text-xs leading-6 text-[#a49d90] sm:text-sm">
                      Explore our curated collections and find something
                      extraordinary.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={closeMenu}
                    aria-label="Close collections"
                    className="flex h-9 w-9 shrink-0 items-center justify-center border border-white/10 text-[#a49d90] transition duration-300 hover:border-[#d8b66a]/50 hover:bg-[#d8b66a]/10 hover:text-[#e3c47e]"
                  >
                    <X size={18} />
                  </button>
                </div>

                <form
                  role="search"
                  onSubmit={(event) => {
                    event.preventDefault();
                    submitSearch();
                  }}
                  className="mt-6 sm:mt-7"
                >
                  <label htmlFor="header-product-search" className="sr-only">
                    Search products by name or description
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search
                        size={17}
                        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#d8b66a]"
                      />
                      <input
                        ref={inputRef}
                        id="header-product-search"
                        type="search"
                        role="combobox"
                        value={query}
                        onChange={(event) => {
                          setQuery(event.target.value);
                          setActiveIndex(-1);
                        }}
                        onKeyDown={handleSearchKeyDown}
                        aria-autocomplete="list"
                        aria-controls={query.trim() ? "header-search-results" : undefined}
                        aria-expanded={Boolean(query.trim())}
                        aria-activedescendant={
                          activeIndex >= 0
                            ? `header-search-result-${activeIndex}`
                            : undefined
                        }
                        placeholder="Search products"
                        autoComplete="off"
                        className="h-12 w-full border border-white/10 bg-[#25231f] pl-11 pr-4 text-sm text-[#eee5d5] outline-none transition placeholder:text-[#81796d] focus:border-[#d8b66a]"
                      />
                    </div>
                    <button type="submit" disabled={!query.trim()} className="h-12 min-w-24 border border-[#d8b66a]/40 px-4 text-[10px] tracking-widest text-[#e3c47e] disabled:cursor-not-allowed disabled:opacity-40">
                      SEARCH
                    </button>
                  </div>

                  {query.trim() && (
                    <p role="status" aria-live="polite" className="sr-only">
                      {visibleResults.length > 0
                        ? `${visibleResults.length} product result${visibleResults.length === 1 ? "" : "s"} available`
                        : "No products found"}
                    </p>
                  )}

                  {query.trim() && (
                    <div
                      id="header-search-results"
                      role="listbox"
                      aria-label="Product search results"
                      className="mt-3 max-h-52 overflow-y-auto border border-white/10"
                    >
                      {visibleResults.length > 0 ? visibleResults.map((product, index) => (
                        <button
                          id={`header-search-result-${index}`}
                          role="option"
                          aria-selected={activeIndex === index}
                          key={product.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => {
                            closeMenu();
                            router.push(`/product/${product.slug}`);
                          }}
                          className={`flex min-h-12 w-full items-center justify-between gap-4 border-b border-white/10 px-4 text-left text-sm last:border-b-0 ${
                            activeIndex === index
                              ? "bg-[#d8b66a]/10 text-[#ead6a5]"
                              : "text-[#c5beb1]"
                          }`}
                        >
                          <span>{product.name}</span>
                          <span className="text-[9px] tracking-wider text-[#a99b7d]">
                            {product.categoryLabel.toUpperCase()}
                          </span>
                        </button>
                      )) : (
                        <p role="status" className="px-4 py-4 text-sm text-[#a49d90]">
                          No products found. Try another name or description.
                        </p>
                      )}
                    </div>
                  )}
                </form>

                {/* All Products */}
                <Link
                  href="/shop"
                  onClick={closeMenu}
                  className="group mt-6 flex items-center justify-between gap-4 border border-[#d8b66a]/30 bg-gradient-to-r from-[#d8b66a]/10 to-transparent p-4 transition duration-300 hover:border-[#d8b66a]/70 hover:from-[#d8b66a]/15 sm:mt-7 sm:p-5"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-11 w-11 items-center justify-center border border-[#d8b66a]/30 bg-[#d8b66a]/10 text-[#e3c47e] sm:h-12 sm:w-12">
                      <LayoutGrid size={22} strokeWidth={1.5} />
                    </div>

                    <div>
                      <p className="font-serif text-xl text-[#eee5d5] sm:text-2xl">
                        All Products
                      </p>
                      <p className="mt-1 text-[9px] tracking-wider text-[#a49d90]">
                        EXPLORE THE COMPLETE COLLECTION
                      </p>
                    </div>
                  </div>

                  <ArrowUpRight
                    size={21}
                    className="shrink-0 text-[#d8b66a] transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1"
                  />
                </Link>

                {/* Categories */}
                <div className="mt-6 sm:mt-7">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[10px] tracking-[2.5px] text-[#a49d90]">
                      EXPLORE BY CATEGORY
                    </p>
                    <span className="ml-4 h-px flex-1 bg-white/10" />
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {categories.map((category) => {
                      const Icon = getCategoryIcon(category.slug);

                      return (
                        <Link
                          key={category.slug}
                          href={`/shop/${category.slug}`}
                          onClick={closeMenu}
                          className="group flex min-h-[115px] flex-col justify-between border border-white/10 bg-white/[0.025] p-4 transition duration-300 hover:-translate-y-1 hover:border-[#d8b66a]/50 hover:bg-[#d8b66a]/[0.07] sm:min-h-[130px] sm:p-5"
                        >
                          <div className="flex items-start justify-between">
                            <Icon
                              size={24}
                              strokeWidth={1.4}
                              className="text-[#d8b66a] transition-transform duration-300 group-hover:scale-110"
                            />

                            <ArrowUpRight
                              size={15}
                              className="text-[#746d60] transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-[#d8b66a]"
                            />
                          </div>

                          <div>
                            <h3 className="font-serif text-lg text-[#e8dfd0] transition group-hover:text-[#e3c47e] sm:text-xl">
                              {category.shortName}
                            </h3>

                            <p className="mt-1 text-[9px] tracking-[1.5px] text-[#81796d]">
                              EXPLORE COLLECTION
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                {/* Footer */}
                <div className="mt-6 flex flex-col items-center justify-between gap-2 border-t border-white/10 pt-4 sm:mt-7 sm:flex-row">
                  <p className="text-center text-[9px] tracking-[2px] text-[#81796d]">
                    THE ART OF THE COZY LIFESTYLE
                  </p>

                  <span className="text-[9px] tracking-[2px] text-[#d8b66a]/70">
                    ZOOT TIMES
                  </span>
                </div>
              </div>
            </section>
          </div>,
          document.body
        )}
    </>
  );
}
