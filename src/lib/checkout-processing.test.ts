import { describe, expect, it } from "vitest";
import {
  CheckoutSubmissionGuard,
  nextCheckoutProcessingState,
} from "./checkout-processing";

describe("checkout processing state", () => {
  it("moves through processing, success and failure states", () => {
    expect(nextCheckoutProcessingState("idle", "submit")).toBe("processing");
    expect(nextCheckoutProcessingState("processing", "success")).toBe("success");
    expect(nextCheckoutProcessingState("processing", "validation_error")).toBe("failed");
    expect(nextCheckoutProcessingState("processing", "network_error")).toBe("network_error");
  });

  it("allows retry after network failure", () => {
    expect(nextCheckoutProcessingState("network_error", "retry")).toBe("processing");
  });

  it("prevents concurrent duplicate submissions with the same key", async () => {
    let release!: () => void;
    const operation = new Promise<string>((resolve) => {
      release = () => resolve("unexpected-first");
    });
    const guard = new CheckoutSubmissionGuard();
    const first = guard.run("same-key", () => operation);
    const second = guard.run("same-key", () => Promise.resolve("unexpected"));

    release();
    await expect(Promise.all([first, second])).resolves.toEqual([
      "unexpected-first",
      "unexpected-first",
    ]);
  });

  it("allows a retry after the previous operation completes", async () => {
    const guard = new CheckoutSubmissionGuard();
    await expect(guard.run("retry-key", async () => "first")).resolves.toBe("first");
    await expect(guard.run("retry-key", async () => "second")).resolves.toBe("second");
  });
});
