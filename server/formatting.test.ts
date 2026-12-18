import { describe, expect, it } from "vitest";
import { formatDateLabel, formatMoney } from "../client/src/lib/formatting";

describe("locale-aware marketplace formatting", () => {
  it.each([
    { locale: "en-US", currency: "USD", value: 1234.56, symbol: "$", digits: "1,235" },
    { locale: "en-GB", currency: "GBP", value: 1234.56, symbol: "£", digits: "1,235" },
    { locale: "de-DE", currency: "EUR", value: 1234.56, symbol: "€", digits: "1.235" },
    { locale: "ja-JP", currency: "JPY", value: 1234.56, symbol: "￥", digits: "1,235" },
    { locale: "en-ZA", currency: "ZAR", value: 1234.56, symbol: "R", digits: "1235" },
  ])("formats $currency using $locale conventions", ({ locale, currency, value, symbol, digits }) => {
    const result = formatMoney(value, currency, locale);
    expect(result).toContain(symbol);
    expect(result.replace(/\s/gu, "")).toContain(digits.replace(/\s/gu, ""));
    expect(new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(value)).toBe(result);
  });

  it("keeps the transaction currency distinct when regional display locale changes", () => {
    expect(formatMoney(100, "USD", "de-DE")).toContain("$");
    expect(formatMoney(100, "EUR", "en-US")).toContain("€");
  });

  it.each([
    { locale: "en-US", expected: "Jan 2, 2026" },
    { locale: "en-GB", expected: "2 Jan 2026" },
    { locale: "de-DE", expected: "2. Jan. 2026" },
    { locale: "ja-JP", expected: "2026年1月2日" },
  ])("formats UTC dates using $locale order and month conventions", ({ locale, expected }) => {
    expect(formatDateLabel("2026-01-02T00:00:00.000Z", locale)).toBe(expected);
  });

  it("treats date-only values as UTC and handles missing dates", () => {
    expect(formatDateLabel("2026-01-02", "en-US")).toBe("Jan 2, 2026");
    expect(formatDateLabel(null, "en-US")).toBe("Date to be agreed");
  });
});
