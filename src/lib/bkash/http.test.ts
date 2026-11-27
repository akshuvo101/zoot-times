import { describe, expect, it } from "vitest";
import { checkoutBodySchema } from "./http";

const validBody = {
  items: [{ product_id: "00000000-0000-4000-8000-000000000001", quantity: 1 }],
  customer: {
    name: "Test Customer",
    email: null,
    phone: "01712345678",
  },
  shippingAddress: { address: "House 10", city: "Dhaka" },
  idempotencyKey: "00000000-0000-4000-8000-000000000002",
  quoteToken: "payload.signature",
};

describe("checkout backend phone validation", () => {
  it("requires a phone number", () => {
    const missing = {
      ...validBody,
      customer: { name: "Test Customer", email: null },
    };
    expect(checkoutBodySchema.safeParse(missing).success).toBe(false);
  });

  it("rejects null and empty phone values", () => {
    expect(checkoutBodySchema.safeParse({
      ...validBody,
      customer: { ...validBody.customer, phone: null },
    }).success).toBe(false);
    expect(checkoutBodySchema.safeParse({
      ...validBody,
      customer: { ...validBody.customer, phone: "" },
    }).success).toBe(false);
  });

  it("rejects malformed phone values", () => {
    expect(checkoutBodySchema.safeParse({
      ...validBody,
      customer: { ...validBody.customer, phone: "017+12345678" },
    }).success).toBe(false);
  });

  it("normalizes a valid phone before submission", () => {
    const parsed = checkoutBodySchema.safeParse({
      ...validBody,
      customer: { ...validBody.customer, phone: "+8801712345678" },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.customer.phone).toBe("01712345678");
    }
  });
});


describe("checkout payment method selection", () => {
  it("defaults requests to Cash on Delivery", () => {
    const parsed = checkoutBodySchema.safeParse(validBody);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.paymentMethod).toBe("cod");
  });

  it("accepts guest Cash on Delivery checkout", () => {
    const parsed = checkoutBodySchema.safeParse({ ...validBody, paymentMethod: "cod" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.paymentMethod).toBe("cod");
  });

  it("accepts quote metadata but strips it from checkout items", () => {
    const parsed = checkoutBodySchema.safeParse({
      ...validBody,
      items: [{
        ...validBody.items[0],
        clientPrice: 125,
        clientStock: 8,
      }],
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.items).toEqual(validBody.items);
    }
  });

  it("rejects unsupported payment methods", () => {
    expect(checkoutBodySchema.safeParse({ ...validBody, paymentMethod: "cash" }).success).toBe(false);
  });
});
