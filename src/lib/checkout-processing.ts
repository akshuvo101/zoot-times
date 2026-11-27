export type CheckoutProcessingState =
  | "idle"
  | "processing"
  | "success"
  | "failed"
  | "network_error";

export function nextCheckoutProcessingState(
  current: CheckoutProcessingState,
  event: "submit" | "success" | "validation_error" | "network_error" | "retry"
): CheckoutProcessingState {
  if (event === "submit" || event === "retry") {
    return current === "processing" ? "processing" : "processing";
  }
  if (event === "success") return "success";
  if (event === "network_error") return "network_error";
  return "failed";
}

export class CheckoutSubmissionGuard {
  private readonly active = new Map<string, Promise<unknown>>();

  run<T>(idempotencyKey: string, operation: () => Promise<T>): Promise<T> {
    const existing = this.active.get(idempotencyKey);
    if (existing) return existing as Promise<T>;

    const request = operation().finally(() => {
      this.active.delete(idempotencyKey);
    });
    this.active.set(idempotencyKey, request);
    return request;
  }

  has(idempotencyKey: string) {
    return this.active.has(idempotencyKey);
  }
}
