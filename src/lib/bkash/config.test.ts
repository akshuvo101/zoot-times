import { describe, expect, it } from "vitest";
import { getBkashConfig } from "./config";
import { BkashError } from "./errors";

const validSandboxEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  BKASH_ENVIRONMENT: "sandbox",
  BKASH_BASE_URL: "https://tokenized.sandbox.bka.sh/v1.2.0-beta",
  BKASH_APP_KEY: "test-app-key",
  BKASH_APP_SECRET: "test-app-secret",
  BKASH_USERNAME: "test-user",
  BKASH_PASSWORD: "test-password",
  NEXT_PUBLIC_SITE_URL: "https://shop.example",
};

describe("bKash configuration", () => {
  it("fails safely when merchant credentials are missing", () => {
    try {
      getBkashConfig({
        ...validSandboxEnvironment,
        BKASH_APP_SECRET: "",
      });
      throw new Error("Expected missing credentials to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(BkashError);
      expect(error).toMatchObject({
        kind: "configuration",
        safeCode: "bkash_not_configured",
      });
      expect((error as Error).message).not.toContain("test-app");
    }
  });

  it("refuses production bKash configuration", () => {
    expect(() => getBkashConfig({
      ...validSandboxEnvironment,
      BKASH_ENVIRONMENT: "production",
    })).toThrowError(
      expect.objectContaining({ safeCode: "bkash_sandbox_only" })
    );
  });
});
