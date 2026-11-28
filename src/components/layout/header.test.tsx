// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Header from "./header";

const route = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/components/layout/product-search", () => ({ default: () => null }));
vi.mock("@/context/cart-context", () => ({ useCart: () => ({ itemCount: 0 }) }));

describe("storefront header active navigation", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    route.pathname = "/";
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

  it.each([
    ["/", "/"],
    ["/shop", "/shop"],
    ["/shop/watches", "/shop"],
    ["/product/classic-watch", "/shop"],
    ["/about", "/about"],
    ["/contact", "/contact"],
  ])("marks %s as the current route for %s", async (pathname, activeHref) => {
    route.pathname = pathname;

    await act(async () => {
      root.render(<Header categories={[]} products={[]} />);
    });

    const activeLinks = container.querySelectorAll(
      'nav[aria-label="Main navigation"] a[aria-current="page"]'
    );
    expect(activeLinks).toHaveLength(1);
    expect(activeLinks[0].getAttribute("href")).toBe(activeHref);
  });

  it("updates the mobile active state when the route changes", async () => {
    route.pathname = "/shop/watches";

    await act(async () => {
      root.render(<Header categories={[]} products={[]} />);
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]')?.click();
    });

    expect(
      container.querySelector('nav[aria-label="Mobile navigation"] a[aria-current="page"]')?.getAttribute("href")
    ).toBe("/shop");

    route.pathname = "/about";
    await act(async () => {
      root.render(<Header categories={[]} products={[]} />);
    });

    expect(
      container.querySelector('nav[aria-label="Mobile navigation"] a[aria-current="page"]')?.getAttribute("href")
    ).toBe("/about");
  });
});
