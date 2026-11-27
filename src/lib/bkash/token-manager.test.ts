import { describe, expect, it } from "vitest";
import type { BkashConfig } from "./config";
import { BkashTokenManager } from "./token-manager";

const config: BkashConfig = {
  environment: "sandbox",
  apiRoot: new URL("https://tokenized.sandbox.bka.sh/v1.2.0-beta"),
  appKey: "test-app-key",
  appSecret: "test-app-secret",
  username: "test-user",
  password: "test-password",
  siteUrl: new URL("https://shop.example"),
};

function tokenResponse(accessToken: string, refreshToken: string) {
  return new Response(JSON.stringify({
    statusCode: "0000",
    id_token: accessToken,
    refresh_token: refreshToken,
    expires_in: "3600",
  }), { status: 200 });
}

describe("BkashTokenManager", () => {
  it("grants once and reuses the access token until its refresh window", async () => {
    let now = 1_000_000;
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let tokenSequence = 0;
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      tokenSequence += 1;
      return tokenResponse(`access-${tokenSequence}`, `refresh-${tokenSequence}`);
    };
    const manager = new BkashTokenManager(config, fetcher, () => now);

    await expect(manager.getToken()).resolves.toBe("access-1");
    await expect(manager.getToken()).resolves.toBe("access-1");
    expect(calls).toHaveLength(1);

    now += 56 * 60 * 1000;
    await expect(manager.getToken()).resolves.toBe("access-2");
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain("/tokenized/checkout/token/refresh");
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({
      refresh_token: "refresh-1",
    });
  });

  it("shares an in-flight grant request across concurrent calls", async () => {
    let release!: (response: Response) => void;
    let callCount = 0;
    const fetcher: typeof fetch = async () => {
      callCount += 1;
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    };
    const manager = new BkashTokenManager(config, fetcher);

    const first = manager.getToken();
    const second = manager.getToken();
    expect(callCount).toBe(1);
    release(tokenResponse("access-1", "refresh-1"));
    await expect(Promise.all([first, second])).resolves.toEqual(["access-1", "access-1"]);
  });
});
