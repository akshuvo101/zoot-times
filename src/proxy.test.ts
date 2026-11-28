import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

describe("security response headers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses a per-request nonce and restricts production script and connection sources", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");

    const response = proxy(new NextRequest("https://store.example/shop"));
    const csp = response.headers.get("content-security-policy") ?? "";
    const nonce = csp.match(/'nonce-([^']+)'/)?.[1];

    expect(nonce).toBeTruthy();
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' https://project.supabase.co");
    expect(csp.split("; ").find((directive) => directive.startsWith("style-src "))).toBe(
      `style-src 'self' 'nonce-${nonce}'`
    );
    expect(csp).toContain("style-src-attr 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("allows inline styles needed by Next.js development tools outside production", () => {
    vi.stubEnv("NODE_ENV", "development");

    const response = proxy(new NextRequest("https://store.example/admin"));
    const csp = response.headers.get("content-security-policy") ?? "";

    expect(csp.split("; ").find((directive) => directive.startsWith("style-src "))).toBe(
      "style-src 'self' 'unsafe-inline'"
    );
  });

  it("generates a different nonce for each request", () => {
    vi.stubEnv("NODE_ENV", "production");

    const first = proxy(new NextRequest("https://store.example/"));
    const second = proxy(new NextRequest("https://store.example/"));

    expect(first.headers.get("content-security-policy")).not.toBe(
      second.headers.get("content-security-policy")
    );
  });
});
