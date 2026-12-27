# Deal-Collective product requirements

## Product scope

Deal-Collective is a global, database-backed B2B marketplace for buyers and suppliers. Location and currency are explicit transaction data set per deal; the product must not infer a home market from its founder or current pilot. Authenticated actors come from the validated session. Personal records and negotiation threads are visible only to their owners or authorized participants.

## Brand and experience

Use the Deal-Collective name consistently in visible website copy, browser metadata, route titles, and project branding. The supplied navy-and-gold globe/partnership artwork is the visual reference; use a clean transparent logo asset where it improves recognition. The interface palette should coordinate with the logo while keeping text readable and accessible.

## Marketplace and requests

Buyers can publish private, matched-supplier, or public requests. Requests default to private. Supplier-facing results expose only fields authorized for that visibility. Sellers can publish offers with price, currency, quantity, minimum order, location, delivery terms, and optional expiry. Public discovery excludes unpublished or expired offers.

## Quotations and decisions

Suppliers can quote eligible requests. Negotiation messages, counteroffers, versions, decisions, and accepted-term snapshots remain auditable. Only the request buyer can accept or reject a quote. The server enforces state, expiry, and ownership rules; user-interface comparisons do not change those rules.

## Deal Twin comparison

In the buyer's Negotiation Centre, compare quotations only when they belong to the same request and use the same transaction currency. The buyer can rank by lowest stated unit price, fastest stated delivery, or closest quantity coverage. Only pending/countered quotations on a live request that have not passed a known validity deadline are actionable candidates. Expired, rejected, accepted, withdrawn, or closed-request quotes remain visible with their state but cannot lead the ranking. Missing data is shown as missing. No exchange rate, landed cost, supplier trust score, or inferred term is fabricated. Every comparison row can open its underlying negotiation thread.

## GroupBuy and transaction boundaries

Interest is non-binding. Only participants who explicitly accept disclosed terms and submit qualifying quantities are recorded as committed under the current GroupBuy rule. Payment, custody of funds, supplier verification, tax/customs calculation, shipping, and fulfilment are not connected; the interface must not claim they are.

## Participant notifications

When an opted-in GroupBuy reaches its qualifying threshold, the application creates one durable, recipient-scoped in-app notification for each eligible committed participant in the same database transaction as the threshold state change. A participant can read only their own notifications and mark them read idempotently. The message must describe only the recorded status and remind the participant that no payment or fulfilment has occurred. This implementation delivers notifications in the authenticated workspace inbox; it does not claim email, SMS, push, or offline delivery.

## Quality and release

Meaningful ranking, expiry, privacy, and authorization behavior requires persistent tests. Do not write test data to the shared managed production database. Production release remains gated by `RELEASE_READINESS.md` and requires explicit authorization.
