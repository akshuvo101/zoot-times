export type BkashErrorKind =
  | "configuration"
  | "authentication"
  | "rejected"
  | "uncertain"
  | "unavailable"
  | "invalid_response";

export class BkashError extends Error {
  constructor(
    readonly kind: BkashErrorKind,
    readonly safeCode: string
  ) {
    super(safeCode);
    this.name = "BkashError";
  }
}

export class CheckoutError extends Error {
  constructor(
    readonly status: number,
    readonly safeCode: string
  ) {
    super(safeCode);
    this.name = "CheckoutError";
  }
}
