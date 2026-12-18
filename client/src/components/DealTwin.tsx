import { useState } from "react";
import { ArrowRight, BadgeCheck, Scale } from "lucide-react";
import { compareDealTwinQuotes, type DealTwinPriority, type DealTwinQuote } from "@/lib/dealTwin";
import { formatDateLabel, formatMoney } from "@/lib/formatting";
import "./deal-twin.css";

type Props = {
  quotes: DealTwinQuote[];
  selectedQuoteId: number;
  onOpenQuote: (quotationId: number) => void;
};

const priorityLabels: Record<DealTwinPriority, string> = {
  price: "Lowest unit price",
  delivery: "Fastest stated delivery",
  coverage: "Closest quantity coverage",
};

const leaderLabels: Record<DealTwinPriority, string> = {
  price: "Lowest stated unit price",
  delivery: "Fastest stated delivery",
  coverage: "Closest quantity coverage",
};

export function DealTwin({ quotes, selectedQuoteId, onOpenQuote }: Props) {
  const [priority, setPriority] = useState<DealTwinPriority>("price");
  const comparison = compareDealTwinQuotes(quotes, selectedQuoteId, priority);
  const selected = quotes.find(({ quotation }) => quotation.id === selectedQuoteId);
  if (!selected?.isBuyer) return null;

  return <section className="deal-twin" aria-labelledby="deal-twin-title">
    <div className="deal-twin-heading">
      <div className="deal-twin-mark"><Scale size={17} /></div>
      <div>
        <span className="eyebrow">QUOTE COMPARISON</span>
        <h3 id="deal-twin-title">Deal Twin</h3>
        <p>Same request · {selected.quotation.currency} · compare the stated terms</p>
      </div>
      <label className="deal-twin-priority">Rank by
        <select value={priority} onChange={event => setPriority(event.target.value as DealTwinPriority)} aria-label="Rank comparable quotations by">
          {Object.entries(priorityLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
    </div>

    {comparison.excludedCurrencies.length > 0 && <p className="deal-twin-currency-note">
      Quotes in {comparison.excludedCurrencies.join(", ")} are excluded. No currency conversion is applied.
    </p>}

    {comparison.rows.length < 2 ? <div className="deal-twin-empty">
      <strong>{comparison.rows.length === 0 ? "No comparable buyer quotations" : "One quote in this currency so far"}</strong>
      <span>{comparison.excludedCurrencies.length ? "Quotes in other currencies stay separate; request a quote in the same currency to compare." : "A side-by-side comparison appears when another supplier quotes this request in the same currency."}</span>
    </div> : <div className="deal-twin-table-wrap">
      <table className="deal-twin-table">
        <thead><tr><th scope="col">Supplier</th><th scope="col">Unit price</th><th scope="col">Quantity</th><th scope="col">Delivery</th><th scope="col">Valid until</th><th scope="col">State</th><th scope="col"><span className="sr-only">Open thread</span></th></tr></thead>
        <tbody>{comparison.rows.map(row => {
          const { quote } = row;
          const isLeader = comparison.leaderId === quote.quotation.id;
          const status = row.expired ? "Expired" : quote.quotation.status;
          return <tr key={quote.quotation.id} className={isLeader ? "deal-twin-leader" : undefined}>
            <td><strong>{quote.sellerName || "Supplier"}</strong>{isLeader && <span className="deal-twin-leading"><BadgeCheck size={12} />{leaderLabels[priority]}</span>}</td>
            <td><strong>{formatMoney(quote.quotation.unitPrice, quote.quotation.currency)}</strong><small>per unit · stated</small></td>
            <td><strong>{Number(quote.quotation.quantity).toLocaleString()}</strong><small>{row.sufficientQuantity ? "covers requested amount" : `short by ${Number(quote.request.quantity - quote.quotation.quantity).toLocaleString()}`}</small></td>
            <td><strong>{quote.quotation.deliveryDays ? `${quote.quotation.deliveryDays} days` : "Not stated"}</strong></td>
            <td><strong>{quote.quotation.validUntil ? formatDateLabel(quote.quotation.validUntil) : "Not stated"}</strong></td>
            <td><span className={`deal-twin-state ${row.eligible ? "is-open" : "is-closed"}`}>{status}</span></td>
            <td><button className="deal-twin-open" type="button" onClick={() => onOpenQuote(quote.quotation.id)} aria-label={`Open negotiation with ${quote.sellerName || "supplier"}`}><ArrowRight size={15} /></button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}

    <p className="deal-twin-footnote">This compares unit price and the terms currently stored. It is not a landed-cost total; charges and detailed conditions may still need review in each negotiation.</p>
  </section>;
}
