import { describe, expect, it } from "vitest";
import { normalizePhone, validateCheckoutForm } from "./checkout-validation";

const valid = {
  fullName: "Test Customer",
  phone: "01712345678",
  email: "",
  address: "House 10, Road 5",
  city: "Dhaka",
  instructions: "",
};

describe("checkout validation", () => {
  it("accepts a complete valid checkout form", () => {
    expect(validateCheckoutForm(valid)).toEqual({});
  });

  it("rejects an invalid phone number", () => {
    expect(validateCheckoutForm({ ...valid, phone: "12345" }).phone).toBeDefined();
  });

  it("normalizes common Bangladesh phone formatting", () => {
    expect(normalizePhone("+880 1712-345678")).toBe("01712345678");
  });

  it("rejects missing address details", () => {
    expect(validateCheckoutForm({ ...valid, address: " " }).address).toBeDefined();
  });

  it("rejects an invalid optional email", () => {
    expect(validateCheckoutForm({ ...valid, email: "invalid@" }).email).toBeDefined();
  });

  it("rejects overly long delivery instructions", () => {
    expect(validateCheckoutForm({
      ...valid,
      instructions: "a".repeat(501),
    }).instructions).toBeDefined();
  });
});
