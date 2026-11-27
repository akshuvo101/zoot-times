import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { mockCookie } = vi.hoisted(() => ({
  mockCookie: vi.fn(() => ({ value: "test-access-token" })),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: mockCookie })),
}));

let adminRequest: typeof import("./server")["adminRequest"];
let getAdminSession: typeof import("./server")["getAdminSession"];
const fetchMock = vi.spyOn(globalThis, "fetch");

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.resetModules();
  ({ adminRequest, getAdminSession } = await import("./server"));
});

afterAll(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  fetchMock.mockReset();
  mockCookie.mockClear();
});

function mockUnauthorizedOwnerProfile() {
  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify({
      id: "00000000-0000-4000-8000-000000000001",
      email: "owner@gmail.com",
    }), { status: 200 }))
    .mockResolvedValueOnce(new Response("[]", { status: 200 }));
}

describe("server-side owner authorization", () => {
  it("returns no admin session if the signed-in user lacks the owner profile", async () => {
    mockUnauthorizedOwnerProfile();

    await expect(getAdminSession()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("blocks protected data requests before reaching the requested table", async () => {
    mockUnauthorizedOwnerProfile();

    await expect(adminRequest("orders")).rejects.toThrow(
      "Your owner session has expired or is not authorized. Please sign in again."
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain(
      "https://project.example/rest/v1/orders"
    );
  });
});
