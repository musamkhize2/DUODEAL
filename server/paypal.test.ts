import { describe, expect, it } from "vitest";
import { amountFromTerms, hasSeparatePaymentConsent, paypalBaseUrl, requestKey, validCurrency } from "./paypal";

describe("sandbox PayPal adapter safeguards", () => {
  it("uses only PayPal's sandbox host", () => expect(paypalBaseUrl()).toBe("https://api-m.sandbox.paypal.com"));
  it("derives exact two-decimal totals from immutable accepted terms", () => {
    expect(amountFromTerms({ unitPrice: "12.35", quantity: 4 })).toBe("49.40");
    expect(amountFromTerms({ unitPrice: "12.35", quantity: 4, deliveryCharge: "3.25" })).toBe("52.65");
    expect(amountFromTerms({ unitPrice: "0.01", quantity: 1 })).toBe("0.01");
  });
  it("rejects malformed, zero, and unsafe accepted amount inputs", () => {
    for (const terms of [{ unitPrice: "1.234", quantity: 2 }, { unitPrice: "-1", quantity: 1 }, { unitPrice: "1", quantity: 0 }, { unitPrice: "2", quantity: 1.2 }]) expect(() => amountFromTerms(terms)).toThrow();
  });
  it("requires a separate explicit consent boolean", () => { expect(hasSeparatePaymentConsent(true)).toBe(true); expect(hasSeparatePaymentConsent(false)).toBe(false); expect(hasSeparatePaymentConsent("true")).toBe(false); });
  it("limits currency codes and makes provider request keys stable", () => {
    expect(validCurrency("ZAR")).toBe(true); expect(validCurrency("zar")).toBe(false);
    expect(requestKey(1, 2)).toBe(requestKey(1, 2)); expect(requestKey(1, 2)).not.toBe(requestKey(2, 2));
  });
});
