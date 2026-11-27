import { describe, expect, it } from "vitest";
import { isValidBangladeshPhone, normalizeBangladeshPhone } from "./bangladesh-phone";

describe("Bangladesh phone validation", () => {
  it.each([
    ["01712345678", "01712345678"],
    ["018 1234-5678", "01812345678"],
    ["+8801712345678", "01712345678"],
    ["8801712345678", "01712345678"],
    ["01712 345 678", "01712345678"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeBangladeshPhone(input)).toBe(expected);
  });

  it.each([
    "",
    "12345",
    "02112345678",
    "01912",
    "+880 171234567",
    "017123456789",
    "017A2345678",
    "017+12345678",
    "0171..2345678",
    "017(1234)5678",
  ])("rejects malformed number %s", (input) => {
    expect(isValidBangladeshPhone(input)).toBe(false);
  });

  it("accepts valid carrier prefixes", () => {
    expect(isValidBangladeshPhone("01312345678")).toBe(true);
    expect(isValidBangladeshPhone("01912345678")).toBe(true);
  });
});
