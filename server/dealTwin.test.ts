import { describe, expect, it } from "vitest";
import { compareDealTwinQuotes, type DealTwinQuote } from "../client/src/lib/dealTwin";

const now = new Date("2026-12-16T12:00:00.000Z");

function quote(overrides: Partial<DealTwinQuote> = {}): DealTwinQuote {
  return {
    isBuyer: true,
    sellerName: "Supplier",
    request: { id: 7, quantity: 100, status: "in_negotiation", requiredBy: "2026-12-20T00:00:00.000Z" },
    quotation: {
      id: 1, currency: "USD", unitPrice: "10.00", quantity: 100,
      deliveryDays: 10, validUntil: "2026-12-19T00:00:00.000Z", status: "pending",
    },
    ...overrides,
  };
}

describe("Deal Twin quote comparison", () => {
  it("limits results to the buyer's selected request and currency", () => {
    const selected = quote();
    const sameCurrency = quote({ quotation: { ...selected.quotation, id: 2, unitPrice: "12.00" } });
    const otherCurrency = quote({ quotation: { ...selected.quotation, id: 3, currency: "EUR" } });
    const otherRequest = quote({ request: { ...selected.request, id: 8 }, quotation: { ...selected.quotation, id: 4 } });
    const sellerView = quote({ isBuyer: false, quotation: { ...selected.quotation, id: 5 } });

    const result = compareDealTwinQuotes([selected, sameCurrency, otherCurrency, otherRequest, sellerView], 1, "price", now);

    expect(result.rows.map(row => row.quote.quotation.id)).toEqual([1, 2]);
    expect(result.excludedCurrencies).toEqual(["EUR"]);
    expect(result.leaderId).toBe(1);
    expect(compareDealTwinQuotes([sellerView], 5, "price", now).rows).toEqual([]);
  });

  it("ranks eligible quotes by buyer-selected priority and puts missing values after known values", () => {
    const slowLowPrice = quote({ quotation: { ...quote().quotation, id: 1, unitPrice: "8", deliveryDays: 12, quantity: 100 } });
    const fast = quote({ quotation: { ...quote().quotation, id: 2, unitPrice: "11", deliveryDays: 3, quantity: 100 } });
    const noDelivery = quote({ quotation: { ...quote().quotation, id: 3, unitPrice: "9", deliveryDays: null, quantity: 100 } });

    expect(compareDealTwinQuotes([slowLowPrice, fast, noDelivery], 1, "price", now).leaderId).toBe(1);
    expect(compareDealTwinQuotes([slowLowPrice, fast, noDelivery], 1, "delivery", now).leaderId).toBe(2);
    expect(compareDealTwinQuotes([slowLowPrice, fast, noDelivery], 1, "delivery", now).rows.map(row => row.quote.quotation.id)).toEqual([2, 1, 3]);
  });

  it("prefers sufficient quantities, then the closest offered amount", () => {
    const short = quote({ quotation: { ...quote().quotation, id: 1, quantity: 90 } });
    const oversized = quote({ quotation: { ...quote().quotation, id: 2, quantity: 140 } });
    const closestSufficient = quote({ quotation: { ...quote().quotation, id: 3, quantity: 105 } });
    const result = compareDealTwinQuotes([short, oversized, closestSufficient], 1, "coverage", now);
    expect(result.rows.map(row => row.quote.quotation.id)).toEqual([3, 2, 1]);
  });

  it("marks a quote expired at its exact validity boundary and excludes it from leadership", () => {
    const expired = quote({ quotation: { ...quote().quotation, id: 1, validUntil: now } });
    const current = quote({ quotation: { ...quote().quotation, id: 2, unitPrice: "99" } });
    const result = compareDealTwinQuotes([expired, current], 1, "price", now);
    expect(result.rows.find(row => row.quote.quotation.id === 1)?.expired).toBe(true);
    expect(result.leaderId).toBe(2);
  });

  it("does not identify closed quotations or requests as actionable leaders", () => {
    const accepted = quote({ quotation: { ...quote().quotation, id: 1, status: "accepted" } });
    const closedRequest = quote({ quotation: { ...quote().quotation, id: 2 }, request: { ...quote().request, status: "fulfilled" } });
    const result = compareDealTwinQuotes([accepted, closedRequest], 1, "price", now);
    expect(result.leaderId).toBeNull();
    expect(result.rows.every(row => !row.eligible)).toBe(true);
  });
});
