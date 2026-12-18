export type DealTwinPriority = "price" | "delivery" | "coverage";

export type DealTwinQuote = {
  isBuyer: boolean;
  sellerName: string | null;
  request: {
    id: number;
    quantity: number;
    status: string;
    requiredBy: Date | string | null;
  };
  quotation: {
    id: number;
    currency: string;
    unitPrice: string | number;
    quantity: number;
    deliveryDays: number | null;
    validUntil: Date | string | null;
    status: string;
  };
};

export type DealTwinRow = {
  quote: DealTwinQuote;
  expired: boolean;
  eligible: boolean;
  sufficientQuantity: boolean;
};

export function compareDealTwinQuotes(
  quotes: DealTwinQuote[],
  selectedQuoteId: number,
  priority: DealTwinPriority,
  now = new Date(),
) {
  const selected = quotes.find(({ quotation }) => quotation.id === selectedQuoteId);
  if (!selected?.isBuyer) return { rows: [] as DealTwinRow[], excludedCurrencies: [] as string[], leaderId: null as number | null };

  const requestQuotes = quotes.filter(({ isBuyer, request }) => isBuyer && request.id === selected.request.id);
  const sameCurrency = requestQuotes.filter(({ quotation }) => quotation.currency === selected.quotation.currency);
  const currencies = [...new Set(requestQuotes
    .filter(({ quotation }) => quotation.currency !== selected.quotation.currency)
    .map(({ quotation }) => quotation.currency))].sort();

  const rows = sameCurrency.map((quote): DealTwinRow => {
    const deadline = quote.request.requiredBy ? new Date(quote.request.requiredBy) : null;
    const validUntil = quote.quotation.validUntil ? new Date(quote.quotation.validUntil) : null;
    const expired = (validUntil !== null && validUntil <= now)
      || (deadline !== null && deadline <= now);
    const eligible = !expired
      && ["pending", "countered"].includes(quote.quotation.status)
      && ["open", "in_negotiation"].includes(quote.request.status);
    return {
      quote,
      expired,
      eligible,
      sufficientQuantity: quote.quotation.quantity >= quote.request.quantity,
    };
  });

  const eligibleRows = rows.filter(row => row.eligible);
  const byPriority = [...eligibleRows].sort((left, right) => {
    if (priority === "price") {
      return Number(left.quote.quotation.unitPrice) - Number(right.quote.quotation.unitPrice);
    }
    if (priority === "delivery") {
      return (left.quote.quotation.deliveryDays ?? Number.POSITIVE_INFINITY)
        - (right.quote.quotation.deliveryDays ?? Number.POSITIVE_INFINITY);
    }
    const leftGap = left.sufficientQuantity
      ? left.quote.quotation.quantity - left.quote.request.quantity
      : left.quote.request.quantity - left.quote.quotation.quantity;
    const rightGap = right.sufficientQuantity
      ? right.quote.quotation.quantity - right.quote.request.quantity
      : right.quote.request.quantity - right.quote.quotation.quantity;
    return Number(right.sufficientQuantity) - Number(left.sufficientQuantity) || leftGap - rightGap;
  });

  const closedRows = rows.filter(row => !row.eligible);
  closedRows.sort((left, right) => Number(left.expired) - Number(right.expired));
  return {
    rows: [...byPriority, ...closedRows],
    excludedCurrencies: currencies,
    leaderId: byPriority[0]?.quote.quotation.id ?? null,
  };
}
