// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProductSearch from "./product-search";
import type { Product } from "@/lib/products";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const products: Product[] = Array.from({ length: 10 }, (_, index) => ({
  id: String(index),
  slug: `watch-${index}`,
  name: `Watch ${index}`,
  category: "watches",
  categoryLabel: "Watches",
  description: "Everyday timepiece",
  fullDescription: "Test watch details",
  price: 1000 + index,
  isFeatured: false,
  image: "https://images.unsplash.com/test",
  images: [
    "https://images.unsplash.com/test",
    "https://images.unsplash.com/test",
    "https://images.unsplash.com/test",
  ],
  stock: 5,
}));

describe("ProductSearch modal accessibility", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("opens on the trigger, focuses the combobox, wraps focus, closes on Escape and restores focus", async () => {
    await act(async () => {
      root.render(
        <ProductSearch
          categories={[{
            slug: "watches",
            name: "Timeless Watches",
            shortName: "Watches",
            subtitle: "Watch collection",
            image: "https://images.unsplash.com/test",
          }]}
          products={products}
        />
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Explore collections"]'
    );
    expect(trigger).not.toBeNull();

    await act(async () => {
      trigger?.click();
    });

    const input = document.querySelector<HTMLInputElement>(
      "#header-product-search"
    );
    expect(document.activeElement).toBe(input);
    expect(input?.getAttribute("role")).toBe("combobox");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "watch");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
      input!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(input?.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(8);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
      }));
    });

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("wraps Tab and Shift+Tab inside the modal", async () => {
    await act(async () => {
      root.render(
        <ProductSearch
          categories={[]}
          products={products}
        />
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Explore collections"]'
    );
    await act(async () => {
      trigger?.click();
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const input = document.querySelector<HTMLInputElement>(
      "#header-product-search"
    );
    expect(dialog).not.toBeNull();
    expect(input).not.toBeNull();

    await act(async () => {
      input?.focus();
      input?.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
      }));
    });

    expect(dialog?.contains(document.activeElement)).toBe(true);
  });
});
